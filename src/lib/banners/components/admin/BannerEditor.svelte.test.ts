// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';

const navigation = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));

vi.mock('$app/navigation', () => navigation);
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#lib/api/picsure/banners.ts', () => ({
  publishBanner: vi.fn(),
  publishSavedBanner: vi.fn(),
  restoreBanner: vi.fn(),
  saveBanner: vi.fn(),
  updatePublishedBanner: vi.fn(),
  updateSavedBanner: vi.fn(),
}));

import BannerEditor from '#lib/banners/components/admin/BannerEditor.svelte';
import { UnsavedChanges } from '#lib/ui/unsavedGuard.svelte.ts';
import UnsavedChangesHost from '../../../../../tests/support/fixtures/UnsavedChangesHost.svelte';
import type { BannerAudience, ManagedBanner } from '#lib/banners/model/banner.ts';
import {
  publishBanner,
  restoreBanner,
  saveBanner,
  updatePublishedBanner,
  updateSavedBanner,
} from '#lib/api/picsure/banners.ts';
import { toaster } from '#lib/ui/toaster.ts';
import { tones } from '#lib/ui/surface.ts';

const audienceCases: [string, BannerAudience][] = [
  ['Everyone', 'EVERYONE'],
  ['Signed-in users', 'SIGNED_IN'],
  ['Signed-out visitors', 'SIGNED_OUT'],
];

const published: ManagedBanner = {
  uuid: '99999999-9999-9999-9999-999999999999',
  htmlContent: '<p>Published content</p>',
  title: 'Published title',
  appearance: 'WARNING' as const,
  icon: 'WARNING' as const,
  dismissible: false,
  audience: 'EVERYONE' as const,
  placement: 'SITE_TOP' as const,
  pageTargets: [{ kind: 'ALL' }],
  priority: 4,
  presentationHash: 'server-hash',
  status: 'PUBLISHED' as const,
  lifecycle: 'ACTIVE' as const,
  startAt: '2026-08-27T12:00:00Z',
  endAt: null,
  createdAt: '2026-08-27T12:00:00Z',
  createdBy: 'admin-id',
  updatedAt: '2026-08-27T12:00:00Z',
  updatedBy: 'admin-id',
  publishedAt: '2026-08-27T12:00:00Z',
  publishedBy: 'admin-id',
  disabledAt: null,
  disabledBy: null,
  restoredFromUuid: null,
};

const saved = {
  ...published,
  status: 'SAVED' as const,
  lifecycle: 'SAVED' as const,
  startAt: null,
  endAt: null,
  priority: null,
  publishedAt: null,
  publishedBy: null,
};

const disabled = {
  ...published,
  status: 'DISABLED' as const,
  lifecycle: 'DISABLED' as const,
  disabledAt: '2026-08-27T13:00:00Z',
  disabledBy: 'admin-id',
};

beforeEach(() => {
  vi.mocked(publishBanner).mockReset();
  navigation.beforeNavigate.mockReset();
  navigation.goto.mockReset();
  vi.mocked(updatePublishedBanner).mockReset();
  vi.mocked(restoreBanner).mockReset();
  vi.mocked(saveBanner).mockReset();
  vi.mocked(updateSavedBanner).mockReset();
  vi.mocked(toaster.success).mockReset();
  vi.mocked(toaster.error).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('BannerEditor', () => {
  it('shows the approved defaults, accessible appearance names and swatches, and a shared preview', async () => {
    const { container } = render(BannerEditor);

    expect(screen.getByRole('heading', { name: 'Create banner' })).toBeInTheDocument();
    expect(
      screen.getByText('Save this announcement for later or publish it across PIC-SURE.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Primary' })).toBeChecked();
    expect(screen.getAllByTestId('banner-appearance-swatch')).toHaveLength(7);
    for (const appearance of [
      'Primary',
      'Secondary',
      'Tertiary',
      'Success',
      'Warning',
      'Error',
      'Surface',
    ]) {
      const choice = screen.getByRole('radio', { name: appearance });
      expect(choice).toBeInTheDocument();
      expect(
        choice.parentElement?.querySelector('[data-testid="banner-appearance-swatch"]'),
      ).toHaveClass(`bg-${appearance.toLowerCase()}-500`);
    }
    expect(screen.getByRole('radio', { name: 'Dismissible' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Permanent' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Everyone' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Signed-in users' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Signed-out visitors' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'All pages' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Specific pages' })).not.toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Icon' })).toHaveValue('NONE');
    expect(screen.getByRole('region', { name: 'Site announcement' })).toHaveClass(
      tones['tonal-primary'],
    );
    expect(
      screen.queryByRole('button', { name: 'Dismiss site announcement' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save for later' })).toBeDisabled();
    expect(container.querySelector('#banner-content-editor')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Banner content' })).toHaveAttribute(
        'aria-describedby',
        'banner-content-help',
      );
    });
    const contentHelp = container.querySelector('#banner-content-help');
    expect(contentHelp).toHaveTextContent('0/5,000 sanitized HTML characters');
    expect(contentHelp).not.toHaveAttribute('aria-live');
  });

  it('returns the authoritative published occurrence to the management view', async () => {
    vi.mocked(publishBanner).mockResolvedValue(published);
    const onsuccess = vi.fn();
    render(BannerEditor, { props: { onsuccess } });
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Draft content</p>';
    await fireEvent.input(editor);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish now' })).toBeEnabled());

    await fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(published));
    expect(publishBanner).toHaveBeenCalledOnce();
  });

  it('shows resolved UTC and schedules a future local minute with the selected end', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-08-28T12:00:00Z').getTime());
    vi.mocked(publishBanner).mockResolvedValue({
      ...published,
      lifecycle: 'SCHEDULED',
      startAt: '2026-08-28T13:15:00Z',
      endAt: '2026-08-28T14:45:00Z',
    });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Scheduled content</p>';
    await fireEvent.input(editor);

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T09:15' },
    });
    await fireEvent.input(screen.getByLabelText('End'), {
      target: { value: '2026-08-28T10:45' },
    });
    await fireEvent.click(screen.getByRole('radio', { name: 'Signed-out visitors' }));

    expect(screen.getByText('Resolved UTC: 2026-08-28 13:15 UTC')).toBeInTheDocument();
    expect(screen.getByText('Resolved UTC: 2026-08-28 14:45 UTC')).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: 'Schedule banner' }));

    await waitFor(() =>
      expect(publishBanner).toHaveBeenCalledWith(
        expect.objectContaining({
          audience: 'SIGNED_OUT',
          startAt: '2026-08-28T13:15:00.000Z',
          endAt: '2026-08-28T14:45:00.000Z',
        }),
      ),
    );
  });

  it('rejects a nonexistent spring-forward minute before submission', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Gap content</p>';
    await fireEvent.input(editor);

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-03-08T02:30' },
    });

    expect(
      screen.getByText('This local time does not exist because the clock moves forward.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeDisabled();
  });

  it('requires an explicit offset for an ambiguous fall-back minute', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Fold content</p>';
    await fireEvent.input(editor);

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-11-01T01:30' },
    });

    const offset = screen.getByRole('combobox', { name: 'Start UTC offset' });
    expect(offset).toHaveTextContent('UTC-04:00');
    expect(offset).toHaveTextContent('UTC-05:00');
    expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeDisabled();
    await fireEvent.change(offset, { target: { value: '2026-11-01T06:30:00.000Z' } });
    expect(offset).toHaveValue('2026-11-01T06:30:00.000Z');
    await waitFor(() => {
      expect(screen.getByText('Resolved UTC: 2026-11-01 06:30 UTC')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeEnabled();
    });
  });

  it.each([
    ['ambiguous fall-back', '2026-11-01T01:30'],
    ['nonexistent spring-forward', '2026-03-08T02:30'],
    ['invalid sub-minute', '2026-08-28T09:15:30'],
  ])(
    'treats an unresolved %s schedule edit as dirty while keeping it unsavable',
    async (_case, localStart) => {
      vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        locale: 'en-US',
        calendar: 'gregory',
        numberingSystem: 'latn',
        timeZone: 'America/New_York',
      });
      const oncancel = vi.fn();
      render(BannerEditor, { props: { view: { kind: 'edit', banner: saved }, oncancel } });

      const start = screen.getByLabelText('Start');
      await fireEvent.input(start, { target: { value: localStart } });

      expect(start).toHaveValue(localStart);
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeDisabled();
      await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('heading', { name: 'Unsaved Changes' })).toBeInTheDocument();
      expect(oncancel).not.toHaveBeenCalled();
    },
  );

  it('updates a published row with its exact historical start without exposing history controls', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const corrected = {
      ...published,
      htmlContent: '<p>Corrected content</p>',
      presentationHash: 'corrected-hash',
    };
    vi.mocked(updatePublishedBanner).mockResolvedValue(corrected);
    const onsuccess = vi.fn();
    render(BannerEditor, { props: { view: { kind: 'edit', banner: published }, onsuccess } });
    expect(
      screen.getByText(
        'Correct the published announcement. Saved changes take effect immediately.',
      ),
    ).toBeInTheDocument();
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Corrected content</p>';
    expect(screen.queryByText(/version history/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: /version|history|revisions?|restore|revert|rollback/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', {
        name: /version|history|revisions?|restore|revert|rollback/i,
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Start')).toHaveValue('2026-08-27T08:00');
    expect(screen.getByText('Resolved UTC: 2026-08-27 12:00 UTC')).toBeInTheDocument();
    await fireEvent.input(editor);

    expect(screen.queryByText(/version history/i)).not.toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(corrected));
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      published.uuid,
      expect.objectContaining({
        htmlContent: '<p>Corrected content</p>',
        startAt: published.startAt,
        endAt: null,
      }),
    );
  });

  it('reschedules a published occurrence and returns the authoritative derived state', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const scheduled = {
      ...published,
      lifecycle: 'SCHEDULED' as const,
      startAt: '2026-08-28T13:15:00Z',
      updatedAt: '2026-08-27T13:00:00Z',
    };
    vi.mocked(updatePublishedBanner).mockResolvedValue(scheduled);
    const onsuccess = vi.fn();
    render(BannerEditor, { props: { view: { kind: 'edit', banner: published }, onsuccess } });

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T09:15' },
    });

    expect(screen.getByText('Resolved UTC: 2026-08-28 13:15 UTC')).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(scheduled));
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      published.uuid,
      expect.objectContaining({ startAt: '2026-08-28T13:15:00.000Z', endAt: null }),
    );
  });

  it('does not round an untouched server-now start when saving another published change', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const exactPublished = { ...published, startAt: '2026-08-27T12:00:37.421Z' };
    vi.mocked(updatePublishedBanner).mockResolvedValue({
      ...exactPublished,
      htmlContent: '<p>Corrected content</p>',
    });
    render(BannerEditor, { props: { view: { kind: 'edit', banner: exactPublished } } });
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Corrected content</p>';
    await fireEvent.input(editor);

    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updatePublishedBanner).toHaveBeenCalledOnce());
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      exactPublished.uuid,
      expect.objectContaining({ startAt: exactPublished.startAt }),
    );
  });

  it('clears a published end and treats a schedule-only edit as guarded dirty state', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const ending = { ...published, endAt: '2026-08-27T14:00:00Z' };
    const permanent = {
      ...ending,
      endAt: null,
      updatedAt: '2026-08-27T13:00:00Z',
    };
    vi.mocked(updatePublishedBanner).mockResolvedValue(permanent);
    const oncancel = vi.fn();
    render(BannerEditor, { props: { view: { kind: 'edit', banner: ending }, oncancel } });

    expect(screen.getByLabelText('End')).toHaveValue('2026-08-27T10:00');
    await fireEvent.input(screen.getByLabelText('End'), { target: { value: '' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('heading', { name: 'Unsaved Changes' })).toBeInTheDocument();
    expect(oncancel).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updatePublishedBanner).toHaveBeenCalledOnce());
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      ending.uuid,
      expect.objectContaining({ startAt: ending.startAt, endAt: null }),
    );
  });

  it('keeps an expired occurrence schedule out of the editor while allowing content correction', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const expired = {
      ...published,
      lifecycle: 'EXPIRED' as const,
      startAt: '2026-08-27T12:00:00Z',
      endAt: '2026-08-27T13:00:00Z',
    };
    vi.mocked(updatePublishedBanner).mockResolvedValue({
      ...expired,
      htmlContent: '<p>Corrected expired content</p>',
    });
    render(BannerEditor, { props: { view: { kind: 'edit', banner: expired } } });

    expect(screen.getByText('Expired banner schedules cannot be changed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Start')).toBeDisabled();
    expect(screen.getByLabelText('End')).toBeDisabled();
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Corrected expired content</p>';
    await fireEvent.input(editor);
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updatePublishedBanner).toHaveBeenCalledOnce());
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      expired.uuid,
      expect.objectContaining({ startAt: expired.startAt, endAt: expired.endAt }),
    );
  });

  it('uses explicit restore mode to copy sanitized material and targets into a new unscheduled occurrence', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    const expired = {
      ...published,
      htmlContent: '<p class="removed">Restorable <strong>content</strong></p>',
      lifecycle: 'EXPIRED' as const,
      audience: 'SIGNED_IN' as const,
      pageTargets: [{ kind: 'EXACT' as const, path: '/help' }],
      endAt: '2026-08-27T13:00:00Z',
    };
    const restored = {
      ...expired,
      uuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      lifecycle: 'ACTIVE' as const,
      startAt: '2026-08-28T12:00:00Z',
      endAt: null,
      restoredFromUuid: expired.uuid,
    };
    vi.mocked(restoreBanner).mockResolvedValue(restored);
    const onsuccess = vi.fn();

    render(BannerEditor, { props: { view: { kind: 'restore', banner: expired }, onsuccess } });

    expect(screen.getByRole('heading', { name: 'Restore banner' })).toBeInTheDocument();
    expect(screen.getByText(/new occurrence/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Start')).toHaveValue('');
    expect(screen.getByLabelText('End')).toHaveValue('');
    expect(screen.getByLabelText('Start')).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Signed-in users' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Specific pages' })).toBeChecked();
    expect(screen.getByDisplayValue('/help')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /save for later|save changes/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeEnabled();

    await fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(restored));
    expect(restoreBanner).toHaveBeenCalledWith(
      expired.uuid,
      expect.objectContaining({
        htmlContent: '<p>Restorable <strong>content</strong></p>',
        audience: 'SIGNED_IN',
        pageTargets: [{ kind: 'EXACT', path: '/help' }],
        startAt: null,
        endAt: null,
      }),
    );
    expect(toaster.success).toHaveBeenCalledWith({ title: 'Banner restored' });
  });

  it('schedules a restored occurrence at a future minute and reports success', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-08-28T12:00:00Z').getTime());
    const scheduled = {
      ...disabled,
      uuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      status: 'PUBLISHED' as const,
      lifecycle: 'SCHEDULED' as const,
      startAt: '2026-08-28T13:15:00Z',
      disabledAt: null,
      disabledBy: null,
      restoredFromUuid: disabled.uuid,
    };
    vi.mocked(restoreBanner).mockResolvedValue(scheduled);
    const onsuccess = vi.fn();
    render(BannerEditor, { props: { view: { kind: 'restore', banner: disabled }, onsuccess } });

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T09:15' },
    });

    const schedule = screen.getByRole('button', { name: 'Schedule banner' });
    expect(schedule).toBeEnabled();
    await fireEvent.click(schedule);

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(scheduled));
    expect(restoreBanner).toHaveBeenCalledWith(
      disabled.uuid,
      expect.objectContaining({ startAt: '2026-08-28T13:15:00.000Z' }),
    );
    expect(toaster.success).toHaveBeenCalledWith({ title: 'Banner scheduled' });
  });

  it('keeps future restore changes in place and reports scheduling failure', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-08-28T12:00:00Z').getTime());
    vi.mocked(restoreBanner).mockRejectedValue(new Error('offline'));
    render(BannerEditor, { props: { view: { kind: 'restore', banner: disabled } } });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Scheduled copied changes' },
    });
    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T09:15' },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Schedule banner' }));

    await waitFor(() =>
      expect(toaster.error).toHaveBeenCalledWith({
        title: 'Banner could not be scheduled',
        description: 'The source banner is unchanged. Your copied changes are still here.',
      }),
    );
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Scheduled copied changes');
    expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeEnabled();
  });

  it('rejects an explicit nonfuture restore start before submission with a clear correction', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-08-28T12:00:00Z').getTime());
    render(BannerEditor, { props: { view: { kind: 'restore', banner: disabled } } });

    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T08:00' },
    });

    expect(
      screen.getByText('Start must be in the future. Leave Start blank to restore now.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Schedule banner' })).toBeDisabled();
    expect(restoreBanner).not.toHaveBeenCalled();
  });

  it('rechecks a future restore start against the wall clock at submit time', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(new Date('2026-08-28T16:00:30Z').getTime());
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    render(BannerEditor, { props: { view: { kind: 'restore', banner: disabled } } });
    await fireEvent.input(screen.getByLabelText('Start'), {
      target: { value: '2026-08-28T12:01' },
    });
    const schedule = screen.getByRole('button', { name: 'Schedule banner' });
    expect(schedule).toBeEnabled();

    now.mockReturnValue(new Date('2026-08-28T16:01:00Z').getTime());
    await fireEvent.click(schedule);

    expect(restoreBanner).not.toHaveBeenCalled();
    expect(
      screen.getByText('Start must be in the future. Leave Start blank to restore now.'),
    ).toBeInTheDocument();
    expect(schedule).toBeDisabled();
  });

  it('rejects a past end on the End field before submission and clears it when corrected', async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/New_York',
    });
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-08-28T12:00:00Z').getTime());
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Draft content</p>';
    await fireEvent.input(editor);
    const end = screen.getByLabelText('End');

    await fireEvent.input(end, { target: { value: '2026-08-28T07:00' } });

    const message = 'End must be in the future — this banner would expire immediately.';
    expect(end).toHaveAttribute('aria-invalid', 'true');
    expect(end).toHaveAccessibleDescription(message);
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save for later' })).toBeDisabled();

    await fireEvent.input(end, { target: { value: '2026-08-28T09:00' } });

    expect(end).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save for later' })).toBeEnabled();
  });

  it.each([
    ['Save for later', saveBanner],
    ['Publish now', publishBanner],
  ] as const)(
    'rechecks a future end against the wall clock when clicking %s',
    async (label, submit) => {
      const now = vi.spyOn(Date, 'now');
      now.mockReturnValue(new Date('2026-08-28T16:00:30Z').getTime());
      vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        locale: 'en-US',
        calendar: 'gregory',
        numberingSystem: 'latn',
        timeZone: 'America/New_York',
      });
      render(BannerEditor);
      const editor = await screen.findByRole('textbox', { name: 'Banner content' });
      editor.innerHTML = '<p>Draft content</p>';
      await fireEvent.input(editor);
      await fireEvent.input(screen.getByLabelText('End'), {
        target: { value: '2026-08-28T12:01' },
      });
      const button = screen.getByRole('button', { name: label });
      expect(button).toBeEnabled();

      now.mockReturnValue(new Date('2026-08-28T16:01:00Z').getTime());
      await fireEvent.click(button);

      expect(submit).not.toHaveBeenCalled();
      expect(
        screen.getByText('End must be in the future — this banner would expire immediately.'),
      ).toBeInTheDocument();
      expect(button).toBeDisabled();
    },
  );

  it('lets a saved draft with an unchanged past end save content but not publish', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-09-01T12:00:00Z').getTime());
    vi.mocked(updateSavedBanner).mockResolvedValue({ ...saved, title: 'Corrected title' });
    render(BannerEditor, {
      props: { view: { kind: 'edit', banner: { ...saved, endAt: '2026-08-30T12:00:00Z' } } },
    });

    expect(
      screen.getByText('End must be in the future — this banner would expire immediately.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled();

    await fireEvent.input(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Corrected title' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateSavedBanner).toHaveBeenCalledWith(
        saved.uuid,
        expect.objectContaining({ title: 'Corrected title', endAt: '2026-08-30T12:00:00Z' }),
      ),
    );
  });

  it('saves a published banner whose unchanged end passes while editing', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(new Date('2026-09-10T11:55:00Z').getTime());
    vi.mocked(updatePublishedBanner).mockResolvedValue(published);
    render(BannerEditor, {
      props: { view: { kind: 'edit', banner: { ...published, endAt: '2026-09-10T12:00:00Z' } } },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Corrected title' },
    });

    now.mockReturnValue(new Date('2026-09-10T12:01:00Z').getTime());
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updatePublishedBanner).toHaveBeenCalledWith(
        published.uuid,
        expect.objectContaining({ title: 'Corrected title', endAt: '2026-09-10T12:00:00Z' }),
      ),
    );
    expect(screen.queryByText(/End must be in the future/)).not.toBeInTheDocument();
  });

  it.each(audienceCases)('submits %s as %s', async (label, audience) => {
    vi.mocked(publishBanner).mockResolvedValue({ ...published, audience });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Draft content</p>';
    await fireEvent.input(editor);
    await fireEvent.click(screen.getByRole('radio', { name: label }));

    expect(screen.getByRole('radio', { name: label })).toBeChecked();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish now' })).toBeEnabled());
    await fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));

    await waitFor(() => expect(publishBanner).toHaveBeenCalledOnce());
    expect(publishBanner).toHaveBeenCalledWith(expect.objectContaining({ audience }));
  });

  it.each(audienceCases)(
    'reopens a saved %s banner on its stored audience',
    async (label, audience) => {
      render(BannerEditor, {
        props: { view: { kind: 'edit', banner: { ...published, audience } } },
      });

      expect(screen.getByRole('radio', { name: label })).toBeChecked();
    },
  );

  it('treats an audience change alone as a material edit of a published banner', async () => {
    const retargeted = { ...published, audience: 'SIGNED_IN' as const };
    vi.mocked(updatePublishedBanner).mockResolvedValue(retargeted);
    const onsuccess = vi.fn();
    render(BannerEditor, { props: { view: { kind: 'edit', banner: published }, onsuccess } });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await fireEvent.click(screen.getByRole('radio', { name: 'Signed-in users' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onsuccess).toHaveBeenCalledWith(retargeted));
    expect(updatePublishedBanner).toHaveBeenCalledWith(
      published.uuid,
      expect.objectContaining({ audience: 'SIGNED_IN' }),
    );
  });

  it('submits multiple exact, subtree, and parameterized targets without a route allowlist', async () => {
    const targeted = {
      ...published,
      pageTargets: [
        { kind: 'EXACT' as const, path: '/removed-deployment-route' },
        { kind: 'SUBTREE' as const, path: '/admin' },
        { kind: 'PARAMETERIZED' as const, path: '/studies/[study]' },
      ],
    };
    vi.mocked(publishBanner).mockResolvedValue(targeted);
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Targeted content</p>';
    await fireEvent.input(editor);
    await fireEvent.click(screen.getByRole('radio', { name: 'Specific pages' }));

    for (let index = 0; index < 3; index++) {
      await fireEvent.click(screen.getByRole('button', { name: 'Add page target' }));
    }
    await fireEvent.change(screen.getByRole('combobox', { name: 'Target 1 type' }), {
      target: { value: 'EXACT' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 1 path' }), {
      target: { value: '/removed-deployment-route' },
    });
    await fireEvent.change(screen.getByRole('combobox', { name: 'Target 2 type' }), {
      target: { value: 'SUBTREE' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 2 path' }), {
      target: { value: '/admin' },
    });
    await fireEvent.change(screen.getByRole('combobox', { name: 'Target 3 type' }), {
      target: { value: 'PARAMETERIZED' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 3 path' }), {
      target: { value: '/studies/[study]' },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));

    await waitFor(() => expect(publishBanner).toHaveBeenCalledOnce());
    expect(publishBanner).toHaveBeenCalledWith(
      expect.objectContaining({ pageTargets: targeted.pageTargets }),
    );
  });

  it('validates unsupported parameter syntax and keeps the edit dirty', async () => {
    const unsaved = new UnsavedChanges();
    render(UnsavedChangesHost, {
      props: { child: BannerEditor, props: { view: { kind: 'edit', banner: published } }, unsaved },
    });
    await fireEvent.click(screen.getByRole('radio', { name: 'Specific pages' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Add page target' }));
    await fireEvent.change(screen.getByRole('combobox', { name: 'Target 1 type' }), {
      target: { value: 'PARAMETERIZED' },
    });
    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 1 path' }), {
      target: { value: '/studies/[...rest]' },
    });

    expect(
      screen.getByText('Only plain [name] parameter segments are supported.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    const proceed = vi.fn();
    unsaved.request('Branding', proceed);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Discard them to open Branding');
    expect(proceed).not.toHaveBeenCalled();
  });

  it('adds an empty page target that requires an intentional path', async () => {
    render(BannerEditor);
    await fireEvent.click(screen.getByRole('radio', { name: 'Specific pages' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Add page target' }));

    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveFocus();
    expect(screen.getByText('Enter an absolute path starting with /.')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('focuses each newly added page target without changing existing paths', async () => {
    render(BannerEditor);
    await fireEvent.click(screen.getByRole('radio', { name: 'Specific pages' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Add page target' }));
    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 1 path' }), {
      target: { value: '/help' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Add page target' }));

    expect(screen.getByRole('textbox', { name: 'Target 2 path' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveValue('/help');
  });

  it('adopts authoritative target normalization before marking a saved edit clean', async () => {
    const targeted = {
      ...published,
      pageTargets: [{ kind: 'EXACT' as const, path: '/help' }],
    };
    const normalized = {
      ...targeted,
      pageTargets: [{ kind: 'EXACT' as const, path: '/status' }],
    };
    vi.mocked(updatePublishedBanner).mockResolvedValue(normalized);
    const unsaved = new UnsavedChanges();
    render(UnsavedChangesHost, {
      props: { child: BannerEditor, props: { view: { kind: 'edit', banner: targeted } }, unsaved },
    });

    await fireEvent.input(screen.getByRole('textbox', { name: 'Target 1 path' }), {
      target: { value: ' /status/ ' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveValue('/status'),
    );
    const proceed = vi.fn();
    unsaved.request('Branding', proceed);
    expect(proceed).toHaveBeenCalledOnce();
  });

  it('reopens targeted pages and removes individual entries', async () => {
    const targeted = {
      ...published,
      pageTargets: [
        { kind: 'EXACT' as const, path: '/help' },
        { kind: 'SUBTREE' as const, path: '/admin' },
      ],
    };
    render(BannerEditor, { props: { view: { kind: 'edit', banner: targeted } } });

    expect(screen.getByRole('radio', { name: 'Specific pages' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveValue('/help');
    expect(screen.getByRole('textbox', { name: 'Target 2 path' })).toHaveValue('/admin');

    await fireEvent.click(screen.getByRole('button', { name: 'Remove target 1' }));

    expect(screen.getByRole('textbox', { name: 'Target 1 path' })).toHaveValue('/admin');
    expect(screen.queryByRole('textbox', { name: 'Target 2 path' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it.each([
    [1, '/second'],
    [2, '/third'],
    [3, '/second'],
  ])('keeps focus on a remaining path after removing target %i', async (number, path) => {
    render(BannerEditor, {
      props: {
        view: {
          kind: 'edit',
          banner: {
            ...published,
            pageTargets: ['/first', '/second', '/third'].map((path) => ({
              kind: 'EXACT' as const,
              path,
            })),
          },
        },
      },
    });
    const remove = screen.getByRole('button', { name: `Remove target ${number}` });
    remove.focus();
    await fireEvent.click(remove);

    await waitFor(() => {
      expect(document.activeElement).toHaveValue(path);
      expect(document.activeElement).toHaveAttribute('type', 'text');
    });
  });

  it('focuses Add page target after removing the final target', async () => {
    render(BannerEditor, {
      props: {
        view: {
          kind: 'edit',
          banner: { ...published, pageTargets: [{ kind: 'EXACT', path: '/help' }] },
        },
      },
    });
    const remove = screen.getByRole('button', { name: 'Remove target 1' });
    remove.focus();
    await fireEvent.click(remove);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add page target' })).toHaveFocus(),
    );
    expect(screen.getByText('Add at least one page target.').parentElement).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });

  it('asks before discarding a dirty editor through its cancel action', async () => {
    const oncancel = vi.fn();
    render(BannerEditor, { props: { oncancel } });
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Unsaved content</p>';
    await fireEvent.input(editor);

    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('heading', { name: 'Unsaved Changes' })).toBeInTheDocument();
    expect(oncancel).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(oncancel).toHaveBeenCalledOnce();
  });

  it('merges a dirty tab change into the open editor confirmation', async () => {
    const unsaved = new UnsavedChanges();
    const oncancel = vi.fn();
    render(UnsavedChangesHost, { props: { child: BannerEditor, props: { oncancel }, unsaved } });
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Unsaved content</p>';
    await fireEvent.input(editor);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const proceed = vi.fn();
    unsaved.request('Branding', proceed);
    flushSync();

    expect(screen.getAllByRole('heading', { name: 'Unsaved Changes' })).toHaveLength(1);
    expect(screen.getByRole('dialog')).toHaveTextContent('Discard them to open Branding');
    expect(screen.queryByTestId('ui-modal-close')).not.toBeInTheDocument();
    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toHaveTextContent('Discard them to open Branding');
    await fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(proceed).not.toHaveBeenCalled();

    unsaved.request('Branding', proceed);
    flushSync();
    expect(screen.getByRole('dialog')).toHaveTextContent('Discard them to open Branding');
    expect(screen.getAllByRole('heading', { name: 'Unsaved Changes' })).toHaveLength(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(proceed).toHaveBeenCalledOnce();
    expect(oncancel).not.toHaveBeenCalled();
  });

  it('leaves external unloads to the native prompt without disabling later navigation guards', async () => {
    let guard: ((navigation: Record<string, unknown>) => void) | undefined;
    navigation.beforeNavigate.mockImplementation((callback) => {
      guard = callback;
    });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Unsaved content</p>';
    await fireEvent.input(editor);
    const cancelExternal = vi.fn();

    guard?.({ to: null, willUnload: true, cancel: cancelExternal });

    expect(cancelExternal).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Unsaved Changes' })).not.toBeInTheDocument();

    const cancelInternal = vi.fn();
    guard?.({
      to: { url: new URL('http://localhost/help') },
      willUnload: false,
      cancel: cancelInternal,
    });

    expect(cancelInternal).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Unsaved Changes' })).toBeInTheDocument(),
    );
  });

  it('discards a pending navigation through the captured destination', async () => {
    let guard: ((navigation: Record<string, unknown>) => void) | undefined;
    navigation.beforeNavigate.mockImplementation((callback) => {
      guard = callback;
    });
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Unsaved content</p>';
    await fireEvent.input(editor);
    const cancel = vi.fn();

    guard?.({
      to: { url: new URL('http://localhost/help?from=banner#guide') },
      willUnload: false,
      cancel,
    });
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    await fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));

    expect(cancel).toHaveBeenCalledOnce();
    expect(navigation.goto).toHaveBeenCalledWith('/help?from=banner#guide');
  });

  it('keeps allowed whitespace and blank paragraphs without rebuilding the editor', async () => {
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });

    editor.innerHTML = '<p>First&nbsp;sentence with  two spaces<br></p><p><br></p>';
    await fireEvent.input(editor);

    await waitFor(() => expect(editor.querySelectorAll('p')).toHaveLength(2));
    expect(editor.querySelector('p')?.textContent?.replaceAll('\u00a0', ' ')).toBe(
      'First sentence with  two spaces',
    );
    const preview = screen.getByRole('region', { name: 'Site announcement' });
    expect(preview.querySelectorAll('p')).toHaveLength(2);
    expect(preview.querySelector('p')?.textContent).toBe('First sentence with  two spaces');
  });

  it('keeps a failed published correction in the editor', async () => {
    vi.mocked(updatePublishedBanner).mockRejectedValue(new Error('private server detail'));
    render(BannerEditor, { props: { view: { kind: 'edit', banner: published } } });
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML = '<p>Keep this correction</p>';
    await fireEvent.input(editor);
    await fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updatePublishedBanner).toHaveBeenCalledOnce());
    expect(editor).toHaveTextContent('Keep this correction');
    expect(toaster.error).toHaveBeenCalledWith({
      title: 'Banner could not be updated',
      description: 'The changes were not saved. Check your connection and try again.',
    });
  });

  it('reconciles sanitizer-stripped pasted markup into the editor and preview', async () => {
    render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });

    editor.innerHTML =
      '<h1 class="ql-align-center">Visible heading</h1><p>Safe ql-align-center<img src="https://example.org/tracker.png"></p>';
    await fireEvent.input(editor);

    await waitFor(() => {
      expect(editor.querySelector('h1')).not.toBeInTheDocument();
      expect(editor.querySelector('img')).not.toBeInTheDocument();
      expect(editor).toHaveTextContent('Visible headingSafe ql-align-center');
    });
    const preview = screen.getByRole('region', { name: 'Site announcement' });
    expect(preview).toHaveTextContent('Visible headingSafe ql-align-center');
    expect(preview).not.toHaveTextContent('text-center');
    expect(preview.querySelector('h1')).not.toBeInTheDocument();
    expect(preview.querySelector('img')).not.toBeInTheDocument();
  });

  it.each(['http://example.org', '//example.org', 'javascript:alert(1)', 'data:text/html,test'])(
    'announces removal of an unsupported %s link while preserving its text',
    async (href) => {
      const { container } = render(BannerEditor);
      const editor = await screen.findByRole('textbox', { name: 'Banner content' });
      const feedback = container.querySelector('#banner-content-help [aria-atomic="true"]');
      expect(feedback).toHaveTextContent(/^$/);
      editor.innerHTML = `<p><a href="${href}">More information</a></p>`;
      await fireEvent.input(editor);

      await waitFor(() => {
        expect(feedback).toHaveTextContent(
          'An unsupported link was removed. Use a relative path, an HTTPS link, or an email link.',
        );
        expect(editor.querySelector('a[href]')).toBeNull();
      });
      expect(feedback).toHaveAttribute('aria-live', 'polite');
      expect(editor).toHaveTextContent('More information');

      editor.innerHTML = '<p><strong>Accepted edit</strong></p>';
      await fireEvent.input(editor);
      await waitFor(() => expect(feedback).toHaveTextContent(/^$/));
    },
  );

  it('announces the number of removed links and keeps an accepted link', async () => {
    const { container } = render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });
    editor.innerHTML =
      '<p><a href="http://example.org">First</a> and <a href="//example.org">Second</a> with <a href="/help">Help</a></p>';
    await fireEvent.input(editor);

    const feedback = container.querySelector('#banner-content-help [aria-atomic="true"]');
    await waitFor(() => {
      expect(feedback).toHaveTextContent(
        '2 unsupported links were removed. Use a relative path, an HTTPS link, or an email link.',
      );
      expect(editor.querySelectorAll('a[href]')).toHaveLength(1);
    });
    expect(editor.querySelector('a[href]')).toHaveAttribute('href', '/help');
    expect(editor).toHaveTextContent('First and Second with Help');
  });

  it.each(['/help', 'https://example.org', 'mailto:help@example.org'])(
    'keeps supported %s links without a removal announcement',
    async (href) => {
      const { container } = render(BannerEditor);
      const editor = await screen.findByRole('textbox', { name: 'Banner content' });
      editor.innerHTML = `<p><a href="${href}" target="_blank">More information</a></p>`;
      await fireEvent.input(editor);

      await waitFor(() =>
        expect(
          screen.getByRole('region', { name: 'Site announcement' }).querySelector('a'),
        ).toHaveAttribute('href', href),
      );
      expect(editor.querySelector('a')).toHaveAttribute('href', href);
      expect(
        container.querySelector('#banner-content-help [aria-atomic="true"]'),
      ).toHaveTextContent(/^$/);
    },
  );

  it('counts title characters against the 120-character limit', async () => {
    const { container } = render(BannerEditor);
    const title = screen.getByRole('textbox', { name: 'Title' });
    const titleHelp = container.querySelector('#banner-title-help');

    expect(title).toHaveAttribute('maxlength', '120');
    expect(title).toHaveAccessibleDescription('0/120 characters.');
    expect(titleHelp).not.toHaveAttribute('aria-live');

    await fireEvent.input(title, { target: { value: 'Planned maintenance' } });

    expect(title).toHaveAccessibleDescription('19/120 characters.');
  });

  it('announces the over-limit explanation without announcing every character count', async () => {
    const { container } = render(BannerEditor);
    const editor = await screen.findByRole('textbox', { name: 'Banner content' });

    editor.innerHTML = `<p>${'x'.repeat(5_001)}</p>`;
    await fireEvent.input(editor);

    const contentHelp = container.querySelector('#banner-content-help');
    await waitFor(() => {
      expect(contentHelp).toHaveTextContent(
        'Content exceeds the 5,000-character limit. Shorten it before publishing.',
      );
    });
    const overLimitExplanation = screen.getByText(
      'Content exceeds the 5,000-character limit. Shorten it before publishing.',
    );
    expect(editor).toHaveAttribute('aria-describedby', 'banner-content-help');
    expect(contentHelp).not.toHaveAttribute('aria-live');
    expect(overLimitExplanation).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeDisabled();
  });
});

it('blocks equal schedule instants when editing changes the timestamp serialization', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-09-10T11:00:00Z').getTime());
  render(BannerEditor, {
    view: {
      kind: 'edit',
      banner: {
        ...published,
        startAt: '2026-09-10T12:00:00Z',
        endAt: '2026-09-10T13:00:00Z',
      },
    },
  });
  const end = screen.getByLabelText('End') as HTMLInputElement;
  await fireEvent.input(screen.getByLabelText('Start'), { target: { value: end.value } });
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(
    screen.getByText('End must be after Start — this banner would never be shown.'),
  ).toBeInTheDocument();
  expect(updatePublishedBanner).not.toHaveBeenCalled();
});

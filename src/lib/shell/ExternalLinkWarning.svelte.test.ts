// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';

vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { confirmExternalNavigation: true },
    branding: {
      applicationName: 'PIC-SURE-TEST',
      externalLinkWarning: {},
    },
  },
}));

vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createLog: vi.fn((eventType: any, action: any, metadata: any) => ({
    event_type: eventType,
    action,
    metadata,
  })),
}));

import ExternalLinkWarning, { openExternal } from '#lib/shell/ExternalLinkWarning.svelte';
import { config } from '#lib/config/config.svelte.ts';
import { log } from '#lib/telemetry/logger.ts';

const emptyWarningConfig = () => ({
  title: '',
  message: '',
  newTabMessage: '',
  okText: '',
  cancelText: '',
});

const NEW_TAB_MESSAGE =
  "You're about to visit an external website, which will open in a new tab in your browser. Your PIC-SURE session will stay open in this tab, so you can return anytime.";
const LEAVE_MESSAGE = 'Are you sure you want to leave PIC-SURE-TEST?';

const EXTERNAL_URL = 'https://example.org/page';

function insertAnchor(attributes: Record<string, string>): HTMLAnchorElement {
  const anchor = document.createElement('a');
  Object.entries(attributes).forEach(([name, value]) => anchor.setAttribute(name, value));
  anchor.textContent = 'test link';
  document.body.appendChild(anchor);
  return anchor;
}

function actionsLogged(suffix: string) {
  return vi
    .mocked(log)
    .mock.calls.filter(([event]) => (event as { action?: string }).action?.endsWith(suffix));
}

let openSpy: ReturnType<typeof vi.spyOn>;
let assignSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  config.branding.externalLinkWarning = emptyWarningConfig();
  vi.mocked(log).mockClear();
  openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
  assignSpy = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll('a').forEach((anchor) => anchor.remove());
});

describe('ExternalLinkWarning', () => {
  it('opens the modal with default title and prevents navigation on external link click', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await fireEvent(anchor, event);

    expect(screen.getByTestId('app-external-link-warning')).toBeInTheDocument();
    expect(screen.getByText('Leaving PIC-SURE-TEST')).toBeInTheDocument();
    expect(screen.getByText(/Are you sure you want to leave PIC-SURE-TEST\?/)).toBeInTheDocument();
    expect(event.defaultPrevented).toBe(true);
  });

  it('cancel closes the modal without navigating', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    await fireEvent.click(anchor);
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText('Leaving PIC-SURE-TEST')).not.toBeInTheDocument();
    expect(openSpy).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('OK opens a new tab for target="_blank" links, saying the session stays open', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL, target: '_blank' });

    await fireEvent.click(anchor);
    expect(screen.getByText(NEW_TAB_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(LEAVE_MESSAGE)).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(openSpy).toHaveBeenCalledWith(EXTERNAL_URL, '_blank', 'noopener,noreferrer');
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('OK navigates in the same tab for plain links, with the leave prompt', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    await fireEvent.click(anchor);
    expect(screen.getByText(LEAVE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(NEW_TAB_MESSAGE)).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(assignSpy).toHaveBeenCalledWith(EXTERNAL_URL);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('treats modifier clicks as new tab navigation', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    await fireEvent.click(anchor, { metaKey: true });
    await fireEvent.click(screen.getByRole('button', { name: 'OK' }));

    expect(openSpy).toHaveBeenCalledWith(EXTERNAL_URL, '_blank', 'noopener,noreferrer');
  });

  it('treats middle clicks as new tab navigation', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    await fireEvent(
      anchor,
      new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }),
    );
    await fireEvent.click(screen.getByRole('button', { name: 'OK' }));

    expect(openSpy).toHaveBeenCalledWith(EXTERNAL_URL, '_blank', 'noopener,noreferrer');
  });

  it('ignores same-host, download, and mailto links', async () => {
    render(ExternalLinkWarning);
    const sameHost = insertAnchor({ href: `${window.location.origin}/internal` });
    const download = insertAnchor({ href: EXTERNAL_URL, download: '' });
    const mailto = insertAnchor({ href: 'mailto:someone@example.org' });

    for (const anchor of [sameHost, download, mailto]) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      await fireEvent(anchor, event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(screen.queryByTestId('app-external-link-warning')).not.toBeInTheDocument();
  });

  it('logs warning_shown, cancelled, and confirmed navigation events', async () => {
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL, target: '_blank' });

    await fireEvent.click(anchor);
    expect(log).toHaveBeenCalledWith({
      event_type: 'NAVIGATION',
      action: 'external_link.warning_shown',
      metadata: { url: EXTERNAL_URL, newTab: true },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(log).toHaveBeenCalledWith({
      event_type: 'NAVIGATION',
      action: 'external_link.cancelled',
      metadata: { url: EXTERNAL_URL },
    });

    await fireEvent.click(anchor);
    await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(log).toHaveBeenCalledWith(
      {
        event_type: 'NAVIGATION',
        action: 'external_link.confirmed',
        metadata: { url: EXTERNAL_URL, newTab: true },
      },
      { keepalive: true },
    );
    expect(actionsLogged('cancelled')).toHaveLength(1);
  });

  // Firefox's window.open() spins the event loop, so Svelte's pending effects flush
  // part way through proceed() rather than after it returns. flushSync() inside the
  // window.open mock reproduces that ordering: before the fix, confirming logged
  // external_link.confirmed and then external_link.cancelled (ALS-12908).
  it('does not log a cancel when navigation flushes pending effects mid-confirm', async () => {
    openSpy.mockImplementation(() => {
      flushSync();
      return null;
    });
    assignSpy.mockImplementation(() => flushSync());
    render(ExternalLinkWarning);

    for (const target of ['_blank', '_self']) {
      const anchor = insertAnchor({ href: EXTERNAL_URL, target });
      await fireEvent.click(anchor);
      await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
      anchor.remove();
    }

    expect(actionsLogged('confirmed')).toHaveLength(2);
    expect(actionsLogged('cancelled')).toHaveLength(0);
  });

  it('uses configured strings when provided', async () => {
    config.branding.externalLinkWarning = {
      ...emptyWarningConfig(),
      title: 'Custom title',
      message: 'Custom message',
      okText: 'Continue',
      cancelText: 'Stay',
    };
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL });

    await fireEvent.click(anchor);

    expect(screen.getByText('Custom title')).toBeInTheDocument();
    expect(screen.getByText(/Custom message/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stay' })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(assignSpy).toHaveBeenCalledWith(EXTERNAL_URL);
  });

  it('shows a configured new-tab message in place of the configured message', async () => {
    config.branding.externalLinkWarning = {
      ...emptyWarningConfig(),
      message: 'Custom message',
      newTabMessage: 'Custom new-tab message',
    };
    render(ExternalLinkWarning);
    const anchor = insertAnchor({ href: EXTERNAL_URL, target: '_blank' });

    await fireEvent.click(anchor);

    expect(screen.getByText('Custom new-tab message')).toBeInTheDocument();
    expect(screen.queryByText(/Custom message/)).not.toBeInTheDocument();
  });

  describe('openExternal', () => {
    const dialog = () => screen.queryByTestId('app-external-link-warning');

    it('closes the confirmation when its signal aborts, so OK can no longer open the url', async () => {
      render(ExternalLinkWarning);
      const controller = new AbortController();
      openExternal(EXTERNAL_URL, EXTERNAL_URL, controller.signal);
      flushSync();
      expect(dialog()).toBeInTheDocument();

      controller.abort();

      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      expect(openSpy).not.toHaveBeenCalled();
    });

    it('shows nothing for a signal that has already aborted', () => {
      render(ExternalLinkWarning);
      openExternal(EXTERNAL_URL, EXTERNAL_URL, AbortSignal.abort());
      flushSync();

      expect(dialog()).not.toBeInTheDocument();
      expect(actionsLogged('warning_shown')).toHaveLength(0);
    });

    it('leaves a later confirmation open when an earlier signal aborts', async () => {
      render(ExternalLinkWarning);
      const controller = new AbortController();
      openExternal(EXTERNAL_URL, EXTERNAL_URL, controller.signal);
      openExternal('https://example.org/later');
      controller.abort();
      flushSync();

      await fireEvent.click(screen.getByRole('button', { name: 'OK' }));
      expect(openSpy).toHaveBeenCalledExactlyOnceWith(
        'https://example.org/later',
        '_blank',
        'noopener,noreferrer',
      );
    });

    it('drops a pending confirmation when the warning unmounts', () => {
      const { unmount } = render(ExternalLinkWarning);
      openExternal(EXTERNAL_URL);
      flushSync();
      unmount();

      render(ExternalLinkWarning);
      flushSync();

      expect(dialog()).not.toBeInTheDocument();
    });
  });
});

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
  getSignedUrl: vi.fn(),
  log: vi.fn(),
  toastError: vi.fn(),
  features: { explorer: { allowDownload: true }, confirmExternalNavigation: false },
  explorePage: {
    analysisSteps: { workspace: 'Create a workspace.' },
    goTo: { links: [] as { title: string; url: string }[] },
    pfbExportUrls: [] as { title: string; url: string }[],
  },
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/api/picsure/query.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/query.ts')>()),
  getSignedUrl: mocks.getSignedUrl,
}));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { error: mocks.toastError } }));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: mocks.log,
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: mocks.features,
    branding: {
      applicationName: 'PIC-SURE',
      explorePage: mocks.explorePage,
      externalLinkWarning: { newTabMessage: 'Opens in a new tab.' },
    },
  },
}));

import PfbExport from '#lib/explorer/export/PfbExport.svelte';
import ExternalLinkWarning from '#lib/shell/ExternalLinkWarning.svelte';
import { exportState } from '#lib/explorer/export/export.svelte.ts';
import { ExportStatusError } from '#lib/api/picsure/query.ts';
import { session } from '#lib/auth/session.svelte.ts';

const SEND_TEXT =
  'Send your PFB file to your workspace. The platform opens in a new tab and imports the file.';

const steps = () => screen.queryAllByTestId('analysis-step');
const stepText = (step: HTMLElement) => step.firstElementChild?.textContent?.trim();

beforeEach(() => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  mocks.features.explorer.allowDownload = true;
  mocks.features.confirmExternalNavigation = false;
  mocks.explorePage.analysisSteps.workspace = 'Create a workspace.';
  mocks.explorePage.pfbExportUrls = [
    { title: 'Terra', url: 'https://terra.example/import?url=' },
    { title: 'Seven Bridges', url: 'https://sb.example/import?url=' },
  ];
  exportState.setDatasetId('dataset-1');
});

afterEach(() => {
  cleanup();
  exportState.resetStepper();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('steps', () => {
  it('numbers the workspace step, then the send step with the export buttons inside it', () => {
    render(PfbExport);

    expect(steps().map(stepText)).toEqual(['STEP 1: Create a workspace.', `STEP 2: ${SEND_TEXT}`]);
    const send = steps()[1];
    expect(within(send).getByRole('button', { name: 'Export to Terra' })).toBeTruthy();
    expect(within(send).getByRole('button', { name: 'Export to Seven Bridges' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });

  it('makes the send step STEP 1 when there is no workspace step', () => {
    mocks.explorePage.analysisSteps.workspace = '';
    render(PfbExport);

    expect(steps().map(stepText)).toEqual([`STEP 1: ${SEND_TEXT}`]);
  });

  it('points to the download when no export platforms are configured', () => {
    mocks.explorePage.pfbExportUrls = [];
    render(PfbExport);

    expect(steps().map(stepText)).toEqual([
      'STEP 1: Create a workspace.',
      'STEP 2: Download your PFB file with the button below, then upload it to your workspace.',
    ]);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('drops the send step when there is neither a platform nor a download', () => {
    mocks.explorePage.pfbExportUrls = [];
    mocks.features.explorer.allowDownload = false;
    render(PfbExport);

    expect(steps().map(stepText)).toEqual(['STEP 1: Create a workspace.']);
  });
});

describe('export buttons', () => {
  const platforms = [
    { clicked: 'Terra', other: 'Seven Bridges' },
    { clicked: 'Seven Bridges', other: 'Terra' },
  ];

  it.each(platforms)(
    'shows the loading state only on the clicked $clicked button',
    async ({ clicked, other }) => {
      mocks.getSignedUrl.mockReturnValue(new Promise(() => {}));
      render(PfbExport);

      await fireEvent.click(screen.getByRole('button', { name: `Export to ${clicked}` }));

      const busy = screen.getByRole('button', { name: `Exporting to ${clicked}` });
      expect(busy).toHaveAttribute('aria-busy', 'true');
      expect(busy).toHaveTextContent('Exporting…');
      expect(busy).toBeDisabled();

      const idle = screen.getByRole('button', { name: `Export to ${other}` });
      expect(idle).not.toHaveAttribute('aria-busy');
      expect(idle).not.toHaveTextContent('Exporting');
      expect(idle).toBeDisabled();
    },
  );

  it('logs the export and, with no external-link confirmation, opens the platform with the signed URL at once', async () => {
    let resolveSignedUrl: (value: string) => void = () => {};
    mocks.getSignedUrl.mockReturnValue(new Promise((resolve) => (resolveSignedUrl = resolve)));
    render(PfbExport);

    await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
    expect(screen.getByRole('button', { name: 'Exporting to Terra' })).toBeDisabled();
    expect(mocks.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'export.pfb_signed_url',
        metadata: { platform: 'Terra', datasetId: 'dataset-1' },
      }),
    );
    expect(mocks.getSignedUrl).toHaveBeenCalledWith('dataset-1');
    resolveSignedUrl('https://signed.example/file.avro');

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export to Terra' })).toBeEnabled(),
    );
    expect(window.open).toHaveBeenCalledWith(
      'https://terra.example/import?url=' + encodeURIComponent('https://signed.example/file.avro'),
      '_blank',
      'noopener,noreferrer',
    );
    expect(screen.getByRole('button', { name: 'Export to Seven Bridges' })).toBeEnabled();
    expect(screen.queryByText('Exporting…')).not.toBeInTheDocument();
  });

  describe('with the external-link confirmation', () => {
    const signedUrl = 'https://signed.example/file.avro?X-Amz-Signature=secret';
    const platformUrl = 'https://terra.example/import?url=' + encodeURIComponent(signedUrl);
    const dialog = () => screen.queryByTestId('app-external-link-warning');

    beforeEach(() => {
      mocks.features.confirmExternalNavigation = true;
      render(ExternalLinkWarning);
    });

    it('asks only once the signed URL has arrived, saying the platform opens in a new tab', async () => {
      let resolveSignedUrl: (value: string) => void = () => {};
      mocks.getSignedUrl.mockReturnValue(new Promise((resolve) => (resolveSignedUrl = resolve)));
      render(PfbExport);

      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
      expect(dialog()).not.toBeInTheDocument();

      resolveSignedUrl(signedUrl);

      await waitFor(() => expect(dialog()).toHaveTextContent('Opens in a new tab.'));
      expect(window.open).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Export to Terra' })).toBeEnabled();
    });

    it('opens the platform with the signed URL on OK, logging the platform without the signed URL', async () => {
      mocks.getSignedUrl.mockResolvedValue(signedUrl);
      render(PfbExport);

      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
      await fireEvent.click(await screen.findByRole('button', { name: 'OK' }));

      expect(window.open).toHaveBeenCalledExactlyOnceWith(
        platformUrl,
        '_blank',
        'noopener,noreferrer',
      );
      const loggedUrls = mocks.log.mock.calls
        .map(([entry]) => entry.metadata?.url)
        .filter((url) => url !== undefined);
      expect(loggedUrls).toEqual([
        'https://terra.example/import?url=',
        'https://terra.example/import?url=',
      ]);
    });

    it('closes the confirmation when the session ends, so OK can no longer send the signed URL', async () => {
      mocks.getSignedUrl.mockResolvedValue(signedUrl);
      render(PfbExport);
      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
      await screen.findByRole('button', { name: 'OK' });

      session.removeToken();

      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      expect(window.open).not.toHaveBeenCalled();
    });

    it('asks nothing when the session ended while the signed URL was on its way', async () => {
      let resolveSignedUrl: (value: string) => void = () => {};
      mocks.getSignedUrl.mockReturnValue(new Promise((resolve) => (resolveSignedUrl = resolve)));
      render(PfbExport);
      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));

      session.removeToken();
      resolveSignedUrl(signedUrl);

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Export to Terra' })).toBeEnabled(),
      );
      expect(dialog()).not.toBeInTheDocument();
    });

    it('closes the confirmation when the export leaves the page', async () => {
      mocks.getSignedUrl.mockResolvedValue(signedUrl);
      const { unmount } = render(PfbExport);
      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
      await screen.findByRole('button', { name: 'OK' });

      unmount();

      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    });

    it('asks nothing on another page when the export left while the signed URL was on its way', async () => {
      let resolveSignedUrl: (value: string) => void = () => {};
      mocks.getSignedUrl.mockReturnValue(new Promise((resolve) => (resolveSignedUrl = resolve)));
      const { unmount } = render(PfbExport);
      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));

      unmount();
      resolveSignedUrl(signedUrl);

      await new Promise((resolve) => setTimeout(resolve));
      expect(dialog()).not.toBeInTheDocument();
      expect(mocks.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'external_link.warning_shown' }),
      );
    });

    it('opens nothing on Cancel', async () => {
      mocks.getSignedUrl.mockResolvedValue(signedUrl);
      render(PfbExport);

      await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));
      await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      expect(window.open).not.toHaveBeenCalled();
    });
  });

  it('shows an error toast when the signed URL request fails', async () => {
    mocks.getSignedUrl.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(PfbExport);

    await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith({
        title: 'Export failed. Please try again.',
        closable: true,
      }),
    );
    expect(window.open).not.toHaveBeenCalled();
  });

  it('shows no error when the end of the session cut the request short', async () => {
    mocks.getSignedUrl.mockRejectedValue(
      new DOMException('The operation was aborted.', 'AbortError'),
    );
    render(PfbExport);

    await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export to Terra' })).toBeEnabled(),
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('says the export is not ready when the wait for it runs out', async () => {
    mocks.getSignedUrl.mockRejectedValue(new ExportStatusError('QUEUED'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(PfbExport);

    await fireEvent.click(screen.getByRole('button', { name: 'Export to Terra' }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith({
        title: 'Export not ready. Status: QUEUED',
        closable: true,
      }),
    );
    expect(window.open).not.toHaveBeenCalled();
  });
});

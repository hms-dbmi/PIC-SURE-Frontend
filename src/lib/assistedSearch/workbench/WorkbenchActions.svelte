<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import Popover from '#lib/ui/popover/Popover.svelte';
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import { createLog, log } from '#lib/telemetry/logger.ts';

  import type { ReportState } from '../model/types.ts';
  import { closeWorkbenchSession, downloadCode, type DownloadFormat } from './api.ts';

  interface Props {
    conversationId: string | null;
    /** A reply in the thread has cells whose session is still open. */
    open: boolean;
    closed: boolean;
    busy: boolean;
    onclosed: () => void;
    /** Whether a draft report can be asked for or downloaded; neither is offered without it. */
    report?: ReportState;
    onreport?: () => void;
    /** Whether to offer the actions, or only say when the session is closed. */
    controls?: boolean;
  }

  let {
    conversationId,
    open,
    closed,
    busy,
    onclosed,
    report,
    onreport,
    controls = true,
  }: Props = $props();

  const FILE_NAMES: Record<DownloadFormat, string> = {
    ipynb: 'analysis.ipynb',
    py: 'analysis.py',
    report: 'draft-report.ipynb',
  };

  const CODE_NOTE =
    'Downloaded the code only. Outputs (tables, figures and printed results) are not included.';
  const REPORT_NOTE =
    'Downloaded the draft report. It contains results, so share it only as the rules for this data allow.';

  const FORMATS: { format: DownloadFormat; label: string }[] = [
    { format: 'ipynb', label: 'Notebook (.ipynb)' },
    { format: 'py', label: 'Python (.py)' },
  ];

  const action =
    'rounded-md px-2 py-1.5 hover:bg-surface-100-900 focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-50';

  let working = $state(false);
  let confirmClose = $state(false);
  let error = $state('');
  let downloaded = $state<DownloadFormat | undefined>();

  const status = (e: unknown) => (e as { status?: number } | undefined)?.status;
  const serviceMessage = (e: unknown) => {
    const message = (e as { body?: { message?: unknown } } | undefined)?.body?.message;
    return typeof message === 'string' && message ? message : '';
  };

  function save(bytes: ArrayBuffer, name: string) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function download(format: DownloadFormat) {
    if (!conversationId || working) return;
    working = true;
    error = '';
    downloaded = undefined;
    log(createLog('DOWNLOAD', 'chat.workbench.download', { format }));
    try {
      save(await downloadCode(conversationId, format), FILE_NAMES[format]);
      downloaded = format;
    } catch (e) {
      const what = format === 'report' ? 'report' : 'code';
      error =
        status(e) === 404
          ? `The analysis session has ended, so there is no ${what} to download.`
          : status(e) === 422 && serviceMessage(e)
            ? serviceMessage(e)
            : `The ${what} could not be downloaded. Try again.`;
    } finally {
      working = false;
    }
  }

  async function closeSession() {
    working = true;
    error = '';
    downloaded = undefined;
    log(createLog('CHAT', 'chat.workbench.close'));
    try {
      await closeWorkbenchSession();
      onclosed();
    } catch {
      error = 'The session could not be closed. Try again.';
    } finally {
      working = false;
    }
  }
</script>

{#if open && controls}
  <div class="flex flex-wrap items-center gap-1 text-sm" data-testid="workbench-actions">
    <Popover
      role="dialog"
      label="Download code"
      placement="bottom"
      data-testid="workbench-download"
    >
      {#snippet trigger(props)}
        <Button {...props} variant="none" size="none" class={action} disabled={busy || working}
          >Download code <i class="fas fa-caret-down" aria-hidden="true"></i></Button
        >
      {/snippet}
      {#snippet children(dismiss)}
        <div class="flex flex-col items-start">
          {#each FORMATS as { format, label } (format)}
            <Button
              variant="none"
              size="none"
              class={action}
              disabled={busy || working}
              onclick={() => {
                dismiss();
                download(format);
              }}
              data-testid="workbench-download-{format}">{label}</Button
            >
          {/each}
        </div>
      {/snippet}
    </Popover>
    {#if report === 'ready'}
      <Button
        variant="none"
        size="none"
        class={action}
        disabled={busy || working}
        onclick={() => download('report')}
        data-testid="workbench-download-report">Download draft report</Button
      >
    {:else if report === 'available'}
      <Button
        variant="none"
        size="none"
        class={action}
        disabled={busy || working}
        onclick={() => onreport?.()}
        data-testid="workbench-report">Draft report</Button
      >
    {/if}
    <Button
      variant="none"
      size="none"
      class={action}
      disabled={busy || working}
      onclick={() => (confirmClose = true)}
      data-testid="workbench-close">Close session</Button
    >
    {#if downloaded}
      <p class="m-0 w-full text-xs" role="status" data-testid="workbench-download-note">
        {downloaded === 'report' ? REPORT_NOTE : CODE_NOTE}
      </p>
    {/if}
    {#if error}
      <p
        class="m-0 w-full text-xs text-error-600-400"
        role="alert"
        data-testid="workbench-action-error"
      >
        {error}
      </p>
    {/if}
  </div>
{:else if closed}
  <p class="m-0 px-2 py-1 text-sm" role="status" data-testid="workbench-session-closed">
    The analysis session is closed. Its results no longer open. Ask for another analysis to start a
    new one.
  </p>
{/if}

<ConfirmDialog
  bind:open={confirmClose}
  title="Close the analysis session"
  confirmLabel="Close session"
  onconfirm={closeSession}
>
  <p>
    Close the session? Its loaded data and results are removed and no longer open. The code stays in
    the chat, and you can start a new session by asking for another analysis.
  </p>
</ConfirmDialog>

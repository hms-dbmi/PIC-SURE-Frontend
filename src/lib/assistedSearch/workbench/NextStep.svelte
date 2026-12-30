<script lang="ts">
  import Button from '#lib/ui/Button.svelte';

  import type { ReportState } from '../model/types.ts';
  import { downloadFile } from './download.ts';

  interface Props {
    conversationId: string | null;
    report: ReportState;
    /** The last reply stopped before the analysis was done. */
    unfinished: boolean;
    oncontinue: () => void;
    onreport: () => void;
  }

  let { conversationId, report, unfinished, oncontinue, onreport }: Props = $props();

  const REPORT_NOTE =
    'Downloaded the draft report. It contains results, so share it only as the rules for this data allow.';

  const question = $derived(
    report === 'ready'
      ? unfinished
        ? 'The assistant has more to do. Continue the analysis, or download the report you have?'
        : 'Your draft report is ready.'
      : unfinished
        ? 'The assistant has more to do. Continue the analysis, or write a report from the results so far?'
        : 'Write up these results as a draft report?',
  );

  // `m-0` undoes the app-wide auto margin on buttons, which would spread them across the row.
  const button =
    'm-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';

  let working = $state(false);
  let error = $state('');
  let downloaded = $state(false);

  async function download() {
    if (!conversationId || working) return;
    working = true;
    error = '';
    downloaded = false;
    error = await downloadFile(conversationId, 'report');
    downloaded = !error;
    working = false;
  }
</script>

<div
  class="flex flex-wrap items-center justify-end gap-2 px-3 pt-3 text-sm"
  data-testid="workbench-next-step"
>
  <p class="m-0 text-right" data-testid="workbench-next-step-question">{question}</p>
  {#if unfinished}
    <Button
      variant="tonal"
      size="sm"
      class={button}
      data-testid="explorer-assistant-continue"
      onclick={oncontinue}>Continue</Button
    >
  {/if}
  {#if report === 'ready'}
    <Button
      size="sm"
      class="glow {button}"
      disabled={working}
      onclick={download}
      data-testid="workbench-download-report">Download draft report</Button
    >
  {:else}
    <Button size="sm" class="glow {button}" onclick={onreport} data-testid="workbench-report"
      >Draft report</Button
    >
  {/if}
  {#if downloaded}
    <p class="m-0 w-full text-right text-xs" role="status" data-testid="workbench-report-note">
      {REPORT_NOTE}
    </p>
  {/if}
  {#if error}
    <p
      class="m-0 w-full text-right text-xs text-error-600-400"
      role="alert"
      data-testid="workbench-report-error"
    >
      {error}
    </p>
  {/if}
</div>

<style>
  @media (prefers-reduced-motion: no-preference) {
    div :global(.glow) {
      animation: glow 1.1s ease-out 3;
    }
  }
  @keyframes glow {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary-500) 60%, transparent);
    }
    to {
      box-shadow: 0 0 0 12px transparent;
    }
  }
</style>

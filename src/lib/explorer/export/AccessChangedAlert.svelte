<script lang="ts">
  import { cardClass, warningMessageClass } from '#lib/ui/surface.ts';

  /** When the export ran before this one, in epoch milliseconds, if the backend reported it. */
  const { previousRunAt }: { previousRunAt?: number } = $props();

  const longDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
  const since = $derived(
    previousRunAt === undefined ? 'your last export' : longDate.format(previousRunAt),
  );
</script>

<div
  role="status"
  data-testid="export-access-changed"
  class="{cardClass} {warningMessageClass} flex gap-3 px-4 py-3 mb-4"
>
  <i class="fa-solid fa-triangle-exclamation mt-1" aria-hidden="true"></i>
  <div>
    <b class="block">Your data access has changed since {since}</b>
    This export ran against the studies you can access today, so it may contain a different set of participants
    than last time. Files you downloaded before are unchanged.
  </div>
</div>

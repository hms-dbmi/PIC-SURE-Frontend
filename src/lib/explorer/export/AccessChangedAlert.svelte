<script lang="ts">
  import Notice from '#lib/ui/Notice.svelte';

  /** When the export ran before this one, in epoch milliseconds, if the backend reported it. */
  const { previousRunAt }: { previousRunAt?: number } = $props();

  const longDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });
  const since = $derived(
    previousRunAt === undefined ? 'your last export' : longDate.format(previousRunAt),
  );
</script>

<Notice
  tone="warning"
  role="status"
  data-testid="export-access-changed"
  class="mb-4"
  title="Your data access has changed since {since}"
>
  This export ran against the studies you can access today, so it may contain a different set of
  participants than last time. Files you downloaded before are unchanged.
</Notice>

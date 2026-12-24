<script lang="ts">
  import Stepper from '#lib/ui/stepper/Stepper.svelte';
  import Step from '#lib/ui/stepper/Step.svelte';
  import type { ComponentProps } from 'svelte';
  const {
    named = false,
    onnext,
    start,
    lockedReason,
  }: {
    named?: boolean;
    onnext?: ComponentProps<typeof Stepper>['onnext'];
    start?: string;
    lockedReason?: string;
  } = $props();
</script>

{#each ['first', 'second'] as stepper (stepper)}
  <section aria-label="{stepper} stepper">
    <Stepper buttonCompleteLabel="Finish {stepper}" {onnext} {start}>
      <Step
        name="one"
        label={named ? 'Cohort Details' : undefined}
        locked={lockedReason !== undefined}
        {lockedReason}><p>{stepper} step one</p></Step
      >
      <Step name="two" label={named ? 'Data Format' : undefined}><p>{stepper} step two</p></Step>
    </Stepper>
  </section>
{/each}

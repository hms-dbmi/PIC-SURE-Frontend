<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import { fade } from 'svelte/transition';
  import { StepperState, setStepper } from '#lib/ui/stepper/stepper.svelte.ts';
  import { tones } from '#lib/ui/surface.ts';

  type StepMethod = (step: number, name: string, state: StepperState) => void;
  /** Resolving to false keeps the stepper on the current step. */
  type NextMethod = (
    step: number,
    name: string,
    state: StepperState,
  ) => void | boolean | Promise<void | boolean>;
  const defaultStep: StepMethod = () => {};

  interface Props {
    buttonCompleteLabel: string;
    /** The name of the step to open at; the first step when unset. */
    start?: string;
    class?: string;
    onnext?: NextMethod;
    onback?: StepMethod;
    oncomplete?: StepMethod;
    children?: Snippet;
  }

  const {
    buttonCompleteLabel = '',
    start,
    class: className = '',
    onnext = defaultStep,
    onback = defaultStep,
    oncomplete = defaultStep,
    children,
  }: Props = $props();

  const stepperState = new StepperState(untrack(() => start));

  async function next(locked: boolean) {
    if (stepperState.pending) return;
    stepperState.pending = true;
    try {
      // Allows any forms to submit before the Step is removed from the DOM:
      // https://github.com/skeletonlabs/skeleton/issues/1328
      await new Promise((resolve) => setTimeout(resolve));

      if (locked) return;
      const step = stepperState.current + 1;
      const name = stepperState.stepMap[step];
      if ((await onnext(step, name, stepperState)) === false) return;

      stepperState.current = step;
    } finally {
      stepperState.pending = false;
    }
  }

  function back() {
    if (stepperState.pending) return;
    const step = stepperState.current === 0 ? 0 : stepperState.current - 1;
    const name = stepperState.stepMap[step];
    onback(step, name, stepperState);
    stepperState.current = step;
  }

  function complete(stepIndex: number, locked: boolean) {
    if (locked) return;

    oncomplete(stepIndex, stepperState.stepMap[stepIndex], stepperState);
  }

  function isActive(step: number) {
    return step === stepperState.current;
  }

  setStepper({
    state: stepperState,
    get buttonCompleteLabel() {
      return buttonCompleteLabel;
    },
    next,
    back,
    complete,
  });
</script>

<div class="stepper space-y-4 {className}" data-testid="ui-stepper">
  {#if stepperState.total}
    <ol
      aria-label="Steps"
      class="stepper-header flex flex-wrap items-center border-t mt-[15px] mb-7 border-surface-500 gap-4"
      in:fade={{ duration: 100 }}
      out:fade={{ duration: 100 }}
    >
      {#each Array.from(Array(stepperState.total).keys()) as step (step)}
        <li
          aria-current={isActive(step) ? 'step' : undefined}
          class="stepper-header-step -mt-[15px] transition-all duration-300"
          class:flex-1={isActive(step)}
        >
          <span
            data-testid="ui-stepper-step-{stepperState.stepMap[step]}"
            class="badge max-w-full whitespace-normal rounded-2xl text-sm {isActive(step)
              ? tones['filled-primary']
              : tones['filled-surface']}"
            >{stepperState.labels[stepperState.stepMap[step]] ??
              (isActive(step) ? `Step ${step + 1}` : step + 1)}</span
          >
        </li>
      {/each}
    </ol>
  {/if}
  <div class="stepper-content">
    {@render children?.()}
  </div>
</div>

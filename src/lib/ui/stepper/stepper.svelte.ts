import { createContext } from 'svelte';

export class StepperState {
  readonly #start: string | undefined;
  current = $state(0);
  pending = $state(false);
  stepMap: string[] = $state([]);

  labels: Record<string, string | undefined> = $state({});

  /** Opens at the step named `start`; no step shows until it registers. */
  constructor(start?: string) {
    this.#start = start;
    if (start) this.current = -1;
  }

  get total() {
    return this.stepMap.length;
  }

  /** Adds a step in mount order and returns its index. */
  register(name: string, label?: string) {
    this.stepMap.push(name);
    this.labels[name] = label;
    const index = this.stepMap.length - 1;
    if (name === this.#start) this.current = index;
    return index;
  }

  unregister(name: string) {
    delete this.labels[name];
    this.stepMap = this.stepMap.filter((item) => item !== name);
  }
}

export interface StepperContext {
  state: StepperState;
  readonly buttonCompleteLabel: string;
  next: (locked: boolean) => Promise<void>;
  back: () => void;
  complete: (stepIndex: number, locked: boolean) => void;
}

export const [getStepper, setStepper] = createContext<StepperContext>();

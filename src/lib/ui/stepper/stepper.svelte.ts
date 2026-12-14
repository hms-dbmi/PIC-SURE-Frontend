import { createContext } from 'svelte';

export class StepperState {
  current = $state(0);
  pending = $state(false);
  stepMap: string[] = $state([]);

  labels: Record<string, string | undefined> = $state({});

  get total() {
    return this.stepMap.length;
  }

  /** Adds a step in mount order and returns its index. */
  register(name: string, label?: string) {
    this.stepMap.push(name);
    this.labels[name] = label;
    return this.stepMap.length - 1;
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

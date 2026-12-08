/** Why the backend last ran a query. */
export type RunTrigger = 'FIRST_SUBMIT' | 'RESUBMIT' | 'CONSENT_CHANGE' | 'LOST_RESULT';

/**
 * When and why the caller's query last ran, times in epoch milliseconds, from a query's status or a
 * dataset's `queries` entry. Each field is absent when the backend doesn't report it: older
 * backends, unowned or never-run queries, and submit responses.
 */
export interface LastRun {
  lastRunTrigger?: RunTrigger;
  lastRunAt?: number;
  previousRunAt?: number;
}

// Widened to unknown so `includes` can check an unparsed value.
const runTriggers: readonly unknown[] = [
  'FIRST_SUBMIT',
  'RESUBMIT',
  'CONSENT_CHANGE',
  'LOST_RESULT',
] satisfies RunTrigger[];
const isRunTrigger = (value: unknown): value is RunTrigger => runTriggers.includes(value);
const epochMs = (value: unknown) => (typeof value === 'number' ? value : undefined);

/** Reads the last run's fields from a response record; an unknown trigger is left out. */
export function toLastRun({
  lastRunTrigger,
  lastRunAt,
  previousRunAt,
}: Record<string, unknown>): LastRun {
  return {
    lastRunTrigger: isRunTrigger(lastRunTrigger) ? lastRunTrigger : undefined,
    lastRunAt: epochMs(lastRunAt),
    previousRunAt: epochMs(previousRunAt),
  };
}

/** Whether the caller's access changed since the run before the last: a consent change re-ran it. */
export const accessChanged = (run: LastRun | undefined) => run?.lastRunTrigger === 'CONSENT_CHANGE';

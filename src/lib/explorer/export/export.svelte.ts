import { createDatasetName, datasetNameError } from '#lib/api/picsure/datasets.ts';
import type { LastRun } from '#lib/api/picsure/lastRun.ts';
import { getQueryStatus, submitQuery } from '#lib/api/picsure/query.ts';
import type { QueryRequest } from '#lib/api/picsure/query.types.ts';
import { session } from '#lib/auth/session.svelte.ts';
import { config } from '#lib/config/config.svelte.ts';
import { canSample } from '#lib/explorer/mode.ts';
import { explorerPanel } from '#lib/explorer/panel.svelte.ts';
import {
  DEFAULT_MAX_DATA_POINTS,
  checkSize,
  dataPoints,
  exportVariableCount,
} from '#lib/explorer/export/dataPoints.ts';
import type { ExportInterface } from '#lib/explorer/export/types.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { buildRequest } from '#lib/query/build.ts';
import { resultCountsState } from '#lib/query/counts/resultCounts.svelte.ts';
import { filterState } from '#lib/query/filters.svelte.ts';
import { toQueryJson, type ExpectedResultType, type Query } from '#lib/query/query.ts';
import { createLog, log } from '#lib/telemetry/logger.ts';
import { withBackoff } from '#lib/utils/backoff.ts';
import { assertNoSsrWrite } from '#lib/utils/ssrWrite.ts';
import { objectUUID } from '#lib/utils/uuid.ts';

export function mapSearchResultAsExport(result: SearchResult): ExportInterface {
  return {
    id: objectUUID(result),
    searchResult: result,
    display: result.display || result.name,
    conceptPath: result.conceptPath,
  };
}

/** The export of a saved dataset failed, or still wasn't ready after the last retry. */
export class ExportStatusError extends Error {
  readonly status: string | undefined;

  constructor(status: string | undefined) {
    super(
      status === 'ERROR'
        ? `Export failed with status: ${status}`
        : `Export not ready. Status: ${status}`,
    );
    this.status = status;
  }
}

export type ExportResultType = Extract<
  ExpectedResultType,
  'DATAFRAME' | 'DATAFRAME_TIMESERIES' | 'DATAFRAME_PFB'
>;

/**
 * A saved dataset exported again from View Dataset. Its stored query is submitted with another
 * result type or amount, which the backend files as a variant of the same dataset, so no named
 * dataset is created or updated. Query ids are deterministic, so an existing variant comes back
 * with its own id, and a failed one runs again.
 */
export interface SavedDatasetExport {
  uuid: string;
  name: string;
  query: Query;
  /** The cohort's participants, or undefined when counting them failed. */
  participants: number | undefined;
}

/**
 * Why saving the dataset failed: submitting its query, or saving it under its name. A refused
 * name's error is a message to show as it is.
 */
interface SaveFailure {
  stage: 'submit' | 'name';
  error: unknown;
}

/**
 * What the dataset was named for: its query, less the result type and amount that only pick a
 * variant, and the name it was saved under.
 */
interface Named {
  key: string;
  name: string;
}

function namingKey(query: QueryRequest['query']) {
  return JSON.stringify({ ...query, expectedResultType: undefined, sample: undefined });
}

/**
 * The variables added for export, and the export stepper's progress: the request it exports,
 * the result type and amount, the dataset it saves and whether its download is ready.
 */
class ExportState {
  #variables: ExportInterface[] = $state.raw([]);
  #request: QueryRequest = $state.raw(buildRequest(null));
  #resultType: ExportResultType = $state('DATAFRAME');
  #sample = $state(false);
  #datasetId: string | undefined = $state();
  #datasetName: string | undefined = $state();
  #saving: 'creating' | 'retrying' | undefined = $state();
  #saveFailure: SaveFailure | undefined = $state.raw();
  #downloadLocked = $state(true);
  #lastRun: LastRun | undefined = $state.raw();
  #saved: SavedDatasetExport | undefined = $state.raw();
  #named: Named | undefined;
  #visit = 0;

  get variables(): readonly ExportInterface[] {
    return this.#variables;
  }

  has(conceptPath: string) {
    return this.#variables.some((variable) => variable.conceptPath === conceptPath);
  }

  add(variable: ExportInterface) {
    if (this.has(variable.conceptPath)) return;
    this.#set([...this.#variables, variable]);
  }

  addAll(variables: ExportInterface[]) {
    this.#set([...this.#variables, ...variables.filter((v) => !this.has(v.conceptPath))]);
  }

  remove(variable: ExportInterface) {
    this.removeAll([variable]);
  }

  removeAll(variables: ExportInterface[]) {
    this.#set(
      this.#variables.filter((v) => !variables.some((r) => r.conceptPath === v.conceptPath)),
    );
  }

  /** Removes the variable with this id, and every variable of the study with this id. */
  removeById(id: string) {
    this.#set(this.#variables.filter((v) => v.id !== id && (!v.studyId || v.studyId !== id)));
  }

  /** Replaces the variables, as when a saved dataset is restored. */
  replace(variables: ExportInterface[]) {
    this.#set(variables);
  }

  clear() {
    this.#set([]);
  }

  // Every change that leaves variables to export opens the results panel that lists them.
  #set(variables: ExportInterface[]) {
    assertNoSsrWrite('exportState');
    this.#variables = variables;
    if (variables.length !== 0) explorerPanel.show();
  }

  /** The saved dataset being exported again, or undefined for an export of the Explore cohort. */
  get savedDataset() {
    return this.#saved;
  }

  /** A saved dataset's variables are its stored columns, less the system fields. */
  get variableCount(): number {
    if (this.#saved) {
      const systemFields = config.settings.exportSystemFields;
      return new Set(this.#saved.query.select.filter((path) => !systemFields.includes(path))).size;
    }
    return exportVariableCount(filterState.phenotypic, this.#variables.length);
  }

  /** The cohort's participant count: the saved dataset's, or Explore's, which may be obfuscated. */
  get cohortTotal(): number | string | undefined {
    return this.#saved ? this.#saved.participants : resultCountsState.total;
  }

  get dataPoints(): number | undefined {
    return dataPoints(this.cohortTotal, this.variableCount);
  }

  /**
   * The participants the export holds: the cohort, or at most the sample size for a sample.
   * Undefined when the cohort's count failed or is obfuscated.
   */
  get participants(): number | undefined {
    const total = this.cohortTotal;
    if (typeof total !== 'number') return undefined;
    return this.sample ? Math.min(total, config.settings.sampleSize) : total;
  }

  /**
   * A saved cohort that now counts nobody: the user lost access to the studies it was built from.
   * An Explore cohort is counted as it is built, so an empty one isn't a loss of access.
   */
  get noParticipants(): boolean {
    return this.#saved?.participants === 0;
  }

  get maxDataPoints(): number {
    return config.settings.maxDataPointsForExport || DEFAULT_MAX_DATA_POINTS;
  }

  get sizeCheck() {
    if (this.#saved) {
      const count = { pending: false, failed: this.#saved.participants === undefined };
      return checkSize(count, this.dataPoints, this.maxDataPoints);
    }
    const { loading, snapshot } = resultCountsState;
    // An empty descriptor key is the snapshot before any count. A failed count keeps its key and
    // stores a total of 0, so its error flag is what marks it.
    const count = {
      pending: loading || snapshot.descriptorKey === '',
      failed: snapshot.summary.hasError,
    };
    return checkSize(count, this.dataPoints, this.maxDataPoints);
  }

  get request(): QueryRequest {
    return this.#request;
  }

  get resultType() {
    return this.#resultType;
  }

  /** Whether to export a sample; never while the user can't sample. */
  get sample(): boolean {
    return this.#sample && canSample();
  }

  get datasetId() {
    return this.#datasetId;
  }

  get datasetName() {
    return this.#datasetName;
  }

  get hasName(): boolean {
    return Boolean(this.#datasetName?.trim());
  }

  get saving() {
    return this.#saving;
  }

  get saveFailure() {
    return this.#saveFailure;
  }

  get downloadLocked() {
    return this.#downloadLocked;
  }

  /** When and why the export last ran, from the status that unlocked its download. */
  get lastRun() {
    return this.#lastRun;
  }

  setRequest(request: QueryRequest) {
    assertNoSsrWrite('exportState');
    this.#request = request;
  }

  setResultType(type: ExportResultType) {
    assertNoSsrWrite('exportState');
    this.#resultType = type;
  }

  setSample(sample: boolean) {
    assertNoSsrWrite('exportState');
    this.#sample = sample;
  }

  setDatasetId(id: string | undefined) {
    assertNoSsrWrite('exportState');
    this.#datasetId = id;
    this.#downloadLocked = true;
    this.#lastRun = undefined;
  }

  setDatasetName(name: string | undefined) {
    assertNoSsrWrite('exportState');
    this.#datasetName = name;
  }

  setDownloadLocked(locked: boolean) {
    assertNoSsrWrite('exportState');
    this.#downloadLocked = locked;
  }

  /**
   * Exports a saved dataset again: its stored query and name stand in for the Explore cohort's,
   * which stay as they are. `resetStepper` returns to exporting the Explore cohort.
   */
  openSavedDataset(saved: SavedDatasetExport) {
    assertNoSsrWrite('exportState');
    this.#saved = saved;
    this.#datasetName = saved.name;
    this.#request = { query: toQueryJson({ ...saved.query, sample: false }) };
  }

  /**
   * Checks the dataset name, submits the export with the chosen result type and amount, retrying
   * once, then saves it under that name. A saved dataset keeps its name and stored columns: its
   * stored query is submitted and nothing is saved. Once this visit has saved the name, a later
   * export of the same query under the same name only submits its variant.
   * Resolves false, with `saveFailure` set, when any step fails, or when the stepper was reset
   * meanwhile.
   */
  async saveDataset(): Promise<boolean> {
    assertNoSsrWrite('exportState');
    const visit = this.#visit;
    const current = () => visit === this.#visit;
    const saved = this.#saved;
    const name = this.#datasetName ?? '';
    const nameError = saved ? undefined : datasetNameError(name);
    if (nameError) {
      this.#saveFailure = { stage: 'name', error: nameError };
      return false;
    }
    this.#request = {
      ...this.#request,
      query: { ...this.#request.query, expectedResultType: this.#resultType },
    };
    const request = structuredClone(this.#request);
    if (!saved) {
      request.query.select = [
        ...config.settings.exportSystemFields,
        ...request.query.select,
        ...this.#variables.map(({ conceptPath }) => conceptPath),
      ];
    }
    if (this.sample) request.query.sample = true;
    const submit = async () => {
      const { picsureResultId } = await submitQuery(request);
      if (!picsureResultId) throw new Error('No dataset ID returned');
      return picsureResultId;
    };

    this.setDatasetId(undefined);
    this.#saveFailure = undefined;
    this.#saving = 'creating';
    let stage: SaveFailure['stage'] = 'submit';
    try {
      let id: string;
      try {
        id = await submit();
      } catch {
        if (!current()) return false;
        this.#saving = 'retrying';
        id = await submit();
      }
      if (!current()) return false;
      this.setDatasetId(id);
      if (saved) {
        log(createLog('DATA', 'dataset.export', { uuid: saved.uuid, datasetId: id }));
        return true;
      }
      const key = namingKey(request.query);
      if (this.#named?.key === key && this.#named.name === name) {
        log(createLog('DATA', 'dataset.export', { name, datasetId: id }));
        return true;
      }
      log(createLog('DATA', 'dataset.create', { name, datasetId: id }));
      stage = 'name';
      await createDatasetName(id, name);
      if (!current()) return false;
      this.#named = { key, name };
      return true;
    } catch (error) {
      if (current()) this.#saveFailure = { stage, error };
      return false;
    } finally {
      if (current()) this.#saving = undefined;
    }
  }

  /**
   * Polls the saved dataset's status until its export can be downloaded, and unlocks the
   * download then. A failed export stops the polling and keeps the download locked.
   */
  async waitForExport(): Promise<void> {
    const id = this.#datasetId;
    if (!id) throw new Error('No dataset ID provided');
    const signal = session.endSignal;
    await withBackoff(
      async () => {
        if (id !== this.#datasetId) return;
        const { status, lastRunTrigger, lastRunAt, previousRunAt } = await getQueryStatus(
          id,
          signal,
        );
        if (id !== this.#datasetId) return;
        if (status === 'ERROR') {
          this.setDownloadLocked(true);
          throw new ExportStatusError(status);
        }
        if (status !== 'SUCCESS' && status !== 'AVAILABLE') throw new ExportStatusError(status);
        this.#lastRun = { lastRunTrigger, lastRunAt, previousRunAt };
        this.setDownloadLocked(false);
      },
      15,
      500,
      60000,
      (error) => !(error instanceof ExportStatusError && error.status === 'ERROR'),
    );
  }

  /** Forgets the stepper's progress; the variables stay. */
  resetStepper() {
    assertNoSsrWrite('exportState');
    this.#visit++;
    this.#resultType = 'DATAFRAME';
    this.#sample = false;
    this.#datasetId = undefined;
    this.#datasetName = undefined;
    this.#saving = undefined;
    this.#saveFailure = undefined;
    this.#downloadLocked = true;
    this.#lastRun = undefined;
    this.#saved = undefined;
    this.#named = undefined;
    this.#request = buildRequest(null);
  }
}

export const exportState = new ExportState();
session.onQueryDiscard(() => () => exportState.clear());
session.onEnd(() => exportState.resetStepper());

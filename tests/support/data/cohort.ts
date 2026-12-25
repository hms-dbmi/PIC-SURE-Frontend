/**
 * Made-up but consistent numbers for a query: the same query always gets the same answer, and
 * adding a filter moves the count the way a person would expect.
 */
import type {
  GenomicClause,
  PhenotypicClauseJson,
  PhenotypicFilterJson,
  QueryJson,
} from '#lib/query/query.ts';
import {
  concepts,
  consentOf,
  findConcept,
  studies,
  type CatalogConcept,
  type Study,
  type Variable,
} from './catalog';

export type MockQuery = Partial<QueryJson>;

const ANSWERED = 0.94; // the share of a study's participants with a value for any one variable
const GENOMIC_SHARE = 0.18;
const BINS = 8;
const THRESHOLD = 10;
const VARIANCE = 3;

function hash(text: string): number {
  let value = 7;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

const RARE_ANSWERS = ['Refused', "Don't know", 'Undetermined'];
const CONDITIONS = ['cardiovascular', 'respiratory', 'metabolic', 'mental_health'];

function weightOf({ name, topic }: Variable, value: string): number {
  const weight = 20 + (hash(name + value) % 80);
  if (RARE_ANSWERS.includes(value)) return weight / 20;
  return value === 'Yes' && CONDITIONS.includes(topic) ? weight / 8 : weight;
}

/** Each value's share of the participants who answered. The shares add up to 1. */
function valueShares(variable: Variable): Map<string, number> {
  const { values = [] } = variable;
  const weights = values.map((value) => weightOf(variable, value));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return new Map(values.map((value, i) => [value, weights[i] / total]));
}

/** The share below `x` when values are spread as a hump across the variable's range. */
function shareBelow({ min = 0, max = 1 }: Variable, x: number): number {
  const t = Math.min(1, Math.max(0, (x - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

function filterShare(filter: PhenotypicFilterJson, study: Study): number {
  if (filter.phenotypicFilterType === 'ANY_RECORD_OF') {
    const inStudy = concepts.some(
      (c) => c.study === study && c.conceptPath.startsWith(filter.conceptPath),
    );
    return inStudy ? 0.98 : 0;
  }
  const concept = findConcept(filter.conceptPath);
  if (concept?.study !== study) return 0;
  const { variable } = concept;
  if (filter.phenotypicFilterType === 'REQUIRED') return ANSWERED;
  if (variable.values) {
    const shares = valueShares(variable);
    const picked = new Set(filter.values ?? variable.values);
    return ANSWERED * [...picked].reduce((sum, value) => sum + (shares.get(value) ?? 0), 0);
  }
  const from = shareBelow(variable, filter.min ?? -Infinity);
  const to = shareBelow(variable, filter.max ?? Infinity);
  return ANSWERED * Math.max(0, to - from);
}

function clauseShare(clause: PhenotypicClauseJson, study: Study): number {
  let share: number;
  if ('phenotypicClauses' in clause) {
    const shares = clause.phenotypicClauses.map((child) => clauseShare(child, study));
    share =
      clause.operator === 'OR'
        ? 1 - shares.reduce((rest, s) => rest * (1 - s), 1)
        : shares.reduce((all, s) => all * s, 1);
  } else {
    share = filterShare(clause, study);
  }
  return clause.not ? 1 - share : share;
}

function studyCount(query: MockQuery, study: Study): number {
  const genomicFilters: GenomicClause[] = query.genomicFilters ?? [];
  const phenotypic = query.phenotypicClause ? clauseShare(query.phenotypicClause, study) : 1;
  const genomic = genomicFilters.length === 0 ? 1 : study.genomic ? GENOMIC_SHARE : 0;
  return Math.round(study.participants * phenotypic * genomic);
}

/** Participants per study. A signed-in query runs only over the studies the user may query. */
function cohort(query: MockQuery, open: boolean): Map<Study, number> {
  const inScope = studies.filter((study) => open || study.authorized);
  return new Map(inScope.map((study) => [study, studyCount(query, study)]));
}

export function patientCount(query: MockQuery, open = false): number {
  return [...cohort(query, open).values()].reduce((sum, count) => sum + count, 0);
}

export const obfuscate = (count: number) =>
  count < THRESHOLD ? `< ${THRESHOLD}` : `${count} ±${VARIANCE}`;

/** Obfuscated counts for the total, each study and each consent group, as open access sends them. */
export function openCrossCounts(query: MockQuery): Record<string, string> {
  const root = '\\_studies_consents\\';
  const counts: Record<string, string> = { [root]: obfuscate(patientCount(query, true)) };
  for (const [study, count] of cohort(query, true)) {
    counts[`${root}${study.ref}\\`] = obfuscate(count);
    if (study.consent) counts[`${root}${study.ref}\\${study.consent}\\`] = obfuscate(count);
  }
  return counts;
}

/** How many of the cohort have a value for each selected variable. */
export function crossCounts(query: MockQuery): Record<string, number> {
  const counts = cohort(query, false);
  return Object.fromEntries(
    (query.select ?? []).map((conceptPath) => {
      const study = findConcept(conceptPath)?.study;
      return [conceptPath, Math.round(((study && counts.get(study)) ?? 0) * ANSWERED)];
    }),
  );
}

function leaves(clause: PhenotypicClauseJson | null | undefined): PhenotypicFilterJson[] {
  if (!clause) return [];
  return 'phenotypicClauses' in clause ? clause.phenotypicClauses.flatMap(leaves) : [clause];
}

const roundBound = (value: number) => Math.round(value * 10) / 10;

// [label, relative size] for each bar, limited to what the filter lets through
function bars(variable: Variable, filter: PhenotypicFilterJson): [string, number][] {
  if (variable.values) {
    const shares = valueShares(variable);
    const picked = filter.values ?? variable.values;
    return variable.values
      .filter((value) => picked.includes(value) !== filter.not)
      .map((value) => [value, shares.get(value) ?? 0]);
  }
  const low = Math.max(variable.min ?? 0, filter.min ?? -Infinity);
  const high = Math.min(variable.max ?? 0, filter.max ?? Infinity);
  if (high <= low) return [];
  const edges = Array.from({ length: BINS + 1 }, (_, i) =>
    roundBound(low + ((high - low) * i) / BINS),
  );
  return edges
    .slice(1)
    .map((edge, i) => [
      `${edges[i]} - ${edge}`,
      shareBelow(variable, edge) - shareBelow(variable, edges[i]),
    ]);
}

function toCount(count: number, open: boolean) {
  if (!open) return { count, display: String(count), variance: null };
  return count < THRESHOLD
    ? { count: 0, display: obfuscate(count), variance: THRESHOLD - 1 }
    : { count, display: obfuscate(count), variance: VARIANCE };
}

function plot({ conceptPath, study, variable }: CatalogConcept, open: boolean) {
  return {
    conceptPath,
    title: `${study.abbreviation}: ${variable.display}`,
    continuous: !variable.values,
    obfuscated: open,
    xaxisName: variable.unit ? `${variable.display} (${variable.unit})` : variable.display,
    yaxisName: 'Number of Participants',
    chartWidth: 500,
    chartHeight: 600,
  };
}

/** A plot for each variable the query filters on. */
export function distributions(query: MockQuery, open: boolean) {
  const counts = cohort(query, open);
  const filters = new Map(leaves(query.phenotypicClause).map((leaf) => [leaf.conceptPath, leaf]));
  const plots = [...filters.values()].flatMap((filter) => {
    const concept = findConcept(filter.conceptPath);
    if (!concept) return [];
    const sizes = bars(concept.variable, filter);
    const total = sizes.reduce((sum, [, size]) => sum + size, 0) || 1;
    const people = counts.get(concept.study) ?? 0;
    const map = Object.fromEntries(
      sizes.map(([label, size]) => [label, toCount(Math.round((people * size) / total), open)]),
    );
    return [{ ...plot(concept, open), map }];
  });
  return {
    categoricalData: plots
      .filter((p) => !p.continuous)
      .map(({ map, ...rest }) => ({ ...rest, categoricalMap: map })),
    continuousData: plots
      .filter((p) => p.continuous)
      .map(({ map, ...rest }) => ({ ...rest, continuousMap: map })),
  };
}

const EXPORT_ROWS = 25;

/** A small CSV export with a column for each selected or filtered variable. */
export function exportCsv(query: MockQuery): string {
  const paths = new Set([
    ...(query.select ?? []),
    ...leaves(query.phenotypicClause).map((leaf) => leaf.conceptPath),
  ]);
  const columns = [...paths].flatMap((path) => findConcept(path) ?? []);
  const quote = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`;
  const inScope = studies.filter((study) => study.authorized);
  const rows = Array.from({ length: Math.min(EXPORT_ROWS, patientCount(query)) }, (_, row) => {
    const study = columns[row % (columns.length || 1)]?.study ?? inScope[row % inScope.length];
    const cells = columns.map(({ study: owner, variable }) => {
      if (owner !== study) return '';
      const pick = hash(`${variable.name}${row}`);
      if (variable.values) return variable.values[pick % variable.values.length];
      const { min = 0, max = 1 } = variable;
      return roundBound(min + ((max - min) * (pick % 100)) / 100);
    });
    return [row + 1, ...cells, consentOf(study)].map(quote).join(',');
  });
  const header = ['Patient ID', ...columns.map((c) => c.conceptPath), '\\_consents\\'];
  return [header.map(quote).join(','), ...rows].join('\n');
}

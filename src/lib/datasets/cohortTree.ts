import {
  isFilterGroup,
  studyLabel,
  type Filter,
  type FilterGroupInterface,
  type FilterInterface,
  type GenomicFilterInterface,
  type SnpFilterInterface,
} from '#lib/query/filter.svelte.ts';
import { GenotypeMap } from '#lib/query/genomic.ts';
import { Operator, type OperatorType } from '#lib/query/query.ts';
import type { LogicTree } from '#lib/query/logicTree.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';

/** A filter's condition: `short` fits in the chip's badge, `full` is read out and shown on hover. */
export interface Condition {
  short: string;
  full: string;
}

export type TreeChip =
  | { kind: 'variable'; label: string; path: string }
  | { kind: 'filter'; label: string; study?: string; path: string; condition: Condition };

/** Filters joined by an operator other than their parent's: "Any of" (OR) or "All of" (AND). */
export interface TreeGroup {
  kind: 'group';
  operator: OperatorType;
  items: TreeItem[];
}

export type TreeItem = TreeChip | TreeGroup;

export interface TreeBranch {
  label: string;
  items: TreeItem[];
  branches: TreeBranch[];
}

type PhenotypicFilter = Exclude<
  Filter,
  FilterGroupInterface | GenomicFilterInterface | SnpFilterInterface
>;

const ANY_VALUE: Condition = { short: 'any value', full: 'any value' };

const same = (text: string): Condition => ({ short: text, full: text });

/** The condition a phenotypic filter puts on its variable, worded for the dataset tree. */
export function formatCondition(filter: PhenotypicFilter): Condition {
  switch (filter.filterType) {
    case 'Categorical':
    case 'required': {
      if (filter.displayType !== 'restrict' || filter.categoryValues.length === 0) return ANY_VALUE;
      const values = filter.categoryValues;
      return values.length === 1
        ? same(values[0])
        : { short: `${values.length} values`, full: values.join(', ') };
    }
    case 'numeric':
      switch (filter.displayType) {
        case 'between':
          return same(`${filter.min} to ${filter.max}`);
        case 'greaterThan':
          return same(`> ${filter.min}`);
        case 'lessThan':
          return same(`< ${filter.max}`);
        default:
          return ANY_VALUE;
      }
    case 'AnyRecordOf':
      return same('any record');
  }
}

function rangeText(min?: string, max?: string): string | undefined {
  if (min !== undefined && max !== undefined) return `${min} to ${max}`;
  if (min !== undefined) return `> ${min}`;
  if (max !== undefined) return `< ${max}`;
  return undefined;
}

/** One chip per gene filter ("BRCA1 · missense, rare") and one per SNP. */
export function genomicChips(filter: Filter): TreeChip[] {
  if (filter.filterType === 'snp') {
    return filter.snpValues.map(({ search, constraint }) => ({
      kind: 'filter',
      label: search,
      path: search,
      condition: same(
        constraint
          .split(',')
          .map((genotype) => GenotypeMap[genotype] ?? genotype)
          .join(', '),
      ),
    }));
  }
  if (filter.filterType !== 'genomic') return [];
  const genes = filter.Gene_with_variant?.join(', ');
  const condition = [
    ...(filter.Variant_consequence_calculated ?? []),
    ...(filter.Variant_frequency_as_text ?? []),
    rangeText(filter.min, filter.max),
  ]
    .filter(Boolean)
    .join(', ');
  return [
    {
      kind: 'filter',
      label: genes || filter.variableName,
      path: filter.id,
      condition: same(condition || 'any variant'),
    },
  ];
}

const segments = (path: string) => path.split('\\').filter(Boolean);
const parentOf = (path: string) => segments(path).slice(0, -1);

type Simplified =
  | { kind: 'leaf'; filter: PhenotypicFilter }
  | { kind: 'group'; operator: OperatorType; children: Simplified[] };

/** Drops empty groups, unwraps single-child groups and merges a group into a parent with the same operator. */
function simplify(node: FilterInterface): Simplified | undefined {
  if (!isFilterGroup(node)) return { kind: 'leaf', filter: node as PhenotypicFilter };
  const children = node.children
    .map(simplify)
    .filter((child) => child !== undefined)
    .flatMap((child) =>
      child.kind === 'group' && child.operator === node.operator ? child.children : [child],
    );
  if (children.length <= 1) return children[0];
  return { kind: 'group', operator: node.operator, children };
}

function leafPaths(node: Simplified): string[] {
  return node.kind === 'leaf' ? [node.filter.id] : node.children.flatMap(leafPaths);
}

/** The deepest branch holding every path. */
function commonParent(paths: string[]): string[] {
  const parents = paths.map(parentOf);
  const [first = [], ...rest] = parents;
  let depth = 0;
  while (depth < first.length && rest.every((parent) => parent[depth] === first[depth])) depth++;
  return first.slice(0, depth);
}

function branchAt(root: TreeBranch, labels: string[]): TreeBranch {
  let branch = root;
  for (const label of labels) {
    let next = branch.branches.find((child) => child.label === label);
    if (!next) {
      next = { label, items: [], branches: [] };
      branch.branches.push(next);
    }
    branch = next;
  }
  return branch;
}

/** The path below the branch the chip sits in, so a group's filters keep their category. */
function chipLabel(path: string, branchDepth: number): string {
  const parts = segments(path);
  return parts.slice(Math.min(branchDepth, parts.length - 1)).join(' › ') || path;
}

/** Named by the filter's variable and study; a filter without a variable name falls back to its path. */
function filterChip(filter: PhenotypicFilter, branchDepth: number): TreeChip {
  return {
    kind: 'filter',
    label: filter.variableName || chipLabel(filter.id, branchDepth),
    study: studyLabel(filter.searchResult, { compact: true }) || filter.dataset || undefined,
    path: filter.id,
    condition: formatCondition(filter),
  };
}

function toItem(node: Simplified, branchDepth: number): TreeItem {
  return node.kind === 'leaf'
    ? filterChip(node.filter, branchDepth)
    : {
        kind: 'group',
        operator: node.operator,
        items: node.children.map((child) => toItem(child, branchDepth)),
      };
}

/**
 * The study → category tree of a dataset's exported variables, with its filters placed beside them.
 * Top-level filters sit at their variable's path; a group sits in the deepest branch holding all its
 * filters. A filtered variable shows once, as its filter, whether or not it is exported. Genomic
 * filters carry no study, so they go under a "Genomic" branch at the end.
 */
export function buildCohortTree(
  filterTree: LogicTree<FilterInterface> | undefined,
  genomicFilters: Filter[],
  exports: SearchResult[],
): TreeBranch {
  const root: TreeBranch = { label: '', items: [], branches: [] };
  const top = filterTree && simplify(filterTree.root);
  const topNodes = !top
    ? []
    : top.kind === 'group' && top.operator === Operator.AND
      ? top.children
      : [top];

  for (const node of topNodes) {
    const branch = node.kind === 'leaf' ? parentOf(node.filter.id) : commonParent(leafPaths(node));
    branchAt(root, branch).items.push(toItem(node, branch.length));
  }

  const pathKey = (path: string) => segments(path).join('\\');
  const placed = new Set(topNodes.flatMap(leafPaths).map(pathKey));
  for (const { conceptPath } of exports) {
    if (placed.has(pathKey(conceptPath))) continue;
    placed.add(pathKey(conceptPath));
    const branch = parentOf(conceptPath);
    branchAt(root, branch).items.push({
      kind: 'variable',
      label: chipLabel(conceptPath, branch.length),
      path: conceptPath,
    });
  }

  const genomicItems = genomicFilters.flatMap(genomicChips);
  if (genomicItems.length > 0) {
    root.branches.push({ label: 'Genomic', items: genomicItems, branches: [] });
  }
  return root;
}

<script lang="ts">
  import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
  import type { Filter, FilterInterface } from '#lib/query/filter.svelte.ts';
  import type { LogicTree } from '#lib/query/logicTree.svelte.ts';
  import { Operator } from '#lib/query/query.ts';
  import { tones } from '#lib/ui/surface.ts';
  import {
    buildCohortTree,
    type TreeBranch,
    type TreeChip,
    type TreeItem,
  } from '#lib/datasets/cohortTree.ts';

  interface Props {
    filterTree: LogicTree<FilterInterface> | undefined;
    genomicFilters: Filter[];
    exports: SearchResult[];
  }

  let { filterTree, genomicFilters, exports }: Props = $props();

  const tree = $derived(buildCohortTree(filterTree, genomicFilters, exports));
  const chipClass = 'text-xs rounded px-2 py-1 max-w-full wrap-anywhere';
</script>

{#snippet chip(item: TreeChip)}
  {#if item.kind === 'filter'}
    {@const name = item.study ? `${item.label} from ${item.study}` : item.label}
    <span
      data-testid="dataset-filter-chip"
      class="{chipClass} {tones['filled-primary']} inline-flex flex-wrap items-center gap-x-1.5"
      title="{name}, filter: {item.condition.full}"
    >
      <span>
        {item.label}{#if item.study}{' '}<span class="opacity-80">from {item.study}</span>{/if}<span
          class="sr-only">, filter: {item.condition.full}</span
        >
      </span>
      <span aria-hidden="true" class="rounded px-1.5 {tones['filled-primary-subtle']}">
        {item.condition.short}
      </span>
    </span>
  {:else}
    <span data-testid="dataset-variable-chip" class="{chipClass} bg-surface-200 text-surface-800">
      {item.label}
    </span>
  {/if}
{/snippet}

{#snippet treeItem(item: TreeItem)}
  {#if item.kind === 'group'}
    {@const label = item.operator === Operator.OR ? 'Any of' : 'All of'}
    <div
      role="group"
      aria-label={label}
      data-testid="dataset-filter-group"
      class="flex flex-wrap items-center gap-1.5 max-w-full rounded-lg border border-primary-500 px-2 py-1.5 {item.operator ===
      Operator.OR
        ? 'border-dashed'
        : ''}"
    >
      <span aria-hidden="true" class="text-xs font-semibold text-primary-700-300">{label}</span>
      {#each item.items as child}
        {@render treeItem(child)}
      {/each}
    </div>
  {:else}
    {@render chip(item)}
  {/if}
{/snippet}

{#snippet row(items: TreeItem[], extra = '')}
  {#if items.length > 0}
    <div class="flex flex-wrap items-center gap-1.5 {extra}">
      {#each items as item}
        {@render treeItem(item)}
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet branchList(branches: TreeBranch[], top: boolean)}
  {#each branches as branch}
    <div class="mt-1.5" data-testid="dataset-tree-branch">
      <p
        class="font-semibold m-0 {top
          ? 'text-sm text-surface-700'
          : 'text-xs text-surface-600'} wrap-anywhere"
      >
        {branch.label}
      </p>
      <div class="pl-3 {top ? 'border-l-2 mt-1' : 'border-l'} border-surface-300">
        {@render row(branch.items)}
        {@render branchList(branch.branches, false)}
      </div>
    </div>
  {/each}
{/snippet}

{#if tree.items.length === 0 && tree.branches.length === 0}
  <p class="text-sm text-surface-700">No filters or variables</p>
{:else}
  {@render row(tree.items, 'mb-3')}
  {@render branchList(tree.branches, true)}
{/if}

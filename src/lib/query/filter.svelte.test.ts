import { describe, expect, it } from 'vitest';
import { createAnyRecordOfFilter } from '#lib/query/filter.svelte.ts';
import { hierarchyResponse } from '../../../tests/support/data/explore';
import { concepts, tree } from '../../../tests/support/data/catalog';

describe('createAnyRecordOfFilter', () => {
  // HPDS matches every concept whose path starts with the folder's, and a folder can hold data too
  it('counts the folder itself along with the variables in it', () => {
    const folder = hierarchyResponse[1];
    const variables = concepts
      .map(({ conceptPath }) => conceptPath)
      .filter((path) => path.startsWith(folder.conceptPath));

    const filter = createAnyRecordOfFilter(folder, tree(folder.dataset, folder.conceptPath, 5)!);

    expect(filter.concepts).toEqual([folder.conceptPath, ...variables]);
  });

  it('counts only the variable when a variable is selected', () => {
    const variable = hierarchyResponse[2];

    const filter = createAnyRecordOfFilter(
      variable,
      tree(variable.dataset, variable.conceptPath, 5)!,
    );

    expect(filter.concepts).toEqual([variable.conceptPath]);
  });
});

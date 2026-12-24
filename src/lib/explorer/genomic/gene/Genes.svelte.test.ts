// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

import Genes from '#lib/explorer/genomic/gene/Genes.svelte';
import * as api from '#lib/api/client.ts';
import { genomicDraft } from '#lib/query/genomicDraft.svelte.ts';
import { toaster } from '#lib/ui/toaster.ts';
import { optionsIn } from '../../../../../tests/support/helpers';

vi.mock('$app/env', () => ({ browser: true }));

vi.mock('#lib/api/client.ts', () => ({
  request: vi.fn(),
}));

vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: vi.fn(),
  getPageContext: vi.fn(),
  registerSignedInUser: vi.fn(),
}));

vi.mock('#lib/ui/toaster.ts', () => ({
  toaster: { error: vi.fn() },
}));

const mockGet = vi.mocked(api.request);

const GENES = ['BRCA1', 'BRCA2', 'CFTR'];

// Await the loaded data itself: the component's containers render before the gene
// request resolves, so waiting on those would not prove the list is populated.
function genesHaveLoaded() {
  return screen.findByRole('checkbox', { name: GENES[0] });
}

function uncheck(gene: string) {
  const selected = screen.getByTestId('ui-options-selection-list-selected');
  const checkbox = selected.querySelector(`input[value="${gene}"]`);
  if (!checkbox) throw new Error(`${gene} is not in the selected list`);
  return fireEvent.click(checkbox);
}

describe('Genes', () => {
  beforeEach(() => {
    mockGet.mockReset();
    vi.mocked(toaster.error).mockClear();
    genomicDraft.genes = [];
    mockGet.mockResolvedValue({ results: GENES, total: GENES.length, page: 1 });
  });

  it('lists every unselected gene once on load', async () => {
    render(Genes);
    await genesHaveLoaded();

    expect(optionsIn('available')).toEqual(GENES);
  });

  it('moves a gene to the selected list when it is checked', async () => {
    render(Genes);
    await genesHaveLoaded();

    await fireEvent.click(screen.getByRole('checkbox', { name: 'BRCA1' }));

    expect(genomicDraft.genes).toEqual(['BRCA1']);
    expect(optionsIn('selected')).toEqual(['BRCA1']);
    expect(optionsIn('available')).toEqual(['BRCA2', 'CFTR']);
  });

  it('returns a gene to the options list exactly once when it is unchecked', async () => {
    render(Genes);
    await genesHaveLoaded();

    await fireEvent.click(screen.getByRole('checkbox', { name: 'BRCA1' }));
    await uncheck('BRCA1');

    expect(genomicDraft.genes).toEqual([]);
    expect(optionsIn('selected')).toEqual([]);
    expect(optionsIn('available')).toEqual(GENES);
  });

  it('keeps an unchecked gene from a saved filter in the options list', async () => {
    // A saved genomic filter can hold a gene that no page of search results contains.
    genomicDraft.genes = ['ZZZ3'];
    render(Genes);
    await genesHaveLoaded();

    await uncheck('ZZZ3');
    expect(optionsIn('available')).toEqual(['ZZZ3', ...GENES]);

    // Any later selection change recomputes the options list; ZZZ3 must survive it.
    await fireEvent.click(screen.getByRole('checkbox', { name: 'BRCA1' }));

    expect(optionsIn('available')).toEqual(['ZZZ3', 'BRCA2', 'CFTR']);
  });

  it('sends one search request for a burst of typing', async () => {
    render(Genes);
    await genesHaveLoaded();
    expect(mockGet).toHaveBeenCalledTimes(1); // the initial load

    const search = document.querySelector('input[type="search"]') as HTMLInputElement;
    for (const term of ['B', 'BR', 'BRC']) {
      await fireEvent.input(search, { target: { value: term } });
    }
    expect(mockGet).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(mockGet.mock.calls[1][1]?.query).toMatchObject({ query: 'BRC' });
  });

  it('shows the latest search when an earlier one answers last', async () => {
    render(Genes);
    await genesHaveLoaded();

    const answers: ((genes: string[]) => void)[] = [];
    mockGet.mockImplementation(
      () =>
        new Promise((resolve) =>
          answers.push((genes) => resolve({ results: genes, total: genes.length, page: 1 })),
        ),
    );
    const search = document.querySelector('input[type="search"]') as HTMLInputElement;
    await fireEvent.input(search, { target: { value: 'BR' } });
    await waitFor(() => expect(answers).toHaveLength(1), { timeout: 2000 });
    await fireEvent.input(search, { target: { value: 'CF' } });
    await waitFor(() => expect(answers).toHaveLength(2), { timeout: 2000 });

    answers[1](['CFTR']);
    await screen.findByRole('checkbox', { name: 'CFTR' });
    answers[0](['BRCA1', 'BRCA2']);
    await new Promise((resolve) => setTimeout(resolve));

    expect(optionsIn('available')).toEqual(['CFTR']);
  });

  it('shows the earlier term again when the search returns to it mid-request', async () => {
    render(Genes);
    await genesHaveLoaded();

    let answer: (genes: string[]) => void = () => {};
    mockGet.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = (genes) => resolve({ results: genes, total: genes.length, page: 1 });
        }),
    );
    const search = document.querySelector('input[type="search"]') as HTMLInputElement;
    await fireEvent.input(search, { target: { value: 'CF' } });
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2), { timeout: 2000 });
    const answerCF = answer;

    await fireEvent.input(search, { target: { value: '' } });
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(3), { timeout: 2000 });
    answer(GENES);
    answerCF(['CFTR']);
    await new Promise((resolve) => setTimeout(resolve));

    expect(optionsIn('available')).toEqual(GENES);
  });

  it('does not report an error from a search that was superseded', async () => {
    render(Genes);
    await genesHaveLoaded();

    const failures: (() => void)[] = [];
    mockGet.mockImplementationOnce(
      () => new Promise((_, reject) => failures.push(() => reject(new Error('stale')))),
    );
    mockGet.mockResolvedValueOnce({ results: ['CFTR'], total: 1, page: 1 });
    const search = document.querySelector('input[type="search"]') as HTMLInputElement;
    await fireEvent.input(search, { target: { value: 'BR' } });
    await waitFor(() => expect(failures).toHaveLength(1), { timeout: 2000 });
    await fireEvent.input(search, { target: { value: 'CF' } });
    await waitFor(() => expect(optionsIn('available')).toEqual(['CFTR']), { timeout: 2000 });

    failures[0]();
    await new Promise((resolve) => setTimeout(resolve));

    expect(toaster.error).not.toHaveBeenCalled();
    expect(optionsIn('available')).toEqual(['CFTR']);
  });
});

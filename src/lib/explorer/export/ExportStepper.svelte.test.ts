// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/explorer/export/ReviewStep.svelte', () => ({ default: () => {} }));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: { features: { explorer: { enablePfbExport: false, showTreeStep: false } }, settings: {} },
}));
import ExportStepper from './ExportStepper.svelte';
import { exportState } from './export.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { mapSearchResultAsExport } from './export.svelte.ts';
afterEach(() => {
  cleanup();
  exportState.clear();
  exportState.resetStepper();
});
it('cleans unfinished progress on each entry while keeping variables and the CSV default', () => {
  exportState.add(mapSearchResultAsExport({ conceptPath: 'age', name: 'Age' } as SearchResult));
  for (let visit = 0; visit < 2; visit++) {
    exportState.setDatasetId('old');
    exportState.setDatasetName('old name');
    exportState.setResultType('DATAFRAME_PFB');
    exportState.useChosenResultType();
    exportState.setDownloadLocked(false);
    const view = render(ExportStepper);
    expect(exportState.datasetId).toBeUndefined();
    expect(exportState.datasetName).toBeUndefined();
    expect(exportState.downloadLocked).toBe(true);
    expect(exportState.resultType).toBe('DATAFRAME');
    expect(exportState.request.query.expectedResultType).toBe('COUNT');
    expect(exportState.variables).toHaveLength(1);
    view.unmount();
  }
});

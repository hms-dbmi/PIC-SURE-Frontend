// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/env', () => ({ browser: true }));

const mockState = vi.hoisted(() => ({
  ensureLoadedSpy: vi.fn(),
  features: {} as Record<string, unknown>,
  total: 100 as number | string | undefined,
  variableCount: 4,
  dataPoints: 400 as number | undefined,
  pending: false,
  failed: false,
  saved: false,
}));

vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    get features() {
      return mockState.features;
    },
    get settings() {
      return {};
    },
    get branding() {
      return {};
    },
  },
  resetConfig: () => {},
}));

vi.mock('#lib/query/counts/resultCounts.svelte.ts', () => ({
  resultCountsState: {
    get total() {
      return mockState.total;
    },
    get snapshot() {
      return { summary: { hasError: mockState.failed } };
    },
    ensureLoaded: mockState.ensureLoadedSpy,
  },
}));

vi.mock('#lib/explorer/export/export.svelte.ts', async () => {
  const { checkSize } = await import('#lib/explorer/export/dataPoints.ts');
  return {
    exportState: {
      get savedDataset() {
        return mockState.saved ? {} : undefined;
      },
      get cohortTotal() {
        return mockState.total;
      },
      get variableCount() {
        return mockState.variableCount;
      },
      get dataPoints() {
        return mockState.dataPoints;
      },
      get sizeCheck() {
        const failed = mockState.saved ? mockState.total === undefined : mockState.failed;
        const count = { pending: mockState.pending, failed };
        return checkSize(count, mockState.dataPoints, 1000000);
      },
    },
  };
});

import Summary from '#lib/explorer/export/Summary.svelte';

/** The `getIsOpenAccess` thunk that Summary handed to `ensureLoaded`. */
function capturedIsOpenAccess(): boolean {
  expect(mockState.ensureLoadedSpy).toHaveBeenCalledTimes(1);
  const getIsOpenAccess = mockState.ensureLoadedSpy.mock.calls[0][0] as () => boolean;
  return getIsOpenAccess();
}

function summaryText(container: HTMLElement): string {
  return (
    container.querySelector('#export-summary-stats')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  );
}

beforeEach(() => {
  cleanup();
  mockState.ensureLoadedSpy.mockClear();
  mockState.total = 100;
  mockState.variableCount = 4;
  mockState.dataPoints = 400;
  mockState.pending = false;
  mockState.failed = false;
  mockState.saved = false;
});

describe('export Summary.svelte access selection', () => {
  it('requests an authorized count when DISCOVER is on and the open explorer is off', async () => {
    mockState.features = { discover: true, explorer: { open: false } };
    render(Summary);
    expect(capturedIsOpenAccess()).toBe(false);
  });

  it('requests an authorized count on an open-explorer deployment', async () => {
    mockState.features = { discover: true, explorer: { open: true } };
    render(Summary);
    expect(capturedIsOpenAccess()).toBe(false);
  });

  it('requests an authorized count when discover is disabled entirely', async () => {
    mockState.features = { discover: false, explorer: { open: false } };
    render(Summary);
    expect(capturedIsOpenAccess()).toBe(false);
  });
});

describe('export Summary.svelte line', () => {
  it('shows participants, variables and data points on one locale-formatted line', () => {
    mockState.total = 1861;
    mockState.dataPoints = 7444;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe(
      '1,861 participants · 4 variables selected · 7,444 data points',
    );
  });

  it('uses singular nouns for counts of one', () => {
    mockState.total = 1;
    mockState.variableCount = 1;
    mockState.dataPoints = 1;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe('1 participant · 1 variable selected · 1 data point');
  });

  it('shows placeholders rather than stale counts while the count loads', () => {
    mockState.pending = true;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe('… participants · 4 variables selected · … data points');
  });

  it('shows the counts as unavailable when the count fails', () => {
    mockState.failed = true;
    mockState.total = 0;
    mockState.dataPoints = 0;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe(
      'participants unavailable · 4 variables selected · data points unavailable',
    );
  });

  it('shows an obfuscated participant count as-is, with data points unavailable', () => {
    mockState.total = '< 10';
    mockState.dataPoints = undefined;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe(
      '< 10 participants · 4 variables selected · data points unavailable',
    );
  });

  it("shows a saved dataset's stored counts despite a failed Explore count", () => {
    mockState.saved = true;
    mockState.failed = true;
    mockState.total = 250;
    mockState.dataPoints = 1000;
    const { container } = render(Summary);
    expect(summaryText(container)).toBe(
      '250 participants · 4 variables selected · 1,000 data points',
    );
  });

  it('shows the participant and data point overrides in place of the cohort counts', () => {
    const { container } = render(Summary, { props: { participants: 1000, dataPoints: 4000 } });
    expect(summaryText(container)).toBe(
      '1,000 participants · 4 variables selected · 4,000 data points',
    );
  });

  it('shows the overrides while the cohort count is still loading', () => {
    mockState.pending = true;
    const { container } = render(Summary, { props: { participants: 1000, dataPoints: 4000 } });
    expect(summaryText(container)).toBe(
      '1,000 participants · 4 variables selected · 4,000 data points',
    );
  });
});

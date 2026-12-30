// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const api = vi.hoisted(() => ({ downloadCode: vi.fn() }));
vi.mock('./api.ts', () => api);
vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: (eventType: string, action?: string) => ({ event_type: eventType, action }),
}));

import NextStep from './NextStep.svelte';

const bytes = new TextEncoder().encode('print(1)').buffer;

let saved: { name: string }[] = [];

beforeEach(() => {
  saved = [];
  api.downloadCode.mockReset().mockResolvedValue(bytes);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download });
  });
});
afterEach(() => vi.restoreAllMocks());

const props = (over = {}) => ({
  conversationId: 'conv-1',
  report: 'available' as const,
  unfinished: false,
  oncontinue: vi.fn(),
  onreport: vi.fn(),
  ...over,
});
const question = () => screen.getByTestId('workbench-next-step-question').textContent;

describe('NextStep', () => {
  it('offers a draft report of a finished analysis, and no Continue', async () => {
    const onreport = vi.fn();
    render(NextStep, props({ onreport }));
    expect(question()).toBe('Write up these results as a draft report?');
    expect(screen.queryByTestId('explorer-assistant-continue')).toBeNull();
    expect(screen.queryByTestId('workbench-download-report')).toBeNull();
    await fireEvent.click(screen.getByTestId('workbench-report'));
    expect(onreport).toHaveBeenCalledTimes(1);
    expect(api.downloadCode).not.toHaveBeenCalled();
  });

  it('offers both ways on when the assistant has more to do', async () => {
    const oncontinue = vi.fn();
    render(NextStep, props({ unfinished: true, oncontinue }));
    expect(question()).toMatch(/has more to do.*Continue the analysis, or write a report/);
    expect(screen.getByTestId('workbench-report')).toBeTruthy();
    await fireEvent.click(screen.getByTestId('explorer-assistant-continue'));
    expect(oncontinue).toHaveBeenCalledTimes(1);
  });

  it('downloads a ready report, and says it contains results', async () => {
    render(NextStep, props({ report: 'ready' }));
    expect(question()).toBe('Your draft report is ready.');
    expect(screen.queryByTestId('workbench-report')).toBeNull();
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    await waitFor(() => expect(saved).toEqual([{ name: 'draft-report.ipynb' }]));
    expect(api.downloadCode).toHaveBeenCalledWith('conv-1', 'report');
    expect((await screen.findByTestId('workbench-report-note')).textContent?.trim()).toBe(
      'Downloaded the draft report. It contains results, so share it only as the rules for this data allow.',
    );
  });

  it('shows why a report was refused, and names the report in its own errors', async () => {
    api.downloadCode.mockRejectedValueOnce({ status: 422, body: { message: 'Not in memory.' } });
    render(NextStep, props({ report: 'ready' }));
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    expect((await screen.findByTestId('workbench-report-error')).textContent).toContain(
      'Not in memory.',
    );
    api.downloadCode.mockRejectedValueOnce(new Error('network'));
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    await waitFor(() =>
      expect(screen.getByTestId('workbench-report-error').textContent).toContain(
        'The report could not be downloaded.',
      ),
    );
    expect(screen.queryByTestId('workbench-report-note')).toBeNull();
  });
});

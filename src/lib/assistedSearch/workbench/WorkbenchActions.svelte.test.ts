// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const api = vi.hoisted(() => ({ downloadCode: vi.fn(), closeWorkbenchSession: vi.fn() }));
vi.mock('./api.ts', () => api);
vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: (eventType: string, action?: string) => ({ event_type: eventType, action }),
}));

import WorkbenchActions from './WorkbenchActions.svelte';

const bytes = new TextEncoder().encode('print(1)').buffer;

let saved: { name: string }[] = [];

beforeEach(() => {
  saved = [];
  api.downloadCode.mockReset().mockResolvedValue(bytes);
  api.closeWorkbenchSession.mockReset().mockResolvedValue(undefined);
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
  open: true,
  closed: false,
  busy: false,
  onclosed: vi.fn(),
  ...over,
});

const menu = () => screen.getByTestId<HTMLButtonElement>('workbench-download-trigger');
async function pick(format: 'ipynb' | 'py') {
  await fireEvent.click(menu());
  // The menu that was just used may still be fading out.
  await fireEvent.click(screen.getAllByTestId(`workbench-download-${format}`).at(-1)!);
}

describe('WorkbenchActions', () => {
  it('shows nothing when there is no session', () => {
    const { container } = render(WorkbenchActions, props({ open: false }));
    expect(container.querySelector('[data-testid^="workbench-"]')).toBeNull();
  });

  it('downloads the notebook, and says outputs are not included', async () => {
    render(WorkbenchActions, props());
    await pick('ipynb');
    await waitFor(() => expect(saved).toEqual([{ name: 'analysis.ipynb' }]));
    expect(api.downloadCode).toHaveBeenCalledWith('conv-1', 'ipynb');
    expect(screen.getByTestId('workbench-download-note').textContent).toMatch(
      /outputs.*not included/i,
    );
  });

  it('closes the menu once a format is chosen, with focus back on it', async () => {
    render(WorkbenchActions, props());
    await pick('ipynb');
    expect(menu().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu());
  });

  it('offers nothing without controls, and still says when the session is closed', async () => {
    const { rerender } = render(WorkbenchActions, props({ controls: false }));
    expect(screen.queryByTestId('workbench-actions')).toBeNull();
    await rerender(props({ controls: false, open: false, closed: true }));
    expect(screen.getByTestId('workbench-session-closed')).toBeTruthy();
  });

  it('downloads the .py file', async () => {
    render(WorkbenchActions, props());
    await pick('py');
    await waitFor(() => expect(saved).toEqual([{ name: 'analysis.py' }]));
    expect(api.downloadCode).toHaveBeenCalledWith('conv-1', 'py');
  });

  it('shows the service’s message when there is nothing to download, and stays usable', async () => {
    api.downloadCode.mockRejectedValue({
      status: 422,
      body: { message: 'No code to download yet.' },
    });
    render(WorkbenchActions, props());
    await pick('ipynb');
    expect((await screen.findByTestId('workbench-action-error')).textContent).toContain(
      'No code to download yet.',
    );
    expect(saved).toEqual([]);
    expect(screen.queryByTestId('workbench-download-note')).toBeNull();
    expect(menu().disabled).toBe(false);
    expect((screen.getByTestId('workbench-close') as HTMLButtonElement).disabled).toBe(false);
  });

  it('says the session has ended on a 404, and says plainly that a download failed otherwise', async () => {
    api.downloadCode.mockRejectedValueOnce({ status: 404 });
    render(WorkbenchActions, props());
    await pick('py');
    expect((await screen.findByTestId('workbench-action-error')).textContent).toMatch(
      /ended|no longer/i,
    );

    api.downloadCode.mockRejectedValueOnce(new Error('network'));
    await pick('py');
    await waitFor(() =>
      expect(screen.getByTestId('workbench-action-error').textContent).toMatch(
        /could not be downloaded/i,
      ),
    );
  });

  it('clears an earlier error when a later download works', async () => {
    api.downloadCode.mockRejectedValueOnce(new Error('network'));
    render(WorkbenchActions, props());
    await pick('py');
    await screen.findByTestId('workbench-action-error');
    await pick('py');
    await waitFor(() => expect(screen.queryByTestId('workbench-action-error')).toBeNull());
  });

  it('offers no report unless the service does', () => {
    render(WorkbenchActions, props());
    expect(screen.queryByTestId('workbench-report')).toBeNull();
    expect(screen.queryByTestId('workbench-download-report')).toBeNull();
  });

  it('asks for a draft report when one can be written', async () => {
    const onreport = vi.fn();
    render(WorkbenchActions, props({ report: 'available', onreport }));
    expect(screen.queryByTestId('workbench-download-report')).toBeNull();
    await fireEvent.click(screen.getByTestId('workbench-report'));
    expect(onreport).toHaveBeenCalledTimes(1);
    expect(api.downloadCode).not.toHaveBeenCalled();
  });

  it('downloads a ready report, and says it contains results', async () => {
    render(WorkbenchActions, props({ report: 'ready' }));
    expect(screen.queryByTestId('workbench-report')).toBeNull();
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    await waitFor(() => expect(saved).toEqual([{ name: 'draft-report.ipynb' }]));
    expect(api.downloadCode).toHaveBeenCalledWith('conv-1', 'report');
    expect(screen.getByTestId('workbench-download-note').textContent?.trim()).toBe(
      'Downloaded the draft report. It contains results, so share it only as the rules for this data allow.',
    );
    await pick('py');
    await waitFor(() =>
      expect(screen.getByTestId('workbench-download-note').textContent).toMatch(/code only/),
    );
  });

  it('shows why a report was refused, and names the report in its own errors', async () => {
    api.downloadCode.mockRejectedValueOnce({ status: 422, body: { message: 'Not in memory.' } });
    render(WorkbenchActions, props({ report: 'ready' }));
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    expect((await screen.findByTestId('workbench-action-error')).textContent).toContain(
      'Not in memory.',
    );
    api.downloadCode.mockRejectedValueOnce(new Error('network'));
    await fireEvent.click(screen.getByTestId('workbench-download-report'));
    await waitFor(() =>
      expect(screen.getByTestId('workbench-action-error').textContent).toContain(
        'The report could not be downloaded.',
      ),
    );
  });

  it.each([
    ['available', 'workbench-report'],
    ['ready', 'workbench-download-report'],
  ])('disables the %s report button while a turn is running', (report, id) => {
    render(WorkbenchActions, props({ busy: true, report }));
    expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables the actions while a turn is running', () => {
    render(WorkbenchActions, props({ busy: true }));
    for (const id of ['workbench-download-trigger', 'workbench-close']) {
      expect((screen.getByTestId(id) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('closes the session only after confirmation, then reports it', async () => {
    const onclosed = vi.fn();
    render(WorkbenchActions, props({ onclosed }));
    await fireEvent.click(screen.getByTestId('workbench-close'));
    expect(api.closeWorkbenchSession).not.toHaveBeenCalled();
    await fireEvent.click(
      await screen.findByText('Close session', { selector: 'button:not([data-testid])' }),
    );
    await waitFor(() => expect(onclosed).toHaveBeenCalledTimes(1));
    expect(api.closeWorkbenchSession).toHaveBeenCalledTimes(1);
  });

  it('shows an error and does not report a close that failed', async () => {
    api.closeWorkbenchSession.mockRejectedValue(new Error('network'));
    const onclosed = vi.fn();
    render(WorkbenchActions, props({ onclosed }));
    await fireEvent.click(screen.getByTestId('workbench-close'));
    await fireEvent.click(
      await screen.findByText('Close session', { selector: 'button:not([data-testid])' }),
    );
    expect((await screen.findByTestId('workbench-action-error')).textContent).toMatch(
      /could not be closed/i,
    );
    expect(onclosed).not.toHaveBeenCalled();
  });

  it('says the session is closed, with no actions, once it is', () => {
    render(WorkbenchActions, props({ open: false, closed: true }));
    expect(screen.getByTestId('workbench-session-closed').textContent).toMatch(
      /session is closed.*no longer open/i,
    );
    expect(screen.queryByTestId('workbench-close')).toBeNull();
    expect(screen.queryByTestId('workbench-download-trigger')).toBeNull();
  });
});

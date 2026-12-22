// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';

vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: (eventType: string, action?: string) => ({ event_type: eventType, action }),
}));
vi.mock('../workbench/api.ts', () => ({
  fetchView: async () => [{ kind: 'text', text: 'mean is 4.2' }],
}));

import ChatMessage from './ChatMessage.svelte';
import type { ChatMessage as Message } from '../model/types.ts';

const reply = (over: Partial<Message> = {}): Message => ({
  id: 'r1',
  role: 'assistant',
  text: 'Here is the analysis.',
  ...over,
});

describe('ChatMessage with workbench output', () => {
  it('shows no workbench element for a plain reply', () => {
    render(ChatMessage, { message: reply() });
    expect(screen.queryByTestId('workbench-cells')).toBeNull();
    expect(screen.queryByTestId('workbench-cohort-load')).toBeNull();
  });

  it('shows the cells under the reply text', async () => {
    render(ChatMessage, {
      message: reply({
        cells: [
          {
            cellId: 'c1',
            language: 'python',
            code: 'df.age.mean()',
            outcome: 'SUCCEEDED',
            viewRef: 'v1',
          },
        ],
      }),
    });
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.age.mean()');
    await waitFor(() =>
      expect(screen.getByTestId('workbench-text').textContent).toBe('mean is 4.2'),
    );
  });

  it('shows the updates in order above the reply, as sanitized markdown', () => {
    render(ChatMessage, {
      message: reply({
        updates: [
          { text: 'Loading **40** people.<img src=x onerror=alert(1)>' },
          { text: 'Next.' },
        ],
      }),
    });
    const updates = screen.getAllByTestId('workbench-update');
    expect(updates[0].textContent).toContain('Loading 40 people.');
    expect(updates[1].textContent).toContain('Next.');
    expect(updates[0].querySelector('strong')?.textContent).toBe('40');
    expect(updates[0].querySelector('img')).toBeNull();
    const order = [...document.querySelectorAll('[data-testid]')].map((e) =>
      e.getAttribute('data-testid'),
    );
    expect(order.lastIndexOf('workbench-update')).toBeLessThan(
      order.indexOf('explorer-assistant-message-text'),
    );
  });

  it('shows no updates for a reply without them', () => {
    render(ChatMessage, { message: reply() });
    expect(screen.queryByTestId('workbench-update')).toBeNull();
  });

  it('says how many rows and columns a cohort load brought in', () => {
    render(ChatMessage, { message: reply({ cohortLoads: [{ rows: 1204, columns: 7 }] }) });
    const note = screen.getByTestId('workbench-cohort-load').textContent ?? '';
    expect(note).toContain('1,204 rows');
    expect(note).toContain('7 columns');
  });

  it('uses the singular for one row or one column', () => {
    render(ChatMessage, { message: reply({ cohortLoads: [{ rows: 1, columns: 1 }] }) });
    expect(screen.getByTestId('workbench-cohort-load').textContent).toMatch(/1 row\b.*1 column\b/);
  });
});

describe('ChatMessage in a closed session', () => {
  it('keeps the code and says the results no longer open', () => {
    render(ChatMessage, {
      message: reply({
        sessionClosed: true,
        cells: [
          {
            cellId: 'c1',
            language: 'python',
            code: 'df.age.mean()',
            outcome: 'SUCCEEDED',
            viewRef: 'v1',
          },
        ],
      }),
    });
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.age.mean()');
    expect(screen.getByTestId('workbench-closed')).toBeTruthy();
    expect(screen.queryByTestId('workbench-text')).toBeNull();
  });
});

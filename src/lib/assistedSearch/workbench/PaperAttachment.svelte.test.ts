// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';

import PaperAttachment from './PaperAttachment.svelte';

const props = (over = {}) => ({
  paper: undefined,
  error: undefined,
  ...over,
});

describe('PaperAttachment', () => {
  it('takes no space without a paper or an error', () => {
    const { container } = render(PaperAttachment, props());
    expect(container.children).toHaveLength(0);
  });

  it('shows the paper, its pages, and that only its text was read', () => {
    render(PaperAttachment, props({ paper: { id: 'p1', name: 'paper.pdf', pages: 25 } }));
    const shown = screen.getByTestId('workbench-paper').textContent?.replace(/\s+/g, ' ');
    expect(shown).toContain('paper.pdf · 25 pages');
    expect(shown).toContain('Only the text was read, not its figures.');
  });

  it('says how to use a different paper once one is attached, and not before', async () => {
    const hint = /To use a different paper, start a new conversation\./;
    const { rerender } = render(PaperAttachment, props());
    expect(screen.queryByText(hint)).toBeNull();
    await rerender(props({ paper: { id: 'p1', name: 'paper.pdf', pages: 25 } }));
    expect(screen.getByText(hint)).toBeTruthy();
  });

  it('does not say the figures were left out when they can be read', () => {
    const paper = { id: 'p1', name: 'paper.pdf', pages: 25, figuresReadable: true };
    render(PaperAttachment, props({ paper }));
    const shown = screen.getByTestId('workbench-paper').textContent;
    expect(shown).not.toContain('Only the text was read');
    expect(shown?.replace(/\s+/g, ' ')).toContain('To use a different paper, start a new');
  });

  it('uses the singular for one page', () => {
    render(PaperAttachment, props({ paper: { id: 'p1', name: 'a.pdf', pages: 1 } }));
    expect(screen.getByTestId('workbench-paper').textContent).toMatch(/1\s+page\b/);
  });

  it('announces an error', () => {
    render(PaperAttachment, props({ error: 'Only PDF files are accepted.' }));
    const alert = screen.getByRole('alert');
    expect(alert).toBe(screen.getByTestId('workbench-paper-error'));
    expect(alert.textContent).toContain('Only PDF files are accepted.');
  });
});

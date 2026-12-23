// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import PaperAttachment from './PaperAttachment.svelte';

const props = (over = {}) => ({
  paper: undefined,
  error: undefined,
  attaching: false,
  busy: false,
  onattach: vi.fn(),
  ...over,
});
const button = () => screen.getByTestId<HTMLButtonElement>('workbench-paper-attach');
const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

describe('PaperAttachment', () => {
  it('offers a labelled button when there is no paper', () => {
    render(PaperAttachment, props());
    expect(screen.getByRole('button', { name: 'Attach paper (PDF)' })).toBe(button());
    expect(button().disabled).toBe(false);
    expect(screen.queryByTestId('workbench-paper')).toBeNull();
    expect(screen.queryByTestId('workbench-paper-error')).toBeNull();
  });

  it('works by keyboard: the button is the control, and the file field is not a second tab stop', async () => {
    render(PaperAttachment, props());
    const opened = vi.spyOn(picker(), 'click').mockImplementation(() => {});
    button().focus();
    expect(document.activeElement).toBe(button());
    expect(button().tagName).toBe('BUTTON');
    expect(button().type).toBe('button');
    await fireEvent.click(button());
    expect(opened).toHaveBeenCalledTimes(1);
    expect(picker().hidden).toBe(true);
    expect(picker().accept).toContain('application/pdf');
  });

  it('hands over the chosen file, and the same file can be chosen again', async () => {
    const onattach = vi.fn();
    render(PaperAttachment, props({ onattach }));
    const file = new File(['%PDF-1.7'], 'paper.pdf', { type: 'application/pdf' });
    Object.defineProperty(picker(), 'files', { value: [file] });
    const cleared = vi.spyOn(picker(), 'value', 'set');
    await fireEvent.change(picker());
    expect(onattach).toHaveBeenCalledWith(file);
    expect(cleared).toHaveBeenCalledWith('');
  });

  it('says it is reading while the paper is attached, with the button disabled', () => {
    render(PaperAttachment, props({ attaching: true }));
    expect(button().disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Reading the paper…');
  });

  it('is disabled while a turn runs', () => {
    render(PaperAttachment, props({ busy: true }));
    expect(button().disabled).toBe(true);
    expect(screen.queryByText('Reading the paper…')).toBeNull();
  });

  it('shows the paper, its pages, and that only its text was read', () => {
    render(PaperAttachment, props({ paper: { id: 'p1', name: 'paper.pdf', pages: 25 } }));
    const shown = screen.getByTestId('workbench-paper').textContent?.replace(/\s+/g, ' ');
    expect(shown).toContain('paper.pdf · 25 pages');
    expect(shown).toContain('Only the text was read, not its figures.');
    expect(screen.queryByTestId('workbench-paper-attach')).toBeNull();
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

  it('announces an error, and the button stays', () => {
    render(PaperAttachment, props({ error: 'Only PDF files are accepted.' }));
    const alert = screen.getByRole('alert');
    expect(alert).toBe(screen.getByTestId('workbench-paper-error'));
    expect(alert.textContent).toContain('Only PDF files are accepted.');
    expect(button().disabled).toBe(false);
  });
});

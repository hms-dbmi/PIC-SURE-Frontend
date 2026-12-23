// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import PaperAttachButton from './PaperAttachButton.svelte';

const props = (over = {}) => ({ disabled: false, onattach: vi.fn(), ...over });
const button = () => screen.getByTestId<HTMLButtonElement>('workbench-paper-attach');
const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

describe('PaperAttachButton', () => {
  it('is an icon with a name', () => {
    render(PaperAttachButton, props());
    expect(screen.getByRole('button', { name: 'Attach paper (PDF)' })).toBe(button());
    expect(button().disabled).toBe(false);
  });

  it('can be disabled', () => {
    render(PaperAttachButton, props({ disabled: true }));
    expect(button().disabled).toBe(true);
  });

  it('works by keyboard: the button is the control, and the file field is not a second tab stop', async () => {
    render(PaperAttachButton, props());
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
    render(PaperAttachButton, props({ onattach }));
    const file = new File(['%PDF-1.7'], 'paper.pdf', { type: 'application/pdf' });
    Object.defineProperty(picker(), 'files', { value: [file] });
    const cleared = vi.spyOn(picker(), 'value', 'set');
    await fireEvent.change(picker());
    expect(onattach).toHaveBeenCalledWith(file);
    expect(cleared).toHaveBeenCalledWith('');
  });
});

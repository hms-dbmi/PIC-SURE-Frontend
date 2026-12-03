// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import CopyButton from '#lib/ui/CopyButton.svelte';

const writeText = vi.fn<(text: string) => Promise<void>>();

function renderButton() {
  const oncopy = vi.fn();
  render(CopyButton, { itemToCopy: 'secret', oncopy });
  return { oncopy, button: screen.getByTestId('ui-copy-trigger') };
}

describe('CopyButton', () => {
  beforeEach(() => {
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });
  afterEach(() => vi.useRealTimers());

  it('says the copy failed, and nothing else, when the clipboard write is rejected', async () => {
    let reject!: (cause: Error) => void;
    writeText.mockReturnValue(new Promise((_, rejectWith) => (reject = rejectWith)));
    const { oncopy, button } = renderButton();

    await fireEvent.click(button);
    expect(screen.queryByRole('tooltip')).toBeNull();

    reject(new Error('copy denied'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Copy failed');
    expect(screen.queryByText('Copied!')).toBeNull();
    expect(button).toHaveTextContent('Copy');
    expect(oncopy).not.toHaveBeenCalled();
  });

  it('confirms a copy and closes the confirmation when the button resets', async () => {
    vi.useFakeTimers();
    writeText.mockResolvedValue();
    const { oncopy, button } = renderButton();

    await fireEvent.click(button);
    await vi.advanceTimersByTimeAsync(0);

    expect(writeText).toHaveBeenCalledWith('secret');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Copied!');
    expect(button).toHaveTextContent('Copied!');
    expect(oncopy).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(4500);
    expect(button).toHaveTextContent('Copy');
    await vi.advanceTimersByTimeAsync(300);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

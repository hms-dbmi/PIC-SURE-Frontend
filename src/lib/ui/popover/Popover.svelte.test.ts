// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import PopoverHost from '../../../../tests/support/fixtures/PopoverHost.svelte';

describe('Popover', () => {
  afterEach(() => vi.useRealTimers());

  it('opens on click again after its parent closes it through bind:open', async () => {
    render(PopoverHost);
    const trigger = screen.getByRole('button', { name: 'Details' });

    await fireEvent.click(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Some details');

    await fireEvent.click(screen.getByRole('button', { name: 'Close from outside' }));
    expect(screen.queryByRole('tooltip')).toBeNull();

    await fireEvent.click(trigger);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Some details');
  });

  it('stays closed when its parent closes it before a pending hover would open it', async () => {
    vi.useFakeTimers();
    render(PopoverHost, { triggerTypes: ['click', 'hover'] });
    const trigger = screen.getByRole('button', { name: 'Details' });

    await fireEvent.mouseMove(trigger);
    await fireEvent.click(trigger);
    await fireEvent.click(screen.getByRole('button', { name: 'Close from outside' }));
    await vi.advanceTimersByTimeAsync(500);

    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import PopoverHost from '../../../../tests/support/fixtures/PopoverHost.svelte';

describe('Popover', () => {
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
});

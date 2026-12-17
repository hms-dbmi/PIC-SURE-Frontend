// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';

const { goto } = vi.hoisted(() => ({ goto: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

import FilterWarning from '#lib/explorer/components/FilterWarning.svelte';
import { filterState } from '#lib/query/filters.svelte.ts';

const NOT_AUTHORIZED = 'You are not authorized to access the data in Explore';

function warn(kind: typeof filterState.warning) {
  filterState.warning = kind;
  flushSync();
}

describe('FilterWarning', () => {
  beforeEach(() => {
    goto.mockReset().mockResolvedValue(undefined);
    vi.spyOn(filterState, 'removeInvalid').mockResolvedValue();
  });

  afterEach(() => {
    filterState.warning = undefined;
    vi.restoreAllMocks();
  });

  it('opens with the message for the warning that was raised', async () => {
    render(FilterWarning);
    expect(screen.queryByRole('alertdialog')).toBeNull();

    warn('notAuthorized');

    expect(await screen.findByText(new RegExp(NOT_AUTHORIZED))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeTruthy();
  });

  // The dialog fades out after the warning clears; it must not flash the other warning's text.
  it('keeps its text while it closes', async () => {
    render(FilterWarning);
    warn('notAuthorized');
    await screen.findByText(new RegExp(NOT_AUTHORIZED));

    warn(undefined);

    expect(screen.getByText(new RegExp(NOT_AUTHORIZED))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Discover' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('clears the warning when its close button closes it', async () => {
    render(FilterWarning);
    warn('stigmatizing');

    await fireEvent.click(await screen.findByRole('button', { name: 'Close' }));

    expect(filterState.warning).toBeUndefined();
  });

  it('removes the invalid filters and clears the warning', async () => {
    render(FilterWarning);
    warn('notAuthorized');

    await fireEvent.click(await screen.findByRole('button', { name: 'Remove Invalid Filters' }));

    await waitFor(() => expect(filterState.warning).toBeUndefined());
    expect(filterState.removeInvalid).toHaveBeenCalledOnce();
    expect(goto).toHaveBeenCalledWith('/explorer');
  });

  it('goes back and clears the warning', async () => {
    render(FilterWarning);
    warn('stigmatizing');

    await fireEvent.click(await screen.findByRole('button', { name: 'Back to Explore' }));

    expect(filterState.warning).toBeUndefined();
    expect(goto).toHaveBeenCalledWith('/explorer');
  });
});

// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/svelte';

import TwoSteppers from '../../../../tests/support/fixtures/TwoSteppers.svelte';

describe('Stepper', () => {
  it('announces named badges and marks the current step as navigation advances', async () => {
    const { getByRole } = render(TwoSteppers, { named: true });
    const first = within(getByRole('region', { name: 'first stepper' }));
    const steps = within(first.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent?.trim())).toEqual([
      'Cohort Details',
      'Data Format',
    ]);
    expect(steps[0].getAttribute('aria-current')).toBe('step');
    expect(steps[1].hasAttribute('aria-current')).toBe(false);
    await fireEvent.click(first.getByRole('button', { name: /Next/ }));
    await waitFor(() => expect(steps[1].getAttribute('aria-current')).toBe('step'));
    expect(steps[0].hasAttribute('aria-current')).toBe(false);
    expect(steps.map((step) => step.textContent?.trim())).toEqual([
      'Cohort Details',
      'Data Format',
    ]);
  });

  it('keeps each stepper on its own step', async () => {
    const { getByRole } = render(TwoSteppers);
    const first = within(getByRole('region', { name: 'first stepper' }));
    const second = within(getByRole('region', { name: 'second stepper' }));

    expect(first.getAllByText('Step 1')).toHaveLength(1);
    expect(first.getByText('2')).toBeTruthy();

    await fireEvent.click(first.getByRole('button', { name: /Next/ }));

    await waitFor(() => expect(first.getByText('first step two')).toBeTruthy());
    expect(first.getByRole('button', { name: /Finish first/ })).toBeTruthy();
    expect(second.getByText('second step one')).toBeTruthy();
    expect(second.queryByText('second step two')).toBeNull();
    expect(second.getByText('2')).toBeTruthy();
  });

  it('says why a locked Next is unavailable and stays put when it is clicked', async () => {
    const { getByRole } = render(TwoSteppers, { lockedReason: 'Name your dataset to continue.' });
    const first = within(getByRole('region', { name: 'first stepper' }));
    const next = first.getByRole('button', { name: /Next/ });

    expect(next).toHaveAttribute('aria-disabled', 'true');
    await fireEvent.click(next);
    expect(first.getByRole('tooltip')).toHaveTextContent('Name your dataset to continue.');
    expect(first.getByText('first step one')).toBeTruthy();
  });

  it('runs one Next at a time and stays put when it is refused', async () => {
    let finish: (advance: boolean) => void = () => {};
    const onnext = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { getByRole } = render(TwoSteppers, { onnext });
    const first = within(getByRole('region', { name: 'first stepper' }));
    const next = first.getByRole('button', { name: /Next/ });

    await fireEvent.click(next);
    await waitFor(() => expect(onnext).toHaveBeenCalledTimes(1));
    expect(next).toBeDisabled();
    await fireEvent.click(next);
    finish(false);

    await waitFor(() => expect(next).toBeEnabled());
    expect(onnext).toHaveBeenCalledTimes(1);
    expect(first.getByText('first step one')).toBeTruthy();

    await fireEvent.click(next);
    await waitFor(() => expect(onnext).toHaveBeenCalledTimes(2));
    finish(true);
    await waitFor(() => expect(first.getByText('first step two')).toBeTruthy());
  });

  it('opens at the start step without showing the steps before it, and goes back to them', async () => {
    const { getByRole } = render(TwoSteppers, { named: true, start: 'two' });
    const first = within(getByRole('region', { name: 'first stepper' }));
    const steps = within(first.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');

    expect(first.getByText('first step two')).toBeTruthy();
    expect(first.queryByText('first step one')).toBeNull();
    expect(steps[1].getAttribute('aria-current')).toBe('step');

    await fireEvent.click(first.getByRole('button', { name: /Back/ }));

    await waitFor(() => expect(first.getByText('first step one')).toBeTruthy());
    expect(steps[0].getAttribute('aria-current')).toBe('step');
  });
});

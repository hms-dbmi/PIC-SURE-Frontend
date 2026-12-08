// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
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
});

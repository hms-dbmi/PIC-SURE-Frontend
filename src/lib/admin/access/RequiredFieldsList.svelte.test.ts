// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import RequiredFieldsList from './RequiredFieldsList.svelte';
vi.mock('#lib/auth/session.svelte.ts', () => ({ session: { isTopAdmin: true } }));
it('deletes the original required field after unsaved edits', async () => {
  const onupdate = vi.fn();
  render(RequiredFieldsList, {
    fields: JSON.stringify([
      { label: 'Original', id: 'original' },
      { label: 'Other', id: 'other' },
    ]),
    onupdate,
  });
  await fireEvent.click(screen.getAllByTestId('admin-required-field-edit')[0]);
  await fireEvent.input(screen.getAllByLabelText('Label:')[0], { target: { value: 'Edited' } });
  await fireEvent.input(screen.getAllByLabelText('ID:')[0], { target: { value: 'edited' } });
  await fireEvent.click(screen.getAllByTestId('admin-required-field-delete')[0]);
  expect(onupdate).toHaveBeenCalledWith(JSON.stringify([{ label: 'Other', id: 'other' }]));
});

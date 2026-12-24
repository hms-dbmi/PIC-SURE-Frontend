// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import ConfigFieldRow from '#lib/admin/settings/ConfigFieldRow.svelte';
import { describeConfigField } from '#lib/config/admin.ts';
import { adminConfig } from '#lib/admin/settings/adminConfig.svelte.ts';
import type { ConfigFieldSchema, FieldOrigin } from '#lib/config/admin.ts';
import type { ConfigMap, ConfigObject } from '#lib/config/resolve.ts';

vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { success: vi.fn(), error: vi.fn() } }));

vi.mock('#lib/config/admin.ts', async () => ({
  ...(await vi.importActual<typeof import('#lib/config/admin.ts')>('#lib/config/admin.ts')),
  describeConfigField: vi.fn(),
}));

const mockDescribeConfigField = vi.mocked(describeConfigField);
const mockAddConfigRow = vi.spyOn(adminConfig, 'add');
const mockUpdateConfigRow = vi.spyOn(adminConfig, 'update');
const mockDeleteConfigRow = vi.spyOn(adminConfig, 'remove');

const booleanSchema: ConfigFieldSchema = {
  name: 'ENABLE_FOO',
  type: 'boolean',
  default: false,
  description: 'Enables foo.',
  group: 'test',
  groupLabel: 'Test Group',
};

const stringSchema: ConfigFieldSchema = {
  name: 'APP_NAME',
  type: 'string',
  default: 'PIC-SURE',
  description: 'The application name.',
  group: 'test',
  groupLabel: 'Test Group',
};

function baseProps(schema: ConfigFieldSchema, apiMap: ConfigMap = {}) {
  return { schema, apiMap, envMap: {} as ConfigMap, apiAvailable: true, kind: 'features' as const };
}

describe('ConfigFieldRow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pre-populates a boolean field from its env value when there is no API row', () => {
    mockDescribeConfigField.mockReturnValue({
      origin: 'env',
      envValue: 'true',
      disabled: false,
    } as FieldOrigin);

    render(ConfigFieldRow, baseProps(booleanSchema));

    const checkbox = screen.getByTestId('admin-config-field-input-ENABLE_FOO') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    // Pre-populated, unedited state must not look dirty - Save stays hidden entirely.
    expect(screen.queryByTestId('admin-config-field-save-ENABLE_FOO')).not.toBeInTheDocument();
  });

  it('pre-populates a boolean field from its schema default when there is no API row or env var', () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);

    render(ConfigFieldRow, baseProps({ ...booleanSchema, default: true }));

    const checkbox = screen.getByTestId('admin-config-field-input-ENABLE_FOO') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(screen.queryByTestId('admin-config-field-save-ENABLE_FOO')).not.toBeInTheDocument();
  });

  it('pre-populates a text field from its schema default', () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);

    render(ConfigFieldRow, baseProps(stringSchema));

    const input = screen.getByTestId('admin-config-field-input-APP_NAME') as HTMLInputElement;
    expect(input.value).toBe('PIC-SURE');
    expect(screen.queryByTestId('admin-config-field-save-APP_NAME')).not.toBeInTheDocument();
  });

  it('prefers the API row value over env/default when origin is api', () => {
    const apiRow: ConfigObject = { uuid: 'row-1', name: 'APP_NAME', value: 'Custom Name' };
    mockDescribeConfigField.mockReturnValue({
      origin: 'api',
      apiRow,
      disabled: false,
    } as FieldOrigin);

    render(ConfigFieldRow, baseProps(stringSchema, { [apiRow.name]: apiRow }));

    expect(
      (screen.getByTestId('admin-config-field-input-APP_NAME') as HTMLInputElement).value,
    ).toBe('Custom Name');
  });

  it('shows Save, enabled, once the pre-populated value is edited', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);

    render(ConfigFieldRow, baseProps(stringSchema));

    const input = screen.getByTestId('admin-config-field-input-APP_NAME');
    expect(screen.queryByTestId('admin-config-field-save-APP_NAME')).not.toBeInTheDocument();

    await fireEvent.input(input, { target: { value: 'Something Else' } });

    expect(screen.getByTestId('admin-config-field-save-APP_NAME')).toBeEnabled();
  });

  it('disables inputs when the field is disabled (env overrides in override mode)', () => {
    mockDescribeConfigField.mockReturnValue({
      origin: 'env',
      envValue: 'true',
      disabled: true,
    } as FieldOrigin);

    render(ConfigFieldRow, baseProps(booleanSchema));

    expect(screen.getByTestId('admin-config-field-input-ENABLE_FOO')).toBeDisabled();
    // Unedited (not dirty), so Save stays hidden regardless of the disabled state.
    expect(screen.queryByTestId('admin-config-field-save-ENABLE_FOO')).not.toBeInTheDocument();
  });

  it('saves an edited value by adding a new API row when none exists yet', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    mockAddConfigRow.mockResolvedValue({ uuid: 'new', name: 'APP_NAME', value: 'New Name' });

    render(ConfigFieldRow, baseProps(stringSchema));

    await fireEvent.input(screen.getByTestId('admin-config-field-input-APP_NAME'), {
      target: { value: 'New Name' },
    });
    await fireEvent.click(screen.getByTestId('admin-config-field-save-APP_NAME'));

    expect(mockAddConfigRow).toHaveBeenCalledWith('features', 'APP_NAME', 'New Name');
    expect(mockUpdateConfigRow).not.toHaveBeenCalled();
  });

  it('saves an edited value by updating the existing API row', async () => {
    const apiRow: ConfigObject = { uuid: 'row-1', name: 'APP_NAME', value: 'Custom Name' };
    mockDescribeConfigField.mockReturnValue({
      origin: 'api',
      apiRow,
      disabled: false,
    } as FieldOrigin);
    mockUpdateConfigRow.mockResolvedValue({ ...apiRow, value: 'Updated Name' });

    render(ConfigFieldRow, baseProps(stringSchema, { [apiRow.name]: apiRow }));

    await fireEvent.input(screen.getByTestId('admin-config-field-input-APP_NAME'), {
      target: { value: 'Updated Name' },
    });
    await fireEvent.click(screen.getByTestId('admin-config-field-save-APP_NAME'));

    expect(mockUpdateConfigRow).toHaveBeenCalledWith('features', {
      ...apiRow,
      value: 'Updated Name',
    });
  });

  it('resets to default by deleting the API row', async () => {
    const apiRow: ConfigObject = { uuid: 'row-1', name: 'APP_NAME', value: 'Custom Name' };
    mockDescribeConfigField.mockReturnValue({
      origin: 'api',
      apiRow,
      disabled: false,
    } as FieldOrigin);
    mockDeleteConfigRow.mockResolvedValue(undefined);

    render(ConfigFieldRow, baseProps(stringSchema, { [apiRow.name]: apiRow }));

    await fireEvent.click(screen.getByTestId('admin-config-field-reset-APP_NAME'));

    expect(mockDeleteConfigRow).toHaveBeenCalledWith('features', 'row-1');
  });

  it('truncates a long description behind a Show more/Show less toggle', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    const longDescription = 'A'.repeat(200);

    render(ConfigFieldRow, baseProps({ ...stringSchema, description: longDescription }));

    const description = screen.getByTestId('admin-config-field-description-APP_NAME');
    expect(description.textContent?.length).toBeLessThan(longDescription.length);

    await fireEvent.click(screen.getByTestId('admin-config-field-expand-APP_NAME'));

    expect(description.textContent).toBe(longDescription);
  });

  it('does not show a Show more toggle when a description only overflows in UTF-16 units', () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    // 150 visible characters, but the emoji makes the UTF-16 length 151.
    const description = `${'A'.repeat(149)}😀`;

    render(ConfigFieldRow, baseProps({ ...stringSchema, description }));

    expect(screen.getByTestId('admin-config-field-description-APP_NAME').textContent).toBe(
      description,
    );
    expect(screen.queryByTestId('admin-config-field-expand-APP_NAME')).not.toBeInTheDocument();
  });

  it('does not show a Show more toggle for a short description', () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);

    render(ConfigFieldRow, baseProps(stringSchema));

    expect(screen.queryByTestId('admin-config-field-expand-APP_NAME')).not.toBeInTheDocument();
  });

  it('disables Save for an invalid integer value', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    const intSchema: ConfigFieldSchema = {
      name: 'MAX_ITEMS',
      type: 'int',
      default: 10,
      description: 'Max items.',
      group: 'test',
      groupLabel: 'Test Group',
    };

    render(ConfigFieldRow, baseProps(intSchema));

    const input = screen.getByTestId('admin-config-field-input-MAX_ITEMS') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: '12abc' } });

    expect(screen.getByTestId('admin-config-field-error-MAX_ITEMS')).toBeInTheDocument();
    expect(screen.getByTestId('admin-config-field-save-MAX_ITEMS')).toBeDisabled();
  });

  it('disables Save for malformed JSON', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    const jsonSchema: ConfigFieldSchema = {
      name: 'BAD_JSON',
      type: 'json',
      default: [],
      description: 'Some JSON list.',
      group: 'test',
      groupLabel: 'Test Group',
    };

    render(ConfigFieldRow, baseProps(jsonSchema));

    const textarea = screen.getByTestId('admin-config-field-input-BAD_JSON') as HTMLTextAreaElement;
    await fireEvent.input(textarea, { target: { value: '{not valid json' } });

    expect(screen.getByTestId('admin-config-field-error-BAD_JSON')).toBeInTheDocument();
    expect(screen.getByTestId('admin-config-field-save-BAD_JSON')).toBeDisabled();
  });

  it('reformats JSON via the Pretty-print action', async () => {
    mockDescribeConfigField.mockReturnValue({ origin: 'default', disabled: false } as FieldOrigin);
    const jsonSchema: ConfigFieldSchema = {
      name: 'SOME_JSON',
      type: 'json',
      default: [],
      description: 'Some JSON list.',
      group: 'test',
      groupLabel: 'Test Group',
    };

    render(ConfigFieldRow, baseProps(jsonSchema));

    const textarea = screen.getByTestId(
      'admin-config-field-input-SOME_JSON',
    ) as HTMLTextAreaElement;
    await fireEvent.input(textarea, { target: { value: '{"a":1,"b":2}' } });
    await fireEvent.click(screen.getByTestId('admin-config-field-prettify-SOME_JSON'));

    expect(textarea.value).toBe(JSON.stringify({ a: 1, b: 2 }, null, 2));
  });
  it('disables reset while removal is pending and re-enables it afterwards', async () => {
    const apiRow: ConfigObject = { uuid: 'row-1', name: 'APP_NAME', value: 'Custom' };
    mockDescribeConfigField.mockReturnValue({ origin: 'api', apiRow, disabled: false });
    let finish!: () => void;
    mockDeleteConfigRow.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(ConfigFieldRow, baseProps(stringSchema, { APP_NAME: apiRow }));
    const reset = screen.getByTestId('admin-config-field-reset-APP_NAME');
    await fireEvent.click(reset);
    await fireEvent.click(reset);
    expect(mockDeleteConfigRow).toHaveBeenCalledTimes(1);
    expect(reset).toBeDisabled();
    finish();
    await vi.waitFor(() => expect(reset).toBeEnabled());
  });
});

// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

import CellCode from './CellCode.svelte';

const evil = 'x = "<img src=x onerror=alert(1)>"';

async function open() {
  const details = screen.getByTestId('workbench-cell-code').closest('details')!;
  details.open = true;
  await fireEvent(details, new Event('toggle'));
  return details;
}

describe('CellCode', () => {
  it('loads the highlighter only once opened, then highlights', async () => {
    const load = vi.fn(() => import('#lib/ui/CodeBlock.svelte'));
    render(CellCode, { code: 'import pandas as pd', load });
    expect(load).not.toHaveBeenCalled();
    const details = await open();
    await waitFor(() => expect(details.querySelector('.shiki')).toBeTruthy());
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('import pandas as pd');
  });

  it('never renders code as markup, highlighted or not', async () => {
    render(CellCode, { code: evil });
    expect(document.querySelector('img')).toBeNull();
    const details = await open();
    await waitFor(() => expect(details.querySelector('.shiki')).toBeTruthy());
    expect(document.querySelector('img')).toBeNull();
    expect(details.textContent).toContain(evil);
  });

  it('shows plain code when the highlighter cannot load', async () => {
    const load = vi.fn(async () => {
      throw new Error('chunk is gone');
    });
    render(CellCode, { code: 'df.head()', load });
    await open();
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.head()');
  });
});

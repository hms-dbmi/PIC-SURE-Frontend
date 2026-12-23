// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';

const mockConfig = vi.hoisted(() => ({ features: { login: { open: false } } }));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/config/config.svelte.ts', () => ({ config: mockConfig }));
vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: vi.fn(() => ({})),
  registerSignedInUser: vi.fn(),
}));

import Shell from '#lib/shell/Shell.svelte';
import { session } from '#lib/auth/session.svelte.ts';

const children = createRawSnippet(() => ({ render: () => '<p>Page content</p>' }));

afterEach(() => {
  cleanup();
  session.removeToken();
});

describe('Shell', () => {
  it('renders for a signed-out visitor on an open deployment', () => {
    mockConfig.features.login.open = true;
    render(Shell, { children });

    expect(screen.getByText('Page content')).toBeInTheDocument();
  });

  it('hides the page, but keeps it mounted, while something above it has the focus', async () => {
    mockConfig.features.login.open = true;
    const { rerender } = render(Shell, { children });
    const content = screen.getByText('Page content');
    await rerender({ children, focus: true });
    expect(screen.getByText('Page content')).toBe(content);
    expect(content.closest('main')).toHaveClass('hidden');
    await rerender({ children, focus: false });
    expect(content.closest('main')).not.toHaveClass('hidden');
  });

  describe('on a closed deployment', () => {
    it('renders nothing for a signed-out visitor', () => {
      mockConfig.features.login.open = false;
      render(Shell, { children });

      expect(screen.queryByText('Page content')).not.toBeInTheDocument();
    });

    it('stays on screen when the session ends, until the logout navigates away', () => {
      mockConfig.features.login.open = false;
      session.setToken('token');
      render(Shell, { children });

      session.removeToken();
      flushSync();

      expect(screen.getByText('Page content')).toBeInTheDocument();
    });
  });
});

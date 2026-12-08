// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const { createInstance, login, reset, log, error } = vi.hoisted(() => ({
  createInstance: vi.fn(),
  login: vi.fn(),
  reset: vi.fn(),
  log: vi.fn(),
  error: vi.fn(),
}));
vi.mock('#lib/auth/providerRegistry.ts', () => ({ createInstance }));
vi.mock('#lib/explorer/search.svelte.ts', () => ({ explorerSearch: { reset } }));
vi.mock('#lib/telemetry/logger.ts', () => ({ log, createLog: vi.fn() }));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { error } }));

import LoginButton from './LoginButton.svelte';
const provider = { name: 'GOOGLE', type: 'AUTH0', description: 'Google', enabled: true };

beforeEach(() => {
  vi.clearAllMocks();
  createInstance.mockResolvedValue({ login });
  login.mockResolvedValue(undefined);
});

describe('starting a login', () => {
  it('starts and logs once while loading the provider and waiting to leave for it', async () => {
    const loading = Promise.withResolvers<{ login: typeof login }>();
    const starting = Promise.withResolvers<void>();
    createInstance.mockReturnValue(loading.promise);
    login.mockReturnValue(starting.promise);
    render(LoginButton, { provider, redirectTo: '/dataset' });
    const button = screen.getByRole('button', { name: 'Log In' });

    await Promise.all([fireEvent.click(button), fireEvent.click(button)]);
    expect(createInstance).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();

    loading.resolve({ login });
    await waitFor(() => expect(login).toHaveBeenCalledWith('/dataset', 'AUTH0'));
    await fireEvent.click(button);
    expect(login).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();

    starting.resolve();
    await waitFor(() => expect(reset).toHaveBeenCalledOnce());
    expect(button).toBeDisabled();
    await fireEvent.click(button);
    expect(createInstance).toHaveBeenCalledOnce();
  });

  it('allows another login when Back restores the page from the back-forward cache', async () => {
    render(LoginButton, { provider });
    const button = screen.getByRole('button', { name: 'Log In' });
    await fireEvent.click(button);
    await waitFor(() => expect(reset).toHaveBeenCalledOnce());

    await fireEvent(window, Object.assign(new Event('pageshow'), { persisted: false }));
    expect(button).toBeDisabled();
    await fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
    expect(button).toBeEnabled();

    await fireEvent.click(button);
    await waitFor(() => expect(login).toHaveBeenCalledTimes(2));
  });

  it.each(['provider load', 'provider login'])('allows retry after failed %s', async (stage) => {
    const failed = Promise.withResolvers<never>();
    (stage === 'provider load' ? createInstance : login).mockReturnValueOnce(failed.promise);
    render(LoginButton, { provider });
    const button = screen.getByRole('button', { name: 'Log In' });
    await fireEvent.click(button);
    await waitFor(() => expect(createInstance).toHaveBeenCalledOnce());
    failed.reject(new Error('Login unavailable'));

    await waitFor(() => expect(button).toBeEnabled());
    expect(error).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
    await fireEvent.click(button);
    await waitFor(() => expect(reset).toHaveBeenCalledOnce());
    expect(createInstance).toHaveBeenCalledTimes(2);
  });
});

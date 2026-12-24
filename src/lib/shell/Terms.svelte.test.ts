// @vitest-environment happy-dom
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const mockLogout = vi.hoisted(() => vi.fn());
const mockGoto = vi.hoisted(() => vi.fn());

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({
  goto: (...args: unknown[]) => mockGoto(...args),
  invalidateAll: vi.fn(),
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { enforceTermsOfService: true },
    branding: { termsOfService: { rejectionUrl: '' } },
  },
}));
vi.mock('#lib/api/psama/tos.ts', () => ({
  latest: vi.fn().mockResolvedValue('<p>Terms</p>'),
  accept: vi.fn(),
}));
vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: { token: 'token', login: vi.fn(), logout: (...args: unknown[]) => mockLogout(...args) },
}));
vi.mock('#lib/telemetry/logger.ts', () => ({ log: vi.fn(), createLog: vi.fn() }));

vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { error: vi.fn() } }));

import * as tos from '#lib/api/psama/tos.ts';
import { session } from '#lib/auth/session.svelte.ts';
import { toaster } from '#lib/ui/toaster.ts';
import { invalidateAll } from '$app/navigation';
import Terms from '#lib/shell/Terms.svelte';

describe('rejecting the terms of service', () => {
  it('logs out and discards the query, as a logout the user chose', async () => {
    mockLogout.mockResolvedValue(undefined);
    render(Terms, { required: true, onclose: vi.fn() });

    await fireEvent.click(await screen.findByTestId('terms-reject'));

    expect(mockLogout).toHaveBeenCalledWith(undefined, false, { discardQuery: true });
  });

  it('leaves the navigation to logout, which resets the query only after it has navigated', async () => {
    mockLogout.mockResolvedValue(undefined);
    render(Terms, { required: true, onclose: vi.fn() });

    await fireEvent.click(await screen.findByTestId('terms-reject'));
    await Promise.resolve();

    expect(mockGoto).not.toHaveBeenCalled();
  });
});

describe('accepting the terms of service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tos.accept).mockResolvedValue(undefined);
    vi.mocked(session.login).mockResolvedValue(undefined);
  });

  it('submits once until acceptance and the profile reload both finish', async () => {
    const saving = Promise.withResolvers<void>();
    const profile = Promise.withResolvers<void>();
    vi.mocked(tos.accept).mockReturnValue(saving.promise);
    vi.mocked(session.login).mockReturnValue(profile.promise);
    const onclose = vi.fn();
    render(Terms, { required: true, onclose });
    const button = await screen.findByTestId('terms-accept');

    await Promise.all([fireEvent.click(button), fireEvent.click(button)]);
    expect(tos.accept).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    saving.resolve();
    await waitFor(() => expect(session.login).toHaveBeenCalledExactlyOnceWith('token'));
    await fireEvent.click(button);
    expect(tos.accept).toHaveBeenCalledOnce();
    expect(onclose).not.toHaveBeenCalled();
    profile.resolve();
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(invalidateAll).toHaveBeenCalledOnce();
  });

  it.each(['acceptance', 'profile reload'])('allows retry after failed %s', async (stage) => {
    const failed = Promise.withResolvers<never>();
    if (stage === 'acceptance') vi.mocked(tos.accept).mockReturnValueOnce(failed.promise);
    else vi.mocked(session.login).mockReturnValueOnce(failed.promise);
    const onclose = vi.fn();
    render(Terms, { required: true, onclose });
    const button = await screen.findByTestId('terms-accept');
    await fireEvent.click(button);
    failed.reject(new Error('Unavailable'));
    await waitFor(() => expect(toaster.error).toHaveBeenCalledOnce());
    expect(button).toBeEnabled();
    expect(onclose).not.toHaveBeenCalled();

    await fireEvent.click(button);
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(tos.accept).toHaveBeenCalledTimes(2);
  });
});

<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import { toaster } from '#lib/ui/toaster.ts';
  import type { ButtonSize, ButtonVariant } from '#lib/ui/button.ts';

  import { createInstance } from '#lib/auth/providerRegistry.ts';
  import { sanitizeHTML } from '#lib/utils/html.ts';
  import type { AuthData } from '#lib/auth/providers/AuthProvider.ts';
  import { explorerSearch } from '#lib/explorer/search.svelte.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';

  interface Props {
    provider: AuthData | undefined;
    helpText?: string;
    buttonText?: string;
    redirectTo?: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
  }

  const {
    provider,
    helpText,
    buttonText = 'Log In',
    redirectTo = '/',
    variant = 'filled-bordered',
    size = 'md',
    class: className = '',
  }: Props = $props();

  const testId = $derived(`login-provider-${provider?.name?.toLowerCase()}`);
  let imageSrc: string | undefined = $derived(
    provider?.imagesrc ? './' + provider.imagesrc : undefined,
  );
  const help = $derived(sanitizeHTML(helpText ?? ''));

  let starting = $state(false);

  let login = async (redirectTo: string, providerType: string) => {
    if (starting) return;
    starting = true;
    try {
      log(
        createLog(
          'AUTH_LOGIN',
          'login.click',
          { provider: providerType },
          { idp: provider?.name ?? undefined },
        ),
      );
      const instance = await createInstance(provider!);
      await instance.login(redirectTo, providerType);
    } catch (err) {
      starting = false;
      console.error(err);
      toaster.error({ description: 'Unable to start login. Please try again.' });
      return;
    }
    explorerSearch.reset();
  };
</script>

<svelte:window
  onpageshow={(event) => {
    if (event.persisted) starting = false;
  }}
/>

{#if provider}
  <Button
    data-testid={testId}
    disabled={starting}
    {variant}
    {size}
    class={className}
    onclick={(e: Event) => {
      e.stopImmediatePropagation();
      login(redirectTo, provider!.type);
    }}
  >
    {#if imageSrc}
      <img src={imageSrc} alt={provider!.imagealt} class="mr-2 h-[1lh]" />
    {/if}
    <span>{buttonText}</span>
  </Button>

  {#if helpText && !provider?.alt}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <div class="help-text">{@html help}</div>
  {/if}
{:else}
  <Button
    {variant}
    class="m-1 w-full"
    disabled
    title="No provider selected"
    aria-label="No provider selected. Please select a provider from the dropdown menu above."
  >
    <span>Login</span>
  </Button>
{/if}

<style>
  .help-text {
    font-size: 0.8rem;
    color: var(--color-gray-500);
  }
</style>

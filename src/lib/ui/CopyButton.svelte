<script lang="ts">
  import Popover from '#lib/ui/popover/Popover.svelte';
  import Button from '#lib/ui/Button.svelte';
  import type { ButtonVariant } from '#lib/ui/button.ts';

  interface Props {
    itemToCopy: string;
    text?: string;
    altText?: string;
    useIcon?: boolean;
    icon?: string;
    altIcon?: string;
    'data-testid'?: string;
    'data-key'?: string;
    triggerTitle?: string;
    /** Button style for the text form; the icon form ignores it. */
    variant?: ButtonVariant;
    class?: string;
    /** Runs after a successful copy. */
    oncopy?: () => void;
  }

  const {
    itemToCopy,
    text = 'Copy',
    altText = 'Copied!',
    useIcon = false,
    icon = 'fa-regular fa-copy',
    altIcon = 'fa-regular fa-square-check',
    'data-testid': testid = '',
    'data-key': dataKey,
    triggerTitle,
    variant = 'none',
    class: className = '',
    oncopy,
  }: Props = $props();

  let result = $state<'copied' | 'failed'>();
  let open = $state(false);
  let resetTimer: ReturnType<typeof setTimeout>;

  const copied = $derived(result === 'copied');
  const activeIcon = $derived(copied ? altIcon : icon);
  const activeButtonText = $derived(copied ? altText : text);

  async function copy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(itemToCopy);
    } catch {
      ok = false;
    }
    clearTimeout(resetTimer);
    result = ok ? 'copied' : 'failed';
    open = true;
    resetTimer = setTimeout(() => {
      result = undefined;
      open = false;
    }, 4500);
    if (ok) oncopy?.();
  }
</script>

<Popover
  data-testid={testid || 'ui-copy'}
  bind:open
  triggerTypes={[]}
  color="secondary"
  placement="bottom"
>
  {#snippet trigger(props)}
    <Button
      {...props}
      variant={useIcon ? 'none' : variant}
      size={useIcon ? 'none' : 'md'}
      class="ml-4 {useIcon ? 'hover:text-primary-600' : ''} {className}"
      title={triggerTitle}
      aria-label={triggerTitle}
      data-key={dataKey}
      onclick={(event: MouseEvent) => {
        // Keeps the click from reaching a clickable table row around the button.
        event.stopPropagation();
        void copy();
      }}
    >
      {#if useIcon}
        <i class="fa-xl {activeIcon}"></i>
      {:else}
        {activeButtonText}
      {/if}
    </Button>
  {/snippet}
  {result === 'failed' ? 'Copy failed' : altText}
</Popover>

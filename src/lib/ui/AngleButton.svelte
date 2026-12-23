<script lang="ts">
  import type { ComponentProps, Snippet } from 'svelte';
  import Button from '#lib/ui/Button.svelte';

  interface Props extends Omit<ComponentProps<typeof Button>, 'variant' | 'size' | 'children'> {
    angle?: 'right' | 'left';
    variant?: 'tonal' | 'filled';
    children?: Snippet;
    focus?: () => void;
  }

  const {
    angle = 'left',
    variant = 'tonal',
    class: className = '',
    children,
    ...rest
  }: Props = $props();

  // soft already has a border; filled gets one in its text colour, like soft's.
  const variants = { tonal: 'soft', filled: 'filled' } as const;
  const borders = { tonal: '', filled: 'border' };
</script>

<Button
  {...rest}
  variant={variants[variant]}
  size="sm"
  class="h-fit {borders[variant]} disabled:opacity-75 {className}"
>
  {#if angle === 'left'}<i class="fa-solid fa-arrow-left mr-3"></i>{/if}
  {@render children?.()}
  {#if angle === 'right'}<i class="fa-solid fa-arrow-right ml-3"></i>{/if}
</Button>

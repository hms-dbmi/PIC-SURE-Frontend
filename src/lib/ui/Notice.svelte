<!-- @component An inline notice: an icon, an optional bold title, and its message. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import { cardClass, tones, warningMessageClass } from '#lib/ui/surface.ts';

  interface Props extends HTMLAttributes<HTMLDivElement> {
    tone?: 'info' | 'warning';
    title?: string;
    children: Snippet;
  }

  const { tone = 'info', title, children, class: className = '', ...rest }: Props = $props();

  const style = {
    info: { fill: tones['tonal-secondary'], icon: 'fa-circle-info' },
    warning: { fill: warningMessageClass, icon: 'fa-triangle-exclamation' },
  };
</script>

<div {...rest} class="{cardClass} {style[tone].fill} flex gap-3 px-4 py-3 {className}">
  <i class="fa-solid {style[tone].icon} mt-1" aria-hidden="true"></i>
  <div>
    {#if title}<b class="block">{title}</b>{/if}
    {@render children()}
  </div>
</div>

<script lang="ts">
  import { parseAnsi } from './ansi.ts';

  let { text }: { text: string } = $props();
</script>

<!-- No whitespace between the parts: this is drawn inside a `pre`. -->
<!-- prettier-ignore -->
{#each parseAnsi(text) as part, index (index)}{#if part.color || part.bold}<span
      class:font-bold={part.bold}
      data-color={part.color}>{part.text}</span
    >{:else}{part.text}{/if}{/each}

<style>
  [data-color='gray'] {
    color: light-dark(#5b6470, #a3adb8);
  }
  [data-color='red'] {
    color: light-dark(#b42318, #ff8a80);
  }
  [data-color='green'] {
    color: light-dark(#1b6e2c, #7ddc8c);
  }
  [data-color='yellow'] {
    color: light-dark(#7a5200, #f0c674);
  }
  [data-color='blue'] {
    color: light-dark(#1d4fa8, #8ab4f8);
  }
  [data-color='magenta'] {
    color: light-dark(#8b2a8b, #e6a0e6);
  }
  [data-color='cyan'] {
    color: light-dark(#0b6573, #76d7e4);
  }
</style>

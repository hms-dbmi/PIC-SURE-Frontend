<script module>
  import { createHighlighterCoreSync } from 'shiki/core';
  import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
  // Themes: https://shiki.style/themes
  import themeDarkPlus from 'shiki/themes/dark-plus.mjs';
  import themeLightPlus from 'shiki/themes/light-plus.mjs';
  // Languages: https://shiki.style/languages
  import bash from 'shiki/langs/bash.mjs';
  import python from 'shiki/langs/python.mjs';
  import r from 'shiki/langs/r.mjs';

  const shiki = createHighlighterCoreSync({
    engine: createJavaScriptRegexEngine(),
    themes: [themeDarkPlus, themeLightPlus],
    langs: [bash, python, r],
  });
</script>

<script lang="ts">
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import type { CodeBlockProps } from '#lib/ui/CodeBlock.types.ts';

  let { code = '', lang = 'bash', tone = 'dark', oncopy }: CodeBlockProps = $props();

  const generatedHtml = $derived(shiki.codeToHtml(code, { lang, theme: `${tone}-plus` }));
</script>

<div class="code-block relative">
  <CopyButton
    useIcon
    itemToCopy={code}
    {oncopy}
    data-testid="ui-code-block-copy"
    class="absolute top-2 right-2 {tone === 'dark' ? 'text-surface-300' : 'text-surface-700'}"
  />
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html generatedHtml}
</div>

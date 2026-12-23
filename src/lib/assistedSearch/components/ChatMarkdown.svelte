<script lang="ts">
  import { renderChatMarkdown } from '../model/markdown.ts';

  /** `text` is the assistant's markdown: untrusted, and sanitized here. */
  let { text, 'data-testid': testId }: { text: string; 'data-testid'?: string } = $props();
</script>

<div
  class="chat-markdown min-w-0 break-words rounded-[14px_14px_14px_4px] bg-surface-100-900 px-4 py-3 leading-relaxed"
  data-testid={testId}
>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized in renderChatMarkdown -->
  {@html renderChatMarkdown(text)}
</div>

<style>
  /* The bubble's padding sets the edges and the blocks only space each other, so that all of them line
     up. The app gives paragraphs a margin on every side, which has to go for that. */
  .chat-markdown :global(:where(p)) {
    margin: 0;
  }
  .chat-markdown > :global(* + *),
  .chat-markdown :global(li > * + *) {
    margin-top: 0.75rem;
  }
  .chat-markdown > :global(* + :is(h1, h2, h3, h4, h5, h6)) {
    margin-top: 1.25rem;
  }
  .chat-markdown > :global(:is(h1, h2, h3, h4, h5, h6) + *) {
    margin-top: 0.5rem;
  }
  /* The app's headings are sized for a page, not for a message. */
  .chat-markdown :global(:is(h1, h2)) {
    font-size: 1.25rem;
    line-height: 1.75rem;
    font-weight: 600;
  }
  .chat-markdown :global(:is(h3, h4, h5, h6)) {
    font-size: 1.125rem;
    line-height: 1.5rem;
    font-weight: 600;
  }
  .chat-markdown :global(ul) {
    list-style: disc;
    padding-left: 1.25rem;
  }
  .chat-markdown :global(ol) {
    list-style: decimal;
    padding-left: 1.25rem;
  }
  .chat-markdown :global(pre) {
    overflow-x: auto;
  }
  .chat-markdown :global(code) {
    font-family: monospace;
  }
  .chat-markdown :global(table) {
    display: block;
    max-width: 100%;
    overflow-x: auto;
    border-collapse: collapse;
    font-size: 0.875rem;
  }
  .chat-markdown :global(th),
  .chat-markdown :global(td) {
    padding: 0.25rem 0.75rem;
    text-align: left;
    vertical-align: top;
    border: 1px solid light-dark(var(--color-surface-300), var(--color-surface-700));
  }
  .chat-markdown :global(th) {
    font-weight: 600;
    background: light-dark(var(--color-surface-100), var(--color-surface-900));
  }
  /* Concept paths are long and unbroken, so let them wrap inside their cell. */
  .chat-markdown :global(td code) {
    word-break: break-all;
  }
  .chat-markdown :global(a) {
    text-decoration: underline;
  }
</style>

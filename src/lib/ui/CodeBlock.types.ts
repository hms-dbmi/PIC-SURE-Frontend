export interface CodeBlockProps {
  code?: string;
  lang?: 'python' | 'r' | 'bash';
  /** `light` is for code shown among other content, such as an analysis cell. */
  tone?: 'dark' | 'light';
  /** Runs after a successful copy. */
  oncopy?: () => void;
}

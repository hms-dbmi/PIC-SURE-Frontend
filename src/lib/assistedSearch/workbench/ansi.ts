export type AnsiColor =
  | 'gray'
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'default';

export type AnsiPart = { text: string; color?: AnsiColor; bold?: boolean };

// Black and white are left to the theme, which knows what it is drawn on.
const BASIC: AnsiColor[] = [
  'default',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'default',
];

// eslint-disable-next-line no-control-regex
const CODE = /\u001b\[([0-9;]*)([A-Za-z])/g;

/** The nearest named colour, by which channels stand out. */
function nameRgb(r: number, g: number, b: number): AnsiColor {
  const max = Math.max(r, g, b);
  if (max - Math.min(r, g, b) < 40) return max < 60 || max > 200 ? 'default' : 'gray';
  const strong = (channel: number) => channel > max * 0.6;
  const key = `${+strong(r)}${+strong(g)}${+strong(b)}`;
  const names: Record<string, AnsiColor> = {
    '100': 'red',
    '010': 'green',
    '001': 'blue',
    '110': 'yellow',
    '101': 'magenta',
    '011': 'cyan',
  };
  return names[key] ?? 'default';
}

function name256(n: number): AnsiColor | undefined {
  if (!Number.isInteger(n) || n < 0 || n > 255) return undefined;
  if (n === 8) return 'gray';
  if (n < 16) return BASIC[n % 8];
  if (n >= 232) {
    const level = 8 + (n - 232) * 10;
    return nameRgb(level, level, level);
  }
  const level = (step: number) => (step ? 55 + step * 40 : 0);
  const cube = n - 16;
  return nameRgb(level(Math.floor(cube / 36)), level(Math.floor(cube / 6) % 6), level(cube % 6));
}

type Style = Omit<AnsiPart, 'text'>;

function restyle(style: Style, params: string): Style {
  const codes = params.split(';').map(Number);
  let next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 22) delete next.bold;
    else if (code === 39) delete next.color;
    else if (code >= 30 && code <= 37) next.color = BASIC[code - 30];
    else if (code === 90) next.color = 'gray';
    else if (code >= 91 && code <= 97) next.color = BASIC[code - 90];
    else if (code === 38 || code === 48) {
      // An extended colour takes the codes after it with it, for a background too.
      const rgb = codes[i + 1] === 2;
      const [r, g, b] = codes.slice(i + 2, i + 5);
      const color = rgb ? nameRgb(r, g, b) : name256(r);
      if (code === 38 && color) next.color = color;
      i += rgb ? 4 : 2;
    }
  }
  if (next.color === 'default') delete next.color;
  return next;
}

/** Splits terminal output into parts by colour and weight. No escape code is left in the text. */
export function parseAnsi(text: string): AnsiPart[] {
  const parts: AnsiPart[] = [];
  let style: Style = {};
  let from = 0;
  const add = (piece: string) => {
    if (!piece) return;
    const last = parts.at(-1);
    if (last && last.color === style.color && last.bold === style.bold) last.text += piece;
    else parts.push({ text: piece, ...style });
  };
  for (const match of text.matchAll(CODE)) {
    add(text.slice(from, match.index));
    from = match.index + match[0].length;
    if (match[2] === 'm') style = restyle(style, match[1]);
  }
  add(text.slice(from));
  return parts;
}

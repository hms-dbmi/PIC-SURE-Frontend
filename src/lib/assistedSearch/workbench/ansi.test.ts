import { describe, expect, it } from 'vitest';

import { parseAnsi } from './ansi.ts';

const ESC = '\u001b[';

describe('parseAnsi', () => {
  it('returns plain text as one part', () => {
    expect(parseAnsi('mean 4.2')).toEqual([{ text: 'mean 4.2' }]);
    expect(parseAnsi('')).toEqual([]);
  });

  it('splits on colour and bold, and resets', () => {
    expect(parseAnsi(`${ESC}0;31mKeyError${ESC}0m: ${ESC}1;92mbmi${ESC}0m`)).toEqual([
      { text: 'KeyError', color: 'red' },
      { text: ': ' },
      { text: 'bmi', color: 'green', bold: true },
    ]);
  });

  it('ends colour and bold separately', () => {
    expect(parseAnsi(`${ESC}1;34ma${ESC}22mb${ESC}39mc`)).toEqual([
      { text: 'a', color: 'blue', bold: true },
      { text: 'b', color: 'blue' },
      { text: 'c' },
    ]);
  });

  it('maps 256-colour and RGB codes to the nearest name', () => {
    expect(parseAnsi(`${ESC}38;5;28mdef${ESC}0m`)[0].color).toBe('green');
    expect(parseAnsi(`${ESC}38;5;1mx${ESC}0m`)[0].color).toBe('red');
    expect(parseAnsi(`${ESC}38;5;241mx${ESC}0m`)[0].color).toBe('gray');
    expect(parseAnsi(`${ESC}38;2;0;0;230mx${ESC}0m`)[0].color).toBe('blue');
  });

  it('skips a background without reading its numbers as other codes', () => {
    expect(parseAnsi(`${ESC}48;5;31mx${ESC}0m`)).toEqual([{ text: 'x' }]);
  });

  it('drops codes that are not colours, and malformed ones', () => {
    expect(parseAnsi(`a${ESC}2Kb${ESC}38;5mc${ESC}38;5;999md`)).toEqual([{ text: 'abcd' }]);
  });
});

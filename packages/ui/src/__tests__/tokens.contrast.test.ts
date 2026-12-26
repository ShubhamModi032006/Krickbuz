import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = luminance(hexToRgb(hexA));
  const l2 = luminance(hexToRgb(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseThemeTokens(css: string, selector: string): Record<string, string> {
  const idx = css.indexOf(selector);
  if (idx === -1) throw new Error(`Missing selector ${selector}`);
  const start = css.indexOf('{', idx);
  const end = css.indexOf('}', start);
  const block = css.slice(start + 1, end);
  const map: Record<string, string> = {};
  for (const line of block.split(';')) {
    const m = line.match(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/);
    if (m) {
      map[m[1]!] = m[2]!;
    }
  }
  return map;
}

describe('Design tokens WCAG AA contrast', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'src/tokens.css'), 'utf8');
  const dark = parseThemeTokens(css, "[data-theme='dark']");
  const light = parseThemeTokens(css, "[data-theme='light']");

  for (const [name, tokens] of [
    ['dark', dark],
    ['light', light],
  ] as const) {
    it(`${name} theme text pairs meet >= 4.5:1 and UI pairs meet >= 3.0:1`, () => {
      const textPairs: Array<[string, string]> = [
        ['--text-primary', '--bg-base'],
        ['--text-primary', '--bg-surface'],
        ['--text-primary', '--bg-elevated'],
        ['--text-secondary', '--bg-base'],
        ['--text-secondary', '--bg-surface'],
        ['--text-secondary', '--bg-elevated'],
        ['--primary-ink', '--primary'],
        ['--accent-ink', '--accent'],
        ['--danger-ink', '--danger'],
        ['--info-ink', '--info'],
      ];

      for (const [fg, bg] of textPairs) {
        const ratio = contrastRatio(tokens[fg]!, tokens[bg]!);
        expect(ratio, `${name}: ${fg} on ${bg} (${ratio.toFixed(2)})`).toBeGreaterThanOrEqual(4.5);
      }

      const uiPairs: Array<[string, string]> = [
        ['--primary', '--bg-surface'],
        ['--accent', '--bg-surface'],
        ['--border-subtle', '--bg-surface'],
      ];

      for (const [fg, bg] of uiPairs) {
        const ratio = contrastRatio(tokens[fg]!, tokens[bg]!);
        expect(ratio, `${name}: ${fg} on ${bg} (${ratio.toFixed(2)})`).toBeGreaterThanOrEqual(3.0);
      }
    });
  }
});

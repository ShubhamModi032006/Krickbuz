import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry) && !full.includes('__tests__')) {
      out.push(full);
    }
  }
  return out;
}

describe('Architecture boundaries', () => {
  it('packages/ui never imports from apps/web, fetch/WebSocket/auth/api modules', () => {
    const uiSrc = path.resolve(process.cwd(), 'src');
    const files = walkTsFiles(uiSrc);
    const forbidden = [
      /from\s+['"].*apps\/web/,
      /from\s+['"].*\/lib\/(api|auth)/,
      /from\s+['"].*\/realtime\//,
      /\bfetch\s*\(/,
      /\bnew\s+WebSocket\b/,
    ];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(
          pattern.test(content),
          `Boundary violation in ${file}: matched ${pattern}`
        ).toBe(false);
      }
    }
  });
});

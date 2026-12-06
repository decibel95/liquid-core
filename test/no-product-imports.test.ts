// @vitest-environment node
import { describe, expect, it } from 'vitest';

// liquid-core imports nothing from a product (Liquid Home 0.7 plan 2.1): every block is usable from any card editor with
// only liquid-core imports. The project has no Node typings (tsconfig types: []), so Node modules are loaded through
// typed shims, as in no-define.test.ts.
const names = { fs: 'node:fs', url: 'node:url' };
const fs = (await import(/* @vite-ignore */ names.fs)) as {
  readdirSync: (dir: string, opts: { recursive: boolean }) => string[];
  readFileSync: (file: string, enc: 'utf8') => string;
};
const url = (await import(/* @vite-ignore */ names.url)) as { fileURLToPath: (u: URL) => string };

const srcDir = url.fileURLToPath(new URL('../src/', import.meta.url));
const files = fs.readdirSync(srcDir, { recursive: true }).filter((f) => f.endsWith('.ts'));

/** Every module specifier of a static import or export, a dynamic import() or a require(). */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g;
const specifiers = (text: string) => [...text.matchAll(SPECIFIER)].map((m) => m[2]);
const PRODUCT = /liquid-(home|climate)/i;

describe('no product imports', () => {
  it('sees the source files, the picker directory included', () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files.some((f) => f.replace(/\\/g, '/').startsWith('picker/'))).toBe(true);
  });

  it('the specifier scan finds static, dynamic and require forms', () => {
    const sample = "import { a } from './a';\nexport * from \"./b\";\nimport './c';\nconst d = await import('liquid-home/x');\nrequire(`../liquid-climate/y`);";
    expect(specifiers(sample)).toEqual(['./a', './b', './c', 'liquid-home/x', '../liquid-climate/y']);
  });

  it('src/ has no import path naming liquid-home or liquid-climate', () => {
    const hits = files.flatMap((f) => specifiers(fs.readFileSync(srcDir + f, 'utf8')).filter((s) => PRODUCT.test(s)).map((s) => `${f}: ${s}`));
    expect(hits).toEqual([]);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';

// liquid-core registers no custom elements: each product defines its own prefixed tags (plan section 2.3, D-5).
// The picker family may look HA's elements up (`customElements.get('ha-selector')`) and wait for them
// (`customElements.whenDefined`), and only there (Liquid Home 0.7 plan 2.1.1, orchestrator decision OD-7).
// The project has no Node typings (tsconfig types: []), so Node modules are loaded through typed shims.
const names = { fs: 'node:fs', url: 'node:url' };
const fs = (await import(/* @vite-ignore */ names.fs)) as {
  readdirSync: (dir: string, opts: { recursive: boolean }) => string[];
  readFileSync: (file: string, enc: 'utf8') => string;
};
const url = (await import(/* @vite-ignore */ names.url)) as { fileURLToPath: (u: URL) => string };

const srcDir = url.fileURLToPath(new URL('../src/', import.meta.url));
const files = fs
  .readdirSync(srcDir, { recursive: true })
  .filter((f) => f.endsWith('.ts'))
  .map((f) => f.replace(/\\/g, '/'));
const forbidden = ['customElements.define', '@customElement'];
const pickerOnly = ['customElements.get', 'customElements.whenDefined'];
const inPicker = (f: string) => f.startsWith('picker/');
const hits = (word: string) => files.filter((f) => fs.readFileSync(srcDir + f, 'utf8').includes(word));

describe('no custom element registration', () => {
  it('sees the source files, the picker files among them', () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files.filter(inPicker).length).toBeGreaterThan(5);
  });

  for (const word of forbidden) {
    it(`src/ has no ${word}, also not under src/picker/`, () => {
      expect(hits(word)).toEqual([]);
    });
  }

  for (const word of pickerOnly) {
    it(`${word} appears only under src/picker/`, () => {
      expect(hits(word).filter((f) => !inPicker(f))).toEqual([]);
    });
  }

  it('the narrowing is in use: the loader looks ha-selector up and waits for it', () => {
    expect(hits('customElements.get')).toContain('picker/loader.ts');
    expect(hits('customElements.whenDefined')).toContain('picker/loader.ts');
  });
});

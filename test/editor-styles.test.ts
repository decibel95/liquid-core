import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { editorStyles } from '../src/editor';
import { FOCUS } from '../src/tokens';

// editorStyles (plan 2.1.2): the 0.8.0 rules are byte-identical, apart from the four tab row rules below, and the
// 0.9.0 rules come after them.
const cssText = (editorStyles as unknown as { cssText: string }).cssText;
const old = readFileSync(new URL('./fixtures/editor-styles-0.8.css', import.meta.url), 'utf8');

// The tab row scrolls sideways instead of truncating a label (Liquid Home 0.7, C1x-3): exactly these edits on the
// 0.8.0 text; gap, padding, type and colours of `.tabs` stay as they were.
const TAB_EDITS: [string, string][] = [
  ['    gap: 4px;\n  }\n  .tabs button {\n', '    gap: 4px;\n    overflow-x: auto;\n    scrollbar-width: none;\n  }\n  .tabs::-webkit-scrollbar {\n    display: none;\n  }\n  .tabs button {\n'],
  ['  .tabs button {\n    flex: 0 1 auto;\n', '  .tabs button {\n    flex: 0 0 auto;\n'],
  [
    '    box-shadow: inset 0 -2px 0 var(--primary-color);\n  }\n',
    `    box-shadow: inset 0 -2px 0 var(--primary-color);\n  }\n  .tabs button:focus-visible {\n    outline-offset: -${FOCUS.width}px;\n  }\n`,
  ],
];
const base = TAB_EDITS.reduce((text, [from, to]) => {
  if (text.split(from).length !== 2) throw new Error(`tab row edit does not match the 0.8.0 text once: ${from}`);
  return text.replace(from, to);
}, old);
const added = cssText.slice(base.length);
/** The declarations of the first rule for `selector` in `text`. */
const ruleIn = (text: string, selector: string) => {
  const m = new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.[\]:]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(text);
  return m ? m[1] : undefined;
};
const rule = (selector: string) => ruleIn(added, selector);

describe('editorStyles additions', () => {
  it('keeps every 0.8.0 rule byte-identical apart from the tab row edits: that text is a prefix of the new one', () => {
    expect(old.length).toBeGreaterThan(3000);
    expect(cssText.startsWith(base)).toBe(true);
    expect(added.length).toBeGreaterThan(1000);
  });

  it('lets the tab row scroll sideways with whole labels, the focus ring inside the button (FOCUS.width)', () => {
    expect(ruleIn(cssText, '.tabs')).toMatch(/\n\s*overflow-x: auto;\n\s*scrollbar-width: none;/);
    expect(ruleIn(cssText, '.tabs::-webkit-scrollbar')!.trim()).toBe('display: none;');
    expect(ruleIn(cssText, '.tabs button')).toMatch(/\n\s*flex: 0 0 auto;/);
    expect(ruleIn(cssText, '.tabs button')).not.toMatch(/flex: 0 1 auto/);
    expect(FOCUS.width).toBe(2);
    expect(ruleIn(cssText, '.tabs button:focus-visible')!.trim()).toBe('outline-offset: -2px;');
  });

  it('changes nothing else in the tab row: every other .tabs declaration is the 0.8.0 one, and no selector is doubled', () => {
    const decls = (text: string, sel: string) => (ruleIn(text, sel) ?? '').split(';').map((d) => d.trim()).filter(Boolean);
    const without = (list: string[], drop: string[]) => list.filter((d) => !drop.includes(d));
    expect(without(decls(cssText, '.tabs'), ['overflow-x: auto', 'scrollbar-width: none'])).toEqual(decls(old, '.tabs'));
    expect(without(decls(cssText, '.tabs button'), ['flex: 0 0 auto'])).toEqual(without(decls(old, '.tabs button'), ['flex: 0 1 auto']));
    expect(decls(cssText, '.tabs button.on')).toEqual(decls(old, '.tabs button.on'));
    expect(decls(cssText, '.tabrow')).toEqual(decls(old, '.tabrow'));
    for (const sel of ['.tabs', '.tabs button', '.tabs button.on', '.tabs::-webkit-scrollbar', '.tabs button:focus-visible']) {
      expect(cssText.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.:]/g, '\\$&')}\\s*\\{`, 'g')), sel).toHaveLength(1);
    }
  });

  it('adds textarea, chips, validation line, combo, panel and row rules', () => {
    for (const sel of ['textarea', 'textarea.bad', '.vline', '.chips', '.chip', '.chip.on', '.chip svg', '.combo', '.combo input', '.ipanel', '.ipanel .pscroll', '.prow', '.prow svg', '.prow.on']) {
      expect(rule(sel), sel).toBeDefined();
    }
  });

  it('draws the P6-TOK-13 chip, the TOK-14 textarea and the TOK-15 panel with their numbers', () => {
    expect(rule('.chip')).toMatch(/min-height: 34px/);
    expect(rule('.chip')).toMatch(/border-radius: 9px/);
    expect(rule('.chip')).toMatch(/padding: 0 12px/);
    expect(rule('.chip')).toMatch(/gap: 6px/);
    expect(rule('.chip svg')).toMatch(/width: 14px/);
    expect(rule('.chip.on')).toMatch(/background: var\(--primary-color\)/);
    expect(rule('.chip.on')).toMatch(/color: var\(--text-primary-color\)/);
    expect(rule('textarea')).toMatch(/min-height: 104px/);
    expect(rule('textarea')).toMatch(/padding: 10px 12px/);
    expect(rule('textarea')).toMatch(/font: 13px\/1\.5 ui-monospace/);
    expect(rule('textarea.bad')).toMatch(/border-color: var\(--primary-text-color\)/);
    expect(rule('.vline')).toMatch(/font-size: 12px/);
    expect(rule('.vline svg')).toMatch(/width: 14px/);
    expect(rule('.ipanel')).toMatch(/border-radius: 10px/);
    expect(rule('.ipanel')).toMatch(/padding: 8px/);
    expect(rule('.ipanel')).toMatch(/gap: 8px/);
    expect(rule('.ipanel')).not.toMatch(/max-height/);
    expect(rule('.ipanel .pscroll')).toMatch(/max-height: 280px/);
    expect(rule('.ipanel')).not.toMatch(/shadow/);
    // The panel opens in the top layer, where the UA popover style would give it CanvasText: it sets the host's colour.
    expect(rule('.ipanel')).toMatch(/color: var\(--primary-text-color\);/);
    expect(ruleIn(cssText, ':host')).toMatch(/color: var\(--primary-text-color\);/);
    expect(rule('.prow')).toMatch(/height: 44px/);
    expect(rule('.prow')).toMatch(/border-radius: 10px/);
  });

  it('the one active-row rule is on HA\'s own list-row fill variable, with an HA variable fallback and no literal colour', () => {
    const on = rule('.prow.on')!;
    expect(on.trim()).toBe('background: var(--ha-color-fill-neutral-quiet-hover, rgba(var(--rgb-primary-text-color), 0.12));');
    expect(cssText.match(/\.prow\.on/g)).toHaveLength(1);
  });

  it('adds no literal colour anywhere in the 0.9.0 rules: no hex, no numeric rgb channels, no colour names', () => {
    const body = added.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(body).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(body).not.toMatch(/\brgba?\(\s*\d/i);
    expect(body).not.toMatch(/\b(?:hsla?|hwb|lab|lch|oklab|oklch)\(/i);
    expect(body).not.toMatch(/:\s*(?:white|black|red|green|blue|gr[ae]y|silver|yellow|orange|purple)\b/i);
    expect(body).not.toMatch(/box-shadow/);
  });

  it('adds no product name', () => {
    expect(cssText).not.toMatch(/liquid-climate|liquid-home|lc-/);
  });
});

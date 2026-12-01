import { describe, expect, it } from 'vitest';
import { focusRing } from '../src/focus';

const css = focusRing.cssText.replace(/\s+/g, ' ');

describe('focusRing (TOK-19)', () => {
  it('2px lc-bright, offset 2px on buttons', () => {
    expect(css).toContain('outline: 2px solid var(--lc-bright); outline-offset: 2px;');
    expect(css).toContain('button:focus-visible');
  });

  it('offset 3px on sliders, both the slider role and the slider frame (also as a switch)', () => {
    expect(css).toContain("[role='slider']:focus-visible, .lc-slider:focus-visible { outline-offset: 3px; }");
  });

  it('the focusable card sparkline (role img, tabindex 0) takes the button offset 2, not the slider offset (GD4)', () => {
    expect(css).toContain("[role='slider']:focus-visible, [role='img'][tabindex='0']:focus-visible { outline: 2px solid var(--lc-bright); outline-offset: 2px; }");
    const slider = css.match(/\[role='slider'\]:focus-visible, \.lc-slider:focus-visible \{[^}]*\}/)?.[0];
    expect(slider).toBeDefined();
    expect(slider).not.toContain("role='img'");
    expect(css.match(/role='img'/g)).toHaveLength(1);
  });

  it('only for keyboard focus: every ring rule is :focus-visible, plain focus has no outline', () => {
    const rules = css.match(/[^{}]+\{[^}]*outline:[^}]*\}/g) ?? [];
    for (const r of rules.filter((x) => !x.includes('outline: none'))) {
      for (const sel of r.split('{')[0].split(',')) expect(sel.trim()).toMatch(/:focus-visible$/);
    }
    expect(css).toContain(':focus:not(:focus-visible) { outline: none; }');
  });

  it('is an outline, never a background or border, so it stays distinct from the selected mode button tint (TOK-22)', () => {
    expect(css).not.toMatch(/background|border|box-shadow/);
  });
});

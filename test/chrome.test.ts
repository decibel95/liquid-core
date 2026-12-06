// @vitest-environment happy-dom
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import badge080 from './fixtures/badge-chrome-0.8.0.txt?raw';
import cluster070 from './fixtures/cluster-chrome-0.7.0.txt?raw';
import fixture from './fixtures/lc-0.11.1-tokens.json';
import { cssRules } from './helpers/css-rules';
import { BADGE, CHEVRON, CHOICE, CLUSTER, CLUSTER_ICON, DIAL, MENU, MENU_CHECK, TILE, badgeChrome, badgeLayout, clusterChrome, clusterRoomLayout, chipStyles, clusterStyles, dialChrome, menuStyles, tileChrome } from '../src/chrome';
import { glassTokens } from '../src/glass-styles';
import { LIQUID_FONT_STACK } from '../src/font';
import { ICONS } from '../src/icons';
import { TINT } from '../src/palette';
import { DISABLED_OPACITY, FOCUS, PILL_MODES, THEME_VARS, UNAVAILABLE_POWER_OPACITY } from '../src/tokens';

// Every rule core ships must be the same rule, with the same declarations, in Liquid Climate 0.11.1 (373b340).
const sheets = { dial: dialChrome, tile: tileChrome, badge: badgeChrome, cluster: clusterChrome } as const;
// The one rule that is not a Liquid Climate value: the room value block of the gate 2 prototype (CHO-12).
const NOT_LC = new Set(['.room .rv', '.pill.one .txt', '.pill.one .v', '.pill.noicon', '.pill.noicon .ic', '.ic.pic', '.ic.pic img', '.round .ic.pic']);
// The one declaration that differs on purpose: core puts its own 'Liquid Inter' face before the Liquid Climate stack.
const LC_FONT = "font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const CORE_FONT = `font-family: ${LIQUID_FONT_STACK}`;
// And one rule core aligns to the start edge (BH-C 3, visible in RTL only); Liquid Climate's copy still says left.
const START = new Set(['badge .badge']);
const asLc = (list: string[], at = '') => list.map((d) => (d === CORE_FONT ? LC_FONT : START.has(at) && d === 'text-align: start' ? 'text-align: left' : d));
// liquid-core 0.6.0: hover rules sit inside @media (hover: hover), so a tap on touch leaves no hover paint. Liquid Climate
// keeps its own copies of these sheets (only Liquid Home uses core clusterChrome and menuStyles), so the fixture stays the
// 0.11.1 snapshot and the wrapped rule is compared, declaration for declaration, with the bare Liquid Climate rule.
const HOVER = '@media (hover: hover) | ';
const lcKeyOf = (key: string) => (key.startsWith(HOVER) ? key.slice(HOVER.length) : key);

describe.each(Object.entries(sheets))('%sChrome', (name, sheet) => {
  const core = cssRules(sheet.cssText);
  const lc = cssRules(fixture.chrome[name as keyof typeof fixture.chrome]);

  it('has rules', () => expect(core.size).toBeGreaterThan(10));

  it('every rule equals the Liquid Climate rule with the same selector', () => {
    for (const [key, list] of core) {
      if (NOT_LC.has(key)) continue;
      expect(lc.has(lcKeyOf(key)), `${name}: ${key} is not in Liquid Climate`).toBe(true);
      expect(asLc(list, `${name} ${key}`), `${name}: ${key}`).toEqual(lc.get(lcKeyOf(key)));
    }
  });

  it("every font-family is the core stack, 'Liquid Inter' first, then the Liquid Climate stack", () => {
    const fonts = [...core.values()].flat().filter((d) => d.startsWith('font-family:'));
    expect(fonts.length).toBeGreaterThan(0);
    for (const d of fonts) expect(d).toBe(`font-family: 'Liquid Inter', ${LC_FONT.slice('font-family: '.length)}`);
  });

  it('has no focus rule (products add focusRing) and no climate-only rule', () => {
    const climate = /flick|\.dot|\.mini|\.floor|\.fig|\.range|\.dial|\.pt\b|\.spin|\.knob|\.prog|\.track|\.fan-|\.status|\.info|\.glow|\.tint|\.inside|\.group|\.osc|\.climb|\.battery|@keyframes/;
    for (const key of core.keys()) {
      expect(key, name).not.toMatch(climate);
      if (!key.includes('.who:focus-visible')) expect(core.get(key)!.join(';'), `${name} ${key}`).not.toMatch(/outline/);
    }
  });
});

describe('chrome rule coverage', () => {
  it('copies the generic rules of each card', () => {
    const keys = (s: keyof typeof sheets) => [...cssRules(sheets[s].cssText).keys()];
    expect(keys('dial')).toEqual(
      [':host', '.lc', 'h2', 'button', 'button:disabled', '.press', '.press:active:not(:disabled)', 'header', 'header .titles', 'header .sub', 'header .actions', '.power', '.modes', '.mode', '.mode span', '.chips', '.chip', '.chip .txt', '.chip .k', '.chip .v', '.chip svg', '.alert', '.unavailable', '@media (prefers-reduced-motion: reduce) | .press'],
    );
    expect(keys('tile')).toEqual([':host', '.tile', 'button', 'button:disabled', '.press', '.press:active:not(:disabled)', '.power', '.power:disabled', '.body', '.name', '.sub', '.sub.err', '.sr', '.steps', '.step', '.step:disabled', '.target', '@media (prefers-reduced-motion: reduce) | .press']);
    expect(keys('badge')).toEqual([':host', '.wrap', '.badge', 'button.badge', '.pill', '.round', '.ic', '.ic svg', '.pill .ic', '.txt', '.n', '.v', '.pill.one .txt', '.pill.one .v', '.pill.noicon', '.pill.noicon .ic', '.ic.pic', '.ic.pic img', '.round .ic.pic']);
    const c440 = (k: string) => `@container (min-width: 440px) | ${k}`;
    const c720 = (k: string) => `@container (min-width: 720px) | ${k}`;
    expect(keys('cluster')).toEqual([
      ':host', '.g-dark', '.g-light', '.cluster', 'button', 'button:disabled', '.press', ".press:active:not(:disabled):not([aria-disabled='true'])",
      'header', '.title', 'h2', '.sum', '.rooms', '.rooms::-webkit-scrollbar', '.room', '.room.sel', '.rhead', '.rname', '.ricon',
      '.tline', '.big', '.deg', '.foot', '.foot.warn', '.sverb.warn', '.empty',
      '.strip', '.strip.nomodes', '.who', `${HOVER}.who:hover`, '.who:focus-visible', '.wtext', '.chev', '.sname', '.sverb', '.modes', '.mode', '.steps', '.step', ".step[aria-disabled='true']", '.target', '.sr',
      ...['.cluster', '.rooms', '.room', '.big', '.deg'].map(c440),
      ...['.cluster', '.rooms', '.room', '.big', '.deg', '.strip', '.strip.nomodes', '.steps'].map(c720),
      '@media (prefers-reduced-motion: reduce) | .press', '@media (prefers-reduced-motion: reduce) | .who',
      '.room .rv',
    ]);
  });

  it('every :hover rule sits inside @media (hover: hover), so a tap on touch leaves no hover paint (0.6.0)', () => {
    const all = [...Object.values(sheets), menuStyles].flatMap((s) => [...cssRules(s.cssText).keys()]);
    const hovers = all.filter((k) => k.includes(':hover'));
    expect(hovers).toEqual([`${HOVER}.who:hover`, `${HOVER}.mitem:hover:not([aria-disabled='true'])`]);
    // Focus still paints the name button without hover support.
    expect(cssRules(clusterChrome.cssText).get('.who:focus-visible')).toEqual(['background: var(--lc-btn)']);
  });

  it('glassTokens clears the touch tap highlight on :host; it inherits into every card and the sheet (0.6.0)', () => {
    expect(cssRules(glassTokens.cssText).get(':host')).toEqual(['-webkit-tap-highlight-color: transparent']);
    // Not in dialChrome: its rules stay equal to Liquid Climate.
    expect(dialChrome.cssText).not.toContain('tap-highlight');
  });

  it('dialChrome .lc blurs through the card-set --_blur with no fallback, so cards must set it inline', () => {
    expect(cssRules(dialChrome.cssText).get('.lc')).toContain('backdrop-filter: blur(var(--lc-blur, var(--_blur))) saturate(170%)');
  });

  it('the room value block is the gate 2 prototype rule (CHO-12)', () => {
    expect(cssRules(clusterRoomLayout.cssText).get('.room .rv')).toEqual(['display: flex', 'align-items: flex-start', 'justify-content: center', 'padding: 22px 0 18px']);
    expect(clusterStyles).toBe(clusterChrome);
  });
});

describe('chrome tokens', () => {
  const lc = (s: keyof typeof fixture.chrome) => cssRules(fixture.chrome[s]);
  it('DIAL is what the Liquid Climate dial draws', () => {
    const r = lc('dial');
    expect(r.get(':host')).toContain(`--lc-radius-default: ${DIAL.radius}px`);
    expect(r.get('.lc')).toEqual(expect.arrayContaining([`max-width: ${DIAL.maxWidth}px`, `padding: ${DIAL.padding}px`, `gap: ${DIAL.gap}px`, `box-shadow: inset 0 1px 0 var(--lc-shine), var(--lc-drop, ${DIAL.shadow})`]));
    expect(r.get('h2')).toEqual(expect.arrayContaining([`font-size: ${DIAL.title.size}px`, `font-weight: ${DIAL.title.weight}`, `letter-spacing: ${DIAL.title.letterSpacing}`]));
    expect(r.get('.power')).toEqual(expect.arrayContaining([`width: ${DIAL.power}px`, `height: ${DIAL.power}px`]));
    expect(r.get('.chip')).toEqual(expect.arrayContaining([`height: ${DIAL.chip.height}px`, `border-radius: ${DIAL.chip.radius}px`]));
    expect(r.get('.alert')).toEqual(expect.arrayContaining([`border-radius: ${DIAL.alert.radius}px`, `font-size: ${DIAL.alert.size}px`]));
    // The mode buttons are TOK-22, one value under two names.
    expect(r.get('.mode')).toEqual(expect.arrayContaining([`height: ${PILL_MODES.height}px`, `border-radius: ${PILL_MODES.radius}px`]));
  });

  it('TILE, BADGE and CLUSTER are what Liquid Climate draws', () => {
    expect(lc('tile').get('.tile')).toEqual(expect.arrayContaining([`height: ${TILE.height}px`, `border-radius: var(--lc-radius, ${TILE.radius}px)`, `box-shadow: inset 0 1px 0 var(--lc-shine), ${TILE.shadow}`]));
    expect(lc('tile').get('.power')).toEqual(expect.arrayContaining([`width: ${TILE.power.size}px`, `border-radius: ${TILE.power.radius}px`]));
    expect(lc('badge').get('.badge')).toEqual(expect.arrayContaining([`--_size: var(--ha-badge-size, ${BADGE.size}px)`, `box-shadow: inset 0 1px 0 var(--lc-shine), ${BADGE.shadow}`]));
    expect(lc('cluster').get('.cluster')).toEqual(expect.arrayContaining([`padding: ${CLUSTER.padding.narrow}px`, `border-radius: var(--lc-radius, ${CLUSTER.radius}px)`, `box-shadow: inset 0 1px 0 var(--lc-shine), ${CLUSTER.shadow}`]));
    expect(lc('cluster').get('@container (min-width: 720px) | .big')).toEqual([`font-size: ${CLUSTER.value.wide}px`]);
  });

  it('CR-2: TINT.power, DISABLED_OPACITY and UNAVAILABLE_POWER_OPACITY come from Liquid Climate', () => {
    expect(TINT.power).toBe(fixture.powerTint);
    const { power: _p, ...rest } = TINT;
    expect(rest).toEqual(fixture.TINT);
    expect(lc('tile').get('.power:disabled')).toEqual([`opacity: ${UNAVAILABLE_POWER_OPACITY}`]);
    expect(lc('tile').get('.step:disabled')).toEqual([`opacity: ${DISABLED_OPACITY}`]);
    expect(lc('cluster').get(".step[aria-disabled='true']")).toEqual([`opacity: ${DISABLED_OPACITY}`, 'cursor: default']);
    expect([TINT.power, DISABLED_OPACITY, UNAVAILABLE_POWER_OPACITY]).toEqual([0.28, 0.3, 0.5]);
  });

  it('CHEVRON and CLUSTER_ICON are the cluster code values; CHEVRON is not an ICONS entry', () => {
    expect(CHEVRON).toBe(fixture.chevron);
    expect(Object.values(ICONS)).not.toContain(CHEVRON);
    const icons = Object.fromEntries(fixture.clusterIcons.map((i) => [i.icon, [i.size, i.stroke]]));
    expect([CLUSTER_ICON.room.size, CLUSTER_ICON.room.stroke]).toEqual(icons.icon);
    expect([CLUSTER_ICON.chevron.size, CLUSTER_ICON.chevron.stroke]).toEqual(icons.CHEVRON);
    expect([CLUSTER_ICON.mode.size, CLUSTER_ICON.mode.stroke]).toEqual(icons['info.icon']);
    expect([CLUSTER_ICON.step.size, CLUSTER_ICON.step.stroke]).toEqual(icons['ICONS.minus']);
    expect(icons['ICONS.plus']).toEqual(icons['ICONS.minus']);
  });
});

describe('THEME_VARS (plan 4.1, D-3)', () => {
  it('are the variables Liquid Climate reads and never sets', () => {
    expect(Object.values(THEME_VARS).sort()).toEqual(fixture.themeVars);
  });
  it('the chrome reads radius and blur through them', () => {
    const all = [dialChrome, tileChrome, badgeChrome, clusterChrome].map((c) => c.cssText).join('\n');
    expect(all).toContain(`var(${THEME_VARS.radius}, `);
    expect(all).toContain(`var(${THEME_VARS.blur}, `);
  });
});

describe('menuStyles (P3-CHO-11): the Liquid Climate menu rows', () => {
  const core = cssRules(menuStyles.cssText);
  const lc = cssRules(fixture.chrome.menu);
  // Core selector to the Liquid Climate selector: the selected pill also covers menuitemradio rows (not switch rows).
  const SELECTED = ".mitem:is([role='radio'], [role='menuitemradio'])[aria-checked='true']";
  const LC_KEY: Record<string, string> = { [SELECTED]: ".mitem[role='radio'][aria-checked='true']" };
  // Declarations that differ on purpose: the panel spacing belongs to the card, the check sizes itself in CSS, and a row
  // that is not a button stays inside the panel, and the row text aligns to the start edge (D-6, visible in RTL only).
  const DROPPED: Record<string, string[]> = { '.mpanel': ['margin-bottom: 12px'], '.mitem': ['text-align: left'] };
  const ADDED: Record<string, string[]> = { '.mcheck': [`width: ${MENU.check.size}px`, `height: ${MENU.check.size}px`], '.mitem': ['box-sizing: border-box', 'text-align: start'] };

  it('has the menu row selectors, in order', () => {
    expect([...core.keys()]).toEqual([
      '.mpanel', '.mgroup', '.mhead', '.mitem', `${HOVER}.mitem:hover:not([aria-disabled='true'])`, ".mitem[aria-disabled='true']",
      SELECTED, '.mlabel', '.mcheck', ".mitem[aria-checked='true'] .mcheck", '.mitem:focus-visible',
    ]);
  });

  it('every rule equals the Liquid Climate rule, apart from the documented differences', () => {
    for (const [key, list] of core) {
      const lcKey = LC_KEY[key] ?? lcKeyOf(key);
      expect(lc.has(lcKey), `${key} is not in the Liquid Climate menu`).toBe(true);
      const expected = lc.get(lcKey)!.filter((d) => !(DROPPED[key] ?? []).includes(d));
      const added = ADDED[key] ?? [];
      expect(list.filter((d) => !added.includes(d)), key).toEqual(expected);
      for (const d of added) expect(list, key).toContain(d);
    }
  });

  it('the selected pill outranks the hover rule, so the selected row keeps its pill under the pointer', () => {
    // Selector specificity [ids, classes + attributes + pseudo-classes, elements]; :is() and :not() count their most
    // specific argument. Enough for the selectors of this sheet.
    const spec = (sel: string): number[] => {
      const out = [0, 0, 0];
      const add = (v: number[]) => v.forEach((n, i) => (out[i] += n));
      let rest = sel.replace(/:(is|not)\(([^()]*)\)/g, (_m, _f, args: string) => {
        add(args.split(',').map((a) => spec(a.trim())).reduce((a, b) => (a.join() >= b.join() ? a : b)));
        return '';
      });
      rest = rest.replace(/\[[^\]]*\]/g, () => (out[1]++, ''));
      out[0] += (rest.match(/#[\w-]+/g) ?? []).length;
      out[1] += (rest.match(/\.[\w-]+|:[\w-]+/g) ?? []).length;
      out[2] += (rest.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
      return out;
    };
    const cmp = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    const hover = ".mitem:hover:not([aria-disabled='true'])";
    expect(spec(hover)).toEqual([0, 3, 0]);
    expect(spec(SELECTED)).toEqual([0, 3, 0]);
    expect(spec(".mitem[aria-checked='true']")).toEqual([0, 2, 0]);
    expect(cmp(spec(SELECTED), spec(hover))).toBeGreaterThanOrEqual(0);
    // Equal specificity (@media adds none): the selected rule must come after the hover rule.
    const keys = [...core.keys()];
    expect(keys.indexOf(`${HOVER}${hover}`)).toBeGreaterThan(-1);
    expect(keys.indexOf(SELECTED)).toBeGreaterThan(keys.indexOf(`${HOVER}${hover}`));
    expect(core.get(SELECTED)).toEqual(['background: var(--lc-menu-pill-on)', 'box-shadow: inset 0 0 0 1px var(--lc-btn-on-edge)']);
  });

  it('the pill covers radio and menuitemradio rows, not switch rows', () => {
    const el = document.createElement('div');
    el.className = 'mitem';
    el.setAttribute('aria-checked', 'true');
    for (const [role, hit] of [['radio', true], ['menuitemradio', true], ['switch', false], ['menuitemcheckbox', false]] as const) {
      el.setAttribute('role', role);
      expect(el.matches(SELECTED), role).toBe(hit);
    }
  });

  it('MENU is what the Liquid Climate menu draws', () => {
    expect(lc.get('.mpanel')).toEqual(expect.arrayContaining([`border-radius: ${MENU.panel.radius}px`, `padding: ${MENU.panel.padding}px`, `gap: ${MENU.panel.gap}px`]));
    expect(lc.get('.mhead')).toEqual(expect.arrayContaining([`font-size: ${MENU.head.size}px`, `font-weight: ${MENU.head.weight}`]));
    expect(lc.get('.mitem')).toEqual(expect.arrayContaining([`min-height: ${MENU.row.height}px`, `border-radius: ${MENU.row.radius}px`, `font-size: ${MENU.row.size}px`]));
    expect(lc.get('.mgroup')).toContain(`gap: ${MENU.row.gap}px`);
    expect(lc.get('.mcheck')).toContain(`stroke-width: ${MENU.check.stroke}`);
    expect(MENU).toEqual({
      panel: { radius: 16, padding: 6, gap: 6 },
      head: { size: 12, weight: 600 },
      row: { height: 44, radius: 12, gap: 2, size: 13 },
      check: { size: 16, stroke: 2.4 },
      popover: { gap: 6, minWidth: 188 },
      maxHeight: 264,
    });
  });

  it('MENU.popover and MENU.maxHeight are P6-TOK-8 and P6-TOK-9: 264 = 6 + 5 x 46 + 22 + 6', () => {
    expect(MENU.popover).toEqual({ gap: 6, minWidth: 188 });
    expect(MENU.maxHeight).toBe(MENU.panel.padding + 5 * (MENU.row.height + MENU.row.gap) + 22 + MENU.panel.padding);
  });

  it('CHOICE is P6-TOK-10 (the row 2 chip) and P6-TOK-11 (the compact chevron from 250 px)', () => {
    expect(CHOICE).toEqual({
      chip: { height: 44, radius: 16, padding: '0 12px', gap: 9, size: 13, weight: 600, chevron: { size: 16, stroke: 2, opacity: 0.85 } },
      compactChevronFrom: 250,
    });
    expect(CHOICE.chip.height).toBe(TILE.step);
  });

  it('MENU_CHECK is the Liquid Climate check path and not an ICONS entry', () => {
    expect(MENU_CHECK).toBe(fixture.menuCheck);
    expect(MENU_CHECK).toBe('M5 12.5l4.5 4.5L19 7.5');
    expect(Object.values(ICONS)).not.toContain(MENU_CHECK);
  });

  it('the focus ring is the Liquid Climate menu ring: FOCUS width and colour, inside the row', () => {
    const ring = fixture.focusRing.find((r) => r.file === 'src/ui/menu.ts')!;
    expect(core.get('.mitem:focus-visible')).toEqual([`outline: ${ring.outline}`, `outline-offset: ${ring.offset}`]);
    expect(ring).toMatchObject({ outline: `${FOCUS.width}px solid ${FOCUS.color}`, offset: `-${FOCUS.width}px` });
  });

  it('has no colour literal: every colour is a glass token that glassTokens defines', () => {
    const text = menuStyles.cssText;
    expect(text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
    const vars = [...new Set([...text.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]))];
    expect(vars.sort()).toEqual(['--lc-bright', '--lc-btn-edge', '--lc-btn-on-edge', '--lc-fg', '--lc-menu-head', '--lc-menu-hover', '--lc-menu-panel', '--lc-menu-pill-on']);
    for (const v of vars) expect(glassTokens.cssText, v).toContain(`${v}:`);
  });
});

describe('chipStyles (liquid-core 0.7.0)', () => {
  const DIAL_060 = "\n  :host {\n    display: block;\n    --lc-radius-default: 40px;\n  }\n\n  .lc {\n    font-family: 'Liquid Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;\n    -webkit-font-smoothing: antialiased;\n    font-feature-settings: 'tnum' 1;\n    position: relative;\n    box-sizing: border-box;\n    max-width: 444px;\n    margin: 0 auto;\n    padding: 22px;\n    border-radius: var(--lc-radius, var(--lc-radius-default));\n    color: var(--lc-fg);\n    background: var(--lc-bg);\n    backdrop-filter: blur(var(--lc-blur, var(--_blur))) saturate(170%);\n    -webkit-backdrop-filter: blur(var(--lc-blur, var(--_blur))) saturate(170%);\n    border: 1px solid var(--lc-edge);\n    box-shadow:\n      inset 0 1px 0 var(--lc-shine),\n      var(--lc-drop, 0 40px 80px -24px rgba(0, 0, 0, 0.45));\n    display: flex;\n    flex-direction: column;\n    gap: 16px;\n    overflow: hidden;\n  }\n\n  h2 {\n    margin: 0;\n    font-size: 20px;\n    font-weight: 600;\n    letter-spacing: -0.02em;\n  }\n\n  button {\n    font: inherit;\n    color: inherit;\n    cursor: pointer;\n    margin: 0;\n    border: 1px solid var(--lc-btn-edge);\n    background: var(--lc-btn);\n  }\n  button:disabled {\n    cursor: default;\n  }\n  .press {\n    transition:\n      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),\n      background-color 0.5s ease,\n      border-color 0.5s ease;\n  }\n  .press:active:not(:disabled) {\n    transform: scale(0.93);\n  }\n\n  header {\n    position: relative;\n    display: flex;\n    align-items: center;\n    justify-content: space-between;\n    gap: 12px;\n  }\n  header .titles {\n    display: flex;\n    flex-direction: column;\n    gap: 2px;\n    min-width: 0;\n  }\n  header .sub {\n    font-size: 13px;\n    color: var(--lc-fg2);\n    min-width: 0;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n  }\n  header .actions {\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    flex: none;\n  }\n  .power {\n    width: 44px;\n    height: 44px;\n    flex: none;\n    border-radius: 50%;\n    display: flex;\n    align-items: center;\n    justify-content: center;\n    padding: 0;\n  }\n\n  .modes {\n    position: relative;\n    display: grid;\n    gap: 6px;\n  }\n  .mode {\n    height: 60px;\n    border-radius: 18px;\n    padding: 0;\n    display: flex;\n    flex-direction: column;\n    align-items: center;\n    justify-content: center;\n    gap: 5px;\n    min-width: 0;\n  }\n  .mode span {\n    font-size: 11px;\n    font-weight: 500;\n    max-width: 100%;\n    min-width: 0;\n    padding: 0 2px;\n    box-sizing: border-box;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n  }\n  .chips {\n    position: relative;\n    display: grid;\n    gap: 6px;\n  }\n  .chip {\n    height: 52px;\n    border-radius: 16px;\n    padding: 0 12px;\n    display: flex;\n    align-items: center;\n    gap: 9px;\n    text-align: left;\n    min-width: 0;\n  }\n  .chip .txt {\n    display: flex;\n    flex-direction: column;\n    gap: 1px;\n    min-width: 0;\n  }\n  .chip .k {\n    font-size: 11px;\n    color: var(--lc-fg3);\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n  }\n  .chip .v {\n    font-size: 13px;\n    font-weight: 600;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .chip svg {\n    flex: none;\n    opacity: 0.85;\n  }\n\n  .alert {\n    position: relative;\n    border-radius: 14px;\n    background: rgba(248, 113, 113, 0.16);\n    border: 1px solid rgba(248, 113, 113, 0.45);\n    padding: 9px 12px;\n    font-size: 13px;\n  }\n\n  .unavailable {\n    padding: 24px;\n    text-align: center;\n    color: var(--lc-fg2);\n  }\n\n  @media (prefers-reduced-motion: reduce) {\n    .press {\n      transition: none;\n    }\n  }\n";
  it('dialChrome.cssText is byte-identical to 0.6.0', () => {
    expect(dialChrome.cssText).toBe(DIAL_060);
  });
  it('holds the six chip rules, which dialChrome interpolates', () => {
    expect([...cssRules(chipStyles.cssText).keys()]).toEqual(['.chips', '.chip', '.chip .txt', '.chip .k', '.chip .v', '.chip svg']);
    expect(dialChrome.cssText).toContain(chipStyles.cssText);
  });
});

describe('CLUSTER.unit (the room unit after the value)', () => {
  it('a token for 15, 17 and 18 px at weight 300, margin-top 3 and 4 px', () => {
    expect(CLUSTER.unit).toEqual({ narrow: 15, medium: 17, wide: 18, weight: 300, margin: { narrow: 3, wide: 4 } });
  });

  it('clusterChrome.cssText is byte-identical to liquid-core 0.7.0 (2f0fd61)', () => {
    expect(clusterChrome.cssText).toBe(cluster070);
  });
});

describe('badgeLayout (P6-TOK-1, P6-TOK-2)', () => {
  const L = (showName: boolean, showState: boolean, showIcon: boolean, hasPicture = false) => badgeLayout({ showName, showState, showIcon, hasPicture });

  it('name and state with the icon is the two-line pill, state or name alone is one line, neither is the round badge', () => {
    expect(L(true, true, true)).toBe('two');
    expect(L(false, true, true)).toBe('state');
    expect(L(true, false, true)).toBe('name');
    expect(L(false, false, true)).toBe('round');
  });

  it('all three off is the round icon badge, never an empty pill', () => {
    expect(L(false, false, false)).toBe('round');
    expect(L(false, false, false, true)).toBe('round');
  });

  it('no icon is the no-icon pill whenever a name or a state shows', () => {
    expect(L(true, true, false)).toBe('noicon');
    expect(L(false, true, false)).toBe('noicon');
    expect(L(true, false, false)).toBe('noicon');
  });

  it('a picture never changes the layout', () => {
    for (const n of [true, false]) for (const s of [true, false]) for (const i of [true, false]) expect(L(n, s, i, true)).toBe(L(n, s, i, false));
  });
});

describe('badgeChrome 0.9.0 additions (P6-TOK-1, P6-TOK-3)', () => {
  const r = cssRules(badgeChrome.cssText);

  it('keeps every 0.8.0 rule: the 0.8.0 text is a prefix, the new rules come after it', () => {
    // The one documented change: .badge aligns its text to the start edge, not left (BH-C 3, visible in RTL only).
    const was = badge080.replace(/(\n  \.badge \{[^}]*?)text-align: left;/, '$1text-align: start;');
    expect(was).not.toBe(badge080);
    expect(badgeChrome.cssText.startsWith(was)).toBe(true);
    expect(badgeChrome.cssText.length).toBeGreaterThan(badge080.length);
  });

  it('the pill text aligns to the start edge, so the two-line state sits under the name in RTL too (BH-C 3)', () => {
    expect(r.get('.badge')).toContain('text-align: start');
    expect(r.get('.badge')).not.toContain('text-align: left');
  });

  it('the one-line pill is the .v line (12 / 1.2 / 500 from .v) in fg, centred', () => {
    expect(r.get('.pill.one .txt')).toEqual(['justify-content: center']);
    expect(r.get('.pill.one .v')).toEqual(['color: var(--lc-fg)']);
    expect(r.get('.v')).toEqual(expect.arrayContaining([`font-size: var(--ha-badge-font-size, var(--ha-font-size-s, ${BADGE.value}px))`, 'font-weight: var(--ha-font-weight-medium, 500)', 'line-height: var(--ha-line-height-condensed, 1.2)']));
  });

  it('the no-icon pill has padding 12 both sides, no circle, no -8 pull', () => {
    expect(r.get('.pill.noicon')).toEqual([`padding: 0 ${BADGE.padding}px`]);
    expect(r.get('.pill.noicon .ic')).toEqual(['display: none', 'margin-inline-start: 0']);
    expect(BADGE.padding).toBe(12);
  });

  it('the picture circle is the 28 circle clipped, no ring; on the round badge 28 inside 36 with a 4 px rim', () => {
    expect(r.get('.ic.pic')).toEqual(['overflow: hidden', 'border-radius: 50%']);
    expect(r.get('.ic.pic img')).toEqual(['width: 100%', 'height: 100%', 'object-fit: cover', 'border-radius: 50%']);
    expect(r.get('.pill .ic')).toEqual(expect.arrayContaining([`width: calc(var(--_size) - ${2 * BADGE.circleInset}px)`]));
    expect(BADGE.size - 2 * BADGE.circleInset).toBe(28);
    // 34 content box (36 less the 1px border) minus 2 x 3 padding = 28 picture, the tint 4px from the outer edge.
    expect(r.get('.round .ic.pic')).toEqual(['box-sizing: border-box', 'width: calc(var(--_size) - 2px)', 'height: calc(var(--_size) - 2px)', `padding: ${BADGE.circleInset - 1}px`]);
    expect(BADGE.size - 2 - 2 * (BADGE.circleInset - 1)).toBe(28);
  });

  it('adds no colour, shadow, radius value or font size of its own', () => {
    const added = badgeChrome.cssText.slice(badge080.length);
    expect(added).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|box-shadow|font-size|px\s+solid/i);
  });
});

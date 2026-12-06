// @vitest-environment happy-dom
import { html } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiquidActionEditorBase, writeAction, type ActionEditorSpec, type ActionValue } from '../src/action-editor';
import { coreT } from '../src/i18n';
import { LiquidPickerBase, PICKER_ELEMENTS, pickerTag, type PickerKey, type PickerTags } from '../src/picker/index';
import type { HomeAssistant } from '../src/types';
import { YAML_MAX_LENGTH } from '../src/yaml';

// The action editor block (plan 2.1.3, D-9, P6-CHO-24 A to P6-CHO-26 A, GD7-16). happy-dom has no HA element, so the
// picker rows draw the core fallback combobox. A product-defined tag per test file, as a product does (D-5).
customElements.define('c3-action-editor', class extends LiquidActionEditorBase {});
customElements.define(
  'c3-help-action-editor',
  class extends LiquidActionEditorBase {
    protected override renderHelp(spec: ActionEditorSpec, label: string): unknown {
      return html`<a class="help" data-docs=${spec.docs} aria-label=${label}>?</a>`;
    }
  },
);
const TAGS = Object.fromEntries(Object.keys(PICKER_ELEMENTS).map((k) => [k, pickerTag('c3', k as PickerKey)])) as PickerTags;
for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [PickerKey, typeof LiquidPickerBase][]) customElements.define(TAGS[key], class extends cls {});

const states = Object.fromEntries(
  [
    ['light.ceiling_lights', 'Ceiling Lights'],
    ['light.kitchen_lights', 'Kitchen Lights'],
    ['switch.decorative_lights', 'Decorative Lights'],
  ].map(([id, name]) => [id, { entity_id: id, state: 'on', attributes: { friendly_name: name } }]),
);
const USERS = [
  { id: 'u-admin', name: 'Admin', is_active: true },
  { id: 'u-guest', name: 'Guest', is_active: true },
  { id: 'u-system', name: 'Supervisor', system_generated: true },
  { id: 'u-off', name: 'Gone', is_active: false },
];
function hass(users: unknown = USERS): HomeAssistant {
  return {
    states,
    entities: {},
    devices: { d1: { id: 'd1', name: 'Multisensor' } },
    areas: { kitchen: { area_id: 'kitchen', name: 'Kitchen' } },
    config: { unit_system: { temperature: '°C' } },
    language: 'en',
    callWS: async (msg: Record<string, unknown>) => (msg.type === 'config/auth/list' ? users : []),
    callService: () => undefined,
  } as unknown as HomeAssistant;
}

const ALL: ActionEditorSpec['options'] = ['sheet', 'more-info', 'toggle', 'navigate', 'url', 'perform-action', 'choice', 'none'];
const TAP: ActionEditorSpec = { key: 'tap_action', options: ALL, fallback: 'default', docs: 'tap-action' };
const HOLD: ActionEditorSpec = { key: 'hold_action', options: ALL, fallback: 'none', docs: 'hold-action' };

type El = LiquidActionEditorBase & { shadowRoot: ShadowRoot };
interface Mounted {
  el: El;
  fired: { value: ActionValue | undefined }[];
  last: () => ActionValue | undefined;
}

async function mount(value?: unknown, spec: ActionEditorSpec = TAP, props: Record<string, unknown> = {}, tag = 'c3-action-editor'): Promise<Mounted> {
  const el = document.createElement(tag) as El;
  Object.assign(el, { hass: hass(), spec, tags: TAGS, value }, props);
  const fired: { value: ActionValue | undefined }[] = [];
  el.addEventListener('value-changed', (e) => fired.push((e as CustomEvent).detail));
  document.body.append(el);
  await settle(el);
  return { el, fired, last: () => fired[fired.length - 1]?.value };
}
async function settle(el: El): Promise<void> {
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
const $ = <T extends Element = HTMLElement>(el: El, sel: string) => el.shadowRoot.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(el: El, sel: string) => [...el.shadowRoot.querySelectorAll<T>(sel)];
const select = (el: El) => $<HTMLSelectElement>(el, 'select[name="action"]')!;
const field = (el: El, name: string) => $<HTMLInputElement>(el, `input[name="${name}"]`)!;
const area = (el: El) => $<HTMLTextAreaElement>(el, 'textarea[name="data"]')!;
const sw = (el: El, label: string) => $<HTMLButtonElement>(el, `button[role="switch"][aria-label="${label}"]`);
const picker = (el: El, key: string) => $<HTMLElement & { value?: unknown; multiple?: boolean; label?: string }>(el, `[data-key="${key}"]`)!;
const options = (el: El) => [...select(el).options].map((o) => o.value);
// happy-dom keeps the selectedness of Lit-rendered options off by the marker comments: read the selected attribute (as Home's tests do).
const shownText = (el: El) => [...select(el).options].find((o) => o.hasAttribute('selected'))?.textContent?.trim();

async function change(el: El, node: HTMLInputElement | HTMLSelectElement, value: string): Promise<void> {
  node.value = value;
  node.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(el);
}
async function type(el: El, value: string): Promise<void> {
  area(el).value = value;
  area(el).dispatchEvent(new Event('input', { bubbles: true }));
  await settle(el);
}
async function click(el: El, node: HTMLElement): Promise<void> {
  node.click();
  await settle(el);
}
/** A picker reports a value (its own value-changed, as HA's selector and the fallback combobox send it). */
async function pick(el: El, key: string, value: unknown): Promise<CustomEvent> {
  const ev = new CustomEvent('value-changed', { detail: { value }, bubbles: true, composed: true });
  picker(el, key).dispatchEvent(ev);
  await settle(el);
  return ev;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('writeAction (0.6 D-28)', () => {
  it('sheet, more-info and none alone are bare strings; every other action and any extra key is an object', () => {
    expect(writeAction({ action: 'sheet' })).toBe('sheet');
    expect(writeAction({ action: 'more-info' })).toBe('more-info');
    expect(writeAction({ action: 'none' })).toBe('none');
    expect(writeAction({ action: 'toggle' })).toEqual({ action: 'toggle' });
    expect(writeAction({ action: 'choice' })).toEqual({ action: 'choice' });
    expect(writeAction({ action: 'navigate', navigation_path: '/x' })).toEqual({ action: 'navigate', navigation_path: '/x' });
    expect(writeAction({ action: 'sheet', confirmation: true })).toEqual({ action: 'sheet', confirmation: true });
    expect(writeAction({ action: 'more-info', entity: 'light.ceiling_lights' })).toEqual({ action: 'more-info', entity: 'light.ceiling_lights' });
    expect(writeAction({ action: 'more-info', navigation_path: undefined })).toBe('more-info');
  });
});

describe('the block', () => {
  it('draws nothing without a spec', async () => {
    const { el } = await mount(undefined, undefined as unknown as ActionEditorSpec, { spec: undefined });
    expect(el.shadowRoot.children.length).toBe(0);
  });

  it('one labelled group per key: the six key labels, a select of the offered actions and its label', async () => {
    const labels: string[] = [];
    for (const key of ['tap_action', 'icon_tap_action', 'hold_action', 'double_tap_action', 'icon_hold_action', 'icon_double_tap_action'] as const) {
      const { el } = await mount(undefined, { ...TAP, key });
      const group = $(el, '[role="group"][data-action]')!;
      expect(group.dataset.action).toBe(key);
      expect(select(el).getAttribute('aria-label')).toBe(group.getAttribute('aria-label'));
      labels.push(group.getAttribute('aria-label')!);
    }
    expect(labels).toEqual(['Tap', 'Icon tap', 'Hold', 'Double tap', 'Icon hold', 'Icon double tap']);
  });

  it('offers Default first when the fallback is default, then the options in order; labels from core.action', async () => {
    const { el } = await mount();
    expect(options(el)).toEqual(['default', ...ALL]);
    expect([...select(el).options].map((o) => o.textContent!.trim())).toEqual([
      'Default',
      'Open card',
      'More info',
      'Toggle',
      'Navigate',
      'URL',
      'Perform action',
      'Choice list',
      'Nothing',
    ]);
    expect(shownText(el)).toBe('Default');
    const hold = await mount(undefined, HOLD);
    expect(options(hold.el)).toEqual(ALL);
    expect(shownText(hold.el)).toBe('Nothing');
  });

  it('the configured action is added when it is not offered', async () => {
    const { el } = await mount({ action: 'url', url_path: '/x' }, { ...TAP, options: ['more-info', 'none'] });
    expect(options(el)).toEqual(['default', 'more-info', 'none', 'url']);
    expect(shownText(el)).toBe('URL');
  });

  it('uses the product t for every string', async () => {
    const t = (key: string, vars?: Record<string, string | number>) => `[${coreT(undefined, key, vars)}]`;
    const { el } = await mount({ action: 'toggle' }, TAP, { t });
    expect(select(el).getAttribute('aria-label')).toBe('[Tap]');
    expect(sw(el, '[[Tap] confirmation]')).not.toBeNull();
  });

  it('renderHelp() is the product hook for the help link; core draws none', async () => {
    expect($(el0(await mount()), '.help')).toBeNull();
    const { el } = await mount(undefined, TAP, {}, 'c3-help-action-editor');
    const help = $(el, '.lblrow .help')!;
    expect([help.dataset.docs, help.getAttribute('aria-label')]).toEqual(['tap-action', 'Tap']);
  });

  it('writes nothing on open, whatever the value', async () => {
    const values: unknown[] = [
      undefined,
      'sheet',
      'more-info',
      { action: 'toggle', confirmation: { exemptions: 'u-guest' } },
      { action: 'perform-action', perform_action: 'light.turn_on', data: { brightness_pct: 100 }, target: { entity_id: 'light.ceiling_lights', floor_id: 'f1' } },
      { action: 'call-service', service: 'script.turn_on', service_data: { x: 1 } },
      { action: 'navigate', navigation_path: '/x', navigation_replace: true },
      { action: 'bogus' },
      42,
      ['toggle'],
      { action: 'perform-action', data: 'not a map' },
    ];
    for (const v of values) {
      const { fired } = await mount(v);
      expect(fired, JSON.stringify(v)).toEqual([]);
    }
  });
});

function el0(m: Mounted): El {
  return m.el;
}

describe('every action and its fields', () => {
  it('each pick writes the D-28 shape; the fallback and Default write undefined; picking the shown action writes nothing', async () => {
    const { el, fired, last } = await mount(undefined, HOLD);
    const seen: unknown[] = [];
    for (const a of ['toggle', 'navigate', 'url', 'perform-action', 'choice', 'more-info', 'sheet', 'none']) {
      await change(el, select(el), a);
      seen.push(last());
    }
    expect(seen).toEqual([
      { action: 'toggle' },
      { action: 'navigate' },
      { action: 'url' },
      { action: 'perform-action' },
      { action: 'choice' },
      'more-info',
      'sheet',
      undefined,
    ]);
    const n = fired.length;
    await change(el, select(el), 'none');
    expect(fired.length).toBe(n);
    const tap = await mount('toggle');
    await change(tap.el, select(tap.el), 'default');
    expect(tap.fired).toEqual([{ value: undefined }]);
  });

  it('toggle, choice, sheet and none have no fields; none has no confirmation either', async () => {
    for (const v of ['toggle', 'choice', 'sheet']) {
      const { el } = await mount({ action: v });
      expect($$(el, 'input, textarea, [data-key]').length, v).toBe(0);
      expect(sw(el, 'Tap confirmation'), v).not.toBeNull();
    }
    const { el } = await mount('none');
    expect($$(el, 'input, textarea, [data-key], button').length).toBe(0);
  });

  it('navigate: the navigation field under the product tag writes navigation_path; the replace switch writes navigation_replace', async () => {
    const { el, last } = await mount({ action: 'navigate' });
    const nav = picker(el, 'navigation_path');
    expect(nav.localName).toBe(TAGS.navigation);
    expect(nav.label).toBe('Navigation path');
    await pick(el, 'navigation_path', '/lovelace/lights');
    expect(last()).toEqual({ action: 'navigate', navigation_path: '/lovelace/lights' });
    expect(picker(el, 'navigation_path').value).toBe('/lovelace/lights');
    const replace = sw(el, 'Replace the page in history')!;
    expect(replace.getAttribute('aria-checked')).toBe('false');
    expect(replace.parentElement!.querySelector('.hint')!.textContent).toBe('Back goes to the page before this one. HA: navigation_replace.');
    await click(el, replace);
    expect(last()).toEqual({ action: 'navigate', navigation_path: '/lovelace/lights', navigation_replace: true });
    expect(sw(el, 'Replace the page in history')!.getAttribute('aria-checked')).toBe('true');
    await click(el, sw(el, 'Replace the page in history')!);
    expect(last()).toEqual({ action: 'navigate', navigation_path: '/lovelace/lights' });
    await pick(el, 'navigation_path', undefined);
    expect(last()).toEqual({ action: 'navigate' });
  });

  it('navigate through the real fallback field: typing writes the path', async () => {
    const { el, last } = await mount({ action: 'navigate' });
    const nav = picker(el, 'navigation_path') as HTMLElement & { shadowRoot: ShadowRoot; updateComplete: Promise<boolean> };
    await nav.updateComplete;
    const input = nav.shadowRoot.querySelector<HTMLInputElement>('input')!;
    input.value = '/lh-0-7/climate';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(el);
    expect(last()).toEqual({ action: 'navigate', navigation_path: '/lh-0-7/climate' });
  });

  it('url: url_path, with the hint only where safeUrl refuses it (F-4: no relative, #hash or ?query path)', async () => {
    const { el, last } = await mount({ action: 'url' });
    const hint = () => field(el, 'url_path').parentElement!.querySelector('.hint')?.textContent ?? null;
    expect(field(el, 'url_path').placeholder).toBe('https://');
    expect(field(el, 'url_path').getAttribute('inputmode')).toBe('url');
    await change(el, field(el, 'url_path'), ' https://www.home-assistant.io ');
    expect(last()).toEqual({ action: 'url', url_path: 'https://www.home-assistant.io' });
    expect(hint()).toBeNull();
    for (const ok of ['/local/x.html', 'http://example.invalid/']) {
      await change(el, field(el, 'url_path'), ok);
      expect(hint(), ok).toBeNull();
    }
    for (const bad of ['javascript:alert(1)', 'relative/page', '#hash', '?q=1', '//example.invalid', 'data:text/html,x']) {
      await change(el, field(el, 'url_path'), bad);
      expect(last(), bad).toEqual({ action: 'url', url_path: bad });
      expect(hint(), bad).toBe('This URL will not open: use http, https or a path on this Home Assistant');
    }
    await change(el, field(el, 'url_path'), '');
    expect(last()).toEqual({ action: 'url' });
  });

  it('more-info: the Other entity picker writes entity; clearing it goes back to the bare string, or to the fallback', async () => {
    const { el, last } = await mount('more-info');
    const p = picker(el, 'entity');
    expect([p.localName, p.label, p.multiple]).toEqual([TAGS.entity, 'Other entity', false]);
    expect((p as unknown as { hint: string }).hint).toBe('Opens the more-info dialog of another entity.');
    await pick(el, 'entity', 'light.kitchen_lights');
    expect(last()).toEqual({ action: 'more-info', entity: 'light.kitchen_lights' });
    await pick(el, 'entity', undefined);
    expect(last()).toBe('more-info');
    const fb = await mount({ action: 'more-info', entity: 'light.kitchen_lights' }, { ...TAP, fallback: 'more-info' });
    await pick(fb.el, 'entity', '');
    expect(fb.last()).toBeUndefined();
  });

  it('more-info: the Other entity is cleared through the real fallback combobox: Clear, then Tab or typing it empty and blur (BH-A 1)', async () => {
    type Combo = HTMLElement & { shadowRoot: ShadowRoot; updateComplete: Promise<unknown> };
    const combo = (el: El) => {
      const p = picker(el, 'entity') as Combo;
      return { p, inp: p.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')! };
    };
    const { el, last } = await mount({ action: 'more-info', entity: 'light.kitchen_lights' });
    let { p, inp } = combo(el);
    expect(inp.value).toBe('Kitchen Lights');
    inp.focus();
    await p.updateComplete;
    p.shadowRoot.querySelector<HTMLButtonElement>('button.clear')!.click();
    await p.updateComplete;
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true, cancelable: true }));
    await settle(el);
    expect(last()).toBe('more-info');
    const fb = await mount({ action: 'more-info', entity: 'light.kitchen_lights' }, { ...TAP, fallback: 'more-info' });
    ({ p, inp } = combo(fb.el));
    inp.focus();
    await p.updateComplete;
    inp.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await p.updateComplete;
    inp.blur();
    await settle(fb.el);
    expect(fb.fired).toEqual([{ value: undefined }]);
    expect(fb.el.value).toBeUndefined();
  });

  it('a picker value-changed does not leave the editor; only its own does', async () => {
    const { el } = await mount('more-info');
    const outside: unknown[] = [];
    document.body.addEventListener('value-changed', (e) => outside.push((e as CustomEvent).detail));
    const ev = await pick(el, 'entity', 'light.kitchen_lights');
    expect(ev.cancelBubble).toBe(true);
    expect(outside).toEqual([{ value: { action: 'more-info', entity: 'light.kitchen_lights' } }]);
  });
});

describe('perform-action', () => {
  const perform = { action: 'perform-action', perform_action: 'light.turn_on' };

  it('the action text, then the four target rows (entity, area, device, label; each multiple) and the data textarea', async () => {
    const { el, last } = await mount(perform);
    expect(field(el, 'perform_action').value).toBe('light.turn_on');
    expect(field(el, 'perform_action').placeholder).toBe('light.turn_on');
    const rows = $$<HTMLElement & { label?: string; multiple?: boolean }>(el, '[data-key^="target."]');
    expect(rows.map((r) => [r.dataset.key, r.localName, r.label, r.multiple])).toEqual([
      ['target.entity_id', TAGS.entity, 'Target entity', true],
      ['target.area_id', TAGS.area, 'Target area', true],
      ['target.device_id', TAGS.device, 'Target device', true],
      ['target.label_id', TAGS.label, 'Target label', true],
    ]);
    expect($(el, '[data-key="target.floor_id"]')).toBeNull();
    expect(area(el)).not.toBeNull();
    await change(el, field(el, 'perform_action'), 'script.goodnight');
    expect(last()).toEqual({ ...perform, perform_action: 'script.goodnight' });
    await change(el, field(el, 'perform_action'), '');
    expect(last()).toEqual({ action: 'perform-action' });
  });

  it('the four target keys: one value is a string, more a list, none removes the key; other keys and their order stay', async () => {
    const { el, last } = await mount({ ...perform, target: { floor_id: 'ground', area_id: 'kitchen' } });
    expect(picker(el, 'target.area_id').value).toBe('kitchen');
    await pick(el, 'target.entity_id', ['light.ceiling_lights', 'light.kitchen_lights']);
    expect(last()).toEqual({ ...perform, target: { floor_id: 'ground', area_id: 'kitchen', entity_id: ['light.ceiling_lights', 'light.kitchen_lights'] } });
    await pick(el, 'target.area_id', ['kitchen', 'living_room']);
    await pick(el, 'target.device_id', ['d1']);
    await pick(el, 'target.label_id', ['lights_out', 'guest']);
    const t = (last() as unknown as { target: Record<string, unknown> }).target;
    expect(Object.keys(t)).toEqual(['floor_id', 'area_id', 'entity_id', 'device_id', 'label_id']);
    expect(t).toEqual({ floor_id: 'ground', area_id: ['kitchen', 'living_room'], entity_id: ['light.ceiling_lights', 'light.kitchen_lights'], device_id: 'd1', label_id: ['lights_out', 'guest'] });
    await pick(el, 'target.entity_id', ['light.kitchen_lights']);
    expect((last() as unknown as { target: Record<string, unknown> }).target.entity_id).toBe('light.kitchen_lights');
    for (const k of ['entity_id', 'area_id', 'device_id', 'label_id']) await pick(el, `target.${k}`, []);
    expect(last()).toEqual({ ...perform, target: { floor_id: 'ground' } });
    const only = await mount({ ...perform, target: { label_id: 'x' } });
    await pick(only.el, 'target.label_id', undefined);
    expect(only.last()).toEqual(perform);
  });

  it('a target row through the real fallback combobox: ArrowDown and Enter add the first entity', async () => {
    const { el, last } = await mount(perform);
    const row = picker(el, 'target.entity_id') as HTMLElement & { shadowRoot: ShadowRoot; updateComplete: Promise<boolean> };
    await row.updateComplete;
    const input = row.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.focus();
    await row.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true }));
    await row.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
    await settle(el);
    expect(last()).toEqual({ ...perform, target: { entity_id: 'light.ceiling_lights' } });
    await row.updateComplete;
    expect([...row.shadowRoot.querySelectorAll('.chips button')].map((b) => b.textContent!.trim())).toEqual(['Ceiling Lights']);
  });

  it('data: block YAML written as an object, the text kept as typed; empty text removes data', async () => {
    const { el, last } = await mount(perform);
    expect(area(el).value).toBe('');
    expect(area(el).parentElement!.querySelector('.hint')!.textContent).toBe('YAML, for example brightness_pct: 100');
    const text = '# warm\nbrightness_pct: 100\ncolor_temp_kelvin: 2700\nrgb_color:\n  - 255\n  - 180\n  - 0';
    await type(el, text);
    expect(last()).toEqual({ ...perform, data: { brightness_pct: 100, color_temp_kelvin: 2700, rgb_color: [255, 180, 0] } });
    expect(area(el).value).toBe(text);
    await type(el, '{ brightness_pct: 50 }');
    expect(last()).toEqual({ ...perform, data: { brightness_pct: 50 } });
    await type(el, '   ');
    expect(last()).toEqual(perform);
  });

  it('data from the config is drawn in block form; a config change of data redraws it', async () => {
    const { el } = await mount({ ...perform, data: { brightness_pct: 100, rgb_color: [255, 0, 0] } });
    expect(area(el).value).toBe('brightness_pct: 100\nrgb_color:\n  - 255\n  - 0\n  - 0');
    el.value = { ...perform, data: { transition: 2 } } as ActionValue;
    await settle(el);
    expect(area(el).value).toBe('transition: 2');
  });

  it('GD7-16: an invalid draft stays in the element and writes nothing; the last valid data stays and the other fields keep writing', async () => {
    const start = { ...perform, data: { brightness_pct: 100 } };
    const { el, fired, last } = await mount(start);
    await type(el, 'brightness_pct 100\ncolor_temp_kelvin: 2700');
    expect(fired).toEqual([]);
    expect(area(el).value).toBe('brightness_pct 100\ncolor_temp_kelvin: 2700');
    expect(area(el).classList.contains('bad')).toBe(true);
    expect(area(el).getAttribute('aria-invalid')).toBe('true');
    const vline = $(el, '.vline')!;
    expect(vline.getAttribute('role')).toBe('alert');
    expect(vline.textContent).toBe('Not valid YAML on line 1, so it was not saved.');
    expect(vline.querySelector('svg path')!.getAttribute('d')).toContain('M21.73 18');
    expect(area(el).parentElement!.querySelector('.hint')).toBeNull();
    // Another field writes, with the last valid data; the draft stays.
    await change(el, field(el, 'perform_action'), 'light.toggle');
    expect(last()).toEqual({ ...start, perform_action: 'light.toggle' });
    await pick(el, 'target.entity_id', ['light.ceiling_lights']);
    await click(el, sw(el, 'Tap confirmation')!);
    expect(last()).toEqual({ ...start, perform_action: 'light.toggle', target: { entity_id: 'light.ceiling_lights' }, confirmation: true });
    expect(area(el).value).toBe('brightness_pct 100\ncolor_temp_kelvin: 2700');
    expect($(el, '.vline')!.textContent).toBe('Not valid YAML on line 1, so it was not saved.');
    // Valid again: written, line gone, hint back.
    const n = fired.length;
    await type(el, 'brightness_pct: 10');
    expect(fired.length).toBe(n + 1);
    expect(last()).toEqual({ ...start, perform_action: 'light.toggle', target: { entity_id: 'light.ceiling_lights' }, confirmation: true, data: { brightness_pct: 10 } });
    expect($(el, '.vline')).toBeNull();
    expect(area(el).getAttribute('aria-invalid')).toBe('false');
    expect(area(el).classList.contains('bad')).toBe(false);
  });

  it('the validation line is written only when its message changes (role alert), and names the line', async () => {
    const { el } = await mount(perform);
    await type(el, 'a: 1\nb 2');
    const vline = $(el, '.vline')!;
    expect(vline.textContent).toBe('Not valid YAML on line 2, so it was not saved.');
    const records: MutationRecord[] = [];
    const mo = new MutationObserver((r) => records.push(...r));
    mo.observe(vline, { childList: true, characterData: true, subtree: true, attributes: true });
    await type(el, 'a: 1\nb 22');
    await type(el, 'a: 1\nb 222');
    records.push(...mo.takeRecords());
    expect(records).toEqual([]);
    expect($(el, '.vline')).toBe(vline);
    await type(el, 'a: 1\nb: 2\nc 3');
    expect($(el, '.vline')!.textContent).toBe('Not valid YAML on line 3, so it was not saved.');
    // The observer works: the new message is a recorded change of the same line.
    expect($(el, '.vline')).toBe(vline);
    expect(records.length + mo.takeRecords().length).toBeGreaterThan(0);
    mo.disconnect();
  });

  it('another action drops the draft; coming back shows the config data', async () => {
    const { el } = await mount({ ...perform, data: { a: 1 } });
    await type(el, 'a: {');
    await change(el, select(el), 'toggle');
    await change(el, select(el), 'perform-action');
    expect(area(el).value).toBe('');
    expect($(el, '.vline')).toBeNull();
  });

  it('call-service with service and service_data shows as Perform action and is kept as written until edited', async () => {
    const legacy = { action: 'call-service', service: 'script.turn_on', service_data: { variables: { x: 1 } } };
    const { el, fired, last } = await mount(legacy);
    expect(shownText(el)).toBe('Perform action');
    expect(field(el, 'perform_action').value).toBe('script.turn_on');
    expect(area(el).value).toBe('variables:\n  x: 1');
    expect(fired).toEqual([]);
    await change(el, field(el, 'perform_action'), 'script.goodnight');
    expect(last()).toEqual({ action: 'perform-action', perform_action: 'script.goodnight', data: { variables: { x: 1 } } });
  });

  it('data of another shape stays as written until the textarea is used', async () => {
    const odd = { ...perform, data: 'scene.x' };
    const { el, last } = await mount(odd);
    expect(area(el).value).toBe('');
    await change(el, field(el, 'perform_action'), 'scene.turn_on');
    expect(last()).toEqual({ ...odd, perform_action: 'scene.turn_on' });
    await type(el, 'entity_id: scene.x');
    expect(last()).toEqual({ ...perform, perform_action: 'scene.turn_on', data: { entity_id: 'scene.x' } });
  });
});

describe('confirmation', () => {
  it('the switch writes true; text, title, confirm_text and dismiss_text make it an object; all empty is true again; off removes it', async () => {
    const { el, last } = await mount('sheet');
    await click(el, sw(el, 'Tap confirmation')!);
    expect(last()).toEqual({ action: 'sheet', confirmation: true });
    expect([field(el, 'title').placeholder, field(el, 'confirm_text').placeholder, field(el, 'dismiss_text').placeholder]).toEqual(['Are you sure?', 'OK', 'Cancel']);
    expect(field(el, 'text').parentElement!.querySelector('.hint')!.textContent).toBe("Empty uses Home Assistant's question.");
    expect(field(el, 'dismiss_text').parentElement!.querySelector('.hint')!.textContent).toBe('Shown by the Liquid confirm panel.');
    expect([field(el, 'title'), field(el, 'confirm_text')].map((f) => f.parentElement!.querySelector('.hint'))).toEqual([null, null]);
    await change(el, field(el, 'text'), 'Open the kitchen card?');
    await change(el, field(el, 'title'), 'Kitchen');
    await change(el, field(el, 'confirm_text'), 'Open');
    await change(el, field(el, 'dismiss_text'), 'Not now');
    expect(last()).toEqual({ action: 'sheet', confirmation: { text: 'Open the kitchen card?', title: 'Kitchen', confirm_text: 'Open', dismiss_text: 'Not now' } });
    for (const f of ['text', 'title', 'confirm_text', 'dismiss_text']) await change(el, field(el, f), '');
    expect(last()).toEqual({ action: 'sheet', confirmation: true });
    await click(el, sw(el, 'Tap confirmation')!);
    expect(last()).toBe('sheet');
  });

  it('confirmation false reads as off; the fields show only while on', async () => {
    const { el, last } = await mount({ action: 'toggle', confirmation: false });
    expect(sw(el, 'Tap confirmation')!.getAttribute('aria-checked')).toBe('false');
    expect($(el, 'input[name="text"]')).toBeNull();
    await click(el, sw(el, 'Tap confirmation')!);
    expect(last()).toEqual({ action: 'toggle', confirmation: true });
    expect($(el, 'input[name="text"]')).not.toBeNull();
  });

  it('exemptions list the active non-system users; a switch adds and removes the user', async () => {
    const { el, last } = await mount({ action: 'toggle', confirmation: true });
    const group = $(el, '[role="group"][aria-label="Not asked"]')!;
    expect([...group.querySelectorAll('button[role="switch"]')].map((b) => b.getAttribute('aria-label'))).toEqual(['Do not ask Admin', 'Do not ask Guest']);
    await click(el, sw(el, 'Do not ask Guest')!);
    expect(last()).toEqual({ action: 'toggle', confirmation: { exemptions: [{ user: 'u-guest' }] } });
    await click(el, sw(el, 'Do not ask Admin')!);
    expect(last()).toEqual({ action: 'toggle', confirmation: { exemptions: [{ user: 'u-guest' }, { user: 'u-admin' }] } });
    await click(el, sw(el, 'Do not ask Guest')!);
    await click(el, sw(el, 'Do not ask Admin')!);
    expect(last()).toEqual({ action: 'toggle', confirmation: true });
  });

  it('users HA does not list stay switchable by id; an unauthorized or broken list leaves the config ids; exemptions not a list still renders', async () => {
    const conf = { title: 'Sure?', exemptions: [{ user: 'u-elsewhere' }] };
    const a = await mount({ action: 'toggle', confirmation: conf }, TAP, { hass: hass([]) });
    expect($$(a.el, '[aria-label="Not asked"] button').map((b) => b.getAttribute('aria-label'))).toEqual(['Do not ask u-elsewhere']);
    await click(a.el, sw(a.el, 'Do not ask u-elsewhere')!);
    expect(a.last()).toEqual({ action: 'toggle', confirmation: { title: 'Sure?' } });
    const refused = { ...hass(), callWS: () => Promise.reject({ code: 'unauthorized', message: 'Unauthorized' }) } as unknown as HomeAssistant;
    const b = await mount({ action: 'toggle', confirmation: { exemptions: [{ user: 'u-guest' }] } }, TAP, { hass: refused });
    expect($$(b.el, '[aria-label="Not asked"] button').map((x) => x.getAttribute('aria-label'))).toEqual(['Do not ask u-guest']);
    const throws = {
      ...hass(),
      callWS: () => {
        throw new Error('no socket');
      },
    } as unknown as HomeAssistant;
    const c = await mount({ action: 'toggle', confirmation: { exemptions: 'u-guest' } }, TAP, { hass: throws });
    expect($$(c.el, '[aria-label="Not asked"]').length).toBe(0);
    expect(sw(c.el, 'Tap confirmation')!.getAttribute('aria-checked')).toBe('true');
  });

  it('the users are listed once, after the confirmation is first shown, and only with config/auth/list', async () => {
    const calls: unknown[] = [];
    const h = { ...hass(), callWS: async (m: unknown) => (calls.push(m), USERS) } as unknown as HomeAssistant;
    const { el } = await mount('toggle', TAP, { hass: h });
    expect(calls).toEqual([]);
    await click(el, sw(el, 'Tap confirmation')!);
    await click(el, sw(el, 'Do not ask Guest')!);
    el.hass = { ...h } as HomeAssistant;
    await settle(el);
    expect(calls).toEqual([{ type: 'config/auth/list' }]);
  });

  it('stays with the key when the action changes, except on none', async () => {
    const { el, last } = await mount({ action: 'toggle', confirmation: { text: 'Sure?' } });
    await change(el, select(el), 'url');
    expect(last()).toEqual({ action: 'url', confirmation: { text: 'Sure?' } });
    await change(el, select(el), 'none');
    expect(last()).toBe('none');
    expect(sw(el, 'Tap confirmation')).toBeNull();
  });
});

describe('shapes and round trip', () => {
  it('keys the editor does not show are kept as written; a value core does not take shows the fallback and writes nothing', async () => {
    const { el, last } = await mount({ action: 'toggle', haptic: 'light', confirmation: { text: 'x', future_key: 1 } });
    await change(el, field(el, 'title'), 'T');
    expect(last()).toEqual({ action: 'toggle', haptic: 'light', confirmation: { text: 'x', future_key: 1, title: 'T' } });
    const bogus = await mount({ action: 'fire-dom-event' }, HOLD);
    expect(shownText(bogus.el)).toBe('Nothing');
    expect(bogus.fired).toEqual([]);
  });

  it('a change that leaves the value as it is writes nothing', async () => {
    const { el, fired } = await mount({ action: 'url', url_path: 'https://example.invalid' });
    await change(el, field(el, 'url_path'), 'https://example.invalid');
    await change(el, field(el, 'url_path'), '  https://example.invalid  ');
    expect(fired).toEqual([]);
    const p = await mount({ action: 'perform-action', data: { a: 1 } });
    await type(p.el, '{ "a": 1 }');
    expect(p.fired).toEqual([]);
  });

  it('round trip: a written value opened again shows every field as written, and writing nothing changes it', async () => {
    const value = {
      action: 'perform-action',
      perform_action: 'light.turn_on',
      target: { entity_id: ['light.ceiling_lights', 'light.kitchen_lights'], area_id: 'kitchen', device_id: ['d1'], label_id: 'lights_out' },
      data: { brightness_pct: 100, nested: { list: [1, 'two', true, null] } },
      confirmation: { text: 'Sure?', title: 'T', confirm_text: 'Y', dismiss_text: 'N', exemptions: [{ user: 'u-guest' }] },
    };
    const { el, fired } = await mount(value);
    expect(field(el, 'perform_action').value).toBe('light.turn_on');
    expect(['entity_id', 'area_id', 'device_id', 'label_id'].map((k) => picker(el, `target.${k}`).value)).toEqual([
      ['light.ceiling_lights', 'light.kitchen_lights'],
      'kitchen',
      ['d1'],
      'lights_out',
    ]);
    expect(['text', 'title', 'confirm_text', 'dismiss_text'].map((k) => field(el, k).value)).toEqual(['Sure?', 'T', 'Y', 'N']);
    expect(sw(el, 'Do not ask Guest')!.getAttribute('aria-checked')).toBe('true');
    // The textarea text read back is the same data: retyping it writes nothing.
    await type(el, area(el).value);
    expect(fired).toEqual([]);
    for (const v of ['sheet', 'more-info', { action: 'more-info', entity: 'light.kitchen_lights' }, { action: 'navigate', navigation_path: '/x', navigation_replace: true }, { action: 'url', url_path: '/local/a' }, { action: 'choice' }]) {
      const m = await mount(v);
      expect(m.el.value).toEqual(v);
      expect(m.fired).toEqual([]);
    }
  });

  it('without picker tags (or with a tag that is no plain custom element name) the rows are text fields', async () => {
    const value = { action: 'perform-action', target: { entity_id: ['light.a', 'light.b'] } };
    for (const tags of [undefined, { ...TAGS, entity: 'img src=x onerror=alert(1)', area: 'div><script', device: 'Upper-Case', label: 'nohyphen', navigation: '' }]) {
      const { el, last } = await mount(value, TAP, { tags });
      expect(el.shadowRoot.querySelector('img, script, div[src]')).toBeNull();
      expect(field(el, 'target.entity_id').value).toBe('light.a, light.b');
      await change(el, field(el, 'target.entity_id'), 'light.a, , light.c ');
      expect(last()).toEqual({ action: 'perform-action', target: { entity_id: ['light.a', 'light.c'] } });
      await change(el, field(el, 'target.area_id'), 'kitchen');
      expect(last()).toEqual({ action: 'perform-action', target: { entity_id: ['light.a', 'light.c'], area_id: 'kitchen' } });
    }
    const nav = await mount({ action: 'navigate' }, TAP, { tags: undefined });
    await change(nav.el, field(nav.el, 'navigation_path'), '/a, /b');
    expect(nav.last()).toEqual({ action: 'navigate', navigation_path: '/a, /b' });
  });

  it('works by keyboard: native select, inputs, textarea and switch buttons in document order, none out of the tab order', async () => {
    const { el } = await mount({ action: 'perform-action', confirmation: true }, TAP, { tags: undefined });
    const group = $(el, '[role="group"][data-action]')!;
    const controls = [...group.querySelectorAll('select, input, textarea, button')].map((n) => `${n.localName}${n.getAttribute('role') ? `[${n.getAttribute('role')}]` : ''}:${n.getAttribute('name')}`);
    expect(controls).toEqual([
      'select:action',
      'input:perform_action',
      'input:target.entity_id',
      'input:target.area_id',
      'input:target.device_id',
      'input:target.label_id',
      'textarea:data',
      'button[switch]:confirmation',
      'input:text',
      'input:title',
      'input:confirm_text',
      'input:dismiss_text',
      'button[switch]:exemption',
      'button[switch]:exemption',
    ]);
    for (const n of group.querySelectorAll('select, input, textarea, button')) expect(n.hasAttribute('tabindex')).toBe(false);
  });
});

describe('round 2 (RC3)', () => {
  const perform = { action: 'perform-action', perform_action: 'light.turn_on' };

  it('a reused element that gets another key drops the old key draft and shows the new key data', async () => {
    const { el, fired } = await mount(perform, HOLD);
    await type(el, 'a: {');
    expect($(el, '.vline')).not.toBeNull();
    el.spec = { ...HOLD, key: 'double_tap_action' };
    el.value = { ...perform, data: { b: 2 } } as ActionValue;
    await settle(el);
    expect(area(el).value).toBe('b: 2');
    expect($(el, '.vline')).toBeNull();
    // Also when the new key has no data either (the JSON of both is null).
    await type(el, 'c: {');
    el.spec = { ...HOLD, key: 'icon_hold_action' };
    el.value = perform as ActionValue;
    await settle(el);
    expect([area(el).value, $(el, '.vline')]).toEqual(['', null]);
    expect(fired).toEqual([]);
    // The same key in a new spec object keeps the draft.
    await type(el, 'd: {');
    el.spec = { ...el.spec! };
    await settle(el);
    expect(area(el).value).toBe('d: {');
  });

  it('two target rows or two confirmation fields changed before a re-render both land', async () => {
    const { el, last } = await mount({ ...perform, confirmation: { text: 'x', exemptions: [{ user: 'u-admin' }] } });
    for (const [key, value] of [
      ['target.area_id', ['kitchen']],
      ['target.device_id', ['d1']],
    ] as const)
      picker(el, key).dispatchEvent(new CustomEvent('value-changed', { detail: { value }, bubbles: true, composed: true }));
    for (const [name, value] of [
      ['title', 'T'],
      ['confirm_text', 'Y'],
    ]) {
      field(el, name).value = value;
      field(el, name).dispatchEvent(new Event('change'));
    }
    sw(el, 'Do not ask Guest')!.click();
    sw(el, 'Do not ask Admin')!.click();
    await settle(el);
    expect(last()).toEqual({ ...perform, confirmation: { text: 'x', title: 'T', confirm_text: 'Y', exemptions: [{ user: 'u-guest' }] }, target: { area_id: 'kitchen', device_id: 'd1' } });
    // Two clicks on a switch before a re-render: on, then off again.
    const nav = await mount({ action: 'navigate' });
    sw(nav.el, 'Replace the page in history')!.click();
    sw(nav.el, 'Replace the page in history')!.click();
    await settle(nav.el);
    expect(nav.fired.map((f) => f.value)).toEqual([{ action: 'navigate', navigation_replace: true }, { action: 'navigate' }]);
  });

  it('six blocks on one connection list the users with one call; a failure is not kept, a later block asks again', async () => {
    let calls = 0;
    let fail = false;
    const connection = { subscribeEvents: () => undefined };
    const make = () =>
      ({
        ...hass(),
        connection,
        callWS: async () => {
          calls++;
          if (fail) throw new Error('nope');
          return USERS;
        },
      }) as unknown as HomeAssistant;
    const keys = ['tap_action', 'icon_tap_action', 'hold_action', 'double_tap_action', 'icon_hold_action', 'icon_double_tap_action'] as const;
    const els = await Promise.all(keys.map((key) => mount({ action: 'toggle', confirmation: true }, { ...TAP, key }, { hass: make() })));
    for (const m of els) expect($$(m.el, '[aria-label="Not asked"] button').length).toBe(2);
    expect(calls).toBe(1);
    // A failing list on another connection: null for the first block, a second block asks again.
    calls = 0;
    fail = true;
    const other = { subscribeEvents: () => undefined };
    const a = await mount({ action: 'toggle', confirmation: true }, TAP, { hass: { ...make(), connection: other } });
    expect($$(a.el, '[aria-label="Not asked"]').length).toBe(0);
    fail = false;
    const b = await mount({ action: 'toggle', confirmation: true }, TAP, { hass: { ...make(), connection: other } });
    expect($$(b.el, '[aria-label="Not asked"] button').length).toBe(2);
    expect(calls).toBe(2);
  });

  it('a synchronous throw from callWS is not kept: a working callWS on the same connection asks again and lists the rows', async () => {
    const connection = { subscribeEvents: () => undefined };
    let calls = 0;
    const broken = {
      ...hass(),
      connection,
      callWS: () => {
        calls++;
        throw new Error('sync');
      },
    } as unknown as HomeAssistant;
    const working = {
      ...hass(),
      connection,
      callWS: async () => {
        calls++;
        return USERS;
      },
    } as unknown as HomeAssistant;
    const a = await mount({ action: 'toggle', confirmation: true }, TAP, { hass: broken });
    expect($$(a.el, '[aria-label="Not asked"]').length).toBe(0);
    const b = await mount({ action: 'toggle', confirmation: true }, TAP, { hass: working });
    expect($$(b.el, '[aria-label="Not asked"] button').length).toBe(2);
    expect(calls).toBe(2);
  });
});

describe('typed text and hass updates (BH-E 2)', () => {
  it('a hass update while typing keeps the typed text in url_path, perform_action and the confirmation text', async () => {
    const cases: [unknown, string][] = [
      [{ action: 'url', url_path: 'https://a.invalid/' }, 'url_path'],
      [{ action: 'perform-action', perform_action: 'light.turn_on' }, 'perform_action'],
      [{ action: 'sheet', confirmation: { text: 'Open?' } }, 'text'],
    ];
    for (const [value, name] of cases) {
      const { el, fired } = await mount(value);
      field(el, name).value = 'typed, not committed';
      field(el, name).dispatchEvent(new Event('input', { bubbles: true }));
      el.hass = hass(); // HA pushes hass on every state_changed
      await settle(el);
      expect(field(el, name).value, name).toBe('typed, not committed');
      expect(fired, name).toEqual([]);
      document.body.innerHTML = '';
    }
  });

  it('a commit that writes nothing shows the saved text again; a commit that writes shows the written text', async () => {
    const { el, fired, last } = await mount({ action: 'url', url_path: 'https://a.invalid/' });
    await change(el, field(el, 'url_path'), '  https://a.invalid/  ');
    expect(fired).toEqual([]);
    expect(field(el, 'url_path').value).toBe('https://a.invalid/');
    await change(el, field(el, 'url_path'), ' https://b.invalid/ ');
    expect(last()).toEqual({ action: 'url', url_path: 'https://b.invalid/' });
    expect(field(el, 'url_path').value).toBe('https://b.invalid/');
    el.hass = hass();
    await settle(el);
    expect(field(el, 'url_path').value).toBe('https://b.invalid/');
  });
});

describe('security cases (RC3s)', () => {
  const perform = { action: 'perform-action', perform_action: 'script.x' };

  it('prototype keys in data are refused at any depth, nothing is written and nothing is polluted', async () => {
    const { el, fired } = await mount(perform);
    for (const text of ['__proto__: 1', 'constructor:\n  prototype: 1', 'a:\n  b:\n    __proto__:\n      polluted: 1', '{"__proto__": {"polluted": 1}}', "{ 'prototype': 1 }", 'x: [{ constructor: 1 }]']) {
      await type(el, text);
      expect($(el, '.vline')!.textContent, text).toMatch(/^Not allowed on line \d+: /);
    }
    expect(fired).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  });

  it('anchors, aliases, tags and a second document are refused', async () => {
    const { el, fired } = await mount(perform);
    for (const text of ['a: &x 1\nb: *x', 'a: !!python/object 1', 'a: 1\n---\nb: 2']) {
      await type(el, text);
      expect($(el, '.vline')!.textContent, text).toMatch(/^Not allowed on line \d+: /);
    }
    expect(fired).toEqual([]);
  });

  it('8,000 characters are read; 8,001 are refused without being parsed or written', async () => {
    expect(YAML_MAX_LENGTH).toBe(8000);
    const { el, fired, last } = await mount(perform);
    const key = 'k: ';
    const exact = key + 'x'.repeat(8000 - key.length);
    await type(el, exact);
    expect(fired.length).toBe(1);
    expect((last() as unknown as { data: { k: string } }).data.k.length).toBe(8000 - key.length);
    await type(el, exact + 'x');
    expect(fired.length).toBe(1);
    expect($(el, '.vline')!.textContent).toBe('Longer than 8000 characters, so it was not saved.');
    expect(area(el).value.length).toBe(8001);
  });

  it('script-like strings stay data: written verbatim as strings, drawn as text, never evaluated or rendered as markup', async () => {
    const evil = ['<script>window.__c3 = 1</script>', '<img src=x onerror="window.__c3 = 1">', '{{ states("sun.sun") }}', 'javascript:window.__c3=1', '${window.__c3 = 1}'];
    const { el, last } = await mount(perform);
    await type(el, evil.map((s, i) => `k${i}: ${JSON.stringify(s)}`).join('\n'));
    expect((last() as unknown as { data: Record<string, unknown> }).data).toEqual(Object.fromEntries(evil.map((s, i) => [`k${i}`, s])));
    await change(el, field(el, 'perform_action'), evil[0]);
    await change(el, field(el, 'perform_action'), evil[1]);
    await click(el, sw(el, 'Tap confirmation')!);
    await change(el, field(el, 'text'), evil[1]);
    const m = await mount(last());
    expect(m.el.shadowRoot.querySelector('script, img')).toBeNull();
    expect(field(m.el, 'perform_action').value).toBe(evil[1]);
    expect(field(m.el, 'text').value).toBe(evil[1]);
    expect((window as unknown as { __c3?: number }).__c3).toBeUndefined();
  });

  it('a hostile user name from config/auth/list is drawn as text, never as markup', async () => {
    const name = '<img src=x onerror="window.__c3u = 1"><script>window.__c3u = 1</script>';
    const { el } = await mount({ action: 'toggle', confirmation: true }, TAP, { hass: hass([{ id: 'u-x', name }]) });
    const row = $(el, '[aria-label="Not asked"] .lblrow span')!;
    expect(row.textContent).toBe(name);
    expect($(el, '[aria-label="Not asked"] button[role="switch"]')!.getAttribute('aria-label')).toBe(`Do not ask ${name}`);
    expect(el.shadowRoot.querySelector('img, script')).toBeNull();
    expect((window as unknown as { __c3u?: number }).__c3u).toBeUndefined();
  });

  it('picker search text never reaches a log, the URL, the history or an event detail', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined));
    const href = window.location.href;
    const depth = window.history.length;
    const details: string[] = [];
    for (const t of ['input', 'change', 'value-changed', 'config-changed', 'keydown']) document.addEventListener(t, (e) => details.push(JSON.stringify((e as CustomEvent).detail ?? null)), true);
    const { el, fired } = await mount({ action: 'perform-action' });
    const secret = 'search_c3_secret';
    for (const key of ['target.entity_id', 'target.area_id', 'target.device_id', 'target.label_id']) {
      const row = picker(el, key) as HTMLElement & { shadowRoot: ShadowRoot; updateComplete: Promise<boolean> };
      await row.updateComplete;
      const input = row.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"], input')!;
      input.focus();
      input.value = secret;
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      await row.updateComplete;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }));
      await row.updateComplete;
    }
    await settle(el);
    expect(fired).toEqual([]);
    for (const s of spies) for (const call of s.mock.calls) expect(JSON.stringify(call)).not.toContain(secret);
    expect([window.location.href, window.history.length]).toEqual([href, depth]);
    expect(details.filter((d) => d.includes(secret))).toEqual([]);
  });

  it('the validation line never holds the typed text; data and drafts go nowhere but value-changed', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined));
    const href = window.location.href;
    const events: string[] = [];
    const types = ['change', 'input', 'value-changed', 'config-changed', 'hass-notification', 'll-custom'];
    for (const t of types) document.addEventListener(t, (e) => events.push(`${t}:${JSON.stringify((e as CustomEvent).detail ?? null)}`), true);
    const secret = 'token_c3_secret';
    const { el } = await mount(perform);
    await type(el, `${secret} {`);
    expect($(el, '.vline')!.textContent).not.toContain(secret);
    await type(el, `a: ${secret}`);
    for (const s of spies) for (const call of s.mock.calls) expect(JSON.stringify(call)).not.toContain(secret);
    expect(window.location.href).toBe(href);
    expect(events.filter((e) => e.includes(secret))).toEqual([`value-changed:{"value":{"action":"perform-action","perform_action":"script.x","data":{"a":"${secret}"}}}`]);
  });
});

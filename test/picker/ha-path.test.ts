// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiquidPickerBase, PICKER_ELEMENTS } from '../../src/picker/index';
import type { HomeAssistant } from '../../src/types';

// The HA path (plan 2.1.1, P6-CHO-19 A): with `ha-selector` defined, each picker draws it with its selector, never
// styles it, and turns HA's value-changed into its own (HA's stopped). The stub stands in for HA's element; this file
// defines it before any picker connects, so the loader is never needed.
class StubSelector extends HTMLElement {
  hass?: unknown;
  selector?: unknown;
  value?: unknown;
  label?: string;
  required?: boolean;
  helper?: string;
}
customElements.define('ha-selector', StubSelector);

const tags: Record<string, string> = {};
for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [string, typeof LiquidPickerBase][]) {
  tags[key] = `c1-ha-${key}`;
  customElements.define(tags[key], class extends cls {});
}

const callWS = vi.fn(async () => []);
const hass = { states: {}, entities: {}, devices: {}, areas: {}, config: { unit_system: { temperature: '°C' } }, callWS } as unknown as HomeAssistant;

type El = HTMLElement & { updateComplete: Promise<boolean>; shadowRoot: ShadowRoot };
async function mount(key: string, props: Record<string, unknown> = {}): Promise<El> {
  const el = document.createElement(tags[key]) as El;
  Object.assign(el, { hass, label: 'Pick' }, props);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const stub = (el: El) => el.shadowRoot.querySelector('ha-selector') as StubSelector | null;

afterEach(() => {
  document.body.innerHTML = '';
  callWS.mockClear();
});

describe('the HA path with ha-selector defined', () => {
  const cases: [string, Record<string, unknown>, unknown][] = [
    ['entity', {}, { entity: { multiple: false } }],
    ['entity', { domains: ['light', 'switch'], deviceClasses: ['outlet'], multiple: true }, { entity: { filter: { domain: ['light', 'switch'], device_class: ['outlet'] }, multiple: true } }],
    ['entity', { include: ['light.a'], exclude: ['light.b'] }, { entity: { multiple: false } }],
    ['area', {}, { area: {} }],
    ['area', { multiple: true }, { area: { multiple: true } }],
    ['device', {}, { device: {} }],
    ['device', { multiple: true }, { device: { multiple: true } }],
    ['label', {}, { label: { multiple: false } }],
    ['label', { multiple: true }, { label: { multiple: true } }],
    ['navigation', {}, { navigation: {} }],
  ];
  for (const [key, props, selector] of cases) {
    it(`${key} ${JSON.stringify(props)} draws ha-selector with ${JSON.stringify(selector)}`, async () => {
      const el = await mount(key, { ...props, value: key === 'navigation' ? '/lh-0-7/x' : undefined });
      const s = stub(el)!;
      expect(s).not.toBeNull();
      expect(s.selector).toEqual(selector);
      expect([s.hass, s.label, s.required]).toEqual([hass, 'Pick', false]);
      expect(el.shadowRoot.querySelector('input')).toBeNull();
      expect(el.shadowRoot.querySelector('[role="listbox"]')).toBeNull();
    });
  }

  it('passes the value through and the hint as HA helper text', async () => {
    const el = await mount('entity', { value: 'light.kitchen_lights', hint: 'Shown on the tile' });
    expect([stub(el)!.value, stub(el)!.helper]).toEqual(['light.kitchen_lights', 'Shown on the tile']);
  });

  for (const key of ['entity', 'area', 'device', 'label', 'navigation']) {
    it(`${key}: HA's value-changed is stopped and re-emitted once as ours, { value }, bubbling and composed`, async () => {
      const el = await mount(key);
      const seen: CustomEvent[] = [];
      document.addEventListener('value-changed', (e) => seen.push(e as CustomEvent));
      stub(el)!.dispatchEvent(new CustomEvent('value-changed', { detail: { value: 'x_1', extra: 1 }, bubbles: true, composed: true }));
      expect(seen.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([[{ value: 'x_1' }, true, true]]);
    });
  }

  it('an emptied HA value is undefined; a list keeps its strings', async () => {
    const el = await mount('entity', { multiple: true });
    const seen: unknown[] = [];
    el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail.value));
    for (const value of ['', [], ['light.a', 'light.b'], undefined]) {
      stub(el)!.dispatchEvent(new CustomEvent('value-changed', { detail: { value }, bubbles: true, composed: true }));
    }
    expect(seen).toEqual([undefined, undefined, ['light.a', 'light.b'], undefined]);
  });

  it('the label picker reads nothing under the HA path', async () => {
    await mount('label');
    await new Promise((r) => setTimeout(r, 0));
    expect(callWS).not.toHaveBeenCalled();
  });

  it('the navigation field still shows the refusal hint under HA selector', async () => {
    const el = await mount('navigation', { value: 'https://example.invalid/x' });
    expect(el.shadowRoot.querySelector('.hint')!.textContent).toBe('This path will not open: use a path on this Home Assistant');
  });

  it('re-renders hand HA the same selector and value objects; a string under multiple goes as a list; nothing is written', async () => {
    const el = await mount('entity', { multiple: true, value: 'light.a', domains: ['light'] });
    const seen: unknown[] = [];
    el.addEventListener('value-changed', (e) => seen.push(e));
    const first = { selector: stub(el)!.selector, value: stub(el)!.value };
    expect(first.value).toEqual(['light.a']);
    for (let i = 0; i < 2; i++) {
      (el as unknown as { hass: HomeAssistant }).hass = { ...hass };
      await el.updateComplete;
      expect(stub(el)!.selector).toBe(first.selector);
      expect(stub(el)!.value).toBe(first.value);
    }
    (el as unknown as { domains: string[] }).domains = ['switch'];
    await el.updateComplete;
    expect(stub(el)!.selector).not.toBe(first.selector);
    expect(stub(el)!.selector).toEqual({ entity: { filter: { domain: ['switch'] }, multiple: true } });
    const nav = await mount('navigation');
    const navSelector = stub(nav)!.selector;
    (nav as unknown as { hass: HomeAssistant }).hass = { ...hass };
    await nav.updateComplete;
    expect(stub(nav)!.selector).toBe(navSelector);
    expect(seen).toEqual([]);
  });

  it('without hass the fallback is drawn (HA selector needs hass)', async () => {
    const el = document.createElement(tags.entity) as El;
    document.body.append(el);
    await el.updateComplete;
    expect(stub(el)).toBeNull();
    expect(el.shadowRoot.querySelector('input[role="combobox"]')).not.toBeNull();
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LiquidPickerBase, PICKER_ELEMENTS, readLabels } from '../../src/picker/index';
import type { HomeAssistant } from '../../src/types';

// The area, device, label and navigation fallbacks (plan 2.1.1, D-7, F-4, F-6) and the entity picker's filter props,
// plus the Escape mechanism inside the real entity combobox. happy-dom has no HA element: every picker here takes the
// fallback path.
const tags: Record<string, string> = {};
for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [string, typeof LiquidPickerBase][]) {
  tags[key] = `c1-fb-${key}`;
  customElements.define(tags[key], class extends cls {});
}

const base = {
  states: {
    'light.kitchen_lights': { entity_id: 'light.kitchen_lights', state: 'on', attributes: { friendly_name: 'Kitchen Lights' } },
    'switch.decorative_lights': { entity_id: 'switch.decorative_lights', state: 'on', attributes: { friendly_name: 'Decorative Lights', device_class: 'outlet' } },
    'sensor.outside_humidity': { entity_id: 'sensor.outside_humidity', state: '50', attributes: { friendly_name: 'Outside Humidity', device_class: 'humidity' } },
  },
  entities: {},
  devices: {
    d1: { id: 'd1', name: 'Multisensor', area_id: 'kitchen' },
    d2: { id: 'd2', name: 'Hub', name_by_user: 'Ceiling hub' },
    d3: { id: 'd3', name: 'Old', disabled_by: 'user' },
  },
  areas: { kitchen: { area_id: 'kitchen', name: 'Kitchen' }, living_room: { area_id: 'living_room', name: 'Living room' } },
  config: { unit_system: { temperature: '°C' } },
} as unknown as HomeAssistant;

type El = HTMLElement & { updateComplete: Promise<boolean>; shadowRoot: ShadowRoot; value?: unknown };
async function mount(key: string, props: Record<string, unknown> = {}): Promise<El> {
  const el = document.createElement(tags[key]) as El;
  Object.assign(el, { hass: base, label: 'Pick' }, props);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
async function rows(el: El): Promise<string[][]> {
  el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!.focus();
  await el.updateComplete;
  return [...el.shadowRoot.querySelectorAll('[role="option"] .pname')].map((p) => [...p.children].map((c) => c.textContent!));
}
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeAll(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('entity picker options', () => {
  it('every entity, friendly name over id, sorted by name', async () => {
    expect(await rows(await mount('entity'))).toEqual([
      ['Decorative Lights', 'switch.decorative_lights'],
      ['Kitchen Lights', 'light.kitchen_lights'],
      ['Outside Humidity', 'sensor.outside_humidity'],
    ]);
  });

  it('domains and device classes filter; include always offers; exclude never', async () => {
    expect((await rows(await mount('entity', { domains: ['light', 'switch'] }))).map((r) => r[1])).toEqual(['switch.decorative_lights', 'light.kitchen_lights']);
    expect((await rows(await mount('entity', { deviceClasses: ['humidity'] }))).map((r) => r[1])).toEqual(['sensor.outside_humidity']);
    expect((await rows(await mount('entity', { domains: ['light'], include: ['sensor.outside_humidity'], exclude: ['light.kitchen_lights'] }))).map((r) => r[1])).toEqual(['sensor.outside_humidity']);
  });
});

describe('area and device pickers', () => {
  it('areas: name over id', async () => {
    expect(await rows(await mount('area'))).toEqual([
      ['Kitchen', 'kitchen'],
      ['Living room', 'living_room'],
    ]);
  });

  it('devices: the user name first, the area name under it, disabled devices left out; the area name filters', async () => {
    const el = await mount('device');
    expect(await rows(el)).toEqual([['Ceiling hub'], ['Multisensor', 'Kitchen']]);
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.value = 'kitch';
    input.dispatchEvent(new Event('input'));
    await el.updateComplete;
    expect([...el.shadowRoot.querySelectorAll('[role="option"]')]).toHaveLength(1);
  });

  it('a multiple area picker names its chips by area name', async () => {
    const el = await mount('area', { multiple: true, value: ['kitchen'] });
    expect([...el.shadowRoot.querySelectorAll('.chips button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Remove Kitchen']);
  });
});

describe('readLabels (D-7, F-6)', () => {
  it('one config/label_registry/list call; the entries with an id and a name', async () => {
    const callWS = vi.fn(async () => [{ label_id: 'climate', name: 'Climate' }, { label_id: 3 }, null]);
    expect(await readLabels({ callWS } as unknown as HomeAssistant)).toEqual([{ label_id: 'climate', name: 'Climate' }]);
    expect(callWS.mock.calls).toEqual([[{ type: 'config/label_registry/list' }]]);
  });

  it('null without hass or callWS, on a refusal, and on an answer that is no list', async () => {
    expect(await readLabels(undefined)).toBeNull();
    expect(await readLabels({} as HomeAssistant)).toBeNull();
    expect(await readLabels({ callWS: async () => Promise.reject(new Error('unauthorized')) } as unknown as HomeAssistant)).toBeNull();
    expect(await readLabels({ callWS: async () => ({}) } as unknown as HomeAssistant)).toBeNull();
  });
});

describe('label picker fallback', () => {
  it('a combobox over the read labels, read once per picker however often hass changes', async () => {
    const callWS = vi.fn(async () => [{ label_id: 'lights_out', name: 'Lights out' }, { label_id: 'climate', name: 'Climate' }]);
    const el = await mount('label', { hass: { ...base, callWS } });
    await settle();
    await el.updateComplete;
    (el as unknown as { hass: HomeAssistant }).hass = { ...base, callWS } as HomeAssistant;
    await el.updateComplete;
    await settle();
    expect(await rows(el)).toEqual([
      ['Climate', 'climate'],
      ['Lights out', 'lights_out'],
    ]);
    expect(callWS).toHaveBeenCalledTimes(1);
  });

  it('labels that cannot be read: a comma-separated id field with its hint, written as a list (multiple) or one id', async () => {
    const callWS = vi.fn(async () => Promise.reject(new Error('refused')));
    const el = await mount('label', { hass: { ...base, callWS }, multiple: true, value: ['climate'] });
    await settle();
    await el.updateComplete;
    expect(el.shadowRoot.querySelector('input[role="combobox"]')).toBeNull();
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input#ids')!;
    expect(input.value).toBe('climate');
    expect([...el.shadowRoot.querySelectorAll('.hint')].map((h) => h.textContent)).toEqual(['Label ids, separated by commas']);
    const seen: unknown[] = [];
    el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail));
    input.value = ' climate, guest ,, lights_out ';
    input.dispatchEvent(new Event('change'));
    input.value = ' ';
    input.dispatchEvent(new Event('change'));
    expect(seen).toEqual([{ value: ['climate', 'guest', 'lights_out'] }, { value: undefined }]);

    const single = await mount('label', { hass: { ...base, callWS } });
    await settle();
    await single.updateComplete;
    const one = single.shadowRoot.querySelector<HTMLInputElement>('input#ids')!;
    single.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail));
    one.value = 'guest, climate';
    one.dispatchEvent(new Event('change'));
    expect(seen.at(-1)).toEqual({ value: 'guest' });
  });
});

describe('navigation field fallback (F-4)', () => {
  it('a text field that writes the trimmed path, empty as undefined', async () => {
    const el = await mount('navigation');
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input#path')!;
    const seen: unknown[] = [];
    el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail));
    input.value = ' /lh-0-7/klimaat ';
    input.dispatchEvent(new Event('input'));
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(seen).toEqual([{ value: '/lh-0-7/klimaat' }, { value: undefined }]);
  });

  it('a path safeNavigatePath refuses shows the hint and is still written; an accepted one shows none', async () => {
    const hints = (el: El) => [...el.shadowRoot.querySelectorAll('.hint')].map((h) => h.textContent);
    for (const ok of ['/lh-0-7/klimaat', '#section', '?tab=1']) expect(hints(await mount('navigation', { value: ok })), ok).toEqual([]);
    const el = await mount('navigation');
    const seen: unknown[] = [];
    el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail));
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input#path')!;
    input.value = 'https://example.invalid/x';
    input.dispatchEvent(new Event('input'));
    await el.updateComplete;
    expect(seen).toEqual([{ value: 'https://example.invalid/x' }]);
    expect(hints(el)).toEqual(['This path will not open: use a path on this Home Assistant']);
  });
});

describe('Escape in the real entity combobox (the base mechanism, GD7-13)', () => {
  it('closes only the panel inside a <dialog>: stopped, prevented, focus kept, cancel prevented until the next task', async () => {
    const dialog = document.createElement('dialog');
    const el = document.createElement(tags.entity) as El;
    Object.assign(el, { hass: base });
    dialog.append(el);
    document.body.append(dialog);
    await el.updateComplete;
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.focus();
    await el.updateComplete;
    const outside = vi.fn();
    dialog.addEventListener('keydown', outside);
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    input.dispatchEvent(ev);
    await el.updateComplete;
    expect([ev.defaultPrevented, outside.mock.calls.length]).toEqual([true, 0]);
    expect(el.shadowRoot.querySelector<HTMLElement>('[role="listbox"]')!.hidden).toBe(true);
    expect(el.shadowRoot.activeElement).toBe(input);
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    await settle();
    const later = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });
});

describe('round 2 (RC1): scrolls inside shadow roots, HA selector arriving while open', () => {
  /** A scroller inside a shadow root with the picker slotted in, like HA's dialog body. */
  class ShadowScroller extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' }).innerHTML = '<div class="scroller"><slot></slot></div>';
    }
  }
  customElements.define('c1-fb-scroller', ShadowScroller);

  it('a scroll in a shadow root above the slotted field re-places the open panel; after close it does not; the panel own scroll does not', async () => {
    const wrap = document.createElement('c1-fb-scroller');
    const el = document.createElement(tags.entity) as El;
    Object.assign(el, { hass: base });
    wrap.append(el);
    document.body.append(wrap);
    await el.updateComplete;
    const slot = wrap.shadowRoot!.querySelector('slot')!;
    // happy-dom 21.0.4 has no Element.assignedSlot (probed: undefined); browsers do. Give the picker its slot.
    Object.defineProperty(el, 'assignedSlot', { configurable: true, get: () => slot });
    const onRoot = vi.spyOn(wrap.shadowRoot!, 'addEventListener');
    const offRoot = vi.spyOn(wrap.shadowRoot!, 'removeEventListener');
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.focus();
    await el.updateComplete;
    expect(onRoot.mock.calls.filter(([t]) => t === 'scroll').map(([, , o]) => o)).toEqual([{ capture: true }]);
    const layout = vi.spyOn(el as unknown as { layoutPanel: () => void }, 'layoutPanel');
    wrap.shadowRoot!.querySelector('.scroller')!.dispatchEvent(new Event('scroll'));
    expect(layout).toHaveBeenCalledTimes(1);
    el.shadowRoot.querySelector('[role="listbox"]')!.dispatchEvent(new Event('scroll'));
    expect(layout).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot.querySelector<HTMLElement>('[role="listbox"]')!.hidden).toBe(false);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true }));
    await el.updateComplete;
    expect(offRoot.mock.calls.filter(([t]) => t === 'scroll')).toHaveLength(1);
    wrap.shadowRoot!.querySelector('.scroller')!.dispatchEvent(new Event('scroll'));
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it('HA selector arriving while the panel is open closes the panel and removes its listeners', async () => {
    const el = await mount('entity');
    const input = el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    input.focus();
    await el.updateComplete;
    const off = vi.spyOn(window, 'removeEventListener');
    (el as unknown as { haReady: boolean }).haReady = true;
    await el.updateComplete;
    expect((el as unknown as { panelOpen: boolean }).panelOpen).toBe(false);
    expect(off.mock.calls.map(([t]) => t).sort()).toEqual(['resize', 'scroll']);
    expect(el.shadowRoot.querySelector('ha-selector')).not.toBeNull();
    expect(el.shadowRoot.querySelector('[role="listbox"]')).toBeNull();
  });
});


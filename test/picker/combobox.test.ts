// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LiquidEntityPicker, filterOptions, matchRange, type ComboOption } from '../../src/picker/index';
import type { HassEntity, HomeAssistant } from '../../src/types';

// The fallback combobox of plan 2.1.1 (D-29, D-30) on the entity picker. happy-dom has no HA element, so every picker
// here takes the fallback path. Core defines no element, so the test defines its own tag.
class TestEntityPicker extends LiquidEntityPicker {}
customElements.define('c1-combo-entity', TestEntityPicker);

const entity = (id: string, name: string): HassEntity => ({ entity_id: id, state: 'on', attributes: { friendly_name: name } });
const NAMES: [string, string][] = [
  ['light.ceiling_lights', 'Ceiling Lights'],
  ['light.hall_ceiling', 'Hall Ceiling'],
  ['light.kitchen_lights', 'Kitchen Lights'],
  ['sensor.cafe_temperature', 'Café temperature'],
];
const hassWith = (list: [string, string][]): HomeAssistant =>
  ({
    states: Object.fromEntries(list.map(([id, name]) => [id, entity(id, name)])),
    entities: {},
    devices: {},
    areas: {},
    config: { unit_system: { temperature: '°C' } },
    language: 'en',
  }) as HomeAssistant;
const hass = hassWith(NAMES);

type Picker = TestEntityPicker & { shadowRoot: ShadowRoot };
async function mount(props: Partial<TestEntityPicker> = {}): Promise<Picker> {
  const el = document.createElement('c1-combo-entity') as Picker;
  Object.assign(el, { hass, label: 'Entity' }, props);
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const input = (el: Picker) => el.shadowRoot.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const list = (el: Picker) => el.shadowRoot.querySelector<HTMLElement>('[role="listbox"]')!;
const options = (el: Picker) => [...el.shadowRoot.querySelectorAll<HTMLElement>('[role="option"]')];
const notes = (el: Picker) => [...el.shadowRoot.querySelectorAll<HTMLElement>('.prow:not([role])')];
const chips = (el: Picker) => [...el.shadowRoot.querySelectorAll<HTMLButtonElement>('.chips button')];
const live = (el: Picker) => el.shadowRoot.querySelector<HTMLElement>('[role="status"]')!;
function key(target: EventTarget, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(ev);
  return ev;
}
async function type(el: Picker, text: string): Promise<void> {
  input(el).value = text;
  input(el).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  await el.updateComplete;
}
async function openPanel(el: Picker): Promise<void> {
  input(el).focus();
  await el.updateComplete;
}
/** One animation frame plus the render it causes (the live region text is set in the next frame). */
async function frame(el: Picker): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await el.updateComplete;
}
function changes(el: Picker): unknown[] {
  const seen: unknown[] = [];
  el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail));
  return seen;
}

beforeAll(() => {
  // The loader finds neither ha-selector nor loadCardHelpers here; its one fixed warning is not under test in this file.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('filterOptions and matchRange (D-29)', () => {
  const opts: ComboOption[] = NAMES.map(([value, label]) => ({ value, label, secondary: value }));

  it('filters over the label and the secondary text, case and accent insensitive, the query trimmed', () => {
    expect(filterOptions(opts, 'CEIL').rows.map((o) => o.value)).toEqual(['light.ceiling_lights', 'light.hall_ceiling']);
    expect(filterOptions(opts, 'cafe').rows.map((o) => o.value)).toEqual(['sensor.cafe_temperature']);
    expect(filterOptions(opts, 'CAFÉ ').rows.map((o) => o.value)).toEqual(['sensor.cafe_temperature']);
    expect(filterOptions(opts, 'kitchen_l').rows.map((o) => o.value)).toEqual(['light.kitchen_lights']);
    expect(filterOptions(opts, 'zzz')).toEqual({ rows: [], more: false });
  });

  it('an empty or blank query gives every option', () => {
    expect(filterOptions(opts, '').rows).toHaveLength(4);
    expect(filterOptions(opts, '   ').rows).toHaveLength(4);
  });

  it('caps at 100 rows and says more matched; exactly 100 is not more', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ value: `light.l${i}`, label: `Lamp ${i}` }));
    expect(filterOptions(many, 'lamp')).toMatchObject({ more: true });
    expect(filterOptions(many, 'lamp').rows).toHaveLength(100);
    expect(filterOptions(many.slice(0, 100), '')).toMatchObject({ more: false });
    expect(filterOptions(many.slice(0, 100), '').rows).toHaveLength(100);
  });

  it('matchRange gives the first match in the original text, accents kept', () => {
    expect(matchRange('Ceiling Lights', 'ceil')).toEqual([0, 4]);
    expect(matchRange('light.hall_ceiling', 'CEIL')).toEqual([11, 15]);
    expect(matchRange('Café temperature', 'fe t')).toEqual([2, 6]);
    expect(matchRange('Ceiling', 'x')).toBeNull();
    expect(matchRange('Ceiling', '  ')).toBeNull();
  });
});

describe('the fallback combobox: keyboard (TOK-20, D-30)', () => {
  it('focus opens the panel; rows are options inside the listbox; the field states it is expanded', async () => {
    const el = await mount();
    expect(list(el).hidden).toBe(true);
    expect(input(el).getAttribute('aria-expanded')).toBe('false');
    await openPanel(el);
    expect(list(el).hidden).toBe(false);
    expect(input(el).getAttribute('aria-expanded')).toBe('true');
    expect(input(el).getAttribute('aria-controls')).toBe(list(el).id);
    expect(options(el).map((o) => o.querySelector('.pname > span')!.textContent)).toEqual(['Café temperature', 'Ceiling Lights', 'Hall Ceiling', 'Kitchen Lights']);
  });

  it('Down and Up move the active row with wrap; the active row alone carries .prow.on and aria-activedescendant', async () => {
    const el = await mount();
    await openPanel(el);
    const active = () => options(el).findIndex((o) => o.classList.contains('on'));
    expect(input(el).hasAttribute('aria-activedescendant')).toBe(false);
    for (const [k, at] of [['ArrowDown', 0], ['ArrowDown', 1], ['ArrowUp', 0], ['ArrowUp', 3], ['ArrowDown', 0]] as const) {
      const ev = key(input(el), k);
      await el.updateComplete;
      expect([k, active(), ev.defaultPrevented]).toEqual([k, at, true]);
      expect(input(el).getAttribute('aria-activedescendant')).toBe(options(el)[at].id);
      expect(el.shadowRoot.querySelectorAll('.prow.on')).toHaveLength(1);
      expect(options(el).map((o) => o.getAttribute('aria-selected'))).toEqual(options(el).map((_, i) => String(i === at)));
    }
  });

  it('Down on a closed field opens it without moving', async () => {
    const el = await mount();
    input(el).focus();
    key(input(el), 'Tab');
    await el.updateComplete;
    expect(list(el).hidden).toBe(true);
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    expect(list(el).hidden).toBe(false);
    expect(el.shadowRoot.querySelectorAll('.prow.on')).toHaveLength(0);
  });

  it('Enter picks the active row: value-changed, panel closed, focus on the field, the name in the field', async () => {
    const el = await mount();
    const seen = changes(el);
    await openPanel(el);
    key(input(el), 'ArrowDown');
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    const ev = key(input(el), 'Enter');
    await el.updateComplete;
    expect(ev.defaultPrevented).toBe(true);
    expect(seen).toEqual([{ value: 'light.ceiling_lights' }]);
    expect(list(el).hidden).toBe(true);
    expect(el.shadowRoot.activeElement).toBe(input(el));
    expect(input(el).value).toBe('Ceiling Lights');
  });

  it('Enter with no active row picks nothing; a click on a row picks it', async () => {
    const el = await mount();
    const seen = changes(el);
    await openPanel(el);
    expect(key(input(el), 'Enter').defaultPrevented).toBe(false);
    expect(seen).toEqual([]);
    options(el)[3].click();
    await el.updateComplete;
    expect(seen).toEqual([{ value: 'light.kitchen_lights' }]);
    expect(list(el).hidden).toBe(true);
  });

  it('Tab closes the panel and is not prevented', async () => {
    const el = await mount();
    await openPanel(el);
    const ev = key(input(el), 'Tab');
    await el.updateComplete;
    expect([ev.defaultPrevented, list(el).hidden]).toEqual([false, true]);
  });

  it('Home and End move the active row while nothing is typed, and the caret once a filter is typed (D-30 a)', async () => {
    const el = await mount();
    await openPanel(el);
    const active = () => options(el).findIndex((o) => o.classList.contains('on'));
    let ev = key(input(el), 'End');
    await el.updateComplete;
    expect([ev.defaultPrevented, active()]).toEqual([true, 3]);
    ev = key(input(el), 'Home');
    await el.updateComplete;
    expect([ev.defaultPrevented, active()]).toEqual([true, 0]);
    await type(el, 'l');
    expect(active()).toBe(-1);
    ev = key(input(el), 'End');
    await el.updateComplete;
    expect([ev.defaultPrevented, active()]).toEqual([false, -1]);
  });

  it('focus selects the shown text so typing replaces it', async () => {
    const el = await mount({ value: 'light.kitchen_lights' });
    expect(input(el).value).toBe('Kitchen Lights');
    await openPanel(el);
    expect([input(el).selectionStart, input(el).selectionEnd]).toEqual([0, 'Kitchen Lights'.length]);
  });

  it('typing filters without writing anything; focus leaving the picker closes the panel', async () => {
    const el = await mount();
    const seen = changes(el);
    await openPanel(el);
    await type(el, 'ceil');
    expect(options(el)).toHaveLength(2);
    expect(seen).toEqual([]);
    input(el).dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: document.body }));
    await el.updateComplete;
    expect(list(el).hidden).toBe(true);
    expect(seen).toEqual([]);
  });

  it('a disabled picker does not open', async () => {
    const el = await mount({ disabled: true });
    input(el).dispatchEvent(new Event('focus'));
    input(el).click();
    await el.updateComplete;
    expect(list(el).hidden).toBe(true);
  });
});

describe('the fallback combobox: rows, cap and the one input (plan 2.1.1)', () => {
  it('bolds the matched part of the name and of the id, nothing else', async () => {
    const el = await mount();
    await openPanel(el);
    expect(el.shadowRoot.querySelectorAll('b')).toHaveLength(0);
    await type(el, 'ceil');
    const [first, second] = options(el);
    const parts = (o: HTMLElement) => [...o.querySelectorAll('.pname > span')].map((s) => s.innerHTML.replace(/<!--[^>]*-->/g, ''));
    expect(parts(first)).toEqual(['<b>Ceil</b>ing Lights', 'light.<b>ceil</b>ing_lights']);
    expect(parts(second)).toEqual(['Hall <b>Ceil</b>ing', 'light.hall_<b>ceil</b>ing']);
    expect([...el.shadowRoot.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['Ceil', 'ceil', 'Ceil', 'ceil']);
  });

  it('shows at most 100 options and a "Type to narrow the list" row that is no option and never active', async () => {
    const many = Array.from({ length: 150 }, (_, i) => [`light.l${String(i).padStart(3, '0')}`, `Lamp ${String(i).padStart(3, '0')}`] as [string, string]);
    const el = await mount({ hass: hassWith(many) });
    await openPanel(el);
    expect(options(el)).toHaveLength(100);
    expect(notes(el).map((n) => n.textContent!.trim())).toEqual(['Type to narrow the list']);
    expect(notes(el)[0].querySelector('.hint')).not.toBeNull();
    key(input(el), 'ArrowUp');
    await el.updateComplete;
    expect(options(el)[99].classList.contains('on')).toBe(true);
    expect(notes(el)[0].classList.contains('on')).toBe(false);
    await type(el, 'Lamp 14');
    expect(options(el)).toHaveLength(10);
    expect(notes(el)).toHaveLength(0);
  });

  it('shows a "No match" row that is no option; Down then activates nothing', async () => {
    const el = await mount();
    await openPanel(el);
    await type(el, 'zzz');
    expect(options(el)).toHaveLength(0);
    expect(notes(el).map((n) => n.textContent!.trim())).toEqual(['No match']);
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    expect(el.shadowRoot.querySelectorAll('.on')).toHaveLength(0);
    expect(input(el).hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('keeps one combobox input, the same node, while the panel opens, filters and closes; the listbox always exists', async () => {
    const el = await mount();
    const node = input(el);
    const check = () => {
      expect(el.shadowRoot.querySelectorAll('input')).toHaveLength(1);
      expect(input(el)).toBe(node);
      expect(el.shadowRoot.getElementById(node.getAttribute('aria-controls')!)).toBe(list(el));
      expect(list(el).contains(node)).toBe(false);
    };
    check();
    await openPanel(el);
    check();
    await type(el, 'ki');
    check();
    key(input(el), 'ArrowDown');
    key(input(el), 'Enter');
    await el.updateComplete;
    check();
    expect(el.shadowRoot.activeElement).toBe(node);
  });

  it('the Clear button exists only while open, empties the filter, keeps the panel open and the focus in the field', async () => {
    const el = await mount();
    const clear = () => el.shadowRoot.querySelector<HTMLButtonElement>('button.clear');
    expect(clear()).toBeNull();
    await openPanel(el);
    expect(clear()!.getAttribute('aria-label')).toBe('Clear');
    expect(clear()!.closest('.combo')).not.toBeNull();
    await type(el, 'ceil');
    expect(options(el)).toHaveLength(2);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    clear()!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    clear()!.click();
    await el.updateComplete;
    expect(input(el).value).toBe('');
    expect(options(el)).toHaveLength(4);
    expect(list(el).hidden).toBe(false);
    expect(el.shadowRoot.activeElement).toBe(input(el));
  });
});

describe('emptying a single value (BH-A 1) and the active row across updates (BH-A 2)', () => {
  const blur = async (el: Picker) => {
    input(el).blur();
    await el.updateComplete;
  };

  it('an input the user emptied clears the value on Enter, on Tab and on blur', async () => {
    for (const leave of ['Enter', 'Tab', 'blur']) {
      const el = await mount({ value: 'light.kitchen_lights' });
      const seen = changes(el);
      await openPanel(el);
      await type(el, '');
      if (leave === 'blur') await blur(el);
      else {
        const ev = key(input(el), leave);
        await el.updateComplete;
        expect(ev.defaultPrevented, leave).toBe(leave === 'Enter');
      }
      expect(seen, leave).toEqual([{ value: undefined }]);
      expect(el.value, leave).toBeUndefined();
      expect(list(el).hidden, leave).toBe(true);
      expect(input(el).value, leave).toBe('');
      document.body.innerHTML = '';
    }
  });

  it('Clear empties the filter only; leaving the emptied field then clears the value', async () => {
    const el = await mount({ value: 'light.kitchen_lights' });
    const seen = changes(el);
    await openPanel(el);
    el.shadowRoot.querySelector<HTMLButtonElement>('button.clear')!.click();
    await el.updateComplete;
    expect(seen).toEqual([]);
    expect(list(el).hidden).toBe(false);
    expect(el.shadowRoot.activeElement).toBe(input(el));
    await blur(el);
    expect(seen).toEqual([{ value: undefined }]);
  });

  it('a plain focus then blur, a typed filter left behind, Escape and an empty picker never clear', async () => {
    const el = await mount({ value: 'light.kitchen_lights' });
    const seen = changes(el);
    await openPanel(el);
    await blur(el);
    await openPanel(el);
    await type(el, 'ceil');
    await blur(el);
    await openPanel(el);
    await type(el, '   ');
    key(input(el), 'Escape');
    await el.updateComplete;
    expect(seen).toEqual([]);
    expect(el.value).toBe('light.kitchen_lights');
    expect(input(el).value).toBe('Kitchen Lights');
    const none = await mount();
    const seenNone = changes(none);
    await openPanel(none);
    await type(none, '');
    key(input(none), 'Tab');
    await none.updateComplete;
    expect(seenNone).toEqual([]);
  });

  it('a window blur (another app) after emptying the field writes nothing; the value stays (RFX L6)', async () => {
    const el = await mount({ value: 'light.kitchen_lights' });
    const seen = changes(el);
    await openPanel(el);
    await type(el, '');
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    input(el).dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }));
    await el.updateComplete;
    hasFocus.mockRestore();
    expect(seen).toEqual([]);
    expect(el.value).toBe('light.kitchen_lights');
    expect(list(el).hidden).toBe(true);
    expect(input(el).value).toBe('Kitchen Lights');
  });

  it('a multiple picker never clears its list from an empty input', async () => {
    const el = await mount({ multiple: true, value: ['light.kitchen_lights'] });
    const seen = changes(el);
    await openPanel(el);
    await type(el, 'x');
    await type(el, '');
    key(input(el), 'Tab');
    await el.updateComplete;
    expect(seen).toEqual([]);
  });

  it('a hass update that reorders the rows keeps the active row on its entity; a row that is gone leaves none active', async () => {
    const el = await mount({ hass: hassWith(NAMES.slice(1)) }); // Café temperature, Hall Ceiling, Kitchen Lights
    const seen = changes(el);
    await openPanel(el);
    key(input(el), 'ArrowDown');
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    const activeName = () => el.shadowRoot.querySelector(`#${input(el).getAttribute('aria-activedescendant')} .pname span`)?.textContent;
    expect(activeName()).toBe('Hall Ceiling');
    el.hass = hassWith(NAMES); // Ceiling Lights now sorts before Hall Ceiling
    await el.updateComplete;
    expect(activeName()).toBe('Hall Ceiling');
    key(input(el), 'Enter');
    await el.updateComplete;
    expect(seen).toEqual([{ value: 'light.hall_ceiling' }]);
    input(el).blur();
    await openPanel(el);
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    expect(activeName()).toBe('Café temperature');
    el.hass = hassWith(NAMES.slice(0, 3)); // the café sensor is gone
    await el.updateComplete;
    expect(input(el).hasAttribute('aria-activedescendant')).toBe(false);
    expect(key(input(el), 'Enter').defaultPrevented).toBe(false);
    expect(seen).toHaveLength(1);
  });
});

describe('the fallback combobox with multiple values (plan 2.1.1, D-30 c)', () => {
  const two = ['light.ceiling_lights', 'light.kitchen_lights'];

  it('draws each value as a .chip.on button named "Remove {label}" with the label only, and the hint under the row', async () => {
    const el = await mount({ multiple: true, value: two });
    expect(chips(el).map((c) => [c.className, c.textContent!.trim(), c.getAttribute('aria-label'), c.type])).toEqual([
      ['chip on', 'Ceiling Lights', 'Remove Ceiling Lights', 'button'],
      ['chip on', 'Kitchen Lights', 'Remove Kitchen Lights', 'button'],
    ]);
    expect(chips(el).every((c) => c.querySelector('svg') === null)).toBe(true);
    const row = el.shadowRoot.querySelector('.chips')!;
    const hint = row.nextElementSibling as HTMLElement;
    expect([hint.className, hint.textContent]).toEqual(['hint', 'Select a value to remove it']);
    expect(row.closest('[data-anchor]')!.contains(input(el))).toBe(true);
    expect(input(el).value).toBe('');
  });

  it('no chips and no hint without values', async () => {
    const el = await mount({ multiple: true });
    expect(el.shadowRoot.querySelector('.chips')).toBeNull();
    expect([...el.shadowRoot.querySelectorAll('.hint')].map((h) => h.textContent)).not.toContain('Select a value to remove it');
  });

  it('the listbox is multiselectable; aria-selected follows the values, the active row only aria-activedescendant', async () => {
    const el = await mount({ multiple: true, value: two });
    await openPanel(el);
    expect(list(el).getAttribute('aria-multiselectable')).toBe('true');
    const selected = () => options(el).map((o) => o.getAttribute('aria-selected'));
    expect(selected()).toEqual(['false', 'true', 'false', 'true']);
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    expect(selected()).toEqual(['false', 'true', 'false', 'true']);
    expect(input(el).getAttribute('aria-activedescendant')).toBe(options(el)[0].id);
  });

  it('a single picker has no aria-multiselectable', async () => {
    const el = await mount();
    expect(list(el).hasAttribute('aria-multiselectable')).toBe(false);
  });

  it('Enter adds a value; on a value already chosen it changes nothing', async () => {
    const el = await mount({ multiple: true, value: two });
    const seen = changes(el);
    await openPanel(el);
    key(input(el), 'ArrowDown');
    key(input(el), 'ArrowDown');
    await el.updateComplete;
    key(input(el), 'Enter');
    await el.updateComplete;
    expect(seen).toEqual([]);
    await openPanel(el);
    input(el).click();
    await el.updateComplete;
    key(input(el), 'ArrowDown');
    key(input(el), 'Enter');
    await el.updateComplete;
    expect(seen).toEqual([{ value: ['light.ceiling_lights', 'light.kitchen_lights', 'sensor.cafe_temperature'] }]);
    expect(chips(el)).toHaveLength(3);
  });

  it('a chip removes its value on click, announces it, and moves focus to the next chip, else to the input', async () => {
    const el = await mount({ multiple: true, value: two });
    const seen = changes(el);
    chips(el)[0].click();
    await el.updateComplete;
    await el.updateComplete;
    expect(seen).toEqual([{ value: ['light.kitchen_lights'] }]);
    await frame(el);
    expect(live(el).textContent).toBe('Ceiling Lights removed');
    expect(live(el).getAttribute('aria-live')).toBe('polite');
    expect(el.shadowRoot.activeElement).toBe(chips(el)[0]);
    chips(el)[0].click();
    await el.updateComplete;
    await el.updateComplete;
    expect(seen).toEqual([{ value: ['light.kitchen_lights'] }, { value: undefined }]);
    await frame(el);
    expect(live(el).textContent).toBe('Kitchen Lights removed');
    expect(el.shadowRoot.activeElement).toBe(input(el));
    expect(list(el).hidden).toBe(true);
  });

  it('Backspace in the empty input removes the last chip, not while composing and not with text or a selection', async () => {
    const el = await mount({ multiple: true, value: two });
    const seen = changes(el);
    input(el).focus();
    expect(key(input(el), 'Backspace', { isComposing: true }).defaultPrevented).toBe(false);
    input(el).value = 'ki';
    input(el).setSelectionRange(0, 2);
    expect(key(input(el), 'Backspace').defaultPrevented).toBe(false);
    expect(seen).toEqual([]);
    input(el).value = '';
    expect(key(input(el), 'Backspace').defaultPrevented).toBe(true);
    await el.updateComplete;
    await el.updateComplete;
    expect(seen).toEqual([{ value: ['light.ceiling_lights'] }]);
    await frame(el);
    expect(live(el).textContent).toBe('Kitchen Lights removed');
    expect(el.shadowRoot.activeElement).toBe(input(el));
  });

  it('no key acts while the input is composing (IME)', async () => {
    const el = await mount();
    await openPanel(el);
    for (const k of ['ArrowDown', 'Enter', 'Home']) expect(key(input(el), k, { isComposing: true }).defaultPrevented).toBe(false);
    await el.updateComplete;
    expect(el.shadowRoot.querySelectorAll('.prow.on')).toHaveLength(0);
  });
});

describe('round 2 (RC1): live region, quiet refocus, re-placing', () => {
  it('a removal with the same text as the last one is announced again: the region empties, then gets the text in the next frame', async () => {
    const el = await mount({ hass: hassWith([...NAMES, ['light.ceiling_lights_2', 'Ceiling Lights']]), multiple: true, value: ['light.ceiling_lights', 'light.ceiling_lights_2'] });
    chips(el)[0].click();
    await el.updateComplete;
    await frame(el);
    expect(live(el).textContent).toBe('Ceiling Lights removed');
    chips(el)[0].click();
    await el.updateComplete;
    expect(live(el).textContent).toBe('');
    await frame(el);
    expect(live(el).textContent).toBe('Ceiling Lights removed');
  });

  it('Escape with focus on a chip while the panel is open closes it, focuses the input and does not reopen it', async () => {
    const el = await mount({ multiple: true, value: ['light.ceiling_lights'] });
    await openPanel(el);
    chips(el)[0].focus();
    await el.updateComplete;
    expect(list(el).hidden).toBe(false);
    const ev = key(chips(el)[0], 'Escape');
    await el.updateComplete;
    expect(ev.defaultPrevented).toBe(true);
    expect(el.shadowRoot.activeElement).toBe(input(el));
    expect(list(el).hidden).toBe(true);
  });

  it('a hass update keeps the open panel where it is and its scroll position: no re-placing', async () => {
    const el = await mount();
    await openPanel(el);
    const layout = vi.spyOn(el as unknown as { layoutPanel: () => void }, 'layoutPanel');
    list(el).scrollTop = 400;
    el.hass = { ...hass };
    await el.updateComplete;
    el.hass = { ...hass };
    await el.updateComplete;
    expect(layout).not.toHaveBeenCalled();
    expect(list(el).scrollTop).toBe(400);
    await type(el, 'ceil');
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it('places the open panel again when the chip count changes: the anchor height changed (RC1 round 2)', async () => {
    const el = await mount({ multiple: true, value: ['light.ceiling_lights', 'light.hall_ceiling'] });
    await openPanel(el);
    const layout = vi.spyOn(el as unknown as { layoutPanel: () => void }, 'layoutPanel');
    el.value = ['light.ceiling_lights'];
    await el.updateComplete;
    expect(layout).toHaveBeenCalledTimes(1);
    el.value = undefined;
    await el.updateComplete;
    expect(layout).toHaveBeenCalledTimes(2);
    expect(chips(el)).toHaveLength(0);
  });
});


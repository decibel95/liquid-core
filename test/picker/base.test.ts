// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editorStyles } from '../../src/editor';
import { LiquidPickerBase, PICKER_ELEMENTS } from '../../src/picker/index';

// The shape of LiquidPickerBase (plan 2.1.1, OD-1): the Escape keydown handler and the dialog cancel handler are
// prototype methods, bound once in the base constructor; the styles start with editorStyles. The behaviour is tested in
// escape.test.ts (C1). Core defines no element, so the test defines its own tags.
class TestPicker extends LiquidPickerBase {}
customElements.define('c0-test-picker', TestPicker);
const tags = new Map<typeof LiquidPickerBase, string>();
for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [string, typeof LiquidPickerBase][]) {
  const tag = `c0-test-${key}`;
  customElements.define(tag, class extends cls {});
  tags.set(cls, tag);
}

afterEach(() => vi.restoreAllMocks());

describe('LiquidPickerBase shape', () => {
  it('declares escapeKeydown and dialogCancel on the base prototype only; no picker class overrides them', () => {
    for (const name of ['escapeKeydown', 'dialogCancel']) {
      expect(Object.prototype.hasOwnProperty.call(LiquidPickerBase.prototype, name), name).toBe(true);
      for (const cls of Object.values(PICKER_ELEMENTS)) expect(Object.prototype.hasOwnProperty.call(cls.prototype, name), `${cls.name}.${name}`).toBe(false);
    }
  });

  it('binds both once in the constructor: the bound functions are own, stable and call the prototype method on the instance', () => {
    const key = vi.spyOn(LiquidPickerBase.prototype as unknown as { escapeKeydown: (e: KeyboardEvent) => void }, 'escapeKeydown');
    const cancel = vi.spyOn(LiquidPickerBase.prototype as unknown as { dialogCancel: (e: Event) => void }, 'dialogCancel');
    const el = document.createElement('c0-test-picker') as TestPicker;
    const bound = el as unknown as { onEscapeKeydown: (e: KeyboardEvent) => void; onDialogCancel: (e: Event) => void };
    expect(Object.prototype.hasOwnProperty.call(el, 'onEscapeKeydown')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(el, 'onDialogCancel')).toBe(true);
    const first = bound.onEscapeKeydown;
    expect(bound.onEscapeKeydown).toBe(first);
    const ev = new KeyboardEvent('keydown', { key: 'Escape' });
    first.call(undefined, ev);
    bound.onDialogCancel.call(undefined, new Event('cancel'));
    expect(key.mock.contexts[0]).toBe(el);
    expect(key.mock.calls[0][0]).toBe(ev);
    expect(cancel.mock.contexts[0]).toBe(el);
  });

  it('with no panel open the handlers do nothing: no stop, no prevent', () => {
    const el = document.createElement('c0-test-picker') as unknown as { onEscapeKeydown: (e: KeyboardEvent) => void; onDialogCancel: (e: Event) => void };
    const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const cancel = new Event('cancel', { cancelable: true });
    el.onEscapeKeydown(ev);
    el.onDialogCancel(cancel);
    expect([ev.defaultPrevented, cancel.defaultPrevented]).toEqual([false, false]);
  });

  it('every picker element takes editorStyles first in its styles', () => {
    for (const cls of [LiquidPickerBase, ...Object.values(PICKER_ELEMENTS)]) {
      const styles = (cls as unknown as { styles: unknown[] }).styles;
      expect(Array.isArray(styles) && styles[0], cls.name).toBe(editorStyles);
    }
  });

  it('has the properties of plan 2.1.1 with empty defaults', () => {
    const el = document.createElement('c0-test-picker') as TestPicker;
    expect([el.hass, el.t, el.value, el.label, el.hint, el.disabled]).toEqual([undefined, undefined, undefined, '', '', false]);
    for (const cls of [PICKER_ELEMENTS.entity, PICKER_ELEMENTS.area, PICKER_ELEMENTS.device, PICKER_ELEMENTS.label]) {
      const picker = document.createElement(tags.get(cls)!) as unknown as { multiple: boolean };
      expect(picker.multiple, cls.name).toBe(false);
    }
  });

  it('emitValue fires value-changed { value }, bubbling and composed', () => {
    const el = document.createElement('c0-test-picker') as TestPicker;
    const seen: CustomEvent[] = [];
    document.body.addEventListener('value-changed', (e) => seen.push(e as CustomEvent));
    document.body.append(el);
    (el as unknown as { emitValue: (v: string) => void }).emitValue('light.kitchen');
    el.remove();
    expect(seen.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([[{ value: 'light.kitchen' }, true, true]]);
  });
});

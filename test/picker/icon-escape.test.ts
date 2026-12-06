// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../src/i18n';
import { LiquidIconPicker } from '../../src/picker/index';

// The real LiquidIconPicker (plan 2.1.2, 2.2; C2) on C1's Escape mechanism (plan 2.1.1, GD7-13, OD-1), the first point
// where both meet. The two stand-ins for HA's edit dialog are the ones of escape.test.ts: a wrapper element whose
// shadow root holds `<dialog><slot></slot></dialog>` with the picker slotted in, and a plain light-DOM `<dialog>`.
// happy-dom leaves the assigned slot and everything above it out of composedPath(), so the slotted stand-in gives the
// keydown the path the DOM standard defines (see escape.test.ts); the picker code reads e.composedPath() unchanged.

class IconPicker extends LiquidIconPicker {}
class DialogWrapper extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<dialog><slot></slot></dialog>';
  }
}
customElements.define('cm1-icon-esc', IconPicker);
customElements.define('cm1-icon-esc-wrapper', DialogWrapper);

const { t: rawT } = createI18n([]);
const t = (key: string, vars?: Record<string, string | number>) => rawT({ language: 'en' }, key, vars);

function specPath(from: Node): EventTarget[] {
  const path: EventTarget[] = [];
  for (let n: Node | null = from; n; ) {
    path.push(n);
    const host: Element | null = n.parentElement;
    const slot: HTMLSlotElement | undefined = host?.shadowRoot ? [...host.shadowRoot.querySelectorAll('slot')].find((s) => s.assignedNodes().includes(n as ChildNode)) : undefined;
    n = slot ?? (n instanceof ShadowRoot ? n.host : n.parentNode);
  }
  path.push(window);
  return path;
}

type Picker = IconPicker & { updateComplete: Promise<boolean> };
interface Setup {
  picker: Picker;
  dialog: HTMLDialogElement;
  host?: HTMLElement;
  keydown(target: HTMLElement, init?: KeyboardEventInit): KeyboardEvent;
}

function build(picker: Picker, slotted: boolean): Promise<Setup> {
  picker.t = t;
  picker.label = 'Icon';
  picker.value = 'bulb';
  let dialog: HTMLDialogElement;
  let host: HTMLElement | undefined;
  if (slotted) {
    host = document.createElement('cm1-icon-esc-wrapper');
    host.append(picker);
    document.body.append(host);
    dialog = host.shadowRoot!.querySelector('dialog')!;
  } else {
    dialog = document.createElement('dialog');
    dialog.append(picker);
    document.body.append(dialog);
  }
  return picker.updateComplete.then(() => {
    dialog.showModal();
    const keydown = (target: HTMLElement, init: KeyboardEventInit = {}) => {
      const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true, ...init });
      if (slotted) {
        const path = specPath(target);
        Object.defineProperty(ev, 'composedPath', { value: () => path });
      }
      target.dispatchEvent(ev);
      return ev;
    };
    return { picker, dialog, host, keydown };
  });
}

const standIns: [string, boolean][] = [
  ['slotted into a shadow-root <dialog> of a wrapper element', true],
  ['a child of a plain light-DOM <dialog>', false],
];
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
const guardCalls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([type]) => type === 'cancel' || type === 'wa-hide');
const root = (p: Picker) => p.shadowRoot!;
const field = (p: Picker) => root(p).querySelector<HTMLInputElement>('.combo input[role="combobox"]')!;
const search = (p: Picker) => root(p).querySelector<HTMLInputElement>('.search input')!;
const cell = (p: Picker) => root(p).querySelector<HTMLButtonElement>('.cell')!;
const panelShown = (p: Picker) => root(p).querySelector('.ipanel:not([hidden])') !== null;

/** Open the panel from the field and move focus to the search input, as the user does. */
async function openFromField(p: Picker): Promise<void> {
  field(p).click();
  await p.updateComplete;
  search(p).focus();
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

for (const [name, slotted] of standIns) {
  describe(`icon picker Escape, ${name}`, () => {
    const sources: [string, (p: Picker) => HTMLElement][] = [
      ['the search input', search],
      ['a cell', cell],
      ['the field', field],
    ];
    for (const [where, pick] of sources) {
      it(`Escape on ${where} closes only the panel: stopped, prevented, focus on the field, nothing committed`, async () => {
        const s = await build(document.createElement('cm1-icon-esc') as Picker, slotted);
        await openFromField(s.picker);
        const changed = vi.fn();
        const outside = vi.fn();
        s.picker.addEventListener('value-changed', changed);
        document.addEventListener('keydown', outside);
        s.dialog.addEventListener('keydown', outside);
        const draft = field(s.picker);
        draft.value = 'half typed';
        draft.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        await s.picker.updateComplete;
        const ev = s.keydown(pick(s.picker));
        await s.picker.updateComplete;
        expect([ev.defaultPrevented, outside.mock.calls.length, panelShown(s.picker)]).toEqual([true, 0, false]);
        expect(root(s.picker).activeElement).toBe(field(s.picker));
        expect(changed).not.toHaveBeenCalled();
        expect(s.dialog.open).toBe(true);
      });
    }

    it('the cancel path: cancel on the dialog (and cancel plus wa-hide on the wrapper host) is prevented right after that Escape', async () => {
      const s = await build(document.createElement('cm1-icon-esc') as Picker, slotted);
      await openFromField(s.picker);
      const own = vi.fn();
      s.dialog.addEventListener('cancel', own);
      s.host?.addEventListener('wa-hide', own);
      const onDialog = vi.spyOn(s.dialog, 'addEventListener');
      const onHost = s.host ? vi.spyOn(s.host, 'addEventListener') : undefined;
      s.keydown(search(s.picker));
      const bound = (s.picker as unknown as { onDialogCancel: unknown }).onDialogCancel;
      const opts = { capture: true, once: true };
      expect(guardCalls(onDialog)).toEqual([['cancel', bound, opts]]);
      if (onHost) expect(guardCalls(onHost)).toEqual([['cancel', bound, opts], ['wa-hide', bound, opts]]);
      const cancel = new Event('cancel', { cancelable: true });
      s.dialog.dispatchEvent(cancel);
      expect([cancel.defaultPrevented, own.mock.calls.length]).toEqual([true, 0]);
      if (s.host) {
        const hide = new Event('wa-hide', { cancelable: true, bubbles: true, composed: true });
        s.host.dispatchEvent(hide);
        expect([hide.defaultPrevented, own.mock.calls.length]).toEqual([true, 0]);
      }
    });

    it('every listener is removed in the next task; then cancel and wa-hide pass and a second Escape reaches the dialog', async () => {
      const s = await build(document.createElement('cm1-icon-esc') as Picker, slotted);
      await openFromField(s.picker);
      const offDialog = vi.spyOn(s.dialog, 'removeEventListener');
      const offHost = s.host ? vi.spyOn(s.host, 'removeEventListener') : undefined;
      s.keydown(search(s.picker));
      expect(guardCalls(offDialog)).toEqual([]);
      await nextTask();
      const bound = (s.picker as unknown as { onDialogCancel: unknown }).onDialogCancel;
      expect(guardCalls(offDialog)).toEqual([['cancel', bound, { capture: true }]]);
      if (offHost) expect(guardCalls(offHost)).toEqual([['cancel', bound, { capture: true }], ['wa-hide', bound, { capture: true }]]);
      const own = vi.fn();
      s.dialog.addEventListener('cancel', own);
      const cancel = new Event('cancel', { cancelable: true });
      s.dialog.dispatchEvent(cancel);
      expect([cancel.defaultPrevented, own.mock.calls.length]).toEqual([false, 1]);
      if (s.host) {
        const hide = new Event('wa-hide', { cancelable: true, bubbles: true, composed: true });
        s.host.dispatchEvent(hide);
        expect(hide.defaultPrevented).toBe(false);
      }
      const outside = vi.fn();
      document.addEventListener('keydown', outside);
      const second = s.keydown(field(s.picker));
      expect([second.defaultPrevented, outside.mock.calls.length]).toEqual([false, 1]);
    });

    it('with the panel closed Escape is not stopped and nothing is attached', async () => {
      const s = await build(document.createElement('cm1-icon-esc') as Picker, slotted);
      const onDialog = vi.spyOn(s.dialog, 'addEventListener');
      const outside = vi.fn();
      document.addEventListener('keydown', outside);
      const ev = s.keydown(field(s.picker));
      expect([ev.defaultPrevented, outside.mock.calls.length]).toEqual([false, 1]);
      expect(guardCalls(onDialog)).toEqual([]);
    });
  });
}

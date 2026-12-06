// @vitest-environment happy-dom
import { html, type TemplateResult } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiquidPickerBase } from '../../src/picker/index';

// The LiquidPickerBase Escape mechanism (plan 2.1.1, GD7-13, OD-1) on two test subclasses: a combobox-like picker
// (focus stays on the field) and a focus-in panel like the icon picker (focus moves to a search input inside the
// panel), each inside two stand-ins for HA's edit dialog: a custom element whose shadow root holds
// `<dialog><slot></slot></dialog>` with the picker slotted in (HA 2026's `wa-dialog`, V0 (c)), and a plain light-DOM
// `<dialog>` with the picker as its child. The live proof in real browsers and in HA is H10's and RH7c's.
//
// happy-dom 21.0.4's Event.composedPath() steps from a slotted node straight to its light-DOM parent and leaves out the
// assigned slot and everything above it in the shadow tree (probed while writing this test: the path from a slotted
// picker reads INPUT, DIV, ShadowRoot, picker, wrapper, BODY, so the `<dialog>` is missing). Browsers put the slot,
// the `<dialog>` and the wrapper's shadow root in the path. For the slotted stand-in the test therefore gives the
// keydown the path the DOM standard defines (specPath below: a node's assigned slot first, then its parent, a shadow
// root's host); the picker code reads e.composedPath() unchanged. The light-DOM stand-in uses happy-dom's own path.

class ComboLike extends LiquidPickerBase {
  override render(): TemplateResult {
    return html`<div data-anchor @keydown=${this.onEscapeKeydown}><input data-field class="field" @focus=${() => this.openPanel()} /></div>
      <div data-panel class="ppanel" ?hidden=${!this.panelOpen} @keydown=${this.onEscapeKeydown}><div class="prow">row</div></div>`;
  }
  async show(): Promise<HTMLElement> {
    const field = this.renderRoot.querySelector<HTMLInputElement>('.field')!;
    field.focus();
    this.openPanel();
    await this.updateComplete;
    return field;
  }
  get isOpen(): boolean {
    return this.panelOpen;
  }
}

class FocusInPanel extends LiquidPickerBase {
  override render(): TemplateResult {
    return html`<div data-anchor @keydown=${this.onEscapeKeydown}><input data-field class="field" /></div>
      <div data-panel class="ppanel" role="dialog" ?hidden=${!this.panelOpen} @keydown=${this.onEscapeKeydown}>
        ${this.panelOpen ? html`<input class="search" />` : ''}
      </div>`;
  }
  async show(): Promise<HTMLElement> {
    this.openPanel();
    await this.updateComplete;
    const search = this.renderRoot.querySelector<HTMLInputElement>('.search')!;
    search.focus();
    return search;
  }
  get isOpen(): boolean {
    return this.panelOpen;
  }
}

class DialogWrapper extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<dialog><slot></slot></dialog>';
  }
}

customElements.define('c1-esc-combo', ComboLike);
customElements.define('c1-esc-panel', FocusInPanel);
customElements.define('c1-esc-wrapper', DialogWrapper);

type TestPicker = (ComboLike | FocusInPanel) & { shadowRoot: ShadowRoot };

/** The event path of the DOM standard for open shadow roots: assigned slot first, else parent; a shadow root's host. */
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

interface Setup {
  picker: TestPicker;
  dialog: HTMLDialogElement;
  /** The host of the shadow root the dialog sits in (the wrapper), when there is one. */
  host?: HTMLElement;
  /** Dispatch a keydown at `target` as the browser would route it. */
  keydown(target: HTMLElement, init?: KeyboardEventInit): KeyboardEvent;
}

const subclasses = [
  ['combobox-like (focus stays on the field)', 'c1-esc-combo'],
  ['focus-in panel (focus in a search input inside the panel)', 'c1-esc-panel'],
] as const;

const standIns: [string, (tag: string) => Promise<Setup>][] = [
  [
    'slotted into a shadow-root <dialog> of a wrapper element',
    async (tag) => {
      const host = document.createElement('c1-esc-wrapper');
      const picker = document.createElement(tag) as TestPicker;
      host.append(picker);
      document.body.append(host);
      await picker.updateComplete;
      const dialog = host.shadowRoot!.querySelector('dialog')!;
      dialog.showModal();
      const keydown = (target: HTMLElement, init: KeyboardEventInit = {}) => {
        const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true, ...init });
        const path = specPath(target);
        Object.defineProperty(ev, 'composedPath', { value: () => path });
        target.dispatchEvent(ev);
        return ev;
      };
      return { picker, dialog, host, keydown };
    },
  ],
  [
    'a child of a plain light-DOM <dialog>',
    async (tag) => {
      const dialog = document.createElement('dialog');
      const picker = document.createElement(tag) as TestPicker;
      dialog.append(picker);
      document.body.append(dialog);
      await picker.updateComplete;
      dialog.showModal();
      const keydown = (target: HTMLElement, init: KeyboardEventInit = {}) => {
        const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true, ...init });
        target.dispatchEvent(ev);
        return ev;
      };
      return { picker, dialog, keydown };
    },
  ],
];

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
const guardCalls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([type]) => type === 'cancel' || type === 'wa-hide');
const field = (p: TestPicker) => p.shadowRoot.querySelector<HTMLInputElement>('.field')!;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the specPath helper reaches the dialog through the slot (what browsers do)', () => {
  it('slot, dialog, wrapper shadow root and wrapper are in the path from the slotted picker', async () => {
    const { picker, dialog, host } = await standIns[0][1]('c1-esc-combo');
    const path = specPath(field(picker));
    const at = (n: EventTarget) => path.indexOf(n);
    expect(at(picker)).toBeGreaterThan(0);
    expect(at(host!.shadowRoot!.querySelector('slot')!)).toBe(at(picker) + 1);
    expect(at(dialog)).toBeGreaterThan(at(picker));
    expect(at(host!.shadowRoot!)).toBe(at(dialog) + 1);
    expect(at(host!)).toBe(at(dialog) + 2);
  });
});

for (const [subName, tag] of subclasses) {
  for (const [standName, setup] of standIns) {
    describe(`Escape: ${subName}, ${standName}`, () => {
      it('with the panel open: stopPropagation and preventDefault, the panel closes, focus returns to the field', async () => {
        const s = await setup(tag);
        const from = await s.picker.show();
        const outside = vi.fn();
        document.addEventListener('keydown', outside);
        s.dialog.addEventListener('keydown', outside);
        const ev = s.keydown(from);
        await s.picker.updateComplete;
        expect([ev.defaultPrevented, outside.mock.calls.length, s.picker.isOpen]).toEqual([true, 0, false]);
        expect(s.picker.shadowRoot.activeElement).toBe(field(s.picker));
      });

      it('attaches one-shot capture listeners for cancel on the dialog (and cancel plus wa-hide on its wrapper host) only at that Escape', async () => {
        const s = await setup(tag);
        const onDialog = vi.spyOn(s.dialog, 'addEventListener');
        const onHost = s.host ? vi.spyOn(s.host, 'addEventListener') : undefined;
        const from = await s.picker.show();
        expect(guardCalls(onDialog)).toEqual([]);
        expect(onHost ? guardCalls(onHost) : []).toEqual([]);
        s.keydown(from);
        const bound = (s.picker as unknown as { onDialogCancel: unknown }).onDialogCancel;
        const opts = { capture: true, once: true };
        expect(guardCalls(onDialog)).toEqual([['cancel', bound, opts]]);
        if (onHost) expect(guardCalls(onHost)).toEqual([['cancel', bound, opts], ['wa-hide', bound, opts]]);
      });

      it('while the one-shot flag is set, cancel on the dialog and wa-hide on the host are prevented and stop before the dialog own listener', async () => {
        const s = await setup(tag);
        const own = vi.fn();
        s.dialog.addEventListener('cancel', own);
        s.host?.addEventListener('wa-hide', own);
        s.keydown(await s.picker.show());
        const cancel = new Event('cancel', { cancelable: true });
        s.dialog.dispatchEvent(cancel);
        expect([cancel.defaultPrevented, own.mock.calls.length]).toEqual([true, 0]);
        if (s.host) {
          const hide = new Event('wa-hide', { cancelable: true, bubbles: true, composed: true });
          s.host.dispatchEvent(hide);
          expect([hide.defaultPrevented, own.mock.calls.length]).toEqual([true, 0]);
        }
      });

      it('removes every listener in the next task; after that cancel and wa-hide pass untouched', async () => {
        const s = await setup(tag);
        const offDialog = vi.spyOn(s.dialog, 'removeEventListener');
        const offHost = s.host ? vi.spyOn(s.host, 'removeEventListener') : undefined;
        s.keydown(await s.picker.show());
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
      });

      it('removes every listener on disconnect, before the next task', async () => {
        const s = await setup(tag);
        const offDialog = vi.spyOn(s.dialog, 'removeEventListener');
        s.keydown(await s.picker.show());
        s.picker.remove();
        expect(guardCalls(offDialog)).toHaveLength(1);
        const cancel = new Event('cancel', { cancelable: true });
        s.dialog.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(false);
      });

      it('with no panel open: nothing is stopped, nothing attached, the dialog sees the Escape', async () => {
        const s = await setup(tag);
        const onDialog = vi.spyOn(s.dialog, 'addEventListener');
        const onHost = s.host ? vi.spyOn(s.host, 'addEventListener') : undefined;
        const outside = vi.fn();
        document.addEventListener('keydown', outside);
        const ev = s.keydown(field(s.picker));
        expect([ev.defaultPrevented, outside.mock.calls.length]).toEqual([false, 1]);
        expect(guardCalls(onDialog)).toEqual([]);
        expect(onHost ? guardCalls(onHost) : []).toEqual([]);
        const cancel = new Event('cancel', { cancelable: true });
        s.dialog.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(false);
      });

      it('a second Escape after the panel closed reaches the dialog', async () => {
        const s = await setup(tag);
        s.keydown(await s.picker.show());
        await s.picker.updateComplete;
        const outside = vi.fn();
        document.addEventListener('keydown', outside);
        const second = s.keydown(field(s.picker));
        expect([second.defaultPrevented, outside.mock.calls.length]).toEqual([false, 1]);
      });

      it('Escape during IME composition is left alone: not stopped, the panel stays open, nothing attached', async () => {
        const s = await setup(tag);
        const onDialog = vi.spyOn(s.dialog, 'addEventListener');
        const from = await s.picker.show();
        const outside = vi.fn();
        document.addEventListener('keydown', outside);
        const ev = s.keydown(from, { isComposing: true });
        expect([ev.defaultPrevented, outside.mock.calls.length, s.picker.isOpen]).toEqual([false, 1, true]);
        expect(guardCalls(onDialog)).toEqual([]);
      });

      it('other keys pass; no window or document listener is ever added (OD-1)', async () => {
        const s = await setup(tag);
        const onWindow = vi.spyOn(window, 'addEventListener');
        const onDocument = vi.spyOn(document, 'addEventListener');
        const from = await s.picker.show();
        const other = s.keydown(from, { key: 'a' });
        expect([other.defaultPrevented, s.picker.isOpen]).toEqual([false, true]);
        s.keydown(from);
        await nextTask();
        expect(onWindow.mock.calls.filter(([type]) => String(type).startsWith('key'))).toEqual([]);
        expect(onDocument.mock.calls.filter(([type]) => String(type).startsWith('key'))).toEqual([]);
      });
    });
  }
}

describe('the bound handlers', () => {
  it('dialogCancel without an armed Escape does nothing', async () => {
    const s = await standIns[1][1]('c1-esc-combo');
    const cancel = new Event('cancel', { cancelable: true });
    (s.picker as unknown as { onDialogCancel: (e: Event) => void }).onDialogCancel(cancel);
    expect(cancel.defaultPrevented).toBe(false);
  });
});

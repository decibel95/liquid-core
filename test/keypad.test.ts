// @vitest-environment happy-dom
/// <reference types="vite/client" />
import { LitElement, html, nothing } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreT } from '../src/i18n';
import { KeypadController, keypadStyles, renderKeypad, type KeypadView } from '../src/keypad';
import { KEYPAD } from '../src/tokens';
import { cssRules } from './helpers/css-rules';
import keypadSource from '../src/keypad.ts?raw';

// The test defines its own tag: core never does. Codes are random per run (plan 2.15) and are never printed: every
// check on a code compares inside the test and reports only where it failed.
class TestKeypad extends LitElement {
  static override styles = [keypadStyles];
  sent: string[] = [];
  countAtSubmit: number[] = [];
  closed = 0;
  keypad = new KeypadController(this, {
    onSubmit: (code) => {
      this.sent.push(code);
      this.countAtSubmit.push(this.keypad.count);
    },
    onClose: () => this.closed++,
  });
  view: KeypadView = { submit: 'arm' };
  open = true;
  protected override render() {
    return html`<div class="g-dark">${this.open ? renderKeypad(this.keypad, this.view) : nothing}</div>`;
  }
}
customElements.define('test-keypad', TestKeypad);

class TestKeypadNoClose extends LitElement {
  keypad = new KeypadController(this, { onSubmit: () => undefined });
  protected override render() {
    return html`<div>${renderKeypad(this.keypad, { submit: 'disarm' })}</div>`;
  }
}
customElements.define('test-keypad-no-close', TestKeypadNoClose);

function randomCode(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => String(b % 10)).join('');
}

function stubPointer(isFine: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: fine)' ? isFine : false, media: q, addEventListener() {}, removeEventListener() {} }));
}

async function mount(view: Partial<KeypadView> = {}, tag = 'test-keypad') {
  const el = document.createElement(tag) as TestKeypad;
  if (tag === 'test-keypad') el.view = { submit: 'arm', ...view };
  document.body.append(el);
  await el.updateComplete;
  return el;
}
const $ = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const $$ = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll(sel)] as HTMLElement[];
const group = (el: Element) => $(el, '.lc-keypad');
const input = (el: Element) => $(el, '.lc-keypad-input') as HTMLInputElement;
const well = (el: Element) => $(el, '.lc-keypad-well');
const live = (el: Element) => $(el, '.lc-keypad-live');
const keys = (el: Element) => $$(el, '.lc-keypad-key') as HTMLButtonElement[];
const keyFor = (el: Element, label: string) => keys(el).find((b) => b.getAttribute('aria-label') === label)!;
const dots = (el: Element) => $$(el, '.lc-keypad-dot').length;

async function tap(el: TestKeypad, label: string) {
  keyFor(el, label).click();
  await el.updateComplete;
}
async function key(el: TestKeypad, k: string, target: Element = group(el)) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true });
  target.dispatchEvent(e);
  await el.updateComplete;
  return e;
}
/** Typed input as a browser fires it: the field holds the text, then an InputEvent of `inputType` (default insertText). */
async function type(el: TestKeypad, text: string, inputType = 'insertText') {
  const i = input(el);
  i.value = text;
  i.dispatchEvent(new InputEvent('input', { inputType, data: text, bubbles: true, composed: true }));
  await el.updateComplete;
}
/** The words of the count, from core i18n (the wording is C5's). */
const countText = (n: number) => coreT(null, 'core.keypad.count', { count: n });
async function paste(el: TestKeypad, text: string) {
  const e = new Event('paste', { bubbles: true, composed: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (kind: string) => (kind === 'text' ? text : '') } });
  input(el).dispatchEvent(e);
  await el.updateComplete;
  return e;
}

/** Every digit run of length 3 or more of the code (the full code included). */
function runs(code: string): string[] {
  const out = new Set<string>();
  for (let i = 0; i < code.length; i++) for (let j = i + 3; j <= code.length; j++) out.add(code.slice(i, j));
  return [...out];
}

/** Where a run of the code shows up in the card: the shadow DOM markup, any attribute, the hidden field, own properties. */
function leaks(el: TestKeypad, code: string, step: string): string[] {
  const parts = runs(code);
  const hit = (s: string | null | undefined) => !!s && parts.some((p) => s.includes(p));
  const out: string[] = [];
  // Lit's marker comments carry random digits of their own; styles carry the token numbers.
  const markup = el.shadowRoot!.innerHTML.replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
  if (hit(markup)) out.push(`innerHTML at ${step}`);
  // Each rendered text node on its own: the keypadStyles <style> text carries the token numbers, and the key labels
  // 1 to 9 sit side by side, so a joined textContent reads every digit in a row without any code in it.
  const walker = document.createTreeWalker(el.shadowRoot!, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentNode?.nodeName !== 'STYLE' && hit(n.nodeValue)) out.push(`text node at ${step}`);
  }
  for (const node of [el, ...el.shadowRoot!.querySelectorAll('*')]) {
    for (const a of node.attributes) if (hit(a.value)) out.push(`${node.tagName} ${a.name} at ${step}`);
  }
  if (input(el).value !== '') out.push(`input value not empty at ${step}`);
  for (const [name, value] of Object.entries(el)) if (typeof value === 'string' && hit(value)) out.push(`host property ${name} at ${step}`);
  if (hit(JSON.stringify(el.keypad)) || Object.getOwnPropertyNames(el.keypad).length) out.push(`controller own property at ${step}`);
  return out;
}

/** The markup with Lit's markers removed: a function of the digit count alone. */
const shape = (el: TestKeypad) => el.shadowRoot!.innerHTML.replace(/<!--[\s\S]*?-->/g, '');

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('layout (plan 2.1.6, P5-TOK-8 to 10)', () => {
  it('3 x 4 keys: 1 to 9, Clear code, 0, Arm; every key a button', async () => {
    const el = await mount();
    expect(keys(el).map((b) => b.getAttribute('aria-label'))).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear code', '0', 'Arm']);
    expect(keys(el).every((b) => b.tagName === 'BUTTON' && b.type === 'button')).toBe(true);
    expect(keys(el).slice(0, 9).map((b) => b.textContent!.trim())).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(keyFor(el, '0').textContent!.trim()).toBe('0');
  });

  it('the clear key is the close line icon in fg2', async () => {
    const el = await mount();
    const clear = keyFor(el, 'Clear code');
    expect(clear.classList.contains('lc-keypad-clear')).toBe(true);
    expect(clear.querySelector('path')!.getAttribute('d')).toBe('M6 6l12 12 M18 6L6 18');
    expect(clear.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(clear.querySelector('svg')!.getAttribute('fill')).toBe('none');
  });

  it('empty: the hint "Code", no dots, the submit slot hidden (it keeps its place), Clear disabled', async () => {
    const el = await mount();
    expect(well(el).textContent!.trim()).toBe('Code');
    expect(dots(el)).toBe(0);
    const submit = keyFor(el, 'Arm');
    expect([submit.hidden, submit.disabled, keyFor(el, 'Clear code').disabled]).toEqual([true, true, true]);
    expect(keys(el)).toHaveLength(12);
  });

  it('a digit shows one dot, the submit word key and enables Clear; Disarm follows the view', async () => {
    const el = await mount({ submit: 'disarm' });
    await tap(el, '7');
    expect(dots(el)).toBe(1);
    expect(well(el).querySelector('.lc-keypad-hint')).toBeNull();
    const submit = keyFor(el, 'Disarm');
    expect([submit.hidden, submit.disabled, submit.textContent!.trim()]).toEqual([false, false, 'Disarm']);
    expect(keyFor(el, 'Clear code').disabled).toBe(false);
  });

  it('at most 12 digits (KEYPAD.maxDots): keys, keyboard, field input and paste all stop at 12', async () => {
    const el = await mount();
    for (const ch of randomCode(15)) await tap(el, ch);
    expect([el.keypad.count, dots(el)]).toEqual([KEYPAD.maxDots, 12]);
    el.keypad.clear();
    for (const ch of randomCode(14)) await key(el, ch);
    expect(el.keypad.count).toBe(12);
    el.keypad.clear();
    await type(el, randomCode(20));
    expect([el.keypad.count, input(el).value === '']).toEqual([12, true]);
    el.keypad.clear();
    await paste(el, randomCode(16));
    expect(el.keypad.count).toBe(12);
  });

  it('unavailable: every key and the field disabled, keyboard and field input ignored', async () => {
    const el = await mount({ available: false });
    expect(keys(el).every((b) => b.disabled)).toBe(true);
    expect(input(el).disabled).toBe(true);
    await key(el, '4');
    await type(el, '55');
    expect(el.keypad.count).toBe(0);
  });
});

describe('keys and hardware keyboard (GD8, GD9)', () => {
  it('digit keys append, Clear empties', async () => {
    const el = await mount();
    await tap(el, '1');
    await tap(el, '0');
    expect(el.keypad.count).toBe(2);
    await tap(el, 'Clear code');
    expect([el.keypad.count, dots(el)]).toEqual([0, 0]);
  });

  it('keyboard digits append and are not typed into any field; other keys and modified keys are ignored', async () => {
    const el = await mount();
    const e = await key(el, '3');
    expect([el.keypad.count, e.defaultPrevented]).toEqual([1, true]);
    expect((await key(el, 'a')).defaultPrevented).toBe(false);
    group(el).dispatchEvent(new KeyboardEvent('keydown', { key: '5', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(el.keypad.count).toBe(1);
  });

  it('Backspace deletes one digit (GD8)', async () => {
    const el = await mount();
    for (const ch of randomCode(3)) await key(el, ch);
    const e = await key(el, 'Backspace');
    expect([el.keypad.count, dots(el), e.defaultPrevented]).toEqual([2, 2, true]);
    await key(el, 'Backspace');
    await key(el, 'Backspace');
    await key(el, 'Backspace');
    expect(el.keypad.count).toBe(0);
  });

  it('Escape clears, a second Escape closes via onClose; both stay inside the keypad (GD9)', async () => {
    const el = await mount();
    for (const ch of randomCode(4)) await key(el, ch);
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    const first = await key(el, 'Escape');
    expect([el.keypad.count, el.closed, first.defaultPrevented]).toEqual([0, 0, true]);
    const second = await key(el, 'Escape');
    expect([el.closed, second.defaultPrevented, el.sent.length]).toEqual([1, true, 0]);
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outside);
  });

  it('handled digits, Backspace and Enter stay inside the keypad; unhandled keys reach the page', async () => {
    const el = await mount();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    await key(el, '1');
    await key(el, 'Backspace');
    await key(el, '2');
    await key(el, 'Enter');
    expect(outside).not.toHaveBeenCalled();
    await key(el, 'a');
    expect(outside).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', outside);
  });

  it('Escape on an empty keypad without onClose is left to the page', async () => {
    const el = await mount({}, 'test-keypad-no-close');
    expect((await key(el, 'Escape')).defaultPrevented).toBe(false);
  });

  it('Enter submits the code; the controller is empty inside the callback (same tick)', async () => {
    const el = await mount();
    const code = randomCode(6);
    for (const ch of code) await key(el, ch);
    const e = await key(el, 'Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(el.sent.length).toBe(1);
    expect(el.sent[0] === code).toBe(true);
    expect(el.countAtSubmit).toEqual([0]);
    expect([el.keypad.count, dots(el), keyFor(el, 'Arm').hidden]).toEqual([0, 0, true]);
  });

  it('Enter without a digit sends nothing', async () => {
    const el = await mount();
    await key(el, 'Enter');
    el.keypad.submit();
    expect(el.sent).toEqual([]);
  });

  it('Enter on a focused key is that key (native button), not a submit', async () => {
    const el = await mount();
    await key(el, '2');
    const e = await key(el, 'Enter', keyFor(el, '5'));
    expect([e.defaultPrevented, el.sent.length, el.keypad.count]).toEqual([false, 0, 1]);
  });

  it('the submit key sends the code and clears', async () => {
    const el = await mount();
    const code = randomCode(5);
    for (const ch of code) await tap(el, ch);
    await tap(el, 'Arm');
    expect(el.sent.length === 1 && el.sent[0] === code).toBe(true);
    expect(el.keypad.count).toBe(0);
  });
});

describe('clearing (plan 2.15, P5-CHO-24, GD11)', () => {
  it('30 s without a key press clears; every key restarts the timer', async () => {
    vi.useFakeTimers();
    const el = await mount();
    await key(el, '1');
    vi.advanceTimersByTime(KEYPAD.idleMs - 1);
    expect(el.keypad.count).toBe(1);
    await key(el, '2');
    vi.advanceTimersByTime(KEYPAD.idleMs - 1);
    expect(el.keypad.count).toBe(2);
    await key(el, 'Backspace');
    vi.advanceTimersByTime(KEYPAD.idleMs - 1);
    expect(el.keypad.count).toBe(1);
    vi.advanceTimersByTime(1);
    await el.updateComplete;
    expect([el.keypad.count, dots(el), well(el).textContent!.trim()]).toEqual([0, 0, 'Code']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an empty code runs no timer', async () => {
    vi.useFakeTimers();
    const el = await mount();
    await key(el, '1');
    expect(vi.getTimerCount()).toBe(1);
    await key(el, 'Backspace');
    expect(vi.getTimerCount()).toBe(0);
    await tap(el, '4');
    await tap(el, 'Clear code');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('disconnect clears the code and the timer', async () => {
    vi.useFakeTimers();
    const el = await mount();
    for (const ch of randomCode(4)) await key(el, ch);
    el.remove();
    expect(el.keypad.count).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    document.body.append(el);
    await el.updateComplete;
    expect(dots(el)).toBe(0);
  });

  it('fail() clears the dots, the keypad stays open and nothing closes (GD11)', async () => {
    const el = await mount();
    for (const ch of randomCode(4)) await tap(el, ch);
    el.keypad.fail();
    await el.updateComplete;
    expect([el.keypad.count, dots(el), el.closed]).toEqual([0, 0, 0]);
    expect(group(el)).not.toBeNull();
    await tap(el, '9');
    expect(el.keypad.count).toBe(1);
  });

  it('clear() from the card (a state change) empties the code', async () => {
    const el = await mount();
    await tap(el, '3');
    el.keypad.clear();
    await el.updateComplete;
    expect([el.keypad.count, dots(el)]).toEqual([0, 0]);
  });
});

describe('the code never reaches the DOM (plan 2.15)', () => {
  it('no run of a random code in innerHTML, text, any attribute or property, and the field is empty, at every step', async () => {
    const el = await mount();
    const code = randomCode(8 + (crypto.getRandomValues(new Uint8Array(1))[0] % 5));
    const found: string[] = [...leaks(el, code, 'open')];
    // Enter the code by every route in turn: key taps, keyboard, the field's input event, paste.
    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      if (i % 4 === 0) await tap(el, ch);
      else if (i % 4 === 1) await key(el, ch, input(el));
      else if (i % 4 === 2) await type(el, ch);
      else await paste(el, ch);
      found.push(...leaks(el, code, `digit ${i + 1}`));
    }
    expect(el.keypad.count).toBe(code.length);
    await key(el, 'Backspace');
    found.push(...leaks(el, code, 'Backspace'));
    await key(el, code[code.length - 1]);
    await key(el, 'Enter');
    found.push(...leaks(el, code, 'after send'));
    expect(found).toEqual([]);
    expect(el.sent.length === 1 && el.sent[0] === code).toBe(true);
  });

  it('the markup is a function of the count alone: two different codes of one length render the same', async () => {
    const a = await mount();
    const b = await mount();
    let codeA = randomCode(KEYPAD.maxDots);
    let codeB = randomCode(KEYPAD.maxDots);
    while (codeB === codeA) codeB = randomCode(KEYPAD.maxDots);
    for (let i = 0; i < codeA.length; i++) {
      await tap(a, codeA[i]);
      await key(b, codeB[i]);
      expect(shape(a) === shape(b)).toBe(true);
    }
    codeA = codeB = '';
  });

  it('the hidden field is password, numeric, one-time-code, out of the tab order, labelled "Code"', async () => {
    const el = await mount();
    const i = input(el);
    expect([i.type, i.getAttribute('inputmode'), i.getAttribute('autocomplete'), i.getAttribute('tabindex'), i.getAttribute('aria-label')]).toEqual(['password', 'numeric', 'one-time-code', '-1', 'Code']);
  });

  it('input event: digits move into the keypad, non-digits are dropped, the value is emptied', async () => {
    const el = await mount();
    await type(el, 'a1-2 b3');
    expect([el.keypad.count, input(el).value === '']).toEqual([3, true]);
  });

  it('only typed input counts: a replacement, autofill or plain input event is ignored, the field is emptied anyway', async () => {
    const el = await mount();
    await type(el, randomCode(4), 'insertReplacementText');
    expect([el.keypad.count, input(el).value === '']).toEqual([0, true]);
    await type(el, randomCode(4), 'insertFromPaste');
    expect([el.keypad.count, input(el).value === '']).toEqual([0, true]);
    input(el).value = randomCode(4);
    input(el).dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await el.updateComplete;
    expect([el.keypad.count, input(el).value === '']).toEqual([0, true]);
    await type(el, '7', 'insertCompositionText');
    expect(el.keypad.count).toBe(1);
  });

  it('the hidden field opts out of password managers: no name, no id', async () => {
    const el = await mount();
    const i = input(el);
    expect([i.hasAttribute('data-1p-ignore'), i.getAttribute('data-lpignore'), i.hasAttribute('data-bwignore'), i.getAttribute('data-form-type')]).toEqual([true, 'true', true, 'other']);
    expect([i.hasAttribute('name'), i.hasAttribute('id')]).toEqual([false, false]);
  });

  it('paste is filtered to digits and never lands in the field', async () => {
    const el = await mount();
    const e = await paste(el, ' 12-34x ');
    expect([e.defaultPrevented, el.keypad.count, input(el).value === '']).toEqual([true, 4, true]);
    await paste(el, 'no digits');
    expect(el.keypad.count).toBe(4);
  });

  it('src/keypad.ts has no console output', () => {
    const text = keypadSource;
    expect(text.length).toBeGreaterThan(1000);
    expect(text.includes('console.')).toBe(false);
  });
});

describe('aria (plan 2.16)', () => {
  it('group "Code", the well role img with the count only', async () => {
    const el = await mount();
    expect([group(el).getAttribute('role'), group(el).getAttribute('aria-label')]).toEqual(['group', 'Code']);
    expect([well(el).getAttribute('role'), well(el).getAttribute('aria-label')]).toEqual(['img', countText(0)]);
    for (const ch of randomCode(3)) await tap(el, ch);
    expect(well(el).getAttribute('aria-label')).toBe(countText(3));
  });

  it('a polite live region: silent when the keypad opens, then the count on every change, never digits', async () => {
    const el = await mount();
    const region = live(el);
    expect([region.getAttribute('role'), region.getAttribute('aria-live'), region.getAttribute('aria-atomic')]).toEqual(['status', 'polite', 'true']);
    expect(region.textContent!.trim()).toBe('');
    const heard: string[] = [];
    for (const ch of randomCode(4)) {
      await tap(el, ch);
      heard.push(live(el).textContent!.trim());
    }
    await key(el, 'Backspace');
    heard.push(live(el).textContent!.trim());
    await key(el, 'Escape');
    heard.push(live(el).textContent!.trim());
    expect(heard).toEqual([1, 2, 3, 4, 3, 0].map(countText));
    expect(heard.every((h) => /^\D*\d{1,2}\D*$/.test(h))).toBe(true);
  });

  it('a closed and reopened keypad, or a reconnected host, starts silent (no stale count)', async () => {
    const el = await mount();
    await tap(el, '1');
    expect(live(el).textContent!.trim()).toBe(countText(1));
    el.keypad.clear();
    el.open = false;
    el.requestUpdate();
    await el.updateComplete;
    el.open = true;
    el.requestUpdate();
    await el.updateComplete;
    expect(live(el).textContent!.trim()).toBe('');
    await tap(el, '2');
    expect(live(el).textContent!.trim()).toBe(countText(1));
    el.remove();
    document.body.append(el);
    await el.updateComplete;
    expect([el.keypad.count, live(el).textContent!.trim()]).toEqual([0, '']);
  });

  it('the second Escape (close) resets the live region', async () => {
    const el = await mount();
    await tap(el, '1');
    await key(el, 'Escape');
    expect(live(el).textContent!.trim()).toBe(countText(0));
    await key(el, 'Escape');
    expect([el.closed, live(el).textContent!.trim()]).toEqual([1, '']);
  });

  it('a product i18n overrides the core words', async () => {
    const el = await mount({ submit: 'disarm', i18n: { t: (_h, k, v) => `${k}${v?.count ?? ''}` } });
    await tap(el, 'core.keypad.disarm');
    expect(keys(el).map((b) => b.getAttribute('aria-label')).slice(9)).toEqual(['core.keypad.clear', '0', 'core.keypad.disarm']);
    expect([group(el).getAttribute('aria-label'), well(el).getAttribute('aria-label')]).toEqual(['core.keypad.label', 'core.keypad.count0']);
  });
});

describe('focus (prototype: fine pointers only)', () => {
  it('fine pointer: the hidden field takes focus when the keypad opens', async () => {
    stubPointer(true);
    const el = await mount();
    expect(el.shadowRoot!.activeElement).toBe(input(el));
  });

  it('fine pointer: a host reconnect does not take focus again; a reopened keypad does', async () => {
    stubPointer(true);
    const el = await mount();
    const first = input(el);
    first.blur();
    el.remove();
    document.body.append(el);
    await el.updateComplete;
    await Promise.resolve();
    expect([input(el) === first, el.shadowRoot!.activeElement]).toEqual([true, null]);
    el.open = false;
    el.requestUpdate();
    await el.updateComplete;
    el.open = true;
    el.requestUpdate();
    await el.updateComplete;
    await Promise.resolve();
    expect(input(el) === first).toBe(false);
    expect(el.shadowRoot!.activeElement).toBe(input(el));
  });

  it('coarse pointer: focus stays put, so a phone keyboard never covers the keys', async () => {
    stubPointer(false);
    const el = await mount();
    expect(el.shadowRoot!.activeElement).toBeNull();
  });

  it('Clear with focus moves focus to the field (fine) or the group (coarse), so keys keep working', async () => {
    stubPointer(true);
    const fine = await mount();
    await tap(fine, '1');
    keyFor(fine, 'Clear code').focus();
    await tap(fine, 'Clear code');
    expect(fine.shadowRoot!.activeElement).toBe(input(fine));
    stubPointer(false);
    const coarse = await mount();
    await tap(coarse, '1');
    keyFor(coarse, 'Arm').focus();
    await tap(coarse, 'Arm');
    expect(coarse.shadowRoot!.activeElement).toBe(group(coarse));
  });
});

describe('keypadStyles (P5-TOK-8 to 10, GD16, P5-CON-4)', () => {
  const rules = cssRules(keypadStyles.cssText);

  it('keys 56 round, gap 12; digits 24 / 300 / -0.03em tabular; submit 13 / 600', () => {
    expect(rules.get('.lc-keypad-keys')).toEqual(['direction: ltr', 'display: grid', 'grid-template-columns: repeat(3, 56px)', 'gap: 12px', 'justify-content: center']);
    const k = rules.get('.lc-keypad-key')!;
    for (const d of ['width: 56px', 'height: 56px', 'border-radius: 50%', 'font-size: 24px', 'font-weight: 300', 'letter-spacing: -0.03em', "font-feature-settings: 'tnum' 1"]) expect(k).toContain(d);
    expect(rules.get('.lc-keypad-submit')).toEqual(expect.arrayContaining(['font-size: 13px', 'font-weight: 600']));
  });

  it('pressed key: --lc-btn-on and its edge with the press spring', () => {
    expect(rules.get('.lc-keypad-key:active:not(:disabled)')).toEqual(['transform: scale(0.93)']);
    expect(rules.get('.lc-keypad-key:active:not(:disabled):not(.lc-keypad-submit)')).toEqual(['background: var(--lc-btn-on)', 'border-color: var(--lc-btn-on-edge)']);
    expect(rules.get('.lc-keypad-key')).toContain('transition: transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1), background-color 0.5s ease, border-color 0.5s ease');
  });

  it('the well 44 / 22 on the track with dots 10 gap 10; the empty submit slot keeps its place', () => {
    expect(rules.get('.lc-keypad-well')).toEqual(expect.arrayContaining(['height: 44px', 'border-radius: 22px', 'background: var(--lc-track)', 'border: 1px solid var(--lc-btn-edge)']));
    expect(rules.get('.lc-keypad-well')).toEqual(expect.arrayContaining(['--_fit: calc((100% - 20px) / (2 * var(--lc-keypad-n, 1) - 1))', 'gap: min(10px, var(--_fit))']));
    expect(rules.get('.lc-keypad-dot')).toEqual(['flex: none', 'width: min(10px, var(--_fit))', 'aspect-ratio: 1', 'border-radius: 50%', 'background: var(--lc-fg)']);
    expect(rules.get('.lc-keypad-submit[hidden]')).toEqual(['display: flex', 'visibility: hidden']);
  });

  it('dot fit: always inside an inset of KEYPAD.dotGap per side, capped at 10 / 10 (exact from 252 px with 12 dots)', () => {
    expect(rules.has('@container lc-keypad (width < 232px) | .lc-keypad-well')).toBe(false);
    const inset = (well: number, n: number) => {
      const content = well - 2;
      const fit = (content - 2 * KEYPAD.dotGap) / (2 * n - 1);
      const dot = Math.min(KEYPAD.dot, fit);
      const gap = Math.min(KEYPAD.dotGap, fit);
      return { dot, gap, ends: (content - n * dot - (n - 1) * gap) / 2 };
    };
    // 12 dots: full size from 252 (230 + 2 x 10 inset + 2 edges); just below, the ends still keep 10 px.
    expect(inset(252, 12)).toEqual({ dot: 10, gap: 10, ends: 10 });
    expect(inset(240, 12).ends).toBeCloseTo(10, 9);
    expect(inset(240, 12).dot).toBeLessThan(10);
    // Few dots in a narrow well stay 10 / 10.
    expect([inset(148, 4).dot, inset(148, 4).gap]).toEqual([10, 10]);
    // The 148 px well of GD16 with 12 dots: content 146, fit (146 - 20) / 23; the row is centred, so each end keeps 10 px.
    const content = 148 - 2;
    const fit = Math.min(KEYPAD.dot, (content - 2 * KEYPAD.dotGap) / (2 * 12 - 1));
    const row = 12 * fit + 11 * Math.min(KEYPAD.dotGap, fit);
    expect(fit).toBeLessThan(KEYPAD.dot);
    expect((content - row) / 2).toBeCloseTo(KEYPAD.dotGap, 9);
  });

  it('the well carries the count (never the code) for the fit, only while digits exist', async () => {
    const el = await mount();
    expect(well(el).hasAttribute('style')).toBe(false);
    for (const ch of randomCode(12)) await tap(el, ch);
    expect(well(el).getAttribute('style')).toBe('--lc-keypad-n: 12');
  });

  it('narrow fallback: below 192 px of available width the keys are 44 round with gap 8 (GD16)', () => {
    expect(rules.get('.lc-keypad')).toContain('container: lc-keypad / inline-size');
    expect(rules.get('@container lc-keypad (width < 192px) | .lc-keypad-keys')).toEqual(['grid-template-columns: repeat(3, 44px)', 'gap: 8px']);
    expect(rules.get('@container lc-keypad (width < 192px) | .lc-keypad-key')).toEqual(['width: 44px', 'height: 44px']);
  });

  it('the submit tint is the neutral at TINT.power with the TINT.tileEdge edge on each glass (no new colour)', () => {
    expect(rules.get('.g-dark .lc-keypad-submit')).toEqual(['background: rgba(213, 220, 230, 0.28)', 'border-color: rgba(213, 220, 230, 0.45)']);
    expect(rules.get('.g-light .lc-keypad-submit')).toEqual(['background: rgba(100, 116, 139, 0.28)', 'border-color: rgba(100, 116, 139, 0.45)']);
  });
});

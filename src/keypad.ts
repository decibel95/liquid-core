import { css, html, nothing, svg, unsafeCSS, type CSSResult, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import { ref } from 'lit/directives/ref.js';
import { coreT, type I18n, type I18nHass } from './i18n';
import { ICONS } from './icons';
import { PALETTE, TINT, rgba, tone } from './palette';
import { DISABLED_OPACITY, FOCUS, KEYPAD } from './tokens';

/**
 * The keypad component (plan 2.1.6; P5-TOK-8 to 12, P5-CHO-24, GD8, GD9, GD11, GD16), one spec for the alarm card's
 * `code_format: number`. Sizes are KEYPAD in tokens.ts. The code lives in one private string of the controller, never
 * in a reactive property, an attribute or rendered text; the only rendered value is its length. A hidden
 * `input type="password" inputmode="numeric" autocomplete="one-time-code"` takes hardware and phone input and is
 * emptied on every `input` event. Cleared on Clear, Escape, submit, KEYPAD.idleMs without a key press,
 * `hostDisconnected` and clear() from the card.
 */

/** The card's side of the keypad. */
export interface KeypadCallbacks {
  /** The entered code; the field is cleared in the same tick, the callback keeps its own local copy for the call. */
  onSubmit: (code: string) => void;
  /** A second Escape on an empty keypad (GD9): the card closes the keypad. */
  onClose?: () => void;
}

/** What renderKeypad() draws. */
export interface KeypadView {
  /** The word of the submit key (Arm or Disarm); the key shows only while a digit exists. */
  submit: 'arm' | 'disarm';
  /** False draws the keys disabled. Default true. */
  available?: boolean;
  /** For localized labels. */
  hass?: I18nHass;
  /** The product's i18n, so product overrides of `core.*` strings apply. Default: core strings only. */
  i18n?: Pick<I18n, 't'>;
}

/** The DOM side of one controller: never the code, only the hidden field, the handlers and the view flags. */
interface Dom {
  input?: HTMLInputElement;
  available: boolean;
  /** False until the count first changes, so the live region says nothing when the keypad opens; reset on close. */
  spoken: boolean;
  keys: Record<string, (e: Event) => void>;
  onKeydown: (e: KeyboardEvent) => void;
  onInput: (e: Event) => void;
  onPaste: (e: ClipboardEvent) => void;
  onInputRef: (el: Element | undefined) => void;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
const FINE = '(pointer: fine)';
const doms = new WeakMap<KeypadController, Dom>();
/** Hidden fields that took focus once: a host reconnect keeps the same field and does not take focus again. */
const focusedOnce = new WeakSet<HTMLInputElement>();
/** The only input types that carry typed digits; a replacement, autofill or plain `input` event is ignored. */
const TYPED = new Set(['insertText', 'insertCompositionText']);
/** A passive no-op: iOS Safari applies `:active` (the pressed key) only when a touch listener exists. */
const touchNoop = { handleEvent: () => undefined, passive: true };

const fine = (): boolean => typeof matchMedia === 'function' && matchMedia(FINE).matches;

/** Moves the digits of a field value or a paste into the controller (non-digits dropped, at most KEYPAD.maxDots). */
function take(c: KeypadController, text: string): void {
  for (const ch of text.replace(/\D/g, '')) {
    if (c.count >= KEYPAD.maxDots) break;
    c.press(ch);
  }
}

/**
 * Clear and submit disable or hide themselves once the code is empty; when such a key had focus, focus moves to the
 * hidden field (fine pointers) or the group, so hardware keys keep reaching the keypad.
 */
function keepFocus(c: KeypadController, e: Event): void {
  const key = e.currentTarget as HTMLElement | null;
  const root = key?.getRootNode() as Document | ShadowRoot | undefined;
  if (!key || root?.activeElement !== key) return;
  const input = doms.get(c)?.input;
  if (input && fine()) input.focus({ preventScroll: true });
  else (key.closest('.lc-keypad') as HTMLElement | null)?.focus({ preventScroll: true });
}

function dom(c: KeypadController): Dom {
  const known = doms.get(c);
  if (known) return known;
  const keys: Record<string, (e: Event) => void> = {};
  for (const digit of DIGITS) keys[digit] = () => c.press(digit);
  keys.clear = (e) => {
    keepFocus(c, e);
    c.clear();
  };
  keys.submit = (e) => {
    keepFocus(c, e);
    c.submit();
  };
  const d: Dom = {
    available: true,
    spoken: false,
    keys,
    onKeydown: (e) => {
      if (d.available) c.keydown(e);
    },
    onInput: (e) => {
      const el = e.target as HTMLInputElement;
      const text = el.value;
      // Always emptied; text is accepted only from typing (RC3s: no autofill or replacement text).
      el.value = '';
      const typed = typeof InputEvent !== 'undefined' && e instanceof InputEvent && TYPED.has(e.inputType);
      if (d.available && typed) take(c, text);
    },
    onPaste: (e) => {
      e.preventDefault();
      if (d.available) take(c, e.clipboardData?.getData('text') ?? '');
    },
    onInputRef: (el) => {
      const input = el as HTMLInputElement | undefined;
      // Only when this field first opens; on the first render it is still in Lit's template fragment, so focus once it
      // is in the document.
      if (input && !focusedOnce.has(input) && fine()) {
        focusedOnce.add(input);
        queueMicrotask(() => input.isConnected && input.focus({ preventScroll: true }));
      }
      // Undefined: the keypad closed (its template left the DOM) or the host disconnected; a reopened keypad starts silent.
      if (!input) d.spoken = false;
      d.input = input;
    },
  };
  doms.set(c, d);
  return d;
}

/** Input and state of one keypad. Create it in the card's constructor: `keypad = new KeypadController(this, { onSubmit })`. */
export class KeypadController implements ReactiveController {
  /** The only place the code lives. */
  #code = '';
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #host: ReactiveControllerHost;
  readonly #callbacks: KeypadCallbacks;

  constructor(host: ReactiveControllerHost, callbacks: KeypadCallbacks) {
    this.#host = host;
    this.#callbacks = callbacks;
    host.addController(this);
  }

  /** The number of digits entered: the only value of the code that is ever rendered. */
  get count(): number {
    return this.#code.length;
  }

  /** Append one digit `0` to `9` (at most KEYPAD.maxDots); restarts the idle timer. */
  press(digit: string): void {
    if (!/^[0-9]$/.test(digit)) return;
    this.#set(this.#code.length < KEYPAD.maxDots ? this.#code + digit : this.#code);
  }

  /** Delete the last digit (GD8). */
  backspace(): void {
    this.#set(this.#code.slice(0, -1));
  }

  /** Empty the code (Clear, Escape, a state change seen by the card). */
  clear(): void {
    this.#set('');
  }

  /** Hand the code to `onSubmit` and empty it in the same tick; nothing happens without a digit. */
  submit(): void {
    const code = this.#code;
    if (!code) return;
    this.#set('');
    this.#callbacks.onSubmit(code);
  }

  /** A wrong code (GD11): the dots are cleared, the keypad stays open. */
  fail(): void {
    this.#set('');
  }

  /** Hardware keys: digits, Backspace, Enter submits, Escape clears and a second Escape calls `onClose` (GD8, GD9). */
  keydown(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) this.press(k);
    else if (k === 'Backspace') this.backspace();
    else if (k === 'Enter') {
      // Enter on a focused key presses that key (native button behaviour); anywhere else it submits.
      if ((e.composedPath?.()[0] ?? e.target) instanceof HTMLButtonElement) return;
      this.submit();
    } else if (k === 'Escape') {
      if (this.#code) this.clear();
      else if (this.#callbacks.onClose) {
        const d = doms.get(this);
        if (d) d.spoken = false;
        this.#host.requestUpdate();
        this.#callbacks.onClose();
      } else return;
    } else return;
    // Handled here, so a surrounding dialog or page shortcut does not also act on the same press.
    e.preventDefault();
    e.stopPropagation();
  }

  hostDisconnected(): void {
    this.#set('');
    const d = doms.get(this);
    if (d) d.spoken = false;
  }

  /** The one writer of the code: restarts or stops the idle timer, empties the hidden field, redraws on a change. */
  #set(code: string): void {
    const changed = code !== this.#code;
    this.#code = code;
    clearTimeout(this.#timer);
    // P5-CHO-24: KEYPAD.idleMs without a key press clears the code; every key restarts it, an empty code stops it.
    this.#timer = code ? setTimeout(() => this.clear(), KEYPAD.idleMs) : undefined;
    const d = doms.get(this);
    if (d?.input) d.input.value = '';
    if (!changed) return;
    if (d) d.spoken = true;
    this.#host.requestUpdate();
  }
}

/**
 * The 3 x 4 keypad: keys 1 to 9, clear (ICONS.close), 0 and the submit word key; the well with dots only (no
 * placeholders) and the hint "Code" when empty; the hidden input. aria: a `role="group"` labelled "Code", each key a
 * `<button>`, the well `role="img"` labelled with the core.keypad.count words and a polite live region with the count.
 */
export function renderKeypad(c: KeypadController, view: KeypadView): TemplateResult {
  const d = dom(c);
  const t = view.i18n?.t ?? coreT;
  const off = view.available === false;
  d.available = !off;
  const n = c.count;
  const label = t(view.hass, 'core.keypad.label');
  const count = t(view.hass, 'core.keypad.count', { count: n });
  const word = t(view.hass, view.submit === 'arm' ? 'core.keypad.arm' : 'core.keypad.disarm');
  const digit = (k: string) => html`<button type="button" class="lc-keypad-key" aria-label=${k} ?disabled=${off} @click=${d.keys[k]}>${k}</button>`;
  return html`<div class="lc-keypad" role="group" aria-label=${label} tabindex="-1" @keydown=${d.onKeydown} @touchstart=${touchNoop}>
    <input
      class="lc-keypad-input"
      type="password"
      inputmode="numeric"
      autocomplete="one-time-code"
      tabindex="-1"
      aria-label=${label}
      data-1p-ignore
      data-lpignore="true"
      data-bwignore
      data-form-type="other"
      ?disabled=${off}
      @input=${d.onInput}
      @paste=${d.onPaste}
      ${ref(d.onInputRef)}
    />
    <div class="lc-keypad-well" role="img" aria-label=${count} style=${n ? `--lc-keypad-n: ${n}` : nothing}>
      ${n ? Array.from({ length: n }, () => html`<span class="lc-keypad-dot"></span>`) : html`<span class="lc-keypad-hint">${label}</span>`}
    </div>
    <span class="lc-keypad-live" role="status" aria-live="polite" aria-atomic="true">${d.spoken ? count : nothing}</span>
    <div class="lc-keypad-keys">
      ${DIGITS.slice(0, 9).map(digit)}
      <button type="button" class="lc-keypad-key lc-keypad-clear" aria-label=${t(view.hass, 'core.keypad.clear')} ?disabled=${off || !n} @click=${d.keys.clear}>
        ${svg`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS.close}></path></svg>`}
      </button>
      ${digit('0')}
      <button type="button" class="lc-keypad-key lc-keypad-submit" aria-label=${word} ?disabled=${off || !n} ?hidden=${!n} @click=${d.keys.submit}>${word}</button>
    </div>
  </div>`;
}

const neutral = (glass: 'dark' | 'light', a: number) => unsafeCSS(rgba(tone(PALETTE.neutral, glass), a));

/**
 * Styles of renderKeypad(), including the 44 px gap 8 fallback below KEYPAD.narrowBelow (container query, GD16).
 * The card adds core `focusRing` for the key focus ring (this sheet draws only the well's ring for the hidden field).
 * The keypad must stretch to the width it may use (a block or a stretched flex item): its `container-type: inline-size`
 * collapses to zero width in a shrink-to-fit parent.
 */
export const keypadStyles: CSSResult = css`
  .lc-keypad {
    container: lc-keypad / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    /* The well to keys gap: the gate 1 AlarmCard board .kp gap 14 (existing liquid-core spacing). */
    gap: 14px;
    min-width: 0;
  }
  .lc-keypad:focus {
    outline: none;
  }
  .lc-keypad-input,
  .lc-keypad-live {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    border: 0;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
  }
  /* 16px so a fine-pointer tablet browser does not zoom in when the hidden field takes focus. */
  .lc-keypad-input {
    font-size: 16px;
  }
  .lc-keypad-well {
    box-sizing: border-box;
    height: ${KEYPAD.well.height}px;
    border-radius: ${KEYPAD.well.radius}px;
    background: var(--lc-track);
    border: 1px solid var(--lc-btn-edge);
    display: flex;
    align-items: center;
    justify-content: center;
    /*
     * KEYPAD.dot and KEYPAD.dotGap wherever the dots fit inside an inset of KEYPAD.dotGap per side; otherwise dot and gap
     * scale down together, so the first and last dots never touch the rounded ends. Derived, not a token.
     */
    --_fit: calc((100% - ${2 * KEYPAD.dotGap}px) / (2 * var(--lc-keypad-n, 1) - 1));
    gap: min(${KEYPAD.dotGap}px, var(--_fit));
    overflow: hidden;
  }
  /* The hidden field has focus: typing goes to the keypad, the well carries the focus ring (FOCUS). */
  .lc-keypad-input:focus-visible + .lc-keypad-well {
    outline: ${FOCUS.width}px solid ${unsafeCSS(FOCUS.color)};
    outline-offset: ${FOCUS.offset}px;
  }
  .lc-keypad-dot {
    flex: none;
    width: min(${KEYPAD.dot}px, var(--_fit));
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--lc-fg);
  }
  .lc-keypad-hint {
    font-size: 13px;
    color: var(--lc-fg2);
  }
  /* Phone order in every language: an RTL page must not mirror the digits. */
  .lc-keypad-keys {
    direction: ltr;
    display: grid;
    grid-template-columns: repeat(3, ${KEYPAD.key}px);
    gap: ${KEYPAD.gap}px;
    justify-content: center;
  }
  .lc-keypad-key {
    box-sizing: border-box;
    width: ${KEYPAD.key}px;
    height: ${KEYPAD.key}px;
    margin: 0;
    padding: 0;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font: inherit;
    font-size: ${KEYPAD.digit.size}px;
    font-weight: ${KEYPAD.digit.weight};
    letter-spacing: ${unsafeCSS(KEYPAD.digit.tracking)};
    font-feature-settings: 'tnum' 1;
    color: var(--lc-fg);
    background: var(--lc-btn);
    border: 1px solid var(--lc-btn-edge);
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    /* The press spring of dialChrome .press. */
    transition:
      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),
      background-color 0.5s ease,
      border-color 0.5s ease;
  }
  .lc-keypad-key:active:not(:disabled) {
    transform: scale(0.93);
  }
  .lc-keypad-key:active:not(:disabled):not(.lc-keypad-submit) {
    background: var(--lc-btn-on);
    border-color: var(--lc-btn-on-edge);
  }
  .lc-keypad-key:disabled {
    cursor: default;
    opacity: ${DISABLED_OPACITY};
  }
  .lc-keypad-clear {
    color: var(--lc-fg2);
  }
  /* The submit word on the neutral tint (P5-CON-4: TINT.power fill, TINT.tileEdge edge). */
  .lc-keypad-submit {
    font-size: ${KEYPAD.submit.size}px;
    font-weight: ${KEYPAD.submit.weight};
    letter-spacing: 0;
    background: var(--lc-btn-on);
    border-color: var(--lc-btn-on-edge);
  }
  .g-dark .lc-keypad-submit {
    background: ${neutral('dark', TINT.power)};
    border-color: ${neutral('dark', TINT.tileEdge)};
  }
  .g-light .lc-keypad-submit {
    background: ${neutral('light', TINT.power)};
    border-color: ${neutral('light', TINT.tileEdge)};
  }
  /* Without a digit the submit slot keeps its place. */
  .lc-keypad-submit[hidden] {
    display: flex;
    visibility: hidden;
  }
  /* GD16: below KEYPAD.narrowBelow px of available width the keys are KEYPAD.keyNarrow round with KEYPAD.gapNarrow. */
  @container lc-keypad (width < ${KEYPAD.narrowBelow}px) {
    .lc-keypad-keys {
      grid-template-columns: repeat(3, ${KEYPAD.keyNarrow}px);
      gap: ${KEYPAD.gapNarrow}px;
    }
    .lc-keypad-key {
      width: ${KEYPAD.keyNarrow}px;
      height: ${KEYPAD.keyNarrow}px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .lc-keypad-key {
      transition: none;
    }
  }
`;

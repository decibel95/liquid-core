// Dev harness for the keypad: renders it the way the alarm card will, on both glasses, at the 56 px size (320 card) and
// the 44 px fallback (a card body under 192 px). Harness only: core itself never defines a tag (the dev tag below is
// not part of the package, dev/ is not in "files"). Digits are random per load; only counts are ever shown.
import { LitElement, css, html, unsafeCSS, type PropertyDeclarations } from 'lit';
import { KeypadController, LIQUID_FONT_STACK, ensureLiquidFont, focusRing, glassTokens, keypadStyles, renderKeypad } from '../src/index';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

class CoreDevKeypad extends LitElement {
  static override properties: PropertyDeclarations = {
    glass: {},
    width: { type: Number },
    submit: {},
    available: { type: Boolean },
    caption: {},
  };
  glass: 'dark' | 'light' = 'dark';
  width = 320;
  submit: 'arm' | 'disarm' = 'arm';
  available = true;
  caption = '';
  /** What the harness shows after a send: the length only. */
  private note = '';
  sentCount = 0;
  closedCount = 0;
  keypad = new KeypadController(this, {
    onSubmit: (code) => {
      this.sentCount++;
      this.note = `sent ${code.length} digits (send ${this.sentCount})`;
      this.requestUpdate();
    },
    onClose: () => {
      this.closedCount++;
      this.note = 'closed (second Escape)';
      this.requestUpdate();
    },
  });

  /** Random digits, generated in the page, never shown. */
  prefill(n: number): void {
    for (const b of crypto.getRandomValues(new Uint8Array(n))) this.keypad.press(String(b % 10));
  }

  static override styles = [
    glassTokens,
    focusRing,
    keypadStyles,
    css`
      :host { display: block; }
      /* The card frame of the prototype (DIAL radius 40, padding 22). Harness only. */
      .card {
        position: relative;
        box-sizing: border-box;
        padding: 22px;
        border-radius: 40px;
        color: var(--lc-fg);
        background: var(--lc-bg);
        -webkit-backdrop-filter: blur(30px) saturate(170%);
        backdrop-filter: blur(30px) saturate(170%);
        border: 1px solid var(--lc-edge);
        box-shadow: inset 0 1px 0 var(--lc-shine), 0 40px 80px -24px rgba(0, 0, 0, 0.45);
        font-family: ${unsafeCSS(LIQUID_FONT_STACK)};
      }
      .cap { font-size: 12px; color: var(--lc-fg2); margin: 0 0 14px; }
      .status { font-size: 12px; color: var(--lc-fg2); margin: 14px 0 0; min-height: 16px; }
    `,
  ];

  protected override render() {
    return html`<div class="g-${this.glass}">
      <article class="card rim" style="width:${this.width}px">
        <p class="cap">${this.caption}</p>
        ${renderKeypad(this.keypad, { submit: this.submit, available: this.available })}
        <p class="status" data-status>${this.keypad.count} digits${this.note ? `, last: ${this.note}` : ''}</p>
      </article>
    </div>`;
  }
}
customElements.define('core-dev-keypad', CoreDevKeypad);

const make = (props: Partial<CoreDevKeypad>, fill = 0): CoreDevKeypad => {
  const el = Object.assign(document.createElement('core-dev-keypad') as CoreDevKeypad, props);
  if (fill) queueMicrotask(() => el.prefill(fill));
  return el;
};
for (const glass of ['dark', 'light'] as const) {
  document.querySelector(`#${glass} .row`)!.append(
    make({ id: `${glass}-56`, glass, caption: '320 card, body 276: keys 56, empty' }),
    make({ id: `${glass}-56-digits`, glass, submit: 'disarm', caption: '320 card, 4 digits: Disarm' }, 4),
    make({ id: `${glass}-44`, glass, width: 200, caption: '200 card, body 156: keys 44' }, 3),
    make({ id: `${glass}-44-full`, glass, width: 192, caption: '192 card, body 148: 12 digits' }, 12),
    make({ id: `${glass}-off`, glass, available: false, caption: 'Unavailable' }),
  );
}

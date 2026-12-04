// Dev harness for the confirm panel, the gesture recogniser and the action handler: the panel on both glasses next to
// the gate 1 TileOptions board (dev/ref/, cropped from the canvas, section 9 A), and a live target that runs
// handleAction through a LiquidSheetBase confirm mode the way a product would. Harness only: core itself never defines
// a tag (the dev tags below are not part of the package, dev/ is not in "files").
import { LitElement, css, html, unsafeCSS, type PropertyDeclarations } from 'lit';
import {
  DIAL,
  LIQUID_FONT_STACK,
  LiquidSheetBase,
  bindGestures,
  chipStyles,
  confirmStyles,
  ensureLiquidFont,
  focusRing,
  glassTokens,
  handleAction,
  renderConfirm,
  type ActionConfig,
  type ActionHost,
  type ConfirmOptions,
  type GestureBinding,
  type HomeAssistant,
} from '../src/index';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

const logEl = document.getElementById('log')!;
const log = (line: string) => {
  logEl.textContent = `${new Date().toLocaleTimeString()}  ${line}\n${logEl.textContent ?? ''}`.split('\n').slice(0, 10).join('\n');
};

// The words of the canvas board (section 9 A: lock.front_door with confirmation text "Unlock the front door?").
const BOARD: ConfirmOptions = { title: 'Are you sure?', text: 'Unlock the front door?', confirmText: 'OK', dismissText: 'Cancel', closeLabel: 'Close' };

/** The panel alone on one glass, at the board's 360 px frame width (in a sheet it takes the sheet width, at most 444). */
class CoreDevConfirm extends LitElement {
  static override properties: PropertyDeclarations = { glass: {} };
  glass: 'dark' | 'light' = 'dark';
  static override styles = [glassTokens, focusRing, confirmStyles, css`:host { display: block; } .frame { width: 360px; }`];
  protected override render() {
    return html`<div class="frame g-${this.glass}">${renderConfirm(BOARD, (ok) => log(`static panel (${this.glass}): ${ok ? 'OK' : 'Cancel or close'}`))}</div>`;
  }
}
customElements.define('core-dev-confirm', CoreDevConfirm);

for (const glass of ['dark', 'light'] as const) {
  const row = document.getElementById(`confirm-${glass}`)!;
  const panel = document.createElement('core-dev-confirm') as CoreDevConfirm;
  panel.glass = glass;
  const ref = document.createElement('figure');
  ref.className = 'ref';
  ref.style.margin = '0';
  ref.innerHTML = `<img src="./ref/tileoptions-confirm-${glass}.png" alt="Gate 1 TileOptions board, section 9 A, ${glass} glass" />`;
  row.append(panel, ref);
}

// ---- The product's confirm mode, as Liquid Home will build it (plan 2.10) ----

class CoreDevConfirmContent extends LitElement {
  static override styles = [glassTokens, focusRing, confirmStyles];
  opts?: ConfirmOptions;
  onResult?: (ok: boolean) => void;
  protected override render() {
    return this.opts ? renderConfirm(this.opts, (ok) => this.onResult?.(ok)) : html``;
  }
}
customElements.define('core-dev-confirm-content', CoreDevConfirmContent);

class CoreDevSheet extends LiquidSheetBase {
  private _resolve?: (ok: boolean) => void;
  private _opts?: ConfirmOptions;
  protected createContent(): HTMLElement {
    const c = document.createElement('core-dev-confirm-content') as CoreDevConfirmContent;
    c.opts = this._opts;
    c.onResult = (ok) => this._finish(ok);
    return c;
  }
  // Escape, the backdrop and a removal all end here.
  protected override onClosed(): void {
    this._finish(false);
  }
  private _finish(ok: boolean): void {
    const resolve = this._resolve;
    this._resolve = undefined;
    if (!resolve) return;
    resolve(ok);
    this.close();
  }
  async confirm(opts: ConfirmOptions, returnTo: HTMLElement): Promise<boolean> {
    this._opts = opts;
    const answer = new Promise<boolean>((r) => (this._resolve = r));
    await this.open({ entity: 'light.kitchen', name: opts.title, look: { glass: 'dark' } }, returnTo);
    const content = this.shadowRoot?.querySelector('core-dev-confirm-content') as CoreDevConfirmContent | null;
    await content?.updateComplete;
    content?.shadowRoot?.querySelector<HTMLButtonElement>('button.cancel')?.focus();
    return answer;
  }
}
customElements.define('core-dev-sheet', CoreDevSheet);

const sheet = document.createElement('core-dev-sheet') as CoreDevSheet;
const hass = {
  states: { 'light.kitchen': { entity_id: 'light.kitchen', state: 'off', attributes: { friendly_name: 'Kitchen Lights' } } },
  entities: {},
  devices: {},
  config: { unit_system: { temperature: '°C' } },
  themes: { darkMode: true },
  callService: (domain: string, service: string) => {
    log(`call ${domain}.${service}`);
    return Promise.resolve();
  },
} as unknown as HomeAssistant;
sheet.hass = hass;
document.body.append(sheet);

let lastTarget: HTMLElement | undefined;
const host: ActionHost = {
  openSheet: (id) => log(`openSheet ${id}`),
  confirm: (opts) => sheet.confirm(opts, lastTarget ?? document.body),
  toast: (message) => log(`toast: ${message}`),
};

const ACTIONS: Record<'tap' | 'hold' | 'double', ActionConfig> = {
  tap: { action: 'perform-action', perform_action: 'light.turn_on', data: { brightness_pct: 40 }, confirmation: true },
  hold: { action: 'navigate', navigation_path: '/lovelace/rooms' },
  double: { action: 'url', url_path: 'javascript:alert(1)' },
};

/** A glass patch with one chip button bound to the recogniser (hold and double tap set). */
class CoreDevTarget extends LitElement {
  private _binding?: GestureBinding;
  static override styles = [
    glassTokens,
    focusRing,
    chipStyles,
    css`
      :host { display: block; }
      .patch { position: relative; box-sizing: border-box; width: 320px; padding: ${DIAL.padding}px; border-radius: ${DIAL.radius}px;
        color: var(--lc-fg); background: var(--lc-bg); border: 1px solid var(--lc-edge); box-shadow: inset 0 1px 0 var(--lc-shine), ${unsafeCSS(DIAL.shadow)};
        -webkit-backdrop-filter: blur(30px) saturate(${DIAL.saturate}%); backdrop-filter: blur(30px) saturate(${DIAL.saturate}%); }
      button { font: inherit; color: inherit; cursor: pointer; margin: 0; width: 100%; justify-content: center; font-weight: 600;
        border: 1px solid var(--lc-btn-edge); background: var(--lc-btn); -webkit-touch-callout: none; user-select: none; }
      .press { transition: transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1); }
      .press:active { transform: scale(0.93); }
    `,
  ];
  protected override render() {
    return html`<div class="patch g-dark"><button class="chip press" type="button">Kitchen Lights</button></div>`;
  }
  protected override firstUpdated(): void {
    const btn = this.renderRoot.querySelector('button')!;
    const run = (kind: keyof typeof ACTIONS) => {
      lastTarget = btn;
      log(`${kind}: ${ACTIONS[kind].action}`);
      void handleAction(btn, hass, 'light.kitchen', ACTIONS[kind], host).then((r) => log(`${kind} result ok=${r.ok}`));
    };
    this._binding = bindGestures(btn, {
      hasHold: true,
      hasDoubleTap: true,
      onTap: () => run('tap'),
      onHold: () => run('hold'),
      onDoubleTap: () => run('double'),
    });
    btn.addEventListener('hass-navigate', (e) => {
      e.preventDefault();
      log(`hass-navigate ${JSON.stringify((e as CustomEvent).detail)} (prevented in the harness)`);
    });
    btn.addEventListener('haptic', (e) => log(`haptic ${(e as CustomEvent).detail}`));
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._binding?.dispose();
  }
}
customElements.define('core-dev-target', CoreDevTarget);
document.getElementById('live')!.append(document.createElement('core-dev-target'));

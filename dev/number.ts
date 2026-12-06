// Dev harness for the number and select writers (plan 2.1.4): a fake hass whose calls echo after a delay, the steps,
// a horizontal slider with `min`, and the option buttons of a select, so the coalescing, the equal-value skip, the
// external change rule and the two failure paths can be watched live. Harness only: core itself never defines a tag
// (the dev tag below is not part of the package, dev/ is not in "files").
import { LitElement, css, html, unsafeCSS } from 'lit';
import {
  CHOICE,
  CLUSTER_ICON,
  ICONS,
  LIQUID_FONT_STACK,
  NumberWriter,
  SelectWriter,
  SliderController,
  TILE,
  ensureLiquidFont,
  entityColour,
  focusRing,
  formatNumber,
  glassTokens,
  numberRange,
  optionLabel,
  renderSlider,
  sliderStyles,
  snapClamp,
  type HassEntity,
  type HomeAssistant,
} from '../src/index';

ensureLiquidFont(new URL('../fonts/liquid-inter.woff2', import.meta.url).href);
document.body.style.fontFamily = LIQUID_FONT_STACK;

const logEl = document.getElementById('log')!;
const log = (line: string) => {
  logEl.textContent = `${new Date().toLocaleTimeString()}  ${line}\n${logEl.textContent ?? ''}`.split('\n').slice(0, 16).join('\n');
};

const NUM = 'number.lh_fixture_number';
const SEL = 'select.lh_fixture_speed';
const OPTIONS = ['light_speed', 'ridiculous_speed', 'ludicrous_speed'];
const LABELS: Record<string, string> = { light_speed: 'Light speed', ridiculous_speed: 'Ridiculous speed', ludicrous_speed: 'Ludicrous speed' };

const states: Record<string, HassEntity> = {
  [NUM]: { entity_id: NUM, state: '21.5', attributes: { min: 10, max: 30, step: 0.5, unit_of_measurement: '°C', mode: 'slider' } },
  [SEL]: { entity_id: SEL, state: 'light_speed', attributes: { options: OPTIONS } },
};
const control = { echoMs: 800, rejectNext: false };

let hass: HomeAssistant;
const writers: { observe(h: HomeAssistant): void }[] = [];
/** A new hass object with one entity changed, as HA sends it; every writer observes it. */
function report(id: string, state: string): void {
  states[id] = { ...states[id], state };
  hass = makeHass();
  for (const w of writers) w.observe(hass);
  document.querySelector<LitElement>('core-dev-number')?.requestUpdate();
}

function makeHass(): HomeAssistant {
  return {
    states: { ...states },
    entities: {},
    language: 'en',
    locale: { language: 'en', number_format: 'language' },
    formatEntityState: (s: HassEntity, st?: string) => (s.entity_id === SEL ? (LABELS[st ?? s.state] ?? st ?? s.state) : (st ?? s.state)),
    callService: async (domain: string, service: string, data?: Record<string, unknown>) => {
      const id = String(data?.entity_id);
      const value = data?.value ?? data?.option;
      log(`${domain}.${service} ${String(value)}`);
      if (control.rejectNext) {
        control.rejectNext = false;
        (document.getElementById('reject') as HTMLInputElement | null)?.click();
        throw Object.assign(new Error('rejected by the harness'), { code: 'home_assistant_error' });
      }
      setTimeout(() => report(id, String(value)), control.echoMs);
    },
  } as unknown as HomeAssistant;
}
hass = makeHass();

const numberWriter = new NumberWriter(NUM, { logLabel: 'liquid-core dev' });
const selectWriter = new SelectWriter(SEL, { logLabel: 'liquid-core dev' });
writers.push(numberWriter, selectWriter);
for (const w of writers) w.observe(hass);

class CoreDevNumber extends LitElement {
  private slider = new SliderController(this, {
    onStart: () => numberWriter.gestureStart(),
    onPreview: (v) => numberWriter.setValue(v),
    onEnd: () => numberWriter.gestureEnd(),
  });

  constructor() {
    super();
    numberWriter.subscribe(() => this.requestUpdate());
    selectWriter.subscribe(() => this.requestUpdate());
  }

  static override styles = [
    glassTokens,
    focusRing,
    sliderStyles,
    css`
      :host { display: block; }
      .g-dark { color: var(--lc-fg); }
      .row { display: flex; align-items: center; gap: 2px; }
      .col { display: grid; gap: ${unsafeCSS(TILE.bodyRadius)}px; max-width: 420px; }
      .step {
        width: ${unsafeCSS(TILE.step)}px;
        height: ${unsafeCSS(TILE.step)}px;
        border-radius: 50%;
        border: 1px solid var(--lc-btn-edge);
        background: var(--lc-btn);
        color: var(--lc-fg);
        display: grid;
        place-items: center;
        cursor: pointer;
      }
      .step svg { width: ${unsafeCSS(CLUSTER_ICON.step.size)}px; height: ${unsafeCSS(CLUSTER_ICON.step.size)}px; }
      .value {
        min-width: ${unsafeCSS(TILE.target)}px;
        text-align: center;
        font-size: ${unsafeCSS(TILE.value.size)}px;
        font-weight: ${unsafeCSS(TILE.value.weight)};
        letter-spacing: ${unsafeCSS(TILE.value.letterSpacing)};
      }
      .slot { position: relative; }
      .sub { font-size: ${unsafeCSS(TILE.sub)}px; color: var(--lc-fg2); }
      button.opt {
        border: 1px solid var(--lc-btn-edge);
        background: var(--lc-btn);
        color: var(--lc-fg);
        border-radius: ${unsafeCSS(CHOICE.chip.radius)}px;
        padding: ${unsafeCSS(CHOICE.chip.padding)};
        height: ${unsafeCSS(CHOICE.chip.height)}px;
        font-size: ${unsafeCSS(CHOICE.chip.size)}px;
        font-weight: ${unsafeCSS(CHOICE.chip.weight)};
        cursor: pointer;
      }
      button.opt[aria-pressed='true'] { background: var(--lc-btn-on); border-color: var(--lc-btn-on-edge); }
      .error { color: var(--lc-warn); font-size: ${unsafeCSS(TILE.sub)}px; min-height: ${unsafeCSS(TILE.sub)}px; }
      label { font-size: ${unsafeCSS(TILE.sub)}px; color: var(--lc-fg2); }
    `,
  ];

  private icon(d: string) {
    return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${CLUSTER_ICON.step.stroke} stroke-linecap="round" aria-hidden="true"><path d=${d}></path></svg>`;
  }

  protected override render() {
    const s = states[NUM];
    const range = numberRange(s);
    const value = numberWriter.value ?? range.min;
    const neutral = entityColour([255, 255, 255], 'dark').hex;
    const held = numberWriter.inflight.value;
    return html`<div class="g-dark col">
      <div class="row">
        <button class="step" aria-label="Decrease number" @click=${() => numberWriter.step(-1)}>${this.icon(ICONS.minus)}</button>
        <div class="value" role="status">${formatNumber(hass, s, value)}</div>
        <button class="step" aria-label="Increase number" @click=${() => numberWriter.step(1)}>${this.icon(ICONS.plus)}</button>
      </div>
      <div class="slot">
        ${renderSlider(this.slider, {
          kind: 'position',
          orientation: 'horizontal',
          min: range.min,
          max: range.max,
          value,
          on: true,
          color: neutral,
          label: 'Number',
          snap: (v) => snapClamp(v, range),
          keyStep: (cur, k) =>
            ({ ArrowRight: cur + range.step, ArrowUp: cur + range.step, ArrowLeft: cur - range.step, ArrowDown: cur - range.step, PageUp: cur + Math.max(range.step, (range.max - range.min) / 10), PageDown: cur - Math.max(range.step, (range.max - range.min) / 10) })[k],
          valueText: (v) => formatNumber(hass, s, v),
          hass,
        })}
      </div>
      <div class="sub">HA ${s.state} ${range.unit ?? ''}; held ${held ?? 'none'}; pending ${numberWriter.queue.pending.value ?? 'none'}</div>
      <div class="error">${numberWriter.error ?? ''}</div>
      <div class="row">
        ${OPTIONS.map(
          (o) => html`<button class="opt" aria-pressed=${String(selectWriter.option === o)} @click=${() => selectWriter.select(o)}>${optionLabel(hass, states[SEL], o)}</button>`,
        )}
      </div>
      <div class="sub">HA ${optionLabel(hass, states[SEL], states[SEL].state)}; held ${selectWriter.inflight.option ?? 'none'}; error ${selectWriter.error ?? 'null'}</div>
      <div class="row">
        <button class="opt" @click=${() => report(NUM, String(snapClamp(value + 3, range)))}>External change (+3)</button>
        <label><input id="reject" type="checkbox" @change=${(e: Event) => (control.rejectNext = (e.target as HTMLInputElement).checked)} /> Reject next call</label>
        <label>Echo <input type="number" min="0" step="100" .value=${String(control.echoMs)} @change=${(e: Event) => (control.echoMs = Number((e.target as HTMLInputElement).value) || 0)} /> ms</label>
      </div>
    </div>`;
  }
}
customElements.define('core-dev-number', CoreDevNumber);

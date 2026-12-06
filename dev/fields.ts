// Dev harness for the Liquid Home 0.7 editor fields: the icon picker, the preset number field, the lookFields blur,
// the mode chips, the textarea with its validation line, the shared active-row rule and the YAML module, on HA's own
// theme variables (the HA theme blocks in fields.html). Harness only: core never defines a tag (the dev tag below is not
// part of the package, dev/ is not in "files").
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { state } from 'lit/decorators.js';
import {
  ICONS,
  LiquidIconPicker,
  createI18n,
  dumpYaml,
  editorStyles,
  lookFields,
  modeChips,
  parseYamlMap,
  presetNumberField,
  type LookValues,
} from '../src/index';

customElements.define('dev-icon-picker', class extends LiquidIconPicker {});

const { t: rawT } = createI18n([]);
const t = (key: string, vars?: Record<string, string | number>) => rawT({ language: 'en' }, key, vars);

const SAMPLE = ['entity_id:', '  - light.kitchen', '  - light.hall', 'data:', '  brightness_pct: 40', '  rgb_color: [255, 0, 0]', '  effect: { name: wave, speed: 2 }'].join('\n');

class FieldsDemo extends LitElement {
  static override styles = editorStyles;
  @state() private icon: string | undefined = 'bulb';
  @state() private unknown: string | undefined = 'mdi:does-not-exist';
  @state() private look: LookValues = { glass: 'theme', blur: 24, motion: 'rich' };
  @state() private hold: number | undefined;
  @state() private modes: string[] = ['brightness', 'colour'];
  @state() private text = SAMPLE;
  @state() private log: string[] = [];

  private note(line: string) {
    this.log = [line, ...this.log].slice(0, 6);
  }

  protected override render(): TemplateResult {
    const parsed = parseYamlMap(this.text);
    return html`<div class="body">
      <dev-icon-picker
        .t=${t}
        label="Icon"
        .value=${this.icon}
        @value-changed=${(e: CustomEvent) => {
          this.icon = e.detail.value;
          this.note(`icon ${String(e.detail.value)}`);
        }}
      ></dev-icon-picker>
      <dev-icon-picker .t=${t} label="Icon (free value)" .value=${this.unknown} @value-changed=${(e: CustomEvent) => (this.unknown = e.detail.value)}></dev-icon-picker>
      ${lookFields(this.look, t, (patch) => {
        this.look = { ...this.look, ...patch };
        this.note(`look ${JSON.stringify(patch)}`);
      })}
      ${presetNumberField({
        label: 'Write hold',
        value: this.hold,
        presets: [10, 30, 60],
        min: 0,
        max: 3600,
        integer: true,
        unit: 's',
        emptyMeans: 30,
        hint: t('core.editor.writeHoldHint'),
        onCommit: (v) => {
          this.hold = v;
          this.note(`write_hold ${String(v)}`);
        },
        t,
      })}
      ${modeChips(
        'Modes on the card',
        this.modes,
        [['brightness', 'Brightness'], ['white', 'White'], ['colour', 'Colour']] as const,
        (sel) => {
          this.modes = sel;
          this.note(`modes ${sel.join(',')}`);
        },
      )}
      <div class="field">
        <span class="lbl">Data</span>
        <textarea class=${parsed.ok ? '' : 'bad'} spellcheck="false" aria-invalid=${parsed.ok ? 'false' : 'true'} .value=${this.text} @input=${(e: Event) => (this.text = (e.target as HTMLTextAreaElement).value)}></textarea>
        ${parsed.ok
          ? html`<span class="hint">${Object.keys(parsed.value).length} keys; block form: ${dumpYaml(parsed.value).split('\n').length} lines</span>`
          : html`<span class="vline" role="alert"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.alert}></path></svg>${parsed.kind === 'invalid' ? t('core.yaml.invalid', { line: parsed.line }) : parsed.kind === 'tooLong' ? t('core.yaml.tooLong', { max: 8000 }) : t('core.yaml.notAllowed', { line: parsed.line })}</span>`}
      </div>
      <div class="field">
        <span class="lbl">Active row (the shared .prow.on rule)</span>
        <div class="ipanel">
          <div class="pscroll">
            <button type="button" class="prow">Plain row</button>
            <button type="button" class="prow on">Active row</button>
            <button type="button" class="prow">Plain row</button>
          </div>
        </div>
      </div>
      <pre class="hint">${this.log.length ? this.log.join('\n') : nothing}</pre>
    </div>`;
  }
}
customElements.define('dev-fields-demo', FieldsDemo);

for (const id of ['light', 'dark', 'light-old', 'dark-old']) document.getElementById(id)!.append(document.createElement('dev-fields-demo'));

import { html, nothing, type TemplateResult } from 'lit';
import { safeNavigatePath } from '../actions';
import { LiquidPickerBase } from './base';
import { pickerValue } from './combobox';

/** HA's navigation selector, one object, so a re-render never hands HA a new one. */
const NAVIGATION_SELECTOR = { navigation: {} };

/**
 * Navigation path field (plan 2.1.1, 2.9, F-4): HA's `navigation` selector when `ha-selector` is defined, else a text
 * field. A value that safeNavigatePath() refuses shows the `core.picker.pathRefused` hint and is still written
 * (handleAction() stays the gate). No panel: the Escape handlers are never bound here.
 */
export class LiquidNavigationField extends LiquidPickerBase {
  override connectedCallback(): void {
    super.connectedCallback();
    this.watchHaSelectors();
  }

  private onHaValue(e: CustomEvent<{ value?: unknown }>): void {
    e.stopPropagation();
    this.value = pickerValue(e.detail?.value);
    this.emitValue(this.value);
  }

  private onInput(e: Event): void {
    this.value = pickerValue((e.target as HTMLInputElement).value.trim());
    this.emitValue(this.value);
  }

  protected override render(): TemplateResult {
    const value = typeof this.value === 'string' ? this.value : '';
    const refused = value !== '' && safeNavigatePath(value) === undefined;
    if (this.haReady && this.hass) {
      return html`<ha-selector
          .hass=${this.hass}
          .selector=${NAVIGATION_SELECTOR}
          .value=${value || undefined}
          .label=${this.label}
          .helper=${this.hint || undefined}
          .required=${false}
          .disabled=${this.disabled}
          @value-changed=${this.onHaValue}
        ></ha-selector>
        ${refused ? html`<span class="hint">${this.tr('core.picker.pathRefused')}</span>` : nothing}`;
    }
    return html`<div class="field">
      ${this.label ? html`<label class="lbl" for="path">${this.label}</label>` : nothing}
      <input id="path" type="text" autocomplete="off" ?disabled=${this.disabled} .value=${value} @input=${this.onInput} />
      ${refused ? html`<span class="hint">${this.tr('core.picker.pathRefused')}</span>` : nothing}
      ${this.hint ? html`<span class="hint">${this.hint}</span>` : nothing}
    </div>`;
  }
}

import { html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { state } from 'lit/decorators.js';
import type { LabelRegistryEntry } from '../types';
import { LiquidComboPicker, pickerValue, type ComboOption } from './combobox';
import { loadHaSelectors } from './loader';
import { readLabels } from './registry';

/**
 * Label picker (plan 2.1.1, D-7): HA's `label` selector when `ha-selector` is defined (HA reads the labels; nothing
 * is read here), else the own combobox over the labels of readLabels(), read once when the picker first has `hass`;
 * when they cannot be read, a text field for comma-separated label ids with the `core.picker.labelIds` hint.
 */
export class LiquidLabelPicker extends LiquidComboPicker {
  /** The labels: undefined while unread, null when they cannot be read (the id field). */
  @state() protected labels?: LabelRegistryEntry[] | null;
  private asked = false;

  protected override haSelector(): Record<string, unknown> {
    return { label: { multiple: this.multiple } };
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (this.asked || !this.hass) return;
    this.asked = true;
    void this.fetchLabels();
  }

  private async fetchLabels(): Promise<void> {
    const ha = customElements.get('ha-selector') ? true : await loadHaSelectors();
    if (!ha) this.labels = await readLabels(this.hass);
  }

  protected override labelFor(value: string): string {
    return this.labels?.find((l) => l.label_id === value)?.name || value;
  }

  protected override options(): ComboOption[] {
    return (this.labels ?? [])
      .map((l) => ({ value: l.label_id, label: l.name || l.label_id, secondary: l.label_id }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  private onIds(e: Event): void {
    const ids = (e.target as HTMLInputElement).value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.value = pickerValue(this.multiple ? ids : ids[0]);
    this.emitValue(this.value);
  }

  protected override render(): TemplateResult {
    if (this.haPath || this.labels !== null) return super.render();
    return html`<div class="field">
      ${this.label ? html`<label class="lbl" for="ids">${this.label}</label>` : nothing}
      <input id="ids" type="text" autocomplete="off" ?disabled=${this.disabled} .value=${this.values().join(', ')} @change=${this.onIds} />
      <span class="hint">${this.tr('core.picker.labelIds')}</span>
      ${this.hint ? html`<span class="hint">${this.hint}</span>` : nothing}
    </div>`;
  }
}

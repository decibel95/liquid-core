import { property } from 'lit/decorators.js';
import { LiquidComboPicker, type ComboOption } from './combobox';

/**
 * Entity picker (plan 2.1.1): HA's `entity` selector with `{ filter: { domain, device_class }, multiple }` when
 * `ha-selector` is defined (only the 2025.1 filter fields), else the own combobox over `hass.states`: the friendly
 * name over the entity id, filtered by `domains` and `deviceClasses`, plus `include`, minus `exclude`.
 */
export class LiquidEntityPicker extends LiquidComboPicker {
  /** Only entities of these domains; empty or unset means every domain. */
  @property({ attribute: false }) domains?: readonly string[];
  /** Only entities with one of these device classes; empty or unset means any. */
  @property({ attribute: false }) deviceClasses?: readonly string[];
  /** Entity ids always offered by the fallback, whatever the filter. */
  @property({ attribute: false }) include?: readonly string[];
  /** Entity ids never offered by the fallback. */
  @property({ attribute: false }) exclude?: readonly string[];

  protected override haSelector(): Record<string, unknown> {
    const filter: Record<string, string[]> = {};
    if (this.domains?.length) filter.domain = [...this.domains];
    if (this.deviceClasses?.length) filter.device_class = [...this.deviceClasses];
    return { entity: { ...(Object.keys(filter).length ? { filter } : {}), multiple: this.multiple } };
  }

  protected override labelFor(value: string): string {
    const name = this.hass?.states[value]?.attributes?.friendly_name;
    return typeof name === 'string' && name ? name : value;
  }

  protected override options(): ComboOption[] {
    const states = this.hass?.states ?? {};
    const include = new Set(this.include ?? []);
    const exclude = new Set(this.exclude ?? []);
    const ids = new Set([...Object.keys(states), ...include]);
    const out: ComboOption[] = [];
    for (const id of ids) {
      if (exclude.has(id)) continue;
      if (!include.has(id)) {
        if (this.domains?.length && !this.domains.includes(id.split('.')[0])) continue;
        if (this.deviceClasses?.length && !this.deviceClasses.includes(states[id]?.attributes?.device_class)) continue;
      }
      out.push({ value: id, label: this.labelFor(id), secondary: id });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value));
  }
}

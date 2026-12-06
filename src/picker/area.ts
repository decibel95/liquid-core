import { LiquidComboPicker, type ComboOption } from './combobox';

/**
 * Area picker (plan 2.1.1): HA's `area` selector when `ha-selector` is defined, else the own combobox over
 * `hass.areas`: the area name over its id, filtered over both.
 */
export class LiquidAreaPicker extends LiquidComboPicker {
  protected override haSelector(): Record<string, unknown> {
    return { area: this.multiple ? { multiple: true } : {} };
  }

  protected override labelFor(value: string): string {
    return this.hass?.areas?.[value]?.name || value;
  }

  protected override options(): ComboOption[] {
    return Object.values(this.hass?.areas ?? {})
      .map((a) => ({ value: a.area_id, label: a.name || a.area_id, secondary: a.area_id }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }
}

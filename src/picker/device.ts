import { LiquidComboPicker, type ComboOption } from './combobox';

/**
 * Device picker (plan 2.1.1): HA's `device` selector when `ha-selector` is defined, else the own combobox over the
 * enabled devices of `hass.devices`: the device name (the user's name first) over its area name, filtered over both.
 */
export class LiquidDevicePicker extends LiquidComboPicker {
  protected override haSelector(): Record<string, unknown> {
    return { device: this.multiple ? { multiple: true } : {} };
  }

  protected override labelFor(value: string): string {
    const d = this.hass?.devices?.[value];
    return d?.name_by_user || d?.name || value;
  }

  protected override options(): ComboOption[] {
    const areas = this.hass?.areas ?? {};
    return Object.values(this.hass?.devices ?? {})
      .filter((d) => !d.disabled_by)
      .map((d) => {
        const area = d.area_id ? areas[d.area_id]?.name : undefined;
        return { value: d.id, label: d.name_by_user || d.name || d.id, ...(area ? { secondary: area } : {}) };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }
}

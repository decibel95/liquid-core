// The picker family (Liquid Home 0.7, plan 2.1.1). Exported classes only: each product defines its own prefixed tags.
import { LiquidAreaPicker } from './area';
import { LiquidDevicePicker } from './device';
import { LiquidEntityPicker } from './entity';
import { LiquidIconPicker } from './icon';
import { LiquidLabelPicker } from './label';
import { LiquidNavigationField } from './navigation';

export * from './area';
export * from './base';
export * from './combobox';
export * from './device';
export * from './entity';
export * from './icon';
export * from './label';
export * from './loader';
export * from './navigation';
export * from './registry';

/** Every picker element by key, for a product to define under its own prefix with pickerTag() (D-5). */
export const PICKER_ELEMENTS = {
  entity: LiquidEntityPicker,
  area: LiquidAreaPicker,
  device: LiquidDevicePicker,
  label: LiquidLabelPicker,
  icon: LiquidIconPicker,
  navigation: LiquidNavigationField,
} as const;

export type PickerKey = keyof typeof PICKER_ELEMENTS;

/** The tag a product defines each picker under, by key (the action editor's `tags`). */
export type PickerTags = Record<PickerKey, string>;

/**
 * The tag of picker `key` under the product's `prefix`: `liquid-home` and `entity` give `liquid-home-entity-picker`,
 * `navigation` gives `liquid-home-navigation-field`. So two products on one page never define the same tag.
 */
export function pickerTag(prefix: string, key: PickerKey): string {
  return `${prefix}-${key}-${key === 'navigation' ? 'field' : 'picker'}`;
}

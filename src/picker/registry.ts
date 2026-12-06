import type { HomeAssistant, LabelRegistryEntry } from '../types';

/**
 * The label registry for the fallback label picker (plan 2.1.1, D-7, F-6): one `config/label_registry/list` call per
 * editor open (the label picker calls it once when it connects); null when `callWS` is absent or the call is refused,
 * fails or answers something that is not a list (the label row then becomes a comma-separated id field). Nothing is
 * logged. Entities, devices and areas come from `hass.entities`, `hass.devices` and `hass.areas` directly.
 */
export async function readLabels(hass: HomeAssistant | undefined): Promise<LabelRegistryEntry[] | null> {
  if (typeof hass?.callWS !== 'function') return null;
  try {
    const list = await hass.callWS<unknown>({ type: 'config/label_registry/list' });
    if (!Array.isArray(list)) return null;
    return list.filter(
      (l): l is LabelRegistryEntry => !!l && typeof (l as LabelRegistryEntry).label_id === 'string' && typeof (l as LabelRegistryEntry).name === 'string',
    );
  } catch {
    return null;
  }
}

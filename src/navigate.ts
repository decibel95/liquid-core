import { navigate } from './actions';

/**
 * Go to Home Assistant's history page for an entity, matching HA 2026.11's own navigate() (checked in the
 * shipped frontend): `history.pushState({ from: location.pathname }, '', url)`, then a `location-changed`
 * event (bubbles, composed, detail `{ replace: false }`). `from` is what HA's back arrow reads
 * (`history.state?.from !== undefined` means it can go back instead of taking its fallback). The page is not reloaded.
 * Dispatched on `window`; HA fires on its mainWindow, which differs only when the card runs in a popup window.
 * Not matched: HA's dialog handling and its unsaved-changes guards (a dirty editor does not get to veto the jump).
 * `el` is the calling element; HA's frontend listens on window, so it only documents who asked.
 */
export function openHistory(el: EventTarget | null | undefined, entityId: string): void {
  openHistoryFor(el, { entity_id: entityId });
}

/**
 * Go to Home Assistant's history page with any query, the same way as openHistory (through navigate() in actions.ts),
 * for example `{ device_id: id }` for a whole device (D-11). Keys and values are encoded; an array value becomes one
 * comma-separated list under its key (`{ entity_id: ['a', 'b'] }` gives `entity_id=a%2Cb`), the form HA's history
 * panel reads.
 */
export function openHistoryFor(_el: EventTarget | null | undefined, query: Record<string, string | string[]>): void {
  const params = Object.entries(query)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(Array.isArray(value) ? value.join(',') : value)}`)
    .join('&');
  navigate(`/history?${params}`);
}

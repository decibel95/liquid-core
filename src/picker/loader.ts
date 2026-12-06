/** The one result per document (D-6): no retry loop. */
let loading: Promise<boolean> | undefined;

/** An entity id for the throwaway tile card: the tile only needs a string to build its element and its editor. */
const TILE_ENTITY = 'sun.sun';

interface CardHelpers {
  createCardElement(config: Record<string, unknown>): HTMLElement;
}

/**
 * Make HA's `ha-selector` available (plan 2.1.1, D-6): true at once when it is defined; else, when
 * `window.loadCardHelpers` exists, the tile editor load trick (`createCardElement({ type: 'tile' })`, then the card's
 * static `getConfigElement()`, whose editor imports `ha-form` and so `ha-selector`; V0 (a)), then
 * `customElements.whenDefined('ha-selector')`, the whole chain raced against `timeoutMs`. Any throw, a missing
 * `loadCardHelpers` or the timeout resolves false, and the pickers draw their own combobox. Cached once per document;
 * a false result logs one fixed `console.warn` without data.
 */
export function loadHaSelectors(timeoutMs = 3000): Promise<boolean> {
  if (customElements.get('ha-selector')) return Promise.resolve(true);
  loading ??= race(timeoutMs).then((ok) => {
    if (!ok) console.warn('liquid-core: Home Assistant selectors are not available, the built-in pickers are used');
    return ok;
  });
  return loading;
}

async function race(timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([viaTileEditor(), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function viaTileEditor(): Promise<boolean> {
  const load = (window as unknown as { loadCardHelpers?: () => Promise<CardHelpers> }).loadCardHelpers;
  if (typeof load !== 'function') return false;
  const helpers = await load();
  const card = helpers.createCardElement({ type: 'tile', entity: TILE_ENTITY });
  const ctor = card.constructor as { getConfigElement?: () => Promise<unknown> };
  if (typeof ctor.getConfigElement !== 'function') return false;
  await ctor.getConfigElement();
  await customElements.whenDefined('ha-selector');
  return true;
}

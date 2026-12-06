import type { ConfirmOptions } from './confirm';
import { coreT, haLocalize, type I18n } from './i18n';
import type { ActionConfig, ActionKey, ActionKeys, ActionName, ConfirmationConfig, HomeAssistant } from './types';

/**
 * The action handler (Liquid Home 0.6 plan 2.1.1; P5-TOK-14, P5-CHO-16 A). HA's tile action keys and schema: `sheet`
 * (ours), `more-info`, `toggle`, `navigate`, `url`, `perform-action` (alias `call-service`), `choice` (ours, Liquid Home
 * 0.7, D-12) and `none`, each with an optional `confirmation`. Core registers no element, so the product injects what
 * it draws (ActionHost). Defaults are product policy: the product passes them to resolveAction().
 *
 * Nothing here logs service data or error text: the only console output is the one fixed warning of normalizeAction()
 * for an action we do not offer.
 */

/** HA's haptic type names, fired as the `haptic` event; the browser ignores it, the companion app vibrates. */
export type HapticType = 'success' | 'warning' | 'failure' | 'light' | 'medium' | 'heavy' | 'selection';

/**
 * What handleAction() reports: `ok: false` when the action could not run (no entity, refused URL, rejected call). A
 * confirmation the user dismissed is not a failure: it resolves `ok: true` and runs nothing.
 */
export interface ActionResult {
  ok: boolean;
}

/** One service call: the domain may differ from the entity's (a group toggles through `homeassistant`). */
export interface ServiceRef {
  domain: string;
  service: string;
}

/**
 * The product's injection into handleAction() (D-5): core registers no custom element, so the sheet, the confirm panel
 * and the toast are the product's.
 */
export interface ActionHost {
  /**
   * Open the product's sheet for `entityId`. `returnTo` is the element that started the action; focus goes back to it
   * when the sheet closes. A product without a sheet for that domain passes a `more-info` action instead (D-13).
   */
  openSheet(entityId: string, returnTo?: HTMLElement): void;
  /**
   * Ask for confirmation in the product's sheet (confirm mode, P5-CHO-18 A); resolves true on OK, false on Cancel,
   * Escape, close or backdrop. `returnTo` is the element that started the action; focus goes back to it when the panel
   * closes (a host that ignores it still type-checks).
   */
  confirm(opts: ConfirmOptions, returnTo?: HTMLElement): Promise<boolean>;
  /** Show a short message (Home fires HA's `hass-notification`). Never receives service data or error text. */
  toast(message: string): void;
  /**
   * Open the product's choice list for the select or input_select `entityId`, anchored to `returnTo` (the element that
   * started the action; focus goes back to it when the list closes). Optional: a host without it runs `more-info` for a
   * `choice` action (D-12).
   */
  openChoice?(entityId: string, returnTo: HTMLElement): void;
  /** The product's i18n, so product overrides of `core.*` strings apply. Default: core strings only. */
  i18n?: Pick<I18n, 't'>;
}

const ACTIONS: readonly string[] = ['sheet', 'more-info', 'toggle', 'navigate', 'url', 'perform-action', 'call-service', 'choice', 'none'];
/** The domains a `choice` action opens the choice list for (D-12); any other runs as `more-info`. */
const CHOICE_DOMAINS: readonly string[] = ['select', 'input_select'];
/** HA actions we do not offer (P5-CHO-16 A): they run nothing. */
const UNSUPPORTED: readonly string[] = ['assist', 'fire-dom-event'];
const warned = new Set<string>();

function known(name: unknown): ActionName | undefined {
  if (typeof name !== 'string') return undefined;
  if (ACTIONS.includes(name)) return name as ActionName;
  if (!UNSUPPORTED.includes(name)) return undefined;
  // One fixed line per name and page; the name is one of the two constants above, never other config data.
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`liquid-core: the action '${name}' is not supported and runs nothing`);
  }
  return 'none';
}

/**
 * One raw action value from a card config to an ActionConfig. A bare string (`tap_action: sheet`) becomes
 * `{ action: 'sheet' }` (no `config_version` bump, P5-CHO-16 A); `assist` and `fire-dom-event` become `none` with a
 * console warning (once per name and page); anything unknown, empty or not an object or string is undefined. An object
 * is copied (shallow), never changed.
 */
export function normalizeAction(raw: unknown): ActionConfig | undefined {
  if (typeof raw === 'string') {
    const name = known(raw);
    return name ? { action: name } : undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const name = known((raw as { action?: unknown }).action);
  if (!name) return undefined;
  return name === 'none' ? { action: 'none' } : { ...(raw as ActionConfig), action: name };
}

/**
 * The action for `key` of a card config: the normalised user value when set, else `defaults[key]`, else `{ action: 'none' }`.
 * The defaults are the product's (Home: P5-CHO-17, plan 2.4.8). An unknown user value falls back to the default.
 */
export function resolveAction(cfg: ActionKeys | undefined, key: ActionKey, defaults: Partial<Record<ActionKey, ActionConfig>>): ActionConfig {
  return normalizeAction(cfg?.[key]) ?? defaults[key] ?? { action: 'none' };
}

/** True when the action does something (set and not `none`): what the gesture recogniser's `hasHold` and `hasDoubleTap` read. */
export function hasAction(action: ActionConfig | undefined): boolean {
  return !!action && action.action !== 'none';
}

/** HA's STATES_OFF: a toggle from one of these turns on. */
const STATES_OFF: readonly string[] = ['closed', 'locked', 'off'];

/**
 * The service a `toggle` calls for an entity in `state`, HA's table (research-ha 3.2): button and input_button `press`;
 * scene `turn_on`; lock `unlock` when locked, else `lock`; cover `open_cover` when closed, else `close_cover`; valve
 * `open_valve` or `close_valve` the same way; group through the `homeassistant` domain; everything else `turn_on` from
 * an off state (`closed`, `locked`, `off`) and `turn_off` otherwise.
 */
export function toggleService(domain: string, state: string): ServiceRef {
  const on = STATES_OFF.includes(state);
  switch (domain) {
    case 'button':
    case 'input_button':
      return { domain, service: 'press' };
    case 'scene':
      return { domain, service: 'turn_on' };
    case 'lock':
      return { domain, service: on ? 'unlock' : 'lock' };
    case 'cover':
      return { domain, service: on ? 'open_cover' : 'close_cover' };
    case 'valve':
      return { domain, service: on ? 'open_valve' : 'close_valve' };
    default:
      return { domain: domain === 'group' ? 'homeassistant' : domain, service: on ? 'turn_on' : 'turn_off' };
  }
}

/**
 * Go to `path` inside Home Assistant without a reload, HA's own convention: `history.pushState({ from: location.pathname },
 * '', path)`, or with `replace` `history.replaceState` that keeps the replaced entry's `root` (HA, fe-20261028.6
 * common/navigate.ts:218-222) and `from` (so HA's back arrow still works), then a `location-changed` event `{ replace }` (bubbles, composed) on `window`. openHistoryFor() runs on it.
 * The caller checks the path (handleAction() allows same-origin paths only).
 */
export function navigate(path: string, replace = false): void {
  const { history, location } = window;
  if (replace) {
    const prev = history.state as { root?: unknown; from?: unknown } | null;
    const state: { root?: true; from?: unknown } = {};
    if (prev?.root) state.root = true;
    if (prev?.from !== undefined) state.from = prev.from;
    history.replaceState(Object.keys(state).length ? state : null, '', path);
  } else {
    history.pushState({ from: location.pathname }, '', path);
  }
  window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace }, bubbles: true, composed: true }));
}

/** Fire HA's `haptic` event (bubbles, composed, detail the type name) from `el`. */
export function fireHaptic(el: EventTarget, type: HapticType): void {
  el.dispatchEvent(new CustomEvent('haptic', { detail: type, bubbles: true, composed: true }));
}

/** A path on this origin: starts with `/` and resolves to the page's own origin (so `//host` and `/\host` do not). */
function samePath(raw: string): string | undefined {
  if (!raw.startsWith('/')) return undefined;
  try {
    const u = new URL(raw, window.location.href);
    return u.origin === window.location.origin ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A navigate target on this origin, as HA navigates it: absolute, relative, `#hash` and `?query` paths resolved against
 * the page; anything that resolves elsewhere (`//host`, `/\host`, another origin, `javascript:`) or to another scheme
 * with the same origin (`blob:`, which pushState refuses) is undefined.
 */
function sameOrigin(raw: string): string | undefined {
  try {
    const { location } = window;
    const u = new URL(raw, location.href);
    const web = u.protocol === 'http:' || u.protocol === 'https:';
    return web && u.protocol === location.protocol && u.origin === location.origin ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** The url action's allowlist (D-7): an absolute http or https URL as written, or a same-origin path. Else undefined. */
function allowedUrl(raw: string): string | undefined {
  if (!/^https?:\/\//i.test(raw)) return samePath(raw);
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The navigate action's rule (sameOrigin above, the check handleAction() applies before it navigates), for an editor
 * hint: the resolved href when `raw` is a string that resolves to this origin over http or https (absolute, relative,
 * `#hash` and `?query` paths), else undefined. An empty string resolves to the page itself; handleAction() refuses it
 * earlier as a missing path.
 */
export function safeNavigatePath(raw: unknown): string | undefined {
  return typeof raw === 'string' ? sameOrigin(raw) : undefined;
}

/**
 * The url action's allowlist (allowedUrl above, D-7), for an editor hint: the href when `raw` is a string holding an
 * absolute http or https URL, or a path starting with `/` on this origin; else undefined. Relative, `#hash` and
 * `?query` paths are refused here (F-4), unlike safeNavigatePath().
 */
export function safeUrl(raw: unknown): string | undefined {
  return typeof raw === 'string' ? allowedUrl(raw) : undefined;
}

/** `perform_action` (or its alias `service`) split as HA does (`split('.', 2)`), both parts required. */
function serviceOf(a: ActionConfig): ServiceRef | undefined {
  const name = a.perform_action ?? a.service;
  if (typeof name !== 'string') return undefined;
  const [domain, service] = name.split('.', 2);
  return domain && service ? { domain, service } : undefined;
}

type Localize = (key: string, ...args: unknown[]) => string;

/** A translation, or '' when there is none (missing function, unknown key, the key echoed back, a throw). */
function say(localize: Localize | undefined, key: string, args?: Record<string, string>): string {
  try {
    const v = args ? localize?.(key, args) : localize?.(key);
    return typeof v === 'string' && v !== key ? v : '';
  } catch {
    return '';
  }
}

/**
 * The `{action}` name of the confirmation text, as HA builds it (handle-action.ts:72-80): for a perform-action service
 * HA lists in `hass.services`, "<Domain>: <Service>" from HA's translations (loaded first with loadBackendTranslation,
 * facts (e)), where the domain falls back to the domain id and the service to the name HA lists, then the service id;
 * for an unlisted service `domain.service`; for other actions HA's editor name of the action (`sheet` takes HA's name of
 * `more-info`), else the action name. `choice` is ours, not HA's: the core string `core.action.actionChoice` through
 * `t` (BH-B 8).
 */
async function actionLabel(hass: HomeAssistant, a: ActionConfig, t: (key: string) => string): Promise<string> {
  if (a.action === 'choice') return t('core.action.actionChoice');
  if (a.action !== 'perform-action' && a.action !== 'call-service') {
    const name = a.action === 'sheet' ? 'more-info' : a.action;
    return haLocalize(hass, `ui.panel.lovelace.editor.action-editor.actions.${name}`) || name;
  }
  const ref = serviceOf(a);
  if (!ref) return a.action;
  const fallback = `${ref.domain}.${ref.service}`;
  const listed = hass.services?.[ref.domain]?.[ref.service] as { name?: unknown; description_placeholders?: unknown } | undefined;
  if (!listed) return fallback;
  try {
    let localize: Localize | undefined = hass.localize?.bind(hass);
    const load = hass.loadBackendTranslation;
    if (typeof load === 'function') {
      await load.call(hass, 'title', ref.domain);
      const fresh = await load.call(hass, 'services', ref.domain);
      if (typeof fresh === 'function') localize = fresh;
    }
    const placeholders = listed.description_placeholders;
    const title = say(localize, `component.${ref.domain}.title`) || ref.domain;
    const service =
      say(localize, `component.${ref.domain}.services.${ref.service}.name`, placeholders && typeof placeholders === 'object' ? (placeholders as Record<string, string>) : undefined) ||
      (typeof listed.name === 'string' && listed.name) ||
      ref.service;
    return `${title}: ${service}`;
  } catch {
    return fallback;
  }
}

/** The confirmation words: the config's own, else HA's (through hass.localize), else the core strings. */
async function confirmWords(hass: HomeAssistant, a: ActionConfig, conf: ConfirmationConfig, host: ActionHost): Promise<ConfirmOptions> {
  const t = (key: string, vars?: Record<string, string>) => (host.i18n?.t ?? coreT)(hass, key, vars);
  const own = conf === true ? {} : conf;
  let text = own.text;
  if (!text) {
    const action = await actionLabel(hass, a, t);
    text = say(hass.localize?.bind(hass), 'ui.panel.lovelace.cards.actions.action_confirmation', { action }) || t('core.confirm.text', { action });
  }
  return {
    title: own.title || haLocalize(hass, 'ui.dialogs.generic.default_confirmation_title') || t('core.confirm.title'),
    text,
    confirmText: own.confirm_text || haLocalize(hass, 'ui.common.ok') || t('core.confirm.ok'),
    dismissText: own.dismiss_text || haLocalize(hass, 'ui.common.cancel') || t('core.confirm.cancel'),
    closeLabel: t('core.close'),
  };
}

/** Exempt only when the logged-in user's id is listed; no user means not exempt (facts (c)). */
function exempt(hass: HomeAssistant, conf: ConfirmationConfig): boolean {
  const id = hass.user?.id;
  if (conf === true || typeof id !== 'string' || !id || !Array.isArray(conf.exemptions)) return false;
  return conf.exemptions.some((e) => e?.user === id);
}

/**
 * One service call: haptic `light` when sent, awaited; a throw or rejection is `ok: false`, never logged. No toast and
 * no haptic of ours then: HA's callService already shows its own error toast (notifyOnError, BH-A 3).
 */
async function call(el: HTMLElement, send: () => Promise<unknown> | void): Promise<ActionResult> {
  fireHaptic(el, 'light');
  try {
    await send();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Run one action for `entityId` from the element `el` that started it. Order: the confirmation first (skipped when
 * `hass.user.id` is in `exemptions`; haptic `warning`; never asked for `none`; `host.confirm(opts, el)` so focus returns
 * to `el`), then the action:
 * - `more-info`: `hass-more-info` `{ entityId: action.entity ?? entityId }` (bubbles, composed); no entity: toast and haptic `failure`.
 * - `choice` (D-12): `host.openChoice(id, el)` for a select or input_select `id` (`action.entity ?? entityId`) when the
 *   host has `openChoice`; any other domain, or a host without it, runs as `more-info`. No entity: toast and haptic
 *   `failure`.
 * - `sheet`: `host.openSheet(entityId, el)`; no entity: toast and haptic `failure`.
 * - `toggle`: toggleService() then `hass.callService(domain, service, { entity_id })`, awaited; haptic `light`; no
 *   entity or no state: toast; a rejection resolves `{ ok: false }`.
 * - `navigate`: a cancelable `hass-navigate` `{ path, replace }` (bubbles, composed) on `el`; when not prevented,
 *   navigate() (HA has no listener, facts (a), so the fallback runs). No path: toast. Absolute, relative, `#hash` and
 *   `?query` paths run when they resolve to this origin; anything else is refused with a toast.
 * - `url`: `window.open(url, '_blank', 'noopener,noreferrer')` for http, https or a path starting with `/` only (D-7);
 *   any other scheme is refused with a toast.
 * - `perform-action` / `call-service`: `hass.callService(domain, service, data ?? service_data, target)`, awaited; haptic
 *   `light`; a rejection resolves `{ ok: false }`. The payload is never logged or put in error text (D-8).
 * - `none`: nothing.
 * A bare action name goes through normalizeAction() first; undefined runs nothing. A failure before any call (no
 * entity, no path or URL, a refused URL, no service) is `ok: false` plus a toast of a fixed core string and haptic
 * `failure`. A rejected service call is `ok: false` with neither: HA's callService shows its own error toast. A
 * dismissed (or rejected) confirmation is `ok: true` and runs nothing.
 */
export async function handleAction(
  el: HTMLElement,
  hass: HomeAssistant,
  entityId: string | undefined,
  action: ActionConfig | ActionName | undefined,
  host: ActionHost,
): Promise<ActionResult> {
  const a = normalizeAction(action);
  if (!a || a.action === 'none') return { ok: true };
  const fail = (key: string): ActionResult => {
    host.toast((host.i18n?.t ?? coreT)(hass, key));
    fireHaptic(el, 'failure');
    return { ok: false };
  };

  if (a.confirmation && !exempt(hass, a.confirmation)) {
    fireHaptic(el, 'warning');
    let ok = false;
    try {
      ok = (await host.confirm(await confirmWords(hass, a, a.confirmation, host), el)) === true;
    } catch {
      // A confirm panel that failed counts as dismissed: nothing runs, and handleAction() never rejects for it.
    }
    if (!ok) return { ok: true };
  }

  switch (a.action) {
    case 'choice':
    case 'more-info': {
      const id = a.entity ?? entityId;
      if (!id) return fail('core.action.noEntity');
      if (a.action === 'choice' && host.openChoice && CHOICE_DOMAINS.includes(id.split('.', 1)[0])) {
        host.openChoice(id, el);
        return { ok: true };
      }
      el.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: id }, bubbles: true, composed: true }));
      return { ok: true };
    }
    case 'sheet': {
      if (!entityId) return fail('core.action.noEntity');
      host.openSheet(entityId, el);
      return { ok: true };
    }
    case 'toggle': {
      const state = entityId ? hass.states[entityId]?.state : undefined;
      if (!entityId || typeof state !== 'string') return fail('core.action.noEntity');
      const ref = toggleService(entityId.split('.', 1)[0], state);
      return call(el, () => hass.callService(ref.domain, ref.service, { entity_id: entityId }));
    }
    case 'navigate': {
      const path = a.navigation_path;
      if (typeof path !== 'string' || !path) return fail('core.action.noPath');
      if (!sameOrigin(path)) return fail('core.action.urlRefused');
      const replace = a.navigation_replace === true;
      const ev = new CustomEvent('hass-navigate', { detail: { path, replace }, bubbles: true, composed: true, cancelable: true });
      if (el.dispatchEvent(ev)) navigate(path, replace);
      return { ok: true };
    }
    case 'url': {
      const raw = a.url_path;
      if (typeof raw !== 'string' || !raw) return fail('core.action.noUrl');
      const url = allowedUrl(raw);
      if (!url) return fail('core.action.urlRefused');
      window.open(url, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    case 'perform-action':
    case 'call-service': {
      const ref = serviceOf(a);
      if (!ref) return fail('core.action.noAction');
      return call(el, () => hass.callService(ref.domain, ref.service, a.data ?? a.service_data, a.target));
    }
    default:
      return { ok: true };
  }
}

/** Minimal subset of the Home Assistant frontend types used by the card. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed?: string;
  last_updated?: string;
}

export interface HassEntityRegistryEntry {
  entity_id: string;
  device_id?: string | null;
  platform: string;
  translation_key?: string | null;
  entity_category?: string | null;
  hidden?: boolean;
  display_precision?: number | null;
  area_id?: string | null;
  name?: string | null;
  /** Set by HA when a user or integration hid the entity. */
  hidden_by?: string | null;
  /** Disabled entities normally never reach the frontend registry; checked anyway. */
  disabled_by?: string | null;
}

export interface HassArea {
  area_id: string;
  name: string;
  floor_id?: string | null;
}

/** A label as the label picker shows it (HA's label registry, the fields core reads). */
export interface HassLabel {
  label_id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
}

/** One entry of HA's `config/label_registry/list` answer (Liquid Home 0.7, D-7). */
export interface LabelRegistryEntry extends HassLabel {
  description?: string | null;
  /** HA's creation and change times, as numbers; core does not read them. */
  created_at?: number;
  modified_at?: number;
}

export interface HassFloor {
  floor_id: string;
  name: string;
  level?: number | null;
}

export interface HassDevice {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  via_device_id?: string | null;
  area_id?: string | null;
  /** The parent of a child device (HA 2026.9 and newer, research-ha 6.1); absent or null on a top level device. */
  parent_device_id?: string | null;
  /** Set when the device is disabled in the device registry (for example `user` or `integration`); null when enabled. */
  disabled_by?: string | null;
}

/** The two connection events liquid-core listens to. */
export type HaConnectionEvent = 'ready' | 'disconnected';

/**
 * The part of home-assistant-js-websocket's `Connection` (`hass.connection`) that liquid-core uses. Structural, so core has
 * no dependency on that library; the real `Connection` of every HA frontend from 2025.1 (js-websocket 9.4.0) is assignable.
 *
 * Behaviour of the real connection that callers must respect (liquid-home-0.5-facts.md, js-websocket `lib/connection.ts`):
 * - Always subscribe with `{ resubscribe: false }` and rebuild on `ready` yourself; library resubscription reuses the
 *   original message, so a `history/stream` would come back with a stale `start_time`.
 * - Never subscribe between `disconnected` and `ready`. On 9.4.0 such a subscribe has no socket to wait for, the send
 *   error is swallowed and the promise never settles; wait for the `ready` event instead (9.8.0 and newer wait for the
 *   socket themselves, waiting for `ready` is harmless there).
 * - On 9.4.0 a `resubscribe: false` subscribe still pending at a disconnect never settles; on 9.8.0 and newer it rejects.
 *   Drop it on `disconnected`, never await it, and ignore a late result.
 * - On 9.4.0 an unsubscribe function of the old socket, called after the reconnect, sends the old id on the new socket
 *   (ids restart at 1) and can cancel an unrelated new subscription. Drop every stored unsubscribe on `disconnected`
 *   without calling it.
 */
export interface HaConnectionLike {
  /**
   * Send `msg` (it carries `type`) and call `callback` for every event the subscription delivers. Resolves to the
   * unsubscribe function once HA has acknowledged the subscription; rejects with `{ code, message }` (for example
   * `unknown_command` when the `history` integration is not loaded yet).
   */
  subscribeMessage<T>(
    callback: (msg: T) => void,
    msg: { type: string; [key: string]: unknown },
    options?: { resubscribe?: boolean },
  ): Promise<() => Promise<void>>;
  /** One command and its result; rejects with `{ code, message }`. */
  sendMessagePromise<T>(msg: { type: string; [key: string]: unknown }): Promise<T>;
  /** The real Connection has this getter (js-websocket 9.4.0 and newer); without it the connection counts as up. */
  readonly connected?: boolean;
  addEventListener(event: HaConnectionEvent, listener: () => void): void;
  removeEventListener(event: HaConnectionEvent, listener: () => void): void;
}

/** One part of a formatted state (`hass.formatEntityStateToParts`): the number, the unit, or the text between them. */
export interface HassValuePart {
  type: 'value' | 'unit' | 'literal';
  value: string;
}

/** The target of a service call (HA's `HassServiceTarget`): each key takes one id or a list. */
export interface HassServiceTarget {
  entity_id?: string | string[];
  device_id?: string | string[];
  area_id?: string | string[];
  floor_id?: string | string[];
  label_id?: string | string[];
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities: Record<string, HassEntityRegistryEntry>;
  devices: Record<string, HassDevice>;
  areas?: Record<string, HassArea>;
  floors?: Record<string, HassFloor>;
  config: {
    unit_system: { temperature: string };
    version?: string;
    /** Loaded integrations, for example `history` and `recorder` (HassConfig.components). */
    components?: string[];
    /** HA's configured IANA time zone, for example `Europe/Amsterdam` (HassConfig.time_zone). */
    time_zone?: string;
  };
  locale?: {
    language?: string;
    number_format?: string;
    /**
     * The user's time zone mode (frontend `TimeZone` enum), not a zone name: `server` means `config.time_zone`, `local`
     * means the browser's zone (D-27).
     */
    time_zone?: 'local' | 'server';
  };
  themes?: { darkMode?: boolean } | unknown;
  selectedTheme?: unknown;
  language?: string;
  /** Home Assistant's own translations; an empty string when the key is unknown. */
  localize?(key: string, ...args: unknown[]): string;
  /** The logged-in user (`hass.user`); `id` is what a confirmation's `exemptions` list is matched against (plan 2.1.1). */
  user?: { id: string; is_admin?: boolean };
  /** An absolute URL for a path on this Home Assistant instance (`hass.hassUrl`). */
  hassUrl?(path: string): string;
  /** Loads a backend translation category and resolves to a localize function (`hass.loadBackendTranslation`). */
  loadBackendTranslation?(category: string, integration?: string | string[], configFlow?: boolean): Promise<(key: string, ...args: unknown[]) => string>;
  /** The services HA lists, by domain and service name (`hass.services`). */
  services?: Record<string, Record<string, unknown>>;
  formatEntityState?(stateObj: HassEntity, state?: string): string;
  /** The formatted state in parts (HA 2026.3 and newer; absent on 2025.1). */
  formatEntityStateToParts?(stateObj: HassEntity, state?: string): HassValuePart[];
  formatEntityAttributeValue?(stateObj: HassEntity, attribute: string, value?: unknown): string;
  callWS?<T>(msg: Record<string, unknown>): Promise<T>;
  /** The websocket connection (js-websocket `Connection`); what the history module subscribes on. */
  connection?: HaConnectionLike;
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    /** HA's service target (the fourth argument of `hass.callService`); used by the perform-action action. */
    target?: HassServiceTarget,
  ): Promise<unknown> | void;
}

export interface LovelaceCardEditor extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: unknown): void;
}

/**
 * The action names of a card's action keys (plan 2.1.1, P5-TOK-14): HA's own plus `sheet` and `choice` (ours). `choice`
 * opens the choice list of a select or input_select (Liquid Home 0.7, D-12). `call-service` is the old name of
 * `perform-action`. `assist` and `fire-dom-event` are not offered (P5-CHO-16 A): normalizeAction() turns them into `none`.
 */
export type ActionName = 'sheet' | 'more-info' | 'toggle' | 'navigate' | 'url' | 'perform-action' | 'call-service' | 'choice' | 'none';

/**
 * Ask before an action runs: `true` uses HA's words, an object sets them. A user whose id is in `exemptions` is not asked
 * (the key is `exemptions`, as HA's).
 */
export type ConfirmationConfig =
  | true
  | {
      text?: string;
      title?: string;
      confirm_text?: string;
      dismiss_text?: string;
      exemptions?: { user: string }[];
    };

/** One action, HA's `ActionConfig` schema plus `sheet`. Aliases are kept as written; handleAction() reads both. */
export interface ActionConfig {
  action: ActionName;
  /** `more-info`: another entity than the card's. */
  entity?: string;
  /** `navigate`: the path inside HA, for example `/lovelace/rooms`. */
  navigation_path?: string;
  /** `navigate`: replace the history entry instead of pushing one. */
  navigation_replace?: boolean;
  /** `url`: http, https or a path starting with `/` (D-7). */
  url_path?: string;
  /** `perform-action`: `domain.service`. */
  perform_action?: string;
  /** Alias of `perform_action` (`call-service`). */
  service?: string;
  target?: HassServiceTarget;
  data?: Record<string, unknown>;
  /** Alias of `data`. */
  service_data?: Record<string, unknown>;
  confirmation?: ConfirmationConfig;
}

/** The six action keys of a tile or badge config (P5-TOK-14). */
export type ActionKey = 'tap_action' | 'hold_action' | 'double_tap_action' | 'icon_tap_action' | 'icon_hold_action' | 'icon_double_tap_action';

/** The action keys as a card config holds them: an ActionConfig or a bare action name (`tap_action: sheet`). */
export type ActionKeys = Partial<Record<ActionKey, ActionConfig | ActionName>>;

import { SPARKLINE } from '../tokens';
import type { HaConnectionLike, HassEntity, HomeAssistant } from '../types';
import { fetchStatisticsSeries } from './statistics';
import { expireSeries, historyStreamRequest, mergeStreamMessage, stateValue, type StreamSeries } from './stream';
import { seriesKey, seriesWindow, type HistoryStreamMessage, type SeriesPoint, type SeriesRequest, type SeriesSnapshot, type SeriesSource } from './types';

/** Called with the key's new snapshot, at most once per animation frame per key. */
export type SeriesListener = (snapshot: SeriesSnapshot) => void;

const hubs = new WeakMap<HaConnectionLike, HistoryHub>();

const HOUR = 3_600_000;
/** The window slide and staleness check period. */
const TICK_MS = 60_000;
/** A raw key whose newest point lags `last_changed` by more than this lost its stream (HA queue overflow). */
const STALE_MS = 120_000;
/**
 * The delays of the fast retries after `unknown_command` (HA restarting: `history` loads about a second after the
 * websocket is back) and after any failed fetch of a warm statistics key. Once they are used up the 60 s tick retries.
 */
const RETRY_MS = [2_000, 4_000, 8_000, 16_000] as const;
/** The most warm snapshots a hub keeps (SPARKLINE.warmMs); the oldest goes first. */
const WARM_MAX = 128;
/** Revisions are unique over every key and hub, so a consumer that switches keys can memoise on the revision alone. */
let revisions = 0;

type Unsubscribe = () => Promise<void>;
type SeriesError = NonNullable<SeriesSnapshot['error']>;

/** One acquire: the listener it notifies. A listener may hold several keys (a consumer switching windows). */
interface Consumer {
  listener: SeriesListener;
}

/** One open key. Closed keys are never reused: a later acquire opens a new one. */
interface Key {
  readonly key: string;
  readonly entityId: string;
  /** The requested window and source (seriesWindow). */
  readonly hours: number;
  readonly source: SeriesSource;
  /** Statistics keys: the sensor's state class. */
  readonly stateClass: string;
  readonly consumers: Set<Consumer>;
  snapshot: SeriesSnapshot;
  closed: boolean;
  grace?: ReturnType<typeof setTimeout>;
  /** Hours of the raw stream: the key's for raw keys, SPARKLINE.rawMaxHours for an empty statistics key, else 0. */
  streamHours: number;
  /** The merged stream of the current subscription; undefined until its first event and while rebuilding. */
  stream?: StreamSeries;
  /** Grows on every (re)subscribe, stop and disconnect; events and results of an older generation are ignored. */
  streamGen: number;
  /** The unsubscribe of the current subscription on the current socket. */
  unsub?: Unsubscribe;
  /** As streamGen, for statistics fetches. */
  fetchGen: number;
  fetchedAt: number;
  /** The last statistics rows, without the "now" point. */
  rows?: readonly SeriesPoint[];
  /** The `hass.states` object the "now" point was taken from. */
  stateObj?: HassEntity;
  /**
   * Set by a failed subscribe or fetch, cleared by restart() and by the next success. `unknown_command`: retried when
   * `hass.config.components` gains the component (`history` for a raw stream, `recorder` for statistics), after the
   * RETRY_MS delays and on the tick unless the components lack it. Any other error of a ready key's raw stream: retried
   * on the tick; of a ready statistics key without rows (a warm line): after the RETRY_MS delays and on the tick. A failed
   * fetch of a key with a raw stream leaves it alone (the stream carries the line). The tick and the fast retries run
   * only while the key has no stream.
   */
  retry: boolean;
  /** The pending fast retry (RETRY_MS) after `unknown_command` or a failed fetch of a warm statistics key; at most one per key. */
  backoff?: ReturnType<typeof setTimeout>;
  /** How many RETRY_MS delays were scheduled since the last success or `ready`. */
  backoffStep: number;
}

/** The last line of a closed key, kept until `until` (SPARKLINE.warmMs). It holds no subscription and no timer. */
interface Warm {
  readonly snapshot: SeriesSnapshot;
  readonly until: number;
}

const pageVisible = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

const noop = (): void => undefined;

/** Call an unsubscribe of the current socket; its own failure (socket closing meanwhile) is of no interest. */
function unsubscribe(unsub: Unsubscribe): void {
  try {
    unsub().catch(noop);
  } catch {
    // a synchronous throw means the same: nothing left to cancel
  }
}

function toError(err: unknown): SeriesError {
  const e = (err ?? {}) as { code?: unknown; message?: unknown };
  return { code: e.code === undefined ? 'unknown_error' : String(e.code), message: e.message === undefined ? '' : String(e.message) };
}

/**
 * One registry of history keys per websocket connection (GD15, plan 2.1.2). A key is seriesKey(entityId, hours, source)
 * of seriesWindow(request.hours, stateClass); every consumer of a key shares one source, so N cards of one entity and
 * window cost one `history/stream` (raw) or one statistics fetch per hour (statistics). No multi-entity batching (D-7).
 *
 * Contract (C1 implements, test/history/ asserts):
 * - `acquire` opens the source on the first acquire of a key. A later acquire of an open key calls `onChange`
 *   synchronously, before `acquire` returns, with the cached snapshot, then shares live updates.
 * - The returned `release` is idempotent. On the last release the key stays open SPARKLINE.graceMs and keeps collecting
 *   live points; an acquire within the grace reuses it; after the grace it unsubscribes and drops its data.
 * - Raw keys subscribe with `{ resubscribe: false }`, only while the connection is ready (HaConnectionLike). On
 *   `disconnected` every stored unsubscribe and every pending subscribe is dropped without being called or awaited; on
 *   `ready` every live key is rebuilt with a fresh `start_time`. During the rebuild listeners keep the last snapshot
 *   (no empty flash, GD6); the rebuilt stream's first historical event replaces it.
 * - `unknown_command` puts the key in `error` and retries when `hass.config.components` (seen through updateHass)
 *   gains the component the retry needs (`history` for a raw stream, `recorder` for statistics); while the components
 *   do not lack it (no change will come) it retries after 2, 4, 8 and 16 s (one pending retry per key, only while
 *   connected; dropped on close, `disconnected` and `ready`), then on the 60 s tick. After an HA restart `history`
 *   loads about a second after the socket is back, often unseen by updateHass.
 * - Any other error of a raw stream (raw keys, and statistics keys on the D-8 raw fallback) that is already ready
 *   retries on the 60 s tick, refetching statistics too for a statistics key. Any error of a statistics fetch of a ready
 *   key without rows (a warm line, which cannot slide) retries as `unknown_command` does. A failed statistics fetch of
 *   a key with a raw stream leaves the stream as it is: no retry, no second subscribe; the next refetch tries again.
 *   Other errors are not retried.
 * - A tick retry runs at most once per tick and only while the key has no stream, so a subscribe still pending (a
 *   retry or a reconnect rebuild) is never sent twice. A key that is already ready keeps its line on screen while it
 *   retries (GD6); only a first load that fails shows `error`.
 * - Statistics keys refetch every SPARKLINE.statsRefetchMs (and at once after the clock went back past the last fetch)
 *   while acquired and the page is visible; a key whose
 *   statistics are empty shows raw data clamped to SPARKLINE.rawMaxHours and switches at the first refetch with rows.
 * - A 60 s tick slides the windows while at least one consumer is visible (setVisible) and the page is visible; on that
 *   tick a raw key whose newest point is more than two minutes older than `hass.states[id].last_changed` is rebuilt
 *   (HA drops a stream silently on a queue overflow).
 * - A key that closes with a line (status `ready`, points) leaves its last snapshot warm for SPARKLINE.warmMs, at most
 *   WARM_MAX keys, without a subscription. An acquire that opens the key within that time opens the source as usual
 *   and calls `onChange` synchronously with the warm snapshot (a new revision, from and to as cached), so the line stays
 *   on screen (GD6: HA rebuilds a dashboard view after a restart, past the grace); the first historical event of the new
 *   stream, or the statistics fetch, replaces it. A warm snapshot is dropped when it is used or expires.
 * - No timer and no connection listener remains once every key is closed and no snapshot is warm; while one is warm only
 *   the one expiry timer of the warm snapshots runs.
 */
export class HistoryHub {
  /** The hub of `connection`, created on first use (one per connection, held weakly). */
  static for(connection: HaConnectionLike): HistoryHub {
    let hub = hubs.get(connection);
    if (!hub) {
      hub = new HistoryHub(connection);
      hubs.set(connection, hub);
    }
    return hub;
  }

  private readonly keys = new Map<string, Key>();
  /** The warm snapshots of closed keys by key, oldest first (every entry lives SPARKLINE.warmMs). */
  private readonly warm = new Map<string, Warm>();
  /** The expiry timer of the oldest warm snapshot; set only while `warm` is not empty. */
  private sweep: ReturnType<typeof setTimeout> | undefined;
  /** setVisible per listener; absent means visible. */
  private readonly visible = new WeakMap<SeriesListener, boolean>();
  private readonly dirty = new Set<Key>();
  private hass: HomeAssistant | undefined;
  /** Whether the last seen `hass.config.components` had `history` (raw streams); undefined before one was seen. */
  private hasHistory: boolean | undefined;
  /** Whether the last seen `hass.config.components` had `recorder` (statistics); undefined before one was seen. */
  private hasRecorder: boolean | undefined;
  /** False between `disconnected` and `ready`: nothing is subscribed or fetched then. */
  private connected = true;
  /** Grows on every `disconnected`: a subscribe result of an older socket is dropped, never called. */
  private socket = 0;
  private attached = false;
  private tick: ReturnType<typeof setInterval> | undefined;
  private lastTick = 0;
  private frame: (() => void) | undefined;

  private constructor(readonly connection: HaConnectionLike) {}

  /** Start listening to one key; returns `release`. `onChange` identifies the consumer (setVisible). */
  acquire(request: SeriesRequest, onChange: SeriesListener): () => void {
    this.updateHass(request.hass);
    const stateClass = request.stateClass !== undefined ? request.stateClass : this.stateClassOf(request.entityId);
    const win = seriesWindow(request.hours, stateClass);
    const id = seriesKey(request.entityId, win.hours, win.source);
    const consumer: Consumer = { listener: onChange };
    let key = this.keys.get(id);
    if (key) {
      clearTimeout(key.grace);
      key.grace = undefined;
      key.consumers.add(consumer);
      onChange(key.snapshot);
      this.refetchIfDue(key);
    } else {
      const warm = this.takeWarm(id);
      key = this.open(id, request.entityId, win.hours, win.source, stateClass ?? '', warm);
      key.consumers.add(consumer);
      if (warm) onChange(key.snapshot);
    }
    this.updateTick();
    const held = key;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.release(held, consumer);
    };
  }

  /** The current snapshot of a key without acquiring it; `undefined` when the key is not open. */
  peek(entityId: string, hours: number, stateClass?: string | null): SeriesSnapshot | undefined {
    const win = seriesWindow(hours, stateClass !== undefined ? stateClass : this.stateClassOf(entityId));
    return this.keys.get(seriesKey(entityId, win.hours, win.source))?.snapshot;
  }

  /**
   * Whether the consumer behind `onChange` is on screen (GD14). Data keeps arriving either way; visibility only gates the
   * 60 s window tick and the statistics refetch. A newly acquired consumer counts as visible.
   */
  setVisible(onChange: SeriesListener, visible: boolean): void {
    if ((this.visible.get(onChange) ?? true) === visible) return;
    this.visible.set(onChange, visible);
    this.updateTick();
    if (visible) for (const key of this.keys.values()) this.refetchIfDue(key);
  }

  /** The latest hass (states, config.components); consumers call it on every update. Cheap when nothing relevant changed. */
  updateHass(hass: HomeAssistant): void {
    this.hass = hass;
    const components = hass.config?.components;
    if (components) {
      const history = components.includes('history');
      const recorder = components.includes('recorder');
      const gainedHistory = history && this.hasHistory === false;
      const gainedRecorder = recorder && this.hasRecorder === false;
      this.hasHistory = history;
      this.hasRecorder = recorder;
      if (gainedHistory || gainedRecorder) {
        for (const key of this.keys.values()) if (key.retry && (key.streamHours ? gainedHistory : gainedRecorder)) this.restart(key);
      }
    }
    // A statistics line ends at the current state: follow it.
    for (const key of this.keys.values()) {
      if (!key.rows || key.snapshot.source !== 'statistics') continue;
      const stateObj = hass.states?.[key.entityId];
      if (stateObj === key.stateObj) continue;
      // The "now" point moves the window with it, so it never sits past `to`.
      const t = Date.now();
      this.set(key, { from: t - key.hours * HOUR, to: t, points: this.withNow(key, key.rows, t) });
    }
  }

  private stateClassOf(entityId: string): string | null {
    return this.hass?.states?.[entityId]?.attributes?.state_class ?? null;
  }

  /** Open a key; with `warm` its snapshot starts as that line (GD6), replaced by the source's first data. */
  private open(id: string, entityId: string, hours: number, source: SeriesSource, stateClass: string, warm?: SeriesSnapshot): Key {
    const now = Date.now();
    const key: Key = {
      key: id,
      entityId,
      hours,
      source,
      stateClass,
      consumers: new Set(),
      snapshot: warm
        ? { ...warm, revision: ++revisions }
        : { key: id, entityId, source, hours, from: now - hours * HOUR, to: now, points: [], status: 'loading', revision: ++revisions },
      closed: false,
      streamHours: 0,
      streamGen: 0,
      fetchGen: 0,
      fetchedAt: 0,
      retry: false,
      backoffStep: 0,
    };
    this.keys.set(id, key);
    this.attach();
    if (source === 'raw') {
      key.streamHours = hours;
      this.startStream(key);
    } else {
      this.fetch(key);
    }
    return key;
  }

  private release(key: Key, consumer: Consumer): void {
    key.consumers.delete(consumer);
    if (!key.consumers.size && !key.closed) {
      // GD15: the key stays open and keeps collecting live points for the grace.
      key.grace = setTimeout(() => this.close(key), SPARKLINE.graceMs);
    }
    this.updateTick();
  }

  private close(key: Key): void {
    key.closed = true;
    clearTimeout(key.grace);
    key.grace = undefined;
    this.cancelBackoff(key);
    this.stopStream(key);
    key.fetchGen++;
    this.keys.delete(key.key);
    this.dirty.delete(key);
    if (key.snapshot.status === 'ready' && key.snapshot.points.length) this.keepWarm(key.key, key.snapshot);
    if (this.keys.size) this.updateTick();
    else this.detach();
  }

  /** Keep the last line of a closed key for SPARKLINE.warmMs (at most WARM_MAX keys, the oldest goes first). */
  private keepWarm(id: string, snapshot: SeriesSnapshot): void {
    this.warm.delete(id);
    this.warm.set(id, { snapshot, until: Date.now() + SPARKLINE.warmMs });
    if (this.warm.size > WARM_MAX) this.warm.delete(this.warm.keys().next().value as string);
    this.scheduleSweep();
  }

  /** The warm snapshot of `id`, if it has not expired; it is dropped either way. */
  private takeWarm(id: string): SeriesSnapshot | undefined {
    const warm = this.warm.get(id);
    if (!warm) return undefined;
    this.warm.delete(id);
    if (!this.warm.size) {
      clearTimeout(this.sweep);
      this.sweep = undefined;
    }
    return warm.until > Date.now() ? warm.snapshot : undefined;
  }

  /** One timer for the oldest warm snapshot; it drops what expired and waits for the next. None while none is warm. */
  private scheduleSweep(): void {
    if (this.sweep) return;
    const oldest = this.warm.values().next().value as Warm | undefined;
    if (!oldest) return;
    this.sweep = setTimeout(
      () => {
        this.sweep = undefined;
        const now = Date.now();
        for (const [id, warm] of this.warm) {
          if (warm.until > now) break;
          this.warm.delete(id);
        }
        this.scheduleSweep();
      },
      Math.max(0, oldest.until - Date.now()),
    );
  }

  /** Subscribe the key's raw stream afresh (fresh `start_time`, empty series); the snapshot stays until its first event. */
  private startStream(key: Key): void {
    key.stream = undefined;
    if (!this.connected) return; // `ready` rebuilds it
    const gen = ++key.streamGen;
    const socket = this.socket;
    const start = Date.now() - key.streamHours * HOUR;
    this.connection
      .subscribeMessage<HistoryStreamMessage>((msg) => this.onEvent(key, gen, msg), historyStreamRequest(key.entityId, start), { resubscribe: false })
      .then(
        (unsub) => {
          // A result from a socket that is gone is dropped: its id may belong to a new subscription on the new socket.
          if (socket !== this.socket) return;
          if (gen !== key.streamGen || key.closed) unsubscribe(unsub);
          else key.unsub = unsub;
        },
        (err) => {
          if (socket === this.socket && gen === key.streamGen && !key.closed) this.fail(key, err, 'stream');
        },
      );
  }

  private stopStream(key: Key): void {
    key.streamGen++;
    key.stream = undefined;
    const unsub = key.unsub;
    key.unsub = undefined;
    if (unsub) unsubscribe(unsub);
  }

  private onEvent(key: Key, gen: number, msg: HistoryStreamMessage): void {
    if (gen !== key.streamGen || key.closed) return;
    const now = Date.now();
    const from = now - key.streamHours * HOUR;
    const prev = key.stream;
    key.stream = mergeStreamMessage(prev, msg, key.entityId, from);
    if (!key.stream.loaded) return;
    if (key.stream === prev && key.snapshot.status === 'ready') return;
    key.retry = false;
    key.backoffStep = 0;
    this.set(key, { source: 'raw', hours: key.streamHours, from, to: now, points: key.stream.points, status: 'ready' });
  }

  private fetch(key: Key): void {
    if (!this.connected) return; // `ready` refetches
    const gen = ++key.fetchGen;
    const socket = this.socket;
    const now = Date.now();
    key.fetchedAt = now;
    fetchStatisticsSeries(this.connection, key.entityId, now - key.hours * HOUR, key.stateClass).then(
      (rows) => {
        if (gen !== key.fetchGen || socket !== this.socket || key.closed) return;
        if (!rows.length) {
          // D-8: no statistics yet; raw clamped to 48 h until a refetch returns rows. A retry of a raw stream that
          // failed meanwhile stays: only the stream's own success clears it.
          if (!key.streamHours) {
            key.retry = false;
            key.streamHours = SPARKLINE.rawMaxHours;
            this.startStream(key);
          }
          return;
        }
        key.retry = false;
        key.backoffStep = 0;
        if (key.streamHours) {
          this.stopStream(key);
          key.streamHours = 0;
        }
        key.rows = rows;
        const t = Date.now();
        this.set(key, { source: 'statistics', hours: key.hours, from: t - key.hours * HOUR, to: t, points: this.withNow(key, rows, t), status: 'ready' });
      },
      (err) => {
        if (gen === key.fetchGen && socket === this.socket && !key.closed) this.fail(key, err, 'fetch');
      },
    );
  }

  /** The statistics rows plus the current state as the "now" point (research-history 3.4). */
  private withNow(key: Key, rows: readonly SeriesPoint[], now: number): readonly SeriesPoint[] {
    const stateObj = this.hass?.states?.[key.entityId];
    key.stateObj = stateObj;
    const last = rows[rows.length - 1];
    if (!stateObj || (last && last.t >= now)) return rows;
    return [...rows, { t: now, v: stateValue(stateObj.state) }];
  }

  private fail(key: Key, err: unknown, source: 'stream' | 'fetch'): void {
    // A failed statistics fetch of a key on the D-8 raw fallback: the stream (live, pending or in its own retry) carries
    // the line and owns `retry`. Restarting it here would send a second subscribe; the next refetch tries again.
    if (source === 'fetch' && key.streamHours) return;
    const error = toError(err);
    const unknown = error.code === 'unknown_command';
    const ready = key.snapshot.status === 'ready';
    // CH-B3: a ready statistics key without rows (a warm line) cannot slide; it retries like `unknown_command`.
    const stalled = source === 'fetch' && ready && !key.rows;
    // A raw stream whose rebuild (lag, retry or reconnect) fails with any error retries on the tick, or the line would
    // stay frozen without a stream. Statistics keys with rows keep their 60 min refetch.
    key.retry = unknown || stalled || (source === 'stream' && ready);
    if (unknown || stalled) this.scheduleBackoff(key);
    // A failed refetch or rebuild keeps the line on screen (GD6). After an HA restart the rebuild can meet
    // `unknown_command` before `history` loads: the line stays until the retry delivers. Only a first load that fails
    // draws the empty block.
    if (key.snapshot.status === 'ready') return;
    this.set(key, { status: 'error', error, points: [] });
  }

  /** The next fast retry (RETRY_MS), unless one is pending or all are used (the tick takes over). */
  private scheduleBackoff(key: Key): void {
    if (key.backoff || key.closed || !this.connected || this.lacksComponent(key)) return;
    const delay = RETRY_MS[key.backoffStep];
    if (delay === undefined) return;
    key.backoffStep++;
    key.backoff = setTimeout(() => {
      key.backoff = undefined;
      // As the tick: never while a retry or rebuild is pending, or while the components lack what it needs (that waits).
      if (key.retry && !key.stream && !key.closed && this.connected && !this.lacksComponent(key)) this.restart(key);
    }, delay);
  }

  /** CH-B6: a raw stream needs `history`, statistics need `recorder`; true when the last components seen lack it. */
  private lacksComponent(key: Key): boolean {
    return (key.streamHours ? this.hasHistory : this.hasRecorder) === false;
  }

  private cancelBackoff(key: Key): void {
    clearTimeout(key.backoff);
    key.backoff = undefined;
  }

  private restart(key: Key): void {
    key.retry = false;
    // This is the retry; a failure schedules the next delay.
    this.cancelBackoff(key);
    if (key.source === 'statistics') this.fetch(key);
    if (key.streamHours) {
      this.stopStream(key);
      this.startStream(key);
    }
  }

  private set(key: Key, patch: Partial<SeriesSnapshot>): void {
    const next: SeriesSnapshot = { ...key.snapshot, ...patch, revision: ++revisions };
    if (next.status !== 'error') delete next.error;
    key.snapshot = next;
    this.dirty.add(key);
    this.frame ??= requestFrame(() => this.flush());
  }

  /** Notify every changed key once (at most once per animation frame). */
  private flush(): void {
    this.frame = undefined;
    const keys = [...this.dirty];
    this.dirty.clear();
    for (const key of keys) {
      if (key.closed) continue;
      const snapshot = key.snapshot;
      for (const c of [...key.consumers]) c.listener(snapshot);
    }
  }

  private readonly onDisconnected = (): void => {
    this.connected = false;
    this.socket++;
    // The socket is gone: its unsubscribes and pending subscribes are dropped, never called or awaited.
    for (const key of this.keys.values()) {
      key.unsub = undefined;
      key.stream = undefined;
      key.streamGen++;
      key.fetchGen++;
      this.cancelBackoff(key);
    }
  };

  private readonly onReady = (): void => {
    if (this.connected) {
      // A `ready` without a `disconnected` seen: the hub attached during an outage. Nothing was acknowledged on the old
      // socket; a subscribe still waiting is superseded (9.8 sends it on the new socket, it is unsubscribed when it
      // resolves; on 9.4 it never settles).
      for (const key of this.keys.values()) {
        key.unsub = undefined;
        key.stream = undefined;
        key.streamGen++;
        key.fetchGen++;
      }
    }
    this.connected = true;
    for (const key of this.keys.values()) {
      // The rebuild is the retry: the tick must not subscribe again while it is pending. A fast retry starts afresh.
      key.retry = false;
      this.cancelBackoff(key);
      key.backoffStep = 0;
      if (key.source === 'statistics') this.fetch(key);
      if (key.streamHours) this.startStream(key);
    }
  };

  private readonly onVisibility = (): void => {
    this.updateTick();
    if (pageVisible()) for (const key of this.keys.values()) this.refetchIfDue(key);
  };

  private attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.lastTick = Date.now();
    // The real Connection has a `connected` getter (js-websocket 9.4.0 lib/connection.ts:119, 9.8.0 :142); without one
    // the connection counts as up.
    this.connected = this.connection.connected !== false;
    this.connection.addEventListener('ready', this.onReady);
    this.connection.addEventListener('disconnected', this.onDisconnected);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** The last key closed: no timer and no listener remains. */
  private detach(): void {
    this.attached = false;
    this.connection.removeEventListener('ready', this.onReady);
    this.connection.removeEventListener('disconnected', this.onDisconnected);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    clearInterval(this.tick);
    this.tick = undefined;
    this.frame?.();
    this.frame = undefined;
    this.dirty.clear();
  }

  private anyVisible(key: Key): boolean {
    for (const c of key.consumers) if (this.visible.get(c.listener) ?? true) return true;
    return false;
  }

  /** The 60 s tick runs while a consumer is visible and the page is visible; a late restart slides at once. */
  private updateTick(): void {
    let run = pageVisible();
    if (run) {
      run = false;
      for (const key of this.keys.values()) if (this.anyVisible(key)) run = true;
    }
    if (run && !this.tick) {
      this.tick = setInterval(() => this.slide(), TICK_MS);
      if (Date.now() - this.lastTick >= TICK_MS) this.slide();
    } else if (!run && this.tick) {
      clearInterval(this.tick);
      this.tick = undefined;
    }
  }

  private slide(): void {
    const now = Date.now();
    this.lastTick = now;
    for (const key of [...this.keys.values()]) {
      // A key in retry (see `retry`; never while the components lack what it needs, that waits for the change): retry
      // once per tick. restart() clears `retry`, so a retry still pending is never subscribed twice; the snapshot stays.
      // A statistics key refetches here, so refetchIfDue below finds it fresh.
      if (key.retry && !key.stream && this.connected && !this.lacksComponent(key)) this.restart(key);
      if (key.streamHours) {
        const stream = key.stream;
        if (stream?.loaded) {
          if (this.lagging(key, stream)) {
            this.stopStream(key);
            this.startStream(key);
          } else {
            const from = now - key.streamHours * HOUR;
            key.stream = { ...stream, points: expireSeries(stream.points, from) };
            this.set(key, { from, to: now, points: key.stream.points });
          }
        }
      } else if (key.rows) {
        const from = now - key.hours * HOUR;
        key.rows = expireSeries(key.rows, from);
        this.set(key, { from, to: now, points: this.withNow(key, key.rows, now) });
      }
      this.refetchIfDue(key);
    }
  }

  /** HA drops a stream silently on a queue overflow (research-history 1.3): the state moved on, the stream did not. */
  private lagging(key: Key, stream: StreamSeries): boolean {
    const changed = Date.parse(this.hass?.states?.[key.entityId]?.last_changed ?? '');
    const last = stream.points[stream.points.length - 1];
    return Number.isFinite(changed) && last !== undefined && changed - last.t > STALE_MS;
  }

  /**
   * Statistics refetch every SPARKLINE.statsRefetchMs, only while acquired, on screen and the page is visible. A clock
   * set back before the last fetch counts as due (CH-B1), or the refetch would wait the jump plus the period.
   */
  private refetchIfDue(key: Key): void {
    if (key.source !== 'statistics' || key.closed || !key.consumers.size) return;
    if (!pageVisible() || !this.anyVisible(key)) return;
    const now = Date.now();
    if (now < key.fetchedAt || now - key.fetchedAt >= SPARKLINE.statsRefetchMs) this.fetch(key);
  }
}

/** requestAnimationFrame, or a 16 ms timer where there is none; returns the cancel function. */
function requestFrame(cb: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(cb);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
}

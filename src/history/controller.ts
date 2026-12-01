import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { SPARKLINE } from '../tokens';
import type { HomeAssistant } from '../types';
import { downsample, sparklineBuckets, type DownsampleMode } from './downsample';
import { HistoryHub, type SeriesListener } from './hub';
import { seriesKey, seriesWindow, type SeriesPoint, type SeriesSnapshot } from './types';

/** One acquired key of a controller. */
interface Held {
  hub: HistoryHub;
  key: string;
  listener: SeriesListener;
  release: () => void;
  /** The key's latest snapshot; undefined until the hub has one. */
  snapshot?: SeriesSnapshot;
}

/** One IntersectionObserver per document (GD14), and the visibility callback of each observed host. */
const observers = new WeakMap<Document, IntersectionObserver>();
const watchers = new WeakMap<Element, (onScreen: boolean) => void>();

const delivered = (s: SeriesSnapshot | undefined): s is SeriesSnapshot => s !== undefined && s.status !== 'loading';

/** Raw data draws min and max per frame; statistics with hourly min and max the envelope; other statistics the mean. */
const modeOf = (s: SeriesSnapshot): DownsampleMode =>
  s.source === 'raw' ? 'minmax' : s.points.some((p) => p.min !== undefined && p.max !== undefined) ? 'envelope' : 'mean';

/** Getters read on every host update, so the controller follows the card's config and hass. */
export interface SparklineControllerOptions {
  hass: () => HomeAssistant | undefined;
  entityId: () => string | undefined;
  /** `hours_to_show` (HISTORY_HOURS; device rows pass HISTORY_HOURS.device, D-8). */
  hours: () => number;
  /** The sensor's `state_class`; default `hass.states[entityId].attributes.state_class`. */
  stateClass?: () => string | null | undefined;
}

/**
 * Feeds one sparkline from the HistoryHub of `hass.connection` (plan 2.1.2). Create it in the host's constructor.
 * - Acquires on `hostConnected` and whenever entity, hours or state class change (checked in `hostUpdate`, which also
 *   passes hass to HistoryHub.updateHass); releases on `hostDisconnected`.
 * - On a key switch `value` keeps the old snapshot until the new key delivers data (GD6: the old line stays), also across
 *   a raw-to-statistics switch (24 h to 168 h).
 * - Off-screen skip (GD14): one shared IntersectionObserver per document, rootMargin SPARKLINE.offscreenMargin px. Off
 *   screen the key stays acquired and data keeps arriving, but the host is not asked to update; entering the viewport
 *   requests one update. Without IntersectionObserver the host counts as on screen.
 * - A hass without `connection`, or no entity, holds no key: `value` is `undefined`.
 * - The constructor adds the controller to the host.
 */
export class SparklineController implements ReactiveController {
  /** False while the host is outside the viewport plus the margin. */
  onScreen = true;

  /** The key the options ask for. */
  private cur: Held | undefined;
  /** The previous key, held only while `cur` has not delivered yet (its line stays on screen, GD6). */
  private prev: Held | undefined;
  private memo: { revision: number; buckets: number; mode: DownsampleMode; points: readonly SeriesPoint[] } | undefined;

  constructor(
    readonly host: ReactiveControllerHost & HTMLElement,
    readonly options: SparklineControllerOptions,
  ) {
    host.addController(this);
  }

  /** The latest snapshot of the current key (or the previous key's, see above); `undefined` before any data. */
  get value(): SeriesSnapshot | undefined {
    const cur = this.cur?.snapshot;
    if (delivered(cur)) return cur;
    const prev = this.prev?.snapshot;
    return delivered(prev) ? prev : undefined;
  }

  /**
   * The points to draw at `width` px: downsample(value.points) with sparklineBuckets(width) and the mode of the data
   * (raw `minmax`, statistics with min and max `envelope`, other statistics `mean`). Memoised on (revision, buckets,
   * mode): the same array until one changes. `[]` without data.
   */
  points(width: number): readonly SeriesPoint[] {
    const value = this.value;
    if (!value) return [];
    const buckets = sparklineBuckets(width);
    const mode = modeOf(value);
    const memo = this.memo;
    if (memo && memo.revision === value.revision && memo.buckets === buckets && memo.mode === mode) return memo.points;
    const points = downsample(value.points, { from: value.from, to: value.to, buckets, mode });
    this.memo = { revision: value.revision, buckets, mode, points };
    return points;
  }

  hostConnected(): void {
    const el = this.host;
    if (typeof IntersectionObserver === 'function' && el instanceof Element) {
      const doc = el.ownerDocument;
      let io = observers.get(doc);
      if (!io) {
        io = new IntersectionObserver(
          (entries) => {
            for (const e of entries) watchers.get(e.target)?.(e.isIntersecting);
          },
          { rootMargin: `${SPARKLINE.offscreenMargin}px` },
        );
        observers.set(doc, io);
      }
      watchers.set(el, (on) => this.seen(on));
      io.observe(el);
    }
    this.sync();
  }

  hostUpdate(): void {
    this.sync();
  }

  hostDisconnected(): void {
    const el = this.host;
    if (el instanceof Element) {
      observers.get(el.ownerDocument)?.unobserve(el);
      watchers.delete(el);
    }
    this.drop();
    this.onScreen = true;
  }

  /** Follow the options: acquire a new key when entity, window or state class (or the connection) change. */
  private sync(): void {
    const hass = this.options.hass();
    const connection = hass?.connection;
    const entityId = this.options.entityId();
    if (!hass || !connection || !entityId) {
      this.drop();
      return;
    }
    const hub = HistoryHub.for(connection);
    const given = this.options.stateClass?.();
    const stateClass = given !== undefined ? given : (hass.states?.[entityId]?.attributes?.state_class ?? null);
    const hours = this.options.hours();
    const win = seriesWindow(hours, stateClass);
    const key = seriesKey(entityId, win.hours, win.source);
    if (this.cur && this.cur.hub === hub && this.cur.key === key) {
      hub.updateHass(hass);
      return;
    }
    const old = this.cur;
    if (old) {
      if (delivered(old.snapshot)) {
        this.prev?.release();
        this.prev = old;
      } else {
        old.release(); // it never drew: the line on screen, if any, is prev's
      }
    }
    const held: Held = { hub, key, listener: (s) => this.onData(held, s), release: () => undefined };
    this.cur = held;
    // Off screen before the acquire, so joining an open statistics key neither refetches nor starts the tick (GD14).
    if (!this.onScreen) hub.setVisible(held.listener, false);
    held.release = hub.acquire({ hass, entityId, hours, stateClass }, held.listener);
    held.snapshot ??= hub.peek(entityId, hours, stateClass);
    this.settle();
  }

  private onData(held: Held, snapshot: SeriesSnapshot): void {
    if (held !== this.cur && held !== this.prev) return;
    held.snapshot = snapshot;
    this.settle();
    if (this.onScreen) this.host.requestUpdate();
  }

  /** The current key delivered: the previous one is let go (the hub keeps it for its grace). */
  private settle(): void {
    if (this.prev && delivered(this.cur?.snapshot)) {
      const prev = this.prev;
      this.prev = undefined;
      prev.release();
    }
  }

  private seen(onScreen: boolean): void {
    if (onScreen === this.onScreen) return;
    this.onScreen = onScreen;
    for (const held of [this.cur, this.prev]) held?.hub.setVisible(held.listener, onScreen);
    if (onScreen) this.host.requestUpdate();
  }

  private drop(): void {
    this.cur?.release();
    this.prev?.release();
    this.cur = this.prev = undefined;
    this.memo = undefined;
  }
}

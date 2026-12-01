import type { HistoryStreamMessage } from '../../src/history/types';
import type { HaConnectionEvent, HaConnectionLike } from '../../src/types';

/**
 * A scripted `hass.connection` for the history tests (research-history 7.5). It records every subscribe, unsubscribe and
 * command, lets the test settle each subscribe (result or error, now or late), push events into a subscription, and
 * fire `ready` and `disconnected`. The close behaviour follows home-assistant-js-websocket (liquid-home-0.5-facts.md
 * 4(c)); `mode` picks the version:
 * - `'9.4'` (default; HA 2025.1, the oldest supported): a subscribe made while disconnected is recorded with
 *   `whileDisconnected` and never settles by itself; a `resubscribe: false` subscribe pending at a disconnect is not
 *   settled by the library either (call `resolve()` or `reject()` to model a late result); an old unsubscribe called
 *   on a new socket acts on it (the real library sends the stale id there).
 * - `'9.8'` (HA 2026.11): a disconnect rejects every pending subscribe that does not resubscribe (CONNECTION_LOST); a
 *   subscribe made while disconnected waits for the socket and is sent on it at the next `reconnect()`; an old
 *   unsubscribe is a no-op on the new socket.
 * Both: a disconnect rejects every pending command (CONNECTION_LOST). Every unsubscribe call is recorded with the
 * socket it belongs to and the socket it was called on, so a test can assert that no old unsubscribe is called.
 */

export type WsError = { code: string; message: string };

export interface FakeSubscription {
  /** 1-based order of the subscribe call over the connection's lifetime. */
  readonly id: number;
  readonly msg: { type: string; [key: string]: unknown };
  readonly options: { resubscribe?: boolean } | undefined;
  /** The socket generation the subscribe was sent on (9.8: the new socket for one made while disconnected). */
  socket: number;
  /** True when it was made between `disconnected` and `ready`. */
  readonly whileDisconnected: boolean;
  state: 'pending' | 'subscribed' | 'rejected';
  /** Set once its unsubscribe function was called. */
  unsubscribed: boolean;
  /** Settle the subscribe promise with the unsubscribe function (HA's `result` success). */
  resolve(): void;
  /** Reject the subscribe promise (HA's `result` error, for example `unknown_command`). */
  reject(error?: WsError): void;
  /** Deliver one event to the subscription's callback. */
  push(event: unknown): void;
}

export interface UnsubscribeCall {
  id: number;
  /** The socket the subscription was made on. */
  socket: number;
  /** The socket current when the unsubscribe function was called. */
  calledOn: number;
}

export interface FakeCommand {
  readonly msg: { type: string; [key: string]: unknown };
  readonly socket: number;
  /** Set once resolved or rejected. */
  settled: boolean;
  resolve(result: unknown): void;
  reject(error?: WsError): void;
}

export const UNKNOWN_COMMAND: WsError = { code: 'unknown_command', message: 'Unknown command.' };
/** What the fake rejects with at a close. The real library rejects with its own connection-lost error. */
export const CONNECTION_LOST: WsError = { code: 'connection_lost', message: 'Connection lost' };

export type FakeConnectionMode = '9.4' | '9.8';

export class FakeConnection implements HaConnectionLike {
  readonly subscriptions: FakeSubscription[] = [];
  readonly unsubscribeCalls: UnsubscribeCall[] = [];
  readonly commands: FakeCommand[] = [];
  /** The current socket generation; reconnect() starts a new one. */
  socket = 1;
  connected = true;
  /** When true (default) a subscribe made while connected resolves on the next microtask. */
  autoResolve: boolean;
  /** Answers every command at once when set: its return value resolves, a throw rejects. Else commands stay pending. */
  respond: ((msg: { type: string; [key: string]: unknown }) => unknown) | undefined;
  readonly mode: FakeConnectionMode;

  private readonly listeners: Record<HaConnectionEvent, Set<() => void>> = { ready: new Set(), disconnected: new Set() };

  constructor(options: { autoResolve?: boolean; respond?: FakeConnection['respond']; mode?: FakeConnectionMode } = {}) {
    this.autoResolve = options.autoResolve ?? true;
    this.respond = options.respond;
    this.mode = options.mode ?? '9.4';
  }

  subscribeMessage<T>(callback: (msg: T) => void, msg: { type: string; [key: string]: unknown }, options?: { resubscribe?: boolean }): Promise<() => Promise<void>> {
    return new Promise((resolve, reject) => {
      const sub: FakeSubscription = {
        id: this.subscriptions.length + 1,
        msg,
        options,
        socket: this.socket,
        whileDisconnected: !this.connected,
        state: 'pending',
        unsubscribed: false,
        resolve: () => {
          if (sub.state !== 'pending') return;
          sub.state = 'subscribed';
          const socket = sub.socket;
          resolve(async () => {
            this.unsubscribeCalls.push({ id: sub.id, socket, calledOn: this.socket });
            if (this.mode === '9.4' || socket === this.socket) sub.unsubscribed = true;
          });
        },
        reject: (error = UNKNOWN_COMMAND) => {
          if (sub.state !== 'pending') return;
          sub.state = 'rejected';
          reject(error);
        },
        push: (event) => callback(event as T),
      };
      this.subscriptions.push(sub);
      if (this.autoResolve && this.connected) queueMicrotask(sub.resolve);
    });
  }

  sendMessagePromise<T>(msg: { type: string; [key: string]: unknown }): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const command: FakeCommand = {
        msg,
        socket: this.socket,
        settled: false,
        resolve: (r) => {
          if (command.settled) return;
          command.settled = true;
          resolve(r as T);
        },
        reject: (e = UNKNOWN_COMMAND) => {
          if (command.settled) return;
          command.settled = true;
          reject(e);
        },
      };
      this.commands.push(command);
      if (!this.respond) return;
      try {
        Promise.resolve(this.respond(msg)).then(command.resolve, command.reject);
      } catch (e) {
        command.reject(e as WsError);
      }
    });
  }

  addEventListener(event: HaConnectionEvent, listener: () => void): void {
    this.listeners[event].add(listener);
  }

  removeEventListener(event: HaConnectionEvent, listener: () => void): void {
    this.listeners[event].delete(listener);
  }

  /** How many listeners are attached to `event` (0 after the last key closed). */
  listenerCount(event: HaConnectionEvent): number {
    return this.listeners[event].size;
  }

  /**
   * The socket closes: pending commands are rejected (both versions); in 9.8 mode pending subscribes without
   * `resubscribe` are rejected too; then `disconnected` fires (the library's order).
   */
  disconnect(): void {
    this.connected = false;
    for (const c of this.commands) c.reject(CONNECTION_LOST);
    if (this.mode === '9.8') for (const s of this.subscriptions) if (s.state === 'pending' && s.options?.resubscribe === false) s.reject(CONNECTION_LOST);
    for (const l of [...this.listeners.disconnected]) l();
  }

  /**
   * A new socket is up: the generation grows; in 9.8 mode the subscribes made while disconnected are sent on it (and
   * resolve on the next microtask with autoResolve); then `ready` fires.
   */
  reconnect(): void {
    this.socket++;
    this.connected = true;
    if (this.mode === '9.8') {
      for (const s of this.subscriptions) {
        if (s.state !== 'pending' || !s.whileDisconnected || s.socket === this.socket) continue;
        s.socket = this.socket;
        if (this.autoResolve) queueMicrotask(s.resolve);
      }
    }
    for (const l of [...this.listeners.ready]) l();
  }

  /** Subscriptions acknowledged on the current socket and not unsubscribed. */
  live(): FakeSubscription[] {
    return this.subscriptions.filter((s) => s.state === 'subscribed' && !s.unsubscribed && s.socket === this.socket);
  }

  /** Subscriptions whose message has `type`. */
  ofType(type: string): FakeSubscription[] {
    return this.subscriptions.filter((s) => s.msg.type === type);
  }
}

/** A `history/stream` event for one entity from `[state, epoch ms]` rows (`lu` in seconds, as HA sends it). */
export function streamEvent(entityId: string, rows: ReadonlyArray<readonly [string, number]>): HistoryStreamMessage {
  return { states: { [entityId]: rows.map(([s, t]) => ({ s, lu: t / 1000 })) } };
}

/** The empty event that ends the historical part of a stream. */
export const STREAM_LOADED: HistoryStreamMessage = { states: {} };

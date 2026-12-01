// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CONNECTION_LOST, FakeConnection, STREAM_LOADED, UNKNOWN_COMMAND, streamEvent } from '../helpers/fake-connection';

// The helper itself, so the history tests can trust what it records (research-history 7.5).
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('FakeConnection', () => {
  it('records a subscribe with its message and options, resolves it and delivers pushed events', async () => {
    const c = new FakeConnection();
    const got: unknown[] = [];
    const unsub = await c.subscribeMessage((m) => got.push(m), { type: 'history/stream', entity_ids: ['sensor.t'] }, { resubscribe: false });
    const [sub] = c.subscriptions;
    expect(sub).toMatchObject({ id: 1, socket: 1, whileDisconnected: false, state: 'subscribed', options: { resubscribe: false } });
    sub.push(streamEvent('sensor.t', [['15.6', 1_000_000]]));
    sub.push(STREAM_LOADED);
    expect(got).toEqual([{ states: { 'sensor.t': [{ s: '15.6', lu: 1000 }] } }, { states: {} }]);
    expect(c.live()).toEqual([sub]);
    await unsub();
    expect(c.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 1 }]);
    expect(c.live()).toEqual([]);
  });

  it('can reject a subscribe with unknown_command', async () => {
    const c = new FakeConnection({ autoResolve: false });
    const p = c.subscribeMessage(() => undefined, { type: 'history/stream' });
    c.subscriptions[0].reject();
    await expect(p).rejects.toEqual(UNKNOWN_COMMAND);
  });

  it('fires disconnected and ready, starts a new socket, and leaves pending and offline subscribes unsettled', async () => {
    const c = new FakeConnection();
    const seen: string[] = [];
    const onReady = () => seen.push('ready');
    c.addEventListener('ready', onReady);
    c.addEventListener('disconnected', () => seen.push('disconnected'));
    c.autoResolve = false;
    let settled = false;
    void c.subscribeMessage(() => undefined, { type: 'history/stream' }).then(() => (settled = true));
    c.autoResolve = true;
    c.disconnect();
    void c.subscribeMessage(() => undefined, { type: 'history/stream' }).then(() => (settled = true));
    await flush();
    expect(settled).toBe(false);
    expect(c.subscriptions.map((s) => [s.state, s.whileDisconnected])).toEqual([
      ['pending', false],
      ['pending', true],
    ]);
    c.reconnect();
    expect(seen).toEqual(['disconnected', 'ready']);
    expect(c.socket).toBe(2);
    c.removeEventListener('ready', onReady);
    expect([c.listenerCount('ready'), c.listenerCount('disconnected')]).toEqual([0, 1]);
  });

  it('records an old unsubscribe called after a reconnect with both sockets', async () => {
    const c = new FakeConnection();
    const unsub = await c.subscribeMessage(() => undefined, { type: 'history/stream' });
    c.disconnect();
    c.reconnect();
    await unsub();
    expect(c.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 2 }]);
  });

  it('records commands; answers them through respond, or leaves them for the test', async () => {
    const c = new FakeConnection({ respond: (m) => ({ echo: m.type }) });
    await expect(c.sendMessagePromise({ type: 'recorder/statistics_during_period' })).resolves.toEqual({ echo: 'recorder/statistics_during_period' });
    c.respond = undefined;
    const p = c.sendMessagePromise({ type: 'x' });
    c.commands[1].resolve(7);
    await expect(p).resolves.toBe(7);
    c.respond = () => {
      throw UNKNOWN_COMMAND;
    };
    await expect(c.sendMessagePromise({ type: 'y' })).rejects.toEqual(UNKNOWN_COMMAND);
    expect(c.commands.map((x) => x.msg.type)).toEqual(['recorder/statistics_during_period', 'x', 'y']);
  });

  it('both modes reject pending commands at a disconnect', async () => {
    for (const mode of ['9.4', '9.8'] as const) {
      const c = new FakeConnection({ mode });
      const p = c.sendMessagePromise({ type: 'recorder/statistics_during_period' });
      c.disconnect();
      await expect(p).rejects.toEqual(CONNECTION_LOST);
      expect(c.commands[0].settled).toBe(true);
    }
  });

  it('defaults to 9.4: an old unsubscribe acts on the new socket', async () => {
    const c = new FakeConnection();
    expect(c.mode).toBe('9.4');
    const unsub = await c.subscribeMessage(() => undefined, { type: 'history/stream' }, { resubscribe: false });
    c.disconnect();
    c.reconnect();
    await unsub();
    expect(c.subscriptions[0].unsubscribed).toBe(true);
  });
});

describe('FakeConnection mode 9.8', () => {
  it('a disconnect rejects pending subscribes that do not resubscribe', async () => {
    const c = new FakeConnection({ mode: '9.8', autoResolve: false });
    const once = c.subscribeMessage(() => undefined, { type: 'history/stream' }, { resubscribe: false });
    void c.subscribeMessage(() => undefined, { type: 'x' });
    const order: string[] = [];
    once.catch(() => order.push('rejected'));
    c.addEventListener('disconnected', () => order.push('disconnected'));
    c.disconnect();
    await expect(once).rejects.toEqual(CONNECTION_LOST);
    expect(c.subscriptions.map((s) => s.state)).toEqual(['rejected', 'pending']);
    expect(order).toEqual(['disconnected', 'rejected']);
  });

  it('a subscribe made while disconnected waits and is sent on the new socket after reconnect', async () => {
    const c = new FakeConnection({ mode: '9.8' });
    c.disconnect();
    let settled = false;
    const p = c.subscribeMessage(() => undefined, { type: 'history/stream' }, { resubscribe: false }).then((u) => ((settled = true), u));
    await flush();
    expect(settled).toBe(false);
    c.reconnect();
    const unsub = await p;
    expect(c.subscriptions[0]).toMatchObject({ socket: 2, whileDisconnected: true, state: 'subscribed' });
    await unsub();
    expect(c.unsubscribeCalls).toEqual([{ id: 1, socket: 2, calledOn: 2 }]);
  });

  it('an old unsubscribe is recorded but is a no-op on the new socket', async () => {
    const c = new FakeConnection({ mode: '9.8' });
    const unsub = await c.subscribeMessage(() => undefined, { type: 'history/stream' }, { resubscribe: false });
    c.disconnect();
    c.reconnect();
    await unsub();
    expect(c.unsubscribeCalls).toEqual([{ id: 1, socket: 1, calledOn: 2 }]);
    expect(c.subscriptions[0].unsubscribed).toBe(false);
  });
});

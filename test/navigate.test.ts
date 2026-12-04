// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { navigate } from '../src/actions';
import { openHistory, openHistoryFor } from '../src/navigate';

describe('openHistory', () => {
  afterEach(() => vi.restoreAllMocks());

  it('pushes the encoded history URL without reloading', () => {
    const from = window.location.pathname;
    const push = vi.spyOn(window.history, 'pushState');
    openHistory(document.body, 'climate.living room&x=1');
    expect(push).toHaveBeenCalledWith({ from }, '', '/history?entity_id=climate.living%20room%26x%3D1');
  });

  it('pushes the state HA reads for its back arrow: { from: the path before the jump }', () => {
    window.history.replaceState(null, '', '/lovelace/0');
    const push = vi.spyOn(window.history, 'pushState');
    openHistory(document.body, 'light.a');
    expect(push.mock.calls[0][0]).toEqual({ from: '/lovelace/0' });
    expect(window.history.state).toEqual({ from: '/lovelace/0' });
  });

  it('fires location-changed on window, bubbling and composed, with HA detail shape, after pushState', () => {
    const order: string[] = [];
    vi.spyOn(window.history, 'pushState').mockImplementation(() => void order.push('push'));
    let ev: CustomEvent | undefined;
    const on = (e: Event) => {
      order.push('event');
      ev = e as CustomEvent;
    };
    window.addEventListener('location-changed', on);
    openHistory(document.body, 'light.a');
    window.removeEventListener('location-changed', on);
    expect(order).toEqual(['push', 'event']);
    expect(ev!.bubbles).toBe(true);
    expect(ev!.composed).toBe(true);
    expect(ev!.detail).toEqual({ replace: false });
  });
});

describe('openHistoryFor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the device history: /history?device_id=<id>', () => {
    window.history.replaceState(null, '', '/lovelace/1');
    const push = vi.spyOn(window.history, 'pushState');
    openHistoryFor(document.body, { device_id: 'abc123' });
    expect(push).toHaveBeenCalledWith({ from: '/lovelace/1' }, '', '/history?device_id=abc123');
  });

  it('encodes keys and values; an array becomes one comma list under one key, in order', () => {
    const push = vi.spyOn(window.history, 'pushState');
    openHistoryFor(document.body, { entity_id: ['light.a b', 'light.c&d'], 'x y': '1=2' });
    expect(push.mock.calls[0][2]).toBe('/history?entity_id=light.a%20b%2Clight.c%26d&x%20y=1%3D2');
  });

  it('the plan 2.1.8 case: { entity_id: [a, b] } gives entity_id=a%2Cb', () => {
    const push = vi.spyOn(window.history, 'pushState');
    openHistoryFor(document.body, { entity_id: ['a', 'b'] });
    expect(push.mock.calls[0][2]).toBe('/history?entity_id=a%2Cb');
  });

  it('runs on navigate(): the same pushState arguments and location-changed detail', () => {
    window.history.replaceState(null, '', '/lovelace/2');
    const push = vi.spyOn(window.history, 'pushState');
    const details: unknown[] = [];
    const on = (e: Event) => details.push((e as CustomEvent).detail);
    window.addEventListener('location-changed', on);
    openHistoryFor(document.body, { device_id: 'd' });
    window.history.replaceState(null, '', '/lovelace/2');
    navigate('/history?device_id=d');
    window.removeEventListener('location-changed', on);
    expect(push.mock.calls[0]).toEqual(push.mock.calls[1]);
    expect(details).toEqual([{ replace: false }, { replace: false }]);
  });

  it('fires location-changed after pushState, as openHistory', () => {
    const order: string[] = [];
    vi.spyOn(window.history, 'pushState').mockImplementation(() => void order.push('push'));
    let ev: CustomEvent | undefined;
    const on = (e: Event) => {
      order.push('event');
      ev = e as CustomEvent;
    };
    window.addEventListener('location-changed', on);
    openHistoryFor(document.body, { device_id: 'd' });
    window.removeEventListener('location-changed', on);
    expect(order).toEqual(['push', 'event']);
    expect([ev!.bubbles, ev!.composed, ev!.detail]).toEqual([true, true, { replace: false }]);
  });

  it('openHistory is openHistoryFor with entity_id: the same URL', () => {
    const push = vi.spyOn(window.history, 'pushState');
    openHistory(document.body, 'climate.x y');
    openHistoryFor(document.body, { entity_id: 'climate.x y' });
    expect(push.mock.calls[0]).toEqual(push.mock.calls[1]);
  });
});

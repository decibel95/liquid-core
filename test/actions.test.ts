// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireHaptic,
  handleAction,
  hasAction,
  navigate,
  normalizeAction,
  resolveAction,
  toggleService,
  type ActionHost,
} from '../src/actions';
import { openHistoryFor } from '../src/navigate';
import type { ConfirmOptions } from '../src/confirm';
import type { ActionConfig, ActionName, HomeAssistant } from '../src/types';

type Call = [string, string, Record<string, unknown> | undefined, unknown];

function makeHass(over: Partial<HomeAssistant> & Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const hass = {
    states: {
      'light.kitchen': { entity_id: 'light.kitchen', state: 'off', attributes: {} },
      'lock.front': { entity_id: 'lock.front', state: 'locked', attributes: {} },
      'group.all': { entity_id: 'group.all', state: 'on', attributes: {} },
    },
    entities: {},
    devices: {},
    config: { unit_system: { temperature: '°C' } },
    callService: vi.fn((domain: string, service: string, data?: Record<string, unknown>, target?: unknown) => {
      calls.push([domain, service, data, target]);
      return Promise.resolve();
    }),
    ...over,
  } as unknown as HomeAssistant;
  return { hass, calls };
}

function makeHost(answer = true) {
  const confirms: ConfirmOptions[] = [];
  const host = {
    openSheet: vi.fn(),
    confirm: vi.fn(async (o: ConfirmOptions, _returnTo?: HTMLElement) => {
      confirms.push(o);
      return answer;
    }),
    toast: vi.fn(),
  } satisfies ActionHost;
  return { host, confirms };
}

function listen(el: EventTarget, type: string) {
  const seen: CustomEvent[] = [];
  el.addEventListener(type, (e) => seen.push(e as CustomEvent));
  return seen;
}

let el: HTMLButtonElement;
beforeEach(() => {
  el = document.createElement('button');
  document.body.append(el);
  window.history.replaceState(null, '', '/lovelace/0');
});
afterEach(() => {
  el.remove();
  vi.restoreAllMocks();
});

describe('normalizeAction', () => {
  it('turns every bare action name into { action }', () => {
    const names: ActionName[] = ['sheet', 'more-info', 'toggle', 'navigate', 'url', 'perform-action', 'call-service', 'none'];
    for (const n of names) expect(normalizeAction(n)).toEqual({ action: n });
  });

  it('copies an object (never the same reference) and keeps the aliases as written', () => {
    const raw = { action: 'call-service', service: 'light.turn_on', service_data: { brightness: 10 } };
    const out = normalizeAction(raw);
    expect(out).toEqual(raw);
    expect(out).not.toBe(raw);
  });

  it('unknown, empty or wrongly typed values are undefined', () => {
    for (const v of [undefined, null, '', 'jump', 42, true, [], ['sheet'], {}, { action: 'jump' }, { action: 3 }]) {
      expect(normalizeAction(v)).toBeUndefined();
    }
  });

  it('assist and fire-dom-event become none with one fixed console warning per name, without config data', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(normalizeAction('assist')).toEqual({ action: 'none' });
    expect(normalizeAction({ action: 'assist', pipeline_id: 'secret-pipeline' })).toEqual({ action: 'none' });
    expect(normalizeAction({ action: 'fire-dom-event', data: { pin: '9876' } })).toEqual({ action: 'none' });
    expect(normalizeAction('fire-dom-event')).toEqual({ action: 'none' });
    expect(warn).toHaveBeenCalledTimes(2);
    const text = JSON.stringify(warn.mock.calls);
    expect(text).toContain("'assist'");
    expect(text).toContain("'fire-dom-event'");
    expect(text).not.toContain('secret-pipeline');
    expect(text).not.toContain('9876');
  });
});

describe('resolveAction and hasAction', () => {
  const defaults = { tap_action: { action: 'sheet' as const }, icon_tap_action: { action: 'toggle' as const } };

  it('takes the user value, normalised, before the default', () => {
    expect(resolveAction({ tap_action: 'more-info' }, 'tap_action', defaults)).toEqual({ action: 'more-info' });
    expect(resolveAction({ tap_action: { action: 'navigate', navigation_path: '/x' } }, 'tap_action', defaults)).toEqual({
      action: 'navigate',
      navigation_path: '/x',
    });
  });

  it('falls back to the default, then to none; an unknown user value takes the default', () => {
    expect(resolveAction(undefined, 'tap_action', defaults)).toEqual({ action: 'sheet' });
    expect(resolveAction({}, 'icon_tap_action', defaults)).toEqual({ action: 'toggle' });
    expect(resolveAction({}, 'hold_action', defaults)).toEqual({ action: 'none' });
    expect(resolveAction({ tap_action: 'jump' as ActionName }, 'tap_action', defaults)).toEqual({ action: 'sheet' });
  });

  it('a user none wins over a default', () => {
    expect(resolveAction({ icon_tap_action: 'none' }, 'icon_tap_action', defaults)).toEqual({ action: 'none' });
  });

  it('hasAction: set and not none', () => {
    expect(hasAction(undefined)).toBe(false);
    expect(hasAction({ action: 'none' })).toBe(false);
    expect(hasAction({ action: 'toggle' })).toBe(true);
  });
});

describe('toggleService (HA table, research-ha 3.2)', () => {
  it.each([
    ['light', 'off', 'light', 'turn_on'],
    ['light', 'on', 'light', 'turn_off'],
    ['switch', 'unavailable', 'switch', 'turn_off'],
    ['fan', 'closed', 'fan', 'turn_on'],
    ['button', 'off', 'button', 'press'],
    ['input_button', '2026-12-03T10:00:00Z', 'input_button', 'press'],
    ['scene', 'on', 'scene', 'turn_on'],
    ['scene', 'off', 'scene', 'turn_on'],
    ['lock', 'locked', 'lock', 'unlock'],
    ['lock', 'unlocked', 'lock', 'lock'],
    ['lock', 'jammed', 'lock', 'lock'],
    ['cover', 'closed', 'cover', 'open_cover'],
    ['cover', 'open', 'cover', 'close_cover'],
    ['valve', 'closed', 'valve', 'open_valve'],
    ['valve', 'open', 'valve', 'close_valve'],
    ['group', 'on', 'homeassistant', 'turn_off'],
    ['group', 'off', 'homeassistant', 'turn_on'],
    ['automation', 'on', 'automation', 'turn_off'],
  ])('%s in %s: %s.%s', (domain, state, d, s) => {
    expect(toggleService(domain, state)).toEqual({ domain: d, service: s });
  });
});

describe('fireHaptic', () => {
  it('fires haptic with the type name, bubbling and composed', () => {
    const seen = listen(document, 'haptic');
    fireHaptic(el, 'selection');
    expect(seen).toHaveLength(1);
    expect([seen[0].detail, seen[0].bubbles, seen[0].composed]).toEqual(['selection', true, true]);
  });
});

describe('navigate', () => {
  it('pushes { from: location.pathname } and then fires location-changed { replace: false } on window', () => {
    const order: string[] = [];
    const push = vi.spyOn(window.history, 'pushState');
    const on = (e: Event) => order.push(`event:${JSON.stringify((e as CustomEvent).detail)}:${(e as CustomEvent).bubbles}:${(e as CustomEvent).composed}`);
    window.addEventListener('location-changed', on);
    navigate('/lovelace/rooms');
    window.removeEventListener('location-changed', on);
    expect(push).toHaveBeenCalledWith({ from: '/lovelace/0' }, '', '/lovelace/rooms');
    expect(order).toEqual(['event:{"replace":false}:true:true']);
    expect(window.location.pathname).toBe('/lovelace/rooms');
  });

  it('has the pushState shape of openHistoryFor', () => {
    const push = vi.spyOn(window.history, 'pushState');
    openHistoryFor(el, { entity_id: 'light.a' });
    window.history.replaceState(null, '', '/lovelace/0');
    navigate('/history?entity_id=light.a');
    expect(push.mock.calls[0]).toEqual(push.mock.calls[1]);
  });

  it('replace: replaceState keeps the entry back target and fires { replace: true }', () => {
    window.history.replaceState({ from: '/lovelace/home' }, '', '/lovelace/0');
    const push = vi.spyOn(window.history, 'pushState');
    const rep = vi.spyOn(window.history, 'replaceState');
    const seen = listen(window, 'location-changed');
    navigate('/lovelace/1', true);
    expect(push).not.toHaveBeenCalled();
    expect(rep).toHaveBeenCalledWith({ from: '/lovelace/home' }, '', '/lovelace/1');
    expect(seen.map((e) => e.detail)).toEqual([{ replace: true }]);
  });

  it("replace keeps HA's root state as well as from", () => {
    window.history.replaceState({ root: true, from: '/lovelace/home', dialog: 'x' }, '', '/lovelace/0');
    const rep = vi.spyOn(window.history, 'replaceState');
    navigate('/lovelace/1', true);
    expect(rep).toHaveBeenCalledWith({ root: true, from: '/lovelace/home' }, '', '/lovelace/1');
    window.history.replaceState({ root: true }, '', '/lovelace/0');
    navigate('/lovelace/2', true);
    expect(rep).toHaveBeenLastCalledWith({ root: true }, '', '/lovelace/2');
  });

  it('replace on an entry without a back target writes null state', () => {
    const rep = vi.spyOn(window.history, 'replaceState');
    navigate('/lovelace/1', true);
    expect(rep).toHaveBeenCalledWith(null, '', '/lovelace/1');
  });
});

describe('handleAction', () => {
  it('none, undefined and an unknown name run nothing and are ok', async () => {
    const { hass } = makeHass();
    const { host } = makeHost();
    const haptics = listen(el, 'haptic');
    for (const a of [undefined, 'none', { action: 'none', confirmation: true }, 'jump'] as (ActionConfig | ActionName | undefined)[]) {
      expect(await handleAction(el, hass, 'light.kitchen', a, host)).toEqual({ ok: true });
    }
    expect(hass.callService).not.toHaveBeenCalled();
    expect(host.confirm).not.toHaveBeenCalled();
    expect(haptics).toHaveLength(0);
  });

  describe('more-info', () => {
    it("fires hass-more-info with the card's entity, bubbling and composed", async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      const seen = listen(document, 'hass-more-info');
      expect(await handleAction(el, hass, 'light.kitchen', 'more-info', host)).toEqual({ ok: true });
      expect(seen.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([[{ entityId: 'light.kitchen' }, true, true]]);
    });

    it('action.entity wins over the card entity', async () => {
      const { hass } = makeHass();
      const seen = listen(el, 'hass-more-info');
      await handleAction(el, hass, 'light.kitchen', { action: 'more-info', entity: 'sensor.t' }, makeHost().host);
      expect(seen[0].detail).toEqual({ entityId: 'sensor.t' });
    });

    it('no entity: toast and haptic failure, ok false', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, undefined, 'more-info', host)).toEqual({ ok: false });
      expect(host.toast).toHaveBeenCalledWith('No entity specified');
      expect(haptics.map((e) => e.detail)).toEqual(['failure']);
    });
  });

  describe('sheet', () => {
    it('calls the host openSheet with the entity and the starting element', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      expect(await handleAction(el, hass, 'light.kitchen', 'sheet', host)).toEqual({ ok: true });
      expect(host.openSheet).toHaveBeenCalledWith('light.kitchen', el);
    });

    it('no entity: toast, ok false, no sheet', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      expect(await handleAction(el, hass, undefined, { action: 'sheet' }, host)).toEqual({ ok: false });
      expect(host.openSheet).not.toHaveBeenCalled();
      expect(host.toast).toHaveBeenCalledTimes(1);
    });
  });

  describe('toggle', () => {
    it('calls the table service with entity_id and fires haptic light', async () => {
      const { hass, calls } = makeHass();
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, 'light.kitchen', 'toggle', makeHost().host)).toEqual({ ok: true });
      await handleAction(el, hass, 'lock.front', 'toggle', makeHost().host);
      await handleAction(el, hass, 'group.all', 'toggle', makeHost().host);
      expect(calls).toEqual([
        ['light', 'turn_on', { entity_id: 'light.kitchen' }, undefined],
        ['lock', 'unlock', { entity_id: 'lock.front' }, undefined],
        ['homeassistant', 'turn_off', { entity_id: 'group.all' }, undefined],
      ]);
      expect(haptics.map((e) => e.detail)).toEqual(['light', 'light', 'light']);
    });

    it('no entity or an entity without a state: toast, no call', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      expect(await handleAction(el, hass, undefined, 'toggle', host)).toEqual({ ok: false });
      expect(await handleAction(el, hass, 'light.gone', 'toggle', host)).toEqual({ ok: false });
      expect(hass.callService).not.toHaveBeenCalled();
      expect(host.toast).toHaveBeenCalledTimes(2);
    });

    it('a rejected call is ok false with no failure haptic or toast of ours (HA toasts it), still four arguments', async () => {
      const { hass } = makeHass({ callService: vi.fn(() => Promise.reject(new Error('boom'))) });
      const { host } = makeHost();
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, 'light.kitchen', 'toggle', host)).toEqual({ ok: false });
      expect(haptics.map((e) => e.detail)).toEqual(['light']);
      expect(host.toast).not.toHaveBeenCalled();
      expect(vi.mocked(hass.callService).mock.calls[0]).toHaveLength(3);
    });
  });

  describe('navigate', () => {
    it('fires a cancelable hass-navigate { path, replace } on el, then runs the core navigate', async () => {
      const { hass } = makeHass();
      const seen = listen(el, 'hass-navigate');
      const push = vi.spyOn(window.history, 'pushState');
      const changed = listen(window, 'location-changed');
      expect(await handleAction(el, hass, undefined, { action: 'navigate', navigation_path: '/lovelace/rooms' }, makeHost().host)).toEqual({ ok: true });
      expect(seen.map((e) => [e.detail, e.cancelable, e.bubbles, e.composed])).toEqual([[{ path: '/lovelace/rooms', replace: false }, true, true, true]]);
      expect(push).toHaveBeenCalledWith({ from: '/lovelace/0' }, '', '/lovelace/rooms');
      expect(changed.map((e) => e.detail)).toEqual([{ replace: false }]);
    });

    it('navigation_replace replaces the entry', async () => {
      const { hass } = makeHass();
      const rep = vi.spyOn(window.history, 'replaceState');
      const seen = listen(el, 'hass-navigate');
      await handleAction(el, hass, undefined, { action: 'navigate', navigation_path: '/lovelace/1', navigation_replace: true }, makeHost().host);
      expect(seen[0].detail).toEqual({ path: '/lovelace/1', replace: true });
      expect(rep).toHaveBeenCalledWith(null, '', '/lovelace/1');
    });

    it('a listener that prevents hass-navigate takes over: no pushState, no location-changed', async () => {
      const { hass } = makeHass();
      el.addEventListener('hass-navigate', (e) => e.preventDefault());
      const push = vi.spyOn(window.history, 'pushState');
      const changed = listen(window, 'location-changed');
      expect(await handleAction(el, hass, undefined, { action: 'navigate', navigation_path: '/x' }, makeHost().host)).toEqual({ ok: true });
      expect(push).not.toHaveBeenCalled();
      expect(changed).toHaveLength(0);
    });

    it('no path: toast "No navigation path specified" and haptic failure', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, undefined, 'navigate', host)).toEqual({ ok: false });
      expect(host.toast).toHaveBeenCalledWith('No navigation path specified');
      expect(haptics.map((e) => e.detail)).toEqual(['failure']);
    });

    it.each([
      ['#kitchen', '#kitchen'],
      ['?edit=1', '?edit=1'],
      ['rooms', 'rooms'],
      ['../dashboard-x/0', '../dashboard-x/0'],
      [`${window.location.origin}/lovelace/2`, `${window.location.origin}/lovelace/2`],
    ])('a same-origin relative, hash or query path runs as HA navigates it: %s', async (path, pushed) => {
      const { hass } = makeHass();
      const { host } = makeHost();
      const push = vi.spyOn(window.history, 'pushState');
      const seen = listen(el, 'hass-navigate');
      expect(await handleAction(el, hass, undefined, { action: 'navigate', navigation_path: path }, host)).toEqual({ ok: true });
      expect(seen.map((e) => e.detail)).toEqual([{ path, replace: false }]);
      expect(push).toHaveBeenCalledWith({ from: expect.any(String) }, '', pushed);
      expect(host.toast).not.toHaveBeenCalled();
    });

    it.each(['//evil.example/x', '/\\evil.example/x', 'javascript:alert(1)', 'https://evil.example/', '/\t/evil.example', '\\\\evil.example/x', 'data:text/html,x', `blob:${window.location.origin}/0d4c8a5e-1b2f-4c3d-9e8f-123456789abc`])(
      'a path off this origin is refused: %s',
      async (path) => {
        const { hass } = makeHass();
        const { host } = makeHost();
        const push = vi.spyOn(window.history, 'pushState');
        const seen = listen(el, 'hass-navigate');
        expect(await handleAction(el, hass, undefined, { action: 'navigate', navigation_path: path }, host)).toEqual({ ok: false });
        expect(host.toast).toHaveBeenCalledWith('This URL is not allowed');
        expect(push).not.toHaveBeenCalled();
        expect(seen).toHaveLength(0);
      },
    );
  });

  describe('url', () => {
    it.each([
      ['https://www.home-assistant.io/docs', 'https://www.home-assistant.io/docs'],
      ['HTTP://example.com/a?b=1', 'http://example.com/a?b=1'],
      ['/local/report.html', `${window.location.origin}/local/report.html`],
    ])('opens %s in a new tab with noopener,noreferrer', async (raw, href) => {
      const { hass } = makeHass();
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      expect(await handleAction(el, hass, undefined, { action: 'url', url_path: raw }, makeHost().host)).toEqual({ ok: true });
      expect(open).toHaveBeenCalledWith(href, '_blank', 'noopener,noreferrer');
    });

    it.each([
      'javascript:alert(document.cookie)',
      'JavaScript:alert(1)',
      'java\tscript:alert(1)',
      ' javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'vbscript:msgbox(1)',
      '//evil.example/x',
      '/\\evil.example/x',
      '/\t/evil.example/x',
      'file:///etc/passwd',
      'ftp://example.com/',
      'example.com',
      'https:evil.example',
    ])('refuses %j with a toast and haptic failure', async (raw) => {
      const { hass } = makeHass();
      const { host } = makeHost();
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, undefined, { action: 'url', url_path: raw }, host)).toEqual({ ok: false });
      expect(open).not.toHaveBeenCalled();
      expect(host.toast).toHaveBeenCalledWith('This URL is not allowed');
      expect(haptics.map((e) => e.detail)).toEqual(['failure']);
    });

    it('no url: toast "No URL specified"', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      expect(await handleAction(el, hass, undefined, 'url', host)).toEqual({ ok: false });
      expect(host.toast).toHaveBeenCalledWith('No URL specified');
    });
  });

  describe('perform-action and call-service', () => {
    it('calls domain.service with data and target, awaited, haptic light', async () => {
      const { hass, calls } = makeHass();
      const haptics = listen(el, 'haptic');
      const a: ActionConfig = { action: 'perform-action', perform_action: 'light.turn_on', data: { brightness_pct: 40 }, target: { area_id: 'kitchen' } };
      expect(await handleAction(el, hass, 'light.kitchen', a, makeHost().host)).toEqual({ ok: true });
      expect(calls).toEqual([['light', 'turn_on', { brightness_pct: 40 }, { area_id: 'kitchen' }]]);
      expect(haptics.map((e) => e.detail)).toEqual(['light']);
    });

    it('the call-service alias with service and service_data', async () => {
      const { hass, calls } = makeHass();
      await handleAction(el, hass, undefined, { action: 'call-service', service: 'script.morning', service_data: { x: 1 } }, makeHost().host);
      expect(calls).toEqual([['script', 'morning', { x: 1 }, undefined]]);
    });

    it('splits as HA does (split(".", 2)): a.b.c calls a.b', async () => {
      const { hass, calls } = makeHass();
      await handleAction(el, hass, undefined, { action: 'perform-action', perform_action: 'a.b.c' }, makeHost().host);
      expect(calls).toEqual([['a', 'b', undefined, undefined]]);
    });

    it.each([undefined, '', 'light', '.turn_on', 'light.'])('no usable service (%j): toast "No action specified", no call', async (name) => {
      const { hass } = makeHass();
      const { host } = makeHost();
      expect(await handleAction(el, hass, undefined, { action: 'perform-action', perform_action: name }, host)).toEqual({ ok: false });
      expect(hass.callService).not.toHaveBeenCalled();
      expect(host.toast).toHaveBeenCalledWith('No action specified');
    });

    it('waits for the call: the result comes after the promise settles', async () => {
      let resolve!: () => void;
      const { hass } = makeHass({ callService: vi.fn(() => new Promise<void>((r) => (resolve = r))) });
      let done = false;
      const p = handleAction(el, hass, undefined, { action: 'perform-action', perform_action: 'light.turn_on' }, makeHost().host).then((r) => {
        done = true;
        return r;
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(done).toBe(false);
      resolve();
      expect(await p).toEqual({ ok: true });
    });

    it('a rejection (or a throw) is ok false with haptic failure, and the payload is never logged nor toasted', async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
      const secret = { code: '7391', pin: '7391', password: 'hunter-7391', brightness_pct: 40 };
      const { hass } = makeHass({
        callService: vi.fn(() => Promise.reject(new Error(`Service failed with ${JSON.stringify(secret)}`))),
      });
      const { host } = makeHost();
      const haptics = listen(el, 'haptic');
      const a: ActionConfig = { action: 'perform-action', perform_action: 'lock.unlock', data: secret, target: { entity_id: 'lock.front' } };
      expect(await handleAction(el, hass, 'lock.front', a, host)).toEqual({ ok: false });
      const throwing = makeHass({
        callService: vi.fn(() => {
          throw new Error(`sync ${JSON.stringify(secret)}`);
        }),
      }).hass;
      expect(await handleAction(el, throwing, 'lock.front', { ...a, confirmation: true }, host)).toEqual({ ok: false });
      expect(haptics.map((e) => e.detail)).toEqual(['light', 'warning', 'light']);
      expect(host.toast).not.toHaveBeenCalled();
      expect(vi.mocked(hass.callService).mock.calls[0]).toHaveLength(4);
      for (const s of spies) expect(s).not.toHaveBeenCalled();
      const shown = JSON.stringify([host.toast.mock.calls, host.confirm.mock.calls]);
      expect(shown).not.toContain('7391');
      expect(shown).not.toContain('hunter');
    });
  });

  describe('confirmation', () => {
    it('confirmation: true asks first with the core words when HA has none, then runs the action', async () => {
      const { hass, calls } = makeHass();
      const { host, confirms } = makeHost(true);
      const haptics = listen(el, 'haptic');
      expect(await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: true }, host)).toEqual({ ok: true });
      expect(confirms).toEqual([
        { title: 'Are you sure?', text: "Are you sure you want to run action 'toggle'?", confirmText: 'OK', dismissText: 'Cancel', closeLabel: 'Close' },
      ]);
      expect(calls).toHaveLength(1);
      expect(haptics.map((e) => e.detail)).toEqual(['warning', 'light']);
    });

    it('passes the pressing element to host.confirm, so focus returns there', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: true }, host);
      expect(host.confirm).toHaveBeenCalledTimes(1);
      expect(host.confirm.mock.calls[0][1]).toBe(el);
    });

    it('a dismissed confirmation runs nothing and is ok (not a failure)', async () => {
      const { hass } = makeHass();
      const { host } = makeHost(false);
      const seen = listen(el, 'hass-more-info');
      expect(await handleAction(el, hass, 'light.kitchen', { action: 'more-info', confirmation: true }, host)).toEqual({ ok: true });
      expect(await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: {} }, host)).toEqual({ ok: true });
      expect(seen).toHaveLength(0);
      expect(hass.callService).not.toHaveBeenCalled();
      expect(host.toast).not.toHaveBeenCalled();
    });

    it("an object's own words win", async () => {
      const { hass } = makeHass({ localize: () => 'HA word' });
      const { host, confirms } = makeHost();
      const confirmation = { title: 'Front door', text: 'Unlock the front door?', confirm_text: 'Unlock', dismiss_text: 'Keep locked' };
      await handleAction(el, hass, 'lock.front', { action: 'toggle', confirmation }, host);
      expect(confirms[0]).toMatchObject({ title: 'Front door', text: 'Unlock the front door?', confirmText: 'Unlock', dismissText: 'Keep locked' });
    });

    it("HA's own words come before the core strings", async () => {
      const words: Record<string, string> = {
        'ui.dialogs.generic.default_confirmation_title': 'Weet je het zeker?',
        'ui.common.ok': 'Oké',
        'ui.common.cancel': 'Annuleren',
        'ui.panel.lovelace.editor.action-editor.actions.toggle': 'Schakelen',
      };
      const localize = vi.fn((key: string, args?: { action?: string }) =>
        key === 'ui.panel.lovelace.cards.actions.action_confirmation' ? `Actie '${args?.action}' uitvoeren?` : (words[key] ?? ''),
      );
      const { hass } = makeHass({ localize });
      const { host, confirms } = makeHost();
      await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: true }, host);
      expect(confirms[0]).toMatchObject({ title: 'Weet je het zeker?', text: "Actie 'Schakelen' uitvoeren?", confirmText: 'Oké', dismissText: 'Annuleren' });
    });

    it('the host i18n replaces the core strings (product overrides)', async () => {
      const { hass } = makeHass();
      const { host, confirms } = makeHost();
      const t = vi.fn((_h: unknown, key: string, vars?: Record<string, string | number>) => `[${key}${vars ? `:${vars.action}` : ''}]`);
      await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: true }, { ...host, i18n: { t } });
      expect(confirms[0]).toEqual({
        title: '[core.confirm.title]',
        text: '[core.confirm.text:toggle]',
        confirmText: '[core.confirm.ok]',
        dismissText: '[core.confirm.cancel]',
        closeLabel: '[core.close]',
      });
      await handleAction(el, hass, undefined, 'url', { ...host, i18n: { t } });
      expect(host.toast).toHaveBeenLastCalledWith('[core.action.noUrl]');
    });

    it('perform-action: loads the title and services translations first, then "<Domain>: <Service>"', async () => {
      const order: string[] = [];
      const fresh = (key: string) =>
        ({ 'component.light.title': 'Light', 'component.light.services.turn_on.name': 'Turn on' })[key] ?? '';
      const loadBackendTranslation = vi.fn(async (category: string, domain?: string) => {
        order.push(`${category}:${domain}`);
        return fresh;
      });
      const { hass } = makeHass({ loadBackendTranslation, localize: () => '', services: { light: { turn_on: {} } } });
      const { host, confirms } = makeHost();
      await handleAction(el, hass, undefined, { action: 'perform-action', perform_action: 'light.turn_on', confirmation: true }, host);
      expect(order).toEqual(['title:light', 'services:light']);
      expect(confirms[0].text).toBe("Are you sure you want to run action 'Light: Turn on'?");
    });

    it('perform-action: no loader call for a service HA does not list in hass.services (handle-action.ts:72-73)', async () => {
      const loadBackendTranslation = vi.fn(async () => () => 'x');
      const { host, confirms } = makeHost();
      const a: ActionConfig = { action: 'perform-action', perform_action: 'light.turn_on', confirmation: true };
      await handleAction(el, makeHass({ loadBackendTranslation }).hass, undefined, a, host);
      await handleAction(el, makeHass({ loadBackendTranslation, services: { light: {} } }).hass, undefined, a, host);
      await handleAction(el, makeHass({ loadBackendTranslation, services: { switch: { turn_on: {} } } }).hass, undefined, a, host);
      expect(loadBackendTranslation).not.toHaveBeenCalled();
      expect(confirms.map((c) => c.text)).toEqual(Array(3).fill("Are you sure you want to run action 'light.turn_on'?"));
    });

    it("a sheet action is named with HA's more-info action name, never the raw word sheet", async () => {
      const localize = (key: string, args?: { action?: string }) =>
        key === 'ui.panel.lovelace.editor.action-editor.actions.more-info'
          ? 'More info'
          : key === 'ui.panel.lovelace.cards.actions.action_confirmation'
            ? `Run '${args?.action}'?`
            : '';
      const { host, confirms } = makeHost();
      await handleAction(el, makeHass({ localize }).hass, 'light.kitchen', { action: 'sheet', confirmation: true }, host);
      await handleAction(el, makeHass().hass, 'light.kitchen', { action: 'sheet', confirmation: true }, host);
      expect(confirms.map((c) => c.text)).toEqual(["Run 'More info'?", "Are you sure you want to run action 'more-info'?"]);
      expect(JSON.stringify(confirms)).not.toContain('sheet');
    });

    it('a rejected host.confirm() counts as dismissed: ok true, nothing runs, handleAction does not reject', async () => {
      const { hass } = makeHass();
      const { host } = makeHost();
      host.confirm.mockImplementation(() => Promise.reject(new Error('sheet gone')));
      expect(await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation: true }, host)).toEqual({ ok: true });
      host.confirm.mockImplementation(() => {
        throw new Error('sync');
      });
      expect(await handleAction(el, hass, 'light.kitchen', { action: 'sheet', confirmation: true }, host)).toEqual({ ok: true });
      expect(hass.callService).not.toHaveBeenCalled();
      expect(host.openSheet).not.toHaveBeenCalled();
      expect(host.toast).not.toHaveBeenCalled();
    });

    it("perform-action of a listed service uses HA's fallbacks: domain id, the listed name, then the service id; placeholders passed", async () => {
      const seen: unknown[] = [];
      const fresh = (key: string, args?: unknown) => {
        if (key === 'component.notify.services.send.name') {
          seen.push(args);
          return `Send to ${(args as { target?: string } | undefined)?.target ?? '?'}`;
        }
        return '';
      };
      const loadBackendTranslation = vi.fn(async () => fresh);
      const services = {
        script: { morning: { name: 'Good morning' }, evening: {} },
        notify: { send: { description_placeholders: { target: 'phone' } } },
      };
      const { host, confirms } = makeHost();
      const hass = makeHass({ loadBackendTranslation, localize: () => '', services }).hass;
      for (const name of ['script.morning', 'script.evening', 'notify.send']) {
        await handleAction(el, hass, undefined, { action: 'perform-action', perform_action: name, confirmation: true }, host);
      }
      expect(confirms.map((c) => c.text)).toEqual([
        "Are you sure you want to run action 'script: Good morning'?",
        "Are you sure you want to run action 'script: evening'?",
        "Are you sure you want to run action 'notify: Send to phone'?",
      ]);
      expect(seen).toEqual([{ target: 'phone' }]);
    });

    it('perform-action without translations (or a failing loader) names domain.service', async () => {
      const { host, confirms } = makeHost();
      await handleAction(el, makeHass().hass, undefined, { action: 'perform-action', perform_action: 'script.morning', confirmation: true }, host);
      const failing = makeHass({ loadBackendTranslation: vi.fn(() => Promise.reject(new Error('x'))), services: { script: { evening: {} } } }).hass;
      await handleAction(el, failing, undefined, { action: 'call-service', service: 'script.evening', confirmation: true }, host);
      expect(confirms.map((c) => c.text)).toEqual([
        "Are you sure you want to run action 'script.morning'?",
        "Are you sure you want to run action 'script.evening'?",
      ]);
    });

    describe('exemptions against hass.user.id', () => {
      const confirmation = { exemptions: [{ user: 'u-admin' }, { user: 'u-kid' }] };

      it('a listed user is not asked and gets no warning haptic', async () => {
        const { hass, calls } = makeHass({ user: { id: 'u-kid' } });
        const { host } = makeHost(false);
        const haptics = listen(el, 'haptic');
        expect(await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation }, host)).toEqual({ ok: true });
        expect(host.confirm).not.toHaveBeenCalled();
        expect(calls).toHaveLength(1);
        expect(haptics.map((e) => e.detail)).toEqual(['light']);
      });

      it('another user is asked', async () => {
        const { hass } = makeHass({ user: { id: 'u-guest' } });
        const { host } = makeHost(false);
        await handleAction(el, hass, 'light.kitchen', { action: 'toggle', confirmation }, host);
        expect(host.confirm).toHaveBeenCalledTimes(1);
        expect(hass.callService).not.toHaveBeenCalled();
      });

      it('no hass.user (or a user without an id) means not exempt, also against a malformed exemption', async () => {
        const { host } = makeHost(false);
        const malformed = { exemptions: [{}, { user: '' }] } as unknown as typeof confirmation;
        await handleAction(el, makeHass().hass, 'light.kitchen', { action: 'toggle', confirmation }, host);
        await handleAction(el, makeHass().hass, 'light.kitchen', { action: 'toggle', confirmation: malformed }, host);
        await handleAction(el, makeHass({ user: { id: '' } }).hass, 'light.kitchen', { action: 'toggle', confirmation: malformed }, host);
        expect(host.confirm).toHaveBeenCalledTimes(3);
      });

      it('confirmation: true has no exemptions', async () => {
        const { host } = makeHost(false);
        await handleAction(el, makeHass({ user: { id: 'u-admin' } }).hass, 'light.kitchen', { action: 'toggle', confirmation: true }, host);
        expect(host.confirm).toHaveBeenCalledTimes(1);
      });
    });

    it('the url refusal still asks first (HA order: confirmation, then the action)', async () => {
      const { hass } = makeHass();
      const { host } = makeHost(true);
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      expect(await handleAction(el, hass, undefined, { action: 'url', url_path: 'javascript:alert(1)', confirmation: true }, host)).toEqual({ ok: false });
      expect(host.confirm).toHaveBeenCalledTimes(1);
      expect(open).not.toHaveBeenCalled();
    });
  });
});

// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GestureController, bindGestures, type GestureBinding, type GestureOptions } from '../src/gestures';
import { GESTURE } from '../src/tokens';

// Synthetic pointer events: one press is pointerdown, optional moves, pointerup, then the browser's click.
type PType = 'touch' | 'mouse' | 'pen';
const ptr = (
  t: EventTarget,
  type: string,
  o: { id?: number; x?: number; y?: number; kind?: PType; button?: number; buttons?: number; primary?: boolean } = {},
) =>
  t.dispatchEvent(
    new PointerEvent(type, {
      pointerId: o.id ?? 1,
      clientX: o.x ?? 0,
      clientY: o.y ?? 0,
      pointerType: o.kind ?? 'touch',
      button: o.button ?? 0,
      buttons: o.buttons ?? 1,
      isPrimary: o.primary ?? true,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
const click = (t: EventTarget) => {
  const e = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1 });
  t.dispatchEvent(e);
  return e;
};
const key = (t: EventTarget, type: 'keydown' | 'keyup', k: string, repeat = false) => {
  const e = new KeyboardEvent(type, { key: k, repeat, bubbles: true, composed: true, cancelable: true });
  t.dispatchEvent(e);
  return e;
};

let parent: HTMLDivElement;
let btn: HTMLButtonElement;
let binding: GestureBinding | undefined;
let parentClicks: number;

function make(o: Partial<GestureOptions> = {}) {
  const cb = { onTap: vi.fn(), onHold: vi.fn(), onDoubleTap: vi.fn() };
  binding = bindGestures(btn, { ...cb, ...o });
  return cb;
}

/** A full press: down, optional moves, up after `ms`, then the click the browser sends. Returns the click event. */
function press(ms = 0, moves: [number, number][] = [], o: { id?: number; kind?: PType } = {}) {
  ptr(btn, 'pointerdown', o);
  for (const [x, y] of moves) ptr(btn, 'pointermove', { ...o, x, y });
  vi.advanceTimersByTime(ms);
  ptr(btn, 'pointerup', o);
  return click(btn);
}

beforeEach(() => {
  vi.useFakeTimers();
  parent = document.createElement('div');
  btn = document.createElement('button');
  parent.append(btn);
  document.body.append(parent);
  parentClicks = 0;
  parent.addEventListener('click', () => parentClicks++);
});

afterEach(() => {
  binding?.dispose();
  binding = undefined;
  parent.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('bindGestures', () => {
  it('uses the GESTURE tokens: hold 500, double tap 250, slop 10', () => {
    expect(GESTURE).toEqual({ holdMs: 500, doubleTapMs: 250, slop: 10 });
  });

  describe('without hold and double tap (D-23)', () => {
    it('binds no pointer listener: only click', () => {
      const add = vi.spyOn(btn, 'addEventListener');
      make();
      expect(add.mock.calls.map((c) => c[0])).toEqual(['click']);
    });

    it('the plain click is the tap; pointer events alone do nothing; the click propagates', () => {
      const cb = make();
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(800);
      ptr(btn, 'pointerup');
      expect(cb.onTap).not.toHaveBeenCalled();
      const e = click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(false);
      expect(parentClicks).toBe(1);
    });
  });

  describe('hold (GD3)', () => {
    it('fires on release after 500 ms, never before release; the click after it is swallowed', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(GESTURE.holdMs);
      vi.advanceTimersByTime(2000);
      expect(cb.onHold).not.toHaveBeenCalled();
      ptr(btn, 'pointerup');
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      const e = click(btn);
      expect(e.defaultPrevented).toBe(true);
      expect(parentClicks).toBe(0);
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('a release at 499 ms is a tap, at once (no double-tap action), and its click passes without a second tap', () => {
      const cb = make({ hasHold: true });
      const e = press(GESTURE.holdMs - 1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
      expect(parentClicks).toBe(1);
    });

    it('works the same for a mouse and a pen', () => {
      const cb = make({ hasHold: true });
      press(600, [], { kind: 'mouse' });
      press(600, [], { kind: 'pen' });
      expect(cb.onHold).toHaveBeenCalledTimes(2);
    });

    it('a secondary mouse button starts nothing', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { kind: 'mouse', button: 2 });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup', { kind: 'mouse', button: 2 });
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('contextmenu is suppressed with a hold action', () => {
      make({ hasHold: true });
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      btn.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    });

    it('contextmenu is left alone without a hold action', () => {
      make({ hasDoubleTap: true });
      const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      btn.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(false);
    });
  });

  describe('slop (10 px, hypot from the start)', () => {
    it('exactly 10 px still counts; beyond it the press is off and its click swallowed', () => {
      const cb = make({ hasHold: true });
      press(0, [[6, 8]]);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      const e = press(0, [[8, 7]]);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(true);
    });

    it('moving beyond the slop aborts a hold, also after it was reached', () => {
      const cb = make({ hasHold: true });
      press(0, [[0, 11]]);
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(700);
      ptr(btn, 'pointermove', { x: 11 });
      ptr(btn, 'pointermove', { x: 0 });
      ptr(btn, 'pointerup');
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });
  });

  describe('double tap (GD1)', () => {
    it('a single tap waits 250 ms only when a double-tap action exists', () => {
      const cb = make({ hasDoubleTap: true });
      press();
      expect(cb.onTap).not.toHaveBeenCalled();
      vi.advanceTimersByTime(GESTURE.doubleTapMs - 1);
      expect(cb.onTap).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      expect(cb.onDoubleTap).not.toHaveBeenCalled();
    });

    it('two taps inside the window are one double tap and no tap; its click is swallowed, the first one is not', () => {
      const cb = make({ hasDoubleTap: true });
      const first = press();
      vi.advanceTimersByTime(200);
      const second = press();
      expect(cb.onDoubleTap).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1000);
      expect(cb.onTap).not.toHaveBeenCalled();
      expect(first.defaultPrevented).toBe(false);
      expect(second.defaultPrevented).toBe(true);
      expect(parentClicks).toBe(1);
    });

    it('two taps further apart than the window are two taps', () => {
      const cb = make({ hasDoubleTap: true });
      press();
      vi.advanceTimersByTime(260);
      press();
      vi.advanceTimersByTime(260);
      expect(cb.onTap).toHaveBeenCalledTimes(2);
      expect(cb.onDoubleTap).not.toHaveBeenCalled();
    });

    it('with hold and double tap: a hold is a hold, a tap still waits', () => {
      const cb = make({ hasHold: true, hasDoubleTap: true });
      press(600);
      vi.advanceTimersByTime(300);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(cb.onTap).not.toHaveBeenCalled();
      press(100);
      expect(cb.onTap).not.toHaveBeenCalled();
      vi.advanceTimersByTime(250);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancels', () => {
    it('a second pointer cancels the press (neither finger fires)', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { id: 1 });
      ptr(btn, 'pointerdown', { id: 2, primary: false });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup', { id: 2, primary: false });
      ptr(btn, 'pointerup', { id: 1 });
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('pointercancel cancels: no hold and no tap from that press', () => {
      const cb = make({ hasHold: true, hasDoubleTap: true });
      ptr(btn, 'pointerdown', { id: 5 });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointercancel', { id: 5 });
      vi.advanceTimersByTime(1000);
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('a hold with a new pointer id after a pointercancel still fires (RC1 repro)', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { id: 5 });
      ptr(btn, 'pointercancel', { id: 5 });
      ptr(btn, 'pointerdown', { id: 6 });
      vi.advanceTimersByTime(700);
      ptr(btn, 'pointerup', { id: 6 });
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('a touch hold after a mouse leave and a release outside (no pointerup here) still fires', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { id: 1, kind: 'mouse' });
      ptr(btn, 'pointerleave', { id: 1, kind: 'mouse' });
      // The mouse button comes up outside the target: this binding never sees that pointerup.
      ptr(btn, 'pointerdown', { id: 7 });
      vi.advanceTimersByTime(700);
      ptr(btn, 'pointerup', { id: 7 });
      expect(cb.onHold).toHaveBeenCalledTimes(1);
    });

    it('a stale press after a pointercancel leaves no window listener behind', () => {
      make({ hasHold: true });
      const remove = vi.spyOn(window, 'removeEventListener');
      ptr(btn, 'pointerdown', { id: 5 });
      ptr(btn, 'pointercancel', { id: 5 });
      expect(remove.mock.calls.map((c) => c[0])).toEqual(['scroll', 'wheel', 'pointerdown']);
    });

    it.each(['scroll', 'wheel'])('%s anywhere on the page cancels', (type) => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      document.body.dispatchEvent(new Event(type, { bubbles: true }));
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup');
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('scroll and wheel listeners on window exist only during a press', () => {
      make({ hasHold: true });
      const add = vi.spyOn(window, 'addEventListener');
      const remove = vi.spyOn(window, 'removeEventListener');
      ptr(btn, 'pointerdown');
      expect(add.mock.calls.map((c) => c[0])).toEqual(['scroll', 'wheel', 'pointerdown']);
      ptr(btn, 'pointerup');
      expect(remove.mock.calls.map((c) => c[0])).toEqual(['scroll', 'wheel', 'pointerdown']);
    });

    it('a second pointer going down anywhere else on the page cancels the press (BH-A 9)', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { id: 1 });
      ptr(document.body, 'pointerdown', { id: 2, primary: false });
      vi.advanceTimersByTime(600);
      ptr(document.body, 'pointerup', { id: 2, primary: false });
      ptr(btn, 'pointerup', { id: 1 });
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
      // A short tap with another finger down elsewhere does not fire either.
      ptr(btn, 'pointerdown', { id: 3 });
      ptr(parent, 'pointerdown', { id: 4 });
      ptr(btn, 'pointerup', { id: 3 });
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('a mouse leaving the button cancels; a touch leave (after its up) does not matter', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { kind: 'mouse' });
      ptr(btn, 'pointerleave', { kind: 'mouse' });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup', { kind: 'mouse' });
      expect(cb.onHold).not.toHaveBeenCalled();
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointerleave');
      ptr(btn, 'pointerup');
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('cancel() (a slider drag start, GD4) drops the press; the click that ends the drag is swallowed', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointermove', { x: 8 });
      binding!.cancel();
      vi.advanceTimersByTime(2000);
      ptr(btn, 'pointerup', { x: 80 });
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('cancel() drops a tap waiting for the double-tap window', () => {
      const cb = make({ hasDoubleTap: true });
      press();
      binding!.cancel();
      vi.advanceTimersByTime(500);
      expect(cb.onTap).not.toHaveBeenCalled();
    });
  });

  describe('keyboard (GD1)', () => {
    it('Enter and Space are a tap, at once without a double-tap action; their native click is prevented', () => {
      const cb = make({ hasHold: true });
      expect(key(btn, 'keydown', 'Enter').defaultPrevented).toBe(true);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      expect(key(btn, 'keydown', ' ').defaultPrevented).toBe(true);
      expect(key(btn, 'keyup', ' ').defaultPrevented).toBe(true);
      expect(cb.onTap).toHaveBeenCalledTimes(2);
      expect(cb.onHold).not.toHaveBeenCalled();
    });

    it('a repeat keydown is ignored', () => {
      const cb = make({ hasHold: true });
      key(btn, 'keydown', 'Enter');
      key(btn, 'keydown', 'Enter', true);
      key(btn, 'keydown', 'Enter', true);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('with a double-tap action a key waits the window; two presses inside it are a double tap', () => {
      const cb = make({ hasDoubleTap: true });
      key(btn, 'keydown', 'Enter');
      expect(cb.onTap).not.toHaveBeenCalled();
      vi.advanceTimersByTime(250);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      key(btn, 'keydown', ' ');
      vi.advanceTimersByTime(100);
      key(btn, 'keydown', ' ');
      vi.advanceTimersByTime(500);
      expect(cb.onDoubleTap).toHaveBeenCalledTimes(1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('other keys do nothing', () => {
      const cb = make({ hasHold: true });
      expect(key(btn, 'keydown', 'a').defaultPrevented).toBe(false);
      expect(key(btn, 'keydown', 'Escape').defaultPrevented).toBe(false);
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('a key arms no click rule: a later assistive click after Enter or Space is a tap of its own (BH-A 8)', () => {
      const cb = make({ hasHold: true });
      key(btn, 'keydown', 'Enter');
      key(btn, 'keyup', 'Enter');
      expect(click(btn).defaultPrevented).toBe(false);
      expect(cb.onTap).toHaveBeenCalledTimes(2);
      key(btn, 'keydown', ' ');
      key(btn, 'keyup', ' ');
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(4);
    });
  });

  describe('click without a press (assistive technology)', () => {
    it('is a tap, through the double-tap window when one is set', () => {
      const cb = make({ hasHold: true });
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      binding!.dispose();
      const cb2 = make({ hasDoubleTap: true });
      click(btn);
      expect(cb2.onTap).not.toHaveBeenCalled();
      vi.advanceTimersByTime(250);
      expect(cb2.onTap).toHaveBeenCalledTimes(1);
    });

    it('a trailing click 700 ms late (a main-thread stall) is still the press click, never a second tap', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointerup');
      vi.advanceTimersByTime(700);
      expect(click(btn).defaultPrevented).toBe(false);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup');
      vi.advanceTimersByTime(700);
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('the rule covers one click only, and the next pointerdown or keydown clears it', () => {
      const cb = make({ hasHold: true });
      press(0, [[0, 40]]);
      expect(cb.onTap).not.toHaveBeenCalled();
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      // A cancelled move with no browser click, then a key: the leftover rule is gone, the AT click is a tap.
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointermove', { x: 40 });
      ptr(btn, 'pointerup');
      key(btn, 'keydown', 'Shift');
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(2);
    });
  });

  describe('touch: no compatibility click after a press that ended in pointerup (BH-A 1, BH-B 1)', () => {
    /** A touchend; `down` is how many fingers stay on the screen (TouchEvent.touches). */
    const touchend = (t: EventTarget = btn, cancelable = true, down = 0) => {
      const e = new Event('touchend', { bubbles: true, composed: true, cancelable });
      Object.defineProperty(e, 'touches', { value: { length: down } });
      t.dispatchEvent(e);
      return e;
    };

    it('two fingers on the target, the second lifts first: no stray tap from the first finger', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { id: 1 });
      ptr(btn, 'pointerdown', { id: 2, primary: false });
      ptr(btn, 'pointerup', { id: 2, primary: false });
      expect(touchend(btn, true, 1).defaultPrevented).toBe(false); // one finger still down: not this press's end
      ptr(btn, 'pointerup', { id: 1 });
      const last = touchend();
      // The browser sends a click only when the last touchend was not prevented; then the swallow rule must catch it.
      const clickPrevented = last.defaultPrevented || click(btn).defaultPrevented;
      expect(clickPrevented).toBe(true);
      expect(cb.onTap).not.toHaveBeenCalled();
      expect(cb.onHold).not.toHaveBeenCalled();
    });

    it('a touchend-first press leaves nothing behind: a mouse hold after it still swallows its click', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      expect(touchend().defaultPrevented).toBe(true);
      ptr(btn, 'pointerup');
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      ptr(btn, 'pointerdown', { kind: 'mouse' });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup', { kind: 'mouse' });
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('the touchend after a hold, a double tap, a tap with a hold set and a cancelled press is prevented', () => {
      const cb = make({ hasHold: true, hasDoubleTap: true });
      const ends: boolean[] = [];
      const touchPress = (ms: number, moves: [number, number][] = []) => {
        ptr(btn, 'pointerdown');
        for (const [x, y] of moves) ptr(btn, 'pointermove', { x, y });
        vi.advanceTimersByTime(ms);
        ptr(btn, 'pointerup');
        ends.push(touchend().defaultPrevented);
      };
      touchPress(600); // hold
      touchPress(0); // first tap of a double tap
      vi.advanceTimersByTime(100);
      touchPress(0); // the double tap
      touchPress(0, [[0, 40]]); // moved past the slop: cancelled
      expect(ends).toEqual([true, true, true, true]);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(cb.onDoubleTap).toHaveBeenCalledTimes(1);
      binding!.dispose();
      const cb2 = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointerup'); // a short tap with a hold action set fires on pointerup
      expect(cb2.onTap).toHaveBeenCalledTimes(1);
      expect(touchend().defaultPrevented).toBe(true);
    });

    it('binds touchend non-passive on the target', () => {
      const add = vi.spyOn(btn, 'addEventListener');
      make({ hasHold: true });
      expect(add.mock.calls.filter((c) => c[0] === 'touchend').map((c) => c[2])).toEqual([{ passive: false }]);
    });

    it('a prevented touchend clears the click rule: the next assistive click is a tap', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup');
      expect(touchend().defaultPrevented).toBe(true);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(click(btn).defaultPrevented).toBe(false);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('a touchend that cannot be cancelled keeps the rule, so the click after a hold is still swallowed', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup');
      expect(touchend(btn, false).defaultPrevented).toBe(false);
      expect(click(btn).defaultPrevented).toBe(true);
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('scrolling is untouched: no touchend is prevented after a pointercancel (swipe), nor twice, nor for a mouse', () => {
      make({ hasHold: true });
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointercancel');
      expect(touchend().defaultPrevented).toBe(false);
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointerup');
      expect(touchend().defaultPrevented).toBe(true);
      expect(touchend().defaultPrevented).toBe(false);
      ptr(btn, 'pointerdown', { kind: 'mouse' });
      ptr(btn, 'pointerup', { kind: 'mouse' });
      expect(touchend().defaultPrevented).toBe(false);
    });

    it('a pen press prevents its touchend too (a stylus sends touch events on Chrome Android and iPad Safari)', () => {
      const cb = make({ hasHold: true });
      ptr(btn, 'pointerdown', { kind: 'pen' });
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup', { kind: 'pen' });
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(touchend().defaultPrevented).toBe(true);
    });

    it('a touchend that comes before its pointerup is prevented as well, and that pointerup arms no click rule', () => {
      const cb = make({ hasHold: true, hasDoubleTap: true });
      // A hold: touchend first, then pointerup.
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(600);
      expect(touchend().defaultPrevented).toBe(true);
      ptr(btn, 'pointerup');
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(touchend().defaultPrevented).toBe(false); // nothing left to prevent
      // No click came, so none is waiting: the next assistive click is a tap (after the double-tap window).
      click(btn);
      vi.advanceTimersByTime(250);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      // A double tap in the same order fires once, at its second pointerup, timings unchanged.
      for (let i = 0; i < 2; i++) {
        ptr(btn, 'pointerdown');
        expect(touchend().defaultPrevented).toBe(true);
        ptr(btn, 'pointerup');
        vi.advanceTimersByTime(100);
      }
      vi.advanceTimersByTime(300);
      expect(cb.onDoubleTap).toHaveBeenCalledTimes(1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('a plain binding (no hold, no double tap) adds no touchend listener: its tap runs on the click', () => {
      const cb = make();
      ptr(btn, 'pointerdown');
      ptr(btn, 'pointerup');
      expect(touchend().defaultPrevented).toBe(false);
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });
  });

  describe('update and dispose', () => {
    it('update keeps the listeners when the flags stay and uses the new callbacks', () => {
      const cb = make({ hasHold: true });
      const add = vi.spyOn(btn, 'addEventListener');
      const onTap = vi.fn();
      binding!.update({ hasHold: true, onTap });
      press();
      expect(add).not.toHaveBeenCalled();
      expect(onTap).toHaveBeenCalledTimes(1);
      expect(cb.onTap).not.toHaveBeenCalled();
    });

    it('update rebinds when a flag changes: to plain click, and back to gestures', () => {
      const cb = make({ hasHold: true });
      binding!.update({ onTap: cb.onTap });
      ptr(btn, 'pointerdown');
      vi.advanceTimersByTime(600);
      ptr(btn, 'pointerup');
      expect(cb.onTap).not.toHaveBeenCalled();
      click(btn);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
      binding!.update({ ...cb, hasHold: true });
      press(600);
      expect(cb.onHold).toHaveBeenCalledTimes(1);
      expect(cb.onTap).toHaveBeenCalledTimes(1);
    });

    it('dispose removes every listener and pending timer', () => {
      const cb = make({ hasHold: true, hasDoubleTap: true });
      press();
      binding!.dispose();
      vi.advanceTimersByTime(1000);
      press(600);
      click(btn);
      key(btn, 'keydown', 'Enter');
      vi.advanceTimersByTime(1000);
      expect(cb.onTap).not.toHaveBeenCalled();
      expect(cb.onHold).not.toHaveBeenCalled();
      expect(cb.onDoubleTap).not.toHaveBeenCalled();
    });
  });
});

describe('GestureController', () => {
  class Host extends LitElement {
    gestures = new GestureController(this);
    protected override render() {
      return html`<button></button>`;
    }
  }
  customElements.define('test-gesture-host', Host);

  async function mount() {
    const host = document.createElement('test-gesture-host') as Host;
    document.body.append(host);
    await host.updateComplete;
    return host;
  }

  it('binds, updates in place for the same target and rebinds a new one', async () => {
    const host = await mount();
    const a = host.shadowRoot!.querySelector('button')!;
    const b = document.createElement('button');
    host.shadowRoot!.append(b);
    const t1 = vi.fn();
    const t2 = vi.fn();
    host.gestures.bind(a, { hasHold: true, onTap: t1 });
    host.gestures.bind(a, { hasHold: true, onTap: t2 });
    click(a);
    expect([t1.mock.calls.length, t2.mock.calls.length]).toEqual([0, 1]);
    host.gestures.bind(b, { hasHold: true, onTap: t1 });
    click(a);
    click(b);
    expect([t1.mock.calls.length, t2.mock.calls.length]).toEqual([1, 1]);
    host.gestures.bind(undefined, { onTap: t1 });
    click(b);
    expect(t1).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('cancel() reaches the binding; hostDisconnected disposes; a later bind on the same target binds again', async () => {
    const host = await mount();
    const btnIn = host.shadowRoot!.querySelector('button')!;
    const onTap = vi.fn();
    const onHold = vi.fn();
    host.gestures.bind(btnIn, { hasHold: true, onTap, onHold });
    ptr(btnIn, 'pointerdown');
    host.gestures.cancel();
    vi.advanceTimersByTime(600);
    ptr(btnIn, 'pointerup');
    expect(onHold).not.toHaveBeenCalled();
    host.remove();
    click(btnIn);
    expect(onTap).not.toHaveBeenCalled();
    document.body.append(host);
    host.gestures.bind(btnIn, { hasHold: true, onTap, onHold });
    click(btnIn);
    expect(onTap).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('a host removed and appended again keeps its binding without a new bind() (BH-A 2)', async () => {
    const host = await mount();
    const btnIn = host.shadowRoot!.querySelector('button')!;
    const onTap = vi.fn();
    const onHold = vi.fn();
    host.gestures.bind(btnIn, { hasHold: true, onTap, onHold });
    click(btnIn);
    expect(onTap).toHaveBeenCalledTimes(1);
    host.remove();
    click(btnIn);
    expect(onTap).toHaveBeenCalledTimes(1);
    const other = document.createElement('div');
    document.body.append(other);
    other.append(host);
    click(btnIn);
    expect(onTap).toHaveBeenCalledTimes(2);
    ptr(btnIn, 'pointerdown');
    vi.advanceTimersByTime(600);
    ptr(btnIn, 'pointerup');
    expect(onHold).toHaveBeenCalledTimes(1);
    // Bound once again, not twice: one click is one tap.
    click(btnIn);
    click(btnIn);
    expect(onTap).toHaveBeenCalledTimes(3);
    other.remove();
  });
});

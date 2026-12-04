import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { GESTURE } from './tokens';

/**
 * The gesture recogniser (plan 2.1.2; GD1 to GD3, GD7, D-23). Pointer events only; the timing is GESTURE in tokens.ts
 * (hold 500 ms, double-tap window 250 ms, slop 10 px):
 * - the hold timer starts on `pointerdown` only when `hasHold`; a hold fires on `pointerup` once held (GD3);
 * - a single tap fires at once, unless `hasDoubleTap`: then after the double-tap window (GD1);
 * - movement over the slop (hypot from the start) cancels the hold and suppresses the tap; a second pointer going down
 *   anywhere on the page, `pointercancel`, `scroll`, `wheel` and a mouse leaving the target cancel; a new primary pointerdown always
 *   starts a fresh press (a press whose pointerup never came, after a cancel or a release outside, is dropped);
 *   `contextmenu` is suppressed only when there is a hold action;
 * - Enter and Space are a tap and wait the double-tap window when `hasDoubleTap`; a repeat keydown is ignored; their
 *   native click is prevented (Enter on keydown, Space on keyup), so a key arms no click rule;
 * - a touch or pen press prevents its `touchend` (non-passive listener on the target, as HA's action handler), whether
 *   the touchend comes after the press's pointerup or before it, so the browser sends no compatibility click: a hold,
 *   double tap or tap that opens a dialog at once can not have that click land on the dialog's controls, and the tap
 *   neither clicks ancestors nor focuses the target. Scrolling is untouched (a swipe ends in pointercancel, touchmove is
 *   never prevented, and a touchend during a scroll cannot be cancelled);
 * - the native `click` after a hold, a double tap or a cancelled press is swallowed (default prevented, propagation
 *   stopped); after a plain tap it is ignored; the rule holds for the next click only, however late it comes, and is
 *   cleared by the next pointerdown or keydown, or by a prevented touchend (no click follows it); a `click` without a
 *   press before it (assistive technology) is a tap; targets stay `<button>` elements;
 * - without hold and double tap no pointer listener is bound and the plain `click` drives the tap (D-23).
 * Nothing is drawn while a hold is pending beyond the target's own pressed state (GD2).
 */

/** What a bound target recognises and whom it tells. `onHold` and `onDoubleTap` are only called when their `has` flag is set. */
export interface GestureOptions {
  hasHold?: boolean;
  hasDoubleTap?: boolean;
  onTap: () => void;
  onHold?: () => void;
  onDoubleTap?: () => void;
}

/** A live binding of one target. */
export interface GestureBinding {
  /** New options for the same target (listeners are rebound only when `hasHold` or `hasDoubleTap` changed). */
  update(options: GestureOptions): void;
  /**
   * Drop the pending tap, hold and double tap without firing. A drag on the same target calls it when the drag starts
   * (the compact slider after 8 px horizontal, GD4); the click that ends the drag is swallowed.
   */
  cancel(): void;
  /** Remove every listener and timer. */
  dispose(): void;
}

/** One press, from pointerdown to pointerup. */
interface Press {
  id: number;
  x: number;
  y: number;
  held: boolean;
  cancelled: boolean;
  /** Not a mouse: touch, or a pen (a stylus also sends touch events on Chrome Android and iPad Safari). */
  touch: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** How the click that follows a press or a key is treated: `swallow` stops it, `ignore` lets it pass without a tap. */
type ClickRule = 'swallow' | 'ignore';

/** Bind the recogniser to `target`. */
export function bindGestures(target: HTMLElement, options: GestureOptions): GestureBinding {
  let opts = options;
  let gestures = false;
  let press: Press | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let rule: ClickRule | undefined;
  let windowBound = false;
  /** A touch or pen press ended in pointerup: its touchend (which follows) is prevented, so no compatibility click comes. */
  let touchEnded = false;
  /** The live press's touchend came first and was prevented: no click follows, so its pointerup arms no click rule. */
  let noClick = false;

  const clearPress = () => {
    if (press?.timer !== undefined) clearTimeout(press.timer);
    if (press) press.timer = undefined;
  };
  const clearPending = () => {
    if (pending !== undefined) clearTimeout(pending);
    pending = undefined;
  };
  /** The rule for the next click; a main-thread stall cannot expire it, the next pointerdown or keydown clears it. */
  const expect = (kind: ClickRule) => {
    rule = noClick ? undefined : kind;
  };

  /** A tap, or with a double-tap action the start or end of a double tap. Returns true when it completed a double tap. */
  const tap = (): boolean => {
    if (!opts.hasDoubleTap) {
      opts.onTap();
      return false;
    }
    if (pending !== undefined) {
      clearPending();
      opts.onDoubleTap?.();
      return true;
    }
    pending = setTimeout(() => {
      pending = undefined;
      opts.onTap();
    }, GESTURE.doubleTapMs);
    return false;
  };

  /** Cancel the press in progress: it stays known until its pointerup, which then fires nothing and swallows the click. */
  const cancelPress = () => {
    if (!press) return;
    clearPress();
    press.cancelled = true;
    press.held = false;
    unbindWindow();
  };

  const onWindowCancel = () => cancelPress();
  /** Another pointer going down anywhere (a second finger elsewhere) while the press is live: the press is off. */
  const onWindowPointerDown = (e: PointerEvent) => {
    if (press && e.pointerId !== press.id) cancelPress();
  };
  const bindWindow = () => {
    if (windowBound) return;
    windowBound = true;
    window.addEventListener('scroll', onWindowCancel, { capture: true, passive: true });
    window.addEventListener('wheel', onWindowCancel, { capture: true, passive: true });
    window.addEventListener('pointerdown', onWindowPointerDown, { capture: true, passive: true });
  };
  function unbindWindow() {
    if (!windowBound) return;
    windowBound = false;
    window.removeEventListener('scroll', onWindowCancel, { capture: true });
    window.removeEventListener('wheel', onWindowCancel, { capture: true });
    window.removeEventListener('pointerdown', onWindowPointerDown, { capture: true });
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!e.isPrimary) {
      // A second finger: the whole press is off (and a lone non-primary pointer starts nothing).
      cancelPress();
      return;
    }
    // A primary pointer always starts afresh: a press whose pointerup never came is dropped.
    clearPress();
    unbindWindow();
    rule = undefined;
    touchEnded = false;
    noClick = false;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, held: false, cancelled: false, touch: e.pointerType !== 'mouse' };
    const p = press;
    if (opts.hasHold) {
      p.timer = setTimeout(() => {
        p.timer = undefined;
        p.held = true;
      }, GESTURE.holdMs);
    }
    bindWindow();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!press || press.cancelled || e.pointerId !== press.id) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > GESTURE.slop) cancelPress();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const p = press;
    clearPress();
    press = undefined;
    unbindWindow();
    // Mark it now, whatever the press fires (a callback may throw or open a dialog): the touchend that follows is
    // prevented, unless it already came first.
    touchEnded = p.touch && !noClick;
    if (p.cancelled) return expect('swallow');
    if (p.held) {
      expect('swallow');
      opts.onHold?.();
      return;
    }
    // Set before the callback runs, so a callback that throws or rebinds cannot leave the click unhandled.
    expect('ignore');
    if (tap()) expect('swallow');
  };

  const onPointerCancel = (e: PointerEvent) => {
    // No pointerup and no click follow a pointercancel: drop the press entirely.
    if (!press || e.pointerId !== press.id) return;
    clearPress();
    press = undefined;
    unbindWindow();
  };

  const onPointerLeave = (e: PointerEvent) => {
    // A mouse that leaves the button while pressed (touch and pen keep an implicit capture until they lift).
    if (e.pointerType === 'mouse' && press && e.pointerId === press.id) cancelPress();
  };

  const onTouchEnd = (e: TouchEvent) => {
    // A press that just ended in pointerup, or one still live whose pointerup follows (the order is not guaranteed).
    // Live only when no finger stays down: another finger lifting first is not this press's touchend (HA's
    // activeTouchCount).
    const live = !!press?.touch && (e.touches?.length ?? 0) === 0;
    if (!touchEnded && !live) return;
    touchEnded = false;
    if (!e.cancelable) return;
    // No compatibility mouse events and no click follow, so the click rule has nothing left to act on.
    e.preventDefault();
    rule = undefined;
    if (live) noClick = true;
  };

  const onClick = (e: MouseEvent) => {
    if (rule) {
      const kind = rule;
      rule = undefined;
      if (kind === 'swallow') {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    rule = undefined;
    // No press before it: a click from assistive technology, the same tap.
    tap();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    rule = undefined;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // The native click of Enter is prevented here, that of Space on keyup; no click rule is armed, so the next
    // assistive click still counts (BH-A 8).
    e.preventDefault();
    if (e.repeat) return;
    tap();
  };

  const onKeyUp = (e: KeyboardEvent) => {
    // A button fires its click for Space on keyup: prevent it, the keydown was the tap.
    if (e.key === ' ') e.preventDefault();
  };

  const onContextMenu = (e: Event) => e.preventDefault();

  const plainClick = () => opts.onTap();

  const bind = () => {
    gestures = !!(opts.hasHold || opts.hasDoubleTap);
    if (!gestures) {
      target.addEventListener('click', plainClick);
      return;
    }
    target.addEventListener('pointerdown', onPointerDown);
    target.addEventListener('pointermove', onPointerMove);
    target.addEventListener('pointerup', onPointerUp);
    target.addEventListener('pointercancel', onPointerCancel);
    target.addEventListener('pointerleave', onPointerLeave);
    // Non-passive: it prevents the compatibility click; touchend never blocks scrolling.
    target.addEventListener('touchend', onTouchEnd, { passive: false });
    target.addEventListener('click', onClick);
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    if (opts.hasHold) target.addEventListener('contextmenu', onContextMenu);
  };

  const unbind = () => {
    target.removeEventListener('click', plainClick);
    target.removeEventListener('pointerdown', onPointerDown);
    target.removeEventListener('pointermove', onPointerMove);
    target.removeEventListener('pointerup', onPointerUp);
    target.removeEventListener('pointercancel', onPointerCancel);
    target.removeEventListener('pointerleave', onPointerLeave);
    target.removeEventListener('touchend', onTouchEnd);
    target.removeEventListener('click', onClick);
    target.removeEventListener('keydown', onKeyDown);
    target.removeEventListener('keyup', onKeyUp);
    target.removeEventListener('contextmenu', onContextMenu);
    unbindWindow();
  };

  const reset = () => {
    clearPress();
    clearPending();
    press = undefined;
    rule = undefined;
    touchEnded = false;
    noClick = false;
  };

  bind();

  return {
    update(next) {
      const rebind = !!next.hasHold !== !!opts.hasHold || !!next.hasDoubleTap !== !!opts.hasDoubleTap;
      if (rebind) {
        unbind();
        reset();
      }
      opts = next;
      if (rebind) bind();
    },
    cancel() {
      clearPending();
      cancelPress();
    },
    dispose() {
      unbind();
      reset();
    },
  };
}

/**
 * The recogniser as a Lit controller: create it in the card's constructor (`gestures = new GestureController(this)`),
 * call bind() from `updated()` with the rendered target. It disposes the binding on `hostDisconnected` and binds the
 * same target with the same options again on `hostConnected`, so a card that is moved (or re-appended) keeps working
 * without a new render.
 */
export class GestureController implements ReactiveController {
  private _target?: HTMLElement;
  private _options?: GestureOptions;
  private _binding?: GestureBinding;

  constructor(host: ReactiveControllerHost) {
    host.addController(this);
  }

  /** Bind `target` with `options`; a different target than last time is rebound, undefined unbinds. */
  bind(target: HTMLElement | null | undefined, options: GestureOptions): void {
    if (target && target === this._target && this._binding) {
      this._options = options;
      this._binding.update(options);
      return;
    }
    this._dispose();
    this._target = target ?? undefined;
    this._options = target ? options : undefined;
    if (target) this._binding = bindGestures(target, options);
  }

  /** Drop the pending tap, hold and double tap without firing (GestureBinding.cancel()). */
  cancel(): void {
    this._binding?.cancel();
  }

  hostConnected(): void {
    // Bound before and disconnected since: bind the same target again (the next bind() from updated() may never come).
    if (this._target && this._options && !this._binding) this._binding = bindGestures(this._target, this._options);
  }

  hostDisconnected(): void {
    // Keeps the target and options for hostConnected().
    this._binding?.dispose();
    this._binding = undefined;
  }

  private _dispose(): void {
    this._binding?.dispose();
    this._binding = undefined;
    this._target = undefined;
    this._options = undefined;
  }
}

// @vitest-environment happy-dom
import { LitElement, html } from 'lit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MENU } from '../src/chrome';
import { glassTokens } from '../src/glass-styles';
import { ChoiceListController, placePopover, popoverStyles, renderChoiceList, type ChoiceOption } from '../src/popover';
import { cssRules } from './helpers/css-rules';

const OPTIONS: ChoiceOption[] = [
  { value: 'off', label: 'Off' },
  { value: 'eco', label: 'Eco' },
  { value: 'comfort', label: 'Comfort' },
  { value: 'boost', label: 'Boost' },
];

const t = (key: string, vars?: Record<string, string | number>) => (key === 'core.choice.list' ? `${vars?.name} options` : key);

class PopHost extends LitElement {
  ctl = new ChoiceListController(this);
  preview = false;
  protected override render() {
    return html`<button class="anchor">Mode</button>${renderChoiceList(this.ctl, { label: 'Mode', t })}`;
  }
}
customElements.define('test-pop-host', PopHost);

let host: PopHost;
let picked: string[];

const anchorEl = () => host.shadowRoot!.querySelector<HTMLElement>('.anchor')!;
const panel = () => host.shadowRoot!.querySelector<HTMLElement>('.lc-pop');
const rows = () => [...host.shadowRoot!.querySelectorAll<HTMLElement>('.mitem')];
const focused = () => (host.shadowRoot!.activeElement as HTMLElement | null)?.dataset.value;
const key = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true, ...init });
  (host.shadowRoot!.activeElement ?? panel()!).dispatchEvent(e);
  return e;
};

async function openList(selected: string | undefined = 'eco', options = OPTIONS) {
  host.ctl.open(anchorEl(), options, selected, (v) => picked.push(v));
  await host.updateComplete;
  await Promise.resolve();
}

beforeEach(async () => {
  picked = [];
  host = document.createElement('test-pop-host') as PopHost;
  document.body.append(host);
  await host.updateComplete;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('placePopover', () => {
  const anchor = (over: Partial<{ top: number; bottom: number; left: number; width: number }> = {}) => ({ top: 100, bottom: 144, left: 16, width: 368, ...over });

  it('opens 6 px under the anchor, as wide as the anchor (400 x 760)', () => {
    expect(placePopover(anchor(), { width: 368, height: 200 }, { width: 400, height: 760 })).toEqual({ side: 'below', top: 150, left: 16, width: 368, maxHeight: 200 });
  });

  it('caps the height at MENU.maxHeight', () => {
    expect(placePopover(anchor(), { width: 368, height: 900 }, { width: 400, height: 760 }).maxHeight).toBe(MENU.maxHeight);
  });

  it('is at least 188 wide for a narrow anchor (1024 x 768)', () => {
    const p = placePopover(anchor({ left: 300, width: 120 }), { width: 120, height: 200 }, { width: 1024, height: 768 });
    expect([p.left, p.width]).toEqual([300, 188]);
  });

  it('flips above when it does not fit below and fits above', () => {
    const p = placePopover(anchor({ top: 600, bottom: 644 }), { width: 368, height: 200 }, { width: 400, height: 760 });
    expect(p).toEqual({ side: 'above', top: 394, left: 16, width: 368, maxHeight: 200 });
  });

  it('keeps the gap above the anchor, the same 6 px', () => {
    const p = placePopover(anchor({ top: 600, bottom: 644 }), { width: 368, height: 200 }, { width: 400, height: 760 });
    expect(600 - (p.top + p.maxHeight)).toBe(MENU.popover.gap);
  });

  it('shortens on the larger side when neither side holds the full height', () => {
    const p = placePopover(anchor({ top: 100, bottom: 144 }), { width: 368, height: 264 }, { width: 400, height: 330 });
    expect(p.side).toBe('below');
    expect(p.maxHeight).toBe(330 - 144 - 12);
    const q = placePopover(anchor({ top: 200, bottom: 244 }), { width: 368, height: 264 }, { width: 400, height: 330 });
    expect(q.side).toBe('above');
    expect(q.maxHeight).toBe(200 - 12);
    expect(q.top + q.maxHeight).toBe(200 - 6);
  });

  it('shifts sideways to stay inside the viewport', () => {
    const right = placePopover(anchor({ left: 300, width: 188 }), { width: 188, height: 100 }, { width: 400, height: 760 });
    expect(right.left + right.width).toBe(400 - MENU.popover.gap);
    const left = placePopover(anchor({ left: -30, width: 188 }), { width: 188, height: 100 }, { width: 400, height: 760 });
    expect(left.left).toBe(MENU.popover.gap);
  });

  it('never exceeds a narrow viewport', () => {
    const p = placePopover(anchor({ left: 0, width: 600 }), { width: 600, height: 100 }, { width: 400, height: 760 });
    expect(p.width).toBe(400 - 2 * MENU.popover.gap);
    expect(p.left).toBe(MENU.popover.gap);
  });

  it('1024 x 768: below for a mid anchor, above for a low one', () => {
    expect(placePopover(anchor({ top: 300, bottom: 344, width: 300 }), { width: 300, height: 264 }, { width: 1024, height: 768 }).side).toBe('below');
    expect(placePopover(anchor({ top: 600, bottom: 644, width: 300 }), { width: 300, height: 264 }, { width: 1024, height: 768 }).side).toBe('above');
  });
});

describe('ChoiceListController: open and aria', () => {
  it('renders nothing while closed and a menu of menuitemradio rows when open', async () => {
    expect(panel()).toBeNull();
    await openList('eco');
    const p = panel()!;
    expect(p.getAttribute('role')).toBe('menu');
    expect(p.getAttribute('aria-label')).toBe('Mode options');
    expect(p.getAttribute('popover')).toBe('manual');
    expect(rows().map((r) => r.getAttribute('role'))).toEqual(Array(4).fill('menuitemradio'));
    expect(rows().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
    expect(host.ctl.isOpen).toBe(true);
  });

  it('puts focus on the selected row, else the first', async () => {
    await openList('comfort');
    expect(focused()).toBe('comfort');
    host.ctl.close('outside');
    await host.updateComplete;
    await openList('');
    expect(focused()).toBe('off');
  });

  it('has one tab stop (roving tabindex) on the active row', async () => {
    await openList('eco');
    expect(rows().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1', '-1']);
  });

  it('does not open an empty list', async () => {
    await openList('x', []);
    expect(host.ctl.isOpen).toBe(false);
    expect(panel()).toBeNull();
  });

  it('uses the Popover API where showPopover exists, else the fixed fallback class', async () => {
    await openList();
    expect(panel()!.classList.contains('fb')).toBe(true);
    host.ctl.close('outside');
    await host.updateComplete;
    const show = vi.fn();
    (HTMLElement.prototype as unknown as Record<string, unknown>).showPopover = show;
    try {
      await openList();
      expect(panel()!.classList.contains('fb')).toBe(false);
      expect(show).toHaveBeenCalledTimes(1);
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).showPopover;
    }
  });

  it('positions the panel from placePopover (px style)', async () => {
    const zero = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('anchor') ? ({ top: 100, bottom: 144, left: 16, right: 384, width: 368, height: 44, x: 16, y: 100, toJSON() {} } as DOMRect) : zero;
    });
    await openList();
    const s = panel()!.style;
    expect([s.left, s.width]).toEqual(['16px', '368px']);
    expect(s.top).toBe('150px');
  });
});

describe('ChoiceListController: keyboard (TOK-20)', () => {
  it('ArrowDown and ArrowUp move with wrap', async () => {
    await openList('boost');
    key('ArrowDown');
    expect(focused()).toBe('off');
    key('ArrowUp');
    expect(focused()).toBe('boost');
    key('ArrowUp');
    expect(focused()).toBe('comfort');
  });

  it('Home and End move to the first and last row', async () => {
    await openList('eco');
    key('End');
    expect(focused()).toBe('boost');
    key('Home');
    expect(focused()).toBe('off');
  });

  it('arrows only move focus: nothing is picked', async () => {
    await openList('eco');
    key('ArrowDown');
    expect(picked).toEqual([]);
    expect(host.ctl.isOpen).toBe(true);
  });

  it('Enter picks the focused row, closes and puts focus on the anchor', async () => {
    await openList('eco');
    key('ArrowDown');
    key('Enter');
    await host.updateComplete;
    expect(picked).toEqual(['comfort']);
    expect(host.ctl.isOpen).toBe(false);
    expect(panel()).toBeNull();
    expect(host.shadowRoot!.activeElement).toBe(anchorEl());
  });

  it('Space picks the focused row', async () => {
    await openList('eco');
    key('End');
    key(' ');
    expect(picked).toEqual(['boost']);
  });

  it('a click picks that row', async () => {
    await openList('eco');
    rows()[3].click();
    expect(picked).toEqual(['boost']);
    expect(host.ctl.isOpen).toBe(false);
  });

  it('Escape closes, stops propagation, prevents default and returns focus to the anchor', async () => {
    await openList('eco');
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const e = key('Escape');
    document.removeEventListener('keydown', outer);
    await host.updateComplete;
    expect(outer).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
    expect(host.ctl.isOpen).toBe(false);
    expect(picked).toEqual([]);
    expect(host.shadowRoot!.activeElement).toBe(anchorEl());
  });

  it('Tab closes, does not prevent the default and focus is on the anchor so the browser moves on from there', async () => {
    await openList('eco');
    const e = key('Tab');
    expect(e.defaultPrevented).toBe(false);
    expect(host.ctl.isOpen).toBe(false);
    expect(host.shadowRoot!.activeElement).toBe(anchorEl());
  });

  it('ignores keys while composing', async () => {
    await openList('eco');
    key('Escape', { isComposing: true });
    expect(host.ctl.isOpen).toBe(true);
  });

  it('keeps the wrap order in RTL (vertical keys do not mirror)', async () => {
    host.dir = 'rtl';
    await openList('off');
    key('ArrowUp');
    expect(focused()).toBe('boost');
  });
});

describe('ChoiceListController: type-ahead (GD7-6)', () => {
  it('jumps to the first row whose label starts with the typed letters', async () => {
    await openList('off');
    key('c');
    expect(focused()).toBe('comfort');
    key('b');
    expect(focused()).toBe('comfort');
  });

  it('adds letters inside 500 ms and starts over after it', async () => {
    vi.useFakeTimers();
    const options = [
      { value: 'a', label: 'Auto' },
      { value: 'b', label: 'Boost' },
      { value: 'c', label: 'Comfort' },
      { value: 'd', label: 'Cool' },
    ];
    await openList('a', options);
    key('c');
    expect(focused()).toBe('c');
    vi.advanceTimersByTime(499);
    key('o');
    key('o');
    expect(focused()).toBe('d');
    vi.advanceTimersByTime(499);
    key('l');
    expect(focused()).toBe('d');
    vi.advanceTimersByTime(500);
    key('b');
    expect(focused()).toBe('b');
  });

  it('each key restarts the 500 ms, expiry clears the buffer', async () => {
    vi.useFakeTimers();
    const options = [
      { value: 'cool', label: 'Cool' },
      { value: 'comfort', label: 'Comfort' },
    ];
    await openList('cool', options);
    key('c');
    vi.advanceTimersByTime(400);
    key('o');
    vi.advanceTimersByTime(400);
    key('m');
    expect(focused()).toBe('comfort');
    vi.advanceTimersByTime(500);
    key('c');
    expect(focused()).toBe('cool');
  });

  it('is case insensitive, a miss keeps focus, and it does not pick', async () => {
    await openList('eco');
    key('B');
    expect(focused()).toBe('boost');
    key('z');
    expect(focused()).toBe('boost');
    expect(picked).toEqual([]);
  });

  it('Space inside a typed phrase continues it; with an empty buffer it picks', async () => {
    const options = [
      { value: 'a', label: 'Auto' },
      { value: 'lr', label: 'Living room' },
      { value: 'l', label: 'Lounge' },
    ];
    await openList('a', options);
    key('l');
    key('i');
    key('v');
    key('i');
    key('n');
    key('g');
    key(' ');
    key('r');
    expect(focused()).toBe('lr');
    expect(picked).toEqual([]);
  });
});

describe('ChoiceListController: refresh (GD7-8)', () => {
  it('keeps focus on the same option when it still exists, even when it moves', async () => {
    await openList('eco');
    key('ArrowDown');
    expect(focused()).toBe('comfort');
    host.ctl.refresh([OPTIONS[3], OPTIONS[2], OPTIONS[1], OPTIONS[0]], 'eco');
    await host.updateComplete;
    await Promise.resolve();
    expect(focused()).toBe('comfort');
    expect(rows().map((r) => r.dataset.value)).toEqual(['boost', 'comfort', 'eco', 'off']);
  });

  it('moves focus to the selected row when the focused option is gone', async () => {
    await openList('eco');
    key('ArrowDown');
    host.ctl.refresh([OPTIONS[0], OPTIONS[1], OPTIONS[3]], 'boost');
    await host.updateComplete;
    await Promise.resolve();
    expect(focused()).toBe('boost');
    expect(rows().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
  });

  it('falls back to the first row when neither the focused nor the selected option exists', async () => {
    await openList('eco');
    host.ctl.refresh([OPTIONS[2], OPTIONS[3]], undefined);
    await host.updateComplete;
    await Promise.resolve();
    expect(focused()).toBe('comfort');
  });

  it('does nothing while closed and stays open', async () => {
    host.ctl.refresh(OPTIONS, 'eco');
    expect(host.ctl.isOpen).toBe(false);
    await openList('eco');
    host.ctl.refresh(OPTIONS, 'boost');
    expect(host.ctl.isOpen).toBe(true);
  });

  it('a pick after a refresh sends the raw value of the refreshed row', async () => {
    await openList('eco');
    host.ctl.refresh([{ value: 'eco', label: 'Eco mode' }, ...OPTIONS.slice(2)], 'eco');
    await host.updateComplete;
    rows()[0].click();
    expect(picked).toEqual(['eco']);
  });
});

describe('ChoiceListController: close rules', () => {
  const pointerdown = (target: EventTarget) => target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));

  it('closes on an outside pointerdown, not on the panel or the anchor', async () => {
    await openList('eco');
    pointerdown(panel()!);
    pointerdown(rows()[1]);
    pointerdown(anchorEl());
    expect(host.ctl.isOpen).toBe(true);
    pointerdown(document.body);
    expect(host.ctl.isOpen).toBe(false);
    expect(picked).toEqual([]);
  });

  it('an outside close does not take focus', async () => {
    await openList('eco');
    pointerdown(document.body);
    await host.updateComplete;
    expect(host.shadowRoot!.activeElement).not.toBe(anchorEl());
  });

  it('closes on a window resize', async () => {
    await openList('eco');
    window.dispatchEvent(new Event('resize'));
    expect(host.ctl.isOpen).toBe(false);
  });

  it('closes on a scroll only when the anchor moved', async () => {
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 44, left: 16, right: 384, width: 368, height: 44, x: 16, y: top, toJSON() {} }) as DOMRect);
    await openList('eco');
    document.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(true);
    top = 80;
    document.body.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(false);
  });

  it('a scroll inside the panel never closes', async () => {
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 44, left: 16, right: 384, width: 368, height: 44, x: 16, y: top, toJSON() {} }) as DOMRect);
    await openList('eco');
    top = 10;
    panel()!.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(true);
  });

  it('closes on disconnect', async () => {
    await openList('eco');
    host.remove();
    expect(host.ctl.isOpen).toBe(false);
  });

  it('closes when the host card enters preview (also the editor preview pane)', async () => {
    await openList('eco');
    host.preview = true;
    host.requestUpdate();
    await host.updateComplete;
    await host.updateComplete;
    expect(host.ctl.isOpen).toBe(false);
    expect(panel()).toBeNull();
  });

  it('close(reason) twice is harmless', async () => {
    await openList('eco');
    host.ctl.close('outside');
    host.ctl.close('resize');
    expect(host.ctl.isOpen).toBe(false);
  });

  it('opens again after a close', async () => {
    await openList('eco');
    host.ctl.close('escape');
    await host.updateComplete;
    await openList('boost');
    expect(focused()).toBe('boost');
  });
});

describe('ChoiceListController: listeners', () => {
  it('one listener set while open and none after close, over 50 open and close cycles', async () => {
    const key = (type: string, capture: unknown) => `${type}:${Boolean(typeof capture === 'object' ? (capture as AddEventListenerOptions)?.capture : capture)}`;
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    const listeners = new Set<{ type: string; fn: unknown; k: string }>();
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, opt?: boolean | AddEventListenerOptions) => {
      listeners.add({ type, fn, k: key(type, opt) });
      add(type, fn, opt);
    }) as typeof window.addEventListener);
    vi.spyOn(window, 'removeEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, opt?: boolean | EventListenerOptions) => {
      for (const l of listeners) if (l.type === type && l.fn === fn && l.k === key(type, opt)) listeners.delete(l);
      remove(type, fn, opt);
    }) as typeof window.removeEventListener);
    const ours = () => [...listeners].filter((l) => ['pointerdown', 'scroll', 'resize'].includes(l.type));
    expect(ours()).toHaveLength(0);
    await openList('eco');
    expect(ours()).toHaveLength(3);
    await openList('boost');
    expect(ours()).toHaveLength(3);
    host.ctl.close('pick');
    expect(ours()).toHaveLength(0);
    for (let i = 0; i < 50; i++) {
      await openList('eco');
      expect(ours()).toHaveLength(3);
      host.ctl.close(i % 2 ? 'escape' : 'outside');
      expect(ours()).toHaveLength(0);
    }
    await openList('eco');
    host.remove();
    expect(ours()).toHaveLength(0);
  });

  it('the type-ahead timer does not outlive close', async () => {
    vi.useFakeTimers();
    await openList('eco');
    key('c');
    host.ctl.close('outside');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('scroll in shadow roots', () => {
  async function inShadow() {
    const outer = document.createElement('div');
    document.body.append(outer);
    const sr = outer.attachShadow({ mode: 'open' });
    sr.append(host);
    await host.updateComplete;
    return sr;
  }
  let top = 100;
  const mockRect = () =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 44, left: 16, right: 384, width: 368, height: 44, x: 16, y: top, toJSON() {} }) as DOMRect);

  it('a shadow scroller that moves the anchor closes the list', async () => {
    top = 100;
    const sr = await inShadow();
    mockRect();
    await openList('eco');
    top = 60;
    sr.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(false);
  });

  it('a shadow scroller that does not move the anchor leaves it open', async () => {
    top = 100;
    const sr = await inShadow();
    mockRect();
    await openList('eco');
    sr.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(true);
  });

  it('adds the capture scroll listener on each root above the anchor and removes it on close', async () => {
    const sr = await inShadow();
    const add = vi.spyOn(sr, 'addEventListener');
    const remove = vi.spyOn(sr, 'removeEventListener');
    await openList('eco');
    expect(add.mock.calls.filter((c) => c[0] === 'scroll')).toHaveLength(1);
    host.ctl.close('pick');
    expect(remove.mock.calls.filter((c) => c[0] === 'scroll')).toHaveLength(1);
  });
});

describe('scroll in a slotting shadow root', () => {
  it('a card slotted into a shadow scroller closes the list when that scroll moves the anchor', async () => {
    const scroller = document.createElement('div');
    const sr = scroller.attachShadow({ mode: 'open' });
    sr.innerHTML = '<slot></slot>';
    document.body.append(scroller);
    scroller.append(host);
    // happy-dom does not assign slots: say what a browser says.
    Object.defineProperty(host, 'assignedSlot', { value: sr.querySelector('slot'), configurable: true });
    await host.updateComplete;
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 44, left: 16, right: 384, width: 368, height: 44, x: 16, y: top, toJSON() {} }) as DOMRect);
    await openList('eco');
    sr.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(true);
    top = 50;
    sr.dispatchEvent(new Event('scroll'));
    expect(host.ctl.isOpen).toBe(false);
  });
});

describe('row height', () => {
  it('rows do not shrink in the flex column', () => {
    expect(cssRules(popoverStyles.cssText).get('.lc-pop .mitem')).toEqual(['flex: none']);
  });
});

describe('popoverStyles', () => {
  const rules = cssRules(popoverStyles.cssText);
  const get = (sel: string) => (rules.get(sel) ?? []).join(' ');

  it('is the single glass surface of the tile frame with the MENU panel numbers', () => {
    const pop = get('.lc-pop');
    expect(pop).toContain('background: var(--lc-bg)');
    expect(pop).toContain('backdrop-filter: blur(var(--lc-blur, 30px)) saturate(170%)');
    expect(pop).toContain('inset 0 0 0 1px var(--lc-edge)');
    expect(pop).toContain('border: 0');
    expect(pop).toContain('border-radius: 16px');
    expect(pop).toContain('padding: 6px');
    expect(pop).toContain('gap: 2px');
    expect(pop).toContain('min-width: 188px');
    expect(pop).toContain('max-height: 264px');
    expect(pop).toContain('overflow-y: auto');
    expect(pop).toContain('z-index: 5');
    expect(pop).toContain('position: fixed');
    expect(pop).toContain('0 20px 40px -20px rgba(0, 0, 0, 0.6)');
  });

  it('has no inner menu panel tint and no colour of its own', () => {
    const text = popoverStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(get('.lc-pop')).not.toContain('--lc-menu-panel');
    const own = [...text.matchAll(/\.lc-pop[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join(' ');
    expect(own).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('hover only inside @media (hover: hover)', () => {
    const text = popoverStyles.cssText;
    expect([...cssRules(text).keys()].filter((k) => k.includes(':hover'))).toEqual(["@media (hover: hover) | .mitem:hover:not([aria-disabled='true'])"]);
    const outside = text.replace(/@media \(hover: hover\)\s*\{[\s\S]*?\}\s*\}/, '');
    expect(outside).not.toContain(':hover');
  });

  it('the selected row is the menu pill plus the check, the focus ring is --lc-bright 2 px inside', () => {
    const text = popoverStyles.cssText;
    expect(text).toContain('background: var(--lc-menu-pill-on)');
    expect(text).toMatch(/\.mitem:focus-visible\s*\{\s*outline: 2px solid var\(--lc-bright\);\s*outline-offset: -2px;/);
  });

  it('shows the panel only while popover-open or on the fallback class', () => {
    expect(get('.lc-pop:popover-open')).toBe('display: flex');
    expect(get('.lc-pop.fb')).toBe('display: flex');
    expect(get('.lc-pop')).not.toContain('display');
  });

  it('has no transition, and the motion guards switch everything off', () => {
    expect(get('.lc-pop')).not.toContain('transition');
    const text = popoverStyles.cssText;
    expect(text).toContain('prefers-reduced-motion: reduce');
    expect(text).toContain('.lc-pop.still');
  });

  it('still reads the glass tokens a card provides', () => {
    expect(glassTokens.cssText).toContain('--lc-menu-pill-on');
  });
});

describe('renderChoiceList motion', () => {
  it('adds the still class under look.motion minimal', async () => {
    class MotionHost extends LitElement {
      ctl = new ChoiceListController(this);
      protected override render() {
        return html`<button class="anchor">x</button>${renderChoiceList(this.ctl, { label: 'Mode', t, motion: 'minimal' })}`;
      }
    }
    customElements.define('test-pop-motion', MotionHost);
    const h = document.createElement('test-pop-motion') as MotionHost;
    document.body.append(h);
    await h.updateComplete;
    h.ctl.open(h.shadowRoot!.querySelector('.anchor')!, OPTIONS, 'eco', () => {});
    await h.updateComplete;
    expect(h.shadowRoot!.querySelector('.lc-pop')!.classList.contains('still')).toBe(true);
  });
});

describe('scroll chaining and focus management (BH-B 3, 4, 5, 6)', () => {
  const pointerdown = (target: EventTarget) => target.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
  const settled = async () => {
    await host.updateComplete;
    await Promise.resolve();
  };

  it('the panel contains its overscroll, so a scroll past the list end never scrolls the page (BH-B 3)', () => {
    expect(cssRules(popoverStyles.cssText).get('.lc-pop')).toContain('overscroll-behavior: contain');
  });

  it('the panel is focusable by script and pointer only (tabindex -1), so a click on its padding keeps the keys (BH-B 4)', async () => {
    await openList('eco');
    expect(panel()!.getAttribute('tabindex')).toBe('-1');
    expect(rows().filter((r) => r.getAttribute('tabindex') === '0')).toHaveLength(1);
    panel()!.focus();
    expect(host.shadowRoot!.activeElement).toBe(panel());
    const esc = key('Escape');
    expect([esc.defaultPrevented, esc.cancelBubble, host.ctl.isOpen]).toEqual([true, true, false]);
  });

  it('a close for resize, scroll, edit or an empty refresh with focus in the list puts focus on the anchor (BH-B 5)', async () => {
    let top = 100;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top, bottom: top + 44, left: 16, right: 384, width: 368, height: 44, x: 16, y: top, toJSON() {} }) as DOMRect);
    const closers: [string, () => void | Promise<void>][] = [
      ['resize', () => void window.dispatchEvent(new Event('resize'))],
      ['scroll', () => {
        top -= 20;
        window.dispatchEvent(new Event('scroll'));
      }],
      ['edit', async () => {
        host.preview = true;
        host.requestUpdate();
        await host.updateComplete;
        host.preview = false;
      }],
      ['refresh', () => host.ctl.refresh([], undefined)],
    ];
    for (const [name, close] of closers) {
      await openList('eco');
      expect(focused(), name).toBe('eco');
      await close();
      await settled();
      expect(host.ctl.isOpen, name).toBe(false);
      expect(host.shadowRoot!.activeElement, name).toBe(anchorEl());
      anchorEl().blur();
    }
  });

  it('an outside close, and any close while focus is outside the list, leaves focus alone (BH-B 5)', async () => {
    await openList('eco');
    pointerdown(document.body);
    await settled();
    expect(host.shadowRoot!.activeElement).toBeNull();
    await openList('eco');
    (host.shadowRoot!.activeElement as HTMLElement).blur();
    window.dispatchEvent(new Event('resize'));
    await settled();
    expect(host.shadowRoot!.activeElement).toBeNull();
  });

  it('PageUp and PageDown are kept from the page: default prevented, the focused row stays (BH-B 5)', async () => {
    await openList('boost');
    for (const k of ['PageDown', 'PageUp']) {
      const e = key(k);
      expect(e.defaultPrevented, k).toBe(true);
      expect(focused(), k).toBe('boost');
      expect(host.ctl.isOpen, k).toBe(true);
    }
  });

  it('a refresh scrolls the focused row into view inside the panel, nearest edge (BH-B 6)', async () => {
    const many: ChoiceOption[] = Array.from({ length: 12 }, (_, i) => ({ value: `o${i}`, label: `Option ${i}` }));
    await openList('o0', many);
    const p = panel()!;
    Object.defineProperty(p, 'clientHeight', { configurable: true, get: () => 100 });
    // Rows 44 high with gap 2 under the 6 px padding, at their current place in the list (keyed rows move on a refresh).
    const lay = () =>
      rows().forEach((r) => {
        Object.defineProperty(r, 'offsetTop', { configurable: true, get: () => 6 + rows().indexOf(r) * 46 });
        Object.defineProperty(r, 'offsetHeight', { configurable: true, get: () => 44 });
      });
    lay();
    key('End');
    expect(focused()).toBe('o11');
    p.scrollTop = 0;
    host.ctl.refresh([...many].reverse(), 'o0'); // o11 is now the first row: already in view
    await settled();
    expect([focused(), p.scrollTop]).toEqual(['o11', 0]);
    host.ctl.refresh(many, 'o0'); // o11 back at the end, out of view below
    await settled();
    expect([focused(), p.scrollTop]).toEqual(['o11', 6 + 11 * 46 + 44 - 100]);
    p.scrollTop = 400;
    host.ctl.refresh([many[0], many[11], ...many.slice(1, 11)], 'o0'); // o11 second, out of view above
    await settled();
    expect([focused(), p.scrollTop]).toEqual(['o11', 6 + 46]);
  });
});

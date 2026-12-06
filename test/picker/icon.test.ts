// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { editorStyles } from '../../src/editor';
import { createI18n } from '../../src/i18n';
import { ICONS } from '../../src/icons';
import { MDI_ICONS } from '../../src/mdi';
import { LiquidIconPicker, LiquidPickerBase } from '../../src/picker/index';

// The icon picker (plan 2.1.2). Core defines no element, so the test defines its own tag.
customElements.define('c2-test-icon', class extends LiquidIconPicker {});

const { t: rawT } = createI18n([]);
const t = (key: string, vars?: Record<string, string | number>) => rawT({ language: 'en' }, key, vars);
type Picker = LiquidIconPicker & { updateComplete: Promise<boolean> };

async function mount(value?: string, label = 'Icon') {
  const el = document.createElement('c2-test-icon') as Picker;
  el.t = t;
  el.label = label;
  el.value = value;
  const seen: unknown[] = [];
  el.addEventListener('value-changed', (e) => seen.push((e as CustomEvent).detail.value));
  document.body.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  return {
    el,
    root,
    seen,
    input: () => root.querySelector<HTMLInputElement>('.combo input')!,
    search: () => root.querySelector<HTMLInputElement>('.search input'),
    panel: () => root.querySelector('.ipanel:not([hidden])'),
    cells: () => [...root.querySelectorAll<HTMLButtonElement>('.cell')],
    rows: () => [...root.querySelectorAll<HTMLButtonElement>('.prow')],
    settle: async () => {
      await el.updateComplete;
      await el.updateComplete;
    },
  };
}
const key = (target: Element, k: string, init: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true, ...init }));

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('LiquidIconPicker and the inherited Escape handling', () => {
  it('does not override the Escape keydown or cancel handler: they are not own properties of its prototype', () => {
    for (const name of ['escapeKeydown', 'dialogCancel']) {
      expect(Object.prototype.hasOwnProperty.call(LiquidIconPicker.prototype, name), name).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(LiquidPickerBase.prototype, name), name).toBe(true);
    }
  });

  it('an instance has the base\'s bound handlers, which call the base prototype methods on the instance', async () => {
    const keydown = vi.spyOn(LiquidPickerBase.prototype as unknown as { escapeKeydown: (e: KeyboardEvent) => void }, 'escapeKeydown');
    const cancel = vi.spyOn(LiquidPickerBase.prototype as unknown as { dialogCancel: (e: Event) => void }, 'dialogCancel');
    const { el } = await mount();
    const bound = el as unknown as { onEscapeKeydown: (e: KeyboardEvent) => void; onDialogCancel: (e: Event) => void };
    expect(Object.prototype.hasOwnProperty.call(el, 'onEscapeKeydown')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(el, 'onDialogCancel')).toBe(true);
    const ev = new KeyboardEvent('keydown', { key: 'Escape' });
    const cn = new Event('cancel');
    bound.onEscapeKeydown(ev);
    bound.onDialogCancel(cn);
    expect(keydown.mock.contexts[0]).toBe(el);
    expect(keydown.mock.calls[0][0]).toBe(ev);
    expect(cancel.mock.contexts[0]).toBe(el);
  });

  it('puts the inherited keydown handler on the wrapper around both the field and the panel', async () => {
    const keydown = vi.spyOn(LiquidPickerBase.prototype as unknown as { escapeKeydown: (e: KeyboardEvent) => void }, 'escapeKeydown');
    const m = await mount('bulb');
    m.input().click();
    await m.settle();
    key(m.input(), 'Escape');
    key(m.search()!, 'Escape');
    expect(keydown).toHaveBeenCalledTimes(2);
    expect(keydown.mock.calls.map((c) => (c[0] as KeyboardEvent).key)).toEqual(['Escape', 'Escape']);
  });

  it('takes editorStyles first, then the base picker rules, then its own rules without a shadow', () => {
    const styles = (LiquidIconPicker as unknown as { styles: { cssText?: string }[] }).styles;
    expect(styles[0]).toBe(editorStyles);
    expect(styles).toHaveLength(3);
    expect(styles[2].cssText).not.toMatch(/shadow/);
  });
});

describe('field, glyph and hints', () => {
  it('shows the value in the field with its glyph and no hint for an ICONS key or a known mdi name', async () => {
    for (const v of ['bulb', 'mdi:thermometer']) {
      const m = await mount(v);
      expect(m.input().value).toBe(v);
      expect(m.root.querySelector('.pv path')!.getAttribute('d')).toBe(v === 'bulb' ? ICONS.bulb : ICONS.thermometer);
      expect(m.root.querySelector('.vline')).toBeNull();
      m.el.remove();
    }
  });

  it('keeps a free value and says "Unknown icon, using the default" when iconFor() does not know it', async () => {
    const m = await mount('mdi:does-not-exist');
    expect(m.input().value).toBe('mdi:does-not-exist');
    const hint = m.root.querySelector('.vline')!;
    expect(hint.getAttribute('role')).toBe('alert');
    expect(hint.textContent).toContain('Unknown icon, using the default');
    expect(hint.querySelector('path')!.getAttribute('d')).toBe(ICONS.alert);
  });

  it('shows no hint and the neutral glyph for an empty value', async () => {
    const m = await mount(undefined);
    expect(m.input().value).toBe('');
    expect(m.root.querySelector('.vline')).toBeNull();
    expect(m.root.querySelector('.pv path')!.getAttribute('d')).toBe(ICONS.none);
  });

  it('is a combobox that names its panel, and the panel is closed at first', async () => {
    const m = await mount('bulb');
    const input = m.input();
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-label')).toBe('Icon');
    expect(m.panel()).toBeNull();
    expect(m.input().hasAttribute('aria-controls')).toBe(false);
  });
});

describe('the panel', () => {
  it('opens on a click in the field and lists every ICONS key and every mdi row, with the glyph each maps to', async () => {
    const m = await mount();
    m.input().click();
    await m.settle();
    expect(m.input().getAttribute('aria-expanded')).toBe('true');
    expect(m.panel()!.classList.contains('ipanel')).toBe(true);
    expect(m.panel()!.getAttribute('role')).toBe('dialog');
    expect(m.cells().map((c) => c.dataset.icon)).toEqual(Object.keys(ICONS));
    expect(m.rows().map((r) => r.dataset.icon)).toEqual(Object.keys(MDI_ICONS));
    const row = m.rows().find((r) => r.dataset.icon === 'mdi:thermometer')!;
    expect(row.querySelector('path')!.getAttribute('d')).toBe(ICONS.thermometer);
    expect(row.querySelector('.to')!.textContent).toBe('thermometer');
    expect(m.root.querySelector('.grid')!.getAttribute('role')).toBe('listbox');
    expect(m.root.querySelector('.rows')!.getAttribute('aria-label')).toBe('mdi icon names');
    expect(m.input().getAttribute('aria-controls')).toBe(m.panel()!.id);
  });

  it('shows the 0.9.0 icons as soon as they are in ICONS (decision 2)', async () => {
    const m = await mount();
    m.input().click();
    await m.settle();
    const names = m.cells().map((c) => c.dataset.icon);
    for (const k of Object.keys(ICONS)) expect(names).toContain(k);
  });

  it('filters by key and by mdi name, case insensitive, and says No match', async () => {
    const m = await mount();
    m.input().click();
    await m.settle();
    const s = m.search()!;
    s.value = 'THERMO';
    s.dispatchEvent(new Event('input'));
    await m.settle();
    expect(m.cells().map((c) => c.dataset.icon)).toEqual(['thermometer']);
    expect(m.rows().map((r) => r.dataset.icon!).every((n) => n.includes('thermo') || MDI_ICONS[n] === 'thermometer')).toBe(true);
    expect(m.rows().length).toBeGreaterThan(0);
    s.value = 'zzzz-nothing';
    s.dispatchEvent(new Event('input'));
    await m.settle();
    expect(m.cells()).toHaveLength(0);
    expect(m.root.querySelector('.none')!.textContent).toBe('No match');
  });

  it('marks the selected cell with the primary fill class and the selected mdi row with the shared active-row class', async () => {
    const a = await mount('bulb');
    a.input().click();
    await a.settle();
    expect(a.cells().filter((c) => c.classList.contains('on')).map((c) => c.dataset.icon)).toEqual(['bulb']);
    expect(a.cells().find((c) => c.dataset.icon === 'bulb')!.getAttribute('aria-selected')).toBe('true');
    expect(a.rows().filter((r) => r.classList.contains('on'))).toHaveLength(0);
    a.el.remove();
    const b = await mount('mdi:thermometer');
    b.input().click();
    await b.settle();
    expect(b.rows().filter((r) => r.classList.contains('on')).map((r) => r.dataset.icon)).toEqual(['mdi:thermometer']);
    expect(b.cells().filter((c) => c.classList.contains('on'))).toHaveLength(0);
  });

  it('picking a cell or a row emits value-changed once, closes the panel and returns focus to the field', async () => {
    const m = await mount('bulb');
    m.input().click();
    await m.settle();
    m.cells().find((c) => c.dataset.icon === 'sun')!.click();
    await m.settle();
    expect(m.seen).toEqual(['sun']);
    expect(m.panel()).toBeNull();
    expect(m.root.activeElement).toBe(m.input());
    m.input().click();
    await m.settle();
    m.rows().find((r) => r.dataset.icon === 'mdi:water')!.click();
    await m.settle();
    expect(m.seen).toEqual(['sun', 'mdi:water']);
  });

  it('picking the value it already has emits nothing', async () => {
    const m = await mount('bulb');
    m.input().click();
    await m.settle();
    m.cells().find((c) => c.dataset.icon === 'bulb')!.click();
    expect(m.seen).toEqual([]);
  });

  it('the chevron button toggles the panel and moves focus to the search field', async () => {
    const m = await mount();
    const tog = m.root.querySelector<HTMLButtonElement>('.tog')!;
    tog.click();
    await m.settle();
    expect(m.panel()).not.toBeNull();
    expect(m.root.activeElement).toBe(m.search());
    tog.click();
    await m.settle();
    expect(m.panel()).toBeNull();
  });

  it('does not open when disabled', async () => {
    const m = await mount('bulb');
    m.el.disabled = true;
    await m.settle();
    m.input().click();
    await m.settle();
    expect(m.panel()).toBeNull();
  });
});

describe('the free value', () => {
  it('commits typed text on change and on Enter, trimmed, and an empty field emits undefined', async () => {
    const m = await mount('bulb');
    m.input().value = '  mdi:lamp ';
    m.input().dispatchEvent(new Event('change'));
    key(m.input(), 'Enter');
    m.input().value = 'fan';
    key(m.input(), 'Enter');
    m.input().value = '';
    m.input().dispatchEvent(new Event('change'));
    expect(m.seen).toEqual(['mdi:lamp', 'mdi:lamp', 'fan', undefined]);
  });

  it('typing alone changes nothing until it is committed, and an unchanged commit emits nothing', async () => {
    const m = await mount('bulb');
    m.input().value = 'sun';
    m.input().dispatchEvent(new Event('input'));
    expect(m.seen).toEqual([]);
    m.input().value = 'bulb';
    m.input().dispatchEvent(new Event('change'));
    expect(m.seen).toEqual([]);
  });

  it('Enter during IME composition does not commit', async () => {
    const m = await mount('bulb');
    m.input().value = 'su';
    key(m.input(), 'Enter', { isComposing: true });
    expect(m.seen).toEqual([]);
  });
});

describe('keyboard in the panel', () => {
  async function open() {
    const m = await mount('bulb');
    key(m.input(), 'ArrowDown');
    await m.settle();
    return m;
  }

  it('ArrowDown in the field opens the panel and focuses the search field; ArrowDown there focuses the first cell', async () => {
    const m = await open();
    expect(m.root.activeElement).toBe(m.search());
    key(m.search()!, 'ArrowDown');
    expect(m.root.activeElement).toBe(m.cells()[0]);
  });

  it('moves one cell with Left and Right, a row of 7 with Up and Down, and to the first and last with Home and End', async () => {
    const m = await open();
    const cells = m.cells();
    const items = [...m.root.querySelectorAll<HTMLElement>('[data-icon]')];
    cells[0].focus();
    key(cells[0], 'ArrowRight');
    expect(m.root.activeElement).toBe(cells[1]);
    key(cells[1], 'ArrowDown');
    expect(m.root.activeElement).toBe(cells[8]);
    key(cells[8], 'ArrowUp');
    expect(m.root.activeElement).toBe(cells[1]);
    key(cells[1], 'ArrowLeft');
    expect(m.root.activeElement).toBe(cells[0]);
    key(cells[0], 'ArrowLeft');
    expect(m.root.activeElement).toBe(cells[0]);
    key(cells[0], 'End');
    expect(m.root.activeElement).toBe(cells[cells.length - 1]);
    key(cells[cells.length - 1], 'Home');
    expect(m.root.activeElement).toBe(cells[0]);
    const rows = m.rows();
    rows[2].focus();
    key(rows[2], 'End');
    expect(m.root.activeElement).toBe(items[items.length - 1]);
    key(items[items.length - 1], 'Home');
    expect(m.root.activeElement).toBe(rows[0]);
  });

  it('goes from the last grid row to the first mdi row and back, and from the top grid row to the search field', async () => {
    const m = await open();
    const cells = m.cells();
    const rows = m.rows();
    cells[cells.length - 1].focus();
    key(cells[cells.length - 1], 'ArrowDown');
    expect(m.root.activeElement).toBe(rows[0]);
    key(rows[0], 'ArrowDown');
    expect(m.root.activeElement).toBe(rows[1]);
    key(rows[1], 'ArrowUp');
    expect(m.root.activeElement).toBe(rows[0]);
    key(rows[0], 'ArrowUp');
    expect(m.root.activeElement).toBe(cells[cells.length - 1]);
    cells[3].focus();
    key(cells[3], 'ArrowUp');
    expect(m.root.activeElement).toBe(m.search());
  });

  it('Tab closes the panel from the field and from inside it', async () => {
    const a = await open();
    key(a.input(), 'Tab');
    await a.settle();
    expect(a.panel()).toBeNull();
    a.el.remove();
    const b = await open();
    key(b.search()!, 'Tab');
    await b.settle();
    expect(b.panel()).toBeNull();
  });

  it('a pointer down outside closes the panel; one inside does not', async () => {
    const m = await open();
    m.search()!.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    await m.settle();
    expect(m.panel()).not.toBeNull();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await m.settle();
    expect(m.panel()).toBeNull();
  });

  it('removes its document listener when it leaves the page', async () => {
    const spy = vi.spyOn(document, 'removeEventListener');
    const m = await mount();
    m.el.remove();
    expect(spy.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true);
  });
});

describe('placement through the base (GD7-14)', () => {
  it('the panel carries the base panel markup, is placed against the .combo box and re-placed when the filter changes its height', async () => {
    const m = await mount('bulb');
    const panel = m.root.querySelector<HTMLElement>('[data-panel]')!;
    expect(panel.classList.contains('ipanel') && panel.classList.contains('ppanel')).toBe(true);
    expect(m.root.querySelector('.combo')!.hasAttribute('data-anchor')).toBe(true);
    expect(m.root.querySelector('.combo input')!.hasAttribute('data-field')).toBe(true);
    expect(panel.hidden).toBe(true);
    m.input().click();
    await m.settle();
    expect(panel.hidden).toBe(false);
    expect(panel.dataset.side).toBeDefined();
    const layout = vi.spyOn(m.el as unknown as { layoutPanel: () => void }, 'layoutPanel');
    const search = m.search()!;
    search.value = 'bulb';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await m.settle();
    expect(layout).toHaveBeenCalledTimes(1);
  });

  it('a scroll inside the panel (its .pscroll list) does not place the panel again (BH-A 4)', async () => {
    const m = await mount('bulb');
    m.input().click();
    await m.settle();
    const layout = vi.spyOn(m.el as unknown as { layoutPanel: () => void }, 'layoutPanel');
    m.root.querySelector('.pscroll')!.dispatchEvent(new Event('scroll'));
    m.root.querySelector('[data-panel]')!.dispatchEvent(new Event('scroll'));
    expect(layout).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('scroll'));
    expect(layout).toHaveBeenCalledTimes(1);
  });
});

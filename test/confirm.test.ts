// @vitest-environment happy-dom
import { LitElement, css, html, render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIAL, TILE } from '../src/chrome';
import { confirmStyles, renderConfirm, type ConfirmOptions } from '../src/confirm';
import { glassTokens } from '../src/glass-styles';
import { ICONS } from '../src/icons';
import { LiquidSheetBase } from '../src/sheet';
import type { HomeAssistant } from '../src/types';
import { cssRules } from './helpers/css-rules';

const words: ConfirmOptions = { title: 'Are you sure?', text: 'Unlock the front door?', confirmText: 'OK', dismissText: 'Cancel' };

function mountPanel(opts: ConfirmOptions = words) {
  const host = document.createElement('div');
  document.body.append(host);
  const onResult = vi.fn();
  render(renderConfirm(opts, onResult), host);
  return { host, onResult, panel: host.querySelector<HTMLElement>('.lc-confirm')! };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('renderConfirm', () => {
  it('draws the title, the text, the round close button and two answer chips, Cancel before OK', () => {
    const { panel } = mountPanel();
    expect(panel.querySelector('h2')!.textContent).toBe('Are you sure?');
    expect(panel.querySelector('.lc-confirm-text')!.textContent).toBe('Unlock the front door?');
    const chips = [...panel.querySelectorAll<HTMLButtonElement>('.lc-confirm-answers button')];
    expect(chips.map((b) => [b.className.includes('chip'), b.textContent!.trim()])).toEqual([
      [true, 'Cancel'],
      [true, 'OK'],
    ]);
    expect(chips[0].classList.contains('cancel')).toBe(true);
    expect(chips[1].classList.contains('ok')).toBe(true);
    for (const b of panel.querySelectorAll('button')) expect(b.getAttribute('type')).toBe('button');
    expect(panel.querySelector('.close path')!.getAttribute('d')).toBe(ICONS.close);
  });

  it('is a group described by its text and not named by the title (the sheet dialog is), with ids unique per panel', () => {
    const a = mountPanel().panel;
    const b = mountPanel().panel;
    expect(a.getAttribute('role')).toBe('group');
    const title = a.querySelector('h2')!;
    expect(a.hasAttribute('aria-labelledby')).toBe(false);
    expect(a.hasAttribute('aria-label')).toBe(false);
    expect(a.getAttribute('aria-describedby')).toBe(a.querySelector('.lc-confirm-text')!.id);
    expect(title.id).not.toBe(b.querySelector('h2')!.id);
  });

  it('sets no autofocus (it would act on the whole page): the product focuses button.cancel', () => {
    const { panel } = mountPanel();
    expect(panel.querySelector('[autofocus]')).toBeNull();
    expect(panel.querySelector('button.cancel')).not.toBeNull();
  });

  it('the close button is labelled by closeLabel, else English "Close"', () => {
    expect(mountPanel().panel.querySelector('.close')!.getAttribute('aria-label')).toBe('Close');
    expect(mountPanel({ ...words, closeLabel: 'Sluiten' }).panel.querySelector('.close')!.getAttribute('aria-label')).toBe('Sluiten');
  });

  it('OK resolves true; Cancel and the close button resolve false', () => {
    const { panel, onResult } = mountPanel();
    panel.querySelector<HTMLButtonElement>('.ok')!.click();
    panel.querySelector<HTMLButtonElement>('.cancel')!.click();
    panel.querySelector<HTMLButtonElement>('.close')!.click();
    expect(onResult.mock.calls).toEqual([[true], [false], [false]]);
  });

  it('renders the words as text, never as markup', () => {
    const { panel } = mountPanel({ ...words, title: '<img src=x onerror=alert(1)>', text: '<b>x</b>' });
    expect(panel.querySelector('img')).toBeNull();
    expect(panel.querySelector('b')).toBeNull();
    expect(panel.querySelector('h2')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('confirmStyles (existing tokens only)', () => {
  const rules = cssRules(confirmStyles.cssText);
  const has = (sel: string, decl: string) => expect(rules.get(sel) ?? []).toContain(decl);

  it('the dial card frame: radius 40 (theme radius first), padding 22, gap 16, the glass of the dial card', () => {
    has('.lc-confirm', `border-radius: var(--lc-radius, ${DIAL.radius}px)`);
    has('.lc-confirm', `padding: ${DIAL.padding}px`);
    has('.lc-confirm', `gap: ${DIAL.gap}px`);
    has('.lc-confirm', `max-width: ${DIAL.maxWidth}px`);
    has('.lc-confirm', 'background: var(--lc-bg)');
    has('.lc-confirm', 'border: 1px solid var(--lc-edge)');
    has('.lc-confirm', `backdrop-filter: blur(var(--lc-blur, ${TILE.blur}px)) saturate(${DIAL.saturate}%)`);
    has('.lc-confirm', `box-shadow: inset 0 1px 0 var(--lc-shine), var(--lc-drop, ${DIAL.shadow})`);
    expect(DIAL.radius).toBe(40);
    expect(DIAL.padding).toBe(22);
  });

  it('the title 20/600, the text 13 in fg2', () => {
    has('.lc-confirm h2', 'font-size: 20px');
    has('.lc-confirm h2', 'font-weight: 600');
    has('.lc-confirm h2', `letter-spacing: ${DIAL.title.letterSpacing}`);
    has('.lc-confirm-text', 'font-size: 13px');
    has('.lc-confirm-text', 'color: var(--lc-fg2)');
  });

  it('the 44 round close button and two 52 px DIAL.chip answers, OK in the pressed tint', () => {
    has('.lc-confirm .close', 'width: 44px');
    has('.lc-confirm .close', 'height: 44px');
    has('.lc-confirm .close', 'border-radius: 50%');
    has('.lc-confirm .chip', `height: ${DIAL.chip.height}px`);
    has('.lc-confirm .chip', `border-radius: ${DIAL.chip.radius}px`);
    has('.lc-confirm .chip', 'font-size: 13px');
    has('.lc-confirm .chip.ok', 'background: var(--lc-btn-on)');
    has('.lc-confirm .chip.ok', 'border-color: var(--lc-btn-on-edge)');
    has('.lc-confirm button', 'background: var(--lc-btn)');
    has('.lc-confirm-answers', 'grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(DIAL.chip.height).toBe(52);
  });

  it('the dial card press and the TOK-19 focus ring; no motion under reduced motion', () => {
    has('.lc-confirm .press:active', 'transform: scale(0.93)');
    has('.lc-confirm button:focus-visible', 'outline: 2px solid var(--lc-bright)');
    has('.lc-confirm button:focus-visible', 'outline-offset: 2px');
    has('@media (prefers-reduced-motion: reduce) | .lc-confirm .press', 'transition: none');
  });

  it('brings no colour of its own: every colour is a glass token', () => {
    const text = confirmStyles.cssText.replace(DIAL.shadow, '');
    expect(text).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});

// The product's composition (plan 2.10, reference for Liquid Home): a LiquidSheetBase in confirm mode whose content
// renders the panel; host.confirm() resolves once. Test tags only: core never defines one.
class ConfirmContent extends LitElement {
  static override styles = [glassTokens, confirmStyles, css``];
  opts?: ConfirmOptions;
  onResult?: (ok: boolean) => void;
  protected override render() {
    return this.opts ? renderConfirm(this.opts, (ok) => this.onResult?.(ok)) : html``;
  }
}
customElements.define('test-confirm-content', ConfirmContent);

class ConfirmSheet extends LiquidSheetBase {
  private _resolve?: (ok: boolean) => void;
  private _opts?: ConfirmOptions;
  protected createContent(): HTMLElement {
    const c = document.createElement('test-confirm-content') as ConfirmContent;
    c.opts = this._opts;
    c.onResult = (ok) => this._finish(ok);
    return c;
  }
  protected override onClosed(): void {
    this._finish(false);
  }
  private _finish(ok: boolean) {
    const r = this._resolve;
    this._resolve = undefined;
    if (r) {
      r(ok);
      this.close();
    }
  }
  async confirm(opts: ConfirmOptions, returnTo: HTMLElement): Promise<boolean> {
    this._opts = opts;
    const answer = new Promise<boolean>((r) => (this._resolve = r));
    await this.open({ entity: 'lock.front', name: opts.title }, returnTo);
    const content = this.shadowRoot!.querySelector('test-confirm-content') as ConfirmContent;
    await content.updateComplete;
    content.shadowRoot!.querySelector<HTMLButtonElement>('button.cancel')!.focus();
    return answer;
  }
}
customElements.define('test-confirm-sheet', ConfirmSheet);

describe('the panel in a LiquidSheetBase confirm mode (product composition)', () => {
  const hass = { states: { 'lock.front': { entity_id: 'lock.front', state: 'locked', attributes: {} } }, themes: { darkMode: true } } as unknown as HomeAssistant;

  async function ask() {
    const sheet = document.createElement('test-confirm-sheet') as ConfirmSheet;
    sheet.hass = hass;
    const start = document.createElement('button');
    document.body.append(start, sheet);
    await sheet.updateComplete;
    let result: boolean | undefined;
    const p = sheet.confirm(words, start).then((r) => (result = r));
    await new Promise((r) => setTimeout(r, 0));
    const dialog = sheet.shadowRoot!.querySelector('dialog')!;
    const content = sheet.shadowRoot!.querySelector('test-confirm-content') as ConfirmContent;
    const panel = content.shadowRoot!;
    return { sheet, start, dialog, panel, content, p, get: () => result };
  }

  it('opens with focus on Cancel and the dialog named by the title', async () => {
    const { content, panel, dialog } = await ask();
    expect(content.shadowRoot!.activeElement).toBe(panel.querySelector('button.cancel'));
    expect(dialog.getAttribute('aria-label')).toBe('Are you sure?');
  });

  it('OK resolves true and closes; focus returns to the starting element', async () => {
    const { sheet, panel, start, p, get } = await ask();
    panel.querySelector<HTMLButtonElement>('.ok')!.click();
    await p;
    expect(get()).toBe(true);
    expect(sheet.isOpen).toBe(false);
    expect(document.activeElement).toBe(start);
  });

  it.each([
    ['Cancel', (x: Awaited<ReturnType<typeof ask>>) => x.panel.querySelector<HTMLButtonElement>('.cancel')!.click()],
    ['the close button', (x: Awaited<ReturnType<typeof ask>>) => x.panel.querySelector<HTMLButtonElement>('.close')!.click()],
    ['Escape', (x: Awaited<ReturnType<typeof ask>>) => x.dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
    [
      'a backdrop tap',
      (x: Awaited<ReturnType<typeof ask>>) => {
        x.dialog.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
        x.dialog.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true }));
        x.dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      },
    ],
  ])('%s resolves false and closes', async (_name, act) => {
    const x = await ask();
    act(x);
    await x.p;
    expect(x.get()).toBe(false);
    expect(x.sheet.isOpen).toBe(false);
    expect(document.activeElement).toBe(x.start);
  });
});

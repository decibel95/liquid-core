import { css, html, svg, unsafeCSS, type CSSResult, type TemplateResult } from 'lit';
import { DIAL, TILE } from './chrome';
import { LIQUID_FONT_STACK } from './font';
import { coreT } from './i18n';
import { ICONS } from './icons';
import { FOCUS, THEME_VARS } from './tokens';

/**
 * The confirm panel content (plan 2.1.3, P5-CHO-18 A): no new component. Drawn inside the product's LiquidSheetBase in
 * its confirm mode, in the dial card frame (DIAL radius 40, padding 22, the 44 round close button): the title 20/600,
 * the text 13 fg2 and two DIAL.chip buttons (52 px), OK in the pressed tint (`--lc-btn-on`). Every value is an
 * existing DIAL, TILE, FOCUS or glass token; the frame is the only glass surface (the sheet's dialog paints nothing).
 *
 * The product's part (plan 2.10): render it where glassTokens apply (the `.g-dark` / `.g-light` sheet dialog), resolve
 * false when the sheet closes by Escape or a backdrop tap, focus `button.cancel` once the sheet is open (initial focus
 * on Cancel; the panel sets no `autofocus`, which would act on the whole page) and return focus to the element that
 * started the action. The panel is a `role="group"` described by its text; it carries no name of its own, since the
 * product's sheet dialog is already named by the title (one announcement, not two).
 */

/** The words of one confirmation, already resolved (HA's own words first, core strings as fallback). */
export interface ConfirmOptions {
  title: string;
  text: string;
  confirmText: string;
  dismissText: string;
  /** The aria-label of the round close button; handleAction() passes `core.close` in the user's language. Default: English "Close". */
  closeLabel?: string;
}

let seq = 0;

/**
 * The panel for `opts`. `onResult(true)` on OK; `onResult(false)` on Cancel and on the close button (the product's
 * sheet also resolves false on Escape and a backdrop tap).
 */
export function renderConfirm(opts: ConfirmOptions, onResult: (ok: boolean) => void): TemplateResult {
  const id = `lc-confirm-${++seq}`;
  return html`<div class="lc-confirm rim" role="group" aria-describedby="${id}-text">
    <div class="lc-confirm-head">
      <h2 id="${id}-title">${opts.title}</h2>
      <button class="close press" type="button" aria-label=${opts.closeLabel || coreT(null, 'core.close')} @click=${() => onResult(false)}>
        ${svg`<svg class="i" width="18" height="18" viewBox="0 0 24 24" stroke-width="2" aria-hidden="true"><path d=${ICONS.close}></path></svg>`}
      </button>
    </div>
    <p id="${id}-text" class="lc-confirm-text">${opts.text}</p>
    <div class="lc-confirm-answers">
      <button class="chip press cancel" type="button" @click=${() => onResult(false)}>${opts.dismissText}</button>
      <button class="chip press ok" type="button" @click=${() => onResult(true)}>${opts.confirmText}</button>
    </div>
  </div>`;
}

/** Styles of renderConfirm(); products add them next to the sheet's own styles (with glassTokens for the palette and rim). */
export const confirmStyles: CSSResult = css`
  .lc-confirm {
    font-family: ${unsafeCSS(LIQUID_FONT_STACK)};
    -webkit-font-smoothing: antialiased;
    position: relative;
    box-sizing: border-box;
    max-width: ${DIAL.maxWidth}px;
    margin: 0 auto;
    padding: ${DIAL.padding}px;
    border-radius: var(${unsafeCSS(THEME_VARS.radius)}, ${DIAL.radius}px);
    color: var(--lc-fg);
    background: var(--lc-bg);
    backdrop-filter: blur(var(${unsafeCSS(THEME_VARS.blur)}, ${TILE.blur}px)) saturate(${DIAL.saturate}%);
    -webkit-backdrop-filter: blur(var(${unsafeCSS(THEME_VARS.blur)}, ${TILE.blur}px)) saturate(${DIAL.saturate}%);
    border: 1px solid var(--lc-edge);
    box-shadow:
      inset 0 1px 0 var(--lc-shine),
      var(--lc-drop, ${unsafeCSS(DIAL.shadow)});
    display: flex;
    flex-direction: column;
    gap: ${DIAL.gap}px;
  }
  .lc-confirm-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .lc-confirm h2 {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: ${DIAL.title.size}px;
    font-weight: ${DIAL.title.weight};
    letter-spacing: ${unsafeCSS(DIAL.title.letterSpacing)};
  }
  .lc-confirm-text {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: ${DIAL.sub}px;
    color: var(--lc-fg2);
  }
  .lc-confirm-answers {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .lc-confirm button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    margin: 0;
    border: 1px solid var(--lc-btn-edge);
    background: var(--lc-btn);
  }
  .lc-confirm .close {
    width: ${DIAL.power}px;
    height: ${DIAL.power}px;
    flex: none;
    border-radius: 50%;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .lc-confirm .chip {
    height: ${DIAL.chip.height}px;
    border-radius: ${DIAL.chip.radius}px;
    padding: 0 12px;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: ${DIAL.chip.value}px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lc-confirm .chip.ok {
    background: var(--lc-btn-on);
    border-color: var(--lc-btn-on-edge);
  }
  .lc-confirm .press {
    transition:
      transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1),
      background-color 0.5s ease,
      border-color 0.5s ease;
  }
  .lc-confirm .press:active {
    transform: scale(0.93);
  }
  .lc-confirm button:focus-visible {
    outline: ${FOCUS.width}px solid ${unsafeCSS(FOCUS.color)};
    outline-offset: ${FOCUS.offset}px;
  }
  .lc-confirm button:focus:not(:focus-visible) {
    outline: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .lc-confirm .press {
      transition: none;
    }
  }
`;

# Changelog

All notable changes to liquid-core. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

While liquid-core is 0.x, a minor bump marks any visual change (a token value, a style, an icon path) or an API break, and a patch bump marks non-visual fixes only. Every visual change is listed under `### Changed` with the token name and the old and new value.

<!-- #region entries -->
## 0.10.0

### Added
- Polish (`pl`) for every `core.*` string, so Polish Home Assistant users see liquid-core's own texts in Polish. Products no longer need to carry their own Polish copy of the core strings.

## 0.9.0

The 0.9.0 changes for Liquid Home 0.7: the picker family, the action editor block, the preset number field, mode chips, the YAML module, number and select helpers and writers, the choice list popover, badge rules, four icons, mdi rows and the core strings. `lookFields` changes its rendered blur field and `badgeChrome` gains rules, so this is a minor version (0.x rule above). Liquid Climate stays on liquid-core 0.8.0 until its own bump.

### Added
- Pickers (`src/picker/`): `LiquidPickerBase`, `LiquidComboPicker`, `LiquidEntityPicker`, `LiquidAreaPicker`, `LiquidDevicePicker`, `LiquidLabelPicker`, `LiquidIconPicker` and `LiquidNavigationField`, with `PICKER`, `PICKER_ELEMENTS`, `pickerTag`, `pickerValue`, `filterOptions`, `optionLabel`, `matchRange`, `placePanel` and `loadHaSelectors`. Each picker uses Home Assistant's own selector when it is loaded and a built-in listbox when it is not. Escape closes only the panel, also inside a modal `<dialog>`.
- Action editor (`src/action-editor.ts`): `LiquidActionEditorBase` (one block per action key, with the confirmation switch and texts, the users who are not asked, the choice list, target pickers and a data field) and `writeAction`; the write shape of 0.6 stays (`sheet`, `more-info` and `none` with no other key are bare strings). `safeUrl` and `safeNavigatePath` (the url and navigate rules, for editor hints) and the `choice` action name with the optional `ActionHost.openChoice`.
- Fields (`src/fields.ts`): `presetNumberField` and `modeChips` (with the `minOne` option, the last selected chip is disabled so a selection never goes empty); `parseTypedNumber` (decimal comma safe).
- YAML (`src/yaml.ts`): `parseYamlMap`, `dumpYaml`, `dumpFlowYaml` and `YAML_MAX_LENGTH`. It refuses anchors, aliases, tags, a second document and the keys `__proto__`, `constructor` and `prototype`; at most 8,000 characters.
- Number and select helpers (`src/number.ts`, `src/select.ts`): `numberRange`, `numberDecimals`, `stepDecimals`, `snapClamp`, `formatNumber`, `isHugeRange`, `numberService`, `selectService`, `NumberWriter`, `SelectWriter` and the `NUMBER` token, which includes `NUMBER.stepsMaxWidth`, `NUMBER.stepsNarrowMax` and `NUMBER.stepsNarrowBleed` (the width limits of the steps layout).
- Choice list popover (`src/popover.ts`): `placePopover`, `renderChoiceList`, `ChoiceListController` (with the close reasons in `ChoiceCloseReason`: `pick`, `escape`, `tab`, `outside`, `scroll`, `resize`, `edit`, `refresh` for an option list that went empty, and `disconnect`), `popoverStyles` and the `CHOICE` token; `MENU.popover` (gap 6, minWidth 188) and `MENU.maxHeight` (264).
- `EntityWriter.noteFlush(sent)`, a protected hook: a writer subclass that replaces `queue.onFlushed` calls it from its own handler, so a failed call drops only its own value.
- `badgeLayout` (which badge drawing the show_* options give), `errorCode`, `readLabels` and the `EDITOR` token, with the types `HassLabel` and `LabelRegistryEntry`; number and select entries in `tileGridOptions`.
- Icon keys in `ICONS`: `user`, `vacuum`, `fuel` and `cat` (Lucide, lucide-static 0.460.0).
- mdi rows in `MDI_ICONS`: `mdi:account`, `mdi:account-outline`, `mdi:robot-vacuum`, `mdi:robot-vacuum-variant`, `mdi:gas-station`, `mdi:cat`, `mdi:thermometer-lines`, `mdi:power-sleep` and `mdi:swap-vertical`.
- Strings: 61 keys in the six core languages: `core.picker.*` (13), `core.action.*` (38, including `iconHold`, `iconDoubleTap`, `navigationReplaceHint` and `otherEntityHint`), `core.editor.*` (4), `core.yaml.*` (3), `core.number.*` (2) and `core.choice.*` (1).

### Changed
- `lookFields` (the shared look editor): the blur field is the presets 8, 30 and 60 plus a free whole number of 0 or more with no maximum (a negative value clamps to 0); it was a range slider from 8 to 60. The `onChange({ blur })` contract and the `LookValues` type are unchanged, but the rendered field is not, so a product that picks up this version shows the new field in every editor.
- `badgeChrome` gains rules for the round and two-line badge drawings; the existing rules are unchanged apart from `.badge` (next line).
- `badgeChrome` `.badge` text alignment was `left`, now `start`: in a right-to-left language the two-line pill text sits under the right edge. No change in left-to-right languages.
- `ICONS` has 55 keys (51 in 0.8.0); the 24 parity icons are unchanged.
- `editorStyles` gains rules (`textarea`, `.chip`, `.chips`, `.ipanel`, `.prow`, `.prow.on`, `.vline`, `.combo`); the existing rules are unchanged apart from `.tabs` (next line).
- `editorStyles` tab row: a tab label never truncates; a row that does not fit scrolls sideways with a hidden scrollbar (`.tabs` gains `overflow-x: auto`, `.tabs button` flex was `0 1 auto`, now `0 0 auto`), and the tab focus ring sits inside the button (`outline-offset` was 2px, now minus `FOCUS.width`, 2px). Gap, padding, type and colours are unchanged.
- `EntityWriter` logs an error code, through `errorCode(err)`, instead of the error object.

### Fixed
- The writer's console error for a failed service call no longer carries the error object, only its code.
- Number display decimals ignore trailing zeros of the state, so "42.0" at step 1 shows 42.
- A failed service call no longer takes back a later change to the same value: sending 21, 20 and 21 with the first 21 failing showed 20 for the whole write hold while the entity was at 21. Writers that use the base rollback (light, number, select, and subclasses that call the new flush hook) drop only the failed send.
- The action editor's text fields (URL, action, confirmation texts) keep what is being typed when Home Assistant sends a state update.
- A single entity, area, device or label field without Home Assistant's own picker can be emptied: clear the text (or press Clear) and leave the field with Enter, Tab or a click elsewhere. Switching to another app keeps the value. This also clears "Other entity" in the action editor.
- In that field, a state update that reorders the list keeps the highlighted row on the same entity, so Enter picks what is highlighted.
- The icon panel no longer re-places itself on every scroll of its own list.
- The choice list: scrolling past the end of the list no longer scrolls the page and closes it; PageUp and PageDown no longer scroll the page; a click on the list's edge keeps the keyboard working and Escape closes only the list; when the list closes for a resize, a scroll, the editor or an option list that went empty, focus goes back to what opened it; after the options change, the focused row stays in view.
- The confirmation of a choice action names it "Choice list" (translated) instead of "choice".

## 0.8.0

The 0.8.0 changes for Liquid Home 0.6: the action handler and gesture recogniser, the confirm panel, the keypad, tile, slider and readout tokens, state kinds, an mdi icon table, three icons and the core strings, plus ten fixes to the history module and the sparkline and one each to the slider and the sheet. New tokens and icons make this a minor version. Liquid Climate stays on liquid-core 0.6.0.

### Added
- Actions (`src/actions.ts`): `handleAction(el, hass, entityId, action, host)` (one handler for tap, hold and double tap actions, with injected product hooks `openSheet`, `confirm(opts, returnTo?)` and `toast` in `ActionHost`; core registers no element; `navigate` runs any http or https path that resolves to the page's own origin, including relative, `#hash` and `?query` paths; the confirmation names a service with Home Assistant's fallbacks (the domain's title or id, then the translated, then the listed service name, then the service id), so a listed script reads "Script: Good morning" instead of "script.good_morning"; a rejected service call leaves the error toast to Home Assistant, with no core toast or failure haptic), `resolveAction`, `normalizeAction`, `hasAction`, `toggleService`, `navigate(path, replace?)`, `fireHaptic` and the types `ActionConfig`, `ActionName`, `ActionKey`, `ActionKeys`, `ConfirmationConfig`, `HapticType`, `ActionResult`, `ServiceRef` and `ActionHost`.
- Gestures (`src/gestures.ts`): `GestureController` (Lit controller, binds its target again when its card is moved), `bindGestures(target, options)` and the types `GestureOptions` and `GestureBinding`; `GESTURE` token (`holdMs` 500, `doubleTapMs` 250, `slop` 10). A touch or pen hold, double tap or tap that opens a dialog sends no stray click into that dialog, and a second finger anywhere on the page cancels the press. As in Home Assistant, a touch or pen tap on a target with a hold or double tap action sends no click to the target's ancestors and does not focus the target (its `touchend` is prevented).
- Confirm panel (`src/confirm.ts`): `renderConfirm(opts, onResult)`, `confirmStyles` and the type `ConfirmOptions`, rendered by the product's sheet in a confirm mode (the panel carries no name of its own, so screen readers announce the title once, through the sheet).
- Keypad (`src/keypad.ts`): `KeypadController`, `renderKeypad(controller, view)`, `keypadStyles`, the `KEYPAD` token and the types `KeypadCallbacks` and `KeypadView`. The keys keep phone order on a right-to-left page.
- Tile and grid: `TILE.compact`, `TILE.default` (with the tile width rules), `tileGridOptions(size, domain)`, `CARD_GRID` and the type `GridOptions`.
- `SLIDER.thin` (height 4, radius 2, bottom 6), `SLIDER.dragThreshold` (8), `READOUT.wordLine` (1.15) and `CLUSTER.unit` (the room `.deg` sizes as a token; `clusterChrome.cssText` is byte-identical to 0.7.0).
- State kinds (`src/state-kind.ts`): `STATE_KIND`, `stateKind(domain, state)` and the type `StateKind`.
- mdi table (`src/mdi.ts`): `MDI_ICONS` and `iconFor(value)`.
- Icon keys in `ICONS`: `lockOpen`, `shield` and `plane`.
- Types: `HomeAssistant.user.id`, `HomeAssistant.hassUrl`, `HassServiceTarget` and the `callService` target argument (all optional additions, so existing consumers compile unchanged).
- Strings `core.confirm.title`, `text`, `ok` and `cancel`, `core.keypad.label`, `clear`, `count`, `arm` and `disarm`, and `core.action.noEntity`, `noPath`, `noUrl`, `noAction` and `urlRefused`, in the six core languages.

### Changed
- `EntityWriter.error` after a failed call is always the translated "Command failed" string (`errorKey`, default `common.commandFailed`); it was the error's own text when the call rejected with an `Error` that had a message. The console error is unchanged.
- `core.keypad.count`: the English string reads "Digits entered: {count}" (the scaffold draft read "{count} digits entered"). The key is new in 0.8.0, so no released string changes.

### Fixed
- History: the envelope path of a long window (168 h at 75 buckets) now ends at the current value instead of the last frame's min and max pair.
- History: a warm statistics key whose refetch fails with any error retries on the 2, 4, 8 and 16 s backoff and then the 60 s tick, as for `unknown_command`.
- History: statistics retries are gated on `recorder` in `config.components`, raw stream retries on `history`.
- History: a statistics refetch is due when the clock was set back (`now < fetchedAt`) as well as after `statsRefetchMs`.
- History: a row moved to `from` keeps its min and max pair inside `[from, nextRow.t0)`, so no pair overlaps the next row after a tick.
- History: a refetch failure on a statistics key that fell back to raw, while its stream is live, no longer starts a second `history/stream` subscribe.
- Sparkline: the label strips the exact unit string as a suffix instead of scanning characters, so "kWh/100km" reads "from 15 to 22 kWh/100km".
- Sparkline: on a raw series the first keyboard scrub step clamps to the first point when the step centre lies before it, so a series younger than half a bucket no longer reads "--".
- `openHistoryFor`: an array value becomes one comma list under one key (`entity_id=a%2Cb`).
- `CLUSTER.unit` replaces the hard-coded room `.deg` sizes (see Added; no visual change).
- Slider: a drag ends as cancelled (`onEnd(null)`, nothing more is written) when the entity becomes unavailable or read-only during the drag.
- Sheet: an Escape that a control inside the sheet already handled (default prevented, such as a menu closing) no longer closes the sheet.

## 0.7.0

The 0.7.0 changes: shared history loading, the sparkline, threshold colours, the class icon map, six icons and the `core.spark.*` strings, for the Liquid Home sensor and device cards. Two styles change (below), so this is a minor version.

### Added
- History module (`src/history/`): `HistoryHub` (one hub per `hass.connection`; `acquire(request, onChange)` returns `release()`, refcounted keys with a `SPARKLINE.graceMs` grace that keeps collecting live points, a warm cache that keeps the last line of a closed key for `SPARKLINE.warmMs` (60 s, no subscription) so a card that Home Assistant recreates after a restart draws its line at once instead of an empty block, rebuild with a fresh `start_time` on the connection's `ready`, stale unsubscribes dropped on `disconnected`, retry when `history` loads, 20,000 row cap per key), `SparklineController` (Lit controller: acquires on connect and on entity or window change, `value`, `points(width)`, off-screen skip with one `IntersectionObserver` per document), `downsample` and `sparklineBuckets`, the stream and statistics helpers `historyStreamRequest`, `stateValue`, `compressedToPoint`, `mergeStreamMessage`, `expireSeries`, `statisticsTypes`, `statisticsRequest`, `statisticsToPoints`, `fetchStatisticsSeries`, and `HISTORY_HOURS`, `seriesWindow`, `seriesKey`.
- History types: `SeriesPoint`, `SeriesSnapshot`, `SeriesRequest`, `SeriesWindow`, `SeriesSource`, `SeriesStatus`, `SeriesListener`, `SparklineControllerOptions`, `DownsampleMode`, `DownsampleOptions`, `CompressedState`, `HistoryStreamMessage`, `HistoryStreamRequest`, `StreamSeries`, `StatisticsType`, `StatisticsRow`, `StatisticsResponse`, `StatisticsRequest`.
- Sparkline (`src/sparkline.ts`): `renderSparkline`, `sparklineStyles`, `sparklineScale`, `sparklineBox`, `sparklinePath`, `sparklineValueAt`, `sparklineLabel`, `SparklineScrub` (pointer, touch with an 8 px slop, keyboard, live region) and the types `SparklineSize`, `SparklineBox`, `SparklineDomain`, `SparklineLabelOptions`, `SparklineScrubOptions`, `RenderSparklineOptions`.
- Threshold colours (`src/threshold.ts`): `THRESHOLD`, `thresholdColour(band, glass)`, `ALERT_CLASSES`, `bandMotion` and the type `ThresholdBand`.
- Class icons (`src/class-icons.ts`): `CLASS_ICONS`, `classIcon(domain, deviceClass)` and the type `ClassIconDomain`.
- `SPARKLINE` token group (including the behaviour constants `graceMs`, `warmMs`, `rawMaxHours`, `statsRefetchMs` and `rowCap`) and `TILE.target` (64, the `.target` width literal of `tileChrome` as a token; same value, no visual change).
- `chipStyles`: the chip rules of `dialChrome`, moved unchanged into their own export so a card can use them without the dial chrome.
- Icon keys in `ICONS`, Lucide 0.460.0 in the existing line style, appended after `repeat1`: `thermometer`, `battery`, `wind`, `personStanding`, `lock` and `wifi`. `IconKey` is exported.
- `openHistoryFor(el, query)`: opens Home Assistant's history page with any query, the same way as `openHistory` (for example `{ device_id: id }` for a device's history); an array value repeats its key. `openHistory(el, entityId)` now calls it, with an unchanged URL.
- Strings `core.spark.range`, `flat`, `since`, `gaps`, `unknownSince`, `empty`, `hour`, `hours`, `days`, `scrub` and `live` in the six core languages.
- Types: `HaConnectionLike` (with `subscribeMessage`, `sendMessagePromise`, `addEventListener`, `removeEventListener` and the optional `connected`), `HaConnectionEvent`, `HassValuePart`, `HomeAssistant.connection`, `HomeAssistant.config.components`, `HomeAssistant.config.time_zone`, `HomeAssistant.locale.time_zone`, `HomeAssistant.formatEntityStateToParts`, `HassDevice.parent_device_id` and `HassDevice.disabled_by`. All optional, so existing consumers compile unchanged.

### Changed
- `focusRing` gains the selector `[role='img'][tabindex='0']:focus-visible` in the offset 2 group (the focusable card sparkline). No existing element matches it, so nothing existing changes.
- `menuStyles` `.mitem` `text-align`: was `left`, now `start`. A visual change in right-to-left layouts only; `test/chrome.test.ts` lists it as a documented difference from Liquid Climate.

## 0.6.0

Touch fixes for phones. Some styles change, so this is a minor version.

### Changed
- `glassTokens` sets `-webkit-tap-highlight-color` on `:host`: was the browser default (a square highlight box on a tap, for example in the Android WebView of the Home Assistant Companion app), now `transparent`. Every card and the sheet inherit it.
- The sheet header buttons `.close`, `.history` and `.act` press in like the card power button (dialChrome `.press`): `:active:not(:disabled)` was no transform, now `transform: scale(0.93)`; `transition` was none, now `transform 0.28s cubic-bezier(0.3, 1.7, 0.5, 1), background-color 0.5s ease, border-color 0.5s ease`, so the `.act[aria-pressed]` background and border now fade over 0.5 s instead of switching at once. Under reduced motion the transition is `none`.
- `.who:hover` (`clusterChrome`) and `.mitem:hover` (`menuStyles`): were always applied, now only under `@media (hover: hover)`, so a tap on a touch screen leaves no hover background.
- `.lc-slider[role='switch']` `touch-action`: was `none`, now `pan-y`, so a vertical swipe that starts on an on/off switch scrolls the page (for touch and pen).
- `SliderCallbacks.onEnd`: a pointer cancel was reported with the last previewed value, now with `null`. Core reports no value and drops its preview; a card that already wrote during previews decides itself what a cancel commits. A lost pointer capture still reports the last value.
- A click on the sheet dialog closes it only after a pointer down and up on the backdrop itself, so a bare `element.click()` on the dialog no longer closes the sheet. Tests that close the sheet with `dialog.click()` must send `pointerdown` and `pointerup` on the dialog first.

### Fixed
- An on/off switch no longer toggles when a page scroll starts on it: a touch that moves more than 10 px before it lifts is not a tap, and the click a browser may send after it is ignored. A mouse drag still toggles, as before.
- A mouse drag between the sheet content and the backdrop, either way, no longer closes the sheet. A tap or click on the backdrop still does.

## 0.5.0

The 0.5.0 changes: the artwork backdrop, a horizontal and a read-only slider, eight media icons, a header slot and two hooks in the sheet, and the menu rows. Nothing existing changes visually.

### Added
- Artwork backdrop for media cards: `ArtworkController` (one per host element; `set(url)` from `willUpdate`, loads only while the host is in view, decodes a new cover before it is drawn and keeps the old one meanwhile, drops to plain glass on an empty URL, a decode error or no decode within `ART.decodeCap`), `renderArtwork(ctrl, { motion })` (the layer template, instant under reduced motion and `look.motion` minimal) and `artworkStyles` (the layer and scrim CSS).
- `ART.fade` (800, the crossfade in ms), `ART.decodeCap` (3000, the decode time limit in ms) and `ART.scrimLight` (the scrim of the light glass over a cover).
- `SliderView.orientation` (`'vertical'` default or `'horizontal'`; a horizontal slider is the full width of its container, fills from the start edge, which is the right edge in RTL, and has no knob), `SliderView.max` (the top of the range, default 100; drives `aria-valuemax`, drag scaling and Home and End), `SliderView.readOnly` (the same drawing as a `progressbar` with no focus, pointer or key handling) and `SliderView.ticker` (horizontal only: a value that changes without a drag moves the fill with a 1 s linear transition, as for a playing position).
- `SLIDER.horizontal` (height 44, radius 22) and `SLIDER.ticker` (1000 ms, linear).
- Icon keys in `ICONS`, Lucide 0.460.0 in the existing line style, appended after `moveDiagonal`: `speaker`, `play`, `pause`, `skipForward`, `volumeX`, `shuffle`, `repeat` and `repeat1`.
- `LiquidSheetBase.headerActions(config)`: protected, returns a template rendered in the sheet header before the history and close buttons. The default renders nothing, so a sheet that does not override it is unchanged.
- `LiquidSheetBase.requestActions()`: protected, re-renders the header buttons into the same nodes (focus stays) for a subclass whose header action state changes without a hass change. It does nothing while the sheet is closed.
- `LiquidSheetBase.onClosed()`: protected hook, called once each time the sheet finishes closing (Close, Escape, the backdrop, a native close of the dialog or removal while open), after the sheet has dropped its content (the element leaves the DOM on the next render). Focus has already gone back to `returnTo`, if any (not on removal). A subclass can release what it holds for the open sheet there. The default does nothing.
- Menu rows for a choice list drawn inside the card's glass, the same rows as the Liquid Climate sheet menu: `menuStyles` (`.mpanel`, `.mhead`, `.mgroup`, `.mitem` with hover and the selected pill on a `radio` or `menuitemradio` row, `.mlabel` on up to two lines, `.mcheck` shown only on the selected row, and the focus ring of the Liquid Climate menu, 2px inside the row), `MENU` (panel radius 16, padding 6, gap 6; head 12 / 600; rows 44 high, radius 12, 2 apart, text 13; check 16 with stroke 2.4) and `MENU_CHECK`, the check path of the selected row.

### Fixed
- The value from `SliderView.keyStep` is clamped to the range of the slider before it is previewed and written, so a step past the end can no longer set an out-of-range value.
- A sheet closed and opened again at once (for example for another entity) is no longer emptied by the close event of the first close, which the browser delivers after the dialog has opened again.
- A sheet closed while it is still opening no longer leaves an empty modal dialog open that blocks the page. `open()` now settles in that case, and removing the sheet while it is opening no longer rejects.

## 0.4.0

### Added
- Six line icons for covers and fans in `ICONS`, all Lucide 0.460.0 in the existing line style, appended after `history` so the existing entries are unchanged: `blinds` (cover), `chevronUp` (open), `chevronDown` (close), `stop` (stop, Lucide `square` written as one path), `rotateCw` (fan direction) and `moveDiagonal` (tilt mode).
- `SliderView.keyStep(cur, key)`: optional, returns the next value for a handled key; `undefined` falls back to the CHO-8 steps of `SliderController.step()`. The `toggle` kind ignores it. Without it the keys behave as in 0.3.0.
- `SliderView.snap(value)`: optional, maps the value that `aria-valuenow` and `aria-valuetext` read out (for example to the speeds of a fan); the fill still follows the pointer. It runs before `valueText`, and on the `level` kind a snapped 0 reads as off (`aria-valuenow` 0, `core.off`). Without it the output is as in 0.3.0.

## 0.3.0

### Added
- `EntityWriter` extension points for a product that keeps its own writer semantics. `observe()` keeps its guard and calls the protected `reconcile(entity)` (the stale-echo loop); a failed call calls the protected `rollback(failed)` with what the failed call and the ones after it set, before the error is set; a send calls the protected `sendStarted()` and `sendSettled()` around its calls, each followed by `changed()`. `sending` stays an overridable getter. The state these read is now protected: `_inflight`, `sent`, `active`, `opts` and `stateOf()`; the `inflight` accessors stay public. The defaults are the 0.2.0 code, so nothing changes for a writer that overrides nothing.
- `WriterOptions.logLabel`: the prefix of the console error logged when a service call fails, default `liquid-core` (the 0.2.0 text).

## 0.2.0

### Added
- Products can now ship the Inter font and load it with `ensureLiquidFont(url)`, so cards look the same on every system. The font is `fonts/liquid-inter.woff2` (43 KB, family `Liquid Inter`); the SIL Open Font License 1.1 text is `fonts/OFL.txt`, and products must ship it with the font.
- A history button for sheets. A sheet can show a history button next to Close, set with `historyEntityId` in the sheet config. It closes the sheet and opens that entity's page in the Home Assistant history, without reloading the page. It is off by default.
- `openHistory(el, entityId)` goes to the history page of an entity the same way Home Assistant does.
- A new history icon (`ICONS.history`, Lucide 0.460.0, same line style as the other icons).
- The label `core.history` in English, Dutch, German, French, Spanish and Italian.

### Changed
- The sheet now uses the Liquid font itself, also when it is opened outside a card.
- The font stack of all card chrome (`dialChrome`, `tileChrome`, `badgeChrome`, `clusterChrome`) now starts with `'Liquid Inter'`: was `'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`, now `'Liquid Inter', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` (`LIQUID_FONT_STACK`). A page that never calls `ensureLiquidFont()` looks as before. This is a visual change, so it is released in a minor version.

## 0.1.1

### Changed
- First version on npm. 0.1.0 was tagged but never published to npm, because npm only accepted a staged first version from the CI token. The code is unchanged from 0.1.0.
- The publish workflow now stages each release on npm, and a maintainer approves it before it goes live.

## 0.1.0

### Added
- First release. The package is `@decibel95/liquid-core`: ESM only, compiled to `dist/` with `.d.ts`, `sideEffects: false`, `lit` 3.2.1 as an exact peer dependency. Its contents are the 0.1.0-dev.3 pack (everything below), unchanged except for the version.
- Foundation copied from Liquid Climate 0.11.1 (commit `373b340`): `GLASS`, `MENU_GLASS`, `DOT_RING`, `ROOM_FILL`, the colour parsing and contrast helpers and `resolveGlass` (glass), the `glassTokens` styles (glass-styles), `ICONS` (icons), `STATUS_COLORS`, `TINT`, `LIGHT_TONES`, `tone()` and `rgba()` (palette), `hassNeedsRender` (render-gate), `callEntityService` and `RowCalls` (service) and the Home Assistant types (types).
- `PALETTE`: the mode colours as hex values, plus the neutral `#d5dce6`.
- `clamp`, `valueToFraction`, `snap` and `decimalsForStep` (math).
- `luminance` is now exported from glass.
- Token parity fixture `test/fixtures/lc-0.11.1-tokens.json` and a test that holds the exports to it.
- liquid-core registers no custom elements; a test greps `src/` to keep it so.
- `entityColour()` (colour): a lamp colour kept at 3:1 against the glass base and the slider track, or the neutral below HSV saturation 0.20, returning `{ hex, neutral, ok }`; plus `isNeutral`, `glassGround`, `spectrumStops`, `kelvinToRgb`, `hsvToRgb`, `rgbToHex` and the OKLCH helpers. Outputs match the gate 1 contrast tables.
- Gate 1 tokens (tokens): `SLIDER` (TOK-1 to 4, 8 to 10, plus the track and edge of the approved prototype pill), `FOCUS` (TOK-19), `READOUT` (TOK-20), `ENTITY` (TOK-11 to 13), `ART` (TOK-15 to 18), `SPECTRUM` (TOK-21), `PILL_MODES` (TOK-22).
- Icons `bulb`, `sun` and `rainbow` in `ICONS`, pinned to Lucide 0.460.0.
- `createI18n(layers)` (i18n): core, product and card string layers per language, with the core strings under `core.*` in six languages (including `core.off`, `core.unavailable` and `core.percent`), plus `flatten`, the language helpers, `num`, `numAuto`, `haLocalize`, `humanize` and `translated`.
- `LiquidSheetBase` (sheet): the glass sheet without a tag, for products to subclass.
- Editor helpers (editor): `segField`, `lookFields`, `helpLink` and `editorStyles`.
- `focusRing` (focus): 2px lc-bright, offset 2px on buttons and 3px on sliders, keyboard focus only.
- The vertical slider (slider): `SliderController`, `renderSlider()` and `sliderStyles`, with relative drag, the CHO-8 keys, slider and switch ARIA, the toggle variant for on/off-only lights, and no fill transition while dragging, under reduced motion or with motion minimal. Helpers `levelPercent`, `brightnessPercent` and `spectrumGradient`.
- `WriteQueue` with `debounceWrites(ms)` and `throttleWrites(ms)` schedules (write-queue), and `EntityWriter`, `WriterRegistry` and `WriterLease` (writer): held sent values, order-aware stale echoes, owner-tracked holds and a per-card lease.
- Card chrome copied from Liquid Climate 0.11.1 (chrome): `dialChrome`, `tileChrome`, `badgeChrome` and `clusterChrome` (alias `clusterStyles`) with their tokens `DIAL`, `TILE`, `BADGE`, `CLUSTER`, the cluster icon sizes `CLUSTER_ICON` and the `CHEVRON` path; `clusterRoomLayout` adds the room value block of the gate 2 prototype (CHO-12). A parity test compares every rule with the Liquid Climate source.
- `TINT.power` (0.28, CHO-7), `DISABLED_OPACITY` (0.3) and `UNAVAILABLE_POWER_OPACITY` (0.5) for CHO-11, and `THEME_VARS` (`--lc-radius`, `--lc-blur`, `--lc-tint`, plan D-3).
- `SLIDER.row`: the readout and pill row of the gate 2 prototype (gap 12, readout gap 8, pill inset 24, no inset at a content width of 353 or less).
- `LiquidSheetBase.openFor(owner, config, returnTo?)` and `pushHass(hass)`: the sheet follows its owner card's hass and theme variables while open and closes when the owner is removed (a synchronous move keeps it open). `config.look` is optional.
- `EntityWriter.sendNow(patch)` (and `WriteQueue.sendNow`) for discrete actions sent at once, and `EntityWriter.discard()` to drop pending and held values.
- Everything above is exported from the package root.
- Slider dev harness (`npm run dev`) and a screenshot script comparing it with the gate 2 prototype (`npm run shots:slider`).
<!-- #endregion entries -->

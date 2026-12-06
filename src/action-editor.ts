import { css, html, LitElement, nothing, type CSSResultGroup, type PropertyValues, type TemplateResult } from 'lit';
import { property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import { normalizeAction, safeUrl } from './actions';
import { editorStyles, type EditorT } from './editor';
import { coreT } from './i18n';
import { ICONS } from './icons';
import type { PickerKey, PickerTags } from './picker/index';
import type { ActionConfig, ActionKey, ActionName, ConfirmationConfig, HassServiceTarget, HomeAssistant } from './types';
import { dumpYaml, parseYamlMap, YAML_MAX_LENGTH, type YamlMap, type YamlParseResult } from './yaml';

/** One action key's value in a card config: HA's object or a bare action name (0.6 D-28). */
export type ActionValue = ActionConfig | ActionName;

/** One action editor: its key, the actions offered, what an unset key means and the docs slug of its help link. */
export interface ActionEditorSpec {
  key: ActionKey;
  /** The actions offered, in order (the current value is always added when it is not one of them). */
  options: readonly Exclude<ActionName, 'call-service'>[];
  /** An unset key: that action (picking it again writes nothing), or `default` (the product's built-in action). */
  fallback: ActionName | 'default';
  /** The docs slug of its help link (handed to renderHelp()). */
  docs: string;
}

/** What the action select offers: an action, or `default` (the key unset: the product's built-in action). */
type ActionChoice = Exclude<ActionName, 'call-service'> | 'default';

/** The labels of the action select (Liquid Home 0.6's editor keys, moved to core, D-37). */
const CHOICE_LABELS: Record<ActionChoice, string> = {
  default: 'core.action.default',
  sheet: 'core.action.tapCard',
  'more-info': 'core.action.tapMoreInfo',
  toggle: 'core.action.actionToggle',
  navigate: 'core.action.actionNavigate',
  url: 'core.action.actionUrl',
  'perform-action': 'core.action.actionPerform',
  choice: 'core.action.actionChoice',
  none: 'core.action.tapNothing',
};

/** The label of each action key: the group name and the confirmation switch name. */
const KEY_LABELS: Record<ActionKey, string> = {
  tap_action: 'core.action.tap',
  icon_tap_action: 'core.action.iconTap',
  hold_action: 'core.action.hold',
  double_tap_action: 'core.action.doubleTap',
  icon_hold_action: 'core.action.iconHold',
  icon_double_tap_action: 'core.action.iconDoubleTap',
};

/** The four target rows of a perform-action (P6-CHO-26 A): the target key, its picker and its label. No floor_id. */
const TARGET_ROWS: readonly (readonly [keyof HassServiceTarget, PickerKey, string])[] = [
  ['entity_id', 'entity', 'core.action.targetEntity'],
  ['area_id', 'area', 'core.action.targetArea'],
  ['device_id', 'device', 'core.action.targetDevice'],
  ['label_id', 'label', 'core.action.targetLabel'],
];

/** The actions D-28 writes as bare strings when they carry nothing else. */
const BARE: readonly ActionName[] = ['sheet', 'more-info', 'none'];

/** A custom element name of the plain form (`liquid-home-entity-picker`): the only tags unsafeStatic() ever gets. */
const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;

type ConfirmationObject = Exclude<ConfirmationConfig, true>;

/** A Home Assistant user as `config/auth/list` returns it (the fields read here). */
interface AuthUser {
  id: string;
  name?: string;
  system_generated?: boolean;
  is_active?: boolean;
}

/** One `config/auth/list` answer per connection (or per callWS when there is none), shared by every editor block. */
const usersByConnection = new WeakMap<object, Promise<AuthUser[] | null>>();

/**
 * The active, non-system HA users, from one `config/auth/list` call per connection: an editor with six action blocks
 * asks once. A refused, failing or non-list answer resolves null and is not kept, so a later block asks again. Nothing
 * is logged.
 */
function listUsers(hass: HomeAssistant): Promise<AuthUser[] | null> {
  const callWS = hass.callWS;
  if (typeof callWS !== 'function') return Promise.resolve(null);
  const key: object = hass.connection && typeof hass.connection === 'object' ? hass.connection : callWS;
  const known = usersByConnection.get(key);
  if (known) return known;
  const asked = (async () => {
    try {
      const list = await callWS.call(hass, { type: 'config/auth/list' });
      if (Array.isArray(list)) return (list as AuthUser[]).filter((u) => !!u && typeof u.id === 'string' && !u.system_generated && u.is_active !== false);
    } catch {
      // Not an admin, no socket: the ids in the config stay listed.
    }
    return null;
  })();
  usersByConnection.set(key, asked);
  // Forget a failed answer once it is settled (after the set above, so a synchronous throw from callWS is forgotten too).
  void asked.then((list) => {
    if (list === null && usersByConnection.get(key) === asked) usersByConnection.delete(key);
  });
  return asked;
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The write shape of 0.6 D-28: `sheet`, `more-info` and `none` with no other key stay bare strings; every other action,
 * and these three with any other key, is HA's object. Undefined keys are left out.
 */
export function writeAction(a: ActionConfig): ActionValue {
  const out = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) as unknown as ActionConfig;
  return Object.keys(out).length === 1 && BARE.includes(out.action) ? out.action : out;
}

/** `call-service` with `service` and `service_data` read as `perform-action` with `perform_action` and `data` (HA's alias). */
function performForm(a: ActionConfig): ActionConfig {
  if (a.action !== 'call-service') return a;
  const { service, service_data, ...rest } = a;
  return { ...rest, action: 'perform-action', perform_action: a.perform_action ?? service, data: a.data ?? service_data };
}

/**
 * The action editor block (plan 2.1.3, D-9; P6-CHO-24 A to P6-CHO-26 A): an action select and the fields of the picked
 * action, then the confirmation. An exported class that each product defines under its own prefix (D-5); `tags` names
 * the product's picker tags (core defines none). Native selects, inputs, a textarea and switch buttons, plus the picker
 * elements: mouse and keyboard work alike.
 *
 * - `navigate`: the navigation field and the "Replace the page in history" switch (`navigation_replace`).
 * - `url`: `url_path`, with a hint when safeUrl() refuses it (the action handler stays the gate).
 * - `more-info`: an "Other entity" picker (`entity`).
 * - `perform-action`: the action text, four target rows (`target.entity_id`, `area_id`, `device_id`, `label_id`; one
 *   value is written as a string, more as a list, as 0.6 wrote `entity_id`) and the `data` textarea. Data that is not
 *   valid stays in the element as a draft with the validation line; nothing is written for it, the last valid `data`
 *   stays in the config and the other fields keep writing (GD7-16).
 * - Every action but `none`: the confirmation switch and, while on, `text`, `title`, `confirm_text`, `dismiss_text`
 *   (shown by the Liquid confirm panel on every HA version, P6-CHO-25 A) and the users who are not asked.
 *
 * Each change emits `value-changed` with `{ value }` in the 0.6 D-28 shape, or `{ value: undefined }` when the key goes
 * back to its plain fallback. Keys and fields the editor does not show are kept as written; nothing is written on open
 * and a change that leaves the value as it is emits nothing. The data text is never logged and never leaves the element
 * other than as the parsed `data` of `value-changed`.
 */
export class LiquidActionEditorBase extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  /** The product's translate function; it must resolve the `core.action.*` keys of the core layer. */
  @property({ attribute: false }) t?: EditorT;
  @property({ attribute: false }) value?: ActionValue;
  @property({ attribute: false }) spec?: ActionEditorSpec;
  @property({ attribute: false }) tags?: PickerTags;

  /** The data textarea text: the config's `data` in block form, or the user's draft. */
  @state() private dataText = '';
  /** The validation line while the data text is not valid. */
  @state() private dataError?: string;
  /** The HA users for the confirmation exemptions: undefined until listed, null when they cannot be listed. */
  @state() private users?: AuthUser[] | null;
  /** JSON of the `data` the text stands for: the text is drawn again from the config only when that changes. */
  private dataSync?: string;
  /** Set while rendering when a confirmation is on: updated() then lists the users (never during render). */
  private wantsUsers = false;
  /** True once `config/auth/list` was asked (once per element). */
  private usersAsked = false;

  /** A string of the product's `t`, else of the core layer. */
  protected tr(key: string, vars?: Record<string, string | number>): string {
    return this.t ? this.t(key, vars) : coreT(this.hass, key, vars);
  }

  /** The help link next to the action label. Core draws none; a product overrides this (for example with helpLink()). */
  protected renderHelp(_spec: ActionEditorSpec, _label: string): unknown {
    return nothing;
  }

  /** The action as configured, or undefined when unset (or not an action core takes). */
  private current(): ActionConfig | undefined {
    return this.value === undefined ? undefined : normalizeAction(this.value);
  }

  /** The action shown: the configured one, else the fallback as an action (undefined for `default`). */
  private shown(): ActionConfig | undefined {
    const a = this.current();
    if (a) return performForm(a);
    const fallback = this.spec?.fallback;
    return fallback === undefined || fallback === 'default' ? undefined : { action: fallback };
  }

  /** Write the action: unset when it is the plain fallback, else in the D-28 shape; nothing when it does not change. */
  private save(next: ActionConfig | undefined): void {
    const spec = this.spec;
    if (!spec) return;
    const w = next === undefined ? undefined : writeAction(next);
    const only = typeof w === 'string' ? w : w && Object.keys(w).length === 1 ? w.action : undefined;
    const out = only !== undefined && only === spec.fallback ? undefined : w;
    if (JSON.stringify(out ?? null) === JSON.stringify(this.value ?? null)) return;
    this.value = out;
    this.dispatchEvent(new CustomEvent('value-changed', { detail: { value: out }, bubbles: true, composed: true }));
  }

  private pick(choice: ActionChoice): void {
    const shown = this.shown();
    const was: ActionChoice = shown ? (shown.action as ActionChoice) : 'default';
    if (choice === was) return;
    // A draft belongs to the old action: the text is drawn again from the config.
    this.dataSync = undefined;
    if (choice === 'default') return this.save(undefined);
    const next: ActionConfig = { action: choice };
    // The confirmation stays with the key when the action changes (never on none: core never asks for it).
    if (shown?.confirmation !== undefined && choice !== 'none') next.confirmation = shown.confirmation;
    this.save(next);
  }

  /** Change fields of the shown action (an unset key starts from its fallback); undefined removes a field. */
  private edit(patch: Partial<ActionConfig>): void {
    const shown = this.shown();
    if (!shown) return;
    const next = { ...shown, ...patch } as ActionConfig;
    for (const k of Object.keys(next) as (keyof ActionConfig)[]) if (next[k] === undefined) delete next[k];
    this.save(next);
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!changed.has('value') && !changed.has('spec')) return;
    // Another key in a reused element: the old key's draft is not this key's (the text is drawn again from the config).
    if (changed.has('spec') && (changed.get('spec') as ActionEditorSpec | undefined)?.key !== this.spec?.key) this.dataSync = undefined;
    // The text follows the config's data only when that data changed: a draft survives edits of the other fields.
    const data = this.shown()?.data;
    const sync = JSON.stringify(data ?? null);
    if (sync === this.dataSync) return;
    this.dataSync = sync;
    this.dataText = isMap(data) ? dumpYaml(data as YamlMap) : '';
    this.dataError = undefined;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (this.wantsUsers) this.loadUsers();
  }

  /**
   * The HA users (admins only in HA), asked once per element through listUsers(), which shares one call per
   * connection; anything else leaves the list to the ids already in the config. Only the answer sets state, so
   * updated() schedules no second update of its own.
   */
  private loadUsers(): void {
    if (this.usersAsked || !this.hass) return;
    this.usersAsked = true;
    void listUsers(this.hass).then((users) => (this.users = users));
  }

  /** The validation line of a refused data text: the line and the kind only, never the text itself. */
  private yamlMessage(r: Extract<YamlParseResult, { ok: false }>): string {
    if (r.kind === 'tooLong') return this.tr('core.yaml.tooLong', { max: YAML_MAX_LENGTH });
    return this.tr(r.kind === 'notAllowed' ? 'core.yaml.notAllowed' : 'core.yaml.invalid', { line: r.line });
  }

  private onData(e: Event): void {
    const text = (e.target as HTMLTextAreaElement).value;
    this.dataText = text;
    const r = parseYamlMap(text);
    if (!r.ok) {
      // GD7-16: the draft stays, nothing is written for data, the last valid data stays in the config.
      this.dataError = this.yamlMessage(r);
      return;
    }
    this.dataError = undefined;
    const data = Object.keys(r.value).length ? r.value : undefined;
    this.dataSync = JSON.stringify(data ?? null);
    this.edit({ data });
  }

  /** The value a picker sent, stopped here so only this editor's own value-changed leaves it. */
  private pickerValue(e: Event): string | string[] | undefined {
    e.stopPropagation();
    const v = (e as CustomEvent<{ value?: unknown }>).detail?.value;
    if (typeof v === 'string') return v.trim() || undefined;
    if (!Array.isArray(v)) return undefined;
    const list = v.filter((s): s is string => typeof s === 'string' && s !== '');
    return list.length ? list : undefined;
  }

  /** One target row's change: one value as a string, more as a list, none removes the key; other target keys stay. */
  private setTarget(key: keyof HassServiceTarget, v: string | string[] | undefined): void {
    // Read the action now, not as it was rendered: two rows that change before a re-render both land.
    const target = this.shown()?.target;
    const list = Array.isArray(v) ? v : v ? [v] : [];
    const next: HassServiceTarget = { ...(isMap(target) ? target : {}) };
    if (list.length) next[key] = list.length > 1 ? list : list[0];
    else delete next[key];
    this.edit({ target: Object.keys(next).length ? next : undefined });
  }

  /**
   * A text field; `apply` gets the trimmed text (undefined when empty) on change. Plain `.value`, no live(): a re-render
   * (HA pushes hass on every state change) never wipes text being typed (BH-E 2). A commit that writes nothing shows the
   * saved text again (the presetNumberField pattern).
   */
  private text(
    name: string,
    label: string,
    value: unknown,
    apply: (v: string | undefined) => void,
    opts: { placeholder?: string; inputmode?: string; hint?: string } = {},
  ): TemplateResult {
    const saved = typeof value === 'string' ? value : '';
    const commit = (input: HTMLInputElement) => {
      const before = this.value;
      apply(input.value.trim() || undefined);
      if (this.value === before) input.value = saved;
    };
    return html`<label class="field">
      <span class="lbl">${label}</span>
      <input
        type="text"
        name=${name}
        inputmode=${opts.inputmode ?? nothing}
        autocomplete="off"
        spellcheck="false"
        .value=${saved}
        placeholder=${opts.placeholder ?? ''}
        @change=${(e: Event) => commit(e.target as HTMLInputElement)}
      />
      ${opts.hint ? html`<span class="hint">${opts.hint}</span>` : nothing}
    </label>`;
  }

  /** A switch row (the product editors' switch, on editorStyles `.sw`). */
  private switch(name: string, label: string, on: boolean, toggle: () => void, aria = label, hint?: string): TemplateResult {
    return html`<div class="lblrow">
      <span>${label}${hint ? html`<br /><span class="hint">${hint}</span>` : nothing}</span>
      <button class="sw ${on ? 'on' : ''}" role="switch" name=${name} aria-checked=${on ? 'true' : 'false'} aria-label=${aria} @click=${toggle}>
        <span></span>
      </button>
    </div>`;
  }

  /**
   * A picker under the product's tag for `key`. Without a usable tag (none given, or not a plain custom element name)
   * the row is a text field: one id, or ids separated by commas for a `multiple` row.
   */
  private picker(
    key: PickerKey,
    field: string,
    label: string,
    value: unknown,
    multiple: boolean,
    apply: (v: string | string[] | undefined) => void,
    hint = '',
  ): TemplateResult {
    const tag = this.tags?.[key];
    const v = typeof value === 'string' ? value : Array.isArray(value) ? value.filter((s): s is string => typeof s === 'string') : undefined;
    if (typeof tag === 'string' && TAG.test(tag)) {
      const t = unsafeStatic(tag);
      return staticHtml`<${t}
        data-key=${field}
        .hass=${this.hass}
        .t=${this.t}
        .label=${label}
        .hint=${hint}
        .value=${v}
        .multiple=${multiple}
        @value-changed=${(e: Event) => apply(this.pickerValue(e))}
      ></${t}>`;
    }
    return this.text(
      field,
      label,
      Array.isArray(v) ? v.join(', ') : v,
      (s) => {
        const list = (multiple ? (s ?? '').split(',') : [s ?? '']).map((x) => x.trim()).filter(Boolean);
        apply(!list.length ? undefined : multiple ? list : list[0]);
      },
      { hint: hint || undefined },
    );
  }

  /** The fields of a perform-action: action, the four target rows and the data textarea. */
  private performFields(a: ActionConfig): unknown[] {
    const target = isMap(a.target) ? a.target : {};
    const bad = this.dataError !== undefined;
    return [
      this.text('perform_action', this.tr('core.action.performAction'), a.perform_action, (v) => this.edit({ perform_action: v }), { placeholder: 'light.turn_on' }),
      ...TARGET_ROWS.map(([key, picker, label]) => this.picker(picker, `target.${key}`, this.tr(label), target[key], true, (v) => this.setTarget(key, v))),
      html`<label class="field">
        <span class="lbl">${this.tr('core.action.actionData')}</span>
        <textarea
          name="data"
          class=${bad ? 'bad' : ''}
          spellcheck="false"
          autocomplete="off"
          aria-invalid=${bad ? 'true' : 'false'}
          placeholder="brightness_pct: 100"
          .value=${live(this.dataText)}
          @input=${this.onData}
        ></textarea>
        ${bad
          ? html`<span class="vline" role="alert"><svg viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS.alert}></path></svg>${this.dataError}</span>`
          : html`<span class="hint">${this.tr('core.action.dataHint')}</span>`}
      </label>`,
    ];
  }

  /** The confirmation switch and, while on, its texts and the users who are not asked. */
  private confirmation(a: ActionConfig, actionLabel: string): unknown[] {
    const conf = a.confirmation;
    const on = conf !== undefined && (conf as unknown) !== false;
    const label = this.tr('core.action.actionConfirmation', { action: actionLabel });
    const isOn = (c: unknown) => c !== undefined && c !== false;
    const sw = this.switch('confirmation', label, on, () => this.edit({ confirmation: isOn(this.shown()?.confirmation) ? undefined : true }));
    if (!on) return [sw];
    const obj: ConfirmationObject = isMap(conf) ? (conf as ConfirmationObject) : {};
    // The confirmation now, not as it was rendered: two fields that change before a re-render both land.
    const fresh = (): ConfirmationObject => {
      const c = this.shown()?.confirmation;
      return isMap(c) ? (c as ConfirmationObject) : {};
    };
    const exemptOf = (o: ConfirmationObject) =>
      (Array.isArray(o.exemptions) ? o.exemptions : []).map((e) => (isMap(e) ? e.user : undefined)).filter((u): u is string => typeof u === 'string');
    // An object with nothing left is `true` (HA's words).
    const write = (patch: Partial<ConfirmationObject>) => {
      const next = { ...fresh(), ...patch };
      for (const k of Object.keys(next) as (keyof ConfirmationObject)[]) if (next[k] === undefined) delete next[k];
      this.edit({ confirmation: Object.keys(next).length ? next : true });
    };
    this.wantsUsers = true;
    const exempt = exemptOf(obj);
    const known = this.users ?? [];
    const rows = [...known.map((u) => [u.id, u.name || u.id] as const), ...exempt.filter((id) => !known.some((u) => u.id === id)).map((id) => [id, id] as const)];
    const toggle = (id: string) => {
      const now = exemptOf(fresh());
      const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
      write({ exemptions: next.length ? next.map((user) => ({ user })) : undefined });
    };
    const groupLabel = this.tr('core.action.confirmationExempt');
    return [
      sw,
      this.text('text', this.tr('core.action.confirmationText'), obj.text, (text) => write({ text }), { hint: this.tr('core.action.confirmationTextHint') }),
      this.text('title', this.tr('core.action.confirmationTitle'), obj.title, (title) => write({ title }), { placeholder: this.tr('core.confirm.title') }),
      this.text('confirm_text', this.tr('core.action.confirmText'), obj.confirm_text, (confirm_text) => write({ confirm_text }), { placeholder: this.tr('core.confirm.ok') }),
      this.text('dismiss_text', this.tr('core.action.dismissText'), obj.dismiss_text, (dismiss_text) => write({ dismiss_text }), {
        placeholder: this.tr('core.confirm.cancel'),
        hint: this.tr('core.editor.confirmPanel'),
      }),
      rows.length
        ? html`<div class="field" role="group" aria-label=${groupLabel}>
            <span class="lbl">${groupLabel}</span>
            ${rows.map(([id, name]) => this.switch('exemption', name, exempt.includes(id), () => toggle(id), this.tr('core.action.exemptUser', { name })))}
          </div>`
        : nothing,
    ];
  }

  protected override render(): TemplateResult | typeof nothing {
    const spec = this.spec;
    if (!spec) return nothing;
    const label = this.tr(KEY_LABELS[spec.key] ?? 'core.action.tap');
    const shown = this.shown();
    const choice: ActionChoice = shown ? (shown.action as ActionChoice) : 'default';
    const options: ActionChoice[] = [...(spec.fallback === 'default' ? (['default'] as const) : []), ...spec.options];
    if (!options.includes(choice)) options.push(choice);
    const fields: unknown[] = [];
    if (shown?.action === 'navigate') {
      const replace = shown.navigation_replace === true;
      fields.push(
        this.picker('navigation', 'navigation_path', this.tr('core.action.navigationPath'), shown.navigation_path, false, (v) =>
          this.edit({ navigation_path: typeof v === 'string' ? v : undefined }),
        ),
        this.switch(
          'navigation_replace',
          this.tr('core.action.navigationReplace'),
          replace,
          () => this.edit({ navigation_replace: this.shown()?.navigation_replace === true ? undefined : true }),
          undefined,
          this.tr('core.action.navigationReplaceHint'),
        ),
      );
    }
    if (shown?.action === 'url') {
      const url = shown.url_path;
      const refused = typeof url === 'string' && url !== '' && safeUrl(url) === undefined;
      fields.push(
        this.text('url_path', this.tr('core.action.url'), url, (v) => this.edit({ url_path: v }), {
          placeholder: 'https://',
          inputmode: 'url',
          hint: refused ? this.tr('core.action.urlHint') : undefined,
        }),
      );
    }
    if (shown?.action === 'more-info') {
      fields.push(
        this.picker('entity', 'entity', this.tr('core.action.otherEntity'), shown.entity, false, (v) => this.edit({ entity: typeof v === 'string' ? v : undefined }), this.tr('core.action.otherEntityHint')),
      );
    }
    if (shown?.action === 'perform-action') fields.push(...this.performFields(shown));
    if (shown && shown.action !== 'none') fields.push(...this.confirmation(shown, label));
    return html`<div class="acts" role="group" aria-label=${label} data-action=${spec.key}>
      <div class="field">
        <div class="lblrow"><span class="lbl">${label}</span>${this.renderHelp(spec, label)}</div>
        <select name="action" aria-label=${label} .value=${live(choice)} @change=${(e: Event) => this.pick((e.target as HTMLSelectElement).value as ActionChoice)}>
          ${options.map((o) => html`<option value=${o} ?selected=${o === choice}>${this.tr(CHOICE_LABELS[o] ?? o)}</option>`)}
        </select>
      </div>
      ${fields}
    </div>`;
  }

  /** The editor rules, plus the block's column: the fields 16 px apart, the editor body's own gap (editorStyles `.body`). */
  static override styles: CSSResultGroup = [
    editorStyles,
    css`
      .acts {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
    `,
  ];
}

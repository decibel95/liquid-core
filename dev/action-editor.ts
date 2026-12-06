// Dev harness for the action editor block (plan 2.1.3): one editor per Editors board panel of section 6, on both
// glasses with HA's light and dark theme. Harness only: core itself never defines a tag (the dev tags below are not
// part of the package). The pickers draw the core fallback (no HA element here).
import { LiquidActionEditorBase, LiquidPickerBase, PICKER_ELEMENTS, pickerTag, type ActionEditorSpec, type HomeAssistant, type PickerKey, type PickerTags } from '../src/index';

const TAGS = Object.fromEntries(Object.keys(PICKER_ELEMENTS).map((k) => [k, pickerTag('dev', k as PickerKey)])) as PickerTags;
for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [PickerKey, typeof LiquidPickerBase][]) customElements.define(TAGS[key], class extends cls {});
customElements.define('dev-action-editor', class extends LiquidActionEditorBase {});

const ENTITIES: [string, string][] = [
  ['light.ceiling_lights', 'Ceiling Lights'],
  ['light.kitchen_lights', 'Kitchen Lights'],
  ['switch.decorative_lights', 'Decorative Lights'],
  ['climate.lh_fixture_living', 'Living room climate'],
];

const hass = {
  states: Object.fromEntries(ENTITIES.map(([id, name]) => [id, { entity_id: id, state: 'on', attributes: { friendly_name: name } }])),
  entities: {},
  devices: { multisensor: { id: 'multisensor', name: 'Multisensor', area_id: 'living_room' } },
  areas: { living_room: { area_id: 'living_room', name: 'Living room' }, kitchen: { area_id: 'kitchen', name: 'Kitchen' } },
  config: { unit_system: { temperature: '°C' } },
  language: 'en',
  callWS: (async (msg: Record<string, unknown>) => {
    if (msg.type === 'config/auth/list')
      return [
        { id: 'u-alex', name: 'Alex', is_active: true },
        { id: 'u-sam', name: 'Sam', is_active: true },
      ];
    if (msg.type === 'config/label_registry/list') return [{ label_id: 'lights_out', name: 'Lights out' }];
    return [];
  }) as HomeAssistant['callWS'],
} as unknown as HomeAssistant;

const ALL: ActionEditorSpec['options'] = ['sheet', 'more-info', 'toggle', 'navigate', 'url', 'perform-action', 'none'];
const spec = (key: ActionEditorSpec['key'], fallback: ActionEditorSpec['fallback']): ActionEditorSpec => ({ key, options: ALL, fallback, docs: key.replace(/_/g, '-') });

const PANELS: [string, ActionEditorSpec, unknown, string?][] = [
  ['Navigate', spec('tap_action', 'default'), { action: 'navigate', navigation_path: '/lh-0-7/climate' }],
  ['URL', spec('tap_action', 'default'), { action: 'url' }],
  ['More info', spec('hold_action', 'none'), 'more-info'],
  ['Toggle', spec('icon_tap_action', 'default'), { action: 'toggle' }],
  [
    'Perform action (target of four kinds, data valid)',
    spec('double_tap_action', 'none'),
    { action: 'perform-action', perform_action: 'light.turn_on', target: { entity_id: 'light.ceiling_lights' }, data: { brightness_pct: 100, color_temp_kelvin: 2700 } },
  ],
  ['Data field, invalid draft', spec('double_tap_action', 'none'), { action: 'perform-action', perform_action: 'light.turn_on' }, 'brightness_pct 100\n  color_temp_kelvin: 2700'],
  [
    'Confirmation group',
    spec('hold_action', 'none'),
    { action: 'toggle', confirmation: { text: 'Turn everything off?', exemptions: [{ user: 'u-alex' }] } },
  ],
];

for (const section of document.querySelectorAll<HTMLElement>('section.glass')) {
  const log = document.createElement('pre');
  log.className = 'log';
  for (const [title, s, value, draft] of PANELS) {
    const cap = document.createElement('p');
    cap.className = 'cap';
    cap.textContent = title;
    const dlg = document.createElement('div');
    dlg.className = 'dlg';
    const el = document.createElement('dev-action-editor') as LiquidActionEditorBase;
    Object.assign(el, { hass, spec: s, value, tags: TAGS });
    el.addEventListener('value-changed', (e) => {
      el.value = (e as CustomEvent).detail.value;
      log.textContent = `${s.key}: ${JSON.stringify((e as CustomEvent).detail.value)}`;
    });
    dlg.append(el);
    section.append(cap, dlg);
    if (draft !== undefined)
      void el.updateComplete.then(() => {
        const area = el.shadowRoot!.querySelector('textarea')!;
        area.value = draft;
        area.dispatchEvent(new Event('input'));
      });
  }
  section.append(log);
}

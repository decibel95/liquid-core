// Dev harness for the picker family (plan 2.1.1, 2.1.8): the fallback combobox (single and multiple), the area,
// device and label pickers, the label id field, the navigation field, and both Escape stand-ins opened with
// showModal(). Harness only: core itself never defines a tag (the dev tags below are not part of the package).
import { LiquidPickerBase, PICKER_ELEMENTS, pickerTag, type HomeAssistant, type PickerKey } from '../src/index';

for (const [key, cls] of Object.entries(PICKER_ELEMENTS) as [PickerKey, typeof LiquidPickerBase][]) customElements.define(pickerTag('dev', key), class extends cls {});

/** HA's shadow-root dialog wrapper, reduced: `<dialog><slot></slot></dialog>` with the editor slotted in (V0 (c)). */
class DevDialogWrapper extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<dialog><slot></slot></dialog>';
  }
  get dialog(): HTMLDialogElement {
    return this.shadowRoot!.querySelector('dialog')!;
  }
}
customElements.define('dev-dialog-wrapper', DevDialogWrapper);

const ENTITIES: [string, string, string?][] = [
  ['light.ceiling_lights', 'Ceiling Lights'],
  ['light.hall_ceiling', 'Hall Ceiling'],
  ['light.kitchen_lights', 'Kitchen Lights'],
  ['number.temperature_setting', 'Temperature setting', 'temperature'],
  ['input_number.lh_fixture_comfort', 'Comfort temperature'],
  ['select.speed', 'Speed'],
  ['sensor.outside_humidity', 'Outside humidity', 'humidity'],
  ['switch.decorative_lights', 'Decorative Lights', 'outlet'],
  ['fan.living_room_fan', 'Living Room Fan'],
  ['media_player.kitchen', 'Kitchen'],
  ['sensor.cafe_temperature', 'Café temperature', 'temperature'],
];
for (let i = 0; i < 120; i++) ENTITIES.push([`sensor.lh_fixture_bulk_${String(i).padStart(3, '0')}`, `Bulk sensor ${String(i).padStart(3, '0')}`]);

const LABELS = [
  { label_id: 'climate', name: 'Climate' },
  { label_id: 'lights_out', name: 'Lights out' },
  { label_id: 'guest', name: 'Guest' },
];

function hass(labels: 'ok' | 'refused'): HomeAssistant {
  return {
    states: Object.fromEntries(ENTITIES.map(([id, name, dc]) => [id, { entity_id: id, state: 'on', attributes: { friendly_name: name, ...(dc ? { device_class: dc } : {}) } }])),
    entities: {},
    devices: {
      multisensor: { id: 'multisensor', name: 'Multisensor', area_id: 'living_room' },
      ceiling_hub: { id: 'ceiling_hub', name: 'Hub', name_by_user: 'Ceiling hub', area_id: 'kitchen' },
      thermostat: { id: 'thermostat', name: 'Thermostat' },
    },
    areas: {
      living_room: { area_id: 'living_room', name: 'Living room' },
      kitchen: { area_id: 'kitchen', name: 'Kitchen' },
      bedroom: { area_id: 'bedroom', name: 'Bedroom' },
    },
    config: { unit_system: { temperature: '°C' } },
    language: 'en',
    callWS: (async () => (labels === 'ok' ? LABELS : Promise.reject(new Error('refused')))) as HomeAssistant['callWS'],
  } as unknown as HomeAssistant;
}

interface Spec {
  key: PickerKey;
  label: string;
  props?: Record<string, unknown>;
  labels?: 'ok' | 'refused';
}

const SPECS: Spec[] = [
  { key: 'entity', label: 'Entity (single, 131 entities: cap 100)', props: { value: 'light.kitchen_lights' } },
  { key: 'entity', label: 'Entity (lights only)', props: { domains: ['light'] } },
  { key: 'entity', label: 'Target entities (multiple)', props: { multiple: true, value: ['light.ceiling_lights', 'switch.decorative_lights'] } },
  { key: 'area', label: 'Target areas (multiple)', props: { multiple: true, value: ['kitchen'] } },
  { key: 'device', label: 'Device' },
  { key: 'label', label: 'Target labels (multiple)', props: { multiple: true }, labels: 'ok' },
  { key: 'label', label: 'Target labels (registry refused: id field)', props: { multiple: true, value: ['climate'] }, labels: 'refused' },
  { key: 'navigation', label: 'Navigation path (refused value)', props: { value: 'https://example.invalid/x' } },
];

function picker(spec: Spec, log: HTMLElement): HTMLElement {
  const el = document.createElement(pickerTag('dev', spec.key));
  Object.assign(el, { hass: hass(spec.labels ?? 'ok'), label: spec.label }, spec.props);
  el.addEventListener('value-changed', (e) => {
    log.textContent = `${spec.label}: ${JSON.stringify((e as CustomEvent).detail.value)}`;
  });
  return el;
}

for (const section of document.querySelectorAll<HTMLElement>('section.glass')) {
  const box = document.createElement('div');
  box.className = 'dlg';
  const log = document.createElement('pre');
  log.className = 'log';
  for (const spec of SPECS) box.append(picker(spec, log));

  const buttons = document.createElement('div');
  buttons.className = 'row';
  const plain = document.createElement('dialog');
  plain.append(picker(SPECS[0], log));
  plain.addEventListener('close', () => (log.textContent = 'plain <dialog> closed'));
  const wrapper = document.createElement('dev-dialog-wrapper') as DevDialogWrapper;
  wrapper.append(picker(SPECS[2], log));
  wrapper.dialog.addEventListener('close', () => (log.textContent = 'wrapper <dialog> closed'));
  for (const [text, open] of [
    ['Open a plain <dialog> (showModal)', () => plain.showModal()],
    ['Open the slotted shadow <dialog> (showModal)', () => wrapper.dialog.showModal()],
  ] as const) {
    const b = document.createElement('button');
    b.className = 'open';
    b.textContent = text;
    b.addEventListener('click', open);
    buttons.append(b);
  }
  box.append(buttons);
  section.append(box, log, plain, wrapper);
}

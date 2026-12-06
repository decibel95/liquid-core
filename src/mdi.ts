import { ICONS, type IconKey } from './icons';

/**
 * The mdi table (plan 2.1.7; P5-TOK-7, P5-CHO-12 A): an `mdi:` icon name in a card config to the ICONS key drawn in its
 * place. Only rows whose key exists in ICONS (test/mdi.test.ts asserts it).
 */
export const MDI_ICONS: Readonly<Record<string, IconKey>> = {
  'mdi:thermometer': 'thermometer',
  'mdi:thermometer-low': 'thermometer',
  'mdi:thermometer-high': 'thermometer',
  'mdi:home-thermometer': 'thermometer',
  'mdi:molecule-co2': 'wind',
  'mdi:molecule-co': 'wind',
  'mdi:air-filter': 'wind',
  'mdi:weather-windy': 'wind',
  'mdi:lightbulb': 'bulb',
  'mdi:lightbulb-outline': 'bulb',
  'mdi:ceiling-light': 'bulb',
  'mdi:floor-lamp': 'bulb',
  'mdi:water': 'drop',
  'mdi:water-percent': 'drop',
  'mdi:water-outline': 'drop',
  'mdi:flash': 'zap',
  'mdi:lightning-bolt': 'zap',
  'mdi:power-plug': 'zap',
  'mdi:power': 'power',
  'mdi:power-socket-eu': 'power',
  'mdi:fan': 'fan',
  'mdi:fire': 'flame',
  'mdi:gas-burner': 'flame',
  'mdi:radiator': 'flame',
  'mdi:snowflake': 'snow',
  'mdi:air-conditioner': 'snow',
  'mdi:white-balance-sunny': 'sun',
  'mdi:weather-sunny': 'sun',
  'mdi:weather-night': 'moon',
  'mdi:sleep': 'moon',
  'mdi:home': 'house',
  'mdi:home-outline': 'house',
  'mdi:sofa': 'sofa',
  'mdi:lock': 'lock',
  'mdi:lock-outline': 'lock',
  'mdi:lock-open': 'lockOpen',
  'mdi:lock-open-variant': 'lockOpen',
  'mdi:shield': 'shield',
  'mdi:shield-outline': 'shield',
  'mdi:airplane': 'plane',
  'mdi:door': 'door',
  'mdi:door-open': 'door',
  'mdi:door-closed': 'door',
  'mdi:blinds': 'blinds',
  'mdi:window-shutter': 'blinds',
  'mdi:roller-shade': 'blinds',
  'mdi:speaker': 'speaker',
  'mdi:speaker-wireless': 'speaker',
  'mdi:play': 'play',
  'mdi:pause': 'pause',
  'mdi:battery': 'battery',
  'mdi:battery-50': 'battery',
  'mdi:wifi': 'wifi',
  'mdi:wifi-strength-4': 'wifi',
  'mdi:gauge': 'gauge',
  'mdi:speedometer': 'gauge',
  'mdi:walk': 'personStanding',
  'mdi:motion-sensor': 'personStanding',
  'mdi:history': 'history',
  'mdi:clock-outline': 'history',
  'mdi:leaf': 'leaf',
  'mdi:sprout': 'leaf',
  'mdi:alert': 'alert',
  'mdi:alert-outline': 'alert',
  'mdi:volume-off': 'volumeX',
  'mdi:volume-mute': 'volumeX',
  // Liquid Home 0.7 (P6-TOK-4).
  'mdi:account': 'user',
  'mdi:account-outline': 'user',
  'mdi:robot-vacuum': 'vacuum',
  'mdi:robot-vacuum-variant': 'vacuum',
  'mdi:gas-station': 'fuel',
  'mdi:cat': 'cat',
  'mdi:thermometer-lines': 'thermometer',
  'mdi:power-sleep': 'moon',
  'mdi:swap-vertical': 'swingV',
};

/**
 * The ICONS key for a configured icon: an ICONS key as written, or an `mdi:` name in MDI_ICONS, else undefined (the
 * caller falls back to the class icon; the editor shows "Unknown icon, using the default").
 */
export function iconFor(value: string | null | undefined): IconKey | undefined {
  if (!value) return undefined;
  if (Object.prototype.hasOwnProperty.call(ICONS, value)) return value as IconKey;
  return Object.prototype.hasOwnProperty.call(MDI_ICONS, value) ? MDI_ICONS[value] : undefined;
}

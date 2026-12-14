import type { HomeAssistant } from './types';

// Copied from Liquid Climate 0.11.1 (src/i18n/index.ts, commit 373b340). The helpers are generic; the
// climate-only ones (haMode, optionName, the mode and option strings) stay in Liquid Climate.

type Tree = { [key: string]: string | Tree };
export type Vars = Record<string, string | number>;
/** What the helpers need of hass; a missing hass means English. */
export type I18nHass = Partial<Pick<HomeAssistant, 'locale' | 'language' | 'localize' | 'formatEntityAttributeValue'>> | null | undefined;
/** Strings per language, keyed by flat dotted key: { nl: { 'card.name': 'x' } }. */
export type I18nLayer = Record<string, Record<string, string>>;

/** The seven shipped languages. */
export const LANGUAGES = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pl'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Nested JSON to dotted keys: { dial: { sending: "x" } } becomes { "dial.sending": "x" }. */
export function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else Object.assign(out, flatten(v, `${prefix}${k}.`));
  }
  return out;
}

// ---- Core strings --------------------------------------------------------------

/**
 * What liquid-core's own components say (sheet close label, slider text, editor helpers, the sparkline label and scrub
 * text under `core.spark.*`, the confirm panel, keypad and action failure fallbacks under `core.confirm.*`,
 * `core.keypad.*` and `core.action.*`), under `core.*`. The confirm, keypad and action keys follow HA's own wording where HA has
 * it (Liquid Home 0.6, piece C5). Liquid Home 0.7 (plan 2.1.7) adds the editor blocks' strings: `core.picker.*`,
 * `core.action.*` editor labels (moved from Liquid Home's `editor.*` action keys, D-37), `core.yaml.*`, `core.number.*`,
 * `core.choice.*` and more `core.editor.*`; English in every language until piece C7 translates them.
 */
const CORE: Record<Language, Tree> = {
  en: {
    close: 'Close',
    history: 'History',
    off: 'Off',
    unavailable: 'Unavailable',
    percent: '{value}%',
    spark: {
      range: '{name}, {range}, from {min} to {max}',
      flat: '{name}, {range}, constant at {value}',
      since: '{name}, since {time}, constant at {value}',
      gaps: ', with gaps',
      unknownSince: ', unknown since {time}',
      empty: '{name}, no history in the {range}',
      hour: 'last hour',
      hours: 'last {n} hours',
      days: 'last {n} days',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Are you sure?',
      text: "Are you sure you want to run action '{action}'?",
      ok: 'OK',
      cancel: 'Cancel',
    },
    keypad: {
      label: 'Code',
      clear: 'Clear code',
      count: 'Digits entered: {count}',
      arm: 'Arm',
      disarm: 'Disarm',
    },
    action: {
      noEntity: 'No entity specified',
      noPath: 'No navigation path specified',
      noUrl: 'No URL specified',
      noAction: 'No action specified',
      urlRefused: 'This URL is not allowed',
      default: 'Default',
      tapCard: 'Open card',
      tapMoreInfo: 'More info',
      actionToggle: 'Toggle',
      actionNavigate: 'Navigate',
      actionUrl: 'URL',
      actionPerform: 'Perform action',
      tapNothing: 'Nothing',
      tap: 'Tap',
      iconTap: 'Icon tap',
      hold: 'Hold',
      doubleTap: 'Double tap',
      iconHold: 'Icon hold',
      iconDoubleTap: 'Icon double tap',
      navigationPath: 'Navigation path',
      url: 'URL',
      performAction: 'Action',
      targetEntity: 'Target entity',
      actionData: 'Data (YAML)',
      dataHint: 'YAML, for example brightness_pct: 100',
      dataInvalid: 'Not valid YAML, so it was not saved.',
      actionConfirmation: '{action} confirmation',
      confirmationText: 'Confirmation text',
      confirmationTextHint: "Empty uses Home Assistant's question.",
      confirmationExempt: 'Not asked',
      exemptUser: 'Do not ask {name}',
      actionChoice: 'Choice list',
      navigationReplace: 'Replace the page in history',
      navigationReplaceHint: 'Back goes to the page before this one. HA: navigation_replace.',
      otherEntity: 'Other entity',
      otherEntityHint: 'Opens the more-info dialog of another entity.',
      targetArea: 'Target area',
      targetDevice: 'Target device',
      targetLabel: 'Target label',
      confirmationTitle: 'Title',
      confirmText: 'Confirm text',
      dismissText: 'Dismiss text',
      urlHint: 'This URL will not open: use http, https or a path on this Home Assistant',
    },
    editor: {
      help: 'Help: {section}',
      glass: 'Glass',
      glassAuto: 'Auto',
      glassDark: 'Dark',
      glassLight: 'Light',
      tint: 'Mode tint',
      blur: 'Blur',
      motion: 'Motion',
      motionRich: 'Rich',
      motionSubtle: 'Subtle',
      motionMinimal: 'Minimal',
      reducedMotion: 'Reduced motion in the OS always wins.',
      presets: '{label} presets',
      blurHint: 'Whole number, 0 or more.',
      writeHoldHint: 'Whole seconds, 0 to 3600. 0 means no hold, follow every echo.',
      confirmPanel: 'Shown by the Liquid confirm panel.',
    },
    picker: {
      search: 'Search',
      searchIcons: 'Search icons',
      icons: 'Icons',
      mdiIcons: 'mdi icon names',
      noMatch: 'No match',
      narrow: 'Type to narrow the list',
      clear: 'Clear',
      remove: 'Remove {label}',
      removeHint: 'Select a value to remove it',
      removed: '{label} removed',
      unknownIcon: 'Unknown icon, using the default',
      pathRefused: 'This path will not open: use a path on this Home Assistant',
      labelIds: 'Label ids, separated by commas',
    },
    yaml: {
      invalid: 'Not valid YAML on line {line}, so it was not saved.',
      tooLong: 'Longer than {max} characters, so it was not saved.',
      notAllowed: 'Not allowed on line {line}: anchors, aliases, tags, more than one document and reserved keys.',
    },
    number: {
      decrease: 'Decrease {name}',
      increase: 'Increase {name}',
    },
    choice: {
      list: '{name} options',
    },
  },
  nl: {
    close: 'Sluiten',
    history: 'Geschiedenis',
    off: 'Uit',
    unavailable: 'Niet beschikbaar',
    percent: '{value}%',
    spark: {
      range: '{name}, {range}, van {min} tot {max}',
      flat: '{name}, {range}, constant op {value}',
      since: '{name}, sinds {time}, constant op {value}',
      gaps: ', met onderbrekingen',
      unknownSince: ', onbekend sinds {time}',
      empty: '{name}, geen geschiedenis, {range}',
      hour: 'afgelopen uur',
      hours: 'afgelopen {n} uur',
      days: 'afgelopen {n} dagen',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Weet je het zeker?',
      text: "Weet je zeker dat je de actie '{action}' wilt uitvoeren?",
      ok: 'OK',
      cancel: 'Annuleren',
    },
    keypad: {
      label: 'Code',
      clear: 'Code wissen',
      count: 'Ingevoerde cijfers: {count}',
      arm: 'Inschakelen',
      disarm: 'Schakel uit',
    },
    action: {
      noEntity: 'Geen entiteit opgegeven',
      noPath: 'Geen navigatiepad opgegeven',
      noUrl: 'Geen URL opgegeven',
      noAction: 'Geen actie opgegeven',
      urlRefused: 'Deze URL is niet toegestaan',
      default: 'Standaard',
      tapCard: 'Kaart openen',
      tapMoreInfo: 'Meer info',
      actionToggle: 'Omschakelen',
      actionNavigate: 'Navigeer',
      actionUrl: 'URL',
      actionPerform: 'Voer actie uit',
      tapNothing: 'Niets',
      tap: 'Tik',
      iconTap: 'Tik op icoon',
      hold: 'Vasthouden',
      doubleTap: 'Dubbeltikken',
      iconHold: 'Vasthouden op icoon',
      iconDoubleTap: 'Dubbeltikken op icoon',
      navigationPath: 'Navigatiepad',
      url: 'URL',
      performAction: 'Actie',
      targetEntity: 'Doelentiteit',
      actionData: 'Gegevens (YAML)',
      dataHint: 'YAML, bijvoorbeeld brightness_pct: 100',
      dataInvalid: 'Geen geldige YAML, dus niet opgeslagen.',
      actionConfirmation: 'Bevestiging bij {action}',
      confirmationText: 'Bevestigingstekst',
      confirmationTextHint: 'Leeg gebruikt de vraag van Home Assistant.',
      confirmationExempt: 'Niet gevraagd',
      exemptUser: '{name} niet vragen',
      actionChoice: 'Keuzelijst',
      navigationReplace: 'Pagina in de geschiedenis vervangen',
      navigationReplaceHint: 'Terug gaat naar de pagina voor deze. HA: navigation_replace.',
      otherEntity: 'Andere entiteit',
      otherEntityHint: 'Opent het venster Meer info van een andere entiteit.',
      targetArea: 'Doelruimte',
      targetDevice: 'Doelapparaat',
      targetLabel: 'Doellabel',
      confirmationTitle: 'Titel',
      confirmText: 'Bevestigingsknop',
      dismissText: 'Annuleerknop',
      urlHint: 'Deze URL wordt niet geopend: gebruik http, https of een pad op deze Home Assistant',
    },
    editor: {
      help: 'Help: {section}',
      glass: 'Glas',
      glassAuto: 'Auto',
      glassDark: 'Donker',
      glassLight: 'Licht',
      tint: 'Modustint',
      blur: 'Vervaging',
      motion: 'Beweging',
      motionRich: 'Uitgebreid',
      motionSubtle: 'Subtiel',
      motionMinimal: 'Minimaal',
      reducedMotion: 'Verminderde beweging in het besturingssysteem gaat altijd voor.',
      presets: 'Voorinstellingen van {label}',
      blurHint: 'Geheel getal, 0 of meer.',
      writeHoldHint: 'Hele seconden, 0 tot 3600. 0 betekent geen vasthouden, elke echo volgen.',
      confirmPanel: 'Getoond door het Liquid-bevestigingspaneel.',
    },
    picker: {
      search: 'Zoeken',
      searchIcons: 'Iconen zoeken',
      icons: 'Iconen',
      mdiIcons: 'mdi-iconnamen',
      noMatch: 'Geen resultaat',
      narrow: 'Typ om de lijst te verfijnen',
      clear: 'Wissen',
      remove: '{label} verwijderen',
      removeHint: 'Kies een waarde om die te verwijderen',
      removed: '{label} verwijderd',
      unknownIcon: 'Onbekend icoon, het standaardicoon wordt gebruikt',
      pathRefused: 'Dit pad wordt niet geopend: gebruik een pad op deze Home Assistant',
      labelIds: "Label-id's, gescheiden door komma's",
    },
    yaml: {
      invalid: 'Geen geldige YAML op regel {line}, dus niet opgeslagen.',
      tooLong: 'Langer dan {max} tekens, dus niet opgeslagen.',
      notAllowed: 'Niet toegestaan op regel {line}: ankers, aliassen, tags, meer dan één document en gereserveerde sleutels.',
    },
    number: {
      decrease: '{name} verlagen',
      increase: '{name} verhogen',
    },
    choice: {
      list: 'Opties voor {name}',
    },
  },
  de: {
    close: 'Schließen',
    history: 'Verlauf',
    off: 'Aus',
    unavailable: 'Nicht verfügbar',
    percent: '{value} %',
    spark: {
      range: '{name}, {range}, von {min} bis {max}',
      flat: '{name}, {range}, konstant bei {value}',
      since: '{name}, seit {time}, konstant bei {value}',
      gaps: ', mit Lücken',
      unknownSince: ', unbekannt seit {time}',
      empty: '{name}, kein Verlauf, {range}',
      hour: 'letzte Stunde',
      hours: 'letzte {n} Stunden',
      days: 'letzte {n} Tage',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Bist du sicher?',
      text: "Möchtest du die Aktion '{action}' wirklich ausführen?",
      ok: 'OK',
      cancel: 'Abbrechen',
    },
    keypad: {
      label: 'Code',
      clear: 'Code löschen',
      count: 'Eingegebene Ziffern: {count}',
      arm: 'Aktivieren',
      disarm: 'Deaktivieren',
    },
    action: {
      noEntity: 'Keine Entität angegeben',
      noPath: 'Kein Navigationspfad angegeben',
      noUrl: 'Keine URL angegeben',
      noAction: 'Keine Aktion angegeben',
      urlRefused: 'Diese URL ist nicht erlaubt',
      default: 'Standard',
      tapCard: 'Karte öffnen',
      tapMoreInfo: 'Mehr Infos',
      actionToggle: 'Umschalten',
      actionNavigate: 'Navigieren',
      actionUrl: 'URL',
      actionPerform: 'Aktion ausführen',
      tapNothing: 'Nichts',
      tap: 'Tippen',
      iconTap: 'Symbol antippen',
      hold: 'Festhalten',
      doubleTap: 'Doppeltippen',
      iconHold: 'Symbol gedrückt halten',
      iconDoubleTap: 'Symbol doppelt antippen',
      navigationPath: 'Navigationspfad',
      url: 'URL',
      performAction: 'Aktion',
      targetEntity: 'Zielentität',
      actionData: 'Daten (YAML)',
      dataHint: 'YAML, zum Beispiel brightness_pct: 100',
      dataInvalid: 'Kein gültiges YAML, daher nicht gespeichert.',
      actionConfirmation: 'Bestätigung bei {action}',
      confirmationText: 'Bestätigungstext',
      confirmationTextHint: 'Leer verwendet die Frage von Home Assistant.',
      confirmationExempt: 'Nicht gefragt',
      exemptUser: '{name} nicht fragen',
      actionChoice: 'Auswahlliste',
      navigationReplace: 'Seite im Verlauf ersetzen',
      navigationReplaceHint: 'Zurück führt zur Seite vor dieser. HA: navigation_replace.',
      otherEntity: 'Andere Entität',
      otherEntityHint: 'Öffnet den Dialog „Mehr Infos“ einer anderen Entität.',
      targetArea: 'Zielbereich',
      targetDevice: 'Zielgerät',
      targetLabel: 'Ziel-Label',
      confirmationTitle: 'Titel',
      confirmText: 'Text der Bestätigen-Schaltfläche',
      dismissText: 'Text der Abbrechen-Schaltfläche',
      urlHint: 'Diese URL wird nicht geöffnet: Verwende http, https oder einen Pfad auf diesem Home Assistant',
    },
    editor: {
      help: 'Hilfe: {section}',
      glass: 'Glas',
      glassAuto: 'Auto',
      glassDark: 'Dunkel',
      glassLight: 'Hell',
      tint: 'Modusfarbe',
      blur: 'Unschärfe',
      motion: 'Bewegung',
      motionRich: 'Intensiv',
      motionSubtle: 'Dezent',
      motionMinimal: 'Minimal',
      reducedMotion: 'Reduzierte Bewegung im Betriebssystem hat immer Vorrang.',
      presets: '{label}-Voreinstellungen',
      blurHint: 'Ganze Zahl, 0 oder mehr.',
      writeHoldHint: 'Ganze Sekunden, 0 bis 3600. 0 bedeutet kein Halten, jedem Echo folgen.',
      confirmPanel: 'Wird vom Liquid-Bestätigungsfeld angezeigt.',
    },
    picker: {
      search: 'Suchen',
      searchIcons: 'Symbole suchen',
      icons: 'Symbole',
      mdiIcons: 'mdi-Symbolnamen',
      noMatch: 'Keine Treffer',
      narrow: 'Tippen, um die Liste einzugrenzen',
      clear: 'Löschen',
      remove: '{label} entfernen',
      removeHint: 'Wähle einen Wert, um ihn zu entfernen',
      removed: '{label} entfernt',
      unknownIcon: 'Unbekanntes Symbol, das Standardsymbol wird verwendet',
      pathRefused: 'Dieser Pfad wird nicht geöffnet: Verwende einen Pfad auf diesem Home Assistant',
      labelIds: 'Label-IDs, durch Kommas getrennt',
    },
    yaml: {
      invalid: 'Kein gültiges YAML in Zeile {line}, daher nicht gespeichert.',
      tooLong: 'Länger als {max} Zeichen, daher nicht gespeichert.',
      notAllowed: 'Nicht erlaubt in Zeile {line}: Anker, Aliase, Tags, mehr als ein Dokument und reservierte Schlüssel.',
    },
    number: {
      decrease: '{name} verringern',
      increase: '{name} erhöhen',
    },
    choice: {
      list: 'Optionen für {name}',
    },
  },
  fr: {
    close: 'Fermer',
    history: 'Historique',
    off: 'Arrêt',
    unavailable: 'Indisponible',
    percent: '{value} %',
    spark: {
      range: '{name}, {range}, de {min} à {max}',
      flat: '{name}, {range}, constant à {value}',
      since: '{name}, depuis {time}, constant à {value}',
      gaps: ', avec des interruptions',
      unknownSince: ', inconnu depuis {time}',
      empty: '{name}, aucun historique, {range}',
      hour: 'dernière heure',
      hours: '{n} dernières heures',
      days: '{n} derniers jours',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Confirmer ?',
      text: "Voulez-vous vraiment exécuter l'action '{action}' ?",
      ok: 'OK',
      cancel: 'Annuler',
    },
    keypad: {
      label: 'Code',
      clear: 'Effacer le code',
      count: 'Chiffres saisis : {count}',
      arm: 'Armer',
      disarm: 'Désactiver',
    },
    action: {
      noEntity: 'Aucune entité spécifiée',
      noPath: 'Aucun chemin de navigation spécifié',
      noUrl: 'Aucune URL spécifiée',
      noAction: 'Aucune action spécifiée',
      urlRefused: "Cette URL n'est pas autorisée",
      default: 'Par défaut',
      tapCard: 'Ouvrir la carte',
      tapMoreInfo: "Plus d'infos",
      actionToggle: 'Basculer',
      actionNavigate: 'Naviguer',
      actionUrl: 'URL',
      actionPerform: 'Effectuer une action',
      tapNothing: 'Rien',
      tap: 'Appui',
      iconTap: "Appui sur l'icône",
      hold: 'Appui long',
      doubleTap: 'Double appui',
      iconHold: "Appui long sur l'icône",
      iconDoubleTap: "Double appui sur l'icône",
      navigationPath: 'Chemin de navigation',
      url: 'URL',
      performAction: 'Action',
      targetEntity: 'Entité cible',
      actionData: 'Données (YAML)',
      dataHint: 'YAML, par exemple brightness_pct: 100',
      dataInvalid: 'YAML non valide, donc non enregistré.',
      actionConfirmation: 'Confirmation pour {action}',
      confirmationText: 'Texte de confirmation',
      confirmationTextHint: 'Vide : la question de Home Assistant est utilisée.',
      confirmationExempt: 'Non demandé',
      exemptUser: 'Ne pas demander à {name}',
      actionChoice: 'Liste de choix',
      navigationReplace: "Remplacer la page dans l'historique",
      navigationReplaceHint: 'Retour ramène à la page précédente. HA: navigation_replace.',
      otherEntity: 'Autre entité',
      otherEntityHint: "Ouvre la fenêtre « Plus d'infos » d'une autre entité.",
      targetArea: 'Pièce cible',
      targetDevice: 'Appareil cible',
      targetLabel: 'Étiquette cible',
      confirmationTitle: 'Titre',
      confirmText: 'Texte du bouton de confirmation',
      dismissText: "Texte du bouton d'annulation",
      urlHint: "Cette URL ne s'ouvrira pas : utilisez http, https ou un chemin sur ce Home Assistant",
    },
    editor: {
      help: 'Aide : {section}',
      glass: 'Verre',
      glassAuto: 'Auto',
      glassDark: 'Sombre',
      glassLight: 'Clair',
      tint: 'Teinte du mode',
      blur: 'Flou',
      motion: 'Animation',
      motionRich: 'Complète',
      motionSubtle: 'Discrète',
      motionMinimal: 'Minimale',
      reducedMotion: 'La réduction des animations du système prime toujours.',
      presets: 'Préréglages {label}',
      blurHint: 'Nombre entier, 0 ou plus.',
      writeHoldHint: 'Secondes entières, de 0 à 3600. 0 signifie aucun maintien, suivre chaque écho.',
      confirmPanel: 'Affiché par le panneau de confirmation Liquid.',
    },
    picker: {
      search: 'Rechercher',
      searchIcons: 'Rechercher des icônes',
      icons: 'Icônes',
      mdiIcons: "Noms d'icônes mdi",
      noMatch: 'Aucun résultat',
      narrow: 'Saisissez pour affiner la liste',
      clear: 'Effacer',
      remove: 'Retirer {label}',
      removeHint: 'Sélectionnez une valeur pour la retirer',
      removed: '{label} retiré',
      unknownIcon: 'Icône inconnue, utilisation de celle par défaut',
      pathRefused: "Ce chemin ne s'ouvrira pas : utilisez un chemin sur ce Home Assistant",
      labelIds: "ID d'étiquettes, séparés par des virgules",
    },
    yaml: {
      invalid: 'YAML non valide à la ligne {line}, donc non enregistré.',
      tooLong: 'Plus de {max} caractères, donc non enregistré.',
      notAllowed: "Non autorisé à la ligne {line} : ancres, alias, balises, plus d'un document et clés réservées.",
    },
    number: {
      decrease: 'Diminuer {name}',
      increase: 'Augmenter {name}',
    },
    choice: {
      list: 'Options de {name}',
    },
  },
  es: {
    close: 'Cerrar',
    history: 'Historial',
    off: 'Apagado',
    unavailable: 'No disponible',
    percent: '{value} %',
    spark: {
      range: '{name}, {range}, de {min} a {max}',
      flat: '{name}, {range}, constante en {value}',
      since: '{name}, desde {time}, constante en {value}',
      gaps: ', con interrupciones',
      unknownSince: ', desconocido desde {time}',
      empty: '{name}, sin historial, {range}',
      hour: 'última hora',
      hours: 'últimas {n} horas',
      days: 'últimos {n} días',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: '¿Estás seguro?',
      text: "¿Seguro que quieres ejecutar la acción '{action}'?",
      ok: 'OK',
      cancel: 'Cancelar',
    },
    keypad: {
      label: 'Código',
      clear: 'Limpiar código',
      count: 'Dígitos introducidos: {count}',
      arm: 'Armar',
      disarm: 'Desarmar',
    },
    action: {
      noEntity: 'No se ha especificado ninguna entidad',
      noPath: 'No se ha especificado ninguna ruta de navegación',
      noUrl: 'No se ha especificado ninguna URL',
      noAction: 'No se ha especificado ninguna acción',
      urlRefused: 'Esta URL no está permitida',
      default: 'Predeterminado',
      tapCard: 'Abrir la tarjeta',
      tapMoreInfo: 'Más información',
      actionToggle: 'Alternar',
      actionNavigate: 'Navegar',
      actionUrl: 'URL',
      actionPerform: 'Realizar una acción',
      tapNothing: 'Nada',
      tap: 'Toque',
      iconTap: 'Toque del icono',
      hold: 'Mantener pulsado',
      doubleTap: 'Doble toque',
      iconHold: 'Mantener pulsado el icono',
      iconDoubleTap: 'Doble toque del icono',
      navigationPath: 'Ruta de navegación',
      url: 'URL',
      performAction: 'Acción',
      targetEntity: 'Entidad de destino',
      actionData: 'Datos (YAML)',
      dataHint: 'YAML, por ejemplo brightness_pct: 100',
      dataInvalid: 'YAML no válido, así que no se guardó.',
      actionConfirmation: 'Confirmación de {action}',
      confirmationText: 'Texto de confirmación',
      confirmationTextHint: 'Vacío usa la pregunta de Home Assistant.',
      confirmationExempt: 'No se pregunta',
      exemptUser: 'No preguntar a {name}',
      actionChoice: 'Lista de opciones',
      navigationReplace: 'Reemplazar la página en el historial',
      navigationReplaceHint: 'Atrás vuelve a la página anterior a esta. HA: navigation_replace.',
      otherEntity: 'Otra entidad',
      otherEntityHint: 'Abre el diálogo «Más información» de otra entidad.',
      targetArea: 'Área de destino',
      targetDevice: 'Dispositivo de destino',
      targetLabel: 'Etiqueta de destino',
      confirmationTitle: 'Título',
      confirmText: 'Texto del botón de confirmar',
      dismissText: 'Texto del botón de cancelar',
      urlHint: 'Esta URL no se abrirá: usa http, https o una ruta de este Home Assistant',
    },
    editor: {
      help: 'Ayuda: {section}',
      glass: 'Cristal',
      glassAuto: 'Auto',
      glassDark: 'Oscuro',
      glassLight: 'Claro',
      tint: 'Tinte del modo',
      blur: 'Desenfoque',
      motion: 'Movimiento',
      motionRich: 'Completo',
      motionSubtle: 'Sutil',
      motionMinimal: 'Mínimo',
      reducedMotion: 'La reducción de movimiento del sistema siempre tiene prioridad.',
      presets: 'Preajustes de {label}',
      blurHint: 'Número entero, 0 o más.',
      writeHoldHint: 'Segundos enteros, de 0 a 3600. 0 significa sin retención, seguir cada eco.',
      confirmPanel: 'Mostrado por el panel de confirmación de Liquid.',
    },
    picker: {
      search: 'Buscar',
      searchIcons: 'Buscar iconos',
      icons: 'Iconos',
      mdiIcons: 'Nombres de iconos mdi',
      noMatch: 'Sin coincidencias',
      narrow: 'Escribe para acotar la lista',
      clear: 'Limpiar',
      remove: 'Quitar {label}',
      removeHint: 'Selecciona un valor para quitarlo',
      removed: '{label} quitado',
      unknownIcon: 'Icono desconocido, se usa el predeterminado',
      pathRefused: 'Esta ruta no se abrirá: usa una ruta de este Home Assistant',
      labelIds: 'ID de etiquetas, separados por comas',
    },
    yaml: {
      invalid: 'YAML no válido en la línea {line}, por lo que no se guardó.',
      tooLong: 'Más de {max} caracteres, por lo que no se guardó.',
      notAllowed: 'No permitido en la línea {line}: anclas, alias, etiquetas, más de un documento y claves reservadas.',
    },
    number: {
      decrease: 'Disminuir {name}',
      increase: 'Aumentar {name}',
    },
    choice: {
      list: 'Opciones de {name}',
    },
  },
  it: {
    close: 'Chiudi',
    history: 'Storico',
    off: 'Spento',
    unavailable: 'Non disponibile',
    percent: '{value}%',
    spark: {
      range: '{name}, {range}, da {min} a {max}',
      flat: '{name}, {range}, costante a {value}',
      since: '{name}, da {time}, costante a {value}',
      gaps: ', con interruzioni',
      unknownSince: ', sconosciuto da {time}',
      empty: '{name}, nessuna cronologia, {range}',
      hour: 'ultima ora',
      hours: 'ultime {n} ore',
      days: 'ultimi {n} giorni',
      scrub: '{time}, min {min}, max {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Sei sicuro?',
      text: "Vuoi davvero eseguire l'azione '{action}'?",
      ok: 'OK',
      cancel: 'Annulla',
    },
    keypad: {
      label: 'Codice',
      clear: 'Cancella codice',
      count: 'Cifre inserite: {count}',
      arm: 'Attiva',
      disarm: 'Disattiva',
    },
    action: {
      noEntity: 'Nessuna entità specificata',
      noPath: 'Nessun percorso di navigazione specificato',
      noUrl: 'Nessun URL specificato',
      noAction: 'Nessuna azione specificata',
      urlRefused: 'Questo URL non è consentito',
      default: 'Predefinito',
      tapCard: 'Apri la scheda',
      tapMoreInfo: 'Più info',
      actionToggle: 'Commuta',
      actionNavigate: 'Vai a',
      actionUrl: 'URL',
      actionPerform: 'Esegui azione',
      tapNothing: 'Niente',
      tap: 'Tocco',
      iconTap: "Tocco sull'icona",
      hold: 'Tieni premuto',
      doubleTap: 'Doppio tocco',
      iconHold: "Tieni premuto sull'icona",
      iconDoubleTap: "Doppio tocco sull'icona",
      navigationPath: 'Percorso di navigazione',
      url: 'URL',
      performAction: 'Azione',
      targetEntity: 'Entità di destinazione',
      actionData: 'Dati (YAML)',
      dataHint: 'YAML, ad esempio brightness_pct: 100',
      dataInvalid: 'YAML non valido, quindi non salvato.',
      actionConfirmation: 'Conferma per {action}',
      confirmationText: 'Testo di conferma',
      confirmationTextHint: 'Vuoto usa la domanda di Home Assistant.',
      confirmationExempt: 'Non richiesto',
      exemptUser: 'Non chiedere a {name}',
      actionChoice: 'Elenco di scelte',
      navigationReplace: 'Sostituisci la pagina nella cronologia',
      navigationReplaceHint: 'Indietro porta alla pagina precedente. HA: navigation_replace.',
      otherEntity: 'Altra entità',
      otherEntityHint: "Apre la finestra «Più info» di un'altra entità.",
      targetArea: 'Area di destinazione',
      targetDevice: 'Dispositivo di destinazione',
      targetLabel: 'Etichetta di destinazione',
      confirmationTitle: 'Titolo',
      confirmText: 'Testo del pulsante di conferma',
      dismissText: 'Testo del pulsante di annullamento',
      urlHint: 'Questo URL non verrà aperto: usa http, https o un percorso su questo Home Assistant',
    },
    editor: {
      help: 'Aiuto: {section}',
      glass: 'Vetro',
      glassAuto: 'Auto',
      glassDark: 'Scuro',
      glassLight: 'Chiaro',
      tint: 'Tinta della modalità',
      blur: 'Sfocatura',
      motion: 'Movimento',
      motionRich: 'Ricco',
      motionSubtle: 'Discreto',
      motionMinimal: 'Minimo',
      reducedMotion: 'La riduzione del movimento del sistema ha sempre la precedenza.',
      presets: 'Preimpostazioni di {label}',
      blurHint: 'Numero intero, 0 o più.',
      writeHoldHint: 'Secondi interi, da 0 a 3600. 0 significa nessuna attesa, segui ogni eco.',
      confirmPanel: 'Mostrato dal pannello di conferma di Liquid.',
    },
    picker: {
      search: 'Cerca',
      searchIcons: 'Cerca icone',
      icons: 'Icone',
      mdiIcons: 'Nomi delle icone mdi',
      noMatch: 'Nessun risultato',
      narrow: "Digita per restringere l'elenco",
      clear: 'Cancella',
      remove: 'Rimuovi {label}',
      removeHint: 'Seleziona un valore per rimuoverlo',
      removed: '{label} rimosso',
      unknownIcon: 'Icona sconosciuta, viene usata quella predefinita',
      pathRefused: 'Questo percorso non verrà aperto: usa un percorso su questo Home Assistant',
      labelIds: 'ID delle etichette, separati da virgole',
    },
    yaml: {
      invalid: 'YAML non valido alla riga {line}, quindi non salvato.',
      tooLong: 'Più di {max} caratteri, quindi non salvato.',
      notAllowed: 'Non consentito alla riga {line}: ancore, alias, tag, più di un documento e chiavi riservate.',
    },
    number: {
      decrease: 'Diminuisci {name}',
      increase: 'Aumenta {name}',
    },
    choice: {
      list: 'Opzioni per {name}',
    },
  },
  pl: {
    close: 'Zamknij',
    history: 'Historia',
    off: 'Wył.',
    unavailable: 'Niedostępny',
    percent: '{value}%',
    spark: {
      range: '{name}, {range}, od {min} do {max}',
      flat: '{name}, {range}, stała wartość {value}',
      since: '{name}, od {time}, stała wartość {value}',
      gaps: ', z lukami',
      unknownSince: ', nieznany od {time}',
      empty: '{name}, brak historii: {range}',
      hour: 'ostatnia godzina',
      hours: 'ostatnie {n} godz.',
      days: 'ostatnie {n} dni',
      scrub: '{time}, min {min}, maks. {max}',
      live: '{value}, {time}',
    },
    confirm: {
      title: 'Czy na pewno?',
      text: "Czy na pewno chcesz wykonać akcję '{action}'?",
      ok: 'OK',
      cancel: 'Anuluj',
    },
    keypad: {
      label: 'Kod',
      clear: 'Wyczyść kod',
      count: 'Wprowadzone cyfry: {count}',
      arm: 'Uzbrój',
      disarm: 'Rozbrój',
    },
    action: {
      noEntity: 'Nie podano encji',
      noPath: 'Nie podano ścieżki nawigacji',
      noUrl: 'Nie podano adresu URL',
      noAction: 'Nie podano akcji',
      urlRefused: 'Ten adres URL jest niedozwolony',
      default: 'Domyślna',
      tapCard: 'Otwórz kartę',
      tapMoreInfo: 'Więcej informacji',
      actionToggle: 'Przełącz',
      actionNavigate: 'Przejdź do',
      actionUrl: 'URL',
      actionPerform: 'Wykonaj akcję',
      tapNothing: 'Nic',
      tap: 'Dotknięcie',
      iconTap: 'Dotknięcie ikony',
      hold: 'Przytrzymanie',
      doubleTap: 'Podwójne dotknięcie',
      iconHold: 'Przytrzymanie ikony',
      iconDoubleTap: 'Podwójne dotknięcie ikony',
      navigationPath: 'Ścieżka nawigacji',
      url: 'URL',
      performAction: 'Akcja',
      targetEntity: 'Encja docelowa',
      actionData: 'Dane (YAML)',
      dataHint: 'YAML, na przykład brightness_pct: 100',
      dataInvalid: 'Nieprawidłowy YAML, więc nie zapisano.',
      actionConfirmation: 'Potwierdzenie: {action}',
      confirmationText: 'Tekst potwierdzenia',
      confirmationTextHint: 'Puste pole używa pytania Home Assistanta.',
      confirmationExempt: 'Bez pytania',
      exemptUser: 'Nie pytaj: {name}',
      actionChoice: 'Lista wyboru',
      navigationReplace: 'Zastąp stronę w historii',
      navigationReplaceHint: 'Przycisk Wstecz prowadzi do strony sprzed bieżącej. HA: navigation_replace.',
      otherEntity: 'Inna encja',
      otherEntityHint: 'Otwiera okno „Więcej informacji” innej encji.',
      targetArea: 'Obszar docelowy',
      targetDevice: 'Urządzenie docelowe',
      targetLabel: 'Etykieta docelowa',
      confirmationTitle: 'Tytuł',
      confirmText: 'Tekst przycisku potwierdzenia',
      dismissText: 'Tekst przycisku odrzucenia',
      urlHint: 'Ten adres URL się nie otworzy: użyj http, https lub ścieżki w tym Home Assistancie',
    },
    editor: {
      help: 'Pomoc: {section}',
      glass: 'Szkło',
      glassAuto: 'Auto',
      glassDark: 'Ciemne',
      glassLight: 'Jasne',
      tint: 'Kolor trybu',
      blur: 'Rozmycie',
      motion: 'Animacja',
      motionRich: 'Rozbudowana',
      motionSubtle: 'Subtelna',
      motionMinimal: 'Minimalna',
      reducedMotion: 'Systemowe ograniczenie animacji ma pierwszeństwo.',
      presets: 'Ustawienia wstępne: {label}',
      blurHint: 'Liczba całkowita, 0 lub więcej.',
      writeHoldHint: 'Pełne sekundy, od 0 do 3600. 0 oznacza brak wstrzymania: każde echo jest uwzględniane.',
      confirmPanel: 'Wyświetlane przez panel potwierdzenia Liquid.',
    },
    picker: {
      search: 'Szukaj',
      searchIcons: 'Szukaj ikon',
      icons: 'Ikony',
      mdiIcons: 'Nazwy ikon mdi',
      noMatch: 'Brak wyników',
      narrow: 'Wpisz, aby zawęzić listę',
      clear: 'Wyczyść',
      remove: 'Usuń {label}',
      removeHint: 'Wybierz wartość, aby ją usunąć',
      removed: 'Usunięto {label}',
      unknownIcon: 'Nieznana ikona, używana jest domyślna',
      pathRefused: 'Ta ścieżka się nie otworzy: użyj ścieżki w tym Home Assistancie',
      labelIds: 'Identyfikatory etykiet, oddzielone przecinkami',
    },
    yaml: {
      invalid: 'Nieprawidłowy YAML w wierszu {line}, więc nie zapisano.',
      tooLong: 'Więcej niż {max} znaków, więc nie zapisano.',
      notAllowed: 'Niedozwolone w wierszu {line}: kotwice, aliasy, tagi, więcej niż jeden dokument i klucze zastrzeżone.',
    },
    number: {
      decrease: 'Zmniejsz: {name}',
      increase: 'Zwiększ: {name}',
    },
    choice: {
      list: 'Opcje: {name}',
    },
  },
};

/** The core layer: every language, keys under `core.`. Always the first layer of a createI18n result. */
export const CORE_LAYER: I18nLayer = Object.fromEntries(LANGUAGES.map((l) => [l, flatten(CORE[l], 'core.')]));

// ---- Languages -----------------------------------------------------------------

/** The language tag Home Assistant reports for this user, as written. */
export function rawLanguage(hass: I18nHass): string {
  const l = hass?.locale?.language || hass?.language;
  return typeof l === 'string' && l ? l : 'en';
}

/** The tag, else its base (nl-BE becomes nl), else en (pt-BR has no pt, so en), among the languages in `locales`. */
function pickLanguage(hass: I18nHass, locales: Record<string, unknown>): string {
  const tag = rawLanguage(hass).toLowerCase().replace(/_/g, '-');
  if (locales[tag]) return tag;
  const base = tag.split('-')[0];
  return locales[base] ? base : 'en';
}

/** The language of our strings among the shipped ones. */
export const resolveLanguage = (hass: I18nHass): string => pickLanguage(hass, CORE_LAYER);

function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (Object.hasOwn(vars, name) ? String(vars[name]) : m)) : text;
}

export interface I18n {
  /** The string for `key` in the user's language, then English, then the key itself. {name} placeholders are filled from vars. */
  t(hass: I18nHass, key: string, vars?: Vars): string;
  /** The merged strings per language (core, then each layer; later wins). Mutable, like Liquid Climate's LOCALES. */
  locales: Record<string, Record<string, string>>;
  resolveLanguage(hass: I18nHass): string;
}

/**
 * Merge string layers into one `t`. Order of precedence, lowest first: core (prepended here, `core.*`
 * keys), then the layers as given. Liquid Home passes [product, ...cards], so product wins over core
 * and a card wins over product; layers have their own key prefixes, so a clash is a deliberate override.
 * Merging is per language, so a layer that lacks a language leaves the earlier layers' strings in place,
 * and a key found in no layer of the user's language comes from English.
 */
export function createI18n(layers: I18nLayer[]): I18n {
  const locales: Record<string, Record<string, string>> = {};
  for (const layer of [CORE_LAYER, ...layers]) {
    for (const [lang, strings] of Object.entries(layer)) Object.assign((locales[lang] ??= {}), strings);
  }
  locales.en ??= {};
  return {
    locales,
    resolveLanguage: (hass) => pickLanguage(hass, locales),
    t: (hass, key, vars) => fill(locales[pickLanguage(hass, locales)][key] ?? locales.en[key] ?? key, vars),
  };
}

/** The core strings alone: for core components used without a product (and the default of LiquidSheetBase). */
export const { t: coreT } = createI18n([]);

// ---- Numbers -------------------------------------------------------------------

const formats = new Map<string, Intl.NumberFormat>();

/** The locale tag for Intl, following the user's number format setting when it names one. */
function numberLocale(hass: I18nHass): string | undefined {
  switch (hass?.locale?.number_format) {
    case 'comma_decimal':
      return 'en-US';
    case 'decimal_comma':
      return 'de';
    case 'space_comma':
      return 'fr';
    case 'none':
      return 'en-US';
    case 'system':
      return undefined;
    default:
      return rawLanguage(hass).replace(/_/g, '-');
  }
}

/** A number with a fixed count of decimals, in the user's number format. Never grouped, so 1000 stays 1000. */
export function num(hass: I18nHass, value: number, digits = 1): string {
  digits = Math.min(20, Math.max(0, Math.trunc(digits) || 0));
  const tag = numberLocale(hass);
  const key = `${tag}|${digits}`;
  let f = formats.get(key);
  if (!f) {
    const opts = { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false };
    try {
      f = new Intl.NumberFormat(tag, opts);
    } catch {
      f = new Intl.NumberFormat('en', opts);
    }
    formats.set(key, f);
  }
  return f.format(value);
}

/** Whole numbers stay whole, others get `digits` decimals. */
export const numAuto = (hass: I18nHass, value: number, digits: number): string => num(hass, value, Number.isInteger(value) ? 0 : digits);

// ---- Home Assistant's own translations -------------------------------------------

/** hass.localize, or an empty string when it is missing (tests, dev harness) or knows no such key. */
export function haLocalize(hass: I18nHass, key: string): string {
  try {
    const v = hass?.localize?.(key);
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}

/** First letter capitalised, underscores as spaces: the last resort for a value nobody translated. */
export function humanize(v: string): string {
  const s = v.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Home Assistant has no translation for a value when it answers nothing, the key it was asked for, the value itself, or the
 * value dressed up (capitalised: "stop" becomes "Stop"). None of these is an answer. A real formatting ("ECO") is kept.
 */
export const translated = (text: string | undefined, value: string, key?: string): text is string =>
  !!text && text !== key && text !== value && text !== humanize(value) && text !== value.charAt(0).toUpperCase() + value.slice(1);

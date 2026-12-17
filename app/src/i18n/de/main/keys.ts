// German texts of the settings page "Tastatur" and of the keys of the key map in
// tooltips; put into main.* of the catalogue (core.ts). English has to match this shape exactly (en/main/keys.ts is typed against it).
const texts = {
  keys: {
    // The tab of the settings dialog and where the page is, for the command search ("Einstellungen › Tastatur").
    tab: "Tastatur",
    // The page and its preset row as entries of the command search.
    pageName: "Tastaturbelegung",
    pageAlias: "Taste Tasten Tastenkürzel Kürzel Tastatur Belegung Tastenbelegung Tastenkombination Hotkey Shortcut",
    presetName: "Tastenvorlage",
    presetAlias: "Vorlage Fusion Taste Tasten Tastenkürzel Kürzel",
    // A key at the end of a tooltip ("Bohrung: … · Taste H").
    tipKey: "Taste {key}",
    // The bar above the list.
    preset: "Vorlage",
    presetStandard: "{product}",
    presetFusion: "Fusion-ähnlich",
    helpStandard: "Die eigene Belegung von {product}: nur die Tasten, die es schon gab. Alles andere ist frei und lässt sich belegen.",
    helpFusion: "Tasten wie in Autodesk Fusion für die Befehle, die {product} hat: zusätzlich H, Q, F, M und I in 3D. Eigene Änderungen bleiben erhalten.",
    brandNotice: "Autodesk Fusion ist eine Marke der Autodesk, Inc. {product} steht in keiner Verbindung zu Autodesk.",
    search: "Befehl oder Taste suchen",
    clearSearch: "Suche leeren",
    filter: "Filter",
    filterAll: "Alle",
    filterChanged: "Geändert",
    filterNone: "Ohne Taste",
    resetAll: "Alle zurücksetzen",
    resetAllNone: "Nichts geändert",
    resetAllOne: "1 eigene Änderung",
    resetAllMany: "{count} eigene Änderungen",
    confirmTitle: "Alle eigenen Tasten zurücksetzen?",
    confirmOne: "1 eigene Taste geht auf die Vorlage {preset} zurück. Die Vorlage bleibt gewählt. Das lässt sich nicht rückgängig machen.",
    confirmMany: "{count} eigene Tasten gehen auf die Vorlage {preset} zurück. Die Vorlage bleibt gewählt. Das lässt sich nicht rückgängig machen.",
    confirmButton: "Zurücksetzen",
    // The list.
    list: "Befehle und ihre Tasten",
    groupSelect: "Auswahl",
    groupSearch: "Suchen",
    groupFixed: "Feste Tasten (nicht umbelegbar)",
    scopeBody: "3D",
    scopeSketch: "Skizze",
    scopeGlobal: "Überall",
    scopeBodyTip: "Gilt in der 3D-Ansicht, solange keine Skizze offen ist",
    scopeSketchTip: "Gilt, solange eine Skizze offen ist",
    scopeGlobalTip: "Gilt überall: in der 3D-Ansicht und in einer offenen Skizze",
    scopeFixed: "fest",
    changed: "geändert",
    noKey: "keine Taste",
    keyButton: "Taste für {name} ändern, jetzt {key}",
    keyButtonNone: "Taste für {name} festlegen, jetzt keine",
    recording: "Taste drücken …",
    recordingHint: "Esc bricht ab",
    recordingLabel: "Nimmt die nächste Taste für {name} auf. Esc bricht ab.",
    reset: "{name} auf die Vorlage zurücksetzen",
    resetTip: "Auf die Vorlage zurücksetzen: {key}",
    resetNone: "Entspricht der Vorlage",
    // The conflict below a row: never a silent overwrite.
    conflictOne: "Die Taste {key} hat schon „{other}“ ({scope}). An einer Stelle kann eine Taste nur einen Befehl starten.",
    conflictMany: "Die Taste {key} haben schon {others}. An einer Stelle kann eine Taste nur einen Befehl starten.",
    take: "Taste wegnehmen",
    takeTip: "„{other}“ hat danach keine Taste",
    takeTipMany: "Die anderen Befehle haben danach keine Taste",
    swap: "Tauschen",
    swapTip: "„{other}“ bekommt {key}",
    // A key that cannot be given: the line above the list says why; the recording goes on.
    rejected: "{key} geht nicht: {reason} Die Aufnahme läuft weiter: drück eine andere Taste oder Esc.",
    unsupported: "Diese Taste lässt sich nicht belegen. Die Aufnahme läuft weiter: drück eine andere Taste oder Esc.",
    dropped: "Diese Tasten der Vorlage bleiben frei, weil eine eigene Änderung oder die Maus sie belegt: {list}.",
    reserved: {
      space: "Die Leertaste wiederholt immer die letzte Aktion; keine andere Funktion darf sie belegen.",
      digits: "Die Ziffern 0 bis 9 springen zu gespeicherten Ansichten.",
      ctrlDigits: "Strg + Ziffer speichert die aktuelle Ansicht auf dieser Ziffer.",
      ctrl: "Die Strg-Kürzel für Datei, Rückgängig, Kopieren und Einfügen bleiben fest.",
      escape: "Esc bricht überall ab.",
      enter: "Enter bestätigt Eingaben und beendet Linienzüge.",
      tab: "Tab springt zum nächsten Feld.",
      delete: "Entf und die Rücktaste löschen die Auswahl.",
      rename: "F2 benennt im Baum und in der Zeitleiste um.",
      alt: "Alt gehört zur Maus (Alt + Ziehen dreht die Ansicht), AltGr gehalten zeigt die Durchsicht.",
      mouse: "Diese Taste gehört zur Maus: Gehalten bewegt sie mit einer Maustaste die Ansicht (Einstellungen › Navigation).",
    },
    provisional: "Die Ziffern und die Strg-Kürzel bleiben fest.",
    empty: "Keine Treffer. Suche oder Filter ändern.",
    fixedName: "{name}, feste Taste {key}: {reason}",
    commands: {
      nextTool: "Auswahlart wechseln",
      filters: "Auswahlfilter öffnen",
      through: "„Durch auswählen“ umschalten",
      brushSmaller: "Pinsel kleiner",
      brushBigger: "Pinsel größer",
      search: "Befehl suchen",
    },
    fixed: {
      repeat: "Letzte Aktion wiederholen",
      views: "Gespeicherte Ansicht aufrufen",
      viewsKeys: "0–9",
      saveView: "Aktuelle Ansicht speichern",
      saveViewKeys: "Strg+0–9",
      copy: "Kopieren",
      paste: "Einfügen",
      group: "Schritte in der Zeitleiste gruppieren",
      escape: "Abbrechen, Auswahl aufheben, Fenster schließen",
      enter: "Eingabe bestätigen, Linienzug beenden",
      tab: "Zum nächsten Feld",
      delete: "Auswahl löschen",
      rename: "Umbenennen im Baum und in der Zeitleiste",
      seeThrough: "Durchsicht, solange die Taste gehalten wird",
      seeThroughKeys: "AltGr",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    keys: typeof texts;
  }
}

export default texts;

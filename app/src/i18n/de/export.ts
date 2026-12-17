// German texts of the command "Exportieren" (steps.export.*): the dialog with one format list for every format, the choice of bodies and components,
// the options of the chosen format and the failures of writing. English has to match this shape exactly (en/export.ts is typed against it).

const exportTexts = {
  title: "Exportieren",
  menu: "Exportieren…",
  // The native save dialog.
  saveDialogTitle: "Exportieren: Speicherort wählen",
  // Format list.
  formatHeading: "Format",
  formats: {
    "3mf": {
      name: "3MF",
      description: "Dreiecksnetz mit Namen, Farben und Komponenten, für den 3D-Druck.",
      fileKind: "3D-Druck",
      filterName: "3MF-Dateien",
    },
    stl: {
      name: "STL",
      description: "Dreiecksnetz ohne Farben, liest jedes Druckprogramm.",
      fileKind: "Netz",
      filterName: "STL-Dateien",
    },
    obj: {
      name: "OBJ",
      description: "Dreiecksnetz mit einem Objekt je Körper, für Grafikprogramme.",
      fileKind: "Netz",
      filterName: "OBJ-Dateien",
    },
    step: {
      name: "STEP",
      description: "Exakte Körper mit Namen, Farben und Komponenten, für andere CAD-Programme.",
      fileKind: "CAD",
      filterName: "STEP-Dateien",
    },
    iges: {
      name: "IGES",
      description: "Exakte Flächen für ältere CAD-Programme.",
      fileKind: "CAD",
      filterName: "IGES-Dateien",
    },
    dxf: {
      name: "DXF (Skizze)",
      description: "Die Kurven einer Skizze, für Laser- und Fräsprogramme.",
      fileKind: "Skizze",
      filterName: "DXF-Dateien",
    },
    "bom-csv": {
      name: "Stückliste (CSV)",
      description: "Tabelle mit Material und Masse, öffnet in Excel und Co.",
      // The part of the suggested file name after the name of the part ("Gehaeuse-Stueckliste.csv"): plain letters, no umlauts.
      fileKind: "Stueckliste",
      filterName: "CSV-Dateien",
    },
  },
  // Bodies and components.
  bodiesHeading: "Körper und Komponenten",
  all: "Alle",
  none: "Keine",
  hidden: "ausgeblendet",
  componentCount: "{selected} von {total}",
  componentLabel: "Komponente {name}",
  bodyLabel: "Körper {name}",
  selected: "{selected} von {total} Körpern gewählt",
  noneSelected: "Wähle mindestens einen Körper, sonst gibt es nichts zu exportieren.",
  noBodies: "Es gibt noch keine Körper, die sich exportieren lassen.",
  // The sketch choice of DXF, in the place of the bodies.
  sketchHeading: "Skizze",
  noSketches: "Es gibt noch keine gelöste Skizze, die sich exportieren lässt.",
  // Options.
  optionsHeading: "Optionen für {format}",
  csv: {
    separator: "Trennzeichen",
    separatorAria: "Trennzeichen der Spalten",
    semicolon: "Semikolon ;",
    comma: "Komma ,",
    tab: "Tabulator",
    bom: "UTF-8 mit Kennung, damit Excel Umlaute erkennt",
  },
  mesh: {
    quality: "Netzqualität",
    qualityAria: "Wie fein gekrümmte Flächen in Dreiecke geteilt werden",
    coarse: "Grob",
    normal: "Normal",
    fine: "Fein",
    // The deviation of each preset, shown under the choice.
    coarseHint: "Abweichung höchstens 0,1 mm und 20°: kleine Datei, sichtbare Facetten.",
    normalHint: "Abweichung höchstens 0,02 mm und 10°: genug für den 3D-Druck.",
    fineHint: "Abweichung höchstens 0,005 mm und 5°: große Datei, glatte Rundungen.",
    unit: "Einheit: Millimeter",
  },
  cad: {
    note: "Einheit: Millimeter. Namen, Farben und Komponenten der Körper werden mitgeschrieben; Netzkörper haben keine exakten Flächen und werden ausgelassen.",
    noteIges: "Einheit: Millimeter. Namen und Farben der Körper werden mitgeschrieben; Netzkörper haben keine exakten Flächen und werden ausgelassen.",
  },
  dxf: {
    note: "Einheit: Millimeter. Linien, Kreise und Bögen exakt, andere Kurven als Polylinien (Abweichung höchstens 0,01 mm). Hilfsgeometrie liegt auf dem Layer CONSTRUCTION.",
  },
  suggestedName: "Vorschlag für den Dateinamen:",
  // Buttons and state.
  run: "Exportieren…",
  waiting: "Der Speichern-Dialog des Systems ist offen. Wähle dort den Ort für die Datei.",
  saved: "Gespeichert: {name}",
  savedSkipped: "Gespeichert: {name}. {count} Netzkörper ausgelassen (ohne exakte Flächen).",
  savedSkippedOne: "Gespeichert: {name}. {count} Netzkörper ausgelassen (ohne exakte Flächen).",
  // Failures: the headline names the file, the text says what it means; e001 to e005 are the failures of writing, e006 is a failure before anything was written.
  error: {
    fileLabel: "Datei",
    systemLabel: "Systemmeldung",
    messageLabel: "Meldung",
    engineLabel: "Rechenkern",
    e001: {
      headline: "{name} konnte nicht exportiert werden: Kein Speicherplatz",
      text: "Auf dem Ziellaufwerk ist nicht genug Platz frei. Es wurde nichts geschrieben. Schaffe Platz oder wähle beim Exportieren ein anderes Laufwerk.",
    },
    e002: {
      headline: "{name} konnte nicht exportiert werden: Keine Schreibrechte",
      text: "Du darfst an dieser Stelle nicht schreiben (die Datei, der Ordner oder das Laufwerk ist schreibgeschützt). Es wurde nichts geschrieben. Wähle beim Exportieren einen anderen Ort.",
    },
    e003: {
      headline: "{name} konnte nicht exportiert werden: Dateiname oder Pfad ungültig",
      text: "Der Dateiname oder der Pfad ist ungültig oder zu lang, oder der Ordner existiert nicht mehr. Es wurde nichts geschrieben. Wähle beim Exportieren einen anderen Namen oder Ort.",
    },
    e004: {
      headline: "{name} konnte nicht exportiert werden: Datei in Benutzung",
      text: "Ein anderes Programm hat die Datei geöffnet oder gesperrt, auch nach mehreren Versuchen. Schließe das andere Programm und exportiere erneut.",
    },
    e005: {
      headline: "{name} konnte nicht exportiert werden",
      text: "Das System hat das Schreiben abgelehnt. Versuche es erneut oder wähle einen anderen Ort.",
    },
    e006: {
      headline: "Der Export konnte nicht vorbereitet werden",
      text: "Die Datei konnte nicht erzeugt oder übergeben werden. Es wurde nichts geschrieben. Versuche es noch einmal; hilft das nicht, starte {product} neu und melde den Fehler.",
      tooLarge: "Die Datei wäre größer als erlaubt: {size}, erlaubt sind {max}.",
    },
    // e007: the engine built no file; one text per cause.
    e007: {
      headline: "Die Datei konnte nicht erzeugt werden",
      no_engine: "Der Rechenkern läuft gerade nicht, deshalb kann keine Geometriedatei entstehen. Es wurde nichts geschrieben. Warte, bis er wieder bereit ist, und versuche es erneut.",
      only_meshes: "Die gewählten Körper sind alle Netzkörper. STEP und IGES brauchen exakte Flächen, die ein Netz nicht hat. Es wurde nichts geschrieben. Wähle 3MF, STL oder OBJ oder nimm einen exakten Körper dazu.",
      model_changed: "Das Modell hat sich geändert, während die Datei entstand. Es wurde nichts geschrieben, damit die Datei nicht einen älteren Stand zeigt. Versuche es erneut.",
      sketch_failed: "Die Skizze ist im Modell gerade nicht gelöst oder nicht mehr vorhanden. Es wurde nichts geschrieben. Behebe den Fehler der Skizze im Zeitstrahl und versuche es erneut.",
      other: "Der Rechenkern konnte die Datei nicht schreiben. Es wurde nichts geschrieben. Versuche es erneut; hilft das nicht, kopiere die Details und melde den Fehler.",
    },
  },
} as const;

export default exportTexts;

declare module "../types.ts" {
  interface StepMessages {
    export: typeof exportTexts;
  }
}

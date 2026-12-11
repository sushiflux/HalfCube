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
  suggestedName: "Vorschlag für den Dateinamen:",
  // Buttons and state.
  run: "Exportieren…",
  waiting: "Der Speichern-Dialog des Systems ist offen. Wähle dort den Ort für die Datei.",
  saved: "Gespeichert: {name}",
  // Failures: the headline names the file, the text says what it means; e001 to e005 are the failures of writing, e006 is a failure before anything was written.
  error: {
    fileLabel: "Datei",
    systemLabel: "Systemmeldung",
    messageLabel: "Meldung",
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
  },
} as const;

export default exportTexts;

declare module "../types.ts" {
  interface StepMessages {
    export: typeof exportTexts;
  }
}

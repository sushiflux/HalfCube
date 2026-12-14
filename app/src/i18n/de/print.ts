// German texts of "3D drucken" (steps.print.*): the button in the tab row with its menu, the dialogs (which slicer, none found, bodies and
// quality), the notice after sending, the failures and the settings page "Drucken". English has to match this shape exactly (en/print.ts is
// typed against it). The names of the slicers are product names and stay as they are.

const printTexts = {
  title: "3D drucken",
  // The button in the tab row and its arrow.
  button: "3D drucken",
  buttonTip: "Die Körper als 3MF-Datei im Slicer öffnen",
  unavailableDesktop: "Drucken gibt es nur im Desktop-Programm.",
  unavailableBodies: "Es gibt noch keinen Körper, der sich drucken lässt.",
  buttonTipChosen: "In {slicer} öffnen",
  arrowAria: "Weitere Möglichkeiten zum Drucken",
  // The arrow menu.
  menuAria: "3D drucken",
  openIn: "Öffnen in",
  lastUsed: "zuletzt benutzt",
  menuNothing: "Kein Slicer gefunden",
  menuOther: "Anderes Programm wählen…",
  menuOptions: "Körper und Qualität…",
  menuSettings: "Einstellungen…",
  // The File menu entry.
  fileMenu: "3D drucken…",
  // The first click: which slicer.
  first: {
    title: "Welcher Slicer?",
    intro: "{product} hat diese Programme auf deinem PC gefunden. In dem, das du wählst, öffnet „3D drucken“ ab jetzt die Datei.",
    hint: "Das merkt sich {product}. Du kannst es später unter Einstellungen → Drucken ändern.",
    other: "Anderes Programm wählen…",
    open: "In {slicer} öffnen",
  },
  // No slicer found.
  none: {
    title: "Kein Slicer gefunden",
    found: "{product} hat weder Bambu Studio noch OrcaSlicer noch PrusaSlicer auf diesem PC gefunden.",
    notLooked: "Auf diesem System sucht {product} noch nicht selbst nach Slicern.",
    text: "Du kannst ein anderes Programm wählen (es bekommt die 3MF-Datei als Aufruf-Parameter) oder die Datei nur speichern und selbst öffnen.",
    save: "3MF speichern…",
    pick: "Programm wählen…",
  },
  // The short dialog of the arrow: bodies and mesh quality for the next print.
  options: {
    title: "Körper und Qualität",
    intro: "Gilt für den nächsten Druck. Geöffnet wird in {slicer}.",
    change: "Ändern",
    bodies: "Körper",
    all: "Alle",
    none: "Keine",
    hidden: "ausgeblendet",
    noColour: "ohne Farbe",
    selected: "{selected} von {total} Körpern gewählt · ausgeblendete sind abgewählt",
    noneSelected: "Wähle mindestens einen Körper, sonst gibt es nichts zu drucken.",
    quality: "Netzqualität",
    colours: "Die Farben der Körper gehen in der Datei mit.",
    open: "In {slicer} öffnen",
  },
  // The notice after the file went to the slicer.
  sent: {
    headline: "{file} an {slicer} übergeben",
    summary: "{selected} von {total} Körpern · Netzqualität {quality}",
    hiddenOne: "{names} ist ausgeblendet und fehlt.",
    hiddenMany: "{names} sind ausgeblendet und fehlen.",
    bambu: "Bambu Studio fragt beim Öffnen, welches Filament zu welcher Farbe gehört.",
    options: "Körper und Qualität…",
    show: "Datei im Ordner zeigen",
    close: "Schließen",
  },
  // A note that is no failure (a picked file that is no program, a file manager that did not open).
  note: {
    notProgram: "Die gewählte Datei ist kein Programm, das {product} starten kann: {path}",
    revealFailed: "Der Ordner konnte nicht geöffnet werden: {message}",
    busy: "Die Datei ist schon unterwegs zum Slicer. Warte einen Moment.",
  },
  // The system's file dialog for another program.
  pickTitle: "Programm zum Öffnen der 3MF-Datei wählen",
  pickFilter: "Programme",
  // Failures: e001 to e005 writing into the cache folder, e006 the start of the slicer, e007 building the file, e008 emptying the cache folder.
  error: {
    fileLabel: "Datei",
    programLabel: "Programm",
    systemLabel: "Systemmeldung",
    messageLabel: "Meldung",
    e001: {
      headline: "{name} konnte nicht für den Slicer geschrieben werden: Kein Speicherplatz",
      text: "Auf dem Laufwerk mit dem Zwischenspeicher ist nicht genug Platz frei. Der Slicer wurde nicht gestartet. Schaffe Platz und versuche es erneut.",
    },
    e002: {
      headline: "{name} konnte nicht für den Slicer geschrieben werden: Keine Schreibrechte",
      text: "{product} darf in seinen Zwischenspeicher nicht schreiben. Der Slicer wurde nicht gestartet. Prüfe die Rechte des Ordners (Einstellungen → Drucken zeigt ihn) und versuche es erneut.",
    },
    e003: {
      headline: "{name} konnte nicht für den Slicer geschrieben werden: Pfad ungültig",
      text: "Der Ordner des Zwischenspeichers lässt sich nicht anlegen, oder der Pfad ist zu lang. Der Slicer wurde nicht gestartet. Versuche es erneut; hilft das nicht, kopiere die Details und melde den Fehler.",
    },
    e004: {
      headline: "{name} konnte nicht für den Slicer geschrieben werden: Datei in Benutzung",
      text: "Ein anderes Programm hat die Datei vom letzten Druck noch geöffnet, wahrscheinlich der Slicer. Schließe sie dort und versuche es erneut.",
    },
    e005: {
      headline: "{name} konnte nicht für den Slicer geschrieben werden",
      text: "Das System hat das Schreiben in den Zwischenspeicher abgelehnt. Der Slicer wurde nicht gestartet. Versuche es erneut.",
    },
    e006: {
      headline: "{slicer} konnte nicht gestartet werden",
      text: "Das Programm wurde nicht gefunden oder das System hat den Start abgelehnt. Die 3MF-Datei ist trotzdem fertig und liegt im Zwischenspeicher; du kannst sie von Hand im Slicer öffnen oder einen anderen Slicer wählen.",
    },
    e007: {
      headline: "Die Datei für den Slicer konnte nicht erzeugt werden",
      text: "Der Rechenkern hat keine 3MF-Datei gebaut, oder sie wäre zu groß. Es wurde nichts geschrieben und kein Slicer gestartet. Versuche es erneut; hilft das nicht, kopiere die Details und melde den Fehler.",
      tooLarge: "Die Datei wäre größer als erlaubt: {size}, erlaubt sind {max}.",
    },
    e008: {
      headline: "Der Zwischenspeicher konnte nicht ganz geleert werden",
      text: "Mindestens eine Datei ist noch in Benutzung oder geschützt, wahrscheinlich ist sie im Slicer geöffnet. Schließe sie dort und leere den Zwischenspeicher erneut.",
    },
    showFile: "Datei im Ordner zeigen",
    otherSlicer: "Anderen Slicer wählen…",
  },
  // The settings page "Drucken".
  settings: {
    tab: "Drucken",
    slicer: "Slicer",
    slicerHelp: "Hier startet „3D drucken“ die Datei. Fehlt ein Programm in der Liste, wähle seine .exe-Datei.",
    slicerAria: "Programm, in dem „3D drucken“ die Datei öffnet",
    nothing: "Kein Slicer gefunden.",
    notLooked: "Auf diesem System sucht {product} noch nicht selbst nach Slicern; wähle das Programm selbst.",
    other: "Anderes Programm wählen…",
    rescan: "Erneut suchen",
    quality: "Netzqualität",
    cache: "Zwischenspeicher",
    cacheHelp: "Hier liegen die 3MF-Dateien für den Slicer, eine je Dokument. Dateien, die älter als 30 Tage sind, löscht {product} beim Start.",
    openFolder: "Ordner öffnen",
    clear: "Leeren",
    cleared: "{count} Dateien gelöscht.",
    clearedOne: "1 Datei gelöscht.",
    clearedNone: "Der Zwischenspeicher war schon leer.",
    loading: "Suche nach Slicern …",
  },
} as const;

export default printTexts;

declare module "../types.ts" {
  interface StepMessages {
    print: typeof printTexts;
  }
}

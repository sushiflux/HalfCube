// German texts of the window "Video ausgeben" of the animation workspace (steps.video.*) and of what can go wrong while the pictures are made (codes HC-VIDEO-009 to
// -014; screens/main/animation/video-failure.ts). English has to match this shape exactly (en/video.ts is typed against it).

const videoTexts = {
  button: "Video ausgeben",
  buttonTip: "Die Animation als Video speichern",
  unavailableDesktop: "Videos gibt es nur im Desktop-Programm.",
  unavailableView: "Die 3D-Ansicht startet noch.",
  unavailableEmpty: "In der Animation bewegt sich noch nichts.",
  title: "Video ausgeben",
  size: "Größe",
  rate: "Bilder je Sekunde",
  rateHint: "Bei {size} gehen nur 30 Bilder je Sekunde. Mehr spielt Windows nicht sicher ab.",
  content: "Inhalt",
  contentThis: "Diese Animation",
  contentAll: "Alle nacheinander",
  thisEmpty: "In dieser Animation bewegt sich noch nichts.",
  onlyOne: "Es gibt keine zweite Animation, in der sich etwas bewegt.",
  fileSize: "Dateigröße",
  fileSizeAbout: "etwa {size}",
  start: "Video ausgeben",
  saveTitle: "Video speichern",
  filterName: "MP4-Video",
  preparing: "Wird vorbereitet",
  percent: "{percent} %",
  remainingSeconds: "noch etwa {count} s",
  remainingMinutes: "noch etwa {count} min",
  again: "Die Grafikkarte konnte das Video nicht schreiben. Es beginnt noch einmal ohne sie, das dauert etwas länger.",
  stopped: "Abgebrochen. Es wurde kein Video gespeichert.",
  stopTitle: "Video abbrechen?",
  stopText: "Das angefangene Video wird entfernt. Eine ältere Datei mit diesem Namen bleibt unverändert.",
  stopConfirm: "Video abbrechen",
  stopKeep: "Weitermachen",
  saved: "Video gespeichert",
  savedAs: "{name}, {size}",
  reveal: "Im Ordner zeigen",
  revealFailed: "Der Ordner konnte nicht geöffnet werden: {message}",
  close: "Schließen",
  retry: "Noch einmal",
  error: {
    fileLabel: "Datei",
    systemLabel: "Meldung",
    e009: {
      headline: "{name} wurde nicht ausgegeben: Diese Einstellung geht nicht",
      text: "Größe, Bilder je Sekunde oder Länge passen nicht zusammen. Es wurde nichts gespeichert. Wähle eine andere Größe oder gib die Animationen einzeln aus.",
    },
    e010: {
      headline: "{name} wurde nicht ausgegeben: Kein H.264-Kodierer",
      text: "Dieser Computer kann in dieser Größe kein H.264-Video schreiben, weder mit der Grafikkarte noch ohne sie. Es wurde nichts gespeichert. Wähle eine kleinere Größe oder 30 Bilder je Sekunde.",
    },
    e011: {
      headline: "{name} wurde nicht fertig: Der Kodierer ist ausgefallen",
      text: "Das Video ließ sich nicht schreiben, weder mit der Grafikkarte noch ohne sie. Das angefangene Video wurde entfernt, eine ältere Datei mit diesem Namen ist unverändert. Wähle eine kleinere Größe oder versuche es noch einmal; hilft das nicht, melde den Fehler.",
    },
    e012: {
      headline: "{name} wurde nicht fertig: Ein Bild ließ sich nicht zeichnen",
      text: "Die 3D-Ansicht für das Video hat einen Fehler gemeldet, oft fehlt der Grafikkarte Speicher. Das angefangene Video wurde entfernt, eine ältere Datei mit diesem Namen ist unverändert. Schließe andere Programme, die 3D zeigen, oder wähle eine kleinere Größe.",
    },
    e013: {
      headline: "{name} wurde nicht fertig: Die Grafikkarte war kurz weg",
      text: "Das System hat die Grafikkarte zurückgesetzt, zum Beispiel wegen eines neuen Treibers oder wegen Überlastung. Das angefangene Video wurde entfernt, eine ältere Datei mit diesem Namen ist unverändert. Dein Dokument ist nicht betroffen. Gib das Video noch einmal aus.",
    },
    e014: {
      headline: "{name} wurde nicht ausgegeben: Eine Bewegung ließ sich nicht berechnen",
      text: "Der Rechenkern von {product} hat nicht geantwortet, als er verbundene Teile bewegen sollte. Es wurde nichts gespeichert. Spiele die Animation einmal ab und gib das Video dann noch einmal aus.",
    },
  },
} as const;

export default videoTexts;

declare module "../types.ts" {
  interface StepMessages {
    video: typeof videoTexts;
  }
}

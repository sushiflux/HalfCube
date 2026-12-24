// German texts of a video file that could not be written (steps.videoFile.*, codes HC-VIDEO-001 to -008; app/src/files/video-failure.ts). English has
// to match this shape exactly (en/videoFile.ts is typed against it).

const videoFileTexts = {
  error: {
    fileLabel: "Datei",
    systemLabel: "Meldung",
    // Stands for the file name when none was chosen yet.
    unnamed: "Das Video",
    e001: {
      headline: "{name} konnte nicht gespeichert werden: Kein Speicherplatz",
      text: "Auf dem Ziellaufwerk ist nicht genug Platz frei, oder es nimmt keine so große Datei an. Das angefangene Video wurde entfernt, eine ältere Datei mit diesem Namen ist unverändert. Schaffe Platz oder wähle ein anderes Laufwerk.",
    },
    e002: {
      headline: "{name} konnte nicht gespeichert werden: Keine Schreibrechte",
      text: "Du darfst an dieser Stelle nicht schreiben (die Datei, der Ordner oder das Laufwerk ist schreibgeschützt). Es wurde nichts gespeichert. Wähle einen anderen Ort.",
    },
    e003: {
      headline: "{name} konnte nicht gespeichert werden: Dateiname oder Pfad ungültig",
      text: "Der Dateiname oder der Pfad ist ungültig oder zu lang, oder der Ordner existiert nicht mehr. Es wurde nichts gespeichert. Wähle einen anderen Namen oder Ort.",
    },
    e004: {
      headline: "{name} konnte nicht ersetzt werden: Datei in Benutzung",
      text: "Ein anderes Programm hat die ältere Datei mit diesem Namen geöffnet, wahrscheinlich spielt es sie gerade ab. Sie ist unverändert, das neue Video wurde nicht gespeichert. Schließe das andere Programm oder wähle einen anderen Namen und gib das Video noch einmal aus.",
    },
    e005: {
      headline: "{name} konnte nicht gespeichert werden",
      text: "Das System hat das Schreiben abgelehnt. Das angefangene Video wurde entfernt. Versuche es erneut oder wähle einen anderen Ort.",
    },
    e006: {
      headline: "{name} ist zu groß geworden",
      text: "Ein Video darf höchstens {max} groß sein. Es wurde nichts gespeichert. Wähle eine kleinere Bildgröße oder gib die Animationen einzeln aus.",
    },
    e007: {
      headline: "{name} konnte nicht geschrieben werden",
      text: "Das Video ließ sich nicht an das Programm übergeben, das die Datei schreibt. Es wurde nichts gespeichert. Versuche es noch einmal; hilft das nicht, starte {product} neu und melde den Fehler.",
    },
    e008: {
      headline: "{name} wurde nicht fertig",
      text: "Die Ausgabe wurde beendet, bevor das Video vollständig war. Das angefangene Video wurde entfernt, eine ältere Datei mit diesem Namen ist unverändert. Gib das Video noch einmal aus.",
    },
  },
} as const;

export default videoFileTexts;

declare module "../types.ts" {
  interface StepMessages {
    videoFile: typeof videoFileTexts;
  }
}

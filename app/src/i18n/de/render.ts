// German texts of the rendered pictures (steps.render.*): what can go wrong, codes HC-RENDER-001 to -012 (app/src/render/failure.ts). English has to match
// this shape exactly (en/render.ts is typed against it).

const renderTexts = {
  error: {
    pictureLabel: "Bildgröße",
    systemLabel: "Meldung",
    e001: {
      headline: "Der Teil zum Rendern konnte nicht gestartet werden",
      text: "Der Programmteil, der die Bilder rechnet, fehlt oder startet nicht. An deinem Projekt hat sich nichts geändert. Starte {product} neu; hilft das nicht, installiere es noch einmal über die vorhandene Version.",
    },
    e002: {
      headline: "Das Rendern ist unerwartet beendet worden",
      text: "Der Programmteil, der die Bilder rechnet, ist abgestürzt. Das Bild ist verloren, dein Projekt ist unverändert und du kannst weiterarbeiten. Versuche es noch einmal; passiert es wieder, melde den Fehler.",
    },
    e003: {
      headline: "Der Speicher reicht für dieses Bild nicht",
      text: "Mit einer kleineren Größe klappt es. Andere Programme zu schließen kann auch helfen. An deinem Projekt hat sich nichts geändert.",
    },
    e004: {
      headline: "Das Rendern hat nicht mehr geantwortet",
      text: "Der Programmteil, der die Bilder rechnet, hing fest und wurde beendet. Das Bild ist verloren, dein Projekt ist unverändert. Versuche es noch einmal.",
    },
    e005: {
      headline: "Das Modell ist zu groß zum Rendern",
      text: "Es hat zu viele Flächen oder Teile, oder die Ansicht ist zu weit entfernt. Blende Teile aus, die im Bild nicht zu sehen sind, oder gehe näher heran.",
    },
    e006: {
      headline: "Diese Bildgröße ist nicht möglich",
      text: "Das Bild hätte mehr Bildpunkte, als {product} rendern kann. Wähle eine kleinere Größe.",
    },
    e007: {
      headline: "Es gibt nichts zu rendern",
      text: "In der Ansicht ist kein Körper sichtbar. Blende mindestens einen Körper ein.",
    },
    e008: {
      headline: "Das Modell konnte nicht für das Bild vorbereitet werden",
      text: "Ein Körper ließ sich nicht fein genug für das Bild aufteilen, oder die Berechnung des Modells läuft gerade nicht. Warte, bis das Modell fertig berechnet ist, und versuche es noch einmal.",
    },
    e009: {
      headline: "Das Gerät zum Rendern hat einen Fehler gemeldet",
      text: "Es hat das Bild nicht zu Ende gerechnet. Dein Projekt ist unverändert. Versuche es noch einmal; hilft das nicht, melde den Fehler.",
    },
    e010: {
      headline: "Das Bild konnte nicht gerendert werden",
      text: "Beim Rendern ist ein Fehler aufgetreten, der nicht vorkommen darf. Dein Projekt ist unverändert. Versuche es noch einmal; hilft das nicht, melde den Fehler.",
    },
    e011: {
      headline: "Im Projekt ist kein Platz für weitere Bilder",
      text: "Die Bilder kämen auf {actual}, erlaubt sind {allowed}. Lösche Bilder, die du nicht mehr brauchst.",
      textFiles: "Alle Dateien im Projekt zusammen kämen auf {actual}, erlaubt sind {allowed}. Lösche gerenderte Bilder, importierte Teile, Netze oder Oberflächen, die du nicht mehr brauchst, oder rendere kleiner.",
    },
    e012: {
      headline: "Rendern geht nur im Programm",
      text: "In der Demo im Browser gibt es kein Rendern. Lade {product} herunter, um Bilder zu rendern.",
    },
    e013: {
      headline: "Das eigene Licht fehlt",
      text: "Das Rundum-Foto dieses Projekts ist nicht da oder lässt sich nicht lesen. Dein Modell ist unverändert. Lade es noch einmal oder wähle eine der Stimmungen, und rendere dann noch einmal.",
    },
  },
} as const;

export default renderTexts;

declare module "../types.ts" {
  interface StepMessages {
    render: typeof renderTexts;
  }
}

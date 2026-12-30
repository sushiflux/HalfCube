// German texts of a film out of calculated pictures that could not go on (steps.film.error.*, codes HC-FILM-001 to -014; app/src/film/failure.ts). English has
// to match this shape exactly (en/film.ts is typed against it).

const filmTexts = {
  error: {
    pictureLabel: "Bild",
    causeLabel: "Ursache",
    systemLabel: "Meldung",
    e001: {
      headline: "Zu wenig Speicherplatz für den Film",
      text: "Der Film ist angehalten. Alle fertigen Bilder sind noch da. Schaffe Platz auf dem Laufwerk und setze ihn dann fort.",
      textBefore: "Der Film braucht etwa {needed}, frei sind {free}. Es wurde nichts angefangen. Schaffe Platz, oder nimm eine kleinere Größe oder eine kürzere Dauer.",
    },
    e002: {
      headline: "Der Film konnte nicht auf dem PC gespeichert werden",
      text: "Das System hat das Lesen oder Schreiben abgelehnt. Fertige Bilder sind noch da. Versuche es noch einmal; vielleicht hält ein anderes Programm die Dateien fest, zum Beispiel ein Virenscanner.",
    },
    e003: {
      headline: "Das Modell ist zu groß für einen Film",
      text: "Es hat zu viele Flächen oder Teile, oder der Film hat zu viele Bilder. Blende Teile aus, die nicht zu sehen sein müssen, oder nimm eine kürzere Dauer.",
    },
    e004: {
      headline: "Dieser Film kann nicht weitergerechnet werden",
      text: "Seine Bilder kommen aus einer anderen Version von {product}. Die neuen Bilder sähen etwas anders aus als die fertigen, deshalb mischt {product} sie nicht. Du kannst den fertigen Teil als Video speichern oder den Film neu starten.",
    },
    e005: {
      headline: "Der Film ist beschädigt",
      text: "Gespeicherte Daten des Films sind nicht mehr lesbar, deshalb kann er nicht weitergerechnet werden. Zeigt er noch Bilder, kannst du diese als Video speichern. Starte den Film danach neu.",
    },
    e006: {
      headline: "Ein anderes Fenster von {product} rechnet an diesem Film",
      text: "Ein Film gehört immer nur zu einem Fenster. Mach dort weiter, oder schließe das andere Fenster.",
    },
    e007: {
      headline: "Diesen Film gibt es nicht mehr",
      text: "Er wurde inzwischen gelöscht, vielleicht in einem anderen Fenster von {product}.",
    },
    e008: {
      headline: "Der Film ist angehalten: Bild {picture} ließ sich nicht rechnen",
      text: "{product} hat es mehrmals versucht. Alle fertigen Bilder sind noch da. Setze den Film fort, um es noch einmal zu versuchen. Hilft das nicht, starte ihn mit einer kleineren Größe neu.",
    },
    e009: {
      headline: "Bild {picture} des Films ist nicht mehr lesbar",
      text: "Die Datei wurde verändert oder ist beschädigt. Setze den Film fort, dann rechnet {product} das Bild neu.",
    },
    e010: {
      headline: "Die Bewegung konnte nicht berechnet werden",
      text: "Für verbundene Teile kam keine Antwort. Es wurde nichts angefangen. Spiele die Animation einmal ab und starte den Film dann noch einmal.",
    },
    e011: {
      headline: "In dieser Animation bewegt sich nichts",
      text: "Wähle eine Animation mit mindestens einer Bewegung.",
    },
    e012: {
      headline: "Beim Film ist ein Fehler aufgetreten",
      text: "Das sollte nicht passieren. Dein Projekt ist unverändert, fertige Bilder sind noch da. Versuche es noch einmal; hilft das nicht, melde den Fehler.",
    },
    e013: {
      headline: "Filme gibt es nur im Programm",
      text: "Die Demo im Browser kann nicht rendern. Lade {product} herunter, um Filme zu machen.",
    },
    e014: {
      headline: "Ein Muster auf einer Oberfläche fehlt",
      text: "Das Bild des Musters war nicht mehr da. Es wurde nichts angefangen. Gib dem Teil die Oberfläche neu oder wähle eine andere und starte den Film dann noch einmal.",
    },
  },
};

export default filmTexts;

declare module "../types.ts" {
  interface StepMessages {
    film: typeof filmTexts;
  }
}

// German texts of the analysis kind "interference"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties, its list of pairs and the label in the view. English has to match
// this shape exactly (en/main/analysis-interference.ts is typed against it). The words say what the tool shows: where two bodies take up the same place.
const texts = {
  analysis: {
    kind: { interference: "Überlappung finden" },
    kindHint: { interference: "Zeigt, wo zwei Körper denselben Raum einnehmen, und wie groß die Stelle ist" },
    hint: {
      interference:
        "Zeigt, wo zwei Körper denselben Raum einnehmen, etwa ein Deckel, der 0,5 mm zu breit für seine Schachtel ist. Nur eine Prüfung: Nichts wird geschnitten oder verschoben.",
    },
    interference: {
      // The word an entry is named after: "Überlappung 1".
      entry: "Überlappung",
      // The label beside the overlap that is chosen in the view.
      chip: "Überlappung {volume} {unit}",
      // The pair of bodies in a row and in the label beside a touching place: "Deckel × Schachtel".
      pairName: "{a} × {b}",
      // The box around one overlap, along the axes of the model: every number names its axis.
      extent: "Ausdehnung X {x} · Y {y} · Z {z} {unit}",
      // The check was stopped (the notice "Die Engine rechnet" with its button). The button names itself main.analysis.recompute.
      stopped: "Die Prüfung wurde abgebrochen. „Neu berechnen“ startet sie noch einmal.",
      // More pairs could overlap than one check compares.
      limit: "Zu viele Körperpaare auf einmal: {found} Paare könnten sich überlappen, geprüft werden höchstens {allowed}. Wähle stattdessen einzelne Körper aus.",
      // The setting.
      showTouching: "Auch Körper zeigen, die sich nur berühren",
      // The list under the settings.
      listHeading: "Überlappungen",
      listCount: "{count} gefunden",
      explain: "Die Stelle ist in der Ansicht schraffiert, ihre Größe steht hier. Eine Überlappung ist nicht immer ein Fehler: Ein Presssitz soll sich zum Beispiel überlappen.",
      choose: "Zeigt diese Überlappung in der Ansicht",
      checking: "Wird geprüft …",
      none: "Keine Überlappung. Die geprüften Körper nehmen nirgends denselben Raum ein; Körper, die sich nur berühren, zählen nicht.",
      tooFew: "Zum Prüfen braucht es mindestens zwei Körper, die gebaut sind.",
      // The line under the list: how much was looked at.
      summary: "{checked} Körper geprüft · {candidates} Paare genauer verglichen",
      touchingHeading: "Berühren sich nur",
      touchingNote: "Eine gemeinsame Fläche oder Kante, aber kein gemeinsamer Raum.",
      failedHeading: "Nicht geprüft: Paare",
      failedNote: "Der Geometriekern kann diese beiden Körper nicht miteinander vergleichen. Ob sie sich überlappen, ist unbekannt.",
      skippedHeading: "Nicht geprüft: Körper",
      reasonMesh: "Netzkörper aus einer Datei: Ihm fehlen exakte Flächen, die sich schneiden ließen",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-interference": typeof texts;
  }
}

export default texts;

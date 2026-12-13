// German texts of the list of broken references (roadmap 3.2, Konzept E150): the button in the status bar, the dialog "Defekte Bezüge" and the way back; put into main.* of
// the catalogue (core.ts). English has to match this shape exactly (en/main/brokenReferences.ts is typed against it).
const texts = {
  brokenReferences: {
    // The status bar button, shown only while a step has a lost or ambiguous reference.
    statusOne: "1 defekter Bezug",
    status: "{count} defekte Bezüge",
    statusTip: "Alle defekten Bezüge anzeigen und neu wählen",
    title: "Defekte Bezüge",
    titleCount: "Defekte Bezüge ({count})",
    close: "Schließen",
    // The fixed sentence under the dialog's title: the program never chooses a replacement.
    never: "{product} wählt nie selbst einen Ersatz: Du zeigst in der Ansicht, was gemeint ist. Es gibt keine Vorbelegung nach Lage und kein Bild der alten Stelle.",
    tableLabel: "Schritte mit verlorenem oder mehrdeutigem Bezug",
    colStep: "Schritt",
    colReference: "Bezug",
    colState: "Zustand",
    colActions: "Aktionen",
    rowLabel: "{name}, {reference}, {state}",
    // What the step refers to.
    kind: {
      plane: "Skizzenebene",
      profile: "Profil",
      face: "Fläche",
      edge: "Kante",
      vertex: "Ecke",
      body: "Körper",
      reference: "Fläche, Kante oder Ecke",
    },
    state: {
      lost: "Bezug verloren",
      ambiguous: "Mehrdeutig",
      ended: "Körper beendet",
    },
    show: "Zeigen",
    showTip: "Den Schritt in der Zeitleiste wählen",
    open: "Schritt öffnen",
    openTip: "Den Schritt öffnen und den Bezug in seinem Dialog neu wählen",
    // The field with the whole sentence of the chosen row.
    sentenceHead: "{name} · {state}",
    sentenceNone: "Wähle eine Zeile, um den ganzen Satz zu lesen.",
    // Steps that only build on a broken step have nothing to choose themselves.
    followersOne: "Ein weiterer Schritt, „{step}“, baut nur auf „{cause}“ auf und hat keinen eigenen Bezug zu wählen; er kommt von selbst zurück, sobald „{cause}“ wieder berechnet wird.",
    followers: "{count} weitere Schritte ({steps}) bauen nur auf Schritten dieser Liste auf und haben keinen eigenen Bezug zu wählen; sie kommen von selbst zurück, sobald diese Schritte wieder berechnet werden.",
    firstFinding: "Die Engine meldet je Schritt den ersten Befund. Nach einer Reparatur kann derselbe Schritt noch einen weiteren Bezug nennen; er erscheint dann neu in der Liste.",
    allGood: "Alle Bezüge sind in Ordnung.",
    allGoodSub: "Kein Schritt hat einen verlorenen oder mehrdeutigen Bezug.",
    // Said in the status line when the step cannot start choosing now (a sketch is open, a step is running) or does not exist any more.
    gone: "Diesen Schritt gibt es nicht mehr, zum Beispiel weil du eine Änderung zurückgenommen hast.",
    // The control over the view after "Zeigen" and "Neu wählen".
    backLabel: "Zurück zu Defekte Bezüge",
    backContext: "{name}",
    backDismiss: "Zurück-Schaltfläche ausblenden",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    brokenReferences: typeof texts;
  }
}

export default texts;

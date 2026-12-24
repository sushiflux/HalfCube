// German texts of the tools of the animation workspace: the ready-made movements, the single movements for a view, a text and fading, the trail of a part and
// the animations in the browser tree; put into main.* of the catalogue (core.ts). English has to match this shape exactly.
const texts = {
  animationTools: {
    openClose: {
      label: "Auf und zu",
      tip: "Die gewählte Verbindung öffnet und schließt wieder",
      noJoints: "Auf und zu braucht eine bewegliche Verbindung. Lege sie in der Konstruktion mit „Verbinden“ an.",
      choose: "Klick zuerst das Teil an, das auf und zu gehen soll.",
      notMovable: "{name} hat keine bewegliche Verbindung.",
    },
    explode: { label: "Explosion", tip: "Die Teile fahren auseinander", nothing: "Hier ist nichts, das auseinanderfahren kann." },
    assemble: { label: "Zusammenbau", tip: "Die Teile fahren zusammen" },
    turntable: { label: "Drehteller", tip: "Die Kamera fährt einmal rundherum" },
    view: {
      label: "Ansicht",
      tip: "Die Kamera fährt zu einer gespeicherten Ansicht",
      menu: "Gespeicherte Ansichten",
      none: "Speichere zuerst eine Ansicht. Sie steht dann hier zur Wahl.",
      field: "Ansicht: {name}",
    },
    text: {
      label: "Text",
      tip: "Eine Zeile Text über der Ansicht",
      new: "Neuer Text",
      field: "Wortlaut des Textes",
      empty: "Ein Text braucht mindestens ein Zeichen.",
      quoted: "„{text}“",
    },
    fade: {
      label: "Ausblenden",
      tip: "Die gewählten Teile verschwinden oder erscheinen wieder",
      choose: "Klick zuerst das Teil an, das verschwinden soll.",
      field: "Ausblenden oder einblenden",
      out: "Ausblenden",
      in: "Einblenden",
    },
    added: "{name} eingefügt.",
    full: "Für eine weitere Bewegung ist in dieser Animation kein Platz mehr.",
    trail: {
      label: "Bewegungsspur",
      of: "Der Weg von {name}. Klick ein anderes Teil an, um seinen Weg zu sehen.",
      none: "Noch bewegt sich nichts, dessen Weg man zeigen könnte.",
    },
    tree: {
      node: "Animationen",
      nodeLabel: "Animationen ({count})",
      add: "Neue Animation",
      rowTip: "{name}: Doppelklick öffnet sie",
      lost: "Bei einer Bewegung fehlt, was sie bewegt",
      menu: "Animation",
      rename: "Umbenennen",
      duplicate: "Duplizieren",
      delete: "Löschen",
      renameAction: "{name} umbenennen",
      duplicateAction: "{name} duplizieren",
      deleteAction: "{name} löschen",
      renameLabel: "Neuer Name für {name}",
      duplicated: "„{name}“ angelegt.",
      deleted: "„{name}“ gelöscht.",
      deleteTitle: "„{name}“ löschen?",
      deleteText: "Die Animation wird mit allen Bewegungen entfernt, das Modell bleibt, wie es ist. Rückgängig holt sie zurück.",
      deleteConfirm: "Löschen",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    animationTools: typeof texts;
  }
}

export default texts;

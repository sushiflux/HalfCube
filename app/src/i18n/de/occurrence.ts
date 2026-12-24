// German texts of parts that are put in several times (steps.occurrence.*): the menu entries, the notes after one was put in, the rows of the browser tree, the
// badge over the view, the question before parts that are built together are moved, and why something cannot be done and what to do instead
// (screens/main/occurrence-text.ts). The words are "Teil", "gleich" and "eingesetzt". English has to match this shape exactly.
const occurrence = {
  // ---- why something cannot be done ----
  goneComponent: "Dieses Teil gibt es nicht mehr. Wähle ein anderes.",
  goneOccurrence: "Dieses Teil ist hier nicht mehr eingesetzt. Wähle ein anderes.",
  root: "Die oberste Komponente gibt es nur einmal. Wähle ein Teil darin.",
  notClosed: "„{name}“ ist über {steps} mit anderen Teilen zusammen gebaut. Ändere diese Schritte so, dass sie nur „{name}“ verwenden.",
  notClosedTogether: "„{name}“ ist über {steps} mit anderen Teilen zusammen gebaut. Leg {list} zuerst in eine gemeinsame Komponente.",
  placed: "„{name}“ ist schon ein eigenes Teil. Setz es einfach noch einmal ein.",
  notBackNone: "„{name}“ ist schon mit seiner Umgebung verbunden. Es ist nichts zu tun.",
  notBackMoved: "„{name}“ ist verschoben oder gedreht. Setz es zuerst an seine ursprüngliche Stelle zurück.",
  notBackMany: "„{name}“ ist {count}-mal eingesetzt. Lösche zuerst alle bis auf eines.",
  last: "„{name}“ ist nur noch einmal eingesetzt. Lösche stattdessen das ganze Teil.",
  circle: "„{name}“ kann nicht in sich selbst liegen. Wähle ein anderes Ziel.",
  tooDeep: "Komponenten lassen sich höchstens {max} Ebenen tief schachteln. Wähle ein Ziel weiter oben.",
  tooMany: "Ein Dokument hat Platz für höchstens {max} eingesetzte Teile und gezeigte Körper. Lösche zuerst Teile, die du nicht brauchst.",
  place: "An diese Stelle geht es nicht: Sie liegt zu weit weg, oder eine Zahl fehlt. Gib andere Werte ein.",
  bound: "„{name}“ ist ein eigenes Teil und lässt sich so nicht umordnen oder auflösen. Lösche alle gleichen Teile bis auf eines und verbinde es wieder mit seiner Umgebung.",
  onlyPlace: "„{name}“ ist nur einmal eingesetzt und damit schon unabhängig.",
  invalid: "Die Kopie ließ sich nicht anlegen. Das Dokument wurde nicht geändert.",
  otherSpaceOne: "{steps} würde dann mit Körpern aus einem anderen Teil rechnen, und das geht nicht. Nimm alles mit, was der Schritt braucht, oder ändere ihn zuerst.",
  otherSpaceMany: "{steps} würden dann mit Körpern aus einem anderen Teil rechnen, und das geht nicht. Nimm alles mit, was diese Schritte brauchen, oder ändere sie zuerst.",
  pasteOtherPart: "„{name}“ gehört zum Teil „{component}“. Aktiviere es und füge dort ein, oder kopiere das ganze Teil.",
  failedTitle: "Das Teil konnte nicht geändert werden",
  // ---- the menu ----
  menuSelectAll: "Alle {count} gleichen auswählen",
  menuMove: "Verschieben…",
  menuCopy: "Kopieren",
  menuPaste: "Einfügen",
  menuPasteEmpty: "Kopiere zuerst ein Teil.",
  menuIndependentCopy: "Unabhängige Kopie",
  menuMakeIndependent: "Unabhängig machen",
  menuHold: "Festhalten",
  menuRelease: "Lösen",
  menuPutBack: "Mit der Umgebung verbinden",
  menuLabel: "Menü des Teils {name}",
  keyCopy: "Strg C",
  keyPaste: "Strg V",
  searchWhere: "Teil",
  searchChoose: "Wähle zuerst ein Teil im Browser.",
  // ---- what happened ----
  copied: "„{name}“ kopiert · Strg+V setzt es am Zeiger ein",
  noteSame: "Änderungen gelten für alle {count}",
  noteCopy: "Eigene Kopie, Änderungen bleiben für sich",
  copyName: "{name} Kopie",
  madeIndependent: "„{name}“ ist jetzt unabhängig",
  held: "„{name}“ ist festgehalten",
  released: "„{name}“ ist gelöst",
  deleted: "„{name}“ gelöscht",
  hidden: "„{name}“ ausgeblendet",
  shown: "„{name}“ eingeblendet",
  hiddenAll: "{count} gleiche Teile ausgeblendet",
  shownAll: "{count} gleiche Teile eingeblendet",
  selectedAll: "{count} gleiche Teile ausgewählt",
  putBackDone: "„{name}“ ist wieder mit seiner Umgebung verbunden",
  partGone: "Das kopierte Teil „{name}“ gibt es nicht mehr. Es wurde nichts eingefügt.",
  sketchOpen: "In einer Skizze lassen sich keine Teile einsetzen. Beende zuerst die Skizze.",
  // ---- the browser tree ----
  times: "×{count}",
  groupLabel: "{name}, {count}-mal eingesetzt",
  groupTip: "{name} ist {count}-mal eingesetzt. Änderungen gelten für alle.",
  number: "Nr. {number}",
  chosenTip: "Dieses Teil ist gewählt",
  heldTip: "„{name}“ ist fest: lässt sich nicht bewegen",
  eyeMixed: "{count} von {total} sind zu sehen. Klick zeigt alle.",
  // ---- the badge over the view ----
  alsoOne: "Änderungen gelten auch für 1 weiteres",
  alsoMany: "Änderungen gelten auch für {count} weitere",
  alsoWhere: "Die anderen Stellen: {places}",
  alsoWhereMore: "Die anderen Stellen: {places} und {count} weitere",
  placeIn: "{place} in {around}",
  // ---- moving in the view ----
  turnLabel: "Drehung um die {axis}-Achse",
  statusOne: "Teil · {name}",
  statusMany: "{count} Teile",
  handlesLabel: "Pfeile und Ringe zum Verschieben und Drehen des Teils",
  // ---- moving what is built together ----
  togetherTitle: "Zusammen bewegen?",
  togetherText: "{list} sind zusammen gebaut und bewegen sich nur gemeinsam. Das hält sie zusammen:",
  togetherConfirm: "Zusammen bewegen",
  togetherMore: "und {count} weitere Schritte",
  togetherName: "{first} und {second}",
  togetherNameMany: "Zusammen gebaute Teile",
  togetherDone: "{list} bewegen sich ab jetzt gemeinsam",
  holdsJoin: "verbindet sich mit {list}",
  holdsCut: "schneidet in {list}",
  holdsIntersect: "behält nur, was es mit {list} gemeinsam hat",
  holdsOn: "liegt auf {list}",
  holdsUses: "baut auf {list} auf",
} as const;

export default occurrence;

declare module "../types.ts" {
  interface StepMessages {
    occurrence: typeof occurrence;
  }
}

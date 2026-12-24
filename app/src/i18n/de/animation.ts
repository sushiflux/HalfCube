// German texts of the animations (steps.animation.*): the lines of the status bar after an edit, why an edit was not possible, and the line of the window
// "Importieren" for a project whose animations stay behind. English has to match this shape exactly.
const animation = {
  /** The word a new animation is named with, followed by a number. */
  defaultName: "Animation",
  // ---- the status bar after an edit ----
  created: "„{name}“ angelegt. Strg+Z nimmt es zurück.",
  renamed: "Heißt jetzt „{name}“. Strg+Z nimmt es zurück.",
  duplicated: "„{name}“ ist die Kopie. Strg+Z nimmt es zurück.",
  deleted: "„{name}“ gelöscht. Strg+Z holt sie zurück.",
  startViewSet: "„{name}“ beginnt jetzt mit dieser Ansicht. Strg+Z nimmt es zurück.",
  moveAdded: "Bewegung hinzugefügt. Strg+Z nimmt es zurück.",
  moveChanged: "Bewegung geändert. Strg+Z nimmt es zurück.",
  moveDeleted: "Bewegung gelöscht. Strg+Z holt sie zurück.",
  moveRetargeted: "Die Bewegung hat ein neues Ziel. Strg+Z nimmt es zurück.",
  // ---- why it was not possible ----
  gone: "Das gibt es nicht mehr, zum Beispiel weil du eine Änderung zurückgenommen hast.",
  nameEmpty: "Gib einen Namen ein.",
  nameTooLong: "Der Name ist zu lang: höchstens {limit} Zeichen.",
  tooManyAnimations: "Mehr als {limit} Animationen gehen nicht. Lösch zuerst eine.",
  tooManyMoves: "Mehr als {limit} Bewegungen gehen in einer Animation nicht.",
  needsAngle: "Diese Bewegung dreht. Wähl eine Verbindung, die sich drehen lässt.",
  needsDistance: "Diese Bewegung schiebt. Wähl eine Verbindung, die sich schieben lässt.",
  noTarget: "Diese Bewegung hat kein Ziel zum Auswählen.",
  noCameraMove: "Hier bewegt sich die Ansicht nicht. Füg zuerst eine Ansicht oder einen Drehteller hinzu.",
  notPossible: "Das geht so nicht. Prüf Anfang, Dauer und Wert der Bewegung.",
  // ---- inserting a project ----
  stayBehind: "Animationen gehören zu ihrem Dokument und kommen nicht mit: {count}.",
};

declare module "../types.ts" {
  interface StepMessages {
    animation: typeof animation;
  }
}

export default animation;

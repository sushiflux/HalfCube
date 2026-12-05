// German texts of the command "Drücken/Ziehen" (steps.pressPull.*). It is no step kind of its own: the step it writes is an offset face
// step (its dialog words are steps.offsetFace.*, with the title titlePressPull); these are the words of the command itself (its default step name,
// its hint while it waits for a click, and what the status line says when it hands a target to another command). Its toolbar words are
// main.toolbar.pressPull*. English has to match this shape exactly (en/pressPull.ts is typed against it).

const pressPull = {
  stepName: "Drücken/Ziehen{n}",
  pickHint: "Wähle eine Fläche oder einen Skizzenbereich",
  pickHintKey: "Esc",
  noTarget: "Es gibt noch keinen Körper und keinen Skizzenbereich, der sich drücken oder ziehen lässt.",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Drücken/Ziehen bewegt Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche gehört zur Vorschau und hat noch keinen Namen. Warte, bis die Vorschau fertig ist.",
  filletOpened: "Diese Fläche ist eine Rundung aus „{step}“. Der Schritt ist geöffnet: ändere dort ihren Radius.",
  filletCorner: "Diese Fläche füllt eine Ecke aus „{step}“. Der Schritt ist geöffnet: ihre Form folgt den Radien der Kanten, die sich dort treffen.",
  filletNotOpened: "Diese Fläche ist eine Rundung aus „{step}“. Öffne den Schritt in der Zeitleiste, um ihren Radius zu ändern.",
  extrudeMissing: "Extrudieren lässt sich gerade nicht starten. Wähle den Skizzenbereich und starte Extrudieren selbst.",
} as const;

export default pressPull;

declare module "../types.ts" {
  interface StepMessages {
    pressPull: typeof pressPull;
  }
}

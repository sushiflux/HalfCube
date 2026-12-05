// German texts of the step kind "mirror" (steps.mirror.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/mirror.ts is typed against it).

const mirror = {
  title: "Spiegeln",
  toolLabel: "Spiegeln",
  toolTip: "Spiegeln: Körper oder das, was ein Schritt gemacht hat, an einer Ebene spiegeln",
  dialogLabel: "Spiegeln",
  close: "Fenster „Spiegeln“ schließen",
  stepName: "Spiegeln{n}",
  source: "Spiegeln von",
  sourceBodies: "Körper",
  sourceSteps: "Schritte",
  sourceTip: "Körper spiegelt die Körper, wie sie jetzt sind. Schritte spiegelt, was ein Schritt gemacht hat (etwa eine Bohrung oder eine Extrusion), und wendet es wieder an.",
  objects: "Objekte",
  objectsNoneBodies: "Kein Körper gewählt",
  objectsNoneSteps: "Kein Schritt gewählt",
  objectsTipBodies:
    "Körper in der Ansicht anklicken. Ist schon ein Körper gewählt und die Ebene fehlt, wählt ein Klick auf eine ebene Fläche die Ebene; mit Umschalt wählst du weitere Körper. Ein Klick auf einen gewählten Körper nimmt ihn wieder heraus.",
  objectsTipSteps:
    "Eine Fläche anklicken, die ein Schritt gemacht hat: Der Schritt wird gespiegelt. Ist schon ein Schritt gewählt und die Ebene fehlt, wählt ein Klick auf eine ebene Fläche die Ebene; mit Umschalt wählst du weitere Schritte. Ein zweiter Klick nimmt einen Schritt wieder heraus.",
  objectsLost: "Ein gewähltes Objekt gibt es an dieser Stelle der Zeitleiste nicht, weil sein Schritt fehlgeschlagen ist. Wähle die Objekte neu.",
  objectsUnsuitable:
    "Ein gewählter Schritt erzeugt keinen eigenen Körper, der sich spiegeln lässt (etwa eine Skizze, Konstruktionsgeometrie oder ein Schritt, der nur einen Körper ändert). Spiegle stattdessen den Körper.",
  plane: "Spiegelebene",
  planeNone: "Keine Ebene gewählt",
  planeTip: "Eine Ursprungsebene, eine Konstruktionsebene oder eine ebene Fläche in der Ansicht anklicken, oder unten eine Ursprungsebene wählen.",
  planeLost: "Die gewählte Ebene gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle sie neu.",
  planeAmbiguous: "Ein früherer Schritt hat die gewählte Fläche in Stücke zerlegt. Wähle die Ebene neu.",
  planeNotPlanar: "Die gewählte Fläche ist an dieser Stelle der Zeitleiste nicht eben und taugt nicht als Spiegelebene. Wähle eine ebene Fläche oder eine Ebene.",
  planeUnsuitable: "Der gewählte Bezug taugt an dieser Stelle der Zeitleiste nicht als Spiegelebene. Wähle eine andere ebene Fläche oder eine Ebene.",
  originPlane: "Ursprungsebene",
  hint: "Das Spiegelbild steht auf der anderen Seite der Ebene, gleich weit von ihr entfernt wie das Original.",
  pickHint: "Wähle, was gespiegelt werden soll, und die Ebene",
  pickHintKey: "Esc",
  objectNoStep: "Diese Fläche stammt von keinem Schritt, der sich spiegeln lässt.",
  planeWrongKind: "Das passt hier nicht. Wähle eine Ursprungsebene, eine Konstruktionsebene oder eine ebene Fläche.",
  faceNotFlat: "Diese Fläche ist nicht eben und kann keine Spiegelebene sein.",
  invalidNoObject: "Wähle zuerst, was gespiegelt werden soll.",
  invalidNoPlane: "Wähle zuerst die Spiegelebene.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Jedes Spiegelbild wird ein eigener, neuer Körper.",
  joinTip: "Das Spiegelbild wird mit einem Körper verbunden.",
  cutTip: "Die Spiegelbilder werden von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in den Spiegelbildern liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Spiegeln nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es kein Spiegelbild. Ändere die Objekte, die Ebene oder das Ergebnis.",
  commitFailedLead: "Das Spiegeln wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Spiegeln ist nicht möglich",
  noBody: "Zum Spiegeln braucht es mindestens einen Körper.",
} as const;

export default mirror;

declare module "../types.ts" {
  interface StepMessages {
    mirror: typeof mirror;
  }
}

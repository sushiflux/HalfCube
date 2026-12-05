// German texts of the step kind "scale" (steps.scale.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/scale.ts is typed against it).

const scale = {
  title: "Skalieren",
  toolLabel: "Skalieren",
  toolTip: "Skalieren: Körper um einen Punkt vergrößern oder verkleinern",
  dialogLabel: "Skalieren",
  close: "Fenster „Skalieren“ schließen",
  stepName: "Skalieren{n}",
  bodies: "Körper",
  bodiesNone: "Kein Körper gewählt",
  bodiesTip: "Weitere Körper anklicken fügt sie hinzu; ein Klick auf einen gewählten Körper nimmt ihn wieder heraus. Alle gewählten Körper werden um denselben Punkt skaliert und behalten ihre Namen.",
  bodiesLost: "Ein früherer Schritt, auf dem ein gewählter Körper beruht, hat nicht funktioniert. Behebe zuerst diesen Schritt oder wähle die Körper neu.",
  noBody: "Es gibt noch keinen Körper, der sich skalieren lässt.",
  bodyNotBefore: "Dieser Körper entsteht erst nach diesem Schritt. Skalieren nimmt Körper, die ein Schritt davor herstellt.",
  point: "Bezugspunkt",
  pointNone: "Kein Punkt gewählt",
  pointTip: "Dieser Punkt bleibt beim Skalieren an seinem Platz, alles andere wächst oder schrumpft von ihm aus. Eine Ecke, einen Konstruktionspunkt oder den Ursprung anklicken. Ohne Wahl gilt der Ursprung.",
  pointLost: "Der gewählte Bezugspunkt ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle ihn neu; ohne Wahl gilt der Ursprung.",
  pointAmbiguous: "Ein früherer Schritt hat den Bezugspunkt in Stücke zerlegt. Wähle ihn neu; ohne Wahl gilt der Ursprung.",
  pointUnsuitable: "Der gewählte Bezugspunkt taugt an dieser Stelle der Zeitleiste nicht als Mittelpunkt einer Skalierung. Wähle eine Ecke, einen Konstruktionspunkt oder den Ursprung.",
  pointWrongKind: "Das ist kein Punkt. Als Bezugspunkt taugen eine Ecke, ein Konstruktionspunkt, der Ursprung oder ein Skizzenpunkt.",
  pointWrongConstruction: "Diese Konstruktionsgeometrie ist kein Punkt. Wähle einen Konstruktionspunkt, eine Ecke oder den Ursprung.",
  mode: "Skalierung",
  modeUniform: "Gleichmäßig",
  modeAxes: "Je Achse",
  modeUniformTip: "Ein Faktor für alle drei Achsen: die Form bleibt gleich, nur die Größe ändert sich. Ebene und runde Flächen bleiben, was sie sind.",
  modeAxesTip: "Ein Faktor je Achse: der Körper wird in einer Richtung gestreckt oder gestaucht. Ebene Flächen bleiben eben; runde Flächen werden dabei zu Freiformflächen.",
  factor: "Faktor",
  factorTip: "Über 1 vergrößert, unter 1 verkleinert: 2 verdoppelt alle Längen, 0,5 halbiert sie. Das Volumen wächst mit dem Faktor hoch drei. Auch eine Formel mit Parametern ist möglich.",
  factorX: "Faktor X",
  factorXTip: "Faktor in Richtung der X-Achse (nach rechts). 1 lässt die Länge in dieser Richtung gleich. Auch eine Formel mit Parametern ist möglich.",
  factorY: "Faktor Y",
  factorYTip: "Faktor in Richtung der Y-Achse (nach hinten). 1 lässt die Länge in dieser Richtung gleich. Auch eine Formel mit Parametern ist möglich.",
  factorZ: "Faktor Z",
  factorZTip: "Faktor in Richtung der Z-Achse (nach oben). 1 lässt die Länge in dieser Richtung gleich. Auch eine Formel mit Parametern ist möglich.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorTooSmall: "{name} muss mindestens {min} betragen.",
  hint: "Über 1 vergrößert die Körper, unter 1 verkleinert sie. Der Bezugspunkt bleibt an seinem Platz.",
  hintAxes: "Jede Achse hat ihren eigenen Faktor. 1 lässt die Länge in dieser Richtung gleich. Der Bezugspunkt bleibt an seinem Platz.",
  pickHint: "Wähle die Körper, die du skalieren willst",
  pickHintKey: "Esc",
  invalidNoBody: "Wähle zuerst die Körper, die du skalieren willst.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Skalieren nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere den Faktor, den Bezugspunkt oder die Körper.",
  commitFailedLead: "Das Skalieren wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Skalieren ist nicht möglich",
} as const;

export default scale;

declare module "../types.ts" {
  interface StepMessages {
    scale: typeof scale;
  }
}

// German texts of the step kind "align" (steps.align.*): its tool, dialog, hints and the words of a refused preview. English has to match this shape
// exactly (en/align.ts is typed against it).

const align = {
  title: "Ausrichten",
  toolLabel: "Ausrichten",
  toolTip: "Ausrichten: Körper so bewegen, dass eine Geometrie auf einer anderen liegt",
  dialogLabel: "Ausrichten",
  close: "Fenster „Ausrichten“ schließen",
  stepName: "Ausrichten{n}",
  objects: "Körper",
  objectsNone: "Kein Körper gewählt",
  objectsTip: "Klicke die Körper an, die bewegt werden (eine Fläche wählt ihren Körper). Ein Klick auf einen gewählten Körper nimmt ihn wieder heraus.",
  objectsLost: "Ein gewählter Körper entsteht in einem Schritt, der fehlschlägt ({step}). Behebe diesen Schritt oder wähle andere Körper.",
  from: "Von",
  fromNone: "Nichts gewählt",
  fromTip: "Was ausgerichtet wird: eine Fläche oder Ebene, eine Achse oder Kante, oder ein Punkt. Die Art bestimmt, was bei „Nach“ gewählt werden kann.",
  fromLost: "Der gewählte Bezug „Von“ ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle ihn neu.",
  fromAmbiguous: "Der gewählte Bezug „Von“ wurde von einem früheren Schritt in mehrere Stücke geteilt. Wähle ihn neu.",
  to: "Nach",
  toNone: "Nichts gewählt",
  toTip: "Wohin es ausgerichtet wird: von derselben Art wie „Von“, also eine Fläche oder Ebene für eine Fläche, eine Achse oder Kante für eine Achse, ein Punkt für einen Punkt.",
  toLost: "Der gewählte Bezug „Nach“ ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle ihn neu.",
  toAmbiguous: "Der gewählte Bezug „Nach“ wurde von einem früheren Schritt in mehrere Stücke geteilt. Wähle ihn neu.",
  flipLabel: "Richtung",
  flipPlane: "Gleichgerichtet statt aufeinander",
  flipPlaneTip: "Ausgeschaltet liegen die beiden Flächen aufeinander (ihre Normalen zeigen gegeneinander). Eingeschaltet zeigen sie in dieselbe Richtung.",
  flipAxis: "Richtung umkehren",
  flipAxisTip: "Dreht die Körper so, dass die Achse in die Gegenrichtung zeigt.",
  copyLabel: "Kopie",
  copy: "Kopieren statt verschieben",
  copyTip: "Eingeschaltet bleiben die Körper, wo sie sind, und von jedem entsteht eine Kopie, die ausgerichtet wird. Ausgeschaltet werden die Körper selbst bewegt.",
  hintNone: "Wähle die Körper, dann was ausgerichtet wird (Fläche, Achse oder Punkt) und wohin.",
  hintPlane: "Die erste Fläche wird auf die zweite gelegt. Die Körper drehen und verschieben sich nur so weit wie nötig.",
  hintAxis: "Die erste Achse wird auf die zweite gelegt. Die Körper drehen und verschieben sich nur so weit wie nötig.",
  hintPoint: "Der erste Punkt wird auf den zweiten verschoben. Die Körper drehen sich dabei nicht.",
  pickHintObjects: "Wähle die Körper, die ausgerichtet werden",
  pickHintFrom: "Wähle, was ausgerichtet wird: eine Fläche, eine Achse oder einen Punkt",
  pickHintTo: "Wähle, wohin es ausgerichtet wird",
  pickHintKey: "Esc",
  noBody: "Zum Ausrichten braucht es mindestens einen Körper.",
  pickObjectNeeded: "Hier wird ein Körper gebraucht: Klicke einen Körper oder eine seiner Flächen an.",
  pickGeometryWrong: "Das lässt sich hier nicht wählen. Wähle eine ebene Fläche, eine Ursprungs- oder Konstruktionsebene, eine gerade Kante, eine Achse, eine Skizzenlinie oder einen Punkt.",
  pickKindMismatch: "Das passt nicht zu „Von“: „Nach“ muss von derselben Art sein (Fläche, Achse oder Punkt).",
  invalidNoObject: "Wähle die Körper, die ausgerichtet werden.",
  invalidNoFrom: "Wähle, was ausgerichtet wird.",
  invalidNoTo: "Wähle, wohin es ausgerichtet wird.",
  invalidInUse: "Die Kopie „{body}“ wird von {steps} noch gebraucht, dieser Schritt legt sie aber nicht mehr an. Schalte „Kopieren“ wieder ein oder wähle dieselben Körper.",
  invalidDocument: "Mit diesen Werten passt das Ausrichten nicht mehr zum Modell. Prüfe die Körper und die Bezüge.",
  unsuitablePlane: "Das gewählte Teil ist keine Ebene. Wähle eine ebene Fläche, eine Ursprungsebene oder eine Konstruktionsebene.",
  unsuitableAxis: "Das gewählte Teil ist keine Achse. Wähle eine gerade Kante, eine Ursprungs- oder Konstruktionsachse oder eine Skizzenlinie.",
  unsuitablePoint: "Das gewählte Teil ist kein Punkt. Wähle eine Ecke, einen Konstruktionspunkt, einen Skizzenpunkt oder den Ursprung.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Ausrichten nicht übernommen",
  previewFailedLead: "Mit diesen Bezügen gibt es keine Ausrichtung. Ändere die Körper oder die Bezüge.",
  commitFailedLead: "Das Ausrichten wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Ausrichten ist nicht möglich",
} as const;

export default align;

declare module "../types.ts" {
  interface StepMessages {
    align: typeof align;
  }
}

// German texts of the step kind "splitBody" (steps.splitBody.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/splitBody.ts is typed against it).

const splitBody = {
  title: "Körper teilen",
  toolLabel: "Körper teilen",
  toolTip: "Körper teilen: einen Körper mit Ebenen, Flächen oder Körpern in mehrere Körper teilen",
  dialogLabel: "Körper teilen",
  close: "Fenster „Körper teilen“ schließen",
  stepName: "Körper teilen{n}",
  noBody: "Es gibt noch keinen Körper, der sich teilen lässt.",
  body: "Körper",
  bodyNone: "Kein Körper gewählt",
  bodyTip: "Der Körper, der geteilt wird. Das erste Stück behält seinen Namen, jedes weitere Stück wird ein eigener Körper.",
  bodyLost: "Ein früherer Schritt, auf dem der gewählte Körper beruht, hat nicht funktioniert. Behebe zuerst diesen Schritt oder wähle den Körper neu.",
  bodyNotBefore: "Dieser Körper entsteht erst nach diesem Schritt. Teilen nimmt Körper, die ein Schritt davor herstellt.",
  bodyWrongKind: "Wähle eine Fläche oder einen Körper; geteilt wird der ganze Körper.",
  toolKind: "Werkzeug ist",
  toolKindSurface: "Ebene oder Fläche",
  toolKindBody: "Körper",
  toolKindSurfaceTip: "Ein Klick auf eine Fläche nimmt diese Fläche als Werkzeug, ein Klick auf eine Ursprungs- oder Konstruktionsebene die ganze Ebene.",
  toolKindBodyTip: "Ein Klick auf eine Fläche nimmt den ganzen Körper, zu dem sie gehört, als Werkzeug: geteilt wird entlang seiner Oberfläche.",
  tools: "Werkzeuge",
  toolsNone: "Kein Werkzeug gewählt",
  toolsTip: "Weitere Werkzeuge anklicken fügt sie hinzu; ein Klick auf ein gewähltes Werkzeug nimmt es wieder heraus. Stücke, die auf derselben Seite jedes Werkzeugs liegen, bleiben ein Körper.",
  toolsLost: "Ein gewähltes Werkzeug ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle die Werkzeuge neu.",
  toolsAmbiguous: "Ein früherer Schritt hat eine Werkzeugfläche in Stücke zerlegt. Wähle die Werkzeuge neu.",
  toolsUnsuitable: "Ein gewähltes Werkzeug taugt an dieser Stelle der Zeitleiste nicht zum Teilen. Wähle eine Ebene, eine Fläche oder einen Körper.",
  toolWrongKind: "Als Werkzeug taugen eine Ursprungsebene, eine Konstruktionsebene oder eine Fläche.",
  toolNotPlane: "Diese Konstruktionsgeometrie ist keine Ebene. Als Werkzeug taugen Ebenen und Flächen.",
  toolUnknown: "Diese Fläche lässt sich nicht als Werkzeug nehmen: der Schritt legt sie selbst an.",
  toolPreviewFace: "Diese Fläche zeigt schon die Vorschau der Teilung. Leere die Werkzeuge und wähle sie dann als erstes Werkzeug.",
  toolSelfBody: "Das ist der Körper, der geteilt wird. Als Werkzeugkörper taugt nur ein anderer Körper.",
  toolBodyNotBefore: "Dieser Körper entsteht erst nach diesem Schritt. Als Werkzeug taugen Körper, die ein Schritt davor herstellt.",
  extendTool: "Flächen verlängern",
  extendToolTip: "Reicht eine Werkzeugfläche nicht ganz durch den Körper, wird sie entlang ihrer eigenen Form verlängert. Ebenen sind immer unbegrenzt.",
  hint: "Ergibt {pieces} Körper. Stücke auf derselben Seite jedes Werkzeugs bleiben ein Körper.",
  hintEmpty: "Wähle den Körper und mindestens ein Werkzeug, das ihn ganz durchquert.",
  pickHintBody: "Wähle den Körper, den du teilen willst",
  pickHintTools: "Wähle eine Ebene oder Fläche als Werkzeug",
  pickHintKey: "Esc",
  invalidInUse: "Der Körper „{body}“ wird von {steps} noch gebraucht, diese Teilung legt ihn aber nicht mehr an. Wähle die Werkzeuge so, dass wieder so viele Stücke entstehen.",
  invalidDocument: "Mit diesen Angaben lässt sich der Schritt nicht anlegen. Wähle den Körper und die Werkzeuge neu.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Teilen nicht übernommen",
  previewFailedLead: "Mit diesen Werkzeugen gibt es keine Teilung. Wähle andere Werkzeuge oder einen anderen Körper.",
  commitFailedLead: "Das Teilen wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Teilen ist nicht möglich",
} as const;

export default splitBody;

declare module "../types.ts" {
  interface StepMessages {
    splitBody: typeof splitBody;
  }
}

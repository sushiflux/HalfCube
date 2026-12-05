// German texts of the step kind "thread" (steps.thread.*): its tool, window, default name, the dialog and the words of a refused preview.
// English has to match this shape exactly (en/thread.ts is typed against it).

const thread = {
  title: "Gewinde",
  toolLabel: "Gewinde",
  toolTip: "Gewinde: ein Normgewinde auf einer zylindrischen Fläche, außen auf einem Bolzen oder innen in einer Bohrung",
  dialogLabel: "Gewinde",
  close: "Fenster „Gewinde“ schließen",
  stepName: "Gewinde{n}",
  face: "Fläche",
  faceNone: "Keine Fläche gewählt",
  faceTip: "Eine zylindrische Fläche in der Ansicht anklicken: die Außenseite eines Bolzens oder die Wand einer Bohrung.",
  faceChosen: "Zylinderfläche · {body}",
  faceLost: "Die gewählte Fläche gibt es nicht mehr. Wähle die Fläche neu.",
  faceAmbiguous: "Die gewählte Fläche wurde geteilt. Wähle das Stück, auf dem das Gewinde liegen soll.",
  pickHint: "Wähle die zylindrische Fläche, auf der das Gewinde liegen soll",
  pickHintKey: "Esc",
  pickNotCylinder: "Ein Gewinde liegt auf einer zylindrischen Fläche. Wähle die Außenseite eines Bolzens oder die Wand einer Bohrung.",
  noBody: "Es gibt noch keinen Körper, der ein Gewinde tragen kann.",
  side: "Art",
  sideOuter: "Außengewinde",
  sideInner: "Innengewinde",
  sideFollowsFace: "Ergibt sich aus der gewählten Fläche.",
  standard: "Norm",
  standardIsoMetric: "ISO metrisch (Regelgewinde)",
  size: "Größe",
  sizePlaceholder: "z. B. M10",
  pitch: "Steigung",
  // Soft hyphens (\u00AD) mark where a long name may break in the 78 px column of the row names; they show only when the word breaks.
  minorDiameter: "Kern\u00ADdurchmesser",
  majorDiameter: "Nenn\u00ADdurchmesser",
  fit: "Toleranz\u00ADklasse",
  extent: "Ausdehnung",
  full: "Über die ganze Fläche",
  length: "Länge",
  offset: "Abstand",
  start: "Anfang",
  reversed: "Am anderen Ende beginnen",
  execution: "Ausführung",
  modelled: "Modelliert (Gewindegänge in den Körper schneiden)",
  fieldLabel: "{name} (Einheit: {unit})",
  hintOuter: "Außengewinde auf der gewählten Fläche.",
  hintInner: "Innengewinde in der gewählten Bohrung.",
  hintCosmetic: "Ein kosmetisches Gewinde ändert den Körper nicht; es wird mit dem Teil gespeichert.",
  hintModelled: "Ein modelliertes Gewinde schneidet die Gewindegänge in den Körper.",
  hintSlow: "Ein modelliertes Gewinde mit {turns} Gängen verlängert jeden Neuaufbau um einige Sekunden.",
  sizeMismatch: "{size} passt nicht zu dieser Fläche (Durchmesser {diameter}). Das Gewinde wird trotzdem so angelegt.",
  clipped: "Das Gewinde reicht über das Ende der Fläche hinaus und wird auf die Fläche gekürzt (sie ist {length} lang).",
  errorSizeEmpty: "Gib die Größe des Gewindes ein, zum Beispiel M10.",
  errorSizeUnknown: "„{text}“ gibt es im ISO-Regelgewinde nicht. Möglich sind M1,6 bis M24.",
  errorOffsetNegative: "Der Abstand darf nicht negativ sein.",
  errorZero: "{name} darf nicht 0 sein.",
  errorPositive: "{name} muss größer als 0 sein.",
  invalidNoFace: "Wähle zuerst die zylindrische Fläche, auf der das Gewinde liegen soll.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Gewinde nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es kein Gewinde. Ändere die Werte oder die Fläche.",
  commitFailedLead: "Das Gewinde wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Gewinde ist nicht möglich",
} as const;

export default thread;

declare module "../types.ts" {
  interface StepMessages {
    thread: typeof thread;
  }
}

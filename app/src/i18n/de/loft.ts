// German texts of the step kind "loft" (steps.loft.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/loft.ts is typed against it).

const loft = {
  title: "Erhebung",
  toolLabel: "Erhebung",
  toolTip: "Erhebung: einen Körper der Reihe nach durch mehrere Querschnitte legen, frei, entlang von Führungsschienen oder entlang einer Mittellinie",
  dialogLabel: "Erhebung",
  close: "Fenster „Erhebung“ schließen",
  stepName: "Erhebung{n}",
  sections: "Querschnitte",
  sectionsNone: "Keine Querschnitte gewählt",
  sectionArea: "{i} · Fläche {n} · {sketch}",
  sectionPoint: "{i} · Punkt · {name}",
  sectionsTip:
    "Flächen von Skizzen der Reihe nach anklicken: jede wird der nächste Querschnitt. Eine Ecke oder ein Konstruktionspunkt wird zum Anfangs- oder Endpunkt. Ein Klick auf einen gewählten Querschnitt nimmt ihn wieder heraus.",
  sectionsLost: "Ein gewählter Querschnitt ist nicht mehr da. Wähle die Querschnitte neu.",
  starts: "Startpunkte",
  startsNone: "Keine gesetzt",
  startChosen: "Querschnitt {i} · {point}",
  startsTip:
    "Eine Kurve auf dem Umriss eines gewählten Querschnitts anklicken setzt seinen Startpunkt an ihren Anfang, ein zweiter Klick nimmt ihn weg. Haben die Querschnitte unterschiedlich viele Ecken, braucht jeder einen Startpunkt: von dort aus wird jeder Umriss nach seiner Länge aufgeteilt.",
  startLost: "Ein Startpunkt liegt nicht mehr auf seinem Umriss. Setze ihn neu.",
  ruled: "Flächen",
  ruledText: "Gerade zwischen den Querschnitten",
  closed: "Schließen",
  closedText: "Vom letzten zurück zum ersten Querschnitt",
  guide: "Führung",
  guideNone: "Frei",
  guideRails: "Schienen",
  guideCentreLine: "Mittellinie",
  rail: "Schiene {n}",
  railNone: "Keine Schiene gewählt",
  railTip:
    "Kurven einer Skizze oder Kanten eines Körpers der Reihe nach anklicken. Die Schiene muss jeden Querschnitt berühren; der Umriss folgt ihr auf 0,01 mm genau.",
  railLost: "Eine Schiene gibt es nicht mehr oder ihre Stücke schließen nicht aneinander an. Wähle sie neu.",
  activeRail: "Klick wählt für",
  centreLine: "Mittellinie",
  centreLineNone: "Keine Mittellinie gewählt",
  centreLineTip: "Kurven einer Skizze oder Kanten eines Körpers der Reihe nach anklicken. Die Querschnitte folgen der Linie dort, wo sie sie schneidet.",
  centreLineLost: "Die Mittellinie gibt es nicht mehr oder ihre Stücke schließen nicht aneinander an. Wähle sie neu.",
  hint: "Die Querschnitte werden in der gewählten Reihenfolge zu einem Körper verbunden.",
  hintRails: "Der Umriss folgt den Schienen; jede Schiene muss jeden Querschnitt berühren.",
  hintCentreLine: "Die Querschnitte folgen der Mittellinie.",
  pickHint: "Wähle die Flächen der Querschnitte der Reihe nach",
  pickHintKey: "Esc",
  noStartPoint: "Diese Kurve hat keinen Anfang, an dem der Umriss beginnen könnte. Ein Kreis braucht keinen Startpunkt.",
  noGuide: "Diese Kurve gehört zu keinem Umriss eines gewählten Querschnitts. Für eine Schiene oder eine Mittellinie wähle zuerst die Führung.",
  notUsable: "Das lässt sich hier nicht verwenden. Wähle Flächen einer Skizze als Querschnitte, eine Ecke oder einen Konstruktionspunkt als Endpunkt.",
  endsTaken: "Anfang und Ende sind schon Punkte. Nimm zuerst einen davon heraus.",
  chainAfterClosed: "Ein geschlossenes Stück ist schon gewählt. An einen Kreis schließt nichts mehr an; nimm ihn zuerst wieder heraus.",
  chainClosedWithOthers: "Ein geschlossenes Stück (Kreis, Ellipse) steht für sich allein und lässt sich nicht an andere anschließen.",
  invalidFewSections: "Wähle mindestens zwei Querschnitte.",
  invalidNoProfile: "Mindestens ein Querschnitt muss eine Fläche sein; nur der erste und der letzte dürfen ein Punkt sein.",
  invalidClosed: "Zum Schließen braucht die Erhebung mindestens drei Querschnitte und keinen Punkt darunter.",
  invalidNoRail: "Wähle eine Schiene oder stelle die Führung auf „Frei“.",
  invalidNoCentreLine: "Wähle die Mittellinie oder stelle die Führung auf „Frei“.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Die Erhebung wird ein eigener, neuer Körper.",
  joinTip: "Die Erhebung wird mit einem Körper verbunden.",
  cutTip: "Die Erhebung wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in der Erhebung liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Erhebung nicht übernommen",
  previewFailedLead: "Mit diesen Querschnitten gibt es keinen Körper. Ändere die Querschnitte, die Startpunkte oder die Führung.",
  commitFailedLead: "Die Erhebung wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Erhebung ist nicht möglich",
} as const;

export default loft;

declare module "../types.ts" {
  interface StepMessages {
    loft: typeof loft;
  }
}

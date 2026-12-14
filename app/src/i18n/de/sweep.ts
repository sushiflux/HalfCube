// German texts of the step kind "sweep" (steps.sweep.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/sweep.ts is typed against it).

const sweep = {
  title: "Entlang Pfad",
  toolLabel: "Entlang Pfad",
  toolTip: "Entlang Pfad: geschlossene Flächen einer Skizze entlang eines Pfads aus Skizzenkurven und Kanten zu einem Körper ziehen",
  dialogLabel: "Entlang Pfad",
  close: "Fenster „Entlang Pfad“ schließen",
  stepName: "Pfadkörper{n}",
  profiles: "Flächen",
  profilesNone: "Keine Fläche gewählt",
  profileChosen: "Fläche {n} · {sketch}",
  profilesTip: "Weitere Flächen derselben Skizze anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus.",
  profileLost: "Eine gewählte Fläche gibt es in der Skizze nicht mehr. Wähle die Flächen neu.",
  path: "Pfad",
  pathNone: "Kein Pfad gewählt",
  pathTip:
    "Kurven der Skizze oder Kanten eines Körpers der Reihe nach anklicken: jede muss an einem Ende an die nächste anschließen. Ein Klick auf ein gewähltes Stück nimmt es wieder heraus. Die Flächen liegen dort, wo der Pfad beginnt.",
  pathLost: "Ein Stück des Pfads gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle den Pfad neu.",
  pathAmbiguous: "Ein früherer Schritt hat eine Kante des Pfads in Stücke zerlegt. Wähle den Pfad neu.",
  pathUnsuitable:
    "Der gewählte Pfad taugt nicht für den Sweep. Seine Stücke müssen eine einzige Kette ohne Lücke und ohne Verzweigung bilden, und der Pfad muss überall eine Richtung haben. Wähle den Pfad neu.",
  orientation: "Ausrichtung",
  orientationFrenet: "Folgt dem Pfad",
  orientationFixed: "Richtung bleibt",
  twist: "Verdrehung",
  twistLabel: "{name} (Einheit: Grad)",
  twistTip: "Um so viele Grad dreht sich die Fläche entlang des Pfads um ihn. Das Vorzeichen gibt die Richtung (Rechte-Hand-Regel entlang des Pfads).",
  scale: "Skalierung",
  scaleTip: "Größe der Fläche am Ende des Pfads im Verhältnis zum Anfang. 1 lässt sie gleich groß, 0,5 halb so groß.",
  hint: "Die Flächen werden entlang des Pfads gezogen und drehen sich mit ihm. Der Pfad beginnt dort, wo die Flächen liegen.",
  hintFixed: "Die Flächen behalten ihre Richtung im Raum, während sie dem Pfad folgen. Eine Verdrehung gibt es dabei nicht.",
  errorZero: "{name} darf nicht 0 sein.",
  errorPositive: "{name} muss größer als 0 sein.",
  pickHint: "Wähle die Flächen, die entlang des Pfads gezogen werden sollen, und den Pfad",
  pickHintKey: "Esc",
  otherSketch: "Diese Fläche gehört zu einer anderen Skizze. Ein Sweep zieht Flächen einer Skizze.",
  pathNotUsable: "Das ist kein Stück eines Pfads. Wähle eine Kurve einer Skizze, eine Kante eines Körpers oder eine 3D-Kurve.",
  pathAfterClosed: "Ein geschlossener Pfad ist schon gewählt. An einen Kreis schließt nichts mehr an; nimm ihn zuerst wieder heraus.",
  pathClosedWithOthers: "Ein geschlossener Pfad (Kreis, Ellipse) steht für sich allein und lässt sich nicht an andere Stücke anschließen.",
  invalidNoProfile: "Wähle zuerst die Flächen, die entlang des Pfads gezogen werden sollen.",
  invalidNoPath: "Wähle zuerst den Pfad, dem die Flächen folgen.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Der Sweep wird ein eigener, neuer Körper.",
  joinTip: "Der Sweep wird mit einem Körper verbunden.",
  cutTip: "Der Sweep wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was im Sweep liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Sweep nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere die Werte, die Flächen oder den Pfad.",
  commitFailedLead: "Der Sweep wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieser Sweep ist nicht möglich",
} as const;

export default sweep;

declare module "../types.ts" {
  interface StepMessages {
    sweep: typeof sweep;
  }
}

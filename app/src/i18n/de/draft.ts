// German texts of the step kind "draft" (steps.draft.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/draft.ts is typed against it).

const draft = {
  title: "Formschräge",
  toolLabel: "Formschräge",
  toolTip: "Formschräge: Flächen eines Körpers gegen eine Zugrichtung neigen",
  dialogLabel: "Formschräge",
  close: "Fenster „Formschräge“ schließen",
  stepName: "Formschräge{n}",
  noBody: "Es gibt noch keinen Körper, dessen Flächen sich neigen lassen.",
  faces: "Flächen",
  facesNone: "Keine Fläche gewählt",
  facesTip:
    "Weitere Flächen desselben Körpers anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus. Flächen, die glatt an eine gewählte anschließen (etwa eine Rundung), werden mitgeneigt, auch wenn du sie nicht wählst.",
  faceChosen: "Fläche · {body}",
  facesLost: "Eine gewählte Fläche gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.",
  facesUnsuitable: "Diese Flächen lassen sich nicht neigen. Geneigt werden ebene, zylindrische und kegelige Flächen; wähle andere Flächen.",
  neutral: "Neutrale Ebene",
  neutralNone: "Keine Ebene gewählt",
  neutralTip:
    "Die Ebene, die beim Neigen an ihrem Platz bleibt: Die gewählten Flächen drehen sich um die Linie, in der sie diese Ebene treffen. Eine ebene Fläche, eine Ursprungsebene oder eine Konstruktionsebene anklicken.",
  neutralLost: "Die gewählte neutrale Ebene gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle sie neu.",
  neutralAmbiguous: "Ein früherer Schritt hat die neutrale Ebene in Stücke zerlegt. Wähle sie neu.",
  neutralUnsuitable: "Die gewählte neutrale Ebene taugt an dieser Stelle der Zeitleiste nicht. Wähle eine ebene Fläche, eine Ursprungsebene oder eine Konstruktionsebene.",
  neutralWrongKind: "Das ist keine Ebene. Als neutrale Ebene taugen eine ebene Fläche, eine Ursprungsebene oder eine Konstruktionsebene.",
  pull: "Zugrichtung",
  pullFollows: "Normale der neutralen Ebene",
  pullTip:
    "Die Richtung, in der das Werkzeug vom Teil weggezogen wird. Ohne Wahl gilt die Normale der neutralen Ebene. Eine Ebene (ihre Normale), eine Achse oder eine gerade Kante anklicken; „Leeren“ stellt die Normale der neutralen Ebene wieder ein.",
  pullLost: "Die gewählte Zugrichtung gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle sie neu; ohne Wahl gilt die Normale der neutralen Ebene.",
  pullAmbiguous: "Ein früherer Schritt hat die Zugrichtung in Stücke zerlegt. Wähle sie neu; ohne Wahl gilt die Normale der neutralen Ebene.",
  pullUnsuitable: "Die gewählte Zugrichtung taugt an dieser Stelle der Zeitleiste nicht. Wähle eine Ebene, eine Achse oder eine gerade Kante.",
  pullWrongKind: "Das ist keine Richtung. Als Zugrichtung taugen eine Ebene (ihre Normale), eine Achse, eine gerade Kante oder eine Skizzenlinie.",
  flip: "Zugrichtung umkehren",
  flipTip: "Dreht die Zugrichtung um: Was in Zugrichtung schmaler wurde, wird breiter, und umgekehrt.",
  angle: "Winkel",
  angleTip:
    "Der Winkel zwischen der geneigten Fläche und der Zugrichtung, größer als −90° und kleiner als 90°, nicht 0. Positiv macht den Körper in Zugrichtung schmaler, negativ breiter. Auch eine Formel mit Parametern ist möglich.",
  angleLabel: "{name} (Einheit: Grad)",
  twoSided: "Beide Seiten",
  twoSidedTip: "Die neutrale Ebene teilt die Flächen: oberhalb (in Zugrichtung) gilt der Winkel, unterhalb der Winkel der Gegenseite, gemessen gegen die umgekehrte Zugrichtung.",
  angle2: "Winkel Gegenseite",
  angle2Tip:
    "Der Winkel auf der anderen Seite der neutralen Ebene, gemessen gegen die umgekehrte Zugrichtung, größer als −90° und kleiner als 90°. 0 lässt diese Seite, wie sie ist. Auch eine Formel mit Parametern ist möglich.",
  errorZero: "{name} darf nicht 0 sein: Eine Formschräge von 0 Grad neigt nichts.",
  errorRange: "{name} muss größer als −90° und kleiner als 90° sein.",
  hint: "Die Flächen werden um die Linie geneigt, in der sie die neutrale Ebene treffen. Positiv macht den Körper in Zugrichtung schmaler, negativ breiter.",
  hintTwoSided: "Die neutrale Ebene teilt die Flächen: Oberhalb gilt der Winkel, unterhalb der Winkel der Gegenseite. Positive Winkel machen den Körper von der Ebene weg schmaler.",
  pickHintFaces: "Wähle die Flächen, die du neigen willst",
  pickHintNeutral: "Wähle die neutrale Ebene",
  pickHintKey: "Esc",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Eine Formschräge nimmt Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche hat noch keinen Namen, weil sie zur Vorschau gehört. Warte, bis die Vorschau fertig ist.",
  invalidNoFaces: "Wähle zuerst die Flächen, die du neigen willst.",
  invalidNoNeutral: "Wähle zuerst die neutrale Ebene.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Formschräge nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere den Winkel, die neutrale Ebene, die Zugrichtung oder die Flächen.",
  commitFailedLead: "Die Formschräge wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Formschräge ist nicht möglich",
} as const;

export default draft;

declare module "../types.ts" {
  interface StepMessages {
    draft: typeof draft;
  }
}

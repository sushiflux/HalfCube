// German texts of the step kind "combine" (steps.combine.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/combine.ts is typed against it).

const combine = {
  title: "Kombinieren",
  toolLabel: "Kombinieren",
  toolTip: "Kombinieren: Werkzeugkörper mit einem Zielkörper verbinden, abziehen oder schneiden",
  dialogLabel: "Kombinieren",
  close: "Fenster „Kombinieren“ schließen",
  stepName: "Kombinieren{n}",
  target: "Zielkörper",
  targetNone: "Kein Körper gewählt",
  targetTip: "Der Körper, der verändert wird. Er behält seinen Namen; die Werkzeugkörper wirken auf ihn. Ein Klick auf den gewählten Körper nimmt ihn wieder heraus.",
  tools: "Werkzeugkörper",
  toolsNone: "Kein Körper gewählt",
  toolsTip: "Weitere Körper anklicken fügt sie hinzu; ein Klick auf einen gewählten Körper nimmt ihn wieder heraus. Die Werkzeugkörper wirken nacheinander in der Reihenfolge, in der du sie wählst.",
  opJoin: "Verbinden",
  opCut: "Abziehen",
  opIntersect: "Schneiden",
  joinTip: "Die Werkzeugkörper werden mit dem Zielkörper verbunden.",
  cutTip: "Die Werkzeugkörper werden vom Zielkörper abgezogen.",
  intersectTip: "Vom Zielkörper bleibt nur, was auch in allen Werkzeugkörpern liegt.",
  keepToolsLabel: "Danach",
  keepTools: "Werkzeugkörper behalten",
  keepToolsTip: "Eingeschaltet bleiben die Werkzeugkörper als eigene Körper erhalten. Ausgeschaltet gehen sie in diesem Schritt auf und sind danach nicht mehr da.",
  pickHintTarget: "Wähle den Zielkörper, der verändert wird",
  pickHintTools: "Wähle die Werkzeugkörper",
  pickHintKey: "Esc",
  noBody: "Zum Kombinieren braucht es mindestens zwei Körper, die nicht schon ein früherer Schritt verbraucht hat.",
  notOffered: "Diesen Körper gibt es an dieser Stelle der Zeitleiste nicht: Er entsteht erst später, oder ein früherer Schritt hat ihn verbraucht.",
  isTarget: "Das ist der Zielkörper. Ein Körper kann nicht sein eigenes Werkzeug sein.",
  invalidNoTarget: "Wähle den Zielkörper.",
  invalidNoTools: "Wähle mindestens einen Werkzeugkörper.",
  invalidTargetIsTool: "Der Körper „{body}“ ist der Zielkörper. Ein Körper kann nicht sein eigenes Werkzeug sein.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} noch gebraucht, dieser Schritt würde ihn aber verbrauchen. Schalte „Werkzeugkörper behalten“ ein oder wähle einen anderen Körper.",
  targetEnded: "Der Zielkörper „{body}“ wurde schon von {step} verbraucht und ist hier nicht mehr da. Wähle ihn neu.",
  toolsEnded: "Der Werkzeugkörper „{body}“ wurde schon von {step} verbraucht und ist hier nicht mehr da. Wähle die Werkzeugkörper neu.",
  targetUpstream: "Der Zielkörper „{body}“ entsteht in einem Schritt, der fehlschlägt ({step}). Behebe diesen Schritt oder wähle einen anderen Körper.",
  toolsUpstream: "Der Werkzeugkörper „{body}“ entsteht in einem Schritt, der fehlschlägt ({step}). Behebe diesen Schritt oder wähle andere Werkzeugkörper.",
  reasonBodyEnded: "Der Körper „{body}“ wurde schon von {step} verbraucht und ist hier nicht mehr da. Wähle einen anderen Körper oder nimm den früheren Schritt zurück.",
  reasonJoinDisjoint: "Ein Werkzeugkörper, oder ein Stück davon, berührt den Körper nicht ({refs}), mit dem er verbunden werden soll. Es würde ein getrenntes Teil im Körper entstehen. Verschiebe den Werkzeugkörper oder ändere die Reihenfolge der Werkzeuge.",
  reasonJoinAddsNothing: "Ein Werkzeugkörper liegt ganz im Körper ({refs}). Das Verbinden fügt nichts hinzu.",
  reasonCutMisses: "Kein Werkzeugkörper reicht in den Zielkörper ({refs}). Das Abziehen würde nichts entfernen. Verschiebe die Werkzeugkörper oder wähle einen anderen Zielkörper.",
  reasonIntersectEmpty: "Ein Werkzeugkörper und der Körper ({refs}) haben kein gemeinsames Volumen. Es bliebe nichts übrig. Ändere den Werkzeugkörper oder wähle einen anderen.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Kombinieren nicht übernommen",
  previewFailedLead: "Mit diesen Körpern und dieser Operation gibt es kein Ergebnis. Ändere die Körper oder die Operation.",
  commitFailedLead: "Das Kombinieren wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Kombinieren ist nicht möglich",
} as const;

export default combine;

declare module "../types.ts" {
  interface StepMessages {
    combine: typeof combine;
  }
}

// German texts of the step kind "remove" (steps.remove.*): its tool, dialog, hints and the words of a refused preview, and the words of the two tools
// next to it, "Löschen" (the question before a delete, the offer of "Entfernen") and "Alle berechnen" (the line in the status bar). English has to match
// this shape exactly (en/remove.ts is typed against it).

const remove = {
  title: "Entfernen",
  toolLabel: "Entfernen",
  toolTip: "Entfernen: Körper ab dieser Stelle der Zeitleiste aus dem Ergebnis nehmen",
  dialogLabel: "Körper entfernen",
  close: "Fenster „Entfernen“ schließen",
  stepName: "Entfernen{n}",
  bodies: "Körper",
  bodiesTip: "Die gewählten Körper sind ab diesem Schritt nicht mehr im Ergebnis. Die Schritte, die sie gebaut haben, bleiben in der Zeitleiste; mit „Rückgängig“ oder wenn du diesen Schritt ausschaltest, sind die Körper wieder da.",
  bodiesNone: "Hier gibt es keinen Körper, den dieser Schritt entfernen kann.",
  bodiesLabel: "Körper, die entfernt werden",
  noBody: "Es gibt noch keinen Körper, den man entfernen kann.",
  pickHint: "Wähle die Körper, die du entfernen willst",
  pickHintKey: "Esc",
  invalidNoBodies: "Wähle zuerst die Körper, die du entfernen willst.",
  invalidNotOffered: "Der Körper „{body}“ ist an dieser Stelle der Zeitleiste nicht da: ein späterer Schritt baut ihn, oder ein früherer hat ihn schon aus dem Ergebnis genommen.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} danach noch gebraucht. Entferne ihn erst, wenn kein späterer Schritt ihn mehr braucht.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Entfernen nicht übernommen",
  previewFailedLead: "Mit diesen Körpern gibt es kein Ergebnis. Ändere die Auswahl.",
  commitFailedLead: "Das Entfernen wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Entfernen ist nicht möglich",
  // Löschen
  deleteNothing: "Wähle zuerst einen ganzen Körper, den du löschen willst.",
  deleteFailedTitle: "Löschen nicht möglich",
  deleteFailedText: "Der Körper und seine Schritte bleiben im Dokument. Prüfe, ob eine Formel den Schritt noch braucht, und versuche es noch einmal.",
  deleteManyTitle: "{count} Körper löschen?",
  deleteManyLead: "Sie entstehen durch die Schritte {steps}. Sie werden mit diesen Schritten aus dem Dokument genommen.",
  severalTitle: "Der Schritt „{step}“ baut mehrere Körper",
  severalLead: "Löschen würde alle Körper dieses Schritts mit ihm aus dem Dokument nehmen: {bodies}. „Entfernen“ nimmt nur {chosen} ab dieser Stelle aus dem Ergebnis; die Schritte bleiben in der Zeitleiste.",
  severalUndo: "Mit „Rückgängig“ (Strg + Z) ist der Körper wieder da.",
  severalConfirm: "Entfernen",
  removedDone: "„{names}“ entfernt",
  removeFailedTitle: "Entfernen nicht möglich",
  removeFailedText: "Das Dokument bleibt unverändert. Öffne „Entfernen“ im Werkzeugkasten, dort steht, warum es nicht geht.",
  // Alle berechnen
  recomputeBusy: "Alle Schritte werden neu berechnet …",
  recomputeDone: "Alle {count} Schritte neu berechnet ({seconds} s)",
  recomputeDoneOne: "Der Schritt wurde neu berechnet ({seconds} s)",
  recomputeDoneProblems: "{count} Schritte neu berechnet, {failed} davon mit Fehler ({seconds} s)",
  recomputeNothing: "Es gibt noch keinen Schritt, den man neu berechnen kann.",
  recomputeFailedTitle: "Neu berechnen nicht möglich",
  recomputeFailedText: "Die Engine hat nicht geantwortet. Das Dokument ist unverändert. Versuche es noch einmal, wenn die Engine wieder bereit ist.",
} as const;

export default remove;

declare module "../types.ts" {
  interface StepMessages {
    remove: typeof remove;
  }
}

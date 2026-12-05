// German texts of copying and pasting with Ctrl+C and Ctrl+V (steps.clipboard.*, decisions E121 and E130): the line in the status bar after a
// copy and a paste, and the calm notice that says why nothing was copied or pasted. No dialog; nothing here is an error screen (a real failure of the engine
// uses the failure dialog of the window). English has to match this shape exactly (en/clipboard.ts is typed against it).

const clipboard = {
  copiedBody: "„{name}“ kopiert · Strg+V fügt am Zeiger ein",
  copiedBodies: "{count} Körper kopiert · Strg+V fügt am Zeiger ein",
  copiedElement: "1 Skizzenelement kopiert · Strg+V fügt am Zeiger ein",
  copiedElements: "{count} Skizzenelemente kopiert · Strg+V fügt am Zeiger ein",
  projectedLeftOut: "Projizierte Kanten wurden nicht mitkopiert.",
  pasted: "Eingefügt · Strg+Z: zurück",
  failCopyTitle: "Kopieren nicht möglich",
  failPasteTitle: "Einfügen nicht möglich",
  nameQuoted: "„{name}“",
  noticeNothingChosen: "Nichts zum Kopieren gewählt. Wähle Körper in der Ansicht oder Skizzenelemente in einer offenen Skizze.",
  noticeClipboardEmpty: "Nichts zum Einfügen. Kopiere zuerst Körper oder Skizzenelemente mit Strg+C.",
  noticeNoOpenSketch: "Skizzenelemente lassen sich nur in einer offenen Skizze einfügen. Nichts wurde eingefügt.",
  noticeSketchOpen: "In einer Skizze lassen sich nur Skizzenelemente einfügen. Beende die Skizze, um Körper einzufügen.",
  noticeOtherSketch: "Die Skizzenelemente stammen aus „{name}“. Sie lassen sich nur in dieser Skizze einfügen.",
  noticeSourceGoneBody: "Das kopierte Original {names} gibt es nicht mehr (gelöscht, aufgebraucht oder rückgängig gemacht). Es wurde nichts eingefügt.",
  noticeSourceGoneBodies: "Die kopierten Originale {names} gibt es nicht mehr (gelöscht, aufgebraucht oder rückgängig gemacht). Es wurde nichts eingefügt.",
  noticeSourceGoneElements: "Die kopierten Skizzenelemente gibt es nicht mehr. Es wurde nichts eingefügt.",
  noticeOnOriginal: "Die Kopie läge genau auf dem Original. Zeige auf eine andere Stelle.",
  noticeOutOfRange: "Das Ziel liegt zu weit vom Modell entfernt. Zeige auf eine Stelle näher am Modell.",
  noticeNotOverView: "Bewege den Zeiger über die Ansicht und drücke dann Strg+V.",
  noticeNoTarget: "Der Zeiger zeigt auf keine Stelle im Raum (der Blick läuft parallel zum Boden). Neige die Ansicht oder zeige auf einen Körper.",
  noticeProjectedOnly: "Projizierte Kanten lassen sich nicht kopieren. Wähle Elemente der Skizze selbst.",
  noticeConstraintsOnly: "Maße und Abhängigkeiten lassen sich nicht allein kopieren, sie gehen mit den Elementen mit. Wähle Punkte, Linien oder andere Skizzenelemente.",
  noticeCopySourceGone: "Das Gewählte gibt es nicht mehr. Es wurde nichts kopiert.",
  noticeNotCopyable: "Diese Auswahl lässt sich nicht kopieren.",
  noticeBusy: "Gerade läuft noch eine Änderung. Versuche es gleich noch einmal.",
} as const;

export default clipboard;

declare module "../types.ts" {
  interface StepMessages {
    clipboard: typeof clipboard;
  }
}

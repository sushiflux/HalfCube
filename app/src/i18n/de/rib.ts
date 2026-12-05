// German texts of the step kind "rib" (steps.rib.*): its tool, window and default name; the dialog texts both wall kinds share are in de/wall.ts.
// English has to match this shape exactly (en/rib.ts is typed against it).

const rib = {
  title: "Rippe",
  toolLabel: "Rippe",
  toolTip: "Rippe: eine Wand entlang offener Kurven oder Kanten, die bis zum Körper wächst und mit ihm verbunden wird",
  dialogLabel: "Rippe",
  close: "Fenster „Rippe“ schließen",
  stepName: "Rippe{n}",
  curvesHint: "Die Kurven bilden zusammen eine Kette und werden eine Wand.",
} as const;

export default rib;

declare module "../types.ts" {
  interface StepMessages {
    rib: typeof rib;
  }
}

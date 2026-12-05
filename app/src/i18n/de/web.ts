// German texts of the step kind "web" (steps.web.*): its tool, window and default name; the dialog texts both wall kinds share are in de/wall.ts.
// English has to match this shape exactly (en/web.ts is typed against it).

const web = {
  title: "Steg",
  toolLabel: "Steg",
  toolTip: "Steg: je eine Wand entlang jeder gewählten Kurve oder Kante, die bis zum Körper wächst und mit ihm verbunden wird",
  dialogLabel: "Steg",
  close: "Fenster „Steg“ schließen",
  stepName: "Steg{n}",
  curvesHint: "Jede Kurve wird eine eigene Wand; die Kurven müssen keine Kette bilden.",
} as const;

export default web;

declare module "../types.ts" {
  interface StepMessages {
    web: typeof web;
  }
}

// German texts of the step kind "box" (steps.box.*): its tool, window and default name. The texts every primitive kind shares are in primitive.ts.
// English has to match this shape exactly (en/box.ts is typed against it).

const box = {
  title: "Quader",
  toolLabel: "Quader",
  toolTip: "Quader: ein Quader auf einer Ebene oder ebenen Fläche",
  dialogLabel: "Quader",
  close: "Fenster „Quader“ schließen",
  stepName: "Quader{n}",
} as const;

export default box;

declare module "../types.ts" {
  interface StepMessages {
    box: typeof box;
  }
}

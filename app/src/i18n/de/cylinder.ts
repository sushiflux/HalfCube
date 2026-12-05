// German texts of the step kind "cylinder" (steps.cylinder.*): its tool, window and default name. The texts every primitive kind shares are in primitive.ts.
// English has to match this shape exactly (en/cylinder.ts is typed against it).

const cylinder = {
  title: "Zylinder",
  toolLabel: "Zylinder",
  toolTip: "Zylinder: ein Zylinder auf einer Ebene oder ebenen Fläche",
  dialogLabel: "Zylinder",
  close: "Fenster „Zylinder“ schließen",
  stepName: "Zylinder{n}",
} as const;

export default cylinder;

declare module "../types.ts" {
  interface StepMessages {
    cylinder: typeof cylinder;
  }
}

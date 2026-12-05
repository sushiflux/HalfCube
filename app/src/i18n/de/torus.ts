// German texts of the step kind "torus" (steps.torus.*): its tool, window and default name. The texts every primitive kind shares are in primitive.ts.
// English has to match this shape exactly (en/torus.ts is typed against it).

const torus = {
  title: "Torus",
  toolLabel: "Torus",
  toolTip: "Torus: ein Ring, dessen Mitte auf einer Ebene oder ebenen Fläche liegt",
  dialogLabel: "Torus",
  close: "Fenster „Torus“ schließen",
  stepName: "Torus{n}",
} as const;

export default torus;

declare module "../types.ts" {
  interface StepMessages {
    torus: typeof torus;
  }
}

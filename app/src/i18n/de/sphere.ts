// German texts of the step kind "sphere" (steps.sphere.*): its tool, window and default name. The texts every primitive kind shares are in primitive.ts.
// English has to match this shape exactly (en/sphere.ts is typed against it).

const sphere = {
  title: "Kugel",
  toolLabel: "Kugel",
  toolTip: "Kugel: eine Kugel, deren Mitte auf einer Ebene oder ebenen Fläche liegt",
  dialogLabel: "Kugel",
  close: "Fenster „Kugel“ schließen",
  stepName: "Kugel{n}",
} as const;

export default sphere;

declare module "../types.ts" {
  interface StepMessages {
    sphere: typeof sphere;
  }
}

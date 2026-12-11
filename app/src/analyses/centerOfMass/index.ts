// The analysis kind "centerOfMass": marks at the centre of mass of bodies, each and together, computed from the volumes and centres the engine sends with
// every body (BodyView.mass), so it asks the engine for nothing. With a material on every body the point is the centre of mass; otherwise every body weighs the same
// and the point is the centre of the volume.
import { boolean, optional } from "../../commands/params.ts";
import { bodyPick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildCenterOfMass } from "./content.ts";

export default defineAnalysis<"centerOfMass">({
  kind: "centerOfMass",
  glyph: "fnCentreOfMass",
  settings: {
    showValues: optional(boolean({ description: "Centre of mass: the coordinates and the volume beside the mark in the view." })),
    showInertia: optional(boolean({ description: "Centre of mass: the moments of inertia and principal axes in the properties." })),
    showEach: optional(boolean({ description: "Centre of mass: with several bodies the centre of each of them too, not only the one of all together." })),
  },
  startTarget: activeComponent,
  picks: { bodies: bodyPick() },
  needsFaces: false,
  // Nothing to ask: the model carries the numbers.
  plan: () => [],
  build: buildCenterOfMass,
});

// The analysis kind "section": the view cut open at a plane, one side hidden and the cut closed. What belongs to the target is cut as a whole; there is no list
// of single bodies. The picture is made by the 3D view (viewport/section-clip.ts); the engine only gives the exact area of the cut.
import { boolean, number, optional } from "../../commands/params.ts";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import type { SectionPlane } from "../../document/types.ts";
import { datumPick } from "../../steps/construction-common/pick.ts";
import { sectionPlaneParam } from "../common/params.ts";
import { planePick } from "../common/picks.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { defineAnalysis, type PickChange, type PickContext } from "../descriptor.ts";
import type { AnalysisOf } from "../types.ts";
import { buildSection, chosenPlane, planSection } from "./content.ts";

const plane = planePick<"section">("plane");

function choose(ctx: PickContext, entry: AnalysisOf<"section">, ref: EntityRef): PickChange<"section"> | null {
  const change = plane.choose(ctx, entry, ref);
  return change && "settings" in change && change.settings.plane ? { settings: { plane: chosenPlane(ctx, entry.target, change.settings.plane) } } : change;
}

export default defineAnalysis<"section">({
  kind: "section",
  glyph: "fnSection",
  settings: {
    plane: sectionPlaneParam,
    offset: optional(number({ min: -MAX_MODEL_EXTENT_MM, max: MAX_MODEL_EXTENT_MM, description: "Section: distance of the cut from the plane along its normal, in mm." })),
    flip: optional(boolean({ description: "true: the other way round." })),
    showCap: optional(boolean({ description: "Section: close the cut bodies with cap faces." })),
  },
  startTarget: () => ({ kind: "allBodies" }),
  // With one plane or flat face selected the section starts there; anything else leaves the default plane.
  startSettings(ctx) {
    const { doc, view, selection } = ctx;
    const [only, ...more] = selection;
    if (!only || more.length > 0) return {};
    const picked = datumPick(only, { bodies: view.bodies, timeline: doc.timeline });
    // A reference that serves as a plane is one of the kinds of SectionPlane.
    return "refusal" in picked || !picked.asPlane ? {} : { plane: chosenPlane(ctx, { kind: "allBodies" }, picked.asPlane as SectionPlane) };
  },
  picks: { plane: { ...plane, choose } },
  needsFaces: false,
  plan: planSection,
  build: buildSection,
});

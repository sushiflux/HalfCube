// The analysis kind "section": the view cut open at a plane, one side hidden and the cut closed. What belongs to the target is cut as a whole; there is no list
// of single bodies. The picture is made by the 3D view (viewport/section-clip.ts); the engine only gives the exact area of the cut.
import { boolean, number, optional } from "../../commands/params.ts";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import type { SectionPlane } from "../../document/types.ts";
import { datumPick } from "../../steps/construction-common/pick.ts";
import { sectionPlaneParam } from "../common/params.ts";
import { planePick } from "../common/picks.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildSection, planSection } from "./content.ts";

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
  startSettings({ doc, view, selection }) {
    const [only, ...more] = selection;
    if (!only || more.length > 0) return {};
    const picked = datumPick(only, { bodies: view.bodies, timeline: doc.timeline });
    // A reference that serves as a plane is one of the kinds of SectionPlane.
    return "refusal" in picked || !picked.asPlane ? {} : { plane: picked.asPlane as SectionPlane };
  },
  picks: { plane: planePick("plane") },
  needsFaces: false,
  plan: planSection,
  build: buildSection,
});

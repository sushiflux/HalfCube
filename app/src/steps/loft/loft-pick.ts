// What a click in the 3D view means while the loft dialog is open. Pure functions, run in Node; the command owns the state and the view.
//
//   - a closed area of a sketch is a section (a click on a chosen one takes it out again);
//   - a curve of a sketch on the outline of a chosen area sets that section's start point: the point the curve starts at (the first end of
//     a line, the start of an arc). The sections are matched from these points by arc length, never by what a curve is (US8872831B2,
//     assessment, not legal advice); a second click on the same curve takes the start point away again;
//   - any other curve of a sketch or edge of a body is a link of the guide (a rail, or the centre line), when a guide is chosen;
//   - a corner of a body or a construction point is a point section (the loft ends in it).
//
// A pick is turned into the reference the step stores AT ONCE, while the view still shows the model it was made in (chain-pick.ts says why).
import { curveElements } from "../../document/sketch-elements.ts";
import type { GeomRef, ProfileRef, SketchFeature } from "../../document/types.ts";
import { pickGeomRef, type GeomPickHost } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainElementOf, type ChainWorld } from "../common/chain-pick.ts";
import type { LoftSection } from "./loft-feature.ts";

/** The view numbers the curves of a sketch by the digits of their ids ("l6" is 6), unique within the sketch. */
const numberOf = (id: string): number => {
  const n = Number(id.slice(1));
  return Number.isInteger(n) ? n : -1;
};

/** The ids of the curves and pieces of the outer loop of a region key ("l1,l2,l3[p2~p7]|c1": l1, l2, l3[p2~p7]). */
export function outlineIds(region: string): string[] {
  return (region.split("|")[0] ?? "").split(",").filter((id) => id.length > 0);
}

/**
 * The sketch point a click on this curve sets as the start of the outline: where the curve starts (a line's first end, an arc's or a conic's
 * start), or where its piece on the outline starts when the region cut it there at a point. Null when the curve does not lie on the outline,
 * or has no start to give (a circle, an ellipse, a piece that starts at a crossing without a point).
 */
export function startPointOn(sketch: SketchFeature, region: string, curveId: string): string | null {
  const ids = outlineIds(region);
  if (ids.includes(curveId)) {
    const curve = curveElements(sketch.sketch).find((c) => c.id === curveId);
    if (!curve) return null;
    // Where each kind of curve starts in its list of points (sketch-elements.ts curvePoints); closed curves have no start.
    const at: Partial<Record<typeof curve.kind, number>> = { line: 0, arc: 1, ellipseArc: 3, conic: 0 };
    const index = at[curve.kind];
    return index === undefined ? null : (curve.points[index] ?? null);
  }
  // A piece of the curve: "<curve>[<from>~<to>]", from a point group or a crossing ("a*b", which is no point of the sketch).
  const piece = ids.find((id) => id.startsWith(`${curveId}[`));
  if (!piece) return null;
  const from = piece.slice(curveId.length + 1).split("~")[0] ?? "";
  return from.length > 0 && !from.includes("*") && !from.includes("#") ? from : null;
}

/** What a click did, or why it changed nothing. */
export type LoftClick =
  | { kind: "profile"; profile: ProfileRef }
  | { kind: "start"; section: number; start: GeomRef }
  | { kind: "guide"; ref: EntityRef }
  | { kind: "point"; point: GeomRef }
  | { kind: "refused"; why: LoftRefusal };

export type LoftRefusal =
  /** A curve of a chosen area's outline that has no start to give (a circle). */
  | "noStartPoint"
  /** A curve or an edge, but no guide is chosen (and it is no outline curve of a chosen area). */
  | "noGuide"
  /** Something that serves nothing here (a face, a body, a plane). */
  | "notUsable";

/** What the picks read: the shown model and the steps of the document (chain-pick.ts), and the type of a step by its id (a construction point is told apart by it). */
export interface LoftPickWorld extends ChainWorld {
  stepType: GeomPickHost["stepType"];
}

/** What a thing of the view is for the loft, given the sections chosen so far and the guide. The area itself comes as its profile ref. */
export function loftClick(ref: EntityRef, profile: ProfileRef | null, world: LoftPickWorld, sections: readonly LoftSection[], guide: "none" | "rails" | "centreLine"): LoftClick {
  if (profile) return { kind: "profile", profile };
  if (ref.kind === "sketch") {
    const step = world.timeline.find((f): f is SketchFeature => f.id === ref.sketchId && f.type === "sketch");
    const curve = step ? curveElements(step.sketch).find((c) => numberOf(c.id) === ref.entityId) : undefined;
    if (step && curve) {
      const index = sections.findIndex((s) => s.profile?.sketch === step.id && (outlineIds(s.profile.region).includes(curve.id) || outlineIds(s.profile.region).some((id) => id.startsWith(`${curve.id}[`))));
      if (index >= 0) {
        const point = startPointOn(step, sections[index]!.profile!.region, curve.id);
        return point ? { kind: "start", section: index, start: { kind: "sketchPoint", sketch: step.id, point } } : { kind: "refused", why: "noStartPoint" };
      }
    }
  }
  if (ref.kind === "sketch" || ref.kind === "edge") {
    if (guide === "none") return { kind: "refused", why: ref.kind === "edge" || "geom" in chainElementOf(ref, world) ? "noGuide" : "notUsable" };
    return { kind: "guide", ref };
  }
  // A 3D curve is a guide (a rail or the centre line) taken whole, never a point.
  if (ref.kind === "construction" && world.curves?.(ref.stepId)) return guide === "none" ? { kind: "refused", why: "noGuide" } : { kind: "guide", ref };
  if (ref.kind === "vertex" || ref.kind === "construction") {
    const r = pickGeomRef(ref, "point", { bodies: world.bodies, stepType: world.stepType });
    return r.ok ? { kind: "point", point: r.geom } : { kind: "refused", why: "notUsable" };
  }
  return { kind: "refused", why: "notUsable" };
}

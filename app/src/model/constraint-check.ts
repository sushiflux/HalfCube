// What the sketch editor refuses before it asks the engine, for the constraints that join several elements (curvature, polygon). The
// reading rules are the engine's (document/constraint-rules.ts); on top come the rules of curvature that the solver would answer with
// sketch_unsupported or sketch_conflicting, so a command or a script gets a sentence in the user's language and the sketch is never sent.
// The tools of the interface do not let the user pick what these rules refuse; they say the same sentences as their hint.
import { bundleBreak, elementKinds } from "../document/constraint-rules.ts";
import type { ConstraintKind, SketchData } from "../document/types.ts";
import { endPointsOf, shareEndPoint } from "./sketch-joints.ts";
import { Invalid } from "./sketch-shape.ts";

/**
 * Throws Invalid (with a code of model/sketch-shape.ts) when the constraint of this kind on these references cannot be made. Kinds other than
 * curvature and polygon are not judged here.
 */
export function checkBundleConstraint(s: SketchData, kind: ConstraintKind, refs: readonly string[]): void {
  const broken = bundleBreak(s, kind, refs);
  if (broken) throw new Invalid(broken.message, broken.code);
  if (kind !== "curvature") return;
  const [a, b] = refs as readonly [string, string];
  const kinds = elementKinds(s);
  const [ka, kb] = [kinds.get(a), kinds.get(b)];
  if (ka === undefined || kb === undefined) throw new Invalid(`Curvature joins two curves of the sketch; "${ka === undefined ? a : b}" is none.`, "curvatureNoJoint");
  const [endsA, endsB] = [endPointsOf(s, a), endPointsOf(s, b)];
  if (!endsA || !endsB) throw new Invalid(`"${endsA ? b : a}" has no ends (circle, ellipse, closed spline); curvature needs a shared end point.`, "curvatureNoEnds");
  // A line has no curvature, these curves never have none: the curvatures cannot be equal where they meet.
  const bent = (k: typeof ka): boolean => k === "arc" || k === "ellipseArc" || k === "conic";
  if ((ka === "line" && bent(kb)) || (kb === "line" && bent(ka))) {
    throw new Invalid(`A line has no curvature, "${ka === "line" ? b : a}" has some everywhere; they cannot have the same curvature where they meet.`, "curvatureLineCurved");
  }
  // The ends meet at one point: the same rule as the engine (model/sketch-joints.ts), which holds the constraint at that joint.
  if (!shareEndPoint(s, a, b)) {
    throw new Invalid(`"${a}" and "${b}" share no end point (the same point, or points joined by a coincident constraint); curvature needs one.`, "curvatureNoJoint");
  }
}

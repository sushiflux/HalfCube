// The state of a dimension, worked out from the value the user last accepted (`was`) and what the engine answers for its anchors. Nothing here is stored, and nothing
// that is lost is ever looked for or replaced by something alike. Pure functions.
import { anchorsOfDimension, isDerivedKind } from "../document/drawings.ts";
import type { DrawingDimension, DrawingView } from "../document/types.ts";
import { CHANGED_FROM_DEG } from "./angle.ts";
import type { Chamfer, ChamferLoss, ChamferRefusal } from "./chamfer.ts";
import { anchorRequestOf } from "./requests.ts";
import { printedNumber, sameNumber, type DimensionFormat } from "./tolerance.ts";
import { CHANGED_FROM_MM, type AnchorAnswers, type DimensionFinding, type DimensionState, type ShownBody } from "./types.ts";
import { measureDimension, type MeasuredGeometry, type ViewBasis } from "./viewspace.ts";

export interface DimensionReading extends DimensionFinding {
  /** Where it measures; absent while nothing can be measured. */
  readonly geometry?: MeasuredGeometry;
  /** Of a chamfer, in degrees, as `value`: the one last accepted while it cannot be measured. */
  readonly angle?: number;
  /** Of a chamfer that is measured: the ends of its line in the view. */
  readonly ends?: Chamfer["ends"];
  /** Of a lost chamfer whose face is still there. */
  readonly refusal?: ChamferLoss;
}

/** What was measured, with its line at the place of the face that is known to lie on it (AnchorAnswers.spot). */
export const onFace = (geometry: MeasuredGeometry, answers: AnchorAnswers | undefined): MeasuredGeometry =>
  answers?.spot && (geometry.kind === "spot" || (geometry.kind === "round" && geometry.along)) ? { ...geometry, u: answers.spot.u, v: answers.spot.v } : geometry;

/** The answers for a, b and more in one list, in the order of anchorsOfDimension; a missing one has not come yet. */
function answersOf(d: DrawingDimension, answers: AnchorAnswers | undefined) {
  const list = answers ? [answers.a, ...(d.b ? [answers.b] : []), ...(d.more ?? []).map((_, i) => answers.more?.[i])] : [];
  return anchorsOfDimension(d).map((_, i) => list[i]);
}

/**
 * `view` is the kind of the view the dimension belongs to, or how it looks at the model (view-basis.ts), which a section or a detail needs. lost: a body it names is not shown any more, a reference is gone or was cut into pieces, or the shapes have
 * no size of this kind (also when the others of a "4x" are not all of the same size any more). unknown: a body was not built, or the view takes no dimensions.
 * pending: no answer yet. `format`: how the sheet writes numbers; a value that is printed as another number than the accepted one has changed, however little it is. Absent:
 * only what is further off than the threshold counts. `chamfer`: what the lines of its view say of a chamfer; undefined while there are none.
 */
export function readDimension(d: DrawingDimension, view: DrawingView["kind"] | ViewBasis, bodies: readonly ShownBody[], answers: AnchorAnswers | undefined, format?: DimensionFormat, chamfer?: () => Chamfer | ChamferRefusal | undefined): DimensionReading {
  const still = (state: DimensionState): DimensionReading => ({ state, value: d.was, ...(d.kind === "chamfer" && d.wasAngle !== undefined ? { angle: d.wasAngle } : {}) });
  // A stored dimension of a pictorial view cannot be measured there; nothing about it is lost.
  if (view === "pictorial" || (typeof view === "string" && isDerivedKind(view))) return still("unknown");
  const alike = (kind: DrawingDimension["kind"], was: number, now: number, decimals?: number): boolean =>
    sameNumber(was, now, kind === "angle" ? CHANGED_FROM_DEG : CHANGED_FROM_MM, format && ((n) => printedNumber({ kind, decimals }, n, format)));
  const anchors = anchorsOfDimension(d);
  if (anchors.some((a) => anchorRequestOf(a, bodies) === null)) return still("lost");
  const results = answersOf(d, answers);
  const gone = (r: (typeof results)[number]): boolean => r?.state === "lost" || r?.state === "split";
  // Only one of the counted chamfers is gone: the dimension itself still has its face.
  if (results.some(gone)) return d.kind === "chamfer" && !gone(results[0]) ? { ...still("lost"), refusal: "notAlike" } : still("lost");
  if (results.some((r) => r === undefined)) return still("pending");
  if (results.some((r) => r!.state === "notBuilt")) return still("unknown");
  if (d.kind === "chamfer") {
    const found = chamfer?.();
    if (!found) return still("pending");
    if (typeof found === "string") return { ...still("lost"), refusal: found };
    if (d.more?.some((a) => a.kind !== "face" || !answers?.alike?.includes(a.face))) return { ...still("lost"), refusal: "notAlike" };
    // The decimals of the dimension are those of its length.
    const same = alike(d.kind, d.was, found.length, d.decimals) && alike("angle", d.wasAngle ?? found.angle, found.angle);
    return { state: same ? "ok" : "changed", value: found.length, angle: found.angle, ends: found.ends, geometry: { kind: "spot", ...found.middle, ...(found.other ? { other: found.other } : {}) } };
  }
  const shapes = results.map((r) => (r as Extract<typeof r, { state: "ok" }>).shape);
  const measured = measureDimension(d, view, shapes[0]!, d.b ? shapes[1] : undefined);
  if (!measured) return still("lost");
  for (const [i, anchor] of (d.more ?? []).entries()) {
    const other = measureDimension({ kind: d.kind, a: anchor }, view, shapes[1 + i]!, undefined);
    if (!other || !alike(d.kind, measured.value, other.value, d.decimals)) return still("lost");
  }
  const changed = !alike(d.kind, d.was, measured.value, d.decimals);
  return { state: changed ? "changed" : "ok", value: measured.value, geometry: onFace(measured.geometry, answers) };
}

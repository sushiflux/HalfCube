// A section that goes only as far as an axis: one half of the picture shows the part cut open, the other one from outside. What parts the two halves is the centre line
// and no edge, and neither of them shows what is hidden. How the engine is asked and how the axis follows the part stands in section.ts. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import type { DrawingAnchor, DrawingCut, DrawingHalf, DrawingHold } from "../document/types.ts";
import type { DrawingBox, DrawingShape } from "../engine/generated/protocol.ts";
import { centreStrokes, clearOf } from "./centre.ts";
import type { ViewLines } from "./curves.ts";
import type { PaperView } from "./dimension.ts";
import { EXTENSION_GAP } from "./paper.ts";
import { acrossOf, placeOf, reachOf, sectionBasis, sectionRequest } from "./section.ts";
import type { SceneBox, SceneOwner, SceneStroke } from "./types.ts";
import type { ViewBasis } from "./viewspace.ts";

/** Lengths nearer to each other than this, in mm of the model, are the same. */
const SAME = 1e-3;

/** Where the two halves meet in the picture of the section. */
export interface Seam {
  /** x: it stands upright at this u; y: it lies level at this v. */
  readonly axis: "x" | "y";
  readonly at: number;
  /** The side of it that is not cut. */
  readonly uncut: "below" | "above";
}

/** The seam of a section, null when it is cut from end to end. `from`: the kind of the view the line lies on. `cut`: as it lies now (followCut). */
export function seamOf(from: PlainViewKind, cut: DrawingCut): Seam | null {
  const { half } = cut;
  if (!half) return null;
  const { right, up } = sectionBasis(from, cut), { along } = sectionRequest(from, cut);
  // The line runs level or upright through the picture of its section, whatever its direction in the view it lies on.
  const u = along.x * right.x + along.y * right.y + along.z * right.z, v = along.x * up.x + along.y * up.y + along.z * up.z;
  const axis = Math.abs(u) > Math.abs(v) ? "x" : "y", way = (axis === "x" ? u : v) > 0 ? 1 : -1;
  return { axis, at: way * half.at + 0, uncut: (half.keep === "before") === (way > 0) ? "below" : "above" };
}

/** The centre line between the two halves, a little longer than the picture. `model`: the section on the sheet, for places of the model. `inTheWay`: the texts it makes way for. */
export function seamStrokes(owner: SceneOwner, seam: Seam, model: PaperView, inTheWay: readonly SceneBox[] = []): SceneStroke[] {
  const horizontal = seam.axis === "y", p = horizontal ? model.at(0, seam.at) : model.at(seam.at, 0);
  const [from, length] = horizontal ? [model.x, model.width] : [model.y, model.height];
  return centreStrokes(owner, clearOf([{ horizontal, at: horizontal ? p.y : p.x, from: from - EXTENSION_GAP, to: from + length + EXTENSION_GAP }], inTheWay));
}

/** The lines without the hidden ones, which neither half shows. */
export const seenOnly = <L extends ViewLines>(lines: L): L => ({ ...lines, lines: lines.lines.filter((line) => line.visible) });

/** Whether the picture reaches further on one side of the seam than on the other: then half of it cannot stand for the whole. `box`: the outline of the section. */
export function isUneven(seam: Seam, box: DrawingBox): boolean {
  const [low, high] = seam.axis === "x" ? [box.minU, box.maxU] : [box.minV, box.maxV];
  return Math.abs(seam.at - low - (high - seam.at)) > SAME;
}

/**
 * Whether the picture says by itself where it is cut: the line runs through the middle of the outline of the view it lies on, and the axis is the middle of the section. Then
 * the other view needs no cutting line. `mother`: the outline of that view, `section`: that of the section.
 */
export function standsAlone(cut: DrawingCut, seam: Seam, mother: DrawingBox, section: DrawingBox): boolean {
  const [low, high] = reachOf(mother, acrossOf(cut));
  return cut.legs.length === 1 && Math.abs(cut.legs[0]!.at - (low + high) / 2) <= SAME && !seamIssue(cut, mother) && !isUneven(seam, section);
}

/** Whether the axis still lies in the outline of the view the line lies on. nothing: the line ends before it reaches the part; everything: it runs through all of it. */
export function seamIssue(cut: DrawingCut, box: DrawingBox): "nothing" | "everything" | null {
  if (!cut.half) return null;
  const [low, high] = reachOf(box, cut.along), { at, keep } = cut.half;
  if (at > low + SAME && at < high - SAME) return null;
  return at <= low + SAME === (keep === "before") ? "everything" : "nothing";
}

/** The axis of a new half section where nothing round was clicked: the middle of the outline of the view the line lies on. */
export function middleAxis(cut: Pick<DrawingCut, "along">, box: DrawingBox): number {
  const [low, high] = reachOf(box, cut.along);
  return (low + high) / 2;
}

/** The side of a new half section that is not cut: the left or the upper one in its picture. `from`: the kind of the view the line lies on. */
export function usualKeep(from: PlainViewKind, cut: DrawingCut, axis: Pick<DrawingHalf, "at">): DrawingHalf["keep"] {
  const seam = seamOf(from, { ...cut, half: { at: axis.at, keep: "before" } });
  return seam && seam.uncut !== (seam.axis === "x" ? "below" : "above") ? "after" : "before";
}

/** The line as that of a new half section, which ends at the middle of the part. `box`: the outline of the view the line lies on. */
export function halfToMiddle(from: PlainViewKind, cut: DrawingCut, box: DrawingBox): DrawingCut {
  const at = middleAxis(cut, box);
  return { ...cut, half: { at, keep: usualKeep(from, cut, { at }) } };
}

/** The axis on a round edge or face; null when it is neither, or a round face whose axis does not cross the line at one place. `basis`: of the view the line lies on. */
export function axisOn(basis: ViewBasis, cut: Pick<DrawingCut, "along">, shape: DrawingShape, anchor: DrawingAnchor): { at: number; hold: DrawingHold } | null {
  if (shape.kind !== "circle" && shape.kind !== "cylinder") return null;
  const place = placeOf(basis, shape), { u, v } = cut.along;
  if (!place || (place.only && Math.abs(place.only.u * u + place.only.v * v) < 1 - 1e-6)) return null;
  return { at: place.u * u + place.v * v + 0, hold: { anchor, u: 0, v: 0 } };
}

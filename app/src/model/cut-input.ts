// What trim, extend and break (model/sketch-modify/{trim,extend,break}.ts) have in common: the input (which pieces of one curve stay), the
// parameters of the three commands that offer it, and the one way the pieces are cut (splitCurve of curve-rewrite.ts, then the cut ends of
// splines marked). The tools work out the pieces from the cuts the engine reports for the sketch (curve-cuts.ts); a script that knows the
// parameters of the cuts (the line from p1 to p2 is cut at 0.4 where it meets l2) can name them itself.
import { array, number, object, oneOf, optional, string, type ObjectOf } from "../commands/params.ts";
import type { ProjectedGeometry } from "../engine/generated/protocol.ts";
import type { CurvePieceSpec, FormulaUses, PieceEnd, SplitResult } from "./curve-rewrite.ts";
import { splitCurve } from "./curve-rewrite.ts";
import { MalformedInput, type ModifyDraft } from "./sketch-modify.ts";
import { markCutEnds } from "./sketch-shapes/spline.ts";

export interface CutInput {
  /** The curve that is cut: an own line, circle, arc, ellipse, elliptical arc, spline or conic of the sketch. */
  curve: string;
  /** The pieces of it that stay, in the order along the curve (a piece runs from its `from` end to its `to` end; across the seam on a closed curve). */
  pieces: readonly CurvePieceSpec[];
  /** The piece that keeps the curve's id. Absent: the one that holds the curve's start, else the first. */
  keep?: number;
  /** The fixed edges of the face the sketch lies on. Absent: the draft's own (ModifyDraft.projected). */
  projected?: ProjectedGeometry | null;
  /** How formulas use the sketch's dimensions (curve-rewrite.ts, formulaUses). Absent: the draft's (ModifyDraft.formulaUses), which names a dimension that formulas use and the change would remove. */
  formulaUses?: FormulaUses;
}

/** The pieces of the curve are cut as the input says; the cut ends of a fit point spline stay free of the natural end condition. */
export function cutCurve(draft: ModifyDraft, input: CutInput): SplitResult {
  const result = splitCurve(draft, {
    curve: input.curve,
    pieces: input.pieces,
    ...(input.keep !== undefined ? { keep: input.keep } : {}),
    ...(input.projected !== undefined ? { projected: input.projected } : {}),
    ...(input.formulaUses ? { formulaUses: input.formulaUses } : {}),
  });
  markCutEnds(draft, input.pieces, result);
  return result;
}

// ---------------------------------------------------------------------------------------------------------------------
// The parameters of the commands

const endParam = object(
  {
    at: oneOf(["start", "end", "cut"], { description: "start: the curve's start (a line's p1, an arc's start, a spline's first pole). end: its end. cut: a place on the curve, named by t." }),
    t: optional(
      number({
        description:
          "Only for a cut: the parameter on the curve. Line 0 at p1 and 1 at p2 (below 0 or above 1 beyond its ends); circle the angle in rad from +u, counter-clockwise; arc the angle in rad from its start; ellipse and elliptical arc the angle t of the whole ellipse in rad from its major axis, counter-clockwise; spline its knot parameter; conic 0 at start, 1 at end.",
      }),
    ),
    point: optional(string({ minLength: 1, description: "Only for a cut: the id of an existing point that lies there and becomes the end. Absent: a new point is made." })),
    boundary: optional(
      string({ minLength: 1, description: "Only for a cut: the id of the curve that ends the piece there; the new end point gets \"point on curve\" to it. Absent: nothing holds the end." }),
    ),
  },
  { description: "One end of a piece." },
);

/** The parameters every one of the three commands has; each adds its own description. */
export const cutParams = {
  curve: string({ minLength: 1, description: "Id of the curve to cut (own line, circle, arc, ellipse, elliptical arc, spline or conic of the open sketch; a text, projected geometry and a copy of a pattern cannot be cut)." }),
  pieces: array(object({ from: endParam, to: endParam }, { description: "A piece that stays: from one end to the other, along the curve." }), {
    minItems: 1,
    description: "The pieces of the curve that stay, in order along the curve. What lies between them goes (trim), what is added beyond an end is the extension (extend), or they are the curve's new parts (break).",
  }),
  keep: optional(number({ integer: true, min: 0, description: "Index of the piece that keeps the curve's id. Default: the piece that holds the curve's start, else the first." })),
};

type CutParams = ObjectOf<typeof cutParams>;

function endOf(p: ObjectOf<(typeof endParam)["shape"]>, where: string): PieceEnd {
  if (p.at !== "cut") return { at: p.at };
  if (p.t === undefined) throw new MalformedInput(`${where}: a cut needs its parameter t.`);
  return { at: "cut", t: p.t, ...(p.point !== undefined ? { point: p.point } : {}), ...(p.boundary !== undefined ? { boundary: p.boundary } : {}) };
}

/** The input of a cut from the checked parameters of a command; a cut without its parameter t throws (the command answers invalid parameters). */
export function cutInput(p: CutParams): CutInput {
  return {
    curve: p.curve,
    pieces: p.pieces.map((piece, i) => ({ from: endOf(piece.from, `pieces[${i}].from`), to: endOf(piece.to, `pieces[${i}].to`) })),
    ...(p.keep !== undefined ? { keep: p.keep } : {}),
  };
}

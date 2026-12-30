// A flat plate with round holes, seen from above, as ordinate dimensions and tables of holes are tested with: references, the sheet's way of writing numbers and the
// facts of the holes.
import type { DrawingDimension } from "../../../app/src/document/types.ts";
import { paperView, type PaperView } from "../../../app/src/drawing/dimension.ts";
import type { Ref } from "../../../app/src/drawing/features.ts";
import type { HoleSource } from "../../../app/src/drawing/full-hole.ts";
import type { DrawingFactsResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeOrdinate, isOrdinateRefusal, type Ordinate, type OrdinateInput } from "../../../app/src/drawing/by-hand/ordinate.ts";
import { basisOf } from "../../../app/src/drawing/viewspace.ts";
import { format, measure, words } from "./sheet-helpers.ts";

export const WIDTH = 100, HEIGHT = 70, DEEP = 8;
/** x, y and diameter; the plate of the chosen design. */
export const HOLES: readonly (readonly [number, number, number])[] = [[10, 10, 6.6], [10, 60, 6.6], [90, 60, 6.6], [90, 10, 6.6], [36, 35, 18], [66, 48, 8], [67.5, 22, 8]];

export const BODY = { body: "b1" };
export const TOP = basisOf("top");

const circle = (x: number, y: number, z: number, d: number) => ({ kind: "circle" as const, center: { x, y, z }, axis: { x: 0, y: 0, z: 1 }, radius: d / 2 });
export const holeRef = (name: string, x: number, y: number, d: number, z = DEEP): Ref => ({ anchor: { kind: "edge", at: BODY, edge: name }, shape: circle(x, y, z, d) });
export const cornerRef = (name: string, x: number, y: number): Ref => ({ anchor: { kind: "vertex", at: BODY, vertex: name }, shape: { kind: "point", at: { x, y, z: DEEP } } });
export const edgeRefOf = (name: string, ax: number, ay: number, bx: number, by: number): Ref => ({ anchor: { kind: "edge", at: BODY, edge: name }, shape: { kind: "line", start: { x: ax, y: ay, z: DEEP }, end: { x: bx, y: by, z: DEEP } } });

export const PLATE_HOLES: readonly Ref[] = HOLES.map(([x, y, d], i) => holeRef(`h${i + 1}`, x, y, d));
export const CORNER = cornerRef("v0", 0, 0);

export const paperOf = (factor = 2, x = 130, y = 40): PaperView => paperView({ minU: 0, minV: 0, maxU: WIDTH, maxV: HEIGHT }, x, y, factor);

export const inputOf = (over: Partial<OrdinateInput> = {}): OrdinateInput => ({ view: "z1", basis: TOP, paper: paperOf(), origin: [CORNER], holes: PLATE_HOLES, dimensions: [], numbers: new Map(), format, measure, ...over });

export function made(over: Partial<OrdinateInput> = {}): Ordinate {
  const result = makeOrdinate(inputOf(over));
  if (isOrdinateRefusal(result)) throw new Error(result.reason);
  return result;
}

export const withIds = (result: Ordinate, first = 10): DrawingDimension[] => result.dimensions.map((d, i) => ({ id: `z${first + i}`, ...d }));

/** Through holes with their rims on top (the name of the reference) and below. */
export function factsOf(holes: readonly (readonly [number, number, number])[] = HOLES): DrawingFactsResult {
  const rim = (x: number, y: number, z: number, d: number, edge: string) => ({ edge, shape: circle(x, y, z, d) });
  const openings = holes.flatMap(([x, y, d], i) =>
    ([[DEEP, "high", `h${i + 1}`], [0, "low", `l${i + 1}`]] as const).map(([z, looks, edge]) => ({ face: looks === "high" ? "top" : "bottom", axis: "z" as const, looks, form: "circle" as const, min: { x: x - d / 2, y: y - d / 2, z }, max: { x: x + d / 2, y: y + d / 2, z }, radius: d / 2, edges: [rim(x, y, z, d, edge)] })),
  );
  const rounds = holes.map(([x, y, d], i) => ({ axis: "z" as const, center: { x, y, z: 0 }, length: DEEP, radius: d / 2, inside: true, faces: [`wall${i + 1}`], edges: [rim(x, y, DEEP, d, `h${i + 1}`), rim(x, y, 0, d, `l${i + 1}`)] }));
  return { openings, rounds, levels: [], corners: [], unexplained: [], min: { x: 0, y: 0, z: 0 }, max: { x: WIDTH, y: HEIGHT, z: DEEP }, complete: true } as unknown as DrawingFactsResult;
}

export const sourceOf = (holes = HOLES, over: Partial<HoleSource> = {}): HoleSource => ({
  bodies: [{ body: "b1", path: [], name: "Platte" }],
  facts: factsOf(holes),
  timeline: [],
  threads: [],
  words: { deep: words.deep!, through: words.through!, depthOpen: words.depthOpen!, number: words.number, hole: { long: (v) => `${v} lang`, core: (v) => `Kernloch ${v}`, bore: (v) => `Senkung ${v}`, cone: (a, d) => `Kegel ${a} auf ${d}` } },
  ...over,
});

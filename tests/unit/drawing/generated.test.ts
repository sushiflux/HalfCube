// Many boards and blocks of several sizes with 0 to 12 cut-outs and holes: on A4 to A2 nothing lies on anything else, every number is that of the part, and what does
// not fit is said.
import { describe, expect, it } from "vitest";
import { makeSheet, renewSheet } from "../../../app/src/drawing/auto.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { viewAxes } from "../../../app/src/drawing/features.ts";
import { plainSheet } from "../../../app/src/document/drawings.ts";
import type { Drawing, DrawingDimension, DrawingSheet, Vec3 } from "../../../app/src/document/types.ts";
import type { DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { board, partOf, type Part } from "./generated-parts.ts";
import { counter, partInput } from "./sheet-helpers.ts";
import { clashes, outsideFrame } from "./scene-geometry.ts";

const SIZES: readonly Vec3[] = [
  { x: 2460, y: 600, z: 38 }, { x: 600, y: 400, z: 19 }, { x: 180, y: 120, z: 8 }, { x: 3000, y: 900, z: 40 }, { x: 320, y: 300, z: 220 }, { x: 900, y: 1800, z: 18 }, { x: 60, y: 45, z: 30 },
];
const PAPERS = ["A4", "A3", "A2"] as const;

/** The value a dimension must show, worked out from the shapes of its anchors alone. */
function expected(part: Part, sheet: DrawingSheet, d: DrawingDimension): number {
  const shape = (a: DrawingDimension["a"]): DrawingShape => {
    const result = part.answer(a);
    if (result.state !== "ok") throw new Error("an anchor of the part");
    return result.shape;
  };
  const a = shape(d.a);
  if (d.kind === "diameter" || d.kind === "radius") {
    if (a.kind !== "circle") throw new Error("a circle");
    return d.kind === "diameter" ? 2 * a.radius : a.radius;
  }
  const view = plainSheet(sheet).views.find((v) => v.id === d.view)!.kind;
  const { axis } = viewAxes(view)[d.axis === "horizontal" ? "h" : "v"];
  const at = (s: DrawingShape, other: number | undefined): number => {
    if (s.kind === "line") return s.start[axis];
    if (s.kind === "circle") return s.center[axis];
    if (s.kind === "plane") return s.at[axis];
    if (s.kind === "range") return d.a.kind === "extent" && other === undefined ? (d.a.end === "low" ? s.low : s.high) : d.b?.kind === "extent" && d.b.end === "low" ? s.low : s.high;
    throw new Error(`no place for ${s.kind}`);
  };
  const first = at(a, undefined);
  return Math.abs(at(shape(d.b!), first) - first);
}

/** What is wrong with a sheet, as sentences; nothing for a good one. `chosen`: paper and scale are the program's own choice. */
function problems(part: Part, sheet: DrawingSheet, scene: SheetScene, way: Drawing["way"], chosen = false): string[] {
  const kinds = scene.warnings.map((w) => w.kind);
  if (kinds.includes("doesNotFit")) return chosen ? ["the program's own choice does not fit"] : [];
  const out = [...clashes(scene), ...outsideFrame(scene).map((what) => `outside the frame: ${what}`)];
  out.push(...kinds.filter((k) => k !== "tooFine" && k !== "openingWithoutDimension").map((k) => `warning ${k}`));
  for (const d of sheet.dimensions) {
    const shown = scene.dimensions.get(d.id)!;
    const value = expected(part, sheet, d);
    if (Math.abs(shown.value - value) > 1e-6) out.push(`${shown.text} shows ${shown.value}, the part has ${value}`);
    const digits = shown.text.replace(/[()]/g, "").replace(/^\d+× /, "").replace(/^[⌀R]/, "");
    if (digits !== String(Math.round(value * 1000) / 1000).replace(".", ",")) out.push(`the text ${shown.text} is not ${value}`);
  }
  // The usual boards, as far as the cap lets them: every opening dimensioned, without the hint.
  if (chosen && part.board.cuts.length <= 6 && kinds.length > 0) out.push(`a hint on a usual board: ${kinds.join()}`);
  // An opening without a dimension never goes unsaid: it is in the table, or the sheet says it is too fine.
  if (kinds.includes("openingWithoutDimension") && !kinds.includes("tooFine")) out.push("an opening is left out without a word");
  if (!kinds.includes("openingWithoutDimension") && way !== "table" && part.board.cuts.length > 0 && sheet.dimensions.length <= 2) out.push("no dimensions for the openings");
  return out;
}

describe("generated boards and blocks", () => {
  it.each([
    // A 27 mm feature at 1:5 is just as wide as the arrows need: planner and sheet have to decide the same.
    { way: "chain" as const, count: 5, size: { x: 320, y: 300, z: 220 }, seed: 159 },
    // Two leaders that would run along the same straight line.
    { way: "base" as const, count: 8, size: { x: 3000, y: 900, z: 40 }, seed: 251 },
  ])("keeps apart what once lay on each other: $way, seed $seed", ({ way, count, size, seed }) => {
    const part = partOf(board(size, count, seed));
    const sheet = makeSheet({ way, bodies: part.bodies, low: part.facts.min, high: part.facts.max, facts: part.facts, newId: counter() });
    expect(clashes(buildScene(partInput(part, sheet, way)))).toEqual([]);
  });

  const cases = Array.from({ length: 52 }, (_, i) => ({
    size: SIZES[i % SIZES.length]!,
    count: i % 13,
    seed: 1000 + i * 7,
    way: (["base", "base", "chain", "table"] as const)[Math.floor(i / 13)]!,
  }));

  it.each(cases)("$way, $count openings in $size.x × $size.y × $size.z", ({ size, count, seed, way }) => {
    const part = partOf(board(size, count, seed));
    const { min: low, max: high } = part.facts;
    const made = makeSheet({ way, bodies: part.bodies, low, high, facts: part.facts, newId: counter() });
    expect(problems(part, made, buildScene(partInput(part, made, way)), way, true)).toEqual([]);
    // One of the three paper sizes by the case, so that all of them are met across the run.
    const paper = PAPERS[seed % 3]!;
    const id = counter();
    const on = renewSheet({ ...made, paper }, { way, bodies: part.bodies, low, high, facts: part.facts, newId: () => `r${id()}` });
    expect(problems(part, on, buildScene(partInput(part, on, way)), way)).toEqual([]);
  });

  it("keeps only the outer sizes and lists the openings when a view would get more than 40 dimensions, and says so", () => {
    const part = partOf(board({ x: 2000, y: 1000, z: 19 }, 30, 5));
    const { min: low, max: high } = part.facts;
    const sheet = makeSheet({ way: "base", bodies: part.bodies, low, high, facts: part.facts, newId: counter() });
    const scene = buildScene(partInput(part, sheet));
    expect(sheet.dimensions.length).toBeLessThanOrEqual(4);
    expect(scene.warnings.map((w) => w.kind)).toContain("tooFine");
    expect(clashes(scene)).toEqual([]);
  });

  it("dimensions the same place once", () => {
    const cut = { form: "rectangle" as const, x: 100, width: 200, depth: 100, radius: 0 };
    const part = partOf({ size: { x: 600, y: 500, z: 19 }, cuts: [{ ...cut, y: 60 }, { ...cut, y: 300 }] });
    const sheet = makeSheet({ way: "base", bodies: part.bodies, low: part.facts.min, high: part.facts.max, facts: part.facts, newId: counter() });
    const scene = buildScene(partInput(part, sheet));
    const horizontal = sheet.dimensions.filter((d) => d.axis === "horizontal" && sheet.views.find((v) => v.id === d.view)!.kind === "top").map((d) => scene.dimensions.get(d.id)!.text);
    expect(horizontal.sort()).toEqual(["100", "200", "600"]);
  });

  it("says where nothing usual fits", () => {
    const part = partOf(board({ x: 2460, y: 600, z: 38 }, 2, 3));
    const sheet = makeSheet({ way: "base", bodies: part.bodies, low: part.facts.min, high: part.facts.max, facts: part.facts, newId: counter() });
    const fixed: DrawingSheet = { ...sheet, paper: "A4", scale: { paper: 1, model: 1 } };
    expect(buildScene(partInput(part, fixed)).warnings.map((w) => w.kind)).toContain("doesNotFit");
  });
});

// What must not turn into a wrong number: the depth of a drilled hole (the facts reach to the tip), material right behind the middle, and openings seen from two sides.
import { describe, expect, it } from "vitest";
import { makeSheet } from "../../../app/src/drawing/auto.ts";
import { openingsOf } from "../../../app/src/drawing/features.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { DrawingFactsResult, DrawingOpening, DrawingRound, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { board, partOf, type Part } from "./generated-parts.ts";
import { counter, partInput } from "./sheet-helpers.ts";
import { clashes } from "./scene-geometry.ts";

const HEIGHT = 30;

interface Hole {
  readonly name: string;
  readonly x: number;
  readonly from: "top" | "bottom";
  /** Of the cylinder. */
  readonly length: number;
  /** What the facts call the depth; absent: through. */
  readonly depth?: number | undefined;
}

/** A plate with holes of 10 mm diameter made by hand, as the engine would describe them. */
function plate(holes: readonly Hole[], more: Partial<DrawingFactsResult> = {}): Part {
  const part = partOf(board({ x: 200, y: 100, z: HEIGHT }, 0, 1));
  const shapes = new Map<string, DrawingShape>();
  const openings: DrawingOpening[] = [];
  const rounds: DrawingRound[] = [];
  for (const hole of holes) {
    const at = hole.from === "top" ? HEIGHT : 0;
    const floor = hole.from === "top" ? HEIGHT - hole.length : hole.length;
    const rim = (z: number) => {
      const shape: DrawingShape = { kind: "circle", center: { x: hole.x, y: 40, z }, axis: { x: 0, y: 0, z: 1 }, radius: 5 };
      shapes.set(`${hole.name}:${z}`, shape);
      return { edge: `${hole.name}:${z}`, shape };
    };
    openings.push({ face: hole.from, axis: "z", looks: hole.from === "top" ? "high" : "low", form: "circle", min: { x: hole.x - 5, y: 35, z: at }, max: { x: hole.x + 5, y: 45, z: at }, radius: 5, ...(hole.depth === undefined ? {} : { depth: hole.depth }), edges: [rim(at)] });
    rounds.push({ axis: "z", center: { x: hole.x, y: 40, z: Math.min(at, floor) }, length: hole.length, radius: 5, inside: true, faces: [`${hole.name}:wall`], edges: [rim(at), rim(floor)] });
  }
  return {
    ...part,
    facts: { ...part.facts, openings, rounds, ...more },
    answer: (anchor) => {
      const shape = anchor.kind === "edge" ? shapes.get(anchor.edge) : undefined;
      return shape ? { state: "ok", shape } : part.answer(anchor);
    },
  };
}

function sheetOf(part: Part) {
  const sheet = makeSheet({ way: "base", bodies: part.bodies, low: part.facts.min, high: part.facts.max, facts: part.facts, newId: counter() });
  const scene = buildScene(partInput(part, sheet));
  // Heights and depths: the upright dimensions of the front view and of the view from the left.
  const sideways = new Set(sheet.views.filter((v) => v.kind !== "top").map((v) => v.id));
  const upright = sheet.dimensions.filter((d) => sideways.has(d.view) && d.axis === "vertical").map((d) => scene.dimensions.get(d.id)!.text);
  const diameters = [...scene.dimensions.values()].map((d) => d.text).filter((t) => t.includes("⌀"));
  return { sheet, scene, upright: upright.sort((a, b) => Number(a) - Number(b)), diameters: diameters.sort() };
}

describe("holes", () => {
  it("states the cylinder of a drilled hole, not the way to its tip, even where a face lies at the depth of the tip", () => {
    // Tip 3 mm below the cylinder of 12 mm; a face elsewhere lies exactly there, 15 mm down.
    const part = plate([{ name: "drill", x: 50, from: "top", length: 12, depth: 15 }]);
    const levels = [...part.facts.levels, { axis: "z" as const, at: HEIGHT - 15, faces: ["elsewhere"], edges: [] }];
    const { diameters, scene } = sheetOf({ ...part, facts: { ...part.facts, levels } });
    expect(diameters).toEqual(["⌀10 × 12 tief"]);
    expect([...scene.dimensions.values()].every((d) => d.state === "ok")).toBe(true);
    expect(clashes(scene)).toEqual([]);
  });

  it("states no depth where material lies right behind the middle", () => {
    const { diameters, scene } = sheetOf(plate([{ name: "groove", x: 50, from: "top", length: 12, depth: 0 }]));
    expect(diameters).toEqual(["⌀10, Tiefe offen"]);
    expect(scene.warnings).toContainEqual(expect.objectContaining({ kind: "openingWithoutDimension", missing: "depth" }));
  });

  it("dimensions a through opening once, though it is seen from both sides", () => {
    const part = plate([{ name: "a", x: 50, from: "top", length: HEIGHT }, { name: "b", x: 50, from: "bottom", length: HEIGHT }]);
    expect(openingsOf(part.facts)).toHaveLength(1);
    const { scene, upright } = sheetOf(part);
    expect(upright).toEqual(["30"]);
    expect([...scene.dimensions.values()].map((d) => d.text).filter((t) => t.includes("⌀"))).toEqual(["⌀10"]);
    expect([...scene.dimensions.values()].filter((d) => d.text === "50")).toHaveLength(1);
  });

  it("keeps two blind holes from opposite sides apart", () => {
    const part = plate([{ name: "a", x: 50, from: "top", length: 8, depth: 8 }, { name: "b", x: 50, from: "bottom", length: 11, depth: 11 }]);
    expect(openingsOf(part.facts)).toHaveLength(2);
    const { sheet, diameters } = sheetOf(part);
    expect(diameters).toEqual(["⌀10 × 11 tief", "⌀10 × 8 tief"]);
    expect(sheet.views.map((v) => v.kind)).toEqual(["top", "front", "left", "bottom"]);
  });

  it("says so where the lists of the facts were cut, and where faces have no rule", () => {
    const cut = sheetOf(plate([{ name: "a", x: 50, from: "top", length: HEIGHT }], { complete: false }));
    expect(cut.scene.warnings.map((w) => w.kind)).toContain("tooFine");
    const slopes = sheetOf(plate([], { unexplained: [{ surface: "cone", count: 2, faces: ["c1", "c2"] }] }));
    expect(slopes.scene.warnings).toEqual([{ kind: "unexplained", faces: 2 }]);
  });

  it("takes the end of the body where a level has neither face nor edge", () => {
    const part = plate([]);
    const levels = part.facts.levels.map((l) => (l.axis === "x" ? { ...l, faces: [], edges: [] } : l));
    const { sheet, scene } = sheetOf({ ...part, facts: { ...part.facts, levels } });
    const width = sheet.dimensions.find((d) => scene.dimensions.get(d.id)!.text === "200")!;
    expect([width.a.kind, width.b!.kind]).toEqual(["extent", "extent"]);
    expect(scene.dimensions.get(width.id)!.state).toBe("ok");
  });
});

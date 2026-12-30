// An exploded view on a sheet: every shown body stands where the 3D view puts it, the ways of the parts are lines, and a line is seen where no part stands in front of it.
import { describe, expect, it } from "vitest";
import { explodedPlacements, explodeSceneOf, sceneDisplacements } from "../../../app/src/assembly/explode-scene.ts";
import { guideLinesOf } from "../../../app/src/assembly/explode.ts";
import { applyPlacement } from "../../../app/src/assembly/placement.ts";
import { quatOf, tupleOf } from "../../../app/src/assembly/doc-vectors.ts";
import type { DrawingTarget, HalfCubeDocument, Vec3 } from "../../../app/src/document/types.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { canExplode, explodedEntries, guidePieces, guideStrokes, type ExplodedInput, type GuideWay } from "../../../app/src/drawing/exploded.ts";
import { viewRequestOf } from "../../../app/src/drawing/requests.ts";
import { engineBodies, shownEntries, type ShownEntry } from "../../../app/src/drawing/shown.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { commandProblems } from "../engine/helpers/schema.ts";

// h1 "Halter" (h2 lies in its space) at i1 and, inside h3 "Baugruppe", at i2 (turned, held); h3 at i3 and i4; h4 "Deckel" without a place of its own; b5 at the top.
const doc = occurrenceBase();
const model = { endedBodies: [], steps: [] };
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
type Block = Pick<BodyView, "id" | "bbox" | "mesh">;

/** A block between two corners with the triangles of its six sides. */
function block(id: string, min: Vec3, max: Vec3): Block {
  const corner = (i: number) => [i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z];
  const indices = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]);
  const mesh = { positions: Float32Array.from(Array.from({ length: 8 }, (_, i) => corner(i)).flat()), indices: Uint32Array.from(indices) };
  return { id, bbox: { min, max }, mesh: mesh as unknown as BodyView["mesh"] };
}
const cube = (id: string, x: number): Block => block(id, v(x, 0, 0), v(x + 10, 10, 10));
const bodies = [cube("b1", 0), cube("b2", 20), cube("b4", -40), cube("b5", 60)];
const root: DrawingTarget = { kind: "component", component: "root" };
const inputOf = (target: DrawingTarget = root, of: HalfCubeDocument = doc, over: Partial<ExplodedInput> = {}): ExplodedInput => ({ doc: of, target, entries: shownEntries(of, target, model), bodies, frames: new Map(), ...over });
const nameOf = (e: { body: string; path?: readonly string[] | undefined }): string => [...(e.path ?? []), e.body].join("/");
const placed = (e: ShownEntry, p: Vec3): Vec3 => {
  const [x, y, z] = e.place ? applyPlacement({ move: tupleOf(e.place.move), turn: quatOf(e.place.turn) }, tupleOf(p)) : tupleOf(p);
  return v(x, y, z);
};

describe("where the parts stand", () => {
  const scene = explodeSceneOf({ doc, places: scenePlaces(doc), active: { component: "root", path: "" }, boxOf: (id) => bodies.find((b) => b.id === id)?.bbox, frames: new Map(), depth: "all" });

  it.each([0.25, 1])("at %s of the way each body is where the 3D view shows it", (amount) => {
    const input = inputOf(), { entries, ways } = explodedEntries(input, { amount }), there = explodedPlacements(scene, sceneDisplacements(scene, amount));
    expect(entries.map(nameOf)).toEqual(input.entries.map(nameOf));
    expect(ways).toEqual([]);
    const at = (e: ShownEntry) => there.get(sceneIdOf(e.body, e.path.join("/")));
    const moved = entries.filter(at), still = entries.filter((e) => !at(e));
    expect(still.every((e) => input.entries.includes(e))).toBe(true);
    for (const e of moved) {
      const [x, y, z] = applyPlacement(at(e)!, [1, 2, 3]), p = placed(e, v(1, 2, 3));
      expect([p.x, p.y, p.z]).toEqual([x, y, z].map((n) => expect.closeTo(n, 9)));
    }
    expect(moved.length).toBeGreaterThan(4);
  });

  it("all the way together nothing is touched, and the engine is asked as for the plain view", () => {
    const input = inputOf(), { entries } = explodedEntries(input, { amount: 0, guides: true });
    entries.forEach((e, i) => expect(e).toBe(input.entries[i]));
    expect(engineBodies(entries)).toEqual(engineBodies(input.entries));
    const apart = engineBodies(explodedEntries(input, { amount: 1 }).entries);
    expect(apart.at).toHaveLength(input.entries.length);
    expect(commandProblems({ type: "drawing.views", id: 1, ...apart, views: [viewRequestOf("pictorial")] })).toEqual([]);
  });

  it("a drawing of one assembly counts from its own space, wherever that is placed", () => {
    const target: DrawingTarget = { kind: "component", component: "h1" }, input = inputOf(target), apart = explodedEntries(input, { amount: 1 }).entries;
    expect(apart.map(nameOf)).toEqual(["b1", "b2"]);
    // Along the line through the two, away from their middle, in the coordinates of the part itself.
    const [b1, b2] = apart.map((e) => placed(e, v(0, 0, 0))) as [Vec3, Vec3];
    expect([b1.y, b1.z, b2.y, b2.z].every((n) => Math.abs(n) < 1e-9)).toBe(true);
    expect(b1.x).toBeLessThan(-1);
    expect(b2.x).toBeGreaterThan(1);
  });

  it("a body the drawing leaves out still counts for where the others go, but is not there", () => {
    const all = explodedEntries(inputOf(), { amount: 1, guides: true }), without = { body: "b5" };
    const fewer = explodedEntries(inputOf(root, doc, { entries: shownEntries(doc, root, model, [without]) }), { amount: 1, guides: true });
    expect(fewer.entries).toEqual(all.entries.filter((e) => e.body !== "b5"));
    expect(fewer.ways.every((w) => w.bodies.every((b) => b.body !== "b5"))).toBe(true);
    expect(fewer.ways.length).toBe(all.ways.filter((w) => w.bodies.some((b) => b.body !== "b5")).length);
  });

  it("only an assembly can be drawn apart", () => {
    expect([canExplode(inputOf()), canExplode(inputOf({ kind: "component", component: "h1" }))]).toEqual([true, true]);
    expect(canExplode(inputOf({ kind: "body", body: "b1" }))).toBe(false);
    expect(canExplode(inputOf(root, doc, { entries: shownEntries(doc, root, model).slice(0, 1) }))).toBe(false);
    // Nothing is built: there is nothing that could move.
    expect(canExplode(inputOf(root, doc, { bodies: [] }))).toBe(false);
    const alone = inputOf({ kind: "body", body: "b1" });
    expect(explodedEntries(alone, { amount: 1, guides: true })).toEqual({ entries: alone.entries, ways: [] });
  });
});

describe("the ways", () => {
  it("are the guide lines of the 3D view, each with the bodies that came along it", () => {
    const scene = explodeSceneOf({ doc, places: scenePlaces(doc), active: { component: "root", path: "" }, boxOf: (id) => bodies.find((b) => b.id === id)?.bbox, frames: new Map(), depth: "all" });
    const { ways } = explodedEntries(inputOf(), { amount: 1, guides: true }), lines = guideLinesOf(scene.plan, sceneDisplacements(scene, 1));
    expect(ways.map((w) => [tupleOf(w.from), tupleOf(w.to)])).toEqual(lines.map((l) => [l.from, l.to]));
    expect(ways.length).toBeGreaterThan(1);
    const whole = lines.findIndex((l) => l.id === "i3");
    expect(ways[whole]!.bodies.map(nameOf).sort()).toEqual(["i3/i2/b1", "i3/i2/b2"]);
    for (const w of ways) expect(w.bodies.length).toBeGreaterThan(0);
  });

  it("one goes when all its bodies are to have none, the others stay", () => {
    const { ways } = explodedEntries(inputOf(), { amount: 1, guides: true });
    for (const way of ways) {
      const left = explodedEntries(inputOf(), { amount: 1, guides: true, noGuide: [...way.bodies] }).ways;
      const names = new Set(way.bodies.map(nameOf));
      expect(left).toEqual(ways.filter((w) => !w.bodies.every((b) => names.has(nameOf(b)))));
    }
    expect(explodedEntries(inputOf(), { amount: 1 }).ways).toEqual([]);
  });
});

describe("what is seen of a way", () => {
  const front = basisOf("front");
  const way = (from: Vec3, to: Vec3): GuideWay => ({ from, to, bodies: [{ body: "b9" }] });
  const entry = (body: string, move?: Vec3): ShownEntry => ({ body, path: [], name: body, ...(move ? { place: { move, turn: { x: 0, y: 0, z: 0, w: 1 } } } : {}) });
  /** From the front, y grows away from the eye. */
  const wall = block("b1", v(20, 0, 0), v(40, 10, 50));
  const spans = (ways: readonly GuideWay[], entries: readonly ShownEntry[], of: readonly Block[]) => guidePieces(front, ways, entries, of).map((p) => [p.from.u, p.to.u].map((n) => Math.round(n * 100) / 100));

  it("runs behind a part and in front of one, and out of the middle of one", () => {
    const at = (y: number, from = 0, to = 100) => way(v(from, y, 25), v(to, y, 25));
    expect(spans([at(20)], [entry("b1")], [wall])).toEqual([[0, 20], [40, 100]]);
    expect(spans([at(-5)], [entry("b1")], [wall])).toEqual([[0, 100]]);
    expect(spans([at(5, 30)], [entry("b1")], [wall])).toEqual([[40, 100]]);
    // Along the face that looks at the eye it is seen.
    expect(spans([at(0)], [entry("b1")], [wall])).toEqual([[0, 100]]);
    expect(spans([at(20, 22, 38)], [entry("b1")], [wall])).toEqual([]);
    // Two parts one behind the other, and the part at another place.
    expect(spans([at(20)], [entry("b1"), entry("b2")], [wall, block("b2", v(30, 5, 0), v(60, 6, 50))])).toEqual([[0, 20], [60, 100]]);
    expect(spans([at(20)], [entry("b1", v(30, 0, 0))], [wall])).toEqual([[0, 50], [70, 100]]);
  });

  it("is seen through an opening, and comes through a face where it does", () => {
    // Four bars around an opening from 40 to 60.
    const bars = [block("b1", v(20, 0, 0), v(40, 5, 100)), block("b2", v(60, 0, 0), v(80, 5, 100)), block("b3", v(40, 0, 0), v(60, 5, 20)), block("b4", v(40, 0, 80), v(60, 5, 100))];
    const joined: Block = {
      ...bars[0]!,
      mesh: { positions: Float32Array.from(bars.flatMap((b) => [...b.mesh.positions])), indices: Uint32Array.from(bars.flatMap((b, i) => [...b.mesh.indices].map((n) => n + 8 * i))) } as unknown as BodyView["mesh"],
    };
    expect(spans([way(v(0, 20, 50), v(100, 20, 50))], [entry("b1")], [joined])).toEqual([[0, 20], [40, 60], [80, 100]]);
    // Slanting towards the eye: behind the front of the wall up to half of the way.
    expect(spans([way(v(20, 10, 25), v(40, -10, 25))], [entry("b1")], [wall])).toEqual([[30, 40]]);
  });

  it("is not drawn at all when it starts on the picture of its own part", () => {
    const own = (from: Vec3, to: Vec3): GuideWay => ({ from, to, bodies: [{ body: "b1" }] });
    // It would only run across the face of the wall and end a little beside it, or behind it.
    for (const y of [-5, 20]) expect(spans([own(v(30, y, 25), v(100, y, 25))], [entry("b1")], [wall])).toEqual([]);
    // Starting beside its part it leads from somewhere to it.
    expect(spans([own(v(0, -5, 25), v(30, -5, 25))], [entry("b1")], [wall])).toEqual([[0, 30]]);
    // The face of another part under its start takes nothing from it.
    expect(spans([own(v(30, -5, 25), v(100, -5, 25))], [entry("b2")], [block("b2", v(20, 0, 0), v(40, 10, 50))])).toEqual([[30, 100]]);
  });

  it("a body without triangles hides nothing, and no body breaks a line it only touches in the picture", () => {
    expect(spans([way(v(0, 20, 25), v(100, 20, 25))], [entry("b7")], [wall])).toEqual([[0, 100]]);
    expect(spans([way(v(0, 20, 60), v(100, 20, 60))], [entry("b1")], [wall])).toEqual([[0, 100]]);
    expect(guidePieces(front, [], [entry("b1")], [wall])).toEqual([]);
  });

  it("at any slant: a point of a line is seen exactly where no block lies between it and the eye", () => {
    const basis = basisOf("pictorial"), { towards } = basis;
    const blocks = [block("b1", v(0, 0, 0), v(30, 20, 10)), block("b2", v(-20, 30, 5), v(10, 60, 40)), block("b3", v(25, -30, -20), v(45, -10, 60))];
    let n = 7;
    const next = () => (n = (n * 16807) % 2147483647) / 2147483647;
    /** Whether the way from a point to the eye meets a block. */
    const hidden = (p: Vec3) =>
      blocks.some(({ bbox: { min, max } }) => {
        let low = 0.01, high = Infinity;
        for (const k of ["x", "y", "z"] as const) {
          const [a, b] = [(min[k] - p[k]) / towards[k], (max[k] - p[k]) / towards[k]];
          [low, high] = [Math.max(low, Math.min(a, b)), Math.min(high, Math.max(a, b))];
        }
        return low < high;
      });
    let both = 0;
    for (let i = 0; i < 200; i++) {
      const point = () => v(next() * 120 - 50, next() * 120 - 50, next() * 100 - 40), [from, to] = [point(), point()];
      const pieces = guidePieces(basis, [{ from, to, bodies: [] }], blocks.map((b) => entry(b.id)), blocks), p = toView(basis, from), q = toView(basis, to), long = Math.hypot(q.u - p.u, q.v - p.v);
      const share = (x: { u: number; v: number }) => Math.hypot(x.u - p.u, x.v - p.v) / long, seen = pieces.map((x) => [share(x.from), share(x.to)] as const);
      if (seen.length > 0 && !(seen.length === 1 && seen[0]![1] - seen[0]![0] > 0.999)) both++;
      for (let k = 0; k <= 50; k++) {
        const t = k / 50;
        // Right at the end of a piece rounding decides.
        if (seen.some(([a, b]) => Math.min(Math.abs(t - a), Math.abs(t - b)) < 1e-3)) continue;
        const at = v(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t);
        expect({ i, t, seen: seen.some(([a, b]) => t > a && t < b) }).toEqual({ i, t, seen: !hidden(at) });
      }
    }
    expect(both).toBeGreaterThan(50);
  });

  it("is drawn as a thin chain line for whoever it belongs to; what would only be a dot is left out", () => {
    const paper = paperView({ minU: 0, minV: 0, maxU: 100, maxV: 50 }, 10, 20, 0.5);
    const pieces = [{ from: { u: 0, v: 50 }, to: { u: 100, v: 0 }, way: 1 }, { from: { u: 0, v: 0 }, to: { u: 0.9, v: 0 }, way: 0 }];
    const marks = guideStrokes(pieces, paper, (n) => ({ kind: "view", id: `z${n}` }));
    expect(marks).toEqual([{ kind: "stroke", owner: { kind: "view", id: "z1" }, width: 0.25, curves: [{ kind: "line", start: { x: 10, y: 20 }, end: { x: 60, y: 45 } }], dash: expect.any(Array) }]);
  });
});

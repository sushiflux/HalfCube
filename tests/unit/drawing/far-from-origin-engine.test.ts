// The same part far from the origin gives the same sheet: every kind of dimension, notes, numbers, sections, details and shortened views, on answers of the real engine.
// Once moved by a step, once at a placed occurrence, once at a turned one, and once linked from a file.
import { afterEach, expect, it } from "vitest";
import { applyPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { isPlainView } from "../../../app/src/document/drawings.ts";
import type { DrawingView, HalfCubeDocument, Vec3 } from "../../../app/src/document/types.ts";
import type { SceneMark, SheetScene } from "../../../app/src/drawing/types.ts";
import { basisOf, toView, type ViewKind } from "../../../app/src/drawing/viewspace.ts";
import type { BodyEdge, BodyFace } from "../../../app/src/engine/generated/protocol.ts";
import { hostDocument, linkInto } from "../../fixtures/links/linked-document.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { blocks, bodyOf, drawingOnEngine, type OnEngine } from "./blocks-engine.ts";
import { plateDocument } from "./real-parts.ts";

const SLOW = 120_000;
const FAR = { x: 2000, y: -3000, z: 500 } as const;
/** Near, but not where it was built: for a body at another place the engine states no facts, so its drawing has fewer dimensions of its own. */
const NEAR = { x: 10, y: 20, z: 5 } as const;
const mm = (value: number) => ({ value, unit: "mm" as const });
type P = readonly [number, number, number];

/** A plate of 240 × 120 × 40 with a slanted end, a pocket of 15 from below, a hole down through it, one through it from the front, and a round pin on top. */
function part(component: string, more: unknown[] = []): HalfCubeDocument {
  const sketch = (id: string, plane: unknown, points: readonly (readonly [number, number])[], r?: number) => {
    const n = 100 * Number(id.slice(1));
    return {
      id, type: "sketch", name: id, component, visible: false, plane,
      sketch: {
        points: points.map(([x, y], i) => ({ id: `p${n + i}`, x, y })),
        lines: r ? [] : points.map((_, i) => ({ id: `l${n + i}`, p1: `p${n + i}`, p2: `p${n + ((i + 1) % points.length)}`, construction: false })),
        circles: r ? [{ id: `c${n}`, center: `p${n}`, radius: r, construction: false }] : [],
        constraints: [],
      },
    };
  };
  const extrude = (id: string, from: string, height: number, operation: string, sides = 0) => ({
    id, type: "extrude", name: id, component, profile: { sketch: from, region: sides ? Array.from({ length: sides }, (_, i) => `l${100 * Number(from.slice(1)) + i}`).join(",") : `c${100 * Number(from.slice(1))}` },
    extent: "oneSide", distance: mm(height), operation, body: "b900",
  });
  const plane = (name: string) => ({ kind: "originPlane", plane: name });
  return {
    format: 4, documentId: "doc-far", settings: { lengthUnit: "mm" }, nextId: 10_000, nextParameter: 1, parameters: [],
    components: [
      ...(component === "root" ? [] : [{ id: "root", name: "Baugruppe", bodies: [] }]),
      { id: component, name: "Teil", bodies: [{ id: "b900", name: "Platte", createdBy: "f2", visible: true }] },
    ],
    timeline: [
      sketch("f1", plane("xy"), [[0, 0], [240, 0], [200, 120], [0, 120]]), extrude("f2", "f1", 40, "newBody", 4),
      sketch("f3", plane("xy"), [[60, 30], [110, 30], [110, 90], [60, 90]]), extrude("f4", "f3", 15, "cut", 4),
      sketch("f5", plane("xy"), [[30, 60]], 8), extrude("f6", "f5", 45, "cut"),
      sketch("f7", plane("xz"), [[140, 20]], 6), extrude("f8", "f7", -130, "cut"),
      sketch("f9", { kind: "bodyFace", face: { body: "b900", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } }, [[175, 70]], 10), extrude("f10", "f9", 25, "join"),
      ...more,
    ],
  } as unknown as HalfCubeDocument;
}

interface Variant {
  readonly doc: HalfCubeDocument;
  /** From the part as it is written above to where it lies in the assembly, and to the coordinates its mesh is in. */
  readonly world: Placement;
  readonly mesh: Placement;
  readonly path?: readonly string[];
  readonly body: string;
}

const still: Placement = { move: [0, 0, 0], turn: [0, 0, 0, 1] };
const movedBy = (m: Vec3, turn: Placement["turn"] = [0, 0, 0, 1]): Placement => ({ move: [m.x, m.y, m.z], turn });
const placeOf = ({ move: [x, y, z], turn: [a, b, c, w] }: Placement) => ({ move: { x, y, z }, turn: { x: a, y: b, z: c, w } });
const QUARTER: Placement["turn"] = [0, 0, Math.SQRT1_2, Math.SQRT1_2];

const byStep = (m: Vec3): Variant => ({
  doc: part("root", [{ id: "f50", type: "move", name: "M", component: "root", objects: ["b900"], transform: { kind: "translate", vector: { x: mm(m.x), y: mm(m.y), z: mm(m.z) } }, copy: false }]),
  world: movedBy(m), mesh: movedBy(m), body: "b900",
});
const byPlace = (turn?: Placement["turn"]) => (m: Vec3): Variant => {
  const world = movedBy(m, turn);
  return { doc: withCurrentFormat({ ...part("h1"), occurrences: [{ id: "i1", component: "h1", in: "root", place: placeOf(world) }] }), world, mesh: still, path: ["i1"], body: "b900" };
};
const byLink = (m: Vec3): Variant => {
  const host = { ...hostDocument(), timeline: [], components: hostDocument().components.map((c) => ({ ...c, bodies: [] })), occurrences: [], joints: [] } as unknown as HalfCubeDocument;
  const { doc, component, place } = linkInto(host, withCurrentFormat(part("root")));
  const world = movedBy(m);
  return { doc: { ...doc, occurrences: doc.occurrences!.map((o) => (o.id === place ? { ...o, place: placeOf(world) } : o)) }, world, mesh: still, path: [place], body: doc.components.find((c) => c.id === component)!.bodies[0]!.id };
};

/** Everything a sheet can carry, put on it in the same order at the same places of the part. */
async function sheetOf(s: OnEngine, v: Variant): Promise<SheetScene> {
  const body = s.model.getModelView().bodies.find((b) => b.id === v.body)!;
  const inMesh = (p: P) => applyPlacement(v.mesh, p), near = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) < 0.05;
  const nameOf = (x: BodyFace | BodyEdge) => x.refName ?? x.name;
  const at = { body: v.body, ...(v.path ? { path: [...v.path] } : {}) };
  /** The flat face through a place with this normal, before the part is moved. */
  const flat = (p: P, n: P): string =>
    nameOf(body.faces.find(({ plane }) => {
      if (!plane) return false;
      const q = inMesh(p);
      return near([plane.normal.x, plane.normal.y, plane.normal.z], n) && Math.abs((plane.point.x - q[0]) * n[0] + (plane.point.y - q[1]) * n[1] + (plane.point.z - q[2]) * n[2]) < 0.05;
    })!);
  const round = (p: P, r: number, axis: 0 | 1 | 2): string => {
    const q = inMesh(p), { positions, indices, triangleFace } = body.mesh;
    return nameOf(body.faces.find((f, i) => f.surface === "cylinder" && [...triangleFace].every((of, t) => of !== i || [0, 1, 2].every((k) => {
      const c = indices[3 * t + k]! * 3, d = [0, 1, 2].filter((a) => a !== axis).map((a) => positions[c + a]! - q[a]!);
      return Math.abs(Math.hypot(d[0]!, d[1]!) - r) < 0.05;
    })))!);
  };
  /** The edge all of whose points a test takes, before the part is moved. */
  const edge = (is: (p: P) => boolean): string =>
    nameOf(body.edges.find((e) => Array.from({ length: e.pointCount }, (_, i) => 3 * (e.pointStart + i)).every((k) => is([body.mesh.edgePoints[k]! - v.mesh.move[0], body.mesh.edgePoints[k + 1]! - v.mesh.move[1], body.mesh.edgePoints[k + 2]! - v.mesh.move[2]])))!);
  const is = (a: number, b: number) => Math.abs(a - b) < 0.05;
  const spot = (kind: ViewKind, p: P) => {
    const [x, y, z] = applyPlacement(v.world, p), { u, v: up } = toView(basisOf(kind), { x, y, z });
    return { u, v: up };
  };
  const faceAt = (name: string) => ({ kind: "face", at, face: name }), edgeAt = (name: string) => ({ kind: "edge", at, edge: name });

  await s.run("drawing.create", {});
  const id = s.drawing().id, sheet = () => s.drawing().sheets[0]!;
  const view = (kind: DrawingView["kind"]) => sheet().views.find((x) => x.kind === kind)!.id;
  const [top, front] = [view("top"), view("front")];
  const add = (params: object) => s.run("drawing.dimension.add", { id, place: { kind: "leader", to: { x: 9, y: -9 } }, ...params });
  const upper = flat([0, 0, 40], [0, 0, 1]);
  // Beside the pocket and above it: the same face, two thicknesses.
  await s.run("drawing.dimension.thickness", { id, view: top, at, face: upper, spot: spot("top", [20, 20, 40]) });
  await s.run("drawing.dimension.thickness", { id, view: top, at, face: upper, spot: spot("top", [85, 60, 40]) });
  await add({ view: top, kind: "angle", a: faceAt(flat([0, 0, 0], [0, -1, 0])), b: faceAt(flat([240, 0, 0], [3 / Math.sqrt(10), 1 / Math.sqrt(10), 0])), place: { kind: "arc", radius: 14, sector: 0 } });
  await add({ view: top, kind: "radius", a: edgeAt(edge(([x, y, z]) => is(z, 40) && is(Math.hypot(x - 30, y - 60), 8))) });
  await add({ view: top, kind: "diameter", a: faceAt(round([140, 0, 20], 6, 1)) });
  await add({ view: front, kind: "diameter", a: faceAt(round([175, 70, 0], 10, 2)) });
  const turned = v.world.turn[2] !== 0;
  await add({ view: top, kind: "distance", axis: turned ? "vertical" : "horizontal", a: faceAt(flat([60, 0, 0], [1, 0, 0])), b: edgeAt(edge(([x, , z]) => is(x, 0) && is(z, 40))), place: { kind: "row", side: turned ? "left" : "above", row: 1 } });
  await add({ view: top, kind: "distance", a: edgeAt(edge(([x, y, z]) => is(z, 40) && is(Math.hypot(x - 30, y - 60), 8))), b: edgeAt(edge(([x, y, z]) => is(z, 65) && is(Math.hypot(x - 175, y - 70), 10))), place: { kind: "line", side: "above", offset: 25 } });
  await s.run("drawing.callout.add", { id, view: top, spot: { kind: "edge", at, edge: edge(([, y, z]) => is(y, 0) && is(z, 40)) }, share: 0.4, text: "gerundet", to: { x: 10, y: 9 } });
  const cut = [spot("top", [-10, 60, 0]), spot("top", [100, 60, 0]), spot("top", [100, 70, 0]), spot("top", [250, 70, 0])];
  await s.run("drawing.view.section", { id, view: top, points: cut });
  await s.run("drawing.view.detail", { id, view: top, centre: spot("top", [85, 45, 0]), radius: 25 });
  const detail = view("detail");
  await s.run("drawing.dimension.thickness", { id, view: detail, at, face: upper, spot: spot("top", [85, 45, 40]) });
  await s.run("drawing.parts.make", { id });
  await s.run("drawing.balloon.add", { id, sheet: sheet().id });
  await s.run("drawing.view.shorten", { id, view: front, keep: { axis: "horizontal", low: 45, high: 45 } });
  const state = await s.show(sheet().id), scene = state.scene!;
  expect(state.phase).toBe("ready");
  // Above the pocket the arrow says 25, beside it 40: the other way round both would be wrong.
  const box = scene.views.get(top)!, model = state.input!.answers.views.get(top)!.box!, factor = scene.scale.paper / scene.scale.model;
  const low = spot("top", [60, 30, 0]), high = spot("top", [110, 90, 0]);
  const between = (n: number, a: number, b: number) => n > Math.min(a, b) && n < Math.max(a, b);
  const above = sheet().dimensions.filter((d) => d.kind === "thickness" && d.view === top).map((d) => {
    const [x, y] = arrowOf(scene, d.id), u = model.minU + (x - box.x) / factor, w = model.maxV - (y - box.y) / factor;
    return [d.was, between(u, low.u, high.u) && between(w, low.v, high.v), between(u, model.minU, model.maxU) && between(w, model.minV, model.maxV)];
  });
  expect(above).toEqual([[40, false, true], [25, true, true]]);
  return scene;
}

const NUMBERS = 0.02;
const numbersOf = (x: unknown): number[] => (typeof x === "number" ? [x] : x && typeof x === "object" ? Object.entries(x).flatMap(([k, y]) => (k === "owner" ? [] : numbersOf(y))) : []);
const wordsOf = (m: SceneMark): string => m.owner.kind === "hatch" ? `hatch ${m.owner.entry}` : `${m.kind} ${m.owner.kind} ${"text" in m ? m.text : ""} ${numbersOf(m).length}`;

/** The marks of one sheet that the other does not have at the same place. The lines of a hatching are counted from the origin of the model, so only that it is there counts. */
function missing(of: SheetScene, on: SheetScene): string[] {
  const there = on.marks.map((m) => ({ words: wordsOf(m), numbers: numbersOf(m) }));
  return of.marks.flatMap((m) => {
    const numbers = numbersOf(m), words = wordsOf(m);
    return there.some((x) => x.words === words && (m.owner.kind === "hatch" || x.numbers.every((n, i) => Math.abs(n - numbers[i]!) < NUMBERS))) ? [] : [`${words} ${numbers.slice(0, 6).map((n) => n.toFixed(2)).join(" ")}`];
  });
}

/** Where the text of a dimension stands, on the paper. */
const beside = (scene: SheetScene): string[] =>
  scene.marks.flatMap((m) => (m.kind === "text" && !(m.at.x >= 0 && m.at.y >= 0 && m.at.x <= scene.width && m.at.y <= scene.height) ? [m.text] : []));

/** The tip of the arrow of a dimension that has one. */
function arrowOf(scene: SheetScene, id: string): [number, number] {
  const arrow = scene.marks.find((m) => m.kind === "fill" && m.owner.kind === "dimension" && m.owner.id === id)!;
  const [x, y] = numbersOf(arrow);
  return [x!, y!];
}

/** Whether the arrow of a dimension points at its view. */
function touches(scene: SheetScene, view: string, id: string): boolean {
  const box = scene.views.get(view)!, [x, y] = arrowOf(scene, id);
  return x > box.x && x < box.x + box.width && y >= box.y && y <= box.y + box.height;
}

describeUnless(skipUnlessNativeRelease, "the same part far from the origin", () => {
  let s: OnEngine;
  afterEach(() => s.close());
  const drawn = async (v: Variant): Promise<SheetScene> => {
    s = await drawingOnEngine(v.doc);
    return sheetOf(s, v);
  };

  for (const [name, make] of [["moved by a step", byStep], ["at a placed occurrence", byPlace()], ["at a turned occurrence", byPlace(QUARTER)], ["linked from a file", byLink]] as const) {
    it(`gives the same sheet ${name}`, async () => {
      const here = await drawn(make(NEAR));
      await s.close();
      const far = await drawn(make(FAR));
      expect([...new Set(here.marks.map((m) => m.owner.kind))]).toEqual(expect.arrayContaining(["dimension", "note", "cutLine", "detailCircle", "break", "hatch"]));
      const texts = here.marks.flatMap((m) => (m.kind === "text" ? [m.text] : []));
      expect(texts).toEqual(expect.arrayContaining(["t = 40", "t = 25", "gerundet"]));
      expect([...here.balloons!.values()]).toEqual([expect.objectContaining({ state: "ok" })]);
      expect([beside(here), beside(far)]).toEqual([[], []]);
      expect({ gone: missing(here, far), added: missing(far, here) }).toEqual({ gone: [], added: [] });
      expect(far.warnings.map((w) => w.kind)).toEqual(here.warnings.map((w) => w.kind));
      expect([...far.dimensions.values()].map((d) => d.state).filter((x) => x !== "ok")).toEqual([]);
    }, SLOW);
  }

  it("a thickness of a triangle points into the face, not at its slanted edge", async () => {
    s = await drawingOnEngine(plateDocument("xy", [[0, 0], [600, 0], [600, 300]], 20));
    await s.run("drawing.create", {});
    const sheet = s.drawing().sheets[0]!, view = sheet.views.find((v) => v.kind === "top")!.id;
    const { dimension } = await s.run<{ dimension: { id: string } }>("drawing.dimension.thickness", { id: s.drawing().id, view, at: { body: "b900" }, face: "f2:end", spot: { u: 500, v: 50 } });
    const { scene } = await s.show(sheet.id), box = scene!.views.get(view)!, [x, y] = arrowOf(scene!, dimension.id);
    // How far below the edge from the lower left to the upper right corner, as a part of the height.
    expect((y - box.y) / box.height - (1 - (x - box.x) / box.width)).toBeGreaterThan(0.05);
  }, SLOW);

  it("the diameter of a hole seen from the side is written at the part, however far away the hole was sketched", async () => {
    const doc = blocks([["Platte", 400, 300, 40, 2000, -3000]]);
    const more = [
      { id: "f5000", type: "sketch", name: "S", component: "root", visible: false, plane: { kind: "originPlane", plane: "xz" }, sketch: { points: [{ id: "p5000", x: 2100, y: 20 }], lines: [], circles: [{ id: "c5000", center: "p5000", radius: 6, construction: false }], constraints: [] } },
      { id: "f5001", type: "extrude", name: "E", component: "root", profile: { sketch: "f5000", region: "c5000" }, extent: "oneSide", distance: mm(3100), operation: "cut", body: bodyOf(0) },
    ];
    s = await drawingOnEngine({ ...doc, timeline: [...doc.timeline, ...more] } as unknown as HalfCubeDocument);
    await s.run("drawing.create", {});
    const sheet = s.drawing().sheets[0]!, view = sheet.views.find((v) => v.kind === "top")!.id;
    const body = s.model.getModelView().bodies[0]!, face = body.faces.find((f) => f.surface === "cylinder")!;
    const { dimension } = await s.run<{ dimension: { id: string; was: number } }>("drawing.dimension.add", { id: s.drawing().id, view, kind: "diameter", a: { kind: "face", at: { body: bodyOf(0) }, face: face.name }, place: { kind: "leader", to: { x: 9, y: -9 } } });
    expect(dimension.was).toBe(12);
    expect(touches((await s.show(sheet.id)).scene!, view, dimension.id)).toBe(true);
  }, SLOW);

  it("a thickness of a block sketched far from the origin points at the block", async () => {
    s = await drawingOnEngine(blocks([["Platte", 400, 300, 19, 2000, -3000]]));
    await s.run("drawing.create", {});
    const sheet = s.drawing().sheets[0]!, view = sheet.views.find((v) => isPlainView(v) && v.kind === "top")!.id;
    const face = s.model.getModelView().bodies[0]!.faces.find((f) => f.plane && f.plane.normal.z > 0.9)!.name;
    const { dimension } = await s.run<{ dimension: { id: string; was: number } }>("drawing.dimension.thickness", { id: s.drawing().id, view, at: { body: bodyOf(0) }, face, spot: { u: 2100, v: -2900 } });
    expect(dimension.was).toBe(19);
    const scene = (await s.show(sheet.id)).scene!;
    expect(touches(scene, view, dimension.id)).toBe(true);
    expect(beside(scene)).toEqual([]);
  }, SLOW);
});

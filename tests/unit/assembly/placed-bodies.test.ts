// The bodies of a document at their places (assembly/placed-bodies.ts) and everything that computes with them: names, targets, hidden places, the requests of the
// overlap check and the section, masses and inertias of turned parts, the bill of materials, the picks of the measure tool and the files of the export. The document
// is the one of the occurrence tests: the bracket h1 (with h2 in it) is in root and in the assembly h3, which is in root twice, the second time hidden.
import { describe, expect, it } from "vitest";
import { bodiesNotShown, enginePlace, placedBox, placedKey, placedName, placesField, placesOfBodies, placesOfTarget } from "../../../app/src/assembly/placed-bodies.ts";
import { applyPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { pathOfClick, shownId, shownRef } from "../../../app/src/assembly/scene-adapter.ts";
import { massFacts } from "../../../app/src/analyses/centerOfMass/content.ts";
import { cutBodies } from "../../../app/src/analyses/section/content.ts";
import type { InterferenceFacts, InterferenceReply } from "../../../app/src/analyses/interference/content.ts";
import { BuildMemo } from "../../../app/src/analyses/content.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { MeasureRef } from "../../../app/src/engine/generated/protocol.ts";
import { bodiesCommand, defaultExportBodies } from "../../../app/src/export/engine-export.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { buildBom } from "../../../app/src/materials/bom-model.ts";
import { combineMass, placedPart, type MassPart } from "../../../app/src/model/mass-combine.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";
import { resolvePick, type MeasureWorld } from "../../../app/src/steps/measure/pick.ts";
import { MeasureSession, type MeasurePlaces } from "../../../app/src/steps/measure/session.ts";
import { placedAnalysis } from "../../../app/src/viewport/placed-content.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { pathOfRef, sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import type { AnalysisContent, EntityRef, Viewport } from "../../../app/src/viewport/types.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const locale = { t, decimalComma: true };
const doc = occurrenceBase();
/** The same parts without any occurrence: h1 and h3 lie in root, everything is there once. */
const plain = (): HalfCubeDocument => {
  const { occurrences: _gone, ...rest } = occurrenceBase();
  return withCurrentFormat(rest);
};
const box = (id: string, over: object = {}) => ({
  id, featureId: "x", meshKey: `k-${id}`, preview: false, volume: 1000, area: 1, faces: [], edges: [], mesh: {},
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 20, z: 5 } },
  mass: { center: { x: 5, y: 10, z: 2.5 }, inertia: { xx: 4, yy: 2, zz: 6, xy: 0, xz: 0, yz: 0 } },
  ...over,
});
const view = { revision: 1, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: ["b1", "b2", "b4", "b5"].map((id) => box(id)) } as unknown as ModelView;
const keys = (list: readonly { body: string; path: string }[]) => list.map(placedKey);

describe("the places of the bodies", () => {
  it("are those of the shown occurrences, each body once per place, with where it lies", () => {
    const places = placesOfTarget(doc, { kind: "allBodies" });
    expect(keys(places)).toEqual(["b5", "b1@i1", "b1@i3/i2", "b2@i1", "b2@i3/i2", "b4"]);
    // i3 is not moved, i2 is: a quarter turn and then 10 in x and -5 in z.
    const [x, y, z] = applyPlacement(places[2]!.at!, [1, 0, 0]);
    expect([x, y, z].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([10, 1, -5]);
    expect(keys(placesOfBodies(doc, ["b1"], { hidden: true }))).toEqual(["b1@i1", "b1@i3/i2", "b1@i4/i2"]);
  });

  it("go through a component: its own places and those of what is placed in it, not those elsewhere", () => {
    const of = (component: string) => keys(placesOfTarget(doc, { kind: "component", component }));
    expect(of("h3")).toEqual(["b1@i3/i2", "b2@i3/i2"]);
    expect(of("h1")).toEqual(["b1@i1", "b1@i3/i2", "b2@i1", "b2@i3/i2"]);
    expect(of("h2")).toEqual(["b2@i1", "b2@i3/i2"]);
    expect(of("h4")).toEqual(["b4"]);
    expect(of("root")).toEqual(keys(placesOfTarget(doc, { kind: "allBodies" })));
    expect(of("gone")).toEqual([]);
  });

  it("leave out what is hidden in its own component everywhere, and what an occurrence hides only there", () => {
    const off = structuredClone(doc);
    off.components[2]!.bodies[0]!.visible = false;
    expect(keys(placesOfTarget(off, { kind: "allBodies" }))).toEqual(["b5", "b1@i1", "b1@i3/i2", "b4"]);
    expect(bodiesNotShown(off)).toEqual(["b2"]);
    off.occurrences!.forEach((o) => (o.hidden = true));
    expect(bodiesNotShown(off)).toEqual(["b1", "b2"]);
    expect(bodiesNotShown(doc)).toEqual([]);
  });

  it("are named by the occurrences on the way, and without occurrences nothing has a place", () => {
    expect(placedName(doc, { path: "i3/i2" }, "Platte")).toBe("Platte (Baugruppe:1 / Links)");
    expect(placedName(doc, { path: "" }, "Platte")).toBe("Platte");
    const places = placesOfTarget(plain(), { kind: "allBodies" });
    expect(places).toEqual(["b5", "b1", "b2", "b4"].map((body) => ({ body, path: "", at: undefined })));
    expect(placesField(places)).toEqual({});
    expect(placesField(placesOfTarget(doc, { kind: "allBodies" })).at).toHaveLength(6);
  });

  it("give a box that holds the turned one", () => {
    const quarter: Placement = { move: [100, 0, 0], turn: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
    const { min, max } = placedBox({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 20, z: 5 } }, quarter);
    expect([min.x, min.y, min.z, max.x, max.y, max.z].map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([80, 0, 0, 100, 10, 5]);
  });
});

describe("the view's names for a place", () => {
  it("are made in one file: the id of a drawn body, the mark at one place, the place of a click", () => {
    expect(shownId({ body: "b1", path: "i3/i2" })).toBe(sceneIdOf("b1", "i3/i2"));
    expect(shownId({ body: "b1", path: "" })).toBe("b1");
    const face: EntityRef = { kind: "face", bodyId: "b1", faceId: 2 };
    expect(pathOfRef(shownRef(face, "i1") as never)).toBe("i1");
    const viewport = { placeOf: () => "i3/i2" } as unknown as Viewport;
    expect(pathOfClick(viewport, face)).toBe("i3/i2");
    // A view that knows no places.
    expect(pathOfClick({} as Viewport, face)).toBe("");
  });
});

describe("what is drawn for a body at one place", () => {
  it("is taken by the view as it is, once and where it was worked out; only what has the id of the document goes to every place", () => {
    const ids = [shownId({ body: "b1", path: "i1" }), shownId({ body: "b1", path: "i3/i2" })] as const;
    const positions = new Float32Array([1, 2, 3]);
    const volume = { key: "v", bodies: ids, positions, normals: positions, indices: new Uint32Array([0]) };
    const section = { key: "s", bodies: [ids[0]], point: [0, 0, 0] as const, normal: [0, 0, 1] as const, showCap: true };
    const shown = placedAnalysis({ surfaces: [], combs: [], volumes: [volume], markers: [{ key: "m", look: "touching", point: [1, 2, 3], bodies: [...ids], text: [] }], sections: [section] } as unknown as AnalysisContent, scenePlaces(doc))!;
    expect(shown.volumes).toHaveLength(1);
    expect(shown.volumes![0]!.positions).toBe(positions);
    expect(shown.volumes![0]!.bodies).toEqual(ids);
    expect(shown.markers!.map((m) => [m.point, m.bodies])).toEqual([[[1, 2, 3], ids]]);
    expect(shown.sections![0]!.bodies).toEqual([ids[0]]);
  });
});

describe("the analyses", () => {
  const withEntry = (base: HalfCubeDocument, entry: object): HalfCubeDocument => ({ ...base, analyses: [{ id: "a1", name: "A", visible: true, target: { kind: "allBodies" }, ...entry } as Analysis] });
  const sent = async (d: HalfCubeDocument) => {
    const out: Record<string, unknown>[] = [];
    const service = { request: (command: Record<string, unknown>) => (out.push(command), Promise.reject(new Error("not asked"))) };
    const wants = planRequests(d, view).others;
    for (const w of wants) await w.ask(service as never).catch(() => undefined);
    return { out, keys: wants.map((w) => w.key) };
  };

  it("check every place of a solid against every other, with the place in the request and in the key", async () => {
    const d = withEntry(doc, { kind: "interference", showTouching: false });
    const { out, keys: before } = await sent(d);
    expect(out[0]!["bodies"]).toEqual(["b5", "b1", "b1", "b2", "b2", "b4"]);
    expect(out[0]!["at"]).toHaveLength(6);
    expect((out[0]!["at"] as unknown[])[0]).toEqual({ move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
    const moved = structuredClone(d);
    moved.occurrences![1]!.place!.move.x = 11;
    expect((await sent(moved)).keys).not.toEqual(before);
    // Without occurrences the request and the key are those of ever.
    const old = await sent(withEntry(plain(), { kind: "interference", showTouching: false }));
    expect(old.out[0]).toEqual({ type: "inspect.interference", bodies: ["b5", "b1", "b2", "b4"] });
    expect(old.keys[0]).not.toContain("#");
  });

  it("name a pair by its two places, and draw it there", () => {
    const d = withEntry(doc, { kind: "interference", showTouching: true });
    const store = new AnalysisStore();
    const want = planRequests(d, view).others[0]!;
    const bodies = ["b5", "b1", "b1", "b2", "b2", "b4"];
    const mesh = { positions: new Float32Array(9), normals: new Float32Array(9), indices: new Uint32Array([0, 1, 2]) };
    const reply: InterferenceReply = {
      kind: "result", candidates: 3, timeMs: 1, failed: [],
      bodies: bodies.map((b) => ({ body: b, meshKey: `k-${b}` })),
      pairs: [{ a: "b1", b: "b1", aEntry: 1, bEntry: 2, volume: 7, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, ...mesh }],
      touching: [{ a: "b1", b: "b4", aEntry: 2, bEntry: 5, point: { x: 1, y: 2, z: 3 } }],
    };
    store.set(want.channel, want.key, { state: "ready", value: reply });
    const content = buildAnalysisContent(d, view, store, { shaded: true, locale }, new BuildMemo());
    const facts = content.statuses.get("a1")!.facts as InterferenceFacts;
    expect(facts.pairs[0]).toMatchObject({ a: "b1@i1", b: "b1@i3/i2", aName: "b1 (Halter:1)", bName: "b1 (Baugruppe:1 / Links)" });
    expect(content.content.volumes![0]!.bodies).toEqual([sceneIdOf("b1", "i1"), sceneIdOf("b1", "i3/i2")]);
    expect(content.content.markers![0]!.bodies).toEqual([sceneIdOf("b1", "i3/i2"), "b4"]);
  });

  it("cut a body at each of its places", () => {
    const cut = cutBodies({ doc, view }, { target: { kind: "component", component: "h1" } });
    expect(cut.map(({ body, place }) => [body.id, place.path])).toEqual([["b1", "i1"], ["b1", "i3/i2"], ["b2", "i1"], ["b2", "i3/i2"]]);
  });

  it("weigh every place, with the centre moved and the tensor turned", () => {
    const d = withEntry(doc, { kind: "centerOfMass", showValues: true, showInertia: false, target: { kind: "bodies", bodies: ["b1"] } });
    const facts = massFacts({ doc: d, view }, d.analyses![0] as never);
    expect(facts.bodies.map((b) => [b.id, b.bodyId])).toEqual([["b1@i1", "b1"], ["b1@i3/i2", "b1"]]);
    // The second one stands at (10 - 10, 0 + 5, -5 + 2.5), and its x and y have changed places.
    const { centre, inertia } = facts.bodies[1]!.part;
    expect([centre.x, centre.y, centre.z].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 5, -2.5]);
    expect([inertia.xx, inertia.yy, inertia.zz].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([2, 4, 6]);
    expect(facts.total!.weight).toBe(2000);
  });
});

describe("the inertia of a turned part", () => {
  it("is the one of the same part built there: a cloud of points turned one by one gives the same tensor", () => {
    let seed = 7;
    const roll = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 20 - 10;
    /** Eight unit masses; the products are the integrals themselves (the signs of mass-combine.ts are checked against the matrix it makes). */
    const partOf = (points: readonly (readonly [number, number, number])[], sign: number): MassPart => {
      const n = points.length;
      const c = [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k]!, 0) / n) as [number, number, number];
      const sum = (f: (x: number, y: number, z: number) => number) => points.reduce((s, p) => s + f(p[0] - c[0], p[1] - c[1], p[2] - c[2]), 0);
      return {
        volume: n, centre: { x: c[0], y: c[1], z: c[2] },
        inertia: { xx: sum((_x, y, z) => y * y + z * z), yy: sum((x, _y, z) => x * x + z * z), zz: sum((x, y) => x * x + y * y), xy: sign * sum((x, y) => x * y), xz: sign * sum((x, _y, z) => x * z), yz: sign * sum((_x, y, z) => y * z) },
      };
    };
    // The sign convention, taken from the code itself: two points off the axes put together by the parallel axis theorem.
    const two = combineMass([[1, 1, 0], [-1, -1, 0]].map(([x, y, z]) => ({ volume: 1, centre: { x: x!, y: y!, z: z! }, inertia: { xx: 1e-9, yy: 1e-9, zz: 1e-9, xy: 0, xz: 0, yz: 0 } })))!;
    const sign = Math.sign(two.inertia.xy);
    for (let n = 0; n < 50; n++) {
      const points = Array.from({ length: 8 }, () => [roll(), roll(), roll()] as const);
      const q = [roll(), roll(), roll(), roll()];
      const length = Math.hypot(...q);
      const at: Placement = { move: [roll(), roll(), roll()], turn: q.map((v) => v / length) as [number, number, number, number] };
      const turned = placedPart(partOf(points, sign), at);
      const built = partOf(points.map((p) => applyPlacement(at, p)), sign);
      for (const k of ["xx", "yy", "zz", "xy", "xz", "yz"] as const) expect(turned.inertia[k]).toBeCloseTo(built.inertia[k], 8);
      for (const k of ["x", "y", "z"] as const) expect(turned.centre[k]).toBeCloseTo(built.centre[k], 9);
    }
    const part = partOf([[1, 2, 3], [4, 5, 7]], 1);
    expect(placedPart(part, undefined)).toBe(part);
  });
});

describe("the bill of materials", () => {
  it("has the number of places as the quantity, hidden ones counted, nested ones multiplied, and the mass of all of them", () => {
    const weighed = { ...doc, materials: [{ id: "x1", name: "Stahl", density: 8, source: "custom" as const }], components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: "x1" })) })) };
    const bom = buildBom(weighed, { bodies: ["b1", "b2", "b4", "b5"].map((id) => ({ id, volume: 1000 })) });
    expect(Object.fromEntries(bom.rows.map((r) => [r.bodyId, r.quantity]))).toEqual({ b5: 1, b1: 3, b2: 3, b4: 1 });
    expect(bom.rows.find((r) => r.bodyId === "b1")).toMatchObject({ volume: 3, grams: 24 });
    expect(bom.totals.grams).toBe(8 * 8);
    const once = buildBom(plain(), { bodies: [{ id: "b1", volume: 1000 }] });
    expect(once.rows[0]).toMatchObject({ quantity: 1, volume: 1 });
  });
});

describe("the measure tool", () => {
  const at: Placement = { move: [100, 0, 0], turn: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
  const face = { name: "f1:end", surface: "plane" as const, triangleStart: 0, triangleCount: 0 };
  const world = { bodies: [{ id: "b1", meshKey: "k1", preview: false, faces: [face], edges: [] }], steps: [{ featureId: "f9", state: "ok", datum: { kind: "axis", origin: { x: 1, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } } }], sketches: [], placeAt: (path: string) => (path === "i1" ? at : undefined) } as unknown as MeasureWorld;
  const ref: EntityRef = { kind: "face", bodyId: "b1", faceId: 0 };

  it("takes a thing at the place it was clicked: the body with its place, geometry in coordinates moved there", () => {
    const placed = resolvePick({ ref, whole: false, path: "i1" }, world);
    const own = resolvePick({ ref, whole: false }, world);
    if (!placed.ok || !own.ok) throw new Error("not resolved");
    expect(placed.subject.at).toEqual(enginePlace(at));
    expect(placed.subject.key).toBe(`${own.subject.key}@i1`);
    expect(own.subject).not.toHaveProperty("at");
    expect(pathOfRef(placed.subject.mark as never)).toBe("i1");
    const axis = resolvePick({ ref: { kind: "construction", stepId: "f9" }, whole: false, path: "i1" }, world);
    if (!axis.ok || axis.subject.ref.kind !== "line") throw new Error("no axis");
    expect([axis.subject.ref.point.x, axis.subject.ref.point.y].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([100, 1]);
    expect(axis.subject.ref.direction.y).toBeCloseTo(1, 12);
    expect(axis.subject).not.toHaveProperty("at");
    expect(resolvePick({ ref, whole: false, path: "i9" }, world)).toEqual({ ok: false, reason: "gone" });
  });

  it("asks for two places of one face as for two things, and drops a pick whose place is gone", () => {
    const asked: [MeasureRef, MeasureRef | undefined, MeasurePlaces | undefined][] = [];
    const session = new MeasureSession((a, b, places) => (asked.push([a, b, places]), new Promise(() => undefined)));
    session.begin({ world, unsettled: false, engineReady: true });
    session.click(ref, false);
    session.click(ref, false, "i1");
    expect(asked[0]).toHaveLength(3);
    expect(asked[0]![2]).toBeUndefined();
    expect(asked[1]![2]).toEqual({ bAt: enginePlace(at) });
    session.update({ world: { ...world, placeAt: () => undefined }, unsettled: false, engineReady: true });
    expect(session.getState()).toMatchObject({ phase: "second", notice: { kind: "dropped" } });
  });
});

describe("the files", () => {
  it("hold a component once per place in a tree, each saying what it is a place of", () => {
    const { bodies, components } = bodiesCommand(doc, ["b1", "b2", "b5"], "step", "fine");
    expect(components!.map(({ id, parent, of, placeName }) => [id, parent, of, placeName])).toEqual([
      ["root", undefined, undefined, undefined],
      ["h1@1", "root", "h1", "Halter:1"],
      ["h2@1", "h1@1", "h2", undefined],
      ["h3@2", "root", "h3", "Baugruppe:1"],
      ["h1@3", "h3@2", "h1", "Links"],
      ["h2@3", "h1@3", "h2", undefined],
    ]);
    // Each place says where it lies in the one around it; nothing is said for one that is not moved.
    expect(components!.map((c) => c.at?.move)).toEqual([undefined, undefined, undefined, undefined, { x: 10, y: 0, z: -5 }, undefined]);
    expect(bodies.map((b) => [b.body, b.componentId])).toEqual([["b5", "root"], ["b1", "h1@1"], ["b2", "h2@1"], ["b1", "h1@3"], ["b2", "h2@3"]]);
    expect(bodies.some((b) => b.at)).toBe(false);
    // 3MF and OBJ name only what lies in the top component; a body of it lies at the top of the file.
    const mesh = bodiesCommand(doc, ["b1", "b5"], "3mf", "fine");
    expect(mesh.components!.map((c) => [c.id, c.parent])).toEqual([["h1@1", undefined], ["h3@2", undefined], ["h1@3", "h3@2"]]);
    expect(mesh.bodies[0]).not.toHaveProperty("componentId");
  });

  it("hold a body at every place it is shown at where there is no tree; one that is shown nowhere at all of them", () => {
    const { bodies, components } = bodiesCommand(doc, ["b1", "b5"], "stl", "fine");
    expect(components).toBeUndefined();
    expect(bodies.map((b) => [b.body, b.at?.move.x])).toEqual([["b1", 0], ["b1", 10], ["b5", undefined]].sort((a, b) => (a[0] === "b5" ? -1 : b[0] === "b5" ? 1 : 0)));
    expect(bodiesCommand(doc, ["b1"], "3mf", "fine", false).bodies).toHaveLength(2);
    const off = structuredClone(doc);
    off.components[1]!.bodies[0]!.visible = false;
    expect(bodiesCommand(off, ["b1"], "stl", "fine").bodies).toHaveLength(3);
    expect(defaultExportBodies(off, view)).toEqual(["b5", "b2", "b4"]);
  });

  it("are asked for with the same words as ever in a document without occurrences", () => {
    const command = JSON.stringify(bodiesCommand(plain(), ["b1", "b2", "b5"], "step", "fine"));
    expect(command).not.toMatch(/"(at|of|placeName)":/);
    expect(JSON.stringify(bodiesCommand({ ...plain(), occurrences: [] }, ["b1", "b2", "b5"], "step", "fine"))).toBe(command);
  });
});

// The face group entry (analyses/meshFaceGroups): the largest group is number 1 in every body of the entry together, its colours, numbers and list and their
// limits, what is shown while another angle is computed, answers that do not fit the body, where a new entry starts and what can be picked, the list as it
// is drawn, and the colours in every theme and mode.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { makeGroups, meshGroups, MAX_NUMBERS, MAX_ROWS, MESH_GROUPS_CHANNEL, type MeshGroups } from "../../../app/src/analyses/meshFaceGroups/content.ts";
import descriptor from "../../../app/src/analyses/meshFaceGroups/index.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { MeshFaceGroupsResult } from "../../../app/src/engine/generated/protocol.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { BodyView, ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { GROUP_CONTRAST, GROUP_SERIES, groupColours, inkOn } from "../../../app/src/theme/group-colours.ts";
import { themes } from "../../../app/src/theme/themes.ts";
import { meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const ui = await load<{ default: { More: ComponentType<Record<string, unknown>> } }>("../../../app/src/analyses/meshFaceGroups/ui.tsx");

type Entry = AnalysisOf<"meshFaceGroups">;
const entryOf = (over: Partial<Entry> = {}): Entry => ({ id: "a1", kind: "meshFaceGroups", name: "Gruppen 1", visible: true, target: { kind: "allBodies" }, creaseDeg: 30, ...over });

const bodyOf = (id: string, triangles: number): BodyView =>
  ({
    id,
    kind: "mesh",
    featureId: `f${id.slice(1)}`,
    meshKey: `k${id}`,
    preview: false,
    faces: [],
    edges: [],
    mesh: { positions: new Float32Array(9 * triangles), normals: new Float32Array(9 * triangles), indices: Uint32Array.from({ length: 3 * triangles }, (_, i) => i), triangleFace: new Uint32Array(triangles), edgePoints: new Float32Array(0) },
  }) as unknown as BodyView;

const solidOf = (id: string): BodyView => {
  const { kind: _kind, ...solid } = bodyOf(id, 1);
  return solid;
};

const answerOf = (body: BodyView, groups: number[], areas: number[]): MeshGroups => ({
  meshKey: body.meshKey,
  groups: Uint32Array.from(groups),
  areas: Float32Array.from(areas),
  labelPoints: Float32Array.from(areas.flatMap((_, i) => [i, 0, 0])),
  labelNormals: Float32Array.from(areas.flatMap((a) => (a > 0 ? [0, 0, 1] : [0, 0, 0]))),
});

const viewOf = (bodies: BodyView[]): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies, endedBodies: [] }) as unknown as ModelView;
const docOf = (entry: Entry, hidden: string[] = []): HalfCubeDocument => {
  const doc = meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("b"))]);
  return { ...doc, components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, visible: !hidden.includes(b.id) })) })), analyses: [entry] };
};

describe("the numbers", () => {
  const b1 = bodyOf("b1", 4), b2 = bodyOf("b2", 2);
  const made = makeGroups("a1", [
    { body: b1, answer: answerOf(b1, [0, 1, 1, 2], [5, 40, 7]) },
    { body: b2, answer: answerOf(b2, [1, 0], [7, 90]) },
  ]);

  it("go by the area over all bodies, the largest first; equal areas keep their order", () => {
    expect(made.facts).toEqual({
      groups: 5,
      bodies: 2,
      rows: [
        { number: 1, body: "b2", area: 90 },
        { number: 2, body: "b1", area: 40 },
        { number: 3, body: "b1", area: 7 },
        { number: 4, body: "b2", area: 7 },
        { number: 5, body: "b1", area: 5 },
      ],
    });
  });

  it("are the colours of the triangles, and stand at the points the engine gave", () => {
    const values = made.surfaces.map((s) => (s.look.kind === "groups" ? Array.from(s.look.values) : []));
    expect(values).toEqual([[4, 4, 4, 1, 1, 1, 1, 1, 1, 2, 2, 2], [0, 0, 0, 3, 3, 3]]);
    expect(made.surfaces.map((s) => [s.key, s.bodyId, s.replacesFaces])).toEqual([["a1:b1", "b1", null], ["a1:b2", "b2", null]]);
    expect(made.surfaces[0]!.positions).toBe(b1.mesh.positions);
    expect(made.numbers.map((n) => [n.number, n.colour, n.point[0]])).toEqual([[1, 0, 1], [2, 1, 1], [3, 2, 2], [4, 3, 0], [5, 4, 0]]);
  });

  it("know their body and every way their group faces, so that a round group shows its number from every side", () => {
    const round = bodyOf("b1", 3);
    // A triangle that looks up, one that looks along x and one that looks down; the first two are one group.
    round.mesh.positions.set([0, 0, 10, 4, 0, 10, 0, 4, 10, 10, 0, 0, 10, 4, 0, 10, 0, 4, 0, 0, 0, 0, 4, 0, 4, 0, 0]);
    const { numbers } = makeGroups("a1", [{ body: round, answer: answerOf(round, [0, 0, 1], [16, 8]) }]);
    expect(numbers.map((n) => [n.bodyId, n.others?.map((o) => o.normal.map((v) => Math.round(v) + 0))])).toEqual([["b1", expect.arrayContaining([[0, 0, 1], [1, 0, 0]])], ["b1", [[0, 0, -1]]]]);
    expect(numbers[0]!.others).toHaveLength(2);
  });

  it("start the colours again after the eighth", () => {
    const body = bodyOf("b1", 10);
    const ten = makeGroups("a1", [{ body, answer: answerOf(body, [...Array(10).keys()], Array.from({ length: 10 }, (_, i) => 100 - i)) }]);
    expect(GROUP_SERIES).toHaveLength(8);
    expect(ten.numbers.map((n) => n.colour)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
  });

  it("a group without an area has none, and only the largest groups have one and a row", () => {
    const body = bodyOf("b1", 2);
    expect(makeGroups("a1", [{ body, answer: answerOf(body, [0, 1], [0, 3]) }]).numbers.map((n) => n.number)).toEqual([1]);
    const n = 1000, noisy = bodyOf("b1", n);
    const many = makeGroups("a1", [{ body: noisy, answer: answerOf(noisy, [...Array(n).keys()], Array.from({ length: n }, (_, i) => i + 1)) }]);
    expect([many.numbers.length, many.facts.rows.length, many.facts.groups]).toEqual([MAX_NUMBERS, MAX_ROWS, n]);
    expect(many.facts.rows[0]).toEqual({ number: 1, body: "b1", area: n });
  });
});

describe("the entry", () => {
  const b1 = bodyOf("b1", 2), b2 = bodyOf("b2", 1);
  const build = (doc: HalfCubeDocument, view: ModelView, store: AnalysisStore, memo = new BuildMemo()) => buildAnalysisContent(doc, view, store, { shaded: true }, memo);

  it("asks for every shown mesh body with its angle, and for no other body", () => {
    const solid = solidOf("b2");
    const keys = (doc: HalfCubeDocument, view: ModelView) => planRequests(doc, view).others.filter((w) => w.channel === MESH_GROUPS_CHANNEL).map((w) => w.key);
    expect(keys(docOf(entryOf()), viewOf([b1, b2]))).toEqual(["b1|kb1|30", "b2|kb2|30"]);
    expect(keys(docOf(entryOf({ creaseDeg: 45 }), ["b1"]), viewOf([b1, b2]))).toEqual(["b2|kb2|45"]);
    expect(keys(docOf(entryOf()), viewOf([b1, solid]))).toEqual(["b1|kb1|30"]);
  });

  it("goes from loading to ready, keeps its colours while another angle is computed, and says a failure", () => {
    const view = viewOf([b1]);
    const store = new AnalysisStore(), memo = new BuildMemo();
    expect(build(docOf(entryOf()), view, store, memo).statuses.get("a1")).toMatchObject({ state: "loading" });
    store.set(MESH_GROUPS_CHANNEL, "b1|kb1|30", { state: "ready", value: answerOf(b1, [0, 1], [3, 9]) });
    const ready = build(docOf(entryOf()), view, store, memo);
    expect(ready.statuses.get("a1")).toMatchObject({ state: "ready", facts: { groups: 2 } });
    expect(ready.content?.numbers).toHaveLength(2);
    const other = docOf(entryOf({ creaseDeg: 60 }));
    const waiting = build(other, view, store, memo);
    expect(waiting.statuses.get("a1")).toMatchObject({ state: "loading", facts: { groups: 2 } });
    expect(waiting.content?.surfaces).toHaveLength(1);
    store.set(MESH_GROUPS_CHANNEL, "b1|kb1|60", { state: "failed", code: "kernel_failed", message: "no" });
    expect(build(other, view, store, memo).statuses.get("a1")).toMatchObject({ state: "failed", code: "kernel_failed" });
  });

  it("does not use an answer for another state of the body or with another number of triangles", () => {
    const store = new AnalysisStore();
    store.set(MESH_GROUPS_CHANNEL, "b1|kb1|30", { state: "ready", value: { ...answerOf(b1, [0, 1], [3, 9]), meshKey: "old" } });
    expect(build(docOf(entryOf()), viewOf([b1]), store).statuses.get("a1")).toMatchObject({ state: "loading" });
    store.set(MESH_GROUPS_CHANNEL, "b1|kb1|30", { state: "ready", value: answerOf(b1, [0], [3]) });
    expect(build(docOf(entryOf()), viewOf([b1]), store).statuses.get("a1")).toMatchObject({ state: "loading" });
  });

  it("is empty without a mesh body", () => {
    expect(build(docOf(entryOf()), viewOf([solidOf("b1")]), new AnalysisStore()).statuses.get("a1")).toMatchObject({ state: "empty" });
  });

  it("starts on the selected mesh bodies, else on the component, and not at all without a mesh", () => {
    const doc = docOf(entryOf()), view = viewOf([b1, b2]);
    const start = (d: HalfCubeDocument, selection: Parameters<typeof descriptor.startTarget>[0]["selection"]) => descriptor.startTarget({ doc: d, view, selectedSketchId: null, selection });
    expect(start(doc, [{ kind: "face", bodyId: "b2", faceId: 0 }, { kind: "body", bodyId: "b2" }])).toEqual({ kind: "bodies", bodies: ["b2"] });
    expect(start(doc, [{ kind: "body", bodyId: "b7" }])).toMatchObject({ kind: "component" });
    expect(start(meshDocument([]), [])).toBeNull();
    expect(descriptor.noTarget).toBe("main.analysis.meshFaceGroups.noMesh");
  });

  it("takes a click on a mesh body and refuses another body with the reason", () => {
    const entry = entryOf({ target: { kind: "bodies", bodies: ["b1"] } });
    const ctx = { doc: docOf(entry), view: viewOf([b1, b2]) };
    const choose = (ref: Parameters<NonNullable<typeof descriptor.picks>[string]["choose"]>[2]) => descriptor.picks!.bodies!.choose(ctx, entry, ref);
    expect(choose({ kind: "body", bodyId: "b2" })).toEqual({ target: { kind: "bodies", bodies: ["b1", "b2"] } });
    expect(choose({ kind: "body", bodyId: "b7" })).toEqual({ refused: "main.analysis.meshFaceGroups.noMeshBody" });
  });
});

describe("the answer of the engine", () => {
  const message = (over: Partial<MeshFaceGroupsResult> = {}): MeshFaceGroupsResult => ({
    type: "meshFaceGroupsResult",
    replyTo: 1,
    body: "b1",
    meshKey: "k",
    revision: 1,
    groupCount: 1,
    triangleCount: 2,
    groups: { offset: 0, byteLength: 8 },
    areas: { offset: 8, byteLength: 4 },
    labelOrigin: { x: 0, y: 0, z: 0 },
    labelPoints: { offset: 16, byteLength: 12 },
    labelNormals: { offset: 32, byteLength: 12 },
    timeMs: 1,
    ...over,
  });

  it("is read as views on the payload, and refused when its counts do not fit", () => {
    const payload = new ArrayBuffer(48);
    new Float32Array(payload)[2] = 12.5;
    const read = meshGroups(message(), payload);
    expect([read.groups.length, read.areas[0], read.groups.buffer === payload]).toEqual([2, 12.5, true]);
    expect(() => meshGroups(message({ triangleCount: 3 }), payload)).toThrow(/does not fit/);
    expect(() => meshGroups(message({ groupCount: 2 }), payload)).toThrow(/does not fit/);
    expect(() => meshGroups(message({ groups: { offset: 44, byteLength: 8 } }), payload)).toThrow(/groups of the face groups/);
  });
});

describe("the list", () => {
  afterAll(() => i18n.setLanguage("de"));
  const doc = docOf(entryOf());
  const html = (facts: unknown) => renderToStaticMarkup(createElement(ui.default.More, { entry: entryOf(), doc, view: viewOf([]), status: { state: "ready", missing: 0, facts }, decimalComma: true }));

  it("has a row with the number and the area per group, and the body where there are several", () => {
    i18n.setLanguage("de");
    const rows = [{ number: 1, body: "b1", area: 400 }, { number: 2, body: "b2", area: 12.5 }];
    const out = html({ groups: 2, bodies: 2, rows });
    expect(out.match(/analysis-mesh-group"/g)).toHaveLength(2);
    expect(out).toContain("12,5");
    expect(out).toContain("mm²");
    expect(out).toContain(">b2<");
    expect(html({ groups: 2, bodies: 1, rows })).not.toContain(">b2<");
  });

  it("says when it names only the largest", () => {
    i18n.setLanguage("de");
    expect(html({ groups: 5000, bodies: 1, rows: [{ number: 1, body: "b1", area: 1 }] })).toContain("1 größte von 5.000");
    expect(html(undefined)).toBe("");
  });
});

describe("the colours", () => {
  it.each(themes.flatMap((t) => (["light", "dark"] as const).map((mode) => [t.key, mode] as const)))("of %s, %s: eight different ones, each apart from the view, the number on it readable", (key, mode) => {
    const colours = groupColours(key, mode);
    const ground = themes.find((t) => t.key === key)!.tokens[mode].viewport;
    expect(new Set(colours).size).toBe(8);
    for (const c of colours) {
      expect(contrastRatio(c, ground)).toBeGreaterThanOrEqual(GROUP_CONTRAST);
      expect(contrastRatio(inkOn(c), c)).toBeGreaterThanOrEqual(4.5);
    }
    expect(groupColours(key, mode)).toBe(colours);
  });
});

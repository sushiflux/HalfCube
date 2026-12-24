// The section entry (analyses/section): where the view is cut (the stored plane, its offset, the side that is hidden), which bodies, the request for the exact
// area and that a drag asks for nothing, the areas in the properties, the frame of the plane, the start from what is selected, and the dragged value.
import { describe, expect, it } from "vitest";
import { applyDirection, applyPlacement } from "../../../app/src/assembly/placement.ts";
import { areaWant, chosenPlane, cutBodies, cutOf, draggedOffset, handleOf, type SectionFacts } from "../../../app/src/analyses/section/content.ts";
import section from "../../../app/src/analyses/section/index.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import { expandPlaces } from "../../../app/src/document/occurrences.ts";
import { MAX_MODEL_EXTENT_MM } from "../../../app/src/document/model-limits.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { SectionPropertiesResult } from "../../../app/src/engine/generated/protocol.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests, sameContent, BuildMemo } from "../../../app/src/screens/main/analysis-content.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

type Entry = AnalysisOf<"section">;
const entryOf = (over: Partial<Entry> = {}): Entry => ({ id: "a1", kind: "section", name: "Section 1", visible: true, target: { kind: "allBodies" }, plane: { kind: "originPlane", plane: "xz" }, offset: 0, flip: false, showCap: true, ...over });

const docOf = (entries: Analysis[], hidden: string[] = []): HalfCubeDocument => {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ id: "root", name: "Part", bodies: ["b1", "b2"].map((id) => ({ id, name: `Body ${id}`, createdBy: "f1", visible: !hidden.includes(id) })) }], analyses: entries };
};
const body = (id: string, x: number, over: Record<string, unknown> = {}) => ({
  id, featureId: "f1", meshKey: `${id}k1`, preview: false, volume: 1, area: 1,
  bbox: { min: { x, y: -20, z: 0 }, max: { x: x + 30, y: 20, z: 10 } },
  faces: [{ name: "f1:end", surface: "plane", plane: { point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } }, triangleStart: 0, triangleCount: 0 }, { name: "f1:side", surface: "cylinder", triangleStart: 0, triangleCount: 0 }],
  edges: [], mesh: {}, ...over,
});
const viewOf = (bodies = [body("b1", 0), body("b2", 40)]): ModelView => ({ revision: 3, purpose: "commit", pending: false, steps: [], bodies }) as unknown as ModelView;
const options = { shaded: true, locale: { t: ((key: string) => key) as never, decimalComma: false } };
const answer = (bodies: SectionPropertiesResult["bodies"]): SectionPropertiesResult => ({ type: "sectionPropertiesResult", replyTo: 1, revision: 3, bodies, timeMs: 1 });

describe("where the view is cut", () => {
  const ctx = { doc: docOf([]), view: viewOf() };
  it("hides the side the normal points to, or the other one with flip; the offset runs along the normal of the plane either way", () => {
    // The XZ plane looks along -Y.
    expect(cutOf(ctx, entryOf({ offset: 5 }))).toEqual({ point: { x: 0, y: -5, z: 0 }, normal: { x: 0, y: -1, z: 0 } });
    const flipped = cutOf(ctx, entryOf({ offset: 5, flip: true }))!;
    expect(flipped.point).toEqual({ x: 0, y: -5, z: 0 });
    expect(flipped.normal.y).toBe(1);
  });

  it("lies on a flat face, and nowhere while the model does not have the plane", () => {
    const face = (name: string) => ({ plane: { kind: "bodyFace" as const, face: { body: "b1", face: name } } });
    expect(cutOf(ctx, entryOf({ ...face("f1:end"), offset: -4 }))).toEqual({ point: { x: 0, y: 0, z: 6 }, normal: { x: 0, y: 0, z: 1 } });
    expect(cutOf(ctx, entryOf(face("f1:side")))).toBeNull();
    const doc = docOf([entryOf(face("f9:end"))]);
    expect(planRequests(doc, ctx.view).others).toEqual([]);
    expect(buildAnalysisContent(doc, ctx.view, new AnalysisStore(), options, new BuildMemo()).statuses.get("a1")).toMatchObject({ state: "empty" });
  });

  it("goes through every body of the target that is shown, mesh bodies included", () => {
    expect(cutBodies(ctx, entryOf()).map((b) => b.body.id)).toEqual(["b1", "b2"]);
    expect(cutBodies({ ...ctx, doc: docOf([], ["b1"]) }, entryOf()).map((b) => b.body.id)).toEqual(["b2"]);
    expect(cutBodies({ ...ctx, view: viewOf([body("b1", 0, { kind: "mesh" })] as never) }, entryOf({ target: { kind: "component", component: "root" } })).map((b) => b.body.id)).toEqual(["b1"]);
  });
});

describe("a section in a document with placed parts", () => {
  const doc = occurrenceBase();
  const there = expandPlaces(doc).find((p) => p.path === "i4/i2")!.at;
  const at = (over: Partial<Entry>, activePlace = "i4/i2") => cutOf({ doc, view: { ...viewOf([]), bodies: [] }, activeComponent: "h1", activePlace }, entryOf(over))!;
  const h1 = { kind: "component", component: "h1" } as const;
  const list = ({ x, y, z }: { x: number; y: number; z: number }): number[] => [x, y, z];

  it("the origin plane of the part it cuts lies at the place that is worked at, that of everything in the document", () => {
    expect(at({})).toEqual({ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: -1, z: 0 } });
    const cut = at({ target: h1, offset: 5 });
    list(cut.point).forEach((v, i) => expect(v).toBeCloseTo(applyPlacement(there, [0, -5, 0])[i]!, 9));
    list(cut.normal).forEach((v, i) => expect(v).toBeCloseTo(applyDirection(there, [0, -1, 0])[i]!, 9));
    expect(list(at({ target: h1 }, "i1").point)).not.toEqual(list(at({ target: h1 }).point));
  });

  it("an origin plane that is clicked in a part is the one that is meant, also when everything is cut", () => {
    const ctx = { doc, view: viewOf([]), activeComponent: "h1", activePlace: "i4/i2" };
    const plane = { kind: "originPlane", plane: "xz" } as const;
    expect(chosenPlane(ctx, h1, plane)).toBe(plane);
    const free = chosenPlane(ctx, { kind: "allBodies" }, plane);
    expect(free.kind).toBe("free");
    list(at({ plane: free }).normal).forEach((v, i) => expect(v).toBeCloseTo(list(at({ target: h1 }).normal)[i]!, 9));
    expect(chosenPlane({ ...ctx, activeComponent: "root", activePlace: "" }, { kind: "allBodies" }, plane)).toBe(plane);
  });
});

describe("the request and what is built from it", () => {
  it("asks once for the exact areas of all bodies, for the plane with the side that is hidden", async () => {
    const doc = docOf([entryOf({ offset: 2 })]);
    const [want, ...more] = planRequests(doc, viewOf()).others;
    expect(more).toEqual([]);
    const sent: unknown[] = [];
    await want!.ask({ request: (c: unknown) => (sent.push(c), Promise.resolve({ message: answer([]), payload: null })) } as unknown as AnalysisService);
    expect(sent).toEqual([{ type: "inspect.sectionProperties", bodies: ["b1", "b2"], plane: { point: { x: 0, y: -2, z: 0 }, normal: { x: 0, y: -1, z: 0 } } }]);
  });

  it("has a key that follows the plane and the bodies and nothing else", () => {
    const ctx = { doc: docOf([]), view: viewOf() };
    const key = (over: Partial<Entry>, view = ctx.view) => areaWant(cutBodies({ ...ctx, view }, entryOf(over)), cutOf(ctx, entryOf(over))!).key;
    expect(key({ showCap: false, name: "Other" })).toBe(key({}));
    expect(key({ offset: 1 })).not.toBe(key({}));
    expect(key({ flip: true })).not.toBe(key({}));
    expect(key({}, viewOf([body("b1", 0, { meshKey: "b1k2" }), body("b2", 40)]))).not.toBe(key({}));
    // The same plane by another way: the offset 0 with either sign.
    expect(key({ offset: -0 })).toBe(key({ offset: 0 }));
  });

  it("draws the cut before the engine has answered; the areas come with the answer, the bodies that are missed are left out", () => {
    const doc = docOf([entryOf()]);
    const view = viewOf();
    const store = new AnalysisStore();
    const memo = new BuildMemo();
    const first = buildAnalysisContent(doc, view, store, options, memo);
    expect(first.content.sections).toEqual([{ key: "a1", bodies: ["b1", "b2"], leaves: [], point: [0, 0, 0], normal: [0, -1, 0], showCap: true }]);
    expect(first.statuses.get("a1")).toMatchObject({ state: "ready", facts: { state: "computing" } });
    const want = planRequests(doc, view).others[0]!;
    store.set(want.channel, want.key, { state: "ready", value: answer([{ body: "b1", meshKey: "b1k1", pieces: 2, area: 120.5, center: { x: 0, y: 0, z: 0 } }, { body: "b2", meshKey: "b2k1", pieces: 0, area: 0 }]) });
    const second = buildAnalysisContent(doc, view, store, options, memo);
    expect(second.statuses.get("a1")!.facts).toEqual({ state: "ready", areas: [{ body: "b1", name: "Body b1", area: 120.5, pieces: 2, failed: false }], total: 120.5 } satisfies SectionFacts);
    // The picture is the same: the view has nothing to do for the answer.
    expect(sameContent(first.content, second.content)).toBe(true);
  });

  describe("the bodies that are cut while a dialog shows a preview", () => {
    const two = (entry: Entry): HalfCubeDocument => {
      const bodyOf = (id: string) => ({ id, name: id, createdBy: "f1", visible: true });
      return { ...docOf([entry]), components: [{ id: "root", name: "Part", bodies: [bodyOf("b1")] }, { id: "c2", name: "Lid", bodies: [bodyOf("b2")] }] };
    };
    const sectionOf = (doc: HalfCubeDocument, view = viewOf()) => buildAnalysisContent(doc, view, new AnalysisStore(), options, new BuildMemo()).content.sections?.[0];

    it("are the ones of the target, also one that is only shown as a preview", () => {
      const view = viewOf([body("b1", 0, { preview: true }), body("b2", 40)] as never);
      expect(sectionOf(two(entryOf()), view)).toMatchObject({ bodies: ["b1", "b2"], leaves: [] });
      // The top component has every body, those of the components below it too.
      expect(sectionOf(two(entryOf({ target: { kind: "component", component: "root" } })), view)).toMatchObject({ bodies: ["b1", "b2"], leaves: [] });
    });

    it("are new ones too where the target takes them in, and never the ones of another component", () => {
      // All bodies: whatever comes is cut. One component: what the dialog adds to it; of another component nothing.
      expect(sectionOf(two(entryOf()))).toMatchObject({ leaves: [] });
      const other = sectionOf(two(entryOf({ target: { kind: "component", component: "c2" } })))!;
      expect(other.bodies).toEqual(["b2"]);
      expect(other).not.toHaveProperty("leaves");
    });
  });

  it("says that an area could not be computed, for one body or for all, and draws the cut all the same", () => {
    const doc = docOf([entryOf()]);
    const view = viewOf();
    const want = planRequests(doc, view).others[0]!;
    const factsWith = (value: Parameters<AnalysisStore["set"]>[2]) => {
      const store = new AnalysisStore();
      store.set(want.channel, want.key, value);
      const built = buildAnalysisContent(doc, view, store, options, new BuildMemo());
      expect(built.content.sections).toHaveLength(1);
      return built.statuses.get("a1")!.facts as SectionFacts;
    };
    expect(factsWith({ state: "failed", code: "kernel_failed", message: "x" }).state).toBe("failed");
    const partly = factsWith({ state: "ready", value: answer([{ body: "b1", meshKey: "b1k1", pieces: 0, area: 0, problem: { code: "kernel_failed", message: "x" } as never }, { body: "b2", meshKey: "b2k1", pieces: 1, area: 7, center: { x: 0, y: 0, z: 0 } }]) });
    expect(partly.areas.map((a) => [a.body, a.failed])).toEqual([["b1", true], ["b2", false]]);
    expect(partly.total).toBe(7);
  });

  it("a hidden entry cuts nothing and asks for nothing", () => {
    const doc = docOf([entryOf({ visible: false })]);
    expect(planRequests(doc, viewOf()).others).toEqual([]);
    expect(buildAnalysisContent(doc, viewOf(), new AnalysisStore(), options, new BuildMemo()).content.sections ?? []).toEqual([]);
  });
});

describe("the frame of the plane", () => {
  it("is as large as the bodies across the plane, a little more, with its middle in theirs, and does not move with the offset", () => {
    const ctx = { doc: docOf([]), view: viewOf() };
    const h = handleOf(ctx, entryOf({ offset: 6 }))!;
    // The bodies reach from x 0 to 70 and z 0 to 10.
    expect(h.point[0]).toBeCloseTo(35, 9);
    expect(h.point[1]).toBeCloseTo(0, 9);
    expect(h.point[2]).toBeCloseTo(5, 9);
    expect(h.normal).toEqual([0, -1, 0]);
    expect(h.offset).toBe(6);
    const [a, b] = [Math.max(...h.half), Math.min(...h.half)];
    expect(a).toBeGreaterThan(35);
    expect(a).toBeLessThan(45);
    expect(b).toBeGreaterThan(5);
    expect(b).toBeLessThan(15);
    expect(h.hidden).toBe(1);
    // Flipped, the same plane and frame; only the side of the hollow arrow changes: the hidden side is the other way along the normal.
    expect(handleOf(ctx, entryOf({ offset: 6, flip: true }))).toEqual({ ...h, hidden: -1 });
    expect(handleOf({ ...ctx, doc: docOf([], ["b1", "b2"]) }, entryOf())).toBeNull();
  });
});

describe("a new section", () => {
  const start = (selection: unknown[]) => section.startSettings!({ doc: docOf([]), view: viewOf(), selectedSketchId: null, selection: selection as never });
  it("starts on the plane or the flat face that is selected, otherwise on its default plane", () => {
    expect(start([{ kind: "plane", plane: "yz" }])).toEqual({ plane: { kind: "originPlane", plane: "yz" } });
    expect(start([{ kind: "face", bodyId: "b1", faceId: 0 }])).toEqual({ plane: { kind: "bodyFace", face: { body: "b1", face: "f1:end" } } });
    for (const selection of [[], [{ kind: "face", bodyId: "b1", faceId: 1 }], [{ kind: "body", bodyId: "b1" }], [{ kind: "plane", plane: "yz" }, { kind: "plane", plane: "xy" }]]) expect(start(selection)).toEqual({});
  });

  it("is offered, cuts all bodies, has offset 0 and a closed cut, and takes no list of bodies", () => {
    const rules = rulesOf("section");
    expect(rules.ready).toBe(true);
    expect(rules.defaults()).toEqual({ plane: { kind: "originPlane", plane: "xz" }, offset: 0, flip: false, showCap: true });
    expect(section.startTarget({ doc: docOf([]), view: viewOf(), selectedSketchId: null, selection: [] })).toEqual({ kind: "allBodies" });
  });
});

describe("a dragged offset", () => {
  const settings = docOf([]).settings;
  it("is a round number in the unit of the document, inside the limits of a model, and never minus zero", () => {
    expect(draggedOffset(12.34567, { ...settings, lengthUnit: "mm" })).toBe(12.35);
    expect(draggedOffset(2.5412, { ...settings, lengthUnit: "in" })).toBe(2.54);
    expect(Object.is(draggedOffset(-0.0001, { ...settings, lengthUnit: "mm" }), 0)).toBe(true);
    expect(draggedOffset(1e12, settings)).toBe(MAX_MODEL_EXTENT_MM);
    expect(draggedOffset(-1e12, settings)).toBe(-MAX_MODEL_EXTENT_MM);
  });
});

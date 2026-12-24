// Occurrences, one component at several places (document/occurrences.ts): spaces, what ties a component to others, places and their names, every change with
// its refusals, and the rules of the document check on the list the engine's test reads too.
import { describe, expect, it } from "vitest";
import { composePlacements, placementsClose, type Placement } from "../../../app/src/assembly/placement.ts";
import { componentDepth, componentOf, containmentOf, goneWith, inTreeOrder, isWithin, parentOf, subtreeHeight, subtreeIds, withoutComponents } from "../../../app/src/document/components.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import {
  addOccurrence,
  changeOccurrence,
  closednessOf,
  countPlaces,
  expandPlaces,
  giveOwnSpace,
  hasOwnSpace,
  MAX_OCCURRENCE_PLACES,
  occurrenceNames,
  placementOf,
  placesByComponent,
  removeOccurrence,
  spaceOf,
  spacesOf,
  storedPlace,
  takeOwnSpace,
  type OccurrenceChange,
} from "../../../app/src/document/occurrences.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { OCCURRENCE_CASES, occurrenceBase, occurrenceDocument } from "../../fixtures/engine/occurrence-cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const quarter: Placement = { move: [10, 0, 0], turn: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
const ids = () => {
  let n = 500;
  return () => `i${n++}`;
};
function done(change: OccurrenceChange): HalfCubeDocument {
  if (!change.ok) throw new Error(JSON.stringify(change.refusal));
  expect(documentProblems(change.doc)).toEqual([]);
  return change.doc;
}
const why = (change: OccurrenceChange) => (change.ok ? null : change.refusal);
/** The base without any occurrence: h1 with h2 in it, h3 and h4 lie once in root. */
const plain = (): HalfCubeDocument => withCurrentFormat({ ...occurrenceBase(), occurrences: [] });
/** A step of `component` that adds to the end face of a body. */
const onFaceOf = (id: string, component: string, body: string, step: string): Feature =>
  ({ id, type: "extrude", name: id, component, face: { body, face: `${step}:end` }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body });
const withStep = (doc: HalfCubeDocument, ...steps: Feature[]): HalfCubeDocument => ({ ...doc, timeline: [...doc.timeline, ...steps] });

describe("the rules of the document check", () => {
  it.each(OCCURRENCE_CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const start = performance.now();
    const problems = documentProblems(occurrenceDocument(c));
    expect(problems.length === 0).toBe(c.expected === null);
    expect(problems.join("\n")).toContain(c.expected ?? "");
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("refuse numbers that are none and fields nobody knows", () => {
    const [, second] = occurrenceBase().occurrences!;
    const changes = [{ place: { ...second!.place!, turn: { x: 0, y: 0, z: 0, w: Number.NaN } } }, { place: { move: second!.place!.move } }, { hidden: false }, { joint: "v1" }, { in: 3 }];
    const accepted = changes.filter((change) => {
      const doc = occurrenceBase();
      doc.occurrences![1] = { ...second!, ...change } as never;
      return documentProblems(doc).length === 0;
    });
    expect(accepted).toEqual([]);
  });

  it("a step of any kind is refused as soon as something it needs lies in another space, and fine when all of it lies in one", () => {
    const quiet: string[] = [];
    const wrong: string[] = [];
    for (const [kind, sample] of Object.entries(KIND_SAMPLES)) {
      const doc = withCurrentFormat(sample());
      const last = doc.timeline.at(-1)!;
      const made = new Set(doc.components.flatMap((c) => c.bodies).filter((b) => b.createdBy === last.id).map((b) => b.id));
      const [root] = doc.components;
      const split: HalfCubeDocument = {
        ...doc,
        format: 5,
        components: [{ ...root!, bodies: root!.bodies.filter((b) => !made.has(b.id)) }, { id: "h90", name: "Teil", bodies: root!.bodies.filter((b) => made.has(b.id)) }],
        timeline: doc.timeline.map((f) => (f === last ? { ...f, component: "h90" } : f)),
        occurrences: [{ id: "i91", component: "h90", in: "root" }],
      };
      const problems = documentProblems(split);
      if (problems.length === 0) quiet.push(kind);
      else if (!problems.every((p) => p.includes("a step stays in one space"))) wrong.push(`${kind}: ${problems.join()}`);
      const whole: HalfCubeDocument = {
        ...split,
        components: [{ ...root!, bodies: [] }, { ...split.components[1]!, bodies: root!.bodies }],
        timeline: doc.timeline.map((f) => ({ ...f, component: "h90" })),
      };
      wrong.push(...documentProblems(whole).map((p) => `${kind} in one space: ${p}`));
    }
    expect(wrong).toEqual([]);
    // These work with nothing but the origin, or bring their own shape along.
    expect(quiet.sort()).toMatchInlineSnapshot(`
      [
        "box",
        "cadImport",
        "coil",
        "constructionPlane",
        "coordinateSystem",
        "cylinder",
        "meshImport",
        "sphere",
        "torus",
      ]
    `);
  });
});

describe("spaces and the tree", () => {
  it("a component with occurrences has its own space, what is below it shares it", () => {
    const doc = occurrenceBase();
    expect([...spacesOf(doc)]).toEqual([["root", "root"], ["h3", "h3"], ["h4", "root"], ["h1", "h1"], ["h2", "h1"]]);
    for (const [c, space] of spacesOf(doc)) expect(spaceOf(doc, c)).toBe(space);
    expect(["root", "h1", "h2", "h3", "h4"].filter((c) => hasOwnSpace(doc, c))).toEqual(["root", "h1", "h3"]);
    expect([...spacesOf(plain()).values()].every((s) => s === "root")).toBe(true);
  });

  it("stands in the tree once, at its first occurrence; depth, height, circles and deletes count every one", () => {
    const doc = occurrenceBase();
    expect(parentOf(doc, componentOf(doc, "h1")!)).toBe("root");
    expect(inTreeOrder(doc).map((e) => [e.component.id, e.level])).toEqual([["root", 0], ["h1", 1], ["h2", 2], ["h3", 1], ["h4", 1]]);
    expect(componentDepth(doc, "h2")).toBe(3);
    expect([subtreeHeight(doc, "root"), subtreeHeight(doc, "h3"), subtreeHeight(doc, "h1")]).toEqual([3, 2, 1]);
    expect(isWithin(doc, "h3", "h2")).toBe(true);
    expect(isWithin(doc, "h1", "h3")).toBe(false);
    expect(goneWith(doc, "h3")).toEqual(["h3"]);
    const only = done(removeOccurrence(doc, "i1"));
    expect(goneWith(only, "h3").sort()).toEqual(["h1", "h2", "h3"]);
    expect(goneWith(plain(), "h1")).toEqual(subtreeIds(plain(), "h1"));
    expect(containmentOf(doc).circle).toBeNull();
  });

  it("says nothing of them to the engine: the same document as without, format included", () => {
    const doc = occurrenceBase();
    expect(JSON.stringify(withoutComponents(doc))).toBe(JSON.stringify(withoutComponents(plain())));
    const bare = plain();
    expect(withoutComponents(bare).format).toBe(4);
  });
});

describe("what ties a component to others", () => {
  it("nothing: it is closed, with what is below it", () => {
    expect(closednessOf(plain(), "h1")).toEqual({ closed: true, holding: [], together: ["h1"] });
    expect(closednessOf(withStep(plain(), onFaceOf("f6", "h2", "b1", "f1")), "h1")).toMatchObject({ closed: true, together: ["h1"] });
    expect([closednessOf(plain(), "root"), closednessOf(plain(), "h99")]).toEqual([null, null]);
  });

  it("names the steps and the smallest set that is closed together", () => {
    // h4 builds on h1, and h3 on what h4 made: taking h1 takes all three.
    const box: Feature = { ...plain().timeline[0]!, id: "f7", name: "f7", component: "h3", body: "b7" } as Feature;
    const doc = { ...withStep(plain(), onFaceOf("f6", "h4", "b1", "f1"), box, onFaceOf("f8", "h3", "b4", "f4")) };
    doc.components = doc.components.map((c) => (c.id === "h3" ? { ...c, bodies: [{ id: "b7", name: "b7", createdBy: "f7", visible: true }] } : c));
    expect(documentProblems(doc)).toEqual([]);
    expect(closednessOf(doc, "h1")).toEqual({ closed: false, holding: [{ step: "f6", components: ["h4"] }], together: ["h1", "h3", "h4"] });
    // From inside: h2 alone is tied to h1 only when a step is.
    expect(closednessOf(plain(), "h2")).toMatchObject({ closed: true });
    expect(closednessOf(withStep(plain(), onFaceOf("f6", "h2", "b1", "f1")), "h2")).toEqual({ closed: false, holding: [{ step: "f6", components: ["h1"] }], together: ["h1"] });
  });

  it("has no such set when the top component would have to be in it", () => {
    expect(closednessOf(withStep(plain(), onFaceOf("f6", "root", "b1", "f1")), "h1")).toEqual({ closed: false, holding: [{ step: "f6", components: ["root"] }], together: null });
  });

  it("putting the set into one component makes one that can have its own space", () => {
    const doc = withStep(plain(), onFaceOf("f6", "h4", "b1", "f1"));
    const { together } = closednessOf(doc, "h1")!;
    const joined = { ...doc, components: [...doc.components.map((c) => (together!.includes(c.id) ? { ...c, parent: "h20" } : c)), { id: "h20", name: "Zusammen", bodies: [] }] };
    expect(closednessOf(joined, "h20")).toMatchObject({ closed: true });
    done(giveOwnSpace(joined, "h20", "i30"));
  });
});

describe("places", () => {
  it("every way to a component, in order, with where it lies in the document", () => {
    const places = expandPlaces(occurrenceBase());
    expect(places.map((p) => [p.path, p.component, p.hidden])).toEqual([
      ["", "root", false],
      ["i1", "h1", false],
      ["i3", "h3", false],
      ["i3/i2", "h1", false],
      ["i4", "h3", true],
      ["i4/i2", "h1", true],
    ]);
    const [inner, outer] = [placementOf(occurrenceBase().occurrences![1]!), placementOf(occurrenceBase().occurrences![3]!)];
    expect(placementsClose(places[5]!.at, composePlacements(outer, inner), { distance: 1e-9, angle: 1e-9 })).toBe(true);
    expect(places[5]!.at.move).toEqual([110, 0, -5]);
    const of = placesByComponent(occurrenceBase());
    expect(of.get("h2")!.map((p) => p.path)).toEqual(["i1", "i3/i2", "i4/i2"]);
    expect(of.get("h4")!.map((p) => p.path)).toEqual([""]);
  });

  it("are counted as they would be laid out, and never beyond the limit", () => {
    for (const c of OCCURRENCE_CASES.filter((x) => x.expected === null)) {
      const doc = occurrenceDocument(c);
      const { places, bodies } = countPlaces(doc);
      const laid = expandPlaces(doc);
      const of = placesByComponent(doc);
      expect([c.name, places, bodies]).toEqual([c.name, laid.length - 1, doc.components.reduce((n, x) => n + x.bodies.length * of.get(x.id)!.length, 0)]);
    }
    const huge = occurrenceDocument(OCCURRENCE_CASES.find((c) => c.name.startsWith("three to the power"))!);
    expect(countPlaces(huge).places).toBe(MAX_OCCURRENCE_PLACES + 1);
    expect(() => expandPlaces(huge)).toThrow(RangeError);
  });

  it("are named after the component with a number, or as the user says", () => {
    expect(Object.fromEntries(occurrenceNames(occurrenceBase()))).toEqual({ i1: "Halter:1", i2: "Links", i3: "Baugruppe:1", i4: "Baugruppe:2" });
    const more = done(addOccurrence(occurrenceBase(), { component: "h1", in: "root" }, ids()));
    expect(occurrenceNames(more).get("i500")).toBe("Halter:3");
  });

  it("a placement is stored in one form: no field for none, no negative zero, w not below 0", () => {
    expect(storedPlace({ move: [0, -0, 0], turn: [0, 0, 0, -1] })).toBeUndefined();
    expect(JSON.stringify(storedPlace({ move: [1, -0, 0], turn: [-0, 0, 0, 1] }))).toBe('{"move":{"x":1,"y":0,"z":0},"turn":{"x":0,"y":0,"z":0,"w":1}}');
    expect(storedPlace({ move: [0, 0, 0], turn: [0, 0, -1, -1] })!.turn.w).toBeCloseTo(Math.SQRT1_2, 12);
  });
});

describe("changes", () => {
  it("gives a component its own space where it is, and takes it back", () => {
    const start = plain();
    const own = done(giveOwnSpace(start, "h2", "i30"));
    expect(own.format).toBe(5);
    expect(own.occurrences).toEqual([{ id: "i30", component: "h2", in: "h1" }]);
    expect(componentOf(own, "h2")).not.toHaveProperty("parent");
    const back = done(takeOwnSpace(own, "h2"));
    expect(serializeDocument(back)).toBe(serializeDocument(start));
    expect(back).not.toHaveProperty("occurrences");
    const hidden = done(takeOwnSpace(done(changeOccurrence(own, "i30", { hidden: true })), "h2"));
    expect(componentOf(hidden, "h2")).toMatchObject({ parent: "h1", hidden: true });
  });

  it("puts a component at one more place; the first time it keeps the one it has", () => {
    const doc = done(addOccurrence(plain(), { component: "h1", in: "h3", placement: quarter, name: "Links" }, ids()));
    expect(doc.occurrences).toEqual([
      { id: "i500", component: "h1", in: "root" },
      { id: "i501", component: "h1", in: "h3", place: { move: { x: 10, y: 0, z: 0 }, turn: { x: 0, y: 0, z: expect.closeTo(Math.SQRT1_2, 12), w: expect.closeTo(Math.SQRT1_2, 12) } }, name: "Links" },
    ]);
  });

  it("changes a place, its component, its name, its eye and its hold, and gives the same document when nothing is different", () => {
    const doc = occurrenceBase();
    const moved = done(changeOccurrence(doc, "i1", { placement: quarter, in: "h4", name: "Vorn", hidden: true, fixed: true }));
    expect(moved.occurrences![0]).toMatchObject({ id: "i1", component: "h1", in: "h4", name: "Vorn", hidden: true, fixed: true });
    const reset = done(changeOccurrence(moved, "i1", { placement: { move: [0, 0, 0], turn: [0, 0, 0, 1] }, in: "root", name: null, hidden: false, fixed: false }));
    expect(reset).toEqual(doc);
    expect(changeOccurrence(doc, "i2", { name: "Links", fixed: true, hidden: false })).toEqual({ ok: true, doc });
    expect((changeOccurrence(doc, "i2", { in: "h3" }) as { doc: HalfCubeDocument }).doc).toBe(doc);
  });

  it("says why something is not possible, and changes nothing", () => {
    const doc = occurrenceBase();
    const tied = withStep(plain(), onFaceOf("f6", "root", "b1", "f1"));
    const next = () => {
      throw new Error("no id is taken for something that is refused");
    };
    const add = (d: HalfCubeDocument, component: string, where: string, placement?: Placement) => why(addOccurrence(d, { component, in: where, ...(placement ? { placement } : {}) }, next));
    expect(add(doc, "h99", "root")).toEqual({ reason: "not_found", kind: "component", id: "h99" });
    expect(add(doc, "h1", "h99")).toEqual({ reason: "not_found", kind: "component", id: "h99" });
    expect(add(doc, "root", "h1")).toEqual({ reason: "root" });
    expect(add(doc, "h3", "h2")).toEqual({ reason: "circle", component: "h3", in: "h2" });
    expect(add(doc, "h1", "root", { move: [0, 0, 600_000], turn: [0, 0, 0, 1] })).toEqual({ reason: "place" });
    expect(add(doc, "h1", "root", { move: [0, 0, 0], turn: [0, 0, 0, 2] })).toEqual({ reason: "place" });
    expect(add(tied, "h1", "root")).toMatchObject({ reason: "not_closed", closedness: { holding: [{ step: "f6" }], together: null } });
    expect(why(giveOwnSpace(tied, "h1", "i9"))).toMatchObject({ reason: "not_closed" });
    expect(why(giveOwnSpace(doc, "h1", "i9"))).toEqual({ reason: "placed", id: "h1" });
    expect(why(giveOwnSpace(doc, "root", "i9"))).toEqual({ reason: "root" });
    expect(why(takeOwnSpace(doc, "h1"))).toEqual({ reason: "not_back", occurrences: 2 });
    expect(why(takeOwnSpace(doc, "h4"))).toEqual({ reason: "not_back", occurrences: 0 });
    expect(why(takeOwnSpace(done(changeOccurrence(done(giveOwnSpace(plain(), "h4", "i9")), "i9", { placement: quarter })), "h4"))).toEqual({ reason: "not_back", occurrences: 1 });
    expect(why(removeOccurrence(done(removeOccurrence(doc, "i1")), "i2"))).toEqual({ reason: "last", component: "h1" });
    expect(why(removeOccurrence(doc, "i99"))).toEqual({ reason: "not_found", kind: "occurrence", id: "i99" });
    expect(why(changeOccurrence(doc, "i3", { in: "h1" }))).toEqual({ reason: "circle", component: "h3", in: "h1" });
    const deep = occurrenceDocument(OCCURRENCE_CASES.find((c) => c.name.startsWith("components 32 levels"))!);
    expect(why(changeOccurrence(deep, "i3", { in: "h131" }))).toMatchObject({ reason: "too_deep", depth: 35 });
    const full = occurrenceDocument(OCCURRENCE_CASES.find((c) => c.name.startsWith("ten thousand occurrences"))!);
    expect(why(addOccurrence(full, { component: "h9", in: "root" }, ids()))).toEqual({ reason: "too_many", allowed: MAX_OCCURRENCE_PLACES });
    expect(doc).toEqual(occurrenceBase());
  });

  it("are undone and redone as whole documents; a commit that crosses two spaces is refused", () => {
    const store = new DocumentStore(plain());
    const before = store.getSnapshot();
    store.commit(done(addOccurrence(before, { component: "h1", in: "root", placement: quarter }, () => store.newId("i"))));
    const after = store.getSnapshot();
    expect(after.occurrences).toHaveLength(2);
    expect(() => store.commit(withStep(after, onFaceOf("f6", "root", "b1", "f1")))).toThrow("a step stays in one space");
    expect(store.getSnapshot()).toBe(after);
    store.undo();
    expect(store.getSnapshot()).toBe(before);
    store.redo();
    expect(store.getSnapshot()).toBe(after);
  });
});

// The lock of the linked parts in the document store (document/link-lock.ts): what is refused and what is free when a document is committed, whoever does it; rounding,
// undo and redo, the permit and who may make one. Every command against a linked part: tests/unit/commands/linked-part.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { withStoredJointResults, withJointResults, type JointsAnswer } from "../../../app/src/assembly/apply-joints.ts";
import { formulaWords, linkPermit, LinkedPartLocked, linkedChange, linkedRefusal, linkedRefusalMessage, lockedPart, type LinkedWhat } from "../../../app/src/document/link-lock.ts";
import { withLinks } from "../../../app/src/document/links.ts";
import { deleteAppearance, deleteMaterial, updateAppearance, updateMaterial } from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Component, Feature, HalfCubeDocument, Joint, Occurrence, Parameter } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { linkBase } from "../../fixtures/engine/link-cases.ts";
import { hostDocument, linkedDocument, linkInto, partFile } from "../../fixtures/links/linked-document.ts";
import { partContent } from "../../fixtures/links/part-content.ts";

const L = linkedDocument();
const { doc, part, id } = L;

type Doc = HalfCubeDocument;
const change = <T extends { id: string }>(list: readonly T[] | undefined, which: string, to: Partial<T> | ((x: T) => T)): T[] => {
  if (!list?.some((x) => x.id === which)) throw new Error(`no ${which}`);
  return list.map((x) => (x.id === which ? (typeof to === "function" ? to(x) : { ...x, ...to }) : x));
};
const step = (which: string, to: object): Doc => ({ ...doc, timeline: change<Feature>(doc.timeline, which, (f) => ({ ...f, ...to })) });
const component = (which: string, to: Partial<Component>): Doc => ({ ...doc, components: change<Component>(doc.components, which, to) });
const body = (which: string, to: object): Doc => ({ ...doc, components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === which ? { ...b, ...to } : b)) })) });
const occurrence = (which: string, to: Partial<Occurrence>): Doc => ({ ...doc, occurrences: change<Occurrence>(doc.occurrences, which, to) });
const parameter = (which: string, to: Partial<Parameter>): Doc => ({ ...doc, parameters: change<Parameter>(doc.parameters, which, to) });

/** Why the store refuses the commit, and whether it is as it was after that, with no step to undo; null when it takes it. */
function refused(next: Doc, base: Doc = doc): { what: LinkedWhat; id: string; untouched: boolean } | null {
  const store = new DocumentStore(base);
  const before = store.getSnapshot();
  try {
    store.commit(next);
    return null;
  } catch (error) {
    if (!(error instanceof LinkedPartLocked)) throw error;
    return { what: error.refusal.what, id: error.refusal.id, untouched: store.getSnapshot() === before && !store.canUndo };
  }
}
const no = (what: LinkedWhat, about: string) => ({ what, id: about, untouched: true });

/** The store after the commit. */
function taken(next: Doc, base: Doc = doc): DocumentStore {
  const store = new DocumentStore(base);
  store.commit(next);
  return store;
}

describe("the content of a linked part stays", () => {
  it.each<[string, Doc, LinkedWhat, string]>([
    ["a value of a step", step(id("f13"), { height: { value: 6, unit: "mm" } }), "content", id("f13")],
    ["the name of a step", step(id("f13"), { name: "Anders" }), "content", id("f13")],
    ["a step switched off", step(id("f13"), { suppressed: true }), "content", id("f13")],
    ["a body renamed", body(id("b1"), { name: "Anders" }), "content", id("b1")],
    ["a body with another material", body(id("b1"), { material: "x7" }), "content", id("b1")],
    ["a body without its material", body(id("b1"), { material: undefined }), "content", id("b1")],
    ["a component in it renamed", component(id("h3"), { name: "Anders" }), "content", id("h3")],
    ["a place in it moved", occurrence(id("i5"), { place: { move: { x: 1, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }), "content", id("i5")],
    ["a joint in it moved", { ...doc, joints: change<Joint>(doc.joints, id("j6"), (j) => ({ ...j, values: [6] })) }, "content", id("j6")],
    ["a joint in it gone", { ...doc, joints: doc.joints!.filter((j) => j.id !== id("j6")) }, "content", id("j6")],
    ["a parameter commented", parameter(id("q9"), { comment: "x" }), "content", id("q9")],
    ["its material changed", { ...doc, materials: change(doc.materials, id("x9"), { density: 2 }) }, "content", id("x9")],
    ["its appearance changed", { ...doc, appearances: change(doc.appearances, id("y9"), { baseColor: "#000000" }) }, "content", id("y9")],
    ["its group renamed", { ...doc, stepGroups: change(doc.stepGroups, id("g10"), { name: "x" }) }, "content", id("g10")],
    ["its set gone", { ...doc, selectionSets: [] }, "content", id("w10")],
    ["its steps in another order", { ...doc, timeline: [...doc.timeline.slice(0, -2), doc.timeline.at(-1)!, doc.timeline.at(-2)!] }, "order", id("f12")],
    ["the marker between its steps", { ...doc, rollbackBefore: id("f12") }, "marker", id("f12")],
    ["a new thing in it", { ...doc, components: [...doc.components, { id: "h50", name: "Neu", parent: part, bodies: [] }] }, "into", "h50"],
    ["a new thing deeper in it", { ...doc, components: [...doc.components, { id: "h50", name: "Neu", parent: id("h3"), bodies: [] }] }, "into", "h50"],
    ["a new parameter with its mark", { ...doc, parameters: [...doc.parameters, { ...doc.parameters[0]!, id: id("q77"), name: "Fremd" }] }, "content", id("q77")],
    ["its material on another body", body("b8", { material: id("x9") }), "look", "b8"],
    ["its appearance on a face of another body", body("b8", { faceAppearances: [{ face: "f8:end", appearance: id("y9") }] }), "look", "b8"],
    ["a formula with its parameter", parameter("q5", { value: { value: 30, unit: "mm" }, expression: "Hoehe" }), "formula", "q5"],
    ["a formula with the number of its dimension", step("f4", { width: { value: 60, unit: "mm", expression: "d0" } }), "formula", "f4"],
  ])("%s", (_title, next, what, about) => expect(refused(next)).toEqual(no(what, about)));

  it("the name a formula used is said the way it is written", () => {
    const refusal = linkedRefusal(doc, parameter("q5", { expression: "HOEHE + breite" }))!;
    expect(refusal).toEqual({ what: "formula", component: part, name: "Bein", id: "q5", used: "Hoehe" });
    expect(linkedRefusalMessage(refusal)).toBe(`The part "Bein" (${part}) comes from a file and is changed only there: a formula of "q5" would use its name "Hoehe".`);
    expect([...formulaWords({ a: { expression: "2 * Länge_1 + max(d3, b)" } })]).toEqual(["länge_1", "max", "d3", "b"]);
  });

  it("the link itself", () => {
    const link = doc.links![0]!;
    expect(refused(withLinks(doc, []))).toEqual(no("link", part));
    for (const other of [{ digest: "0".repeat(64) }, { counter: 1 }, { file: "Anders.hcube" }, { folder: "Teile" }, { document: "x" }]) expect(refused(withLinks(doc, [{ ...link, ...other }]))).toEqual(no("link", part));
    const { occurrences: _all, ...rest } = doc;
    const placeless = { ...rest, occurrences: doc.occurrences!.filter((o) => o.component !== part), joints: doc.joints!.filter((j) => j.id !== "j900"), animations: undefined } as unknown as Doc;
    expect(refused(placeless)).toEqual(no("link", part));
  });
});

describe("what belongs to the document around it is free", () => {
  it.each<[string, Doc]>([
    ["its name, its colour and its eye", component(part, { name: "Vorn", color: 5, hidden: true })],
    ["the eye, the transparency and the drag of a body", body(id("b1"), { visible: false, transparency: 40, explode: { x: 1, y: 2, z: 3 } })],
    ["the eye of a sketch", step(id("f1"), { visible: false })],
    ["the eye of a component in it", component(id("h3"), { hidden: true })],
    ["a place of the whole part", occurrence(L.places[1], { place: { move: { x: 7, y: 7, z: 7 }, turn: { x: 0, y: 0, z: 0, w: 1 } }, name: "Hinten", fixed: true })],
    ["the eye and the drag of a place in it", occurrence(id("i5"), { hidden: true, explode: { x: 0, y: 0, z: 9 } })],
    ["a joint that holds it", { ...doc, joints: change<Joint>(doc.joints, "j900", (j) => ({ ...j, values: [30] })) }],
    ["the marker before it", { ...doc, rollbackBefore: id("f1") }],
    ["steps of the document in another order", { ...doc, timeline: [doc.timeline[1]!, doc.timeline[0]!, ...doc.timeline.slice(2)] }],
    ["a parameter of the document", parameter("q5", { value: { value: 13, unit: "mm" }, expression: "13 mm" })],
    ["a second linked part", linkInto({ ...doc, nextId: 2000, nextParameter: 100 }, partFile(), "Bein 2").doc],
  ])("%s", (_title, next) => {
    const after = taken(next).getSnapshot();
    expect(documentProblems(after)).toEqual([]);
    expect(partContent(after, part)).toBe(partContent(doc, part));
  });

  it("the marker in front of the part may be taken away again", () => {
    const store = taken({ ...doc, rollbackBefore: id("f1") });
    const { rollbackBefore: _marker, ...end } = store.getSnapshot();
    store.commit(end);
    expect(store.getSnapshot()).not.toHaveProperty("rollbackBefore");
  });

  it("the document without the part can be made in one step, which takes the link along; undo brings both back", () => {
    const parts = new Set([part, id("h3")]);
    const without = hostDocument();
    const next: Doc = { ...doc, components: doc.components.filter((c) => !parts.has(c.id)), timeline: without.timeline, occurrences: without.occurrences!, joints: [], stepGroups: [], selectionSets: [], animations: [] };
    const store = new DocumentStore(doc);
    const before = store.getSnapshot();
    store.commit(next);
    expect(store.getSnapshot()).not.toHaveProperty("links");
    // What is left of it is of the document now.
    const own = store.getSnapshot();
    store.commit({ ...own, parameters: own.parameters.filter((p) => p.id !== id("q9")) });
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toBe(before);
    expect(() => store.commit(step(id("f13"), { name: "x" }))).toThrow(LinkedPartLocked);
    store.redo();
    expect(store.getSnapshot()).toBe(own);
  });

  it("the part cannot be taken away in pieces: a step, a body or a place of it that stays is refused", () => {
    const next: Doc = { ...doc, components: doc.components.filter((c) => c.id !== part), joints: [], animations: [], occurrences: doc.occurrences!.filter((o) => o.component !== part && o.in !== part) };
    expect(refused(next)).toMatchObject({ what: "link", untouched: true });
  });
});

describe("rounding", () => {
  it("of a formula that is calculated again is put back, and the change around it is made", () => {
    const store = new DocumentStore(doc);
    const before = store.getSnapshot();
    const wobble = (n: number): number => n * (1 + 3e-13);
    const next: Doc = {
      ...parameter(id("q8"), { value: { value: wobble(30), unit: "mm" } }),
      timeline: doc.timeline.map((f) => (f.type === "extrude" ? { ...f, distance: { ...f.distance, value: wobble(30) } } : f)),
      components: change<Component>(doc.components, "h1", { name: "Brett 2" }),
    };
    store.commit(next);
    const after = store.getSnapshot();
    expect(after.components.find((c) => c.id === "h1")!.name).toBe("Brett 2");
    expect(partContent(after, part)).toBe(partContent(before, part));
    expect(after.parameters.find((p) => p.id === id("q8"))).toBe(before.parameters.find((p) => p.id === id("q8")));
    // The object of the step is the one from before, so nothing that watches it runs again.
    expect(after.timeline.find((f) => f.id === id("f2"))).toBe(before.timeline.find((f) => f.id === id("f2")));
  });

  it("is less than anybody would type", () => {
    expect(refused(step(id("f13"), { height: { value: 5.000001, unit: "mm" } }))).toEqual(no("content", id("f13")));
  });

  it("every commit of the document around the part leaves its formulas alone, also with values another version of the program left a little beside", () => {
    const beside: Doc = { ...parameter(id("q8"), { value: { value: 30 * (1 + 2e-13), unit: "mm" } }) };
    const store = new DocumentStore(beside);
    for (let i = 0; i < 5; i++) store.commit((d) => ({ ...d, parameters: change<Parameter>(d.parameters, "q5", { value: { value: 20 + i, unit: "mm" }, expression: `${20 + i} mm` }) }));
    expect(store.getSnapshot().parameters.find((p) => p.id === id("q8"))!.value.value).toBe(30 * (1 + 2e-13));
  });
});

describe("the permit", () => {
  const newer = step(id("f13"), { height: { value: 9, unit: "mm" } });

  it("lets one commit change the one part it is for, which undo and redo follow", () => {
    const store = new DocumentStore(doc);
    store.commit(newer, linkPermit(part));
    const height = (): unknown => (store.getSnapshot().timeline.find((f) => f.id === id("f13")) as { height: { value: number } }).height.value;
    expect(height()).toBe(9);
    store.undo();
    expect(height()).toBe(5);
    store.redo();
    expect(height()).toBe(9);
    expect(() => store.commit(doc)).toThrow(LinkedPartLocked);
  });

  it("is for no other part, and not for one that is made by hand", () => {
    expect(() => new DocumentStore(doc).commit(newer, linkPermit("h1"))).toThrow(LinkedPartLocked);
    expect(() => new DocumentStore(doc).commit(newer, { component: part })).toThrow(LinkedPartLocked);
  });

  it("lets go of the file: the link goes, and the part is one of the document", () => {
    const store = new DocumentStore(doc);
    store.commit(withLinks(doc, []), linkPermit(part));
    store.commit((d) => ({ ...d, timeline: change<Feature>(d.timeline, id("f13"), { name: "Eigen" }) }));
    expect(store.getSnapshot()).not.toHaveProperty("links");
  });

  it("is made by nobody but the two actions that change a linked part on purpose", () => {
    const makers: string[] = [];
    const visit = (folder: string): void => {
      for (const e of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, e.name);
        if (e.isDirectory()) visit(path);
        else if (/\.tsx?$/.test(e.name) && /\blinkPermit\b/.test(readFileSync(path, "utf8"))) makers.push(relative(repoRoot, path).replaceAll("\\", "/"));
      }
    };
    visit(join(repoRoot, "app", "src"));
    // Taking over a newer state of the file and letting go of it, and nothing else.
    expect(makers).toEqual(["app/src/document/link-lock.ts", "app/src/files/link-project.ts"]);
  });
});

describe("a linked part in a linked part", () => {
  const nested = linkBase();
  const with_ = (f: (d: Doc) => Doc): Doc => f(linkBase());

  it("is content of the outer one, its link too", () => {
    expect(lockedPart(nested, "fbzez1")).toEqual({ what: "content", component: "h1", name: "Bein", id: "fbzez1" });
    expect(linkedRefusal(nested, with_((d) => ({ ...d, timeline: change<Feature>(d.timeline, "fbzez1", { name: "x" }) })))).toMatchObject({ what: "content", component: "h1" });
    expect(linkedRefusal(nested, with_((d) => ({ ...d, links: [d.links![0]!, { ...d.links![1]!, counter: 99 }] })))).toMatchObject({ what: "link", component: "h1", id: "hbz4" });
    expect(linkedRefusal(nested, with_((d) => ({ ...d, links: [d.links![0]!] })))).toMatchObject({ what: "link", component: "h1", id: "hbz4" });
  });

  it("does not come free with a permit for itself, but with the one for the outer part", () => {
    const next = with_((d) => ({ ...d, timeline: change<Feature>(d.timeline, "fbzez1", { name: "x" }) }));
    expect(() => linkedChange(nested, next, linkPermit("hbz4"))).toThrow(LinkedPartLocked);
    expect(linkedChange(nested, next, linkPermit("h1"))).toBe(next);
  });
});

describe("without linked parts", () => {
  it("the document passes as it is, whatever changed", () => {
    const own = hostDocument();
    const next = { ...own, timeline: [] };
    expect(linkedChange(own, next)).toBe(next);
    expect(lockedPart(own, "f4")).toBeNull();
  });
});

describe("what the parts around the store know of it", () => {
  it("something in a linked part is not worked on: neither the part nor a component in it can be the active one", () => {
    const store = new DocumentStore(doc);
    for (const c of [part, id("h3")]) {
      expect(store.activateComponent(c)).toBe(false);
      expect(store.activeComponent).toBe("root");
    }
    store.activateComponent("h1");
    expect(store.activeComponent).toBe("h1");
  });

  it("materials and appearances of a part are not edited and not deleted, with the reason", () => {
    const store = new DocumentStore(doc);
    const reason = { ok: false, reason: "linked", refusal: { component: part } };
    expect(updateMaterial(store, id("x9"), { density: 3 })).toMatchObject(reason);
    expect(deleteMaterial(store, id("x9"))).toMatchObject(reason);
    expect(updateAppearance(store, id("y9"), { baseColor: "#010203" })).toMatchObject(reason);
    expect(deleteAppearance(store, id("y9"))).toMatchObject(reason);
    expect(updateMaterial(store, "x7", { density: 3 })).toMatchObject({ ok: true });
  });

  it("where a solved joint puts things inside a part is shown and not stored", () => {
    const place = { move: [1, 2, 3], turn: [0, 0, 0, 1] };
    const answer = { placements: new Map([[id("i5"), place], [L.places[0], place]]), joints: new Map() } as unknown as JointsAnswer;
    expect(partContent(withStoredJointResults(doc, answer), part)).toBe(partContent(doc, part));
    expect(withStoredJointResults(doc, answer).occurrences!.find((o) => o.id === L.places[0])!.place).toMatchObject({ move: { x: 1, y: 2, z: 3 } });
    expect(partContent(withJointResults(doc, answer), part)).not.toBe(partContent(doc, part));
    new DocumentStore(doc).commit(withStoredJointResults(doc, answer));
  });
});

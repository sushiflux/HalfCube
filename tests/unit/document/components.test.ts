// The tree of components and what hangs on it: path, subtree, effective visibility, the places of the bodies of one step, the rules of the document check,
// the colours, and the document as the engine builds it (the same for every way the same steps and bodies are sorted into components).
import { describe, expect, it } from "vitest";
import {
  bodiesInSubtree,
  bodiesOfStep,
  childrenOf,
  COMPONENT_COLOR_COUNT,
  componentColors,
  componentDepth,
  componentPath,
  hiddenBodyIds,
  isComponentShown,
  MAX_COMPONENT_DEPTH,
  nextComponentColor,
  settleBodyPlaces,
  stepsInHiddenComponents,
  stepsInSubtree,
  subtreeHeight,
  subtreeIds,
  withoutComponents,
} from "../../../app/src/document/components.ts";
import { componentsOfStep, servedBodies } from "../../../app/src/document/component-steps.ts";
import { resolveSurfaceTarget } from "../../../app/src/document/analysis-resolve.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Body, Component, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { defaultExportBodies } from "../../../app/src/export/engine-export.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { printBodyRows } from "../../../app/src/print/print-model.ts";
import { body, fixture } from "../model/timeline-fixture.ts";

const comp = (id: string, parent?: string, over: Partial<Component> = {}): Component => ({ id, name: id, bodies: [], ...(parent ? { parent } : {}), ...over });

/** root > h1 > h2 > h3, root > h4; b1 (f2) in h2 with the steps f1 to f4, b2 (f6) in root. */
function tree(over: Record<string, Partial<Component>> = {}): HalfCubeDocument {
  const doc = fixture();
  const list = [comp("root", undefined, { bodies: [body("b2", "Körper2", "f6")] }), comp("h1"), comp("h2", "h1", { bodies: [body("b1", "Körper1", "f2")] }), comp("h3", "h2"), comp("h4")];
  return { ...doc, components: list.map((c) => ({ ...c, ...over[c.id] })), timeline: doc.timeline.map((f, i) => (i < 4 ? { ...f, component: "h2" } : f)) };
}

const placed = (id: string, place?: number, createdBy = "f2"): Body => ({ ...body(id, id, createdBy), ...(place === undefined ? {} : { place }) });
const inComponents = (...lists: Body[][]): Pick<HalfCubeDocument, "components"> => ({ components: lists.map((bodies, i) => comp(i === 0 ? "root" : `h${i}`, undefined, { bodies })) });
const order = (doc: Pick<HalfCubeDocument, "components">, step = "f2") => bodiesOfStep(doc.components, step).map((b) => b.id);

describe("the tree", () => {
  it("answers path, depth, children, subtree and height", () => {
    const doc = tree();
    expect(componentPath(doc, "h3").map((c) => c.id)).toEqual(["root", "h1", "h2", "h3"]);
    expect(componentPath(doc, "h9")).toEqual([]);
    expect([componentDepth(doc, "root"), componentDepth(doc, "h4"), componentDepth(doc, "h3")]).toEqual([0, 1, 3]);
    expect(childrenOf(doc, "root").map((c) => c.id)).toEqual(["h1", "h4"]);
    expect(subtreeIds(doc, "h1")).toEqual(["h1", "h2", "h3"]);
    expect(subtreeIds(doc, "root")).toHaveLength(5);
    expect(subtreeIds(doc, "h9")).toEqual([]);
    expect([subtreeHeight(doc, "root"), subtreeHeight(doc, "h1"), subtreeHeight(doc, "h3")]).toEqual([3, 2, 0]);
    expect(bodiesInSubtree(doc, "h1").map((b) => b.id)).toEqual(["b1"]);
    expect(stepsInSubtree(doc, "h1").map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4"]);
  });

  it("hides everything below a component whose eye is off, and leaves the eyes inside as they are", () => {
    const doc = tree({ h1: { hidden: true } });
    expect(hiddenBodyIds(doc)).toEqual(["b1"]);
    expect([isComponentShown(doc, "h1"), isComponentShown(doc, "h3"), isComponentShown(doc, "h4")]).toEqual([false, false, true]);
    expect([...stepsInHiddenComponents(doc)]).toEqual(["f1", "f2", "f3", "f4"]);
    expect(hiddenBodyIds(tree())).toEqual([]);
    expect(hiddenBodyIds(tree({ root: { hidden: true, bodies: [body("b2", "Körper2", "f6")] } }))).toEqual(["b2", "b1"]);
  });

  it("leaves the bodies of a hidden component out of what is exported, printed and analysed", () => {
    const doc = tree({ h1: { hidden: true } });
    const built = { bodies: ["b1", "b2"].map((id) => ({ id, preview: false })), steps: [], endedBodies: [] } as unknown as ModelView;
    expect(defaultExportBodies(doc, built)).toEqual(["b2"]);
    expect(printBodyRows(doc, built).map((b) => [b.id, b.hidden])).toEqual([["b2", false], ["b1", true]]);
    expect(resolveSurfaceTarget(doc, { kind: "allBodies" }, { visibleOnly: true }).bodies).toEqual(["b2"]);
  });

  it("the store tells who listens when the active component changes, and keeps it out of the document", () => {
    const store = new DocumentStore(tree());
    const heard: string[] = [];
    const before = store.getSnapshot();
    const stop = store.subscribeActive(() => heard.push(store.activeComponent));
    expect([store.activateComponent("h2"), store.activateComponent("h9")]).toEqual([true, false]);
    expect(store.getSnapshot()).toBe(before);
    store.load(tree());
    expect(heard).toEqual(["h2", "root"]);
    stop();
    store.activateComponent("h1");
    expect(heard).toHaveLength(2);
  });

  it("says which components a step touches and which bodies it is there for", () => {
    const doc = tree();
    const moved = { ...doc, timeline: doc.timeline.map((f) => (f.id === "f4" ? { ...f, component: "h4" } : f)) };
    expect(componentsOfStep(moved, moved.timeline[3]!)).toEqual(["h4", "h2"]);
    expect(componentsOfStep(moved, moved.timeline[0]!)).toEqual(["h2"]);
    const served = servedBodies(doc);
    expect([...served.get("f1")!]).toEqual(["b1"]);
    expect([...served.get("f3")!]).toEqual(["b1"]);
    expect([...served.get("f5")!]).toEqual(["b2"]);
  });
});

describe("the document check", () => {
  const problems = (doc: HalfCubeDocument) => documentProblems(doc).join(" ");

  it("accepts a tree, and refuses an unknown parent, a circle, a parent of root, root not first and a step in an unknown component", () => {
    expect(documentProblems(tree())).toEqual([]);
    expect(problems(tree({ h1: { parent: "h9" } }))).toContain('"h9"');
    expect(problems(tree({ h1: { parent: "h3" } }))).toContain("circle");
    expect(problems(tree({ h1: { parent: "h1" } }))).toContain("circle");
    expect(problems(tree({ root: { parent: "h1", bodies: [body("b2", "Körper2", "f6")] } }))).toContain("top component");
    const doc = tree();
    expect(problems({ ...doc, components: [...doc.components].reverse() })).toContain("stands first");
    expect(problems({ ...doc, timeline: doc.timeline.map((f) => ({ ...f, component: "h9" })) })).toContain('unknown component "h9"');
    expect(problems({ ...doc, components: [...doc.components, comp("h4")] })).not.toBe("");
  });

  it("allows the greatest depth and refuses one level more", () => {
    const deep = (levels: number): HalfCubeDocument => {
      const doc = fixture();
      return { ...doc, nextId: 1000, components: [...doc.components, ...Array.from({ length: levels }, (_, i) => comp(`h${i + 100}`, i === 0 ? undefined : `h${i + 99}`))] };
    };
    expect(documentProblems(deep(MAX_COMPONENT_DEPTH))).toEqual([]);
    expect(problems(deep(MAX_COMPONENT_DEPTH + 1))).toContain(`at most ${MAX_COMPONENT_DEPTH}`);
  });

  it("wants a place for every body of a step that lies in several components: complete, without gaps, each once", () => {
    const doc = fixture();
    const withBodies = (root: Body[], h1: Body[]) => problems({ ...doc, components: [comp("root", undefined, { bodies: [...root, body("b2", "Körper2", "f6")] }), comp("h1", undefined, { bodies: h1 })] });
    expect(withBodies([placed("b1")], [placed("b3")])).toContain("needs its place");
    expect(withBodies([placed("b1", 0)], [placed("b3")])).toContain("has no place");
    expect(withBodies([placed("b1", 0)], [placed("b3", 0)])).toContain("already");
    expect(withBodies([placed("b1", 0)], [placed("b3", 2)])).toContain("count from 0");
  });
});

describe("the places of the bodies of one step", () => {
  it("gives places when the bodies get into several components, in the order they had", () => {
    const before = inComponents([placed("b1"), placed("b2"), placed("b3")], []);
    const after = settleBodyPlaces(inComponents([placed("b1"), placed("b3")], [placed("b2")]), before);
    expect(order(after)).toEqual(["b1", "b2", "b3"]);
    expect(after.components[1]!.bodies[0]!.place).toBe(1);
  });

  it("drops the places when all are together again, and puts the list in that order", () => {
    const apart = inComponents([placed("b1", 0), placed("b3", 2)], [placed("b2", 1)]);
    const together = settleBodyPlaces(inComponents([placed("b1", 0), placed("b3", 2), placed("b2", 1)], []), apart);
    expect(together.components[0]!.bodies.map((b) => [b.id, b.place])).toEqual([["b1", undefined], ["b2", undefined], ["b3", undefined]]);
  });

  it("closes the gap a removed body leaves, and leaves other bodies and settled documents untouched", () => {
    const gap = settleBodyPlaces(inComponents([placed("b1", 0)], [placed("b3", 2), body("b9", "x", "f8")]));
    expect(gap.components.flatMap((c) => c.bodies).map((b) => [b.id, b.place])).toEqual([["b1", 0], ["b3", 1], ["b9", undefined]]);
    expect(settleBodyPlaces(gap)).toBe(gap);
    const plain = inComponents([placed("b1"), placed("b2")]);
    expect(settleBodyPlaces(plain)).toBe(plain);
  });
});

describe("what the engine builds", () => {
  it("is the same for every way the bodies and steps are sorted into components", () => {
    const flat = withoutComponents(fixture());
    expect(flat).toEqual(fixture());
    const sorted = withoutComponents(tree({ h1: { color: 3, hidden: true } }));
    expect(sorted.components).toEqual([{ id: "root", name: "root", bodies: fixture().components[0]!.bodies }]);
    expect(sorted.timeline).toEqual(fixture().timeline);
  });

  it("lists the bodies of a step by their places", () => {
    const doc = { ...fixture(), ...inComponents([placed("b3", 2), placed("b1", 0)], [placed("b2", 1)]) };
    expect(withoutComponents(doc).components[0]!.bodies.map((b) => [b.id, b.place])).toEqual([["b1", undefined], ["b2", undefined], ["b3", undefined]]);
  });
});

describe("the colours", () => {
  it("gives every component another colour while there are enough, root none, and keeps stored ones", () => {
    const doc = tree({ h2: { bodies: [], color: 0 } });
    const colors = componentColors(doc);
    expect(colors.get("root")).toBeNull();
    expect(colors.get("h2")).toBe(0);
    expect(new Set(["h1", "h2", "h3", "h4"].map((id) => colors.get(id))).size).toBe(4);
    expect(nextComponentColor(doc)).toBe(4);
  });

  it("starts again when all are used", () => {
    const doc = { components: [comp("root"), ...Array.from({ length: COMPONENT_COLOR_COUNT }, (_, i) => comp(`h${i + 1}`))] };
    expect(nextComponentColor(doc)).toBe(0);
  });
});

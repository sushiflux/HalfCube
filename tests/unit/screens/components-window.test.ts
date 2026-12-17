// The components in the main window, without React: the rows of nested components in the browser tree, their band and colours, dragging, the words of a question,
// what is pale in the view, the steps the timeline shows, and how places in that shorter row belong to places in the document.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Component, Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { planDeleteComponent } from "../../../app/src/model/component-edit.ts";
import { checkDrop, componentChoices, deleteQuestion, draggedFrom, movedText, paleBodies, treeAssembly } from "../../../app/src/screens/main/component-model.ts";
import { isolationOf, rowPale } from "../../../app/src/screens/main/isolation-model.ts";
import { stepsOfChosen, stepTip, timelineAssembly } from "../../../app/src/screens/main/timeline-assembly.ts";
import { filterSteps, hiddenBehindMarker, hiddenSteps, shownMarker, shownMove, stepNameIn } from "../../../app/src/screens/main/timeline-filter.ts";
import { playCheckPassed, playTargets } from "../../../app/src/screens/main/timeline-play-model.ts";
import { buildTree, expandedFor, eyeStepsOfRow, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { componentBand, componentLine, PALE_LOOK } from "../../../app/src/theme/component-colours.ts";
import { paleLine, paleOpacity, samePale } from "../../../app/src/viewport/pale.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const text: TreeText = {
  origin: "Ursprung",
  planes: { xy: "XY", xz: "XZ", yz: "YZ" },
  axes: { x: "X", y: "Y", z: "Z" },
  sketches: "Skizzen",
  bodies: "Körper",
  construction: "Konstruktion",
};

const mm = (value: number) => ({ value, unit: "mm" as const });
const box = (n: number, component: string, over: Record<string, unknown> = {}): Feature =>
  ({ id: `f${n}`, type: "box", name: `Quader${n}`, component, plane: { kind: "originPlane", plane: "xy" }, center: { x: n * 30, y: 0 }, width: mm(10), depth: mm(10), height: mm(10), operation: "newBody", body: `b${n}`, ...over }) as unknown as Feature;
const sketch = (n: number, component: string): Feature =>
  ({ id: `f${n}`, type: "sketch", name: `Skizze${n}`, component, visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } }) as unknown as Feature;
const body = (n: number) => ({ id: `b${n}`, name: `Körper${n}`, createdBy: `f${n}`, visible: true });
const part = (id: string, name: string, bodies: number[], over: Partial<Component> = {}): Component => ({ id, name, bodies: bodies.map(body), ...over });

/**
 * Anlage > Kopf > Düse, Anlage > Rahmen. Timeline: f1 Rahmen, f2 Kopf (sketch), f3 Kopf, f4 Düse, f5 Rahmen, f6 Kopf joins into the body of the Rahmen, f7 Rahmen.
 */
function plant(over: Partial<HalfCubeDocument> = {}): HalfCubeDocument {
  return {
    ...createEmptyDocument({ rootName: "Anlage" }),
    nextId: 100,
    components: [part("root", "Anlage", []), part("c1", "Kopf", [3], { color: 2 }), part("c2", "Düse", [4], { parent: "c1", color: 5 }), part("c3", "Rahmen", [1, 5], { color: 0 })],
    timeline: [box(1, "c3"), sketch(2, "c1"), box(3, "c1"), box(4, "c2"), box(5, "c3"), box(6, "c1", { operation: "join", body: "b1" }), sketch(7, "c3")],
    ...over,
  };
}
const openAll = (doc: HalfCubeDocument) => new Set(doc.components.flatMap((c) => expandedFor(doc, c.id)));
const rowsOf = (doc: HalfCubeDocument, expanded: ReadonlySet<string> = openAll(doc)) => buildTree({ doc, steps: [], expanded, text });

describe("the rows of nested components", () => {
  it("each component has its origin, its sketches, its bodies and then the components in it; a single body has no folder", () => {
    expect(rowsOf(plant()).map((r) => `${"  ".repeat(r.depth)}${r.label}`)).toEqual([
      "Anlage",
      "  Ursprung",
      "  Kopf",
      "    Ursprung",
      "    Skizzen",
      "      Skizze2",
      "    Körper3",
      "    Düse",
      "      Ursprung",
      "      Körper4",
      "  Rahmen",
      "    Ursprung",
      "    Skizzen",
      "      Skizze7",
      "    Körper",
      "      Körper1",
      "      Körper5",
    ]);
  });

  it("a folded folder says how many bodies it holds, and the ids of the rows are unique", () => {
    const doc = plant();
    const open = openAll(doc);
    open.delete("folder:bodies:c3");
    expect(rowsOf(doc, open).find((r) => r.id === "folder:bodies:c3")).toMatchObject({ count: 2, expanded: false });
    const all = rowsOf(doc, new Set([...openAll(doc), "origin", "origin:c1", "origin:c2", "origin:c3"])).map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("a hidden component covers the eyes of everything below it, but not the one origin", () => {
    const doc = plant();
    doc.components[1] = { ...doc.components[1]!, hidden: true };
    const eye = (id: string) => rowsOf(doc).find((r) => r.id === id)?.eye;
    expect(eye("component:c1")).toEqual({ shown: false, covered: false });
    expect(eye("component:c2")).toEqual({ shown: false, covered: true, byComponent: true });
    expect(eye("body:b4")).toEqual({ shown: false, covered: true, byComponent: true });
    expect(eye("sketch:f2")).toEqual({ shown: false, covered: true, byComponent: true });
    expect(eye("body:b1")).toEqual({ shown: true, covered: false });
    expect(eye("origin:c1")).toEqual({ shown: true, covered: false });
  });

  it("the eye of a folder is about its own component only", () => {
    const plane = (n: number, component: string) => ({ id: `f${n}`, type: "constructionPlane", name: `E${n}`, component, visible: true, kind: "offset" }) as unknown as Feature;
    const doc = plant({ timeline: [plane(1, "c1"), plane(2, "c3")] });
    expect(eyeStepsOfRow({ id: "folder:construction:c1", kind: "folder", component: "c1" }, doc)).toEqual(["f1"]);
    expect(eyeStepsOfRow({ id: "origin:c1", kind: "origin", component: "c1" }, doc)).toBeNull();
  });

  it("isolating a component leaves what is in it and below it, the rest is pale", () => {
    const doc = plant();
    const isolation = isolationOf(doc, { kind: "component", id: "c1" })!;
    const pale = rowsOf(doc).filter((r) => rowPale(isolation, r, doc)).map((r) => r.id);
    expect(pale).toContain("component:c3");
    expect(pale).toContain("body:b1");
    for (const id of ["component:c1", "component:c2", "body:b3", "body:b4"]) expect(pale).not.toContain(id);
  });
});

describe("the band and the colours", () => {
  it("a single part has none; the band is the active component with everything below it", () => {
    expect(treeAssembly(createEmptyDocument({ rootName: "Teil" }), "root", "praezision", "light", "own")).toBeNull();
    const a = treeAssembly(plant(), "c1", "praezision", "light", "own")!;
    expect([...a.band].sort()).toEqual(["c1", "c2"]);
    expect([...a.path]).toEqual(["root", "c1"]);
    expect(a.bandLine).toBe(componentLine("praezision", "light", 2));
    expect(a.ground).toEqual(componentBand("praezision", "light", 2));
    expect(Object.fromEntries(a.steps)).toEqual({ root: 7, c1: 4, c2: 1, c3: 3 });
    expect(treeAssembly(plant(), "c1", "praezision", "light", "uniform")!.ground).toBeNull();
  });

  it("the list to choose from has the order and the depth of the tree", () => {
    expect(componentChoices(plant(), "graphit", "dark").map((c) => [c.name, c.depth])).toEqual([["Anlage", 0], ["Kopf", 1], ["Düse", 2], ["Rahmen", 1]]);
  });
});

describe("dragging", () => {
  const row = (id: string) => rowsOf(plant()).find((r) => r.id === id)!;
  it("takes a component or a body, and all selected bodies with one of them; never the top component", () => {
    expect(draggedFrom(row("component:root"), [])).toBeNull();
    expect(draggedFrom(row("component:c2"), [])).toEqual({ kind: "component", id: "c2" });
    expect(draggedFrom(row("body:b1"), ["b1", "b5"])).toEqual({ kind: "bodies", ids: ["b1", "b5"] });
    expect(draggedFrom(row("body:b3"), ["b1", "b5"])).toEqual({ kind: "bodies", ids: ["b3"] });
    expect(draggedFrom(row("sketch:f2"), [])).toBeNull();
  });

  it("says what a drop does, or why it is not possible", () => {
    const doc = plant();
    expect(checkDrop(t, doc, { kind: "component", id: "c1" }, "c2")).toEqual({ ok: false, same: false, text: "„Kopf“ kann nicht in sich selbst liegen." });
    expect(checkDrop(t, doc, { kind: "component", id: "c2" }, "c3")).toEqual({ ok: true, same: false, text: "„Düse“ in „Rahmen“ verschieben" });
    expect(checkDrop(t, doc, { kind: "bodies", ids: ["b1", "b5"] }, "c3")).toMatchObject({ ok: true, same: true });
    expect(checkDrop(t, doc, { kind: "bodies", ids: ["b1", "b5"] }, "root").text).toBe("2 Körper in „Anlage“ verschieben");
  });

  it("the line after it names what went along and what had to stay", () => {
    expect(movedText(t, plant(), ["b3"], "c3", { steps: ["f3"], sharedSteps: ["f2"] })).toBe(
      "„Körper3“ und 1 Schritt nach „Rahmen“ verschoben, Geometrie und Reihenfolge bleiben gleich. „Skizze2“ bleibt, wo es ist: Andere Körper brauchen es auch",
    );
  });
});

describe("the question before deleting", () => {
  it("counts what goes and names the steps of other components that depend on it", () => {
    const doc = plant();
    const plan = planDeleteComponent(doc, "c3");
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const q = deleteQuestion(t, doc, "c3", plan.impact);
    expect(q.title).toBe("„Rahmen“ löschen?");
    expect(q.text).toBe("Mit der Komponente wird alles darin gelöscht: 2 Körper und 3 Schritte.");
    expect(q.foreignSteps).toEqual(["Quader6 · Kopf"]);
  });
});

describe("what is pale in the view", () => {
  it("the bodies outside the active component; nothing while the top one is active", () => {
    expect([...paleBodies(plant(), "c1")].sort()).toEqual(["b1", "b5"]);
    expect(paleBodies(plant(), "root").size).toBe(0);
  });

  it("the more transparent value counts, and a line goes towards the background", () => {
    expect(paleOpacity(1)).toBe(PALE_LOOK.faces);
    expect(paleOpacity(0.1)).toBe(0.1);
    expect(paleLine({ color: "#000000" }, "#ffffff").color).toBe("#b3b3b3");
    const sets = (...ids: string[]) => ({ bodies: new Set(ids), sketches: new Set<string>() });
    expect([samePale(sets("a"), sets("a")), samePale(sets("a"), sets("b"))]).toEqual([true, false]);
  });
});

describe("the steps the timeline shows", () => {
  it("those of the active component and below it, and those of others that change one of its bodies", () => {
    expect(filterSteps(plant(), "root")).toMatchObject({ all: true, ids: ["f1", "f2", "f3", "f4", "f5", "f6", "f7"] });
    expect(filterSteps(plant(), "c1").ids).toEqual(["f2", "f3", "f4", "f6"]);
    expect(filterSteps(plant(), "c2").ids).toEqual(["f4"]);
    expect(filterSteps(plant(), "c3").ids, "f6 belongs to the Kopf and changes a body of the Rahmen").toEqual(["f1", "f5", "f6", "f7"]);
    expect(filterSteps(plant(), "gone").all).toBe(true);
  });

  it("the marker stands in front of the next shown step, at the end behind the last one", () => {
    const { visible } = filterSteps(plant(), "c1");
    const order = plant().timeline.map((f) => f.id);
    expect(["f1", "f2", "f5", "f7", null].map((before) => shownMarker(order, visible, before))).toEqual(["f2", "f2", "f6", null, null]);
    expect(hiddenBehindMarker(plant({ rollbackBefore: "f5" }), visible)).toBe(2);
    expect(hiddenBehindMarker(plant(), visible)).toBe(0);
  });

  it("a move takes the place of the gap that is nearest to where the step was", () => {
    const doc = plant();
    const filter = filterSteps(doc, "c1");
    // f4 to the end of the row: behind f6, not behind the f7 that is not shown.
    const back = shownMove(doc, filter, ["f4"], null);
    expect(back.plan.ok && back.plan.doc.timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f5", "f6", "f4", "f7"]);
    // f4 in front of everything that is shown: in front of f2, behind f1.
    const front = shownMove(doc, filter, ["f4"], "f2");
    expect(front.plan.ok && front.plan.doc.timeline.map((f) => f.id)).toEqual(["f1", "f4", "f2", "f3", "f5", "f6", "f7"]);
  });

  it("steps side by side in the row that are apart in the document are brought together", () => {
    const doc = plant();
    const move = shownMove(doc, filterSteps(doc, "c1"), ["f4", "f6"], "f3");
    expect(move.gather).toBe(true);
    expect(move.plan.ok && move.plan.doc.timeline.map((f) => f.id)).toEqual(["f1", "f2", "f4", "f6", "f3", "f5", "f7"]);
  });

  it("a step that stands in the way and is not shown is named with its component", () => {
    const { visible } = filterSteps(plant(), "c2");
    expect(stepNameIn(plant(), visible, "f1")).toBe("Quader1 (Rahmen)");
    expect(stepNameIn(plant(), visible, "f4")).toBe("Quader4");
  });

  it("a run that steps over steps that are not shown still notices the failure of one", () => {
    const status = new Map<string, { state: "error" | "rolledBack" }>([["f5", { state: "error" }], ["f6", { state: "rolledBack" }], ["f7", { state: "rolledBack" }]]);
    const order = plant().timeline.map((f) => f.id);
    const of = (id: string) => status.get(id) ?? { state: "ok" as const };
    expect(playCheckPassed(order, 5, ["f2", "f3", "f4", "f6"], 3, of)).toEqual({ kind: "failed", id: "f5" });
    expect(playTargets(["f2", "f3"], 2, false)).toMatchObject({ forward: null, last: null });
    expect(playTargets(["f2", "f3"], 2)).toMatchObject({ forward: undefined, last: undefined });
  });
});

describe("what the timeline says in an assembly", () => {
  const parts = (doc: HalfCubeDocument, active: string, failed: string[] = [], chosen: string | null = null) =>
    timelineAssembly({
      t,
      doc,
      assembly: treeAssembly(doc, active, "praezision", "light", "own"),
      filter: filterSteps(doc, active),
      statuses: failed.map((featureId) => ({ featureId, state: "error" as const, cached: false, ms: 0 })),
      chosen,
      onShowStep: () => undefined,
    });

  it("how many steps are elsewhere, how many of them are rolled back, and a failure among them", () => {
    expect(parts(plant(), "c1")!.others!.text).toBe("+3 in anderen");
    expect(parts(plant({ rollbackBefore: "f5" }), "c1")!.others!.text).toBe("+3 in anderen, 2 zurückgesetzt");
    expect(parts(plant(), "root")!.others).toBeNull();
    expect(parts(plant(), "c1", ["f5", "f7"])!.error!.text).toBe("2 Fehler in „Rahmen“");
    expect(parts(plant(), "c1", ["f3"])!.error, "a failure in the row is shown at the step").toBeNull();
    expect(parts(createEmptyDocument({ rootName: "Teil" }), "root")).toBeUndefined();
    expect(hiddenSteps(plant(), filterSteps(plant(), "c1"), []).failed).toBeNull();
  });

  it("every step has the one colour of its own component", () => {
    const { strokeOf } = parts(plant(), "c3")!;
    const stroke = (featureId: string) => strokeOf({ featureId } as Parameters<typeof strokeOf>[0]);
    expect(stroke("f1")).toBe(componentLine("praezision", "light", 0));
    expect(stroke("f6"), "the step of the Kopf that changes the Rahmen").toBe(componentLine("praezision", "light", 2));
    expect(stroke("new"), "a step that is being made").toBe(componentLine("praezision", "light", 0));
  });

  it("the tooltip names the component, and the body of another one the step changes", () => {
    expect(stepTip(t, plant(), "f3", "Quader3", "c1")).toBe("Quader3 · Kopf");
    expect(stepTip(t, plant(), "f6", "Quader6", "c1")).toBe("Quader6 · Kopf, ändert auch „Körper1“ (Rahmen)");
  });

  it("the component chosen in the tree marks its steps; the active one none, the top one only its own", () => {
    expect([...stepsOfChosen(plant(), "c1", "root")]).toEqual(["f2", "f3", "f4", "f6"]);
    expect(stepsOfChosen(plant(), "c1", "c1").size).toBe(0);
    expect(stepsOfChosen(plant(), "root", "c1").size).toBe(0);
  });
});

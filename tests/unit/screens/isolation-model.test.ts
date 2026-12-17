// Isolating: what each target leaves visible, that the eyes of the document are never touched, what the 3D view is given, which rows are pale and which
// rows have the button. Pure functions; the window's hook is covered by the E2E spec.
import { describe, expect, it } from "vitest";
import { hiddenBodyIds, withBodyVisible } from "../../../app/src/document/body-visible.ts";
import type { HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { resolveBodiesTarget, resolveSurfaceTarget } from "../../../app/src/document/analysis-resolve.ts";
import { docShownUnder, hiddenBodiesUnder, hiddenCount, isolationOf, isolationStatus, isolationTargetOfRow, rowPale, sameTarget, sketchShownUnder } from "../../../app/src/screens/main/isolation-model.ts";
import { buildTree, type TreeRow } from "../../../app/src/screens/main/tree-model.ts";
import { setup } from "../commands/helpers.ts";

let cpId = "";

/** Two components with three bodies, two sketches (one with its eye off) and one construction plane. */
async function scene(): Promise<HalfCubeDocument> {
  const { commands, store } = setup();
  await commands.run("sketch.create", { plane: "xy" });
  await commands.run("sketch.finish");
  const s2 = (await commands.run("sketch.create", { plane: "xz" })) as { ok: true; result: { sketch: string } };
  await commands.run("sketch.finish");
  store.commit((d) => ({
    ...d,
    timeline: [
      ...d.timeline.map((f) => (f.id === s2.result.sketch ? ({ ...f, visible: false } as SketchFeature) : f)),
    ],
    components: [
      { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: false }] },
      { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "C", createdBy: "f2", visible: true }] },
    ],
  }));
  const plane = (await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" } })) as { ok: true; result: { feature: string } };
  cpId = plane.result.feature;
  return store.getSnapshot();
}

const sketchIds = (doc: HalfCubeDocument) => doc.timeline.filter((f) => f.type === "sketch").map((f) => f.id);

describe("isolationOf", () => {
  it("a body shows only that body, even if its eye is off, and no sketch", async () => {
    const doc = await scene();
    const iso = isolationOf(doc, { kind: "body", id: "b2" })!;
    expect(iso.label).toBe("B");
    expect([...iso.hiddenBodies].sort()).toEqual(["b1", "b3"]);
    expect([...iso.hiddenSketches].sort()).toEqual(sketchIds(doc).sort());
    expect([...iso.hiddenConstruction]).toEqual([cpId]);
    expect(hiddenBodiesUnder(iso, hiddenBodyIds(doc)).sort()).toEqual(["b1", "b3"]);
  });

  it("a sketch shows only that sketch, even with its eye off, and no body", async () => {
    const doc = await scene();
    const off = doc.timeline.find((f): f is SketchFeature => f.type === "sketch" && !f.visible)!;
    const iso = isolationOf(doc, { kind: "sketch", id: off.id })!;
    expect(sketchShownUnder(iso, off)).toBe(true);
    const other = doc.timeline.find((f): f is SketchFeature => f.type === "sketch" && f.visible)!;
    expect(sketchShownUnder(iso, other)).toBe(false);
    expect(hiddenBodiesUnder(iso, []).sort()).toEqual(["b1", "b2", "b3"]);
  });

  it("a component keeps its bodies by their own eyes and shows no sketch", async () => {
    const doc = await scene();
    const iso = isolationOf(doc, { kind: "component", id: "c2" })!;
    expect(hiddenBodiesUnder(iso, hiddenBodyIds(doc)).sort()).toEqual(["b1", "b2"]);
    expect(sketchIds(doc).every((id) => iso.hiddenSketches.has(id))).toBe(true);
    // The top component holds everything below it too.
    expect(hiddenBodiesUnder(isolationOf(doc, { kind: "component", id: "root" }), hiddenBodyIds(doc))).toEqual(["b2"]);
  });

  it("a component whose eye is off is shown when it is isolated; what is hidden inside it stays hidden", async () => {
    const base = await scene();
    const doc = { ...base, components: base.components.map((c) => ({ ...c, hidden: true as const })) };
    expect(hiddenBodyIds(doc)).toEqual(["b1", "b2", "b3"]);
    const iso = isolationOf(doc, { kind: "component", id: "c2" });
    expect(hiddenBodiesUnder(iso, hiddenBodyIds(doc)).sort()).toEqual(["b1", "b2"]);
    expect(hiddenBodyIds(docShownUnder(iso, doc)).sort()).toEqual(["b1", "b2"]);
    // Isolating what is around it leaves the eye of the component inside alone.
    expect(hiddenBodiesUnder(isolationOf(doc, { kind: "component", id: "root" }), hiddenBodyIds(doc)).sort()).toEqual(["b2", "b3"]);
  });

  it("a set shows its bodies, the bodies of its components and its sketches; a face stands for its body", async () => {
    const doc = await scene();
    const sketch = sketchIds(doc)[0]!;
    const withSet: HalfCubeDocument = { ...doc, selectionSets: [{ id: "w1", name: "Mix", members: [{ kind: "face", body: "b1", face: "F1" }, { kind: "component", component: "c2" }, { kind: "sketch", sketch }] }] };
    const iso = isolationOf(withSet, { kind: "set", id: "w1" })!;
    expect(hiddenBodiesUnder(iso, []).sort()).toEqual(["b2"]);
    expect(iso.hiddenSketches.has(sketch)).toBe(false);
    expect(iso.label).toBe("Mix");
  });

  it("is null for a thing that is not there and for a set with nothing that exists", async () => {
    const doc = await scene();
    expect(isolationOf(doc, { kind: "body", id: "zz" })).toBeNull();
    expect(isolationOf(doc, { kind: "sketch", id: "zz" })).toBeNull();
    expect(isolationOf(doc, { kind: "component", id: "zz" })).toBeNull();
    expect(isolationOf(doc, { kind: "set", id: "w1" })).toBeNull();
    const gone: HalfCubeDocument = { ...doc, selectionSets: [{ id: "w1", name: "Weg", members: [{ kind: "body", body: "zz" }] }] };
    expect(isolationOf(gone, { kind: "set", id: "w1" })).toBeNull();
  });

  it("hides what was there when it began; a body made afterwards is shown", async () => {
    const doc = await scene();
    const iso = isolationOf(doc, { kind: "body", id: "b1" })!;
    expect(hiddenBodiesUnder(iso, ["b9"]).includes("b9")).toBe(true);
    expect(hiddenBodiesUnder(iso, []).includes("b9")).toBe(false);
  });
});

describe("the analyses under an isolation", () => {
  it("are resolved against the bodies the view shows: what the isolation hides is off, what its target names is on, the document itself is untouched", async () => {
    const doc = await scene();
    const before = JSON.stringify(doc);
    const eyes = (d: HalfCubeDocument) => d.components.flatMap((c) => c.bodies.map((b) => [b.id, b.visible] as const));
    expect(docShownUnder(null, doc)).toBe(doc);
    const iso = isolationOf(doc, { kind: "body", id: "b2" })!;
    const shown = docShownUnder(iso, doc);
    expect(eyes(shown)).toEqual([["b1", false], ["b2", true], ["b3", false]]);
    expect(JSON.stringify(doc)).toBe(before);
    expect(resolveSurfaceTarget(shown, { kind: "allBodies" }, { visibleOnly: true }).bodies).toEqual(["b2"]);
    expect(resolveSurfaceTarget(shown, { kind: "component", component: "root" }, { visibleOnly: true }).bodies).toEqual(["b2"]);
    expect(resolveBodiesTarget(shown, { kind: "bodies", bodies: ["b1", "b2", "b3"] }, { visibleOnly: true }).bodies).toEqual(["b2"]);
    // Without the isolation the same targets reach every body whose eye is on.
    expect(resolveSurfaceTarget(doc, { kind: "allBodies" }, { visibleOnly: true }).bodies).toEqual(["b1", "b3"]);
    // A component keeps its bodies by their own eyes: b2 stays off, b1 and the body of the component below stay on.
    const ofRoot = docShownUnder(isolationOf(doc, { kind: "component", id: "root" }), doc);
    expect(eyes(ofRoot)).toEqual([["b1", true], ["b2", false], ["b3", true]]);
    // Nothing to change: the very same document.
    const all = isolationOf(doc, { kind: "body", id: "b1" })!;
    const once = docShownUnder(all, doc);
    expect(docShownUnder(all, once)).toBe(once);
  });
});

describe("the eyes", () => {
  it("are never changed by isolating: the document is the same and the eyes keep their state", async () => {
    const doc = await scene();
    const before = JSON.stringify(doc);
    const iso = isolationOf(doc, { kind: "body", id: "b1" })!;
    hiddenBodiesUnder(iso, hiddenBodyIds(doc));
    expect(JSON.stringify(doc)).toBe(before);
    // Switching an eye while isolated is an ordinary change of the document; ending the isolation shows what the eyes say.
    const eyeOff = withBodyVisible(doc, ["b1"], false);
    expect(hiddenBodiesUnder(iso, hiddenBodyIds(eyeOff)).sort()).toEqual(["b2", "b3"]);
    expect(hiddenBodiesUnder(null, hiddenBodyIds(eyeOff)).sort()).toEqual(["b1", "b2"]);
  });
});

describe("the rows", () => {
  const rowsOf = (doc: HalfCubeDocument): TreeRow[] =>
    buildTree({
      doc,
      steps: [],
      expanded: new Set(["component:root", "component:c2", "folder:bodies", "folder:sketches"]),
      text: { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper" },
    });

  it("only body, sketch and component rows can be isolated", async () => {
    const doc = await scene();
    const rows = rowsOf(doc);
    const kinds = new Set(rows.filter((r) => isolationTargetOfRow(r) !== null).map((r) => r.kind));
    expect([...kinds].sort()).toEqual(["body", "component", "sketch"]);
    expect(rows.find((r) => r.kind === "origin")).toBeDefined();
    expect(isolationTargetOfRow(rows.find((r) => r.kind === "origin")!)).toBeNull();
  });

  it("show what the isolation hides pale and leave the rest", async () => {
    const doc = await scene();
    const iso = isolationOf(doc, { kind: "body", id: "b1" })!;
    const rows = rowsOf(doc);
    const pale = (id: string) => rowPale(iso, rows.find((r) => r.bodyId === id)!, doc);
    expect(pale("b1")).toBe(false);
    expect(pale("b2")).toBe(true);
    // The tree lists the bodies of the first component; the other bodies are hidden by the isolation all the same.
    expect(iso.hiddenBodies.has("b3")).toBe(true);
    expect(rows.filter((r) => r.kind === "sketch").every((r) => rowPale(iso, r, doc))).toBe(true);
    expect(rows.every((r) => !rowPale(null, r, doc))).toBe(true);
  });

  it("do not touch the eyes of the rows", async () => {
    const doc = await scene();
    const rows = rowsOf(doc);
    const iso = isolationOf(doc, { kind: "body", id: "b1" })!;
    rows.forEach((r) => rowPale(iso, r, doc));
    expect(rows.find((r) => r.bodyId === "b2")!.eye).toMatchObject({ shown: false });
    expect(rows.find((r) => r.bodyId === "b1")!.eye).toMatchObject({ shown: true });
  });
});

describe("the small helpers", () => {
  it("compares targets, counts hidden bodies and words the status line", async () => {
    const doc = await scene();
    expect(sameTarget({ kind: "body", id: "b1" }, { kind: "body", id: "b1" })).toBe(true);
    expect(sameTarget({ kind: "body", id: "b1" }, { kind: "set", id: "b1" })).toBe(false);
    expect(sameTarget(null, null)).toBe(true);
    expect(sameTarget(null, { kind: "body", id: "b1" })).toBe(false);
    const iso = isolationOf(doc, { kind: "body", id: "b1" })!;
    expect(hiddenCount(iso, doc)).toBe(2);
    expect(hiddenCount(null, doc)).toBe(0);
    expect(isolationStatus(iso, 2, { isolated: "Isoliert:", hidden: (n) => `${n} aus`, leave: "Esc beendet" })).toBe("Isoliert: A · 2 aus · Esc beendet");
  });
});

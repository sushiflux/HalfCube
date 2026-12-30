import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { animationRows, buildTree, fitTargetOfRow, initiallyExpanded, rowMenuOf, settingsRows, type TreeText } from "../../../app/src/screens/main/tree-model.ts";

const text: TreeText = {
  origin: "Ursprung",
  planes: { xy: "Oben (XY)", xz: "Vorne (XZ)", yz: "Rechts (YZ)" },
  axes: { x: "X-Achse", y: "Y-Achse", z: "Z-Achse" },
  sketches: "Skizzen",
  bodies: "Körper",
};

const sketch = (id: string, plane: "xy" | "xz" | "yz" = "xy"): SketchFeature => ({
  id,
  type: "sketch",
  name: `Skizze ${id}`,
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane },
  sketch: { points: [], lines: [], circles: [], constraints: [] },
});

function docWith(features: SketchFeature[]): HalfCubeDocument {
  return { ...createEmptyDocument({ rootName: "Teil" }), timeline: features };
}

const open = new Set(initiallyExpanded);

describe("buildTree", () => {
  it("shows the component and a closed origin for an empty document", () => {
    const rows = buildTree({ doc: docWith([]), steps: [], expanded: open, text });
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["component:root", 0],
      ["origin", 1],
    ]);
    expect(rows[0]?.label).toBe("Teil");
    expect(rows[1]).toMatchObject({ hasChildren: true, expanded: false });
  });

  it("lists the three planes and three axes when the origin is open", () => {
    const rows = buildTree({ doc: docWith([]), steps: [], expanded: new Set([...open, "origin"]), text });
    expect(rows.filter((r) => r.kind === "plane").map((r) => r.plane)).toEqual(["xy", "xz", "yz"]);
    expect(rows.filter((r) => r.kind === "axis").map((r) => r.label)).toEqual(["X-Achse", "Y-Achse", "Z-Achse"]);
    expect(rows.filter((r) => r.kind === "plane" || r.kind === "axis").every((r) => r.depth === 2)).toBe(true);
  });

  it("gives the origin, its planes and its axes an eye, on while nothing is hidden; the component and the folders have none", () => {
    const rows = buildTree({ doc: docWith([sketch("f1")]), steps: [], expanded: new Set([...open, "origin"]), text });
    for (const r of rows.filter((x) => x.kind === "origin" || x.kind === "plane" || x.kind === "axis")) expect(r.eye, `${r.id}`).toEqual({ shown: true, covered: false });
    for (const r of rows.filter((x) => x.kind === "component" || x.kind === "folder")) expect(r.eye, `${r.id}`).toBeUndefined();
  });

  it("gives every sketch row an eye that shows whether the sketch is shown (the document's visible)", () => {
    const rows = buildTree({ doc: docWith([sketch("f1"), { ...sketch("f2"), visible: false }]), steps: [], expanded: open, text });
    expect(rows.find((r) => r.id === "sketch:f1")?.eye).toEqual({ shown: true, covered: false });
    expect(rows.find((r) => r.id === "sketch:f2")?.eye).toEqual({ shown: false, covered: false });
  });

  it("shows the eye of a hidden plane or axis off, and of the planes and axes under a hidden origin off and covered", () => {
    const one = buildTree({ doc: { ...docWith([]), originHidden: { planes: ["xz"], axes: ["z"] } }, steps: [], expanded: new Set([...open, "origin"]), text });
    expect(one.find((r) => r.id === "plane:xz")?.eye).toEqual({ shown: false, covered: false });
    expect(one.find((r) => r.id === "plane:xy")?.eye).toEqual({ shown: true, covered: false });
    expect(one.find((r) => r.id === "axis:z")?.eye).toEqual({ shown: false, covered: false });
    expect(one.find((r) => r.id === "origin")?.eye).toEqual({ shown: true, covered: false });
    const all = buildTree({ doc: { ...docWith([]), originHidden: { origin: true, planes: ["xz"] } }, steps: [], expanded: new Set([...open, "origin"]), text });
    expect(all.find((r) => r.id === "origin")?.eye).toEqual({ shown: false, covered: false });
    for (const r of all.filter((x) => x.kind === "plane" || x.kind === "axis")) expect(r.eye, `${r.id}`).toEqual({ shown: false, covered: true });
  });

  it("the row ids of the origin are the part ids the command origin.setHidden takes", () => {
    const rows = buildTree({ doc: docWith([]), steps: [], expanded: new Set([...open, "origin"]), text });
    const withEye = rows.filter((r) => r.eye).map((r) => r.id);
    expect(withEye).toEqual(["origin", "plane:xy", "plane:xz", "plane:yz", "axis:x", "axis:y", "axis:z"]);
  });

  it("derives the sketch folder from the timeline and carries the step state", () => {
    const doc = docWith([sketch("f1"), sketch("f2", "xz")]);
    const rows = buildTree({ doc, steps: [{ featureId: "f2", state: "error", cached: false, ms: 1 }], expanded: open, text });
    expect(rows.map((r) => r.id)).toEqual(["component:root", "origin", "folder:sketches", "sketch:f1", "sketch:f2"]);
    expect(rows.find((r) => r.id === "sketch:f2")?.state).toBe("error");
    expect(rows.find((r) => r.id === "sketch:f1")?.state).toBeUndefined();
  });

  it("hides the children of a closed folder and of a closed component", () => {
    const doc = docWith([sketch("f1")]);
    const closedFolder = buildTree({ doc, steps: [], expanded: new Set(["component:root"]), text });
    expect(closedFolder.map((r) => r.id)).toEqual(["component:root", "origin", "folder:sketches"]);
    const closedComponent = buildTree({ doc, steps: [], expanded: new Set(), text });
    expect(closedComponent.map((r) => r.id)).toEqual(["component:root"]);
  });

  it("lists the bodies of the component with the step that made them", () => {
    const base = docWith([sketch("f1")]);
    const doc: HalfCubeDocument = { ...base, components: [{ id: "root", name: "Teil", bodies: [{ id: "b3", name: "Körper1", createdBy: "f2", visible: true }] }] };
    const rows = buildTree({ doc, steps: [{ featureId: "f2", state: "warning", cached: false, ms: 1 }], expanded: open, text });
    expect(rows.find((r) => r.id === "body:b3")).toMatchObject({ kind: "body", label: "Körper1", featureId: "f2", state: "warning", depth: 2 });
  });
});

describe("buildTree: the sign of see-through bodies", () => {
  const base = docWith([sketch("f1")]);
  const bodies = (...pairs: [string, number | undefined][]): HalfCubeDocument => ({
    ...base,
    components: [{ id: "root", name: "Teil", bodies: pairs.map(([id, transparency]) => ({ id, name: `K${id}`, createdBy: "f2", visible: true, ...(transparency ? { transparency } : {}) })) }],
  });

  it("gives a body row its value only while it is above 0 and names the component behind the component row", () => {
    const rows = buildTree({ doc: bodies(["b1", 50], ["b2", undefined]), steps: [], expanded: open, text });
    expect(rows.find((r) => r.id === "body:b1")?.transparency).toBe(50);
    expect(rows.find((r) => r.id === "body:b2")?.transparency).toBeUndefined();
    expect(rows.find((r) => r.id === "component:root")?.componentId).toBe("root");
    expect(rows.some((r) => r.transparentBelow)).toBe(false);
  });

  it("marks a collapsed component and a collapsed folder when a body below is see-through, and only then", () => {
    const doc = bodies(["b1", 90], ["b2", undefined]);
    expect(buildTree({ doc, steps: [], expanded: new Set(), text })[0]?.transparentBelow).toBe(true);
    const folderClosed = buildTree({ doc, steps: [], expanded: new Set(["component:root"]), text });
    expect(folderClosed.find((r) => r.id === "folder:bodies")?.transparentBelow).toBe(true);
    expect(folderClosed.find((r) => r.id === "component:root")?.transparentBelow).toBeUndefined();
    const opaque = bodies(["b1", undefined]);
    expect(buildTree({ doc: opaque, steps: [], expanded: new Set(), text })[0]?.transparentBelow).toBeUndefined();
  });
});

describe("fitTargetOfRow: what 'Zoom auf Auswahl' frames for the item selected in the tree", () => {
  const withBody: HalfCubeDocument = {
    ...docWith([sketch("f1")]),
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "K1", createdBy: "f2", visible: true }] }],
  };
  const rowsOf = (doc: HalfCubeDocument) => buildTree({ doc, steps: [], expanded: new Set([...open, "origin"]), text });
  const row = (doc: HalfCubeDocument, id: string) => rowsOf(doc).find((r) => r.id === id);

  it("gives the body, the sketch and the component that holds bodies", () => {
    expect(fitTargetOfRow(row(withBody, "body:b1"), withBody)).toEqual({ kind: "body", bodyId: "b1" });
    expect(fitTargetOfRow(row(withBody, "sketch:f1"), withBody)).toEqual({ kind: "sketch", sketchId: "f1" });
    expect(fitTargetOfRow(row(withBody, "component:root"), withBody)).toEqual({ kind: "component", componentId: "root" });
  });

  it("gives nothing for rows without an extent: an empty component, the origin and its parts, folders, the document settings", () => {
    const empty = docWith([]);
    expect(fitTargetOfRow(row(empty, "component:root"), empty)).toBeNull();
    for (const id of ["origin", "plane:xy", "axis:z", "folder:sketches", "folder:bodies"]) expect(fitTargetOfRow(row(withBody, id), withBody)).toBeNull();
    expect(fitTargetOfRow(settingsRows(true, { documentSettings: "Dokument", units: "Einheiten", massUnit: "Masseneinheit", projection: "Projektion" })[0], withBody)).toBeNull();
    expect(fitTargetOfRow(undefined, withBody)).toBeNull();
  });
});

describe("the state of a body row", () => {
  const extrude = (id: string, body: string, operation: "newBody" | "join", face?: { body: string; face: string }) => ({
    id,
    type: "extrude",
    name: `Extrusion ${id}`,
    component: "root",
    operation,
    body,
    ...(face ? { face } : { profile: { sketch: "f1", region: "r" } }),
  });
  const doc = {
    ...docWith([]),
    timeline: [extrude("f2", "b1", "newBody"), extrude("f3", "b1", "join", { body: "b1", face: "f2:end" }), extrude("f4", "b1", "join", { body: "b1", face: "f3:end" }), extrude("f5", "b2", "newBody")],
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }, { id: "b2", name: "Körper2", createdBy: "f5", visible: true }] }],
  } as unknown as HalfCubeDocument;
  const rowOf = (steps: { featureId: string; state: "ok" | "warning" | "error" | "skipped" }[], id: string) =>
    buildTree({ doc, steps: steps as never, expanded: open, text }).find((r) => r.id === `body:${id}`)!;

  it("shows a failure of a later step that works on the body, and names that step", () => {
    const row = rowOf([{ featureId: "f2", state: "ok" }, { featureId: "f3", state: "error" }, { featureId: "f4", state: "error" }, { featureId: "f5", state: "ok" }], "b1");
    expect(row).toMatchObject({ state: "error", failedStepId: "f3", featureId: "f2" });
  });

  it("a body nothing failed on stays ok and has no failed step; a warning shows when nothing failed", () => {
    const steps = [{ featureId: "f2", state: "ok" as const }, { featureId: "f3", state: "error" as const }, { featureId: "f5", state: "ok" as const }];
    expect(rowOf(steps, "b2")).toMatchObject({ state: "ok" });
    expect(rowOf(steps, "b2").failedStepId).toBeUndefined();
    expect(rowOf([{ featureId: "f2", state: "ok" }, { featureId: "f4", state: "warning" }], "b1")).toMatchObject({ state: "warning" });
  });

  it("the step that made the body failing is shown at it as before", () => {
    expect(rowOf([{ featureId: "f2", state: "error" }], "b1")).toMatchObject({ state: "error", failedStepId: "f2" });
  });

  describe("construction geometry that refers to the body", () => {
    // A point on an edge of b1, a plane on a face of b1 and an axis along an edge of b1: they read the body and never build or change it.
    const datumDoc = {
      ...docWith([]),
      timeline: [
        extrude("f2", "b1", "newBody"),
        { id: "f6", type: "constructionPoint", name: "Punkt1", component: "root", visible: true, definition: { kind: "vertex", vertex: { body: "b1", vertex: "v" } } },
        { id: "f7", type: "constructionAxis", name: "Achse1", component: "root", visible: true, definition: { kind: "edge", edge: { body: "b1", edge: "e" } } },
        { id: "f8", type: "constructionPlane", name: "Ebene1", component: "root", visible: true, definition: { kind: "tangent", face: { body: "b1", face: "f2:end" }, point: { kind: "originPoint" } } },
        extrude("f3", "b1", "join", { body: "b1", face: "f2:end" }),
      ],
      components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }],
    } as unknown as HalfCubeDocument;
    const rows = (steps: { featureId: string; state: "ok" | "warning" | "error" }[]) => buildTree({ doc: datumDoc, steps: steps as never, expanded: open, text: { ...text, construction: "Konstruktion" } });
    const ok ={ f2: "ok", f3: "ok", f6: "ok", f7: "ok", f8: "ok" } as const;
    const states = (change: Partial<Record<"f2" | "f3" | "f6" | "f7" | "f8", "ok" | "warning" | "error">>) =>
      Object.entries({ ...ok, ...change }).map(([featureId, state]) => ({ featureId, state }));

    it("a warning on a construction step does not mark the body, but the step keeps its own mark", () => {
      for (const id of ["f6", "f7", "f8"] as const) {
        const result = rows(states({ [id]: "warning" }));
        expect(result.find((r) => r.id === "body:b1")).toMatchObject({ state: "ok" });
        expect(result.find((r) => r.id === `datum:${id}`)).toMatchObject({ state: "warning" });
      }
    });

    it("a failure of a construction step does not mark the body either, and names no failed step on it", () => {
      for (const id of ["f6", "f7", "f8"] as const) {
        const row = rows(states({ [id]: "error" })).find((r) => r.id === "body:b1")!;
        expect(row).toMatchObject({ state: "ok" });
        expect(row.failedStepId).toBeUndefined();
      }
    });

    it("steps that make or change the body still mark it, next to the construction steps", () => {
      expect(rows(states({ f3: "warning", f7: "error" })).find((r) => r.id === "body:b1")).toMatchObject({ state: "warning" });
      expect(rows(states({ f3: "error", f6: "error" })).find((r) => r.id === "body:b1")).toMatchObject({ state: "error", failedStepId: "f3" });
      expect(rows(states({ f2: "error", f7: "error" })).find((r) => r.id === "body:b1")).toMatchObject({ state: "error", failedStepId: "f2" });
    });
  });
});

describe("rowMenuOf", () => {
  const doc = {
    ...docWith([sketch("f1")]),
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }],
  } as unknown as HalfCubeDocument;
  const rows = buildTree({ doc, steps: [], expanded: new Set([...open, "origin"]), text });

  it("a sketch row has the menu of its plane, a body and a component the see-through menu", () => {
    expect(rowMenuOf(rows.find((r) => r.kind === "sketch")!)).toBe("sketchPlane");
    expect(rowMenuOf(rows.find((r) => r.kind === "body")!)).toBe("transparency");
    expect(rowMenuOf(rows.find((r) => r.kind === "component")!)).toBe("transparency");
  });

  it("the origin, its planes and axes, and the folders have none", () => {
    for (const r of rows.filter((x) => x.kind === "origin" || x.kind === "plane" || x.kind === "axis" || x.kind === "folder")) expect(rowMenuOf(r), `${r.id}`).toBeNull();
  });

  it("a sketch row that is not tied to a step has none", () => {
    expect(rowMenuOf({ id: "sketch:x", kind: "sketch", label: "x", depth: 2, hasChildren: false, expanded: false })).toBeNull();
  });
});

describe("the eye of a body row", () => {
  const body = (id: string, visible: boolean) => ({ id, name: `Körper ${id}`, createdBy: "f2", visible });
  const doc = {
    ...docWith([sketch("f1")]),
    components: [{ id: "root", name: "Teil", bodies: [body("b1", true), body("b2", false), body("b3", true)] }],
  };
  const rows = buildTree({ doc, steps: [], endedBodies: [{ body: "b3", step: "f1" }], expanded: new Set([...open, "folder:bodies"]), text });

  it("shows whether the body is shown (the document's visible); the folder and the component have no eye", () => {
    expect(rows.find((r) => r.id === "body:b1")?.eye).toEqual({ shown: true, covered: false });
    expect(rows.find((r) => r.id === "body:b2")?.eye).toEqual({ shown: false, covered: false });
    expect(rows.find((r) => r.id === "folder:bodies")?.eye).toBeUndefined();
    expect(rows.find((r) => r.id === "component:root")?.eye).toBeUndefined();
  });

  it("leaves a body that a step used up without an eye: it is not in the model any more", () => {
    expect(rows.find((r) => r.id === "body:b3")?.eye).toBeUndefined();
  });
});

describe("the node of the animations", () => {
  const list = [{ id: "z1", name: "Animation 1", moves: [] }, { id: "z2", name: "Aufbau", moves: [] }];

  it("has a row for each animation when open, with the sign where a movement lost its thing", () => {
    const rows = animationRows(list, new Set(["z2"]), true, { animations: "Animationen" });
    expect(rows.map((r) => [r.id, r.kind, r.depth, r.label, r.lost])).toEqual([
      ["animations", "animations", 0, "Animationen", undefined],
      ["animation:z1", "animation", 1, "Animation 1", undefined],
      ["animation:z2", "animation", 1, "Aufbau", true],
    ]);
    expect(rows[0]!.count).toBe(2);
  });

  it("shows only the node when closed", () => {
    expect(animationRows(list, new Set(), false, { animations: "Animationen" }).map((r) => r.id)).toEqual(["animations"]);
  });
});

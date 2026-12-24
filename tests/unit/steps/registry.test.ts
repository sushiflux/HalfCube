// The register of step kinds: the glob finds the modules of steps/, a kind is told apart by its type guard, an unknown kind is shown
// plainly and never throws where the app only draws it, and the timeline and tree rows made from the register are the rows the fixed
// queries made before (the oracles below are those fixed queries, written out).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Body, ExtrudeFeature, Feature, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { buildTimeline, type TimelineText } from "../../../app/src/screens/main/timeline-model.ts";
import { buildTree, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { EXTRUDE_DEFAULT_LENGTH } from "../../../app/src/steps/extrude/defaults.ts";
import extrudeStep from "../../../app/src/steps/extrude/index.ts";
import { allSteps, buildStepRegister, descriptorOf, requireStep, stepFor, stepsAffectingBody, unknownStep } from "../../../app/src/steps/registry.ts";
import sketchStep from "../../../app/src/steps/sketch/index.ts";
import { buildStepUiList, stepUis } from "../../../app/src/steps/ui-registry.ts";
import { defineStepUi } from "../../../app/src/steps/ui-types.ts";
import { setup } from "../commands/helpers.ts";

const sketch: SketchFeature = {
  id: "f1",
  type: "sketch",
  name: "Skizze1",
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane: "xy" },
  sketch: { points: [], lines: [], circles: [], constraints: [] },
};

const extrude = (id: string, body: string, operation: "newBody" | "join", face?: { body: string; face: string }): ExtrudeFeature => ({
  id,
  type: "extrude",
  name: `Extrusion ${id}`,
  component: "root",
  ...(face ? { face } : { profile: { sketch: "f1", region: "r" } }),
  extent: "oneSide",
  distance: { value: 10, unit: "mm" },
  operation,
  body,
});

const bodyRecord = (id: string, createdBy: string): Body => ({ id, name: `Körper ${id}`, createdBy, visible: true });

const document: HalfCubeDocument = (() => {
  const base = createEmptyDocument({ rootName: "Teil" });
  const first = base.components[0]!;
  return {
    ...base,
    components: [{ ...first, bodies: [bodyRecord("b1", "f2"), bodyRecord("b2", "f5")] }],
    timeline: [sketch, extrude("f2", "b1", "newBody"), extrude("f3", "b1", "join", { body: "b1", face: "f2:end" }), extrude("f4", "b1", "join"), extrude("f5", "b2", "newBody")],
  };
})();

const text: TimelineText = {
  line: "Linie",
  construction: "Hilfslinie",
  rectangle: "Rechteck",
  circle: "Kreis",
  shape: (kind, n) => `${kind} ${n}`,
  constructionNamed: (name) => name,
  dimension: () => "d",
  constraint: () => "c",
};
const treeText: TreeText = { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper" };

// Every type of the protocol's Feature union, sorted: the kinds of Blocks 4 and 5 are registered from the rules of their kind.
const ALL_KINDS = [
  "align",
  "box",
  "cadImport",
  "chamfer",
  "coil",
  "combine",
  "constructionAxis",
  "constructionPlane",
  "constructionPoint",
  "coordinateSystem",
  "curve3d",
  "cylinder",
  "draft",
  "emboss",
  "extrude",
  "fillet",
  "hole",
  "loft",
  "meshImport",
  "mirror",
  "move",
  "offsetFace",
  "pattern",
  "pipe",
  "remove",
  "replaceFace",
  "revolve",
  "rib",
  "scale",
  "shell",
  "sketch",
  "sphere",
  "splitBody",
  "splitFace",
  "splitSilhouette",
  "sweep",
  "thicken",
  "thread",
  "torus",
  "web",
];

// The kinds that are still stubs: a descriptor and rules, but no dialog and no UI module yet. A kind adds its steps/<kind>/ui.tsx and takes itself
// out of this list in the same change. The base step is made by opening a file and has no dialog of its own (yet).
const STUBS_WITHOUT_UI: string[] = ["cadImport"];
// The commands with a UI module of their own that are no step kind: "Drücken/Ziehen" writes offsetFace steps, "Messen" writes none, "Verbinden" writes a connection.
const COMMANDS_WITHOUT_KIND = ["joint", "measure", "pressPull"];

describe("the register collected from steps/", () => {
  it("finds the module of every folder, sorted by type", () => {
    expect(allSteps().map((d) => d.type)).toEqual(ALL_KINDS);
    expect(descriptorOf("extrude")).toBe(extrudeStep);
    expect(descriptorOf("sketch")).toBe(sketchStep);
  });

  it("finds the UI module of every kind that has a dialog (all but the sketch)", () => {
    expect(stepUis().map((u) => u.type)).toEqual([...ALL_KINDS.filter((type) => type !== "sketch" && !STUBS_WITHOUT_UI.includes(type)), ...COMMANDS_WITHOUT_KIND].sort());
  });

  it("tells a kind from another by its type guard", () => {
    const sk = document.timeline[0]!;
    const ex = document.timeline[1]!;
    expect(sketchStep.is(sk)).toBe(true);
    expect(sketchStep.is(ex)).toBe(false);
    expect(extrudeStep.is(ex)).toBe(true);
    expect(extrudeStep.is(sk)).toBe(false);
    expect(stepFor(sk)).toBe(sketchStep);
    expect(stepFor(ex)).toBe(extrudeStep);
  });

  it("says whether a kind makes a body and which bodies it works on", () => {
    expect(sketchStep.makesBody(sketch)).toBe(false);
    expect(extrudeStep.makesBody(extrude("f2", "b1", "newBody"))).toBe(true);
    expect(extrudeStep.makesBody(extrude("f4", "b1", "join"))).toBe(false);
    // The face input and the join target; the body a step makes itself is not one it works on.
    expect(extrudeStep.affectedBodies(extrude("f2", "b1", "newBody"))).toEqual([]);
    expect(extrudeStep.affectedBodies(extrude("f3", "b1", "join", { body: "b1", face: "f2:end" }))).toEqual(["b1"]);
    expect(extrudeStep.affectedBodies(extrude("f4", "b1", "join"))).toEqual(["b1"]);
    expect(extrudeStep.affectedBodies(extrude("f6", "b9", "newBody", { body: "b1", face: "f2:end" }))).toEqual(["b1"]);
    expect(sketchStep.affectedBodies(sketch)).toEqual([]);
    expect(stepsAffectingBody(document, "b1", "f2")).toEqual(["f3", "f4"]);
    expect(stepsAffectingBody(document, "b2", "f5")).toEqual([]);
  });

  it("starts a length at 10 mm", () => {
    expect(extrudeStep.defaults?.length).toEqual({ value: 10, unit: "mm" });
    expect(EXTRUDE_DEFAULT_LENGTH).toEqual({ value: 10, unit: "mm" });
  });

  it("defines the commands of the kinds on a model's command registry", () => {
    const ids = setup().commands.list().map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["sketch.create", "sketch.edit", "extrude.create", "extrude.edit"]));
  });
});

describe("a kind that no folder registers", () => {
  const unknown = { id: "f9", type: "hologram", name: "Hologramm1", component: "root" } as unknown as Feature;

  it("is answered with an error where code cannot go on without it, and with a neutral kind where it is only drawn", () => {
    expect(descriptorOf("hologram")).toBeUndefined();
    expect(() => requireStep("hologram")).toThrow(`No step kind "hologram" is registered (known: ${ALL_KINDS.join(", ")})`);
    expect(stepFor(unknown)).toBe(unknownStep);
    expect(unknownStep.label(unknown)).toBe("Hologramm1");
    expect(unknownStep.label({ type: "hologram" } as unknown as Feature)).toBe("hologram");
    expect(unknownStep.makesBody(unknown)).toBe(false);
    expect(unknownStep.affectedBodies(unknown)).toEqual([]);
  });

  it("is drawn in the timeline with a plain row and in the tree without a body", () => {
    const doc: HalfCubeDocument = { ...document, timeline: [sketch, unknown] };
    const steps = buildTimeline(doc, [], text);
    expect(steps.map((s) => [s.featureId, s.kind, s.glyph, s.label, s.subSteps.length])).toEqual([
      ["f1", "sketch", "pencil", "Skizze1", 0],
      ["f9", "hologram", "warning", "Hologramm1", 0],
    ]);
    expect(() => buildTree({ doc, steps: [{ featureId: "f9", state: "error", cached: false, ms: 1 }], expanded: new Set(["component:root", "folder:bodies"]), text: treeText })).not.toThrow();
  });

  it("is a draft of a kind the register does not know without a crash too", () => {
    const steps = buildTimeline({ ...document, timeline: [] }, [], text, { featureId: "f9", label: "Hologramm1", type: "hologram" as Feature["type"] });
    expect(steps.map((s) => [s.kind, s.glyph, s.draft])).toEqual([["hologram", "warning", true]]);
  });
});

describe("a register built from modules", () => {
  const a = sketchStep;
  it("refuses a type that two modules register, naming it", () => {
    expect(() =>
      buildStepRegister([
        { file: "./a/index.ts", descriptor: a },
        { file: "./b/index.ts", descriptor: a },
      ]),
    ).toThrow(/The step kind "sketch" is registered twice/);
  });

  it("refuses a module that has no descriptor, naming the file", () => {
    expect(() => buildStepRegister([{ file: "./broken/index.ts", descriptor: { type: "x" } }])).toThrow("./broken/index.ts does not default-export a step descriptor");
    expect(() => buildStepRegister([{ file: "./empty/index.ts", descriptor: undefined }])).toThrow("./empty/index.ts does not default-export");
  });

  it("sorts by type whatever the order of the files", () => {
    expect([...buildStepRegister([{ file: "1", descriptor: a }, { file: "2", descriptor: extrudeStep }]).keys()]).toEqual(["extrude", "sketch"]);
    expect([...buildStepRegister([{ file: "2", descriptor: extrudeStep }, { file: "1", descriptor: a }]).keys()]).toEqual(["extrude", "sketch"]);
  });

  it("does the same for the UI modules", () => {
    const ui = defineStepUi({ type: "extrude", useCommand: () => { throw new Error("not run"); } });
    expect(() => buildStepUiList([{ file: "./a/ui.tsx", ui }, { file: "./b/ui.tsx", ui }])).toThrow(/has two UI modules/);
    expect(() => buildStepUiList([{ file: "./a/ui.tsx", ui: {} }])).toThrow("./a/ui.tsx does not default-export a step UI");
  });
});

// The rows as the fixed queries made them before the register.
describe("the rows of the timeline and the tree are the ones the fixed queries made", () => {
  const oldTimelineRow = (f: Feature) =>
    f.type === "sketch" ? { featureId: f.id, kind: "sketch", glyph: "pencil", label: f.name } : { featureId: f.id, kind: "extrude", glyph: "fnExtrude", label: f.name };

  it("timeline: kind, icon and label of every step", () => {
    const rows = buildTimeline(document, [], text).map((s) => ({ featureId: s.featureId, kind: s.kind, glyph: s.glyph, label: s.label }));
    expect(rows).toEqual(document.timeline.map(oldTimelineRow));
  });

  // The failure shown at a body row: the step that made it and every other extrusion that starts from one of its faces or joins into it.
  const oldBodyState = (doc: HalfCubeDocument, stateOf: Map<string, string>, body: { id: string; createdBy: string }) => {
    const ids = [body.createdBy];
    for (const f of doc.timeline) if (f.type === "extrude" && f.id !== body.createdBy && (f.face?.body === body.id || (f.operation === "join" && f.body === body.id))) ids.push(f.id);
    const failed = ids.find((id) => stateOf.get(id) === "error");
    if (failed) return { state: "error", failedStepId: failed };
    const warned = ids.find((id) => stateOf.get(id) === "warning");
    return { state: warned ? "warning" : stateOf.get(body.createdBy), failedStepId: undefined };
  };

  it("tree: the state and the failed step shown at each body, for every combination of states", () => {
    const states = ["ok", "warning", "error", undefined] as const;
    for (const s2 of states) {
      for (const s3 of states) {
        for (const s4 of states) {
          const steps = [
            ...(s2 ? [{ featureId: "f2", state: s2, cached: false, ms: 1 }] : []),
            ...(s3 ? [{ featureId: "f3", state: s3, cached: false, ms: 1 }] : []),
            ...(s4 ? [{ featureId: "f4", state: s4, cached: false, ms: 1 }] : []),
          ];
          const rows = buildTree({ doc: document, steps, expanded: new Set(["component:root", "folder:bodies"]), text: treeText });
          const stateOf = new Map<string, string>(steps.map((s) => [s.featureId, s.state]));
          for (const body of document.components[0]!.bodies) {
            const row = rows.find((r) => r.id === `body:${body.id}`)!;
            const old = oldBodyState(document, stateOf, body);
            expect({ state: row.state, failedStepId: row.failedStepId }).toEqual({ state: old.state, failedStepId: old.failedStepId });
          }
        }
      }
    }
  });
});

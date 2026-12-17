// The split face step and the shared picks of the split steps: the register entry, the step as a document value, the commands
// `splitFace.create` and `splitFace.edit`, the dialog command, what a click in the view is as a face or a tool (split-common/faces.ts and tools.ts). Nothing
// here works out geometry (the engine's side is engine/tests/unit/features/split_face_test.cpp).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { Feature, HalfCubeDocument, SplitFaceFeature, SplitTool } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { SplitCommand, type CommittedStep } from "../../../app/src/steps/split-common/command.ts";
import { facesFor, isPieceName, shownFaceName, shownFacesOf, showsChosen, standsFor, toggledFaces } from "../../../app/src/steps/split-common/faces.ts";
import { lostField } from "../../../app/src/steps/split-common/messages.ts";
import { bodyToolOf, sketchCurveOf, surfaceToolOf, toggledCurves, toggledTools, toolRefs, viewDirectionOf } from "../../../app/src/steps/split-common/tools.ts";
import { splitFaceFeature, toolOf, withSplitFace } from "../../../app/src/steps/splitFace/feature.ts";
import { commandKind, defaultDraft, draftOf, firstActive, hostOf, splitFaceAdapter } from "../../../app/src/steps/splitFace/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const xz: SplitTool = { kind: "plane", plane: { kind: "originPlane", plane: "xz" } };
const end = { body: "b1", face: "f2:end" } as const;
const side = { body: "b1", face: "f2:side:l1" } as const;
const zAxis = { kind: "originAxis", axis: "z" } as const;

/** The box of the samples: b1 (extrusion f2 of the rectangle l1..l4 of sketch f1) and b2 (box f10). */
const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const splits = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is SplitFaceFeature => f.type === "splitFace");

/** A body of the view with faces of these names (plane: flat), as the picks read it. */
function body(id: string, faces: { name: string; refName?: string; plane?: boolean; absorbed?: string[] }[], preview = false): BodyView {
  return {
    id,
    featureId: "f2",
    meshKey: id,
    preview,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: faces.map((f) => ({
      name: f.name,
      surface: f.plane ? "plane" : "cylinder",
      triangleStart: 0,
      triangleCount: 0,
      ...(f.refName ? { refName: f.refName } : {}),
      ...(f.absorbed ? { absorbed: f.absorbed } : {}),
      ...(f.plane ? { plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } } } : {}),
    })),
    edges: [],
    mesh: {} as BodyView["mesh"],
  };
}

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("splitFace")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the faces of a split in the view", () => {
  it("tells a piece of a name from another name", () => {
    expect(isPieceName("f2:end#1", "f2:end")).toBe(true);
    expect(isPieceName("f2:end#1#2", "f2:end")).toBe(true);
    expect(isPieceName("f2:end1", "f2:end")).toBe(false);
    expect(isPieceName("f2:end", "f2:end")).toBe(false);
    expect(isPieceName("f2:end#x", "f2:end")).toBe(false);
    expect(standsFor("f2:end", "f2:end")).toBe(true);
    expect(standsFor("f2:end#3", "f2:end")).toBe(true);
  });

  it("takes a chosen face out by a click on one of its pieces, adds another and refuses a face of another body", () => {
    expect(toggledFaces([end], { body: "b1", face: "f2:end#2" })).toEqual({ faces: [], change: "removed" });
    expect(toggledFaces([end], side)).toEqual({ faces: [end, side], change: "added" });
    expect(toggledFaces([end], { body: "b2", face: "f10:end" })).toEqual({ refusal: "otherBody" });
    expect(toggledFaces([], { body: "b2", face: "f10:end" })).toEqual({ faces: [{ body: "b2", face: "f10:end" }], change: "added" });
  });

  it("names the faces of the preview as the step stores them and marks every piece of a chosen face", () => {
    const shown = [body("b1", [{ name: "f2:end#1" }, { name: "f2:end#2" }, { name: "f2:side:l1", plane: true }, { name: "f2:start#1", refName: "f2:start" }], true)];
    expect(shownFaceName(shown, "b1", 0, [])).toBe("f2:end#1");
    expect(shownFaceName(shown, "b1", 3, [])).toBe("f2:start");
    expect(shownFaceName(shown, "b1", 9, [])).toBeNull();
    expect(shownFacesOf(shown, [end])).toEqual([
      { kind: "face", bodyId: "b1", faceId: 0 },
      { kind: "face", bodyId: "b1", faceId: 1 },
    ]);
  });
});

describe("faces a chosen name went into (BodyFace.absorbed)", () => {
  // f2:end went into f2:side:l1 when both grew together; pieces of f2:start and f2:top went into f5:cap (f2:start#1 is still there);
  // f2:side:l2 took up the name of f2:side:l1, which is still a face of its own.
  const grown = () => [
    body("b1", [
      { name: "f2:side:l1", absorbed: ["f2:end"] },
      { name: "f5:cap", absorbed: ["f2:start#2", "f2:top#1"] },
      { name: "f2:start#1" },
      { name: "f2:side:l2", absorbed: ["f2:side:l1"] },
    ]),
  ];

  it("finds faces by the rule of a reference: the name itself, else its pieces, else the faces that took it or a piece of it up", () => {
    const b1 = grown()[0]!;
    expect(facesFor(b1, "f2:end")).toEqual([0]);
    // A face of the name wins over one that took the name up.
    expect(facesFor(b1, "f2:side:l1")).toEqual([0]);
    // A piece of the name wins over a face that took up another piece of it.
    expect(facesFor(b1, "f2:start")).toEqual([2]);
    // Only pieces of it went into another face.
    expect(facesFor(b1, "f2:top")).toEqual([1]);
    expect(facesFor(b1, "f2:start#2")).toEqual([1]);
    expect(facesFor(b1, "f2:bottom")).toEqual([]);
  });

  it("marks the face a chosen name went into, and only in the body of the choice", () => {
    expect(shownFacesOf(grown(), [end])).toEqual([{ kind: "face", bodyId: "b1", faceId: 0 }]);
    expect(shownFacesOf(grown(), [{ body: "b2", face: "f2:end" }])).toEqual([]);
    expect(shownFacesOf(grown(), [{ body: "b1", face: "f2:top" }])).toEqual([{ kind: "face", bodyId: "b1", faceId: 1 }]);
  });

  it("takes the chosen name out by a click on the face it went into, and tells it from a face of its own", () => {
    const bodies = grown();
    expect(toggledFaces([end], { body: "b1", face: "f2:side:l1" }, { bodies, faceId: 0 })).toEqual({ faces: [], change: "removed" });
    // Without the shown bodies the click names another face, which joins the choice.
    expect(toggledFaces([end], { body: "b1", face: "f2:side:l1" })).toEqual({ faces: [end, { body: "b1", face: "f2:side:l1" }], change: "added" });
    // f2:side:l2 took the name f2:side:l1 up, but a face of that name is there: a click on f2:side:l2 adds it.
    expect(toggledFaces([side], { body: "b1", face: "f2:side:l2" }, { bodies, faceId: 3 })).toEqual({ faces: [side, { body: "b1", face: "f2:side:l2" }], change: "added" });
    expect(showsChosen(bodies, "b1", 0, [end])).toBe(true);
    expect(showsChosen(bodies, "b1", 3, [side])).toBe(false);
    expect(showsChosen(bodies, "b1", 3, [side], "f2:side:l1")).toBe(true);
  });

  it("finds nothing through absorbed names where an older engine leaves them out", () => {
    const old = [body("b1", [{ name: "f2:side:l1" }, { name: "f5:cap" }])];
    expect(shownFacesOf(old, [end])).toEqual([]);
    expect(toggledFaces([end], { body: "b1", face: "f2:side:l1" }, { bodies: old, faceId: 0 })).toEqual({ faces: [end, { body: "b1", face: "f2:side:l1" }], change: "added" });
  });
});

describe("the tools of a split in the view", () => {
  const world = { bodies: [body("b1", [{ name: "f2:end", plane: true }, { name: "f11:cut" }]), body("b2", [{ name: "f10:top", plane: true }])], timeline: twoBodies().timeline };

  it("takes an origin plane, a construction plane or a face as a surface tool, never a face the step makes", () => {
    expect(surfaceToolOf({ kind: "plane", plane: "xz" }, world, "f11")).toEqual({ tool: xz });
    expect(surfaceToolOf({ kind: "face", bodyId: "b2", faceId: 0 }, world, "f11")).toEqual({ tool: { kind: "face", face: { body: "b2", face: "f10:top" } } });
    expect(surfaceToolOf({ kind: "face", bodyId: "b1", faceId: 1 }, world, "f11")).toEqual({ refusal: "unknown" });
    expect(surfaceToolOf({ kind: "body", bodyId: "b1" }, world, "f11")).toEqual({ refusal: "wrongKind" });
    // The origin axis is construction geometry but no plane.
    expect(surfaceToolOf({ kind: "construction", stepId: "origin:x" }, world, null)).toEqual({ refusal: "notPlane" });
  });

  it("takes a face or a body as a body tool, never the body that is split", () => {
    expect(bodyToolOf({ kind: "face", bodyId: "b2", faceId: 0 }, "b1")).toEqual({ tool: { kind: "body", body: "b2" } });
    expect(bodyToolOf({ kind: "body", bodyId: "b1" }, "b1")).toEqual({ refusal: "selfBody" });
    expect(bodyToolOf({ kind: "plane", plane: "xy" }, "b1")).toEqual({ refusal: "wrongKind" });
  });

  it("toggles tools and curves, keeps the curves of one sketch, and names what a tool stands on", () => {
    expect(toggledTools([xz], xz)).toEqual({ tools: [], change: "removed" });
    expect(toggledTools([], xz)).toEqual({ tools: [xz], change: "added" });
    const timeline = twoBodies().timeline;
    const l1 = { kind: "sketch", sketchId: "f1", entityId: 1 } as const;
    const l2 = { kind: "sketch", sketchId: "f1", entityId: 2 } as const;
    expect(sketchCurveOf(l1, timeline)).toEqual({ sketch: "f1", curve: "l1" });
    expect(sketchCurveOf({ kind: "sketch", sketchId: "f2", entityId: 1 }, timeline)).toBeNull();
    const base = { project: "normal" as const };
    const one = toggledCurves(null, l1, timeline, base);
    expect(one).toEqual({ tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" } });
    const two = toggledCurves("tool" in one ? one.tool : null, l2, timeline, base);
    expect(two).toMatchObject({ tool: { curves: ["l1", "l2"] } });
    expect(toggledCurves("tool" in two ? two.tool : null, l1, timeline, base)).toMatchObject({ tool: { curves: ["l2"] } });
    expect(toggledCurves({ kind: "curves", sketch: "f9", curves: ["l1"], project: "normal" }, l1, timeline, base)).toEqual({ refusal: "otherSketch" });
    expect(toggledCurves(null, { kind: "plane", plane: "xy" }, timeline, base)).toEqual({ refusal: "wrongKind" });
    expect(toolRefs({ kind: "curves", sketch: "f1", curves: ["l1", "l2"], project: "normal" })).toHaveLength(2);
    expect(toolRefs({ kind: "body", body: "b2" })).toEqual([]);
  });

  it("takes a flat face of the preview body as a view direction, but no round face of it", () => {
    const shown = { bodies: [body("b1", [{ name: "f2:end", plane: true }, { name: "f2:side#1" }], true)], timeline: [] as Feature[] };
    expect(viewDirectionOf({ kind: "face", bodyId: "b1", faceId: 0 }, shown)).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
    expect(viewDirectionOf({ kind: "face", bodyId: "b1", faceId: 1 }, shown)).toBeNull();
    expect(viewDirectionOf({ kind: "plane", plane: "yz" }, shown)).toEqual({ kind: "originPlane", plane: "yz" });
    expect(viewDirectionOf({ kind: "construction", stepId: "origin:z" }, shown)).toEqual(zAxis);
  });

  it("finds the field a lost reference names by its path", () => {
    const lost = (field: string) => ({ code: "reference_lost" as const, message: "", reference: { step: "f11", field, kind: "face" as const, body: "b1", name: "f2:end" } });
    expect(lostField(lost("faces[1]"), ["faces", "tool.direction", "tool"])).toEqual({ field: "faces", kind: "lost" });
    expect(lostField(lost("tool.face"), ["faces", "tool.direction", "tool"])).toEqual({ field: "tool", kind: "lost" });
    expect(lostField(lost("tool.direction.edge"), ["faces", "tool.direction", "tool"])).toEqual({ field: "tool.direction", kind: "lost" });
    expect(lostField(lost("tools[0].plane.face"), ["tools"])).toEqual({ field: "tools", kind: "lost" });
    expect(lostField({ code: "split_misses", message: "" }, ["faces"])).toBeNull();
  });
});

describe("the step as a document value", () => {
  it("stores the tool of the chosen kind; a direction only with a projection along it", () => {
    const draft = { ...defaultDraft([end]), surface: xz, curves: { sketch: "f1", curves: ["l1"] }, direction: zAxis };
    expect(toolOf(draft)).toEqual(xz);
    expect(toolOf({ ...draft, toolKind: "curves" })).toEqual({ kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" });
    expect(toolOf({ ...draft, toolKind: "curves", project: "along" })).toEqual({ kind: "curves", sketch: "f1", curves: ["l1"], project: "along", direction: zAxis });
    expect(toolOf({ ...draft, toolKind: "curves", curves: null })).toBeNull();
    const step = splitFaceFeature("f11", "Fläche teilen1", draft, { component: "root", suppressed: true });
    expect(step).toMatchObject({ type: "splitFace", faces: [end], tool: xz, suppressed: true, component: "root" });
    const doc = withSplitFace(twoBodies(), step);
    expect(stepProblems(doc, "splitFace")).toEqual([]);
    expect(splits(withSplitFace(doc, { ...step, tool: { kind: "plane", plane: { kind: "originPlane", plane: "yz" } } }))).toHaveLength(1);
  });

  it("says what is missing first, and which row a dialog opens with", () => {
    expect(splitFaceAdapter.incomplete(defaultDraft())).toEqual({ kind: "incomplete", what: "faces" });
    expect(splitFaceAdapter.incomplete(defaultDraft([end]))).toEqual({ kind: "incomplete", what: "tool" });
    const along = { ...defaultDraft([end]), toolKind: "curves" as const, curves: { sketch: "f1", curves: ["l1"] }, project: "along" as const };
    expect(splitFaceAdapter.incomplete(along)).toEqual({ kind: "incomplete", what: "direction" });
    expect(splitFaceAdapter.incomplete({ ...along, direction: zAxis })).toBeNull();
    expect(firstActive(defaultDraft())).toBe("faces");
    expect(firstActive(defaultDraft([end]))).toBe("tool");
    expect(firstActive(along)).toBe("direction");
    expect(draftOf(splitFaceFeature("f11", "S", { ...along, direction: zAxis }, { component: "root" }))).toEqual({ ...along, direction: zAxis, surface: null });
  });
});

describe("the commands", () => {
  it("create a face split with a plane as one undo step, which makes no body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("splitFace.create", { faces: [end, side], tool: xz }));
    const doc = store.getSnapshot();
    expect(splits(doc)).toMatchObject([{ id: r.feature, faces: [end, side], tool: xz, name: "Fläche teilen1" }]);
    expect(r.body).toBe("b1");
    expect(doc.components.flatMap((c) => c.bodies).map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take curves projected along a direction, and edit switches the tool in place", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const curves = { kind: "curves", sketch: "f1", curves: ["l1", "l2"], project: "along", direction: zAxis };
    const r = okResult<{ feature: string }>(await commands.run("splitFace.create", { faces: [end], tool: curves }));
    expect(splits(store.getSnapshot())[0]!.tool).toEqual(curves);
    okResult(await commands.run("splitFace.edit", { feature: r.feature, tool: { kind: "face", face: { body: "b2", face: "f10:side:1" } } }));
    expect(splits(store.getSnapshot())).toMatchObject([{ faces: [end], tool: { kind: "face", face: { body: "b2", face: "f10:side:1" } } }]);
    expect(await commands.run("splitFace.edit", { feature: "f99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuse tools and faces that cannot be a face split, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const run = (params: Record<string, unknown>) => commands.run("splitFace.create", { faces: [end], tool: xz, ...params });
    expect(await run({ tool: { kind: "body", body: "b2" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "along" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "normal", direction: zAxis } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tool: { kind: "curves", sketch: "f1", curves: [], project: "normal" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ faces: [end, { body: "b2", face: "f10:top" }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } } });
    expect(await run({ faces: [end, end] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await run({ faces: [{ body: "b9", face: "x" }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await run({ faces: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the tool misses the faces", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "splitFace" ? { code: "split_misses", message: "misses (test)", refs: ["b1", "f2:end"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("splitFace.create", { faces: [end], tool: xz })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "split_misses" } } } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const s = setup();
    s.store.commit(twoBodies());
    const command = new SplitCommand(commandKind(hostOf(s.model, { step: (n) => `Fläche teilen${n}` })), "faces", onCommitted ? { onCommitted } : {});
    return { ...s, command };
  }

  it("goes from the faces to the tool and the direction, keeps both kinds of tool, and commits the chosen one once", async () => {
    const done: CommittedStep[] = [];
    const { command, store } = make((step) => done.push(step));
    command.begin(defaultDraft([end]));
    expect(command.getState()).toMatchObject({ active: "tool", invalid: { kind: "incomplete", what: "tool" } });
    command.update({ surface: xz });
    expect(command.getState().invalid).toBeNull();
    command.update({ toolKind: "curves", curves: { sketch: "f1", curves: ["l1"] }, project: "along" }, "direction");
    expect(command.getState()).toMatchObject({ active: "direction", invalid: { kind: "incomplete", what: "direction" } });
    command.update({ toolKind: "surface" });
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(splits(store.getSnapshot())).toMatchObject([{ tool: xz, faces: [end] }]);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("asks for the preview again after the engine did not answer", async () => {
    const { model, store, engine } = setup({ crash: new Set(["model.sync"]) });
    store.commit(twoBodies());
    const command = new SplitCommand(commandKind(hostOf(model, { step: (n) => `Fläche teilen${n}` })), "faces");
    command.begin({ ...defaultDraft([end]), surface: xz });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(command.getState().failure).toMatchObject({ kind: "engine" });
    const before = engine.sent.filter((t) => t === "model.sync").length;
    command.engineReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.sent.filter((t) => t === "model.sync").length).toBeGreaterThan(before);
    command.cancel();
  });

  it("shows the engine's refusal and commits nothing", async () => {
    const { model, store } = setup({ stepProblem: (s) => (s.type === "splitFace" ? { code: "split_misses", message: "misses (test)" } : null) });
    store.commit(twoBodies());
    const command = new SplitCommand(commandKind(hostOf(model, { step: (n) => `Fläche teilen${n}` })), "faces");
    command.begin({ ...defaultDraft([end]), surface: xz });
    await command.confirm();
    expect(command.getState()).toMatchObject({ phase: "dialog", confirming: false, failure: { kind: "rejected", problem: { code: "split_misses" } } });
    expect(splits(store.getSnapshot())).toHaveLength(0);
    command.cancel();
  });
});

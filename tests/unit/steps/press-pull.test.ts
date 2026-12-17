// The command "Drücken/Ziehen": where a click or a selection goes (a sketch area to the extrusion, a fillet face to its fillet step,
// a corner face of a fillet too, any other face to an offset face step with the tool "pressPull"), the start value of 10 mm, one undo step per OK,
// nothing changed by Esc, a 0 that makes no step, the default names, the drag arrow, and its tool in the toolbar. The stand-in engine answers here;
// tests/unit/engine/press-pull-engine.test.ts drives the same command against the real engine.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BodyFaceRef, FilletFeature, HalfCubeDocument, OffsetFaceFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import type { FaceBody } from "../../../app/src/screens/main/profile-bridge.ts";
import { takeFilletEditRequest } from "../../../app/src/steps/fillet/describe.ts";
import { offsetFaceFeature, withOffsetFace } from "../../../app/src/steps/offsetFace/feature.ts";
import { hostOf, nextPressPullNumber } from "../../../app/src/steps/offsetFace/start.ts";
import { PressPullCommand } from "../../../app/src/steps/press-pull/command.ts";
import { seedOfSelection, targetOfPick, type FacePlane } from "../../../app/src/steps/press-pull/target.ts";
import { isPressPullUi, type PressPullStepUi } from "../../../app/src/steps/press-pull/tool.ts";
import type { FaceLookup, StepCommandUi } from "../../../app/src/steps/ui-types.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { setup, undoDepth } from "../commands/helpers.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const top: BodyFaceRef = { body: "b1", face: "f2:end" };
const side: BodyFaceRef = { body: "b1", face: "f2:side:l2" };
const topPlane: FacePlane = { point: { x: 30, y: 20, z: 10 }, normal: { x: 0, y: 0, z: 1 } };

/** The box b1 with a fillet step f11 after it: one set of the vertical edge at the first corner, one of two top edges (a corner face where they meet). */
function filletDocument(): HalfCubeDocument {
  const doc = faceJoinDocument();
  const fillet: FilletFeature = {
    id: "f11",
    type: "fillet",
    name: "Abrunden1",
    component: "root",
    sets: [
      { edges: [{ body: "b1", edge: "f2:lateral:p1" }], radius: mmQ(2) },
      { edges: [{ body: "b1", edge: "f2:end:l1" }, { body: "b1", edge: "f2:end:l4" }], radius: mmQ(2) },
    ],
  };
  return { ...doc, timeline: [...doc.timeline, fillet] };
}

/** The faces the view shows of b1 after that fillet (by index), and a preview body b2 whose faces have no stored name. */
const shown: FaceBody[] = [
  {
    id: "b1",
    preview: false,
    faces: [
      { name: "f2:end", plane: topPlane },
      { name: "f2:side:l2", plane: { point: { x: 60, y: 20, z: 5 }, normal: { x: 1, y: 0, z: 0 } } },
      { name: "f11:fillet:f2:lateral:p1" },
      { name: "f11:corner:f2:end:p1" },
      { name: "f4:lateral:c1" },
    ],
  },
  { id: "b2", preview: false, faces: [{ name: "f5:end", plane: topPlane }] },
  { id: "b3", preview: true, faces: [{ name: "f9:end" }] },
];

/** The window's lookup over `shown`: a face of a preview body has no name a step could store. */
const lookupFace: FaceLookup = (bodyId, faceId) => {
  const face = shown.find((b) => b.id === bodyId && !b.preview)?.faces[faceId];
  return face ? { name: face.name, ...(face.plane ? { plane: face.plane } : {}) } : undefined;
};
const face = (bodyId: string, faceId: number): EntityRef => ({ kind: "face", bodyId, faceId });
const area: Extract<EntityRef, { kind: "profile" }> = { kind: "profile", sketchId: "f1", regionId: "l1,l2,l3,l4" };

afterEach(() => {
  // A test that asked for a fillet step leaves no request behind for the next one.
  takeFilletEditRequest();
});

describe("where a click goes", () => {
  const doc = filletDocument();

  it("a sketch area to the extrusion, an edge or a plane nowhere", () => {
    expect(targetOfPick(doc, shown, area, lookupFace)).toEqual({ kind: "area", area });
    expect(targetOfPick(doc, shown, { kind: "edge", bodyId: "b1", edgeId: 0 }, lookupFace)).toEqual({ kind: "none" });
    expect(targetOfPick(doc, shown, { kind: "plane", plane: "xy" }, lookupFace)).toEqual({ kind: "none" });
  });

  it("a face a fillet step made to that step with its set, a corner face to the step without one", () => {
    expect(targetOfPick(doc, shown, face("b1", 2), lookupFace)).toEqual({ kind: "fillet", fillet: { featureId: "f11", set: 0, edge: "f2:lateral:p1", corner: null }, corner: false });
    expect(targetOfPick(doc, shown, face("b1", 3), lookupFace)).toEqual({ kind: "fillet", fillet: { featureId: "f11", set: null, edge: null, corner: "f2:end:p1" }, corner: true });
  });

  it("any other face to an offset with its plane (none for a curved face), a preview face to a hint", () => {
    expect(targetOfPick(doc, shown, face("b1", 0), lookupFace)).toEqual({ kind: "face", chosen: { face: top, plane: topPlane } });
    expect(targetOfPick(doc, shown, face("b1", 4), lookupFace)).toEqual({ kind: "face", chosen: { face: { body: "b1", face: "f4:lateral:c1" }, plane: null } });
    expect(targetOfPick(doc, shown, face("b3", 0), lookupFace)).toEqual({ kind: "notNamed" });
    // Without a fillet step in the document a face with such a name is an ordinary face.
    expect(targetOfPick(faceJoinDocument(), shown, face("b1", 2), lookupFace)).toMatchObject({ kind: "face" });
  });

  it("a selection: faces win, one fillet face opens its step, several faces go into the dialog (of the first face's body)", () => {
    expect(seedOfSelection(doc, shown, [face("b1", 2)], lookupFace)).toMatchObject({ kind: "fillet", fillet: { featureId: "f11", set: 0 } });
    expect(seedOfSelection(doc, shown, [face("b1", 0), face("b1", 2), face("b2", 0), face("b1", 0)], lookupFace)).toEqual({
      kind: "faces",
      chosen: [
        { face: top, plane: topPlane },
        { face: { body: "b1", face: "f11:fillet:f2:lateral:p1" }, plane: null },
      ],
    });
    expect(seedOfSelection(doc, shown, [area, face("b1", 1)], lookupFace)).toMatchObject({ kind: "faces", chosen: [{ face: side }] });
    expect(seedOfSelection(doc, shown, [area], lookupFace)).toEqual({ kind: "extrude" });
    expect(seedOfSelection(doc, shown, [{ kind: "sketch", sketchId: "f1", entityId: 0 }], lookupFace)).toEqual({ kind: "extrude" });
    expect(seedOfSelection(doc, shown, [], lookupFace)).toEqual({ kind: "pick" });
    expect(seedOfSelection(doc, shown, [{ kind: "body", bodyId: "b1" }], lookupFace)).toEqual({ kind: "pick" });
    expect(seedOfSelection(doc, shown, [face("b3", 0)], lookupFace)).toEqual({ kind: "pick" });
  });
});

describe("the command", () => {
  function make(doc: HalfCubeDocument = faceJoinDocument()) {
    const s = setup();
    s.store.commit(doc);
    const host = hostOf(s.model, { step: (n) => `Drücken/Ziehen${n}` });
    const command = new PressPullCommand(host, { decimalComma: false, settings: () => s.store.getSnapshot().settings }, s.commands.workspace);
    return { ...s, command };
  }
  const steps = (s: ReturnType<typeof make>) => s.store.getSnapshot().timeline.filter((f): f is OffsetFaceFeature => f.type === "offsetFace");
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("waits for a click, then opens the dialog with 10 mm out of the material and commits ONE undo step: an offset face step written by Drücken/Ziehen", async () => {
    const s = make();
    const depth = undoDepth(s.store);
    expect(s.command.begin({ kind: "pick" })).toEqual({ kind: "pick" });
    expect(s.command.getState().phase).toBe("pick");
    // While it waits it holds the model: scripted commands answer busy, no other dialog opens.
    expect(s.commands.workspace.getState().dialog).toBe("pressPull");
    expect(s.command.pick({ kind: "none" })).toEqual({ kind: "ignored" });
    expect(s.command.pick({ kind: "face", chosen: { face: top, plane: topPlane } })).toEqual({ kind: "dialog" });
    expect(s.command.getState()).toMatchObject({ phase: "dialog", name: "Drücken/Ziehen1", faces: [top], form: { text: "10" }, arrow: topPlane, distanceMm: 10, invalid: null });
    await s.command.confirm();
    expect(s.command.getState().phase).toBe("idle");
    expect(steps(s)).toMatchObject([{ type: "offsetFace", name: "Drücken/Ziehen1", faces: [top], distance: mmQ(10), tool: "pressPull" }]);
    expect(undoDepth(s.store)).toBe(depth + 1);
    expect(s.commands.workspace.getState().dialog).toBeNull();
  });

  it("opens the dialog at once with faces selected before, takes more faces of the body, refuses another body", async () => {
    const s = make();
    expect(s.command.begin({ kind: "faces", chosen: [{ face: top, plane: null }] })).toEqual({ kind: "dialog" });
    expect(s.command.getState().arrow).toBeNull();
    expect(s.command.toggleFace({ face: { body: "b2", face: "f1:end" }, plane: null })).toBe("otherBody");
    expect(s.command.toggleFace({ face: side, plane: { point: { x: 60, y: 0, z: 5 }, normal: { x: 1, y: 0, z: 0 } } })).toBe("added");
    // The arrow stands on the first flat face that has a plane.
    expect(s.command.getState().arrow?.normal).toEqual({ x: 1, y: 0, z: 0 });
    expect(s.command.toggleFace({ face: top, plane: null })).toBe("removed");
    s.command.setText("-2");
    await s.command.confirm();
    expect(steps(s)).toMatchObject([{ faces: [side], distance: mmQ(-2), tool: "pressPull" }]);
  });

  it("hands a sketch area to the extrusion and lets go of the model first", () => {
    const s = make();
    s.command.begin({ kind: "pick" });
    expect(s.command.pick({ kind: "area", area })).toEqual({ kind: "extrude", area });
    expect(s.command.getState().phase).toBe("idle");
    expect(s.commands.workspace.getState().dialog).toBeNull();
    // Selected areas: the extrusion takes them from the selection itself; this command never claims the model for that.
    expect(s.command.begin({ kind: "extrude" })).toEqual({ kind: "extrude", area: null });
    expect(s.commands.workspace.getState().dialog).toBeNull();
    expect(steps(s)).toHaveLength(0);
  });

  it("hands a fillet face to its fillet step (with the set), also a corner face (without one), and writes no offset step", () => {
    const s = make(filletDocument());
    const before = s.store.getSnapshot();
    s.command.begin({ kind: "pick" });
    const fillet = { featureId: "f11", set: 0, edge: "f2:lateral:p1", corner: null };
    expect(s.command.pick({ kind: "fillet", fillet, corner: false })).toEqual({ kind: "fillet", featureId: "f11", corner: false });
    expect(s.command.getState().phase).toBe("idle");
    expect(s.commands.workspace.getState().dialog).toBeNull();
    expect(takeFilletEditRequest()).toEqual({ featureId: "f11", set: 0, edge: "f2:lateral:p1" });
    expect(s.command.begin({ kind: "fillet", fillet: { featureId: "f11", set: null, edge: null, corner: "f2:end:p1" }, corner: true })).toEqual({ kind: "fillet", featureId: "f11", corner: true });
    expect(takeFilletEditRequest()).toEqual({ featureId: "f11", set: null, edge: null });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a 0 typed by hand makes no step and the field says why; the arrow dragged back to 0 neither", async () => {
    const s = make();
    s.command.begin({ kind: "faces", chosen: [{ face: top, plane: topPlane }] });
    s.command.setText("0");
    expect(s.command.getState()).toMatchObject({ error: { kind: "parse", parse: { error: "zero" } }, distanceMm: null });
    await s.command.confirm();
    expect(s.command.getState().phase).toBe("dialog");
    s.command.dragHandle(0.0001);
    expect(s.command.getState()).toMatchObject({ form: { text: "0" }, error: { parse: { error: "zero" } } });
    s.command.dragHandle(-3.256);
    expect(s.command.getState()).toMatchObject({ form: { text: "-3.256" }, error: null, distanceMm: -3.256 });
    await s.command.confirm();
    expect(steps(s)).toMatchObject([{ distance: mmQ(-3.256), tool: "pressPull" }]);
  });

  it("Esc (cancel) leaves the document as it was: no step, no undo step, the model free again", () => {
    const s = make();
    const before = s.store.getSnapshot();
    const depth = undoDepth(s.store);
    s.command.begin({ kind: "faces", chosen: [{ face: top, plane: null }] });
    s.command.setText("5");
    s.command.cancel();
    expect(s.command.getState().phase).toBe("idle");
    expect(s.store.getSnapshot()).toBe(before);
    expect(undoDepth(s.store)).toBe(depth);
    s.command.begin({ kind: "pick" });
    s.command.cancel();
    expect(s.commands.workspace.getState().dialog).toBeNull();
  });

  it("does not start while another dialog holds the model", () => {
    const s = make();
    const release = s.commands.workspace.claimDialog("extrude")!;
    expect(s.command.begin({ kind: "pick" })).toEqual({ kind: "busy" });
    expect(s.command.begin({ kind: "faces", chosen: [{ face: top, plane: null }] })).toEqual({ kind: "busy" });
    expect(s.command.getState().phase).toBe("idle");
    release();
  });

  it("keeps a refused preview's problem and commits nothing until the values change", async () => {
    const s = setup({ stepProblem: (st) => (st.type === "offsetFace" && (st as OffsetFaceFeature).distance.value < -9 ? { code: "offset_face_through", message: "x", refs: ["b1"], values: { distance: -12, allowed: 9.99 } } : null) });
    s.store.commit(faceJoinDocument());
    const command = new PressPullCommand(hostOf(s.model, { step: (n) => `P${n}` }), { decimalComma: false, settings: () => s.store.getSnapshot().settings });
    command.begin({ kind: "faces", chosen: [{ face: top, plane: null }] });
    command.setText("-12");
    await settle();
    await command.confirm();
    expect(command.getState().failure).toMatchObject({ problem: { code: "offset_face_through" } });
    expect(s.store.getSnapshot().timeline.filter((f) => f.type === "offsetFace")).toHaveLength(0);
    command.setText("-5");
    await command.confirm();
    expect(s.store.getSnapshot().timeline.filter((f) => f.type === "offsetFace")).toMatchObject([{ distance: mmQ(-5), tool: "pressPull" }]);
  });

  it("numbers its default names over the steps it wrote, next to the steps of Fläche versetzen", () => {
    const doc = faceJoinDocument();
    expect(nextPressPullNumber(doc)).toBe(1);
    const offset = withOffsetFace(doc, offsetFaceFeature({ id: "f8", name: "Fläche versetzen1", faces: [top], distance: mmQ(1), tool: "offsetFace" }, { component: "root" }));
    expect(nextPressPullNumber(offset)).toBe(1);
    const pressed = withOffsetFace(offset, offsetFaceFeature({ id: "f9", name: "Drücken/Ziehen4", faces: [top], distance: mmQ(1), tool: "pressPull" }, { component: "root" }));
    expect(nextPressPullNumber(pressed)).toBe(5);
  });
});

describe("the tool", () => {
  function pressPull(over: Partial<PressPullStepUi> = {}): PressPullStepUi {
    return {
      type: "pressPull",
      active: false,
      isActive: () => false,
      unavailable: null,
      creating: false,
      start: vi.fn<() => void>(),
      startWith: vi.fn<(extrude: StepCommandUi | null) => void>(),
      edit: vi.fn<(featureId: string) => void>(),
      cancel: vi.fn<() => void>(),
      draft: null,
      editingId: null,
      editingName: null,
      overlay: null,
      ...over,
    };
  }
  const extrude: StepCommandUi = { ...pressPull(), type: "extrude" };
  const context = (list: StepCommandUi[]): ToolbarContext => ({
    t: german,
    engineReady: true,
    commands: { list, active: list.find((c) => c.active) ?? null },
    pickingPlane: false,
    onNewSketch: vi.fn<() => void>(),
    analysisMenuOpen: false,
    onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
  });

  it("is the first button of Ändern, repeatable, and starts the command with the extrusion's command", () => {
    const command = pressPull();
    const view = toolViews("body", context([extrude, command])).find((v) => v.id === "pressPull")!;
    expect(view).toMatchObject({ group: "modify", rank: 5, button: true, repeatable: true, glyph: "fnPushPull", label: "Drücken/Ziehen" });
    expect(view.state.unavailable).toBeUndefined();
    view.state.run?.({} as DOMRect);
    expect(command.startWith).toHaveBeenCalledWith(extrude);
  });

  it("says the command's reason and its running state; without the command it is not built", () => {
    const busy = toolViews("body", context([pressPull({ unavailable: german("steps.pressPull.noTarget"), active: true })])).find((v) => v.id === "pressPull")!;
    expect(busy.state).toMatchObject({ unavailable: german("steps.pressPull.noTarget"), active: true });
    const none = toolViews("body", context([])).find((v) => v.id === "pressPull")!;
    expect(none.state.unavailable).toBe("Kommt in einer späteren Version.");
    expect(isPressPullUi(extrude)).toBe(false);
    expect(isPressPullUi(pressPull())).toBe(true);
  });
});

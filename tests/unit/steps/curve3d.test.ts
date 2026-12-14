// The 3D curve on the app side: its values and the definition both ways, which field a click goes to and what it is there, the
// command as a state machine (one undo step at OK, nothing at Cancel, the dialog claim, the name that follows the kind), the fields and words of its
// dialog (three rows in every kind), the commands of the command interface, and the 3D curve as a link of a chain (sweep, pipe, loft).
import { describe, expect, it } from "vitest";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import type { Curve3dFeature, Curve3dSurfaceRef, Feature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { chainClick, chainRefClosed, curve3dLookup, entityOfChainRef, isChainRef, sameChainRef } from "../../../app/src/steps/common/chain-pick.ts";
import { loftClick } from "../../../app/src/steps/loft/loft-pick.ts";
import { Curve3dCommand } from "../../../app/src/steps/curve3d/command.ts";
import { CURVE3D_KINDS, definitionOf, draftOf, fieldsOf, START_DRAFT, targetOf, type Curve3dDraft } from "../../../app/src/steps/curve3d/draft.ts";
import { dialogFields } from "../../../app/src/steps/curve3d/fields.ts";
import { canConfirm, dialogMessage, failureNotice, failureReserve, lostReference, messageReserve, statusText } from "../../../app/src/steps/curve3d/messages.ts";
import { defaultCurveName } from "../../../app/src/steps/curve3d/names.ts";
import { pickedSource, surfaceOf, viewKindsOf } from "../../../app/src/steps/curve3d/pick.ts";
import { CURVE3D_READY } from "../../../app/src/steps/curve3d/ready.ts";
import type { PickFieldSpec } from "../../../app/src/ui/feature-dialog/index.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const xz: Curve3dSurfaceRef = { kind: "originPlane", plane: "xz" };
const yz: Curve3dSurfaceRef = { kind: "originPlane", plane: "yz" };
const top: Curve3dSurfaceRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
const line = (id: string): GeomRef => ({ kind: "sketchCurve", sketch: "f1", curve: id });
const edge = (name: string): GeomRef => ({ kind: "bodyEdge", edge: { body: "b1", edge: name } });
const corner = (name: string): GeomRef => ({ kind: "bodyVertex", vertex: { body: "b1", vertex: name } });
const origin: GeomRef = { kind: "originPoint" };

const settle = () => new Promise((r) => setTimeout(r, 0));
const names = { sketch: (i: number) => `Skizze${i}`, extrude: (i: number) => `Extrusion${i}`, body: (i: number) => `Körper${i}` };
const { t } = makeState("de");

function setup(options: FakeEngineOptions = {}, doc: HalfCubeDocument = faceJoinDocument()) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, doc, { names });
  const committed: string[] = [];
  const workspace = new CommandWorkspace(model.document);
  const command = new Curve3dCommand(model, { defaultName: (kind, n) => defaultCurveName(t, kind, n), onCommitted: (id) => committed.push(id) }, workspace);
  return { command, model, workspace, store: model.document, committed };
}
const curvesOf = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is Curve3dFeature => f.type === "curve3d");
const failing = (problem: Problem): FakeEngineOptions => ({ stepProblem: (s) => (s.type === "curve3d" ? problem : null) });
const step = (id: string, definition: Curve3dFeature["definition"], over: Partial<Curve3dFeature> = {}): Curve3dFeature => ({ id, type: "curve3d", name: "Kurve", component: "root", visible: true, definition, ...over });
/** The fixture with 3D curves after its last step. */
const withCurves = (...curves: Curve3dFeature[]): HalfCubeDocument => {
  const base = faceJoinDocument();
  return { ...base, timeline: [...base.timeline, ...curves] };
};

describe("the values", () => {
  it("give a definition only when every source of the kind is there, and the dialog opens with what is stored", () => {
    expect(definitionOf(START_DRAFT)).toBeNull();
    expect(definitionOf({ ...START_DRAFT, first: xz })).toBeNull();
    expect(definitionOf({ ...START_DRAFT, first: xz, second: top })).toEqual({ kind: "intersection", first: xz, second: top });
    const projection: Curve3dDraft = { ...START_DRAFT, kind: "projection", curves: [line("l1")], faces: [top], direction: "normal" };
    expect(definitionOf(projection)).toEqual({ kind: "projection", curves: [line("l1")], faces: [top], direction: "normal" });
    expect(definitionOf({ ...projection, faces: [] })).toBeNull();
    expect(definitionOf({ ...START_DRAFT, kind: "edges", edges: [edge("f2:end:l1")] })).toEqual({ kind: "edges", edges: [edge("f2:end:l1")] });
    // Two points make an open curve; a closed one needs three.
    const points: Curve3dDraft = { ...START_DRAFT, kind: "points", points: [origin, corner("f2:end:p2")] };
    expect(definitionOf(points)).toEqual({ kind: "points", points: [origin, corner("f2:end:p2")] });
    expect(definitionOf({ ...points, closed: true })).toBeNull();
    const closed: Curve3dDraft = { ...points, points: [...points.points, corner("f2:end:p3")], closed: true };
    expect(definitionOf(closed)).toEqual({ kind: "points", points: closed.points, closed: true });
    for (const draft of [projection, closed, { ...START_DRAFT, first: xz, second: top }]) expect(draftOf(definitionOf(draft)!)).toEqual(draft);
  });

  it("send the next click to the field that was aimed at, else to the first that needs a source, else to the last", () => {
    expect(targetOf(START_DRAFT, null)).toBe("first");
    expect(targetOf({ ...START_DRAFT, first: xz }, null)).toBe("second");
    expect(targetOf({ ...START_DRAFT, first: xz, second: top }, null)).toBe("second");
    expect(targetOf({ ...START_DRAFT, first: xz }, "first")).toBe("first");
    // A field of another kind is no aim.
    expect(targetOf({ ...START_DRAFT, kind: "projection" }, "first")).toBe("curves");
    expect(targetOf({ ...START_DRAFT, kind: "projection", curves: [line("l1")] }, null)).toBe("faces");
    expect(CURVE3D_KINDS.map((k) => fieldsOf(k))).toEqual([["first", "second"], ["curves", "faces"], ["edges"], ["points"]]);
  });
});

describe("what a click is in a field", () => {
  const doc = withCurves(step("f20", { kind: "intersection", first: xz, second: top }));
  const world = { bodies: [], timeline: doc.timeline };

  it("takes a plane of any kind or a whole body as a surface, and no sketch curve", () => {
    expect(surfaceOf({ kind: "plane", plane: "xz" }, world)).toEqual(xz);
    expect(surfaceOf({ kind: "body", bodyId: "b1" }, world)).toEqual({ kind: "body", body: "b1" });
    expect(surfaceOf({ kind: "construction", stepId: "f9:xy" }, world)).toEqual({ kind: "coordinateSystem", step: "f9", part: "xy" });
    // An axis of a coordinate system and a 3D curve are no surfaces.
    expect(surfaceOf({ kind: "construction", stepId: "f9:z" }, world)).toBeNull();
    expect(surfaceOf({ kind: "construction", stepId: "f20" }, world)).toBeNull();
    expect(surfaceOf({ kind: "sketch", sketchId: "f1", entityId: 1 }, world)).toBeNull();
    // A face the shown model does not have is no surface.
    expect(surfaceOf({ kind: "face", bodyId: "b1", faceId: 0 }, world)).toBeNull();
  });

  it("sends a sketch curve to the curves of a projection, whichever of its fields is aimed at", () => {
    const ref = { kind: "sketch", sketchId: "f1", entityId: 3 } as const;
    expect(pickedSource(ref, "faces", world)).toEqual({ field: "curves", source: line("l3") });
    expect(pickedSource(ref, "curves", world)).toEqual({ field: "curves", source: line("l3") });
    expect(pickedSource({ kind: "plane", plane: "xy" }, "faces", world)).toBeNull();
  });

  it("takes a sketch curve and an earlier 3D curve as links of an edge chain, and a point as a point", () => {
    expect(pickedSource({ kind: "sketch", sketchId: "f1", entityId: 2 }, "edges", world)).toEqual({ field: "edges", source: line("l2") });
    expect(pickedSource({ kind: "construction", stepId: "f20" }, "edges", world)).toEqual({ field: "edges", source: { kind: "curve3d", step: "f20" } });
    expect(pickedSource({ kind: "construction", stepId: "origin:point" }, "points", world)).toEqual({ field: "points", source: origin });
    expect(pickedSource({ kind: "plane", plane: "xy" }, "points", world)).toBeNull();
  });

  it("offers what each field can take", () => {
    expect(viewKindsOf("first")).toEqual(["face", "plane", "construction"]);
    expect(viewKindsOf("faces")).toEqual(["sketch", "face"]);
    expect(viewKindsOf("edges")).toEqual(["edge", "sketch", "construction"]);
    expect(viewKindsOf("points")).toEqual(expect.arrayContaining(["vertex", "construction", "sketchPoint"]));
  });
});

describe("the command", () => {
  it("makes one undo step at OK, with the name of its kind", async () => {
    const { command, store, committed } = setup();
    const before = undoDepth(store);
    command.begin();
    expect(command.getState().name).toBe("Schnittkurve1");
    command.pick("first", xz);
    expect(command.feature()).toBeNull();
    expect(canConfirm(command.getState())).toBe(false);
    command.pick("second", top);
    await settle();
    expect(command.getState().view.step?.state).toBe("ok");
    expect(statusText(t, command.getState())).toBe("Schnittkurve1 (Vorschau) · OK legt sie an · Esc bricht ab");
    expect(await command.confirm()).toBe(true);
    expect(curvesOf(store.getSnapshot())).toEqual([expect.objectContaining({ name: "Schnittkurve1", visible: true, component: "root", definition: { kind: "intersection", first: xz, second: top } })]);
    expect(undoDepth(store)).toBe(before + 1);
    expect(committed).toEqual([curvesOf(store.getSnapshot())[0]!.id]);
    expect(command.active).toBe(false);
  });

  it("changes nothing at Cancel and gives the dialog claim back", () => {
    const { command, workspace, store } = setup();
    const doc = store.getSnapshot();
    command.begin();
    expect(workspace.getState().dialog).toBe("curve3d");
    expect(statusText(t, command.getState())).toBe("Art wählen und die Quellen anklicken");
    command.pick("first", xz);
    command.cancel();
    expect(store.getSnapshot()).toBe(doc);
    expect(workspace.getState().dialog).toBeNull();
  });

  it("gives a new step the name of the kind it is switched to, and keeps the sources of every kind while the dialog is open", () => {
    const { command } = setup();
    command.begin();
    command.pick("first", xz);
    command.setKind("projection");
    expect(command.getState().name).toBe("Projektion1");
    command.pick("curves", line("l1"));
    command.setKind("points");
    expect(command.getState().name).toBe("Raumkurve1");
    command.setKind("intersection");
    expect(command.getState().draft).toMatchObject({ first: xz, curves: [line("l1")] });
  });

  it("takes a list in the order of the clicks, takes out what is clicked again, and empties a surface clicked again", () => {
    const { command } = setup();
    command.begin("edges");
    command.pick("edges", edge("f2:end:l2"));
    command.pick("edges", edge("f2:end:l1"));
    command.pick("edges", edge("f2:end:l3"));
    command.pick("edges", edge("f2:end:l1"));
    expect(command.getState().draft.edges).toEqual([edge("f2:end:l2"), edge("f2:end:l3")]);
    command.setKind("intersection");
    command.pick("first", xz);
    command.pick("second", top);
    command.pick("first", xz);
    expect(command.getState().draft.first).toBeUndefined();
    expect(command.getState().aimed).toBe("first");
    command.clear("second");
    expect(command.getState().draft.second).toBeUndefined();
  });

  it("edits a step in place and keeps its name, its eye and its place", async () => {
    const curve = step("f90", { kind: "intersection", first: xz, second: top }, { name: "Grat", visible: false });
    const doc = withCurves(curve);
    const { command, store } = setup({}, doc);
    command.edit("f90");
    expect(command.getState()).toMatchObject({ mode: "edit", name: "Grat" });
    command.setKind("points");
    // An existing step keeps its name whatever its kind becomes.
    expect(command.getState().name).toBe("Grat");
    command.pick("points", origin);
    command.pick("points", corner("f2:end:p3"));
    command.pick("points", corner("f2:end:p2"));
    command.setClosed(true);
    await settle();
    expect(await command.confirm()).toBe(true);
    expect(store.getSnapshot().timeline.at(-1)).toEqual({ ...curve, definition: { kind: "points", points: [origin, corner("f2:end:p3"), corner("f2:end:p2")], closed: true } });
    expect(() => command.edit("f1")).toThrow('no 3D curve "f1"');
  });

  it("does not offer OK for two planes, which meet in a straight line", async () => {
    const { command } = setup();
    command.begin();
    command.pick("first", xz);
    command.pick("second", yz);
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(dialogMessage(t, command.getState())).toEqual({ text: t("steps.curve3d.twoPlanes"), problem: true });
  });

  it("does not commit what the engine refuses, and OK is off until the values change", async () => {
    const problem: Problem = { code: "curve3d_empty", reason: "surfaces_miss", message: "3D curve f9: the two surfaces do not meet." };
    const { command, store } = setup(failing(problem));
    const doc = store.getSnapshot();
    command.begin();
    command.pick("first", xz);
    command.pick("second", top);
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure).toEqual({ kind: "rejected", problem });
    expect(failureNotice(t, command.getState(), doc, true)).toMatchObject({ headline: "3D-Kurve nicht angelegt", code: "HC-CURVE3D-CURVE3D_EMPTY", reason: expect.stringContaining("schneiden sich nicht") });
    expect(store.getSnapshot()).toBe(doc);
  });

  it("does not ask the engine about a source that only a later step makes", async () => {
    const base = faceJoinDocument();
    // The sketch is a later step than the 3D curve.
    const curve = step("f90", { kind: "points", points: [origin, { kind: "originPoint" }] });
    const { command, store } = setup({}, { ...base, timeline: [curve, ...base.timeline] });
    command.edit("f90");
    command.setKind("edges");
    command.pick("edges", line("l1"));
    expect(command.getState().view.invalid).not.toBeNull();
    expect(dialogMessage(t, command.getState())).toMatchObject({ problem: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot().timeline[0]).toBe(curve);
  });
});

describe("the dialog", () => {
  const doc = faceJoinDocument();

  it("keeps the kind and three rows in every kind, the lit one taking the next click", () => {
    const { command } = setup();
    command.begin();
    const fields = () => dialogFields(t, command.getState(), doc, command);
    const shown = () => fields().map((f) => [f.id, f.hidden === true]);
    expect(shown()).toEqual([["kind", false], ["first", false], ["second", false], ["row3", true]]);
    const lit = () => fields().flatMap((f) => (f.type === "pick" && f.active ? [f.id] : []));
    expect(lit()).toEqual(["first"]);
    // While nothing is chosen the second face says "Noch keine".
    expect((fields()[2] as PickFieldSpec).emptyText).toBe("Noch keine");
    command.pick("first", xz);
    expect(lit()).toEqual(["second"]);
    expect((fields()[1] as PickFieldSpec).chosen).toEqual(["Vorne (XZ)"]);
    command.setKind("projection");
    expect(shown()).toEqual([["kind", false], ["curves", false], ["faces", false], ["direction", false]]);
    command.setKind("edges");
    expect(shown()).toEqual([["kind", false], ["edges", false], ["row2", true], ["row3", true]]);
    expect((fields()[1] as PickFieldSpec).emptyText).toBe("Keine Kante gewählt");
    command.setKind("points");
    expect(shown()).toEqual([["kind", false], ["points", false], ["closed", false], ["row3", true]]);
    expect(fields().find((f) => f.id === "closed")).toMatchObject({ type: "check", text: "Geschlossen", checked: false });
  });

  it("names a chosen 3D curve by its step", () => {
    const { command } = setup({}, withCurves(step("f20", { kind: "intersection", first: xz, second: top }, { name: "Schnittkurve1" })));
    command.begin("edges");
    command.pick("edges", { kind: "curve3d", step: "f20" });
    const field = dialogFields(t, command.getState(), withCurves(step("f20", { kind: "intersection", first: xz, second: top }, { name: "Schnittkurve1" })), command)[1] as PickFieldSpec;
    expect(field.chosen).toEqual(["Schnittkurve1"]);
  });

  it("reserves every message it can show, and no placeholder is left open", () => {
    for (const language of ["de", "en"] as const) {
      const words = makeState(language).t;
      const reserve = messageReserve(words);
      for (const text of [...reserve, ...failureReserve(words).map((r) => r.headline)]) expect(text).not.toMatch(/\{\w+\}/);
      const { command } = setup();
      command.begin();
      for (const kind of CURVE3D_KINDS) {
        command.setKind(kind);
        expect(reserve).toContain(dialogMessage(words, command.getState()).text);
      }
      // Four messages, one per kind.
      expect(reserve.slice(0, 4)).toHaveLength(4);
    }
    expect(dialogMessage(t, { ...setup().command.getState(), phase: "dialog", draft: { ...START_DRAFT, kind: "edges" } }).text).toBe(
      "Kanten der Reihe nach anklicken: jede muss an einem Ende an die nächste anschließen. Sie werden zu einer Kurve.",
    );
  });

  it("says at the field which source is lost or in pieces, and at no other; Neu wählen empties it and aims at it", async () => {
    for (const [code, kind] of [["reference_lost", "lost"], ["reference_ambiguous", "ambiguous"]] as const) {
      const { command } = setup(failing({ code, message: "gone", reference: { step: "f9", field: "definition.second.face" } } as Problem));
      command.begin();
      command.pick("first", xz);
      command.pick("second", top);
      await settle();
      const at = fieldsOf("intersection").map((f) => lostReference(t, command.getState(), f, doc));
      expect(at.map((l) => l?.kind ?? null)).toEqual([null, kind]);
      expect(messageReserve(t)).toContain(at[1]!.text);
      const field = dialogFields(t, command.getState(), doc, command).find((f) => f.id === "second") as PickFieldSpec;
      field.lost!.onRepick();
      expect(command.getState()).toMatchObject({ aimed: "second" });
      expect(command.getState().draft.second).toBeUndefined();
    }
  });

  it("keeps the input when the engine does not answer", async () => {
    const { command } = setup({ crash: new Set(["model.sync"]) });
    command.begin();
    command.pick("first", xz);
    command.pick("second", top);
    await settle();
    expect(failureNotice(t, command.getState(), doc, true)).toMatchObject({ code: "HC-CURVE3D-ENGINE" });
    expect(command.getState().draft).toMatchObject({ first: xz, second: top });
  });
});

describe("the commands of the command interface", () => {
  const make = (options: FakeEngineOptions = {}, doc = faceJoinDocument()) => {
    const model = new HalfCubeModelImpl(fakeEngine(options).link, doc, { names });
    return { commands: model.commands, store: model.document };
  };

  it("is switched on as shipped", () => {
    expect(CURVE3D_READY).toBe(true);
  });

  it("create every kind and edit one, each as one undo step", async () => {
    const { commands, store } = make();
    const before = undoDepth(store);
    const { feature } = okResult<{ feature: string }>(await commands.run("curve3d.create", { kind: "intersection", first: { kind: "body", body: "b1" }, second: xz }));
    expect(curvesOf(store.getSnapshot())).toEqual([expect.objectContaining({ id: feature, name: "Schnittkurve1", definition: { kind: "intersection", first: { kind: "body", body: "b1" }, second: xz } })]);
    okResult(await commands.run("curve3d.create", { kind: "projection", curves: [line("l1")], faces: [top], direction: "normal" }));
    okResult(await commands.run("curve3d.create", { kind: "edges", edges: [edge("f2:end:l1"), edge("f2:end:l2")] }));
    okResult(await commands.run("curve3d.create", { kind: "points", points: [origin, corner("f2:end:p2"), corner("f2:end:p3")], closed: true, name: "Bogen" }));
    expect(curvesOf(store.getSnapshot()).map((c) => [c.name, c.definition.kind])).toEqual([
      ["Schnittkurve1", "intersection"],
      ["Projektion2", "projection"],
      ["Kantenkurve3", "edges"],
      ["Bogen", "points"],
    ]);
    expect(undoDepth(store)).toBe(before + 4);
    okResult(await commands.run("curve3d.edit", { feature, second: top }));
    expect(curvesOf(store.getSnapshot())[0]!.definition).toEqual({ kind: "intersection", first: { kind: "body", body: "b1" }, second: top });
    expect(undoDepth(store)).toBe(before + 5);
  });

  it("refuse what is missing, what belongs to another kind and what can never give a curve, and change nothing", async () => {
    const { commands, store } = make();
    const doc = store.getSnapshot();
    for (const [params, path] of [
      [{ kind: "intersection", first: xz }, "second"],
      [{ kind: "intersection", first: xz, second: yz }, "second"],
      [{ kind: "intersection", first: xz, second: top, edges: [edge("f2:end:l1")] }, "edges"],
      [{ kind: "projection", curves: [edge("f2:end:l1")], faces: [top] }, "curves[0]"],
      [{ kind: "projection", curves: [line("l1")], faces: [xz] }, "faces[0]"],
      [{ kind: "points", points: [origin, corner("f2:end:p2")], closed: true }, "points"],
    ] as const) {
      const answer = await commands.run("curve3d.create", params);
      expect(answer).toMatchObject({ ok: false, error: { code: "invalid_params" } });
      expect(JSON.stringify(answer)).toContain(`"${path}"`);
    }
    expect(store.getSnapshot()).toBe(doc);
  });

  it("refuse what the engine refuses", async () => {
    const { commands, store } = make(failing({ code: "curve3d_empty", reason: "projection_misses", message: "misses" }));
    const doc = store.getSnapshot();
    expect(await commands.run("curve3d.create", { kind: "projection", curves: [line("l1")], faces: [top] })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(doc);
  });
});

describe("a 3D curve as a link of a chain", () => {
  const timeline: Feature[] = withCurves(step("f20", { kind: "intersection", first: xz, second: top }), step("f21", { kind: "points", points: [origin, corner("a"), corner("b")], closed: true })).timeline;
  const statuses: StepStatus[] = [
    { featureId: "f20", state: "ok", cached: false, ms: 0, curve: { pieces: [], closed: false, length: 10 } } as unknown as StepStatus,
    { featureId: "f21", state: "warning", cached: false, ms: 0, curve: { pieces: [], closed: true, length: 10 } } as unknown as StepStatus,
  ];
  const curves = curve3dLookup(statuses);
  const world = { bodies: [], timeline, curves };
  const f20 = { kind: "curve3d", step: "f20" } as const;

  it("is taken whole where the step offers 3D curves, and nowhere else", () => {
    expect(chainClick({ kind: "construction", stepId: "f20" }, world, [])).toEqual({ chain: [f20], change: "added" });
    expect(chainClick({ kind: "construction", stepId: "f20" }, { bodies: [], timeline }, [])).toEqual({ refusal: "notUsable" });
    // A curve that did not build, and a construction that is no curve, are no links.
    expect(chainClick({ kind: "construction", stepId: "f9:xy" }, world, [])).toEqual({ refusal: "notUsable" });
    expect(curve3dLookup([{ featureId: "f20", state: "error", cached: false, ms: 0 }])("f20")).toBeUndefined();
  });

  it("is a closed chain on its own when the curve is closed, and leaves the chain when clicked again", () => {
    expect(chainRefClosed({ kind: "curve3d", step: "f21" }, world)).toBe(true);
    expect(chainClick({ kind: "construction", stepId: "f21" }, world, [line("l1") as never])).toEqual({ refusal: "closedWithOthers" });
    expect(chainClick({ kind: "construction", stepId: "f20" }, world, [f20])).toEqual({ chain: [], change: "removed" });
    expect(sameChainRef(f20, { kind: "curve3d", step: "f20" })).toBe(true);
    expect(sameChainRef(f20, { kind: "curve3d", step: "f21" })).toBe(false);
    expect(isChainRef(f20)).toBe(true);
    expect(entityOfChainRef(f20, [])).toEqual({ kind: "construction", stepId: "f20" });
  });

  it("is a guide of a loft, never an end point", () => {
    const loftWorld = { ...world, stepType: (id: string) => timeline.find((f) => f.id === id)?.type };
    expect(loftClick({ kind: "construction", stepId: "f20" }, null, loftWorld, [], "rails")).toEqual({ kind: "guide", ref: { kind: "construction", stepId: "f20" } });
    expect(loftClick({ kind: "construction", stepId: "f20" }, null, loftWorld, [], "none")).toEqual({ kind: "refused", why: "noGuide" });
  });
});

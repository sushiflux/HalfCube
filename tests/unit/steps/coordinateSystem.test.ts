// The coordinate system on the app side: its values and the definition both ways, which field a click goes to and what it is there, the command as a
// state machine (one undo step at OK, nothing at Cancel, the dialog claim), the fields and words of its dialog, the commands of the command
// interface, and the switch that keeps a new one from being made.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import type { CoordinateSystemFeature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { CoordinateSystemCommand } from "../../../app/src/steps/coordinateSystem/command.ts";
import { definitionOf, draftOf, fieldsOf, START_DRAFT, targetOf, wantOf, type CoordinateSystemDraft } from "../../../app/src/steps/coordinateSystem/draft.ts";
import { dialogFields } from "../../../app/src/steps/coordinateSystem/fields.ts";
import { canConfirm, dialogMessage, failureNotice, failureReserve, lostReference, messageReserve } from "../../../app/src/steps/coordinateSystem/messages.ts";
import { pickedRef, viewKindsOf } from "../../../app/src/steps/coordinateSystem/pick.ts";
import { COORDINATE_SYSTEM_READY } from "../../../app/src/steps/coordinateSystem/ready.ts";
import type { PickFieldSpec } from "../../../app/src/ui/feature-dialog/index.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const origin: GeomRef = { kind: "originPoint" };
const x: GeomRef = { kind: "originAxis", axis: "x" };
const y: GeomRef = { kind: "originAxis", axis: "y" };
const corner = (name: string): GeomRef => ({ kind: "bodyVertex", vertex: { body: "b1", vertex: name } });

const full: CoordinateSystemDraft = { ...START_DRAFT, refs: { origin, xAxis: x, secondAxis: y } };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(options: FakeEngineOptions = {}, doc: HalfCubeDocument = faceJoinDocument()) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const committed: string[] = [];
  const workspace = new CommandWorkspace(model.document);
  const command = new CoordinateSystemCommand(model, { defaultName: (n) => `Koordinatensystem${n}`, onCommitted: (id) => committed.push(id) }, workspace);
  return { command, model, workspace, store: model.document, committed };
}
const systemsOf = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is CoordinateSystemFeature => f.type === "coordinateSystem");
const failing = (problem: Problem): FakeEngineOptions => ({ stepProblem: (s) => (s.type === "coordinateSystem" ? problem : null) });

describe("the values", () => {
  it("give a definition only when every reference of the way is chosen, and the dialog opens with what is stored", () => {
    expect(definitionOf(START_DRAFT)).toBeNull();
    expect(definitionOf({ ...full, refs: { origin, xAxis: x } })).toBeNull();
    expect(definitionOf(full)).toEqual({ kind: "axes", origin, xAxis: x, second: "y", secondAxis: y });
    const turned: CoordinateSystemDraft = { ...full, second: "z", flipX: true, flipSecond: true };
    expect(definitionOf(turned)).toEqual({ kind: "axes", origin, xAxis: x, second: "z", secondAxis: y, flipX: true, flipSecond: true });
    expect(draftOf(definitionOf(turned)!)).toEqual(turned);
    const points: CoordinateSystemDraft = { ...START_DRAFT, way: "threePoints", refs: { origin, xPoint: corner("f2:end:p1"), planePoint: corner("f2:end:p2") } };
    expect(definitionOf(points)).toEqual({ kind: "threePoints", origin, xPoint: corner("f2:end:p1"), planePoint: corner("f2:end:p2") });
    expect(draftOf(definitionOf(points)!)).toEqual(points);
  });

  it("send the next click to the field that was aimed at, else to the first empty one, else to the last", () => {
    expect(targetOf(START_DRAFT, null)).toBe("origin");
    expect(targetOf({ ...START_DRAFT, refs: { origin } }, null)).toBe("xAxis");
    expect(targetOf(full, null)).toBe("secondAxis");
    expect(targetOf(full, "origin")).toBe("origin");
    // A field of the other way is no aim.
    expect(targetOf({ ...full, way: "threePoints" }, "xAxis")).toBe("xPoint");
    expect(fieldsOf("threePoints").map(wantOf)).toEqual(["point", "point", "point"]);
    expect(fieldsOf("axes").map(wantOf)).toEqual(["point", "axis", "axis"]);
  });
});

describe("what a click is in a field", () => {
  const world = { bodies: [], timeline: faceJoinDocument().timeline };

  it("takes the origin, the origin axes and the parts of a coordinate system where they fit", () => {
    const at = (stepId: string, want: "axis" | "point") => pickedRef({ kind: "construction", stepId }, want, world);
    expect(at("origin:point", "point")).toEqual(origin);
    expect(at("origin:x", "axis")).toEqual(x);
    expect(at("origin:x", "point")).toBeNull();
    expect(at("f9:origin", "point")).toEqual({ kind: "coordinateSystem", step: "f9", part: "origin" });
    expect(at("f9:z", "axis")).toEqual({ kind: "coordinateSystem", step: "f9", part: "z" });
    expect(at("f9:z", "point")).toBeNull();
    expect(at("f9:xy", "axis")).toBeNull();
  });

  it("takes a sketch line as an axis and a sketch point as a point, and no plane or body", () => {
    const sketch = world.timeline.find((f) => f.type === "sketch");
    if (sketch?.type !== "sketch") throw new Error("the fixture has a sketch");
    const line = sketch.sketch.lines[0]!.id;
    expect(pickedRef({ kind: "sketch", sketchId: sketch.id, entityId: Number(line.slice(1)) }, "axis", world)).toEqual({ kind: "sketchCurve", sketch: sketch.id, curve: line });
    expect(pickedRef({ kind: "sketchPoint", sketchId: sketch.id, pointId: "p1" }, "point", world)).toEqual({ kind: "sketchPoint", sketch: sketch.id, point: "p1" });
    for (const want of ["axis", "point"] as const) {
      expect(pickedRef({ kind: "plane", plane: "xy" }, want, world)).toBeNull();
      expect(pickedRef({ kind: "body", bodyId: "b1" }, want, world)).toBeNull();
    }
  });

  it("offers corners for a point and not for an axis", () => {
    expect(viewKindsOf("point")).toEqual(expect.arrayContaining(["vertex", "construction", "sketchPoint"]));
    expect(viewKindsOf("axis")).toEqual(expect.arrayContaining(["edge", "construction", "sketch"]));
    expect(viewKindsOf("axis")).not.toContain("vertex");
  });
});

describe("the command", () => {
  it("makes one undo step at OK, with the next free name", async () => {
    const { command, store, committed } = setup();
    const before = undoDepth(store);
    command.begin();
    command.setRef("origin", origin);
    command.setRef("xAxis", x);
    expect(command.feature()).toBeNull();
    expect(canConfirm(command.getState())).toBe(false);
    command.setRef("secondAxis", y);
    await settle();
    expect(command.getState().view.step?.state).toBe("ok");
    expect(await command.confirm()).toBe(true);
    expect(systemsOf(store.getSnapshot())).toEqual([expect.objectContaining({ name: "Koordinatensystem1", visible: true, component: "root", definition: definitionOf(full) })]);
    expect(undoDepth(store)).toBe(before + 1);
    expect(committed).toEqual([systemsOf(store.getSnapshot())[0]!.id]);
    expect(command.active).toBe(false);
  });

  it("changes nothing at Cancel and gives the dialog claim back", () => {
    const { command, workspace, store } = setup();
    const doc = store.getSnapshot();
    command.begin();
    expect(workspace.getState().dialog).toBe("coordinateSystem");
    command.setRef("origin", origin);
    command.cancel();
    expect(store.getSnapshot()).toBe(doc);
    expect(workspace.getState().dialog).toBeNull();
  });

  it("edits a step in place and keeps its name, its eye and its place", async () => {
    const base = faceJoinDocument();
    const step: CoordinateSystemFeature = { id: "f90", type: "coordinateSystem", name: "Haltewinkel", component: "root", visible: false, definition: definitionOf(full)! };
    const doc: HalfCubeDocument = { ...base, timeline: [step, ...base.timeline] };
    const { command, store } = setup({}, doc);
    command.edit("f90");
    expect(command.getState()).toMatchObject({ mode: "edit", name: "Haltewinkel", draft: full });
    command.setSecond("z");
    command.setFlipX(true);
    expect(await command.confirm()).toBe(true);
    expect(store.getSnapshot().timeline[0]).toEqual({ ...step, definition: { ...step.definition, second: "z", flipX: true } });
    expect(() => command.edit("f1")).toThrow('no coordinate system "f1"');
    expect(command.active).toBe(false);
  });

  it("keeps the references of both ways while the dialog is open, and aims at a field that was emptied", () => {
    const { command } = setup();
    command.begin();
    command.setRef("origin", origin);
    command.setRef("xAxis", x);
    command.setWay("threePoints");
    expect(targetOf(command.getState().draft, command.getState().aimed)).toBe("xPoint");
    command.setWay("axes");
    expect(command.getState().draft.refs).toEqual({ origin, xAxis: x });
    command.setRef("secondAxis", y);
    command.setRef("origin", null);
    expect(command.getState().aimed).toBe("origin");
    command.activate("xAxis");
    command.setFlipX(true);
    expect(command.getState().aimed).toBe("xAxis");
  });

  it("does not commit what the engine refuses, and OK is off until the values change", async () => {
    const problem: Problem = { code: "datum_degenerate", message: "Coordinate system f9: its two axes are parallel.", values: { angle: 0.25 } };
    const { command, store } = setup(failing(problem));
    const doc = store.getSnapshot();
    command.begin();
    command.setRef("origin", origin);
    command.setRef("xAxis", x);
    command.setRef("secondAxis", x);
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure).toEqual({ kind: "rejected", problem });
    expect(store.getSnapshot()).toBe(doc);
  });

  it("does not ask the engine about a reference that only a later step makes", async () => {
    const base = faceJoinDocument();
    const step: CoordinateSystemFeature = { id: "f90", type: "coordinateSystem", name: "K", component: "root", visible: true, definition: definitionOf(full)! };
    const { command, store } = setup({}, { ...base, timeline: [step, ...base.timeline] });
    command.edit("f90");
    command.setRef("origin", corner("f2:end:p1"));
    expect(command.getState().view.invalid).not.toBeNull();
    expect(dialogMessage(makeState("de").t, command.getState())).toMatchObject({ problem: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot().timeline[0]).toBe(step);
  });
});

describe("the dialog", () => {
  const { t } = makeState("de");
  const doc = faceJoinDocument();

  it("has the fields of the way in use, the lit one taking the next click", () => {
    const { command } = setup();
    command.begin();
    const fields = () => dialogFields(t, command.getState(), doc, command);
    expect(fields().map((f) => f.id)).toEqual(["way", "origin", "xAxis", "flipX", "second", "secondAxis", "flipSecond"]);
    const lit = () => fields().flatMap((f) => (f.type === "pick" && f.active ? [f.id] : []));
    expect(lit()).toEqual(["origin"]);
    command.setRef("origin", origin);
    expect(lit()).toEqual(["xAxis"]);
    const label = () => (fields().find((f) => f.id === "secondAxis") as PickFieldSpec).label;
    expect(label()).toBe("Y-Achse");
    command.setSecond("z");
    expect(label()).toBe("Z-Achse");
    expect(fields().find((f) => f.id === "flipSecond")).toMatchObject({ text: "Z umkehren" });
    command.setWay("threePoints");
    expect(fields().map((f) => f.id)).toEqual(["way", "origin", "xPoint", "planePoint"]);
  });

  it("reserves every message it can show, and no placeholder is left open", () => {
    for (const language of ["de", "en"] as const) {
      const words = makeState(language).t;
      const reserve = messageReserve(words);
      for (const text of [...reserve, ...failureReserve(words).map((r) => r.headline)]) expect(text).not.toMatch(/\{\w+\}/);
      const { command } = setup();
      command.begin();
      for (const way of ["axes", "threePoints"] as const) {
        command.setWay(way);
        for (const field of fieldsOf(way)) {
          command.activate(field);
          expect(reserve).toContain(dialogMessage(words, command.getState()).text);
        }
      }
    }
  });

  it("says at the field which reference is lost or in pieces, and at no other", async () => {
    for (const [code, kind] of [["reference_lost", "lost"], ["reference_ambiguous", "ambiguous"]] as const) {
      const { command } = setup(failing({ code, message: "gone", reference: { step: "f9", field: "definition.xAxis" } } as Problem));
      command.begin();
      command.setRef("origin", origin);
      command.setRef("xAxis", { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l3" } });
      command.setRef("secondAxis", y);
      await settle();
      const at = fieldsOf("axes").map((f) => lostReference(t, command.getState(), f, doc));
      expect(at.map((l) => l?.kind ?? null)).toEqual([null, kind, null]);
      expect(messageReserve(t)).toContain(at[1]!.text);
      // "Neu wählen" empties the field and aims the next click at it.
      const field = dialogFields(t, command.getState(), doc, command).find((f) => f.id === "xAxis") as PickFieldSpec;
      field.lost!.onRepick();
      expect(command.getState()).toMatchObject({ aimed: "xAxis" });
      expect(command.getState().draft.refs.xAxis).toBeUndefined();
    }
  });

  it("says why the references give no coordinate system by the reason the engine names", async () => {
    const reason = async (values: Record<string, number>, why?: Problem["reason"]) => {
      const { command } = setup(failing({ code: "datum_degenerate", message: "engine words", values, ...(why ? { reason: why } : {}) }));
      command.begin();
      command.setRef("origin", origin);
      command.setRef("xAxis", x);
      command.setRef("secondAxis", x);
      await settle();
      return failureNotice(t, command.getState(), doc, true);
    };
    expect(await reason({ angle: 0.25, minimum: 1 }, "axes_nearly_parallel")).toMatchObject({
      headline: "Koordinatensystem nicht angelegt",
      code: "HC-COORDSYS-DATUM_DEGENERATE",
      reason: expect.stringContaining("0,25° dazwischen, mindestens 1° sind nötig"),
    });
    expect((await reason({ distance: 0 }, "points_coincide"))?.reason).toContain("Zwei der drei Punkte liegen an derselben Stelle");
    expect((await reason({ distance: 0 }, "points_collinear"))?.reason).toContain("Die drei Punkte liegen auf einer Linie");
    // No reason: the general sentence.
    expect((await reason({ distance: 0 }))?.reason).toBe(t("model.problem.datum_degenerate"));
  });

  it("keeps the input when the engine does not answer", async () => {
    const { command } = setup({ crash: new Set(["model.sync"]) });
    command.begin();
    command.setRef("origin", origin);
    command.setRef("xAxis", x);
    command.setRef("secondAxis", y);
    await settle();
    expect(failureNotice(t, command.getState(), doc, true)).toMatchObject({ code: "HC-COORDSYS-ENGINE" });
    expect(command.getState().draft.refs).toEqual(full.refs);
  });
});

describe("the switch for new coordinate systems", () => {
  afterEach(() => {
    vi.doUnmock("../../../app/src/steps/coordinateSystem/ready.ts");
    vi.resetModules();
  });

  it("is on as shipped: the tool is in the toolbar", async () => {
    expect(COORDINATE_SYSTEM_READY).toBe(true);
    const { default: tools } = await import("../../../app/src/screens/main/toolbar/coordinate-system.ts");
    expect(tools).toEqual([expect.objectContaining({ id: "coordinateSystem", group: "construct", button: false })]);
  });

  it("is off: no tool in the toolbar and no create command, while an existing one can be edited", async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/coordinateSystem/ready.ts", () => ({ COORDINATE_SYSTEM_READY: false }));
    const { default: tools } = await import("../../../app/src/screens/main/toolbar/coordinate-system.ts");
    expect(tools).toEqual([]);
    const { HalfCubeModelImpl: Model } = await import("../../../app/src/model/halfcube-model.ts");
    const base = faceJoinDocument();
    const step: CoordinateSystemFeature = { id: "f90", type: "coordinateSystem", name: "K", component: "root", visible: true, definition: definitionOf(full)! };
    const model = new Model(fakeEngine({}).link, { ...base, timeline: [...base.timeline, step] }, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    const store = model.document;
    const doc = store.getSnapshot();
    expect(await model.commands.run("coordinateSystem.create", { kind: "axes", origin, xAxis: x, secondAxis: y })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(store.getSnapshot()).toBe(doc);
    okResult(await model.commands.run("coordinateSystem.edit", { feature: "f90", flipX: true }));
    expect(systemsOf(store.getSnapshot())[0]!.definition).toEqual({ ...step.definition, flipX: true });
  });

  it("on, it shows one tool in the menu of the group", async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/coordinateSystem/ready.ts", () => ({ COORDINATE_SYSTEM_READY: true }));
    const { default: tools } = await import("../../../app/src/screens/main/toolbar/coordinate-system.ts");
    expect(tools).toEqual([expect.objectContaining({ id: "coordinateSystem", group: "construct", button: false, glyph: "fnCoordSystem" })]);
  });
});

describe("the commands of the command interface, switched on", () => {
  // The modules are loaded again with the switch on.
  let make: (options?: FakeEngineOptions) => { commands: HalfCubeModelImpl["commands"]; store: HalfCubeModelImpl["document"] };
  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/coordinateSystem/ready.ts", () => ({ COORDINATE_SYSTEM_READY: true }));
    const { HalfCubeModelImpl: Model } = await import("../../../app/src/model/halfcube-model.ts");
    make = (options = {}) => {
      const model = new Model(fakeEngine(options).link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
      return { commands: model.commands, store: model.document };
    };
  });
  afterEach(() => {
    vi.doUnmock("../../../app/src/steps/coordinateSystem/ready.ts");
    vi.resetModules();
  });

  it("create and edit both ways, each as one undo step", async () => {
    const { commands, store } = make();
    const before = undoDepth(store);
    const { feature } = okResult<{ feature: string }>(await commands.run("coordinateSystem.create", { kind: "axes", origin, xAxis: x, second: "z", secondAxis: y }));
    expect(systemsOf(store.getSnapshot())).toEqual([expect.objectContaining({ id: feature, definition: { kind: "axes", origin, xAxis: x, second: "z", secondAxis: y } })]);
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("coordinateSystem.edit", { feature, kind: "threePoints", xPoint: corner("f2:end:p1"), planePoint: corner("f2:end:p2") }));
    expect(systemsOf(store.getSnapshot())[0]!.definition).toEqual({ kind: "threePoints", origin, xPoint: corner("f2:end:p1"), planePoint: corner("f2:end:p2") });
    expect(undoDepth(store)).toBe(before + 2);
  });

  it("refuse what is missing, what belongs to the other way and what can never fit, and change nothing", async () => {
    const { commands, store } = make();
    const doc = store.getSnapshot();
    for (const [params, path] of [
      [{ kind: "axes", origin, xAxis: x }, "secondAxis"],
      [{ kind: "axes", origin, xAxis: x, secondAxis: y, xPoint: origin }, "xPoint"],
      [{ kind: "threePoints", origin, xPoint: origin, planePoint: origin, flipX: true }, "flipX"],
      [{ kind: "axes", origin: x, xAxis: x, secondAxis: y }, "origin"],
    ] as const) {
      const answer = await commands.run("coordinateSystem.create", params);
      expect(answer).toMatchObject({ ok: false, error: { code: "invalid_params" } });
      expect(JSON.stringify(answer)).toContain(`"${path}"`);
    }
    expect(store.getSnapshot()).toBe(doc);
  });

  it("refuse what the engine refuses", async () => {
    const { commands, store } = make(failing({ code: "datum_degenerate", message: "parallel", values: { angle: 0 } }));
    const doc = store.getSnapshot();
    expect(await commands.run("coordinateSystem.create", { kind: "axes", origin, xAxis: x, secondAxis: x })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(doc);
  });
});

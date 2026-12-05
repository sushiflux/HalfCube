// The coil step: its register entry, the dialog form and how it becomes a step, the document rules, the commands `coil.create` and
// `coil.edit`, and the dialog command. The plane is only a placement: the step makes or reads no sketch.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { CoilFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { withCoil } from "../../../app/src/steps/coil/coil-editor.ts";
import { failureText } from "../../../app/src/steps/coil/CoilDialog.tsx";
import { CoilCommand, type CoilModelApi } from "../../../app/src/steps/coil/coil-command.ts";
import { COIL_START, featureFromForm, fieldsOf, formFromFeature, readForm, startForm } from "../../../app/src/steps/coil/coil-form.ts";
import { coilContextOf, editCoilEditor, startCoilEditor } from "../../../app/src/steps/coil/coil-start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const settings = faceJoinDocument().settings;
const ctx = { settings, decimalComma: false };
const XY = { kind: "originPlane", plane: "xy" } as const;
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const deg = (value: number) => ({ value, unit: "deg" as const });

/** The step a new coil starts with, on the xy plane, read back from the form (what OK would commit). */
function started(overrides: Partial<ReturnType<typeof startForm>> = {}) {
  const form = { ...startForm(XY, settings, false), ...overrides };
  const reading = readForm(form, ctx);
  const base = {
    id: "f9",
    type: "coil",
    name: "Spirale9",
    component: "root",
    plane: XY,
    center: { x: 0, y: 0 },
    diameter: mmQ(10),
    coilType: "revolutionsHeight",
    revolutions: { value: 3 },
    height: mmQ(10),
    pitch: mmQ(3),
    angle: deg(0),
    section: "circular",
    sectionSize: mmQ(1),
    operation: "newBody",
    body: "b9",
  } as CoilFeature;
  // A form that does not read has no step (featureFromForm is only for a reading that is ok).
  return { form, reading, feature: reading.ok ? featureFromForm(base, form, reading) : base };
}

describe("the register", () => {
  it("has the coil in the menu of the group Erstellen, with its commands", () => {
    const d = descriptorOf("coil")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts the lengths at 10 mm, three turns and a wire of 1 mm, centred", () => {
    const { reading, feature } = started();
    expect(reading).toMatchObject({ ok: true, center: { x: 0, y: 0 }, problems: [] });
    expect(COIL_START).toEqual({ diameterMm: 10, heightMm: 10, revolutions: 3, sectionMm: 1 });
    expect(feature).toMatchObject({ coilType: "revolutionsHeight", diameter: mmQ(10), height: mmQ(10), sectionSize: mmQ(1), revolutions: { value: 3 } });
  });

  it("reads only the fields of the type", () => {
    expect(fieldsOf("revolutionsHeight")).toEqual(["diameter", "revolutions", "height", "angle", "sectionSize"]);
    expect(fieldsOf("heightPitch")).toEqual(["diameter", "height", "pitch", "angle", "sectionSize"]);
    expect(fieldsOf("spiral")).toEqual(["diameter", "revolutions", "pitch", "sectionSize"]);
    // Text in a field the type does not read is no error.
    const { reading } = started({ coilType: "spiral", height: "abc", angle: "xyz" });
    expect(reading.errors).toEqual({});
  });

  it("names every field that does not read, with the sign rule of its value", () => {
    const { reading } = started({ diameter: "0", sectionSize: "-1", revolutions: "abc", centerX: "x" });
    expect(Object.fromEntries(Object.entries(reading.errors).map(([k, v]) => [k, v.error]))).toEqual({ diameter: "notPositive", sectionSize: "notPositive", revolutions: "expression", centerX: "notANumber" });
    expect(reading.ok).toBe(false);
  });

  it("derives the third value from the two the type reads, so the step always carries all three", () => {
    expect(started({ revolutions: "4", height: "20" }).feature).toMatchObject({ revolutions: { value: 4 }, height: mmQ(20), pitch: mmQ(5) });
    expect(started({ coilType: "revolutionsPitch", revolutions: "4", pitch: "2.5" }).feature).toMatchObject({ revolutions: { value: 4 }, height: mmQ(10), pitch: mmQ(2.5) });
    expect(started({ coilType: "heightPitch", height: "12", pitch: "3" }).feature).toMatchObject({ revolutions: { value: 4 }, height: mmQ(12), pitch: mmQ(3) });
  });

  it("makes a reversed coil a negative height, and a spiral one with no height and no angle", () => {
    expect(started({ reversed: true, height: "8" }).feature.height).toEqual(mmQ(-8));
    const spiral = started({ coilType: "spiral", reversed: true, angle: "20", pitch: "2", revolutions: "5" }).feature;
    expect(spiral).toMatchObject({ coilType: "spiral", height: mmQ(0), angle: deg(0), pitch: mmQ(2), revolutions: { value: 5 } });
  });

  it("round-trips a step through the form, including a reversed height", () => {
    const { feature } = started({ reversed: true, height: "8", coilType: "revolutionsPitch", revolutions: "2", pitch: "4" });
    const form = formFromFeature(feature, settings, false);
    expect(form).toMatchObject({ reversed: true, height: "8", revolutions: "2", pitch: "4", coilType: "revolutionsPitch" });
    const again = featureFromForm(feature, form, readForm(form, ctx));
    expect(again).toEqual(feature);
  });

  it("names the problems of the form as a whole: too many turns, a cone that is too steep, no target body", () => {
    expect(started({ revolutions: "101" }).reading.problems).toEqual(["revolutionsLimit"]);
    expect(started({ coilType: "heightPitch", height: "50", pitch: "0.4" }).reading.problems).toEqual(["revolutionsLimit"]);
    expect(started({ angle: "89" }).reading.problems).toEqual(["angleRange"]);
    expect(started({ angle: "-60" }).reading.problems).toEqual([]);
    expect(started({ operation: "cut", targets: [] }).reading.problems).toEqual(["noTarget"]);
    expect(started({ operation: "cut", targets: ["b1"] }).reading.ok).toBe(true);
  });
});

describe("the step as a document value", () => {
  const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };

  it("adds the body record with a new body and leaves none behind when an edit turns it into a join", () => {
    const doc = faceJoinDocument();
    const { feature } = started();
    const added = withCoil(doc, feature, made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    const joined = withCoil(added, { ...feature, operation: "join", body: "b1" }, null);
    expect(bodyIds(joined)).not.toContain("b9");
    expect(joined.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withCoil(doc, feature, null)).toThrow("no body record");
  });

  it("holds the limits against the document: no height, too many turns, a cone at a right angle", () => {
    const { feature } = started();
    const problems = (f: CoilFeature) => stepProblems(withCoil(faceJoinDocument(), f, made), "coil");
    expect(problems(feature)).toEqual([]);
    expect(problems({ ...feature, height: mmQ(0) }).join(" ")).toContain("height");
    expect(problems({ ...feature, coilType: "spiral", height: mmQ(0), angle: deg(0) })).toEqual([]);
    expect(problems({ ...feature, revolutions: { value: 101 } }).join(" ")).toContain("revolutions");
    expect(problems({ ...feature, angle: deg(89) }).join(" ")).toContain("angle");
    expect(problems({ ...feature, coilType: "spiral", height: mmQ(0), angle: deg(89) })).toEqual([]);
  });
});

describe("the commands", () => {
  it("create a coil on an origin plane as one undo step with its own body", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("coil.create", { plane: "xz", diameter: "20", revolutions: 5, height: "30", sectionSize: "2" }));
    const doc = store.getSnapshot();
    expect(last(doc)).toMatchObject({
      id: r.feature,
      type: "coil",
      name: "Spirale1",
      plane: { kind: "originPlane", plane: "xz" },
      coilType: "revolutionsHeight",
      diameter: mmQ(20),
      revolutions: { value: 5 },
      height: mmQ(30),
      pitch: mmQ(6),
      sectionSize: mmQ(2),
      section: "circular",
      operation: "newBody",
      body: r.body,
    });
    expect(bodyIds(doc)).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("start from the dialog's values, and make the other types, reversed coils, cones and sections", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("coil.create", { plane: "xy" }));
    expect(last(store.getSnapshot())).toMatchObject({ diameter: mmQ(10), height: mmQ(10), revolutions: { value: 3 }, sectionSize: mmQ(1), angle: deg(0) });
    okResult(await commands.run("coil.create", { plane: "xy", coilType: "heightPitch", height: "12", pitch: "3", reversed: true, angle: "10 deg", section: "square", centerX: 4, centerY: -2 }));
    expect(last(store.getSnapshot())).toMatchObject({ coilType: "heightPitch", height: mmQ(-12), pitch: mmQ(3), revolutions: { value: 4 }, angle: deg(10), section: "square", center: { x: 4, y: -2 } });
    okResult(await commands.run("coil.create", { plane: "xy", coilType: "spiral", revolutions: 6, pitch: "2.5", sectionSize: "1" }));
    expect(last(store.getSnapshot())).toMatchObject({ coilType: "spiral", height: mmQ(0), pitch: mmQ(2.5), revolutions: { value: 6 } });
  });

  it("cut a coil out of an earlier body, and refuse targets that are not there", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("coil.create", { plane: "xy", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "coil", operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    const before = store.getSnapshot();
    expect(await commands.run("coil.create", { plane: "xy", operation: "cut" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "targets", code: "required" }] } } });
    expect(await commands.run("coil.create", { plane: "xy", operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await commands.run("coil.create", { plane: "xy", operation: "join", targets: ["b1", "b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("coil.create", { plane: "xy", targets: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "targets", code: "notAllowed" }] } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse bad planes and values without changing the document", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("coil.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "onePlane" }] } } });
    expect(await commands.run("coil.create", { plane: "xy", face: { body: "b1", face: "f1:top" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("coil.create", { face: { body: "b9", face: "f1:top" } })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("coil.create", { plane: "xy", diameter: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("coil.create", { plane: "xy", revolutions: 101 })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(await commands.run("coil.create", { plane: "xy", angle: "89 deg" })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "coil" ? { code: "sweep_self_intersects", message: "refused (test)" } : null) });
    const before = store.getSnapshot();
    expect(await commands.run("coil.create", { plane: "xy" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "sweep_self_intersects" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values, type and plane in place as one undo step", async () => {
    const { commands, store } = setup();
    const made = okResult<{ feature: string; body: string }>(await commands.run("coil.create", { plane: "xy", diameter: "20", revolutions: 4, height: "16" }));
    const depth = undoDepth(store);
    okResult(await commands.run("coil.edit", { feature: made.feature, coilType: "revolutionsPitch", pitch: "5", plane: "yz", reversed: true }));
    const doc = store.getSnapshot();
    expect(doc.timeline).toHaveLength(1);
    expect(last(doc)).toMatchObject({ id: made.feature, coilType: "revolutionsPitch", pitch: mmQ(5), revolutions: { value: 4 }, height: mmQ(-20), diameter: mmQ(20), plane: { kind: "originPlane", plane: "yz" }, body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("coil.edit", { feature: "f99", pitch: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    const made = coilContextOf(model, i18n.getState().t);
    expect(made).not.toBeNull();
    const api: CoilModelApi = { startCoil: (plane) => startCoilEditor(made!, plane), editCoil: (id) => editCoilEditor(made!, id) };
    const command = new CoilCommand(api, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }

  it("opens with the start values on the chosen plane and commits once", async () => {
    const { command, store } = make();
    command.begin(XY);
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", form: { plane: XY, diameter: "10", coilType: "revolutionsHeight" } });
    command.setText("diameter", "24");
    command.setText("revolutions", "6");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot().timeline).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ type: "coil", name: "Spirale1", diameter: mmQ(24), revolutions: { value: 6 }, height: mmQ(10) });
  });

  it("shows a field that does not read once it was used, does not commit it, and cancels without a trace", async () => {
    const { command, store } = make();
    command.begin(XY);
    command.setText("sectionSize", "x");
    expect(command.getState().touched).toContain("sectionSize");
    expect(Object.keys(command.getState().reading!.errors)).toEqual(["sectionSize"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot().timeline).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot().timeline).toHaveLength(0);
  });

  it("changes the type, the direction and the plane, and shows what OK would make", async () => {
    const { command, store } = make();
    command.begin(XY);
    command.setType("spiral");
    command.setReversed(true);
    command.setText("pitch", "2");
    command.setPlane({ kind: "originPlane", plane: "xz" });
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ coilType: "spiral", plane: { kind: "originPlane", plane: "xz" }, height: mmQ(0), pitch: mmQ(2) });
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin(XY);
    command.setReversed(true);
    command.setText("height", "8");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, form: { reversed: true, height: "8" } });
    command.setText("height", "12");
    await command.confirm();
    expect(store.getSnapshot().timeline).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ height: mmQ(-12) });
  });

  it("needs a body for a cut and says so as a problem of the form, not as an error", async () => {
    const { command, store } = make();
    command.begin(XY);
    command.setOperation("cut");
    expect(command.getState().reading?.problems).toEqual(["noTarget"]);
    await command.confirm();
    expect(store.getSnapshot().timeline).toHaveLength(0);
    command.cancel();
  });
});

describe("the failure notice of a refused plane", () => {
  const doc = faceJoinDocument();
  const unsuitable = (field: string): Problem =>
    ({ code: "reference_unsuitable", message: "plane.face: not a plane", refs: ["b1", "f3:flank+"], reference: { step: "f4", field, kind: "face", body: "b1", name: "f3:flank+" } });

  it("says in its own words, in German and English, that a face of a thread groove cannot carry the coil's plane", () => {
    for (const language of ["de", "en"] as const) {
      const { t } = makeState(language);
      const text = failureText(t, { kind: "preview", problem: unsuitable("plane.face") }, doc, language === "de");
      expect(text.headline).toBe(t("steps.coil.previewFailedTitle"));
      expect(text.reason).toBe(t("steps.coil.planeUnsuitable"));
      expect(text.reason).not.toBe(t("model.problem.reference_unsuitable"));
      expect(text.code).toBe("HC-COIL-REFERENCE_UNSUITABLE");
      // The engine's own message stays reachable for the copy button.
      expect(text.details.some((b) => b.kind === "code" && b.text.includes("plane.face: not a plane"))).toBe(true);
    }
    expect(makeState("de").t("steps.coil.planeUnsuitable")).toContain("Konstruktionsebene");
    expect(makeState("en").t("steps.coil.planeUnsuitable")).toContain("construction plane");
  });

  it("uses the same words when OK was refused, and keeps the catalogue text for any other reference or code", () => {
    const { t } = makeState("de");
    expect(failureText(t, { kind: "rejected", problem: unsuitable("plane.face") }, doc, true).reason).toContain(t("steps.coil.planeUnsuitable"));
    expect(failureText(t, { kind: "preview", problem: unsuitable("axis") }, doc, true).reason).toContain(t("model.problem.reference_unsuitable"));
    const lost = { ...unsuitable("plane.face"), code: "reference_lost" } as Problem;
    expect(failureText(t, { kind: "preview", problem: lost }, doc, true).reason).not.toContain(t("steps.coil.planeUnsuitable"));
  });
});

// The four primitive step kinds (box, cylinder, sphere, torus): their register entries, the dialog form, the step as a document value,
// the document rules and the commands `<kind>.create` and `<kind>.edit`. The plane is only a placement: no step makes or reads a sketch.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BoxFeature, CylinderFeature, HalfCubeDocument, SphereFeature } from "../../../app/src/document/types.ts";
import { PrimitiveCommand } from "../../../app/src/steps/primitive-common/command.ts";
import { hostOf } from "../../../app/src/steps/primitive-common/host.ts";
import { defaultForm, formOfFeature, readForm, tubeTooWide } from "../../../app/src/steps/primitive-common/form.ts";
import { primitiveFeature, withPrimitive } from "../../../app/src/steps/primitive-common/feature.ts";
import { PRIMITIVES } from "../../../app/src/steps/primitive-common/spec.ts";
import { allSteps, descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const KINDS = ["box", "cylinder", "sphere", "torus"] as const;
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

describe("the register", () => {
  it("has the four kinds in the menu of the group Erstellen, each with its commands", () => {
    for (const kind of KINDS) {
      const d = descriptorOf(kind)!;
      expect(d.toolbar).toMatchObject({ group: "create", button: false });
      expect(typeof d.defineCommands).toBe("function");
    }
    expect(allSteps().filter((s) => KINDS.includes(s.type as (typeof KINDS)[number]))).toHaveLength(4);
  });
});

describe("the form", () => {
  it("starts every size at 10 mm and the centre at 0", () => {
    const read = readForm(PRIMITIVES.box, defaultForm(PRIMITIVES.box, ctx), ctx);
    expect(read).toMatchObject({ ok: true, centerX: 0, centerY: 0, sizes: { width: mmQ(10), depth: mmQ(10), height: mmQ(10) } });
  });

  it("names every field that does not read, with the sign rule of its size", () => {
    const form = defaultForm(PRIMITIVES.box, ctx);
    form.texts.width = "0";
    form.texts.height = "0";
    form.texts.centerX = "abc";
    const read = readForm(PRIMITIVES.box, form, ctx);
    expect(read.ok ? [] : read.errors.map((e) => [e.key, e.parse.error])).toEqual([["centerX", "notANumber"], ["width", "notPositive"], ["height", "zero"]]);
  });

  it("takes a negative height, but a symmetric height only above 0", () => {
    const form = defaultForm(PRIMITIVES.box, ctx);
    form.texts.height = "-5";
    expect(readForm(PRIMITIVES.box, form, ctx)).toMatchObject({ ok: true, sizes: { height: mmQ(-5) } });
    expect(readForm(PRIMITIVES.box, { ...form, symmetric: true }, ctx)).toMatchObject({ ok: false, errors: [{ key: "height" }] });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const box: BoxFeature = primitiveFeature("box", { id: "f1", name: "Quader1", plane: { kind: "originPlane", plane: "xy" }, centerX: 1.23456789, centerY: 0, sizes: { width: mmQ(38.1), depth: mmQ(2), height: mmQ(3) }, symmetric: false, bodyId: "b1", choice: { operation: "newBody", targets: [] } }, { component: "root" }) as BoxFeature;
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(PRIMITIVES.box, box, inch);
    expect(readForm(PRIMITIVES.box, form, inch)).toMatchObject({ ok: true, centerX: 1.23456789, sizes: { width: mmQ(38.1) } });
    form.texts.depth = "1";
    expect(readForm(PRIMITIVES.box, form, inch)).toMatchObject({ ok: true, sizes: { depth: mmQ(25.4) } });
  });

  it("says when a torus tube is as wide as its ring", () => {
    expect(tubeTooWide({ majorDiameter: mmQ(10), minorDiameter: mmQ(10) })).toBe(true);
    expect(tubeTooWide({ majorDiameter: mmQ(10), minorDiameter: mmQ(9.999) })).toBe(false);
  });
});

describe("the step as a document value", () => {
  const plane = { kind: "originPlane", plane: "xz" } as const;
  const base = { id: "f9", name: "X", plane, centerX: 2, centerY: -3, bodyId: "b9", choice: { operation: "newBody" as const, targets: [] } };

  it("stores a box symmetric only while it is true, and a join or cut with its targets", () => {
    const sizes = { width: mmQ(4), depth: mmQ(5), height: mmQ(6) };
    expect(primitiveFeature("box", { ...base, sizes, symmetric: false }, { component: "root" })).not.toHaveProperty("symmetric");
    expect(primitiveFeature("box", { ...base, sizes, symmetric: true }, { component: "root" })).toMatchObject({ type: "box", symmetric: true, center: { x: 2, y: -3 }, operation: "newBody", body: "b9", component: "root" });
    expect(primitiveFeature("cylinder", { ...base, sizes: { diameter: mmQ(4), height: mmQ(6) }, symmetric: true }, { component: "root" })).not.toHaveProperty("symmetric");
    const cut = primitiveFeature("sphere", { ...base, sizes: { diameter: mmQ(4) }, symmetric: false, choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" });
    expect(cut).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("adds the body record with a new body and leaves none behind when an edit turns it into a join", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const feature = primitiveFeature("box", { ...base, sizes: { width: mmQ(4), depth: mmQ(5), height: mmQ(6) }, symmetric: false }, { component: "root" });
    const added = withPrimitive(doc, feature, made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    const joined = withPrimitive(added, primitiveFeature("box", { ...base, sizes: { width: mmQ(4), depth: mmQ(5), height: mmQ(6) }, symmetric: false, choice: { operation: "join", targets: ["b1"] } }, { component: "root" }), null);
    expect(bodyIds(joined)).not.toContain("b9");
    expect(joined.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withPrimitive(doc, feature, null)).toThrow("no body record");
  });

  it("holds a torus tube as wide as its ring against the document", () => {
    const torus = (minor: number) => primitiveFeature("torus", { ...base, sizes: { majorDiameter: mmQ(10), minorDiameter: mmQ(minor) }, symmetric: false }, { component: "root" });
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    expect(stepProblems(withPrimitive(faceJoinDocument(), torus(4), made), "torus")).toEqual([]);
    expect(stepProblems(withPrimitive(faceJoinDocument(), torus(10), made), "torus").join(" ")).toContain("minorDiameter");
  });
});

describe("the commands", () => {
  const xy = { plane: "xy" } as const;

  it("create each kind on an origin plane as one undo step with its own body", async () => {
    const { commands, store } = setup();
    for (const [kind, params] of [
      ["box", { ...xy, width: "20", depth: "10", height: "5" }],
      ["cylinder", { ...xy, diameter: "8", height: "-3" }],
      ["sphere", { ...xy, diameter: "12", centerX: 5 }],
      ["torus", { ...xy, majorDiameter: "30", minorDiameter: "6" }],
    ] as const) {
      const depth = undoDepth(store);
      const r = okResult<{ feature: string; body: string }>(await commands.run(`${kind}.create`, params));
      const f = last(store.getSnapshot());
      expect(f).toMatchObject({ id: r.feature, type: kind, plane: { kind: "originPlane", plane: "xy" }, operation: "newBody", body: r.body });
      expect(bodyIds(store.getSnapshot())).toContain(r.body);
      expect(undoDepth(store)).toBe(depth + 1);
    }
    expect(last(store.getSnapshot())).toMatchObject({ type: "torus", majorDiameter: mmQ(30), minorDiameter: mmQ(6), center: { x: 0, y: 0 } });
    const doc = store.getSnapshot();
    expect(doc.timeline.map((f) => f.type)).toEqual(["box", "cylinder", "sphere", "torus"]);
    expect((doc.timeline[0] as BoxFeature).height).toEqual(mmQ(5));
    expect((doc.timeline[1] as CylinderFeature).height).toEqual(mmQ(-3));
    expect((doc.timeline[2] as SphereFeature).center).toEqual({ x: 5, y: 0 });
    expect(doc.timeline.map((f) => f.name)).toEqual(["Quader1", "Zylinder1", "Kugel1", "Torus1"]);
  });

  it("start every size at 10 mm and make a symmetric box", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("box.create", { ...xy, symmetric: true }));
    expect(last(store.getSnapshot())).toMatchObject({ width: mmQ(10), depth: mmQ(10), height: mmQ(10), symmetric: true });
  });

  it("cut a primitive out of an earlier body, and refuse targets that are not there", async () => {
    const { commands, store } = setup();
    // A document with the body b1 (made by f3) and a rollback-free timeline.
    store.commit(faceJoinDocument());
    okResult(await commands.run("cylinder.create", { ...xy, diameter: "3", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "cylinder", operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    const before = store.getSnapshot();
    expect(await commands.run("cylinder.create", { ...xy, operation: "cut" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "targets", code: "required" }] } } });
    expect(await commands.run("cylinder.create", { ...xy, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await commands.run("cylinder.create", { ...xy, operation: "join", targets: ["b1", "b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("cylinder.create", { ...xy, targets: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "targets", code: "notAllowed" }] } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse bad planes and sizes without changing the document", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("box.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "onePlane" }] } } });
    expect(await commands.run("box.create", { ...xy, face: { body: "b1", face: "f1:top" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("box.create", { face: { body: "b9", face: "f1:top" } })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("box.create", { ...xy, width: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("box.create", { ...xy, height: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("torus.create", { ...xy, majorDiameter: "10", minorDiameter: "12" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "tubeTooWide" }] } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "box" ? { code: "kernel_failed", message: "refused (test)" } : null) });
    const before = store.getSnapshot();
    expect(await commands.run("box.create", { ...xy })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "kernel_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the sizes, centre and plane in place as one undo step, and turns a box symmetric", async () => {
    const { commands, store } = setup();
    const made = okResult<{ feature: string; body: string }>(await commands.run("box.create", { ...xy, width: "20" }));
    const depth = undoDepth(store);
    okResult(await commands.run("box.edit", { feature: made.feature, width: "30", centerX: 4, plane: "yz", symmetric: true }));
    const doc = store.getSnapshot();
    expect(doc.timeline).toHaveLength(1);
    expect(last(doc)).toMatchObject({ id: made.feature, width: mmQ(30), depth: mmQ(10), center: { x: 4, y: 0 }, plane: { kind: "originPlane", plane: "yz" }, symmetric: true, body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("box.edit", { feature: "f99", width: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("cylinder.edit", { feature: made.feature, diameter: "1" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    const host = hostOf(model, { step: (kind, n) => `${kind}${n}`, body: (n) => `Körper${n}` });
    const command = new PrimitiveCommand("box", host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }

  it("opens without a plane, cannot confirm until one is chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", plane: null, invalid: { kind: "noPlane" } });
    await command.confirm();
    expect(store.getSnapshot().timeline).toHaveLength(0);
    command.setPlane({ kind: "originPlane", plane: "xy" });
    command.setText("width", "25");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(last(store.getSnapshot())).toMatchObject({ type: "box", width: mmQ(25), depth: mmQ(10), name: "box1" });
  });

  it("shows a field that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin({ kind: "originPlane", plane: "xy" });
    command.setText("depth", "x");
    expect(command.getState().errors.map((e) => e.key)).toEqual(["depth"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot().timeline).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot().timeline).toHaveLength(0);
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ kind: "originPlane", plane: "xz" });
    command.setSymmetric(true);
    command.setText("height", "8");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, form: { symmetric: true, texts: { height: "8" } } });
    command.setText("height", "12");
    await command.confirm();
    expect(store.getSnapshot().timeline).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ height: mmQ(12), symmetric: true });
  });
});

// The extrude command as a state machine, driven against a made-up model: how it starts, which values it sends to the editor
// (and which it does not), what OK and Cancel do, what the dialog shows for a refused preview or a crashed engine, and that an
// area that vanished from the sketch is never guessed.
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import type { EditOutcome, ExtrudeEditor, ExtrudeParams, ExtrudePatch, ExtrudeView, ProfileView } from "../../../app/src/model/index.ts";
import { ExtrudeCommand, type CommittedStep, type ExtrudeModelApi } from "../../../app/src/steps/extrude/extrude-command.ts";

const area = (key: string): ProfileView => ({
  key,
  outer: [],
  holes: [],
  area: 1,
  determined: true,
  loopsDetermined: [true],
  fill: { positions: new Float32Array(), indices: new Uint32Array() },
  loops: [],
});

class FakeEditor implements ExtrudeEditor {
  readonly featureId: string;
  view: ExtrudeView;
  sets: ExtrudePatch[] = [];
  cancelled = false;
  commitResult: Promise<EditOutcome> = Promise.resolve({ ok: true });
  private readonly listeners = new Set<() => void>();
  constructor(id: string, sketch: string, params: ExtrudeParams, profiles: ProfileView[] | null = null, extra: Partial<ExtrudeView> = {}) {
    this.featureId = id;
    this.view = { featureId: id, name: `Extrusion${id}`, bodyId: `b${id}`, sketch, frame: null, params, profiles, step: null, pending: false, ...extra };
  }
  getView = (): ExtrudeView => this.view;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  set(patch: ExtrudePatch): void {
    this.sets.push(patch);
    // Like the real editor: another face replaces the input of a face step (and drops its plane and answer); a sketch step has none.
    const { face, ...values } = patch;
    const next: ExtrudeView = { ...this.view, params: { ...this.view.params, ...values } };
    if (face && this.view.face) {
      next.face = face;
      next.step = null;
      delete next.facePlane;
    }
    this.view = next;
    this.emit();
  }
  commit(): Promise<EditOutcome> {
    return this.commitResult;
  }
  cancel(): void {
    this.cancelled = true;
  }
  /** A change the engine reports (an answer, an error). */
  report(patch: Partial<ExtrudeView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }
  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

function setup(options: { decimalComma?: boolean } = {}) {
  const editors: FakeEditor[] = [];
  const inits: unknown[] = [];
  let n = 0;
  const model: ExtrudeModelApi = {
    startExtrude(init) {
      inits.push(init);
      const e = new FakeEditor(String(++n), init.sketch, {
        region: init.region ?? null,
        extent: init.extent ?? "oneSide",
        distance: init.distance ?? { value: 10, unit: "mm" },
      });
      editors.push(e);
      return e;
    },
    startFaceExtrude(init) {
      inits.push(init);
      const e = new FakeEditor(String(++n), "", { region: null, extent: init.extent ?? "oneSide", distance: init.distance ?? { value: 10, unit: "mm" }, operation: init.operation ?? "join", target: init.target ?? init.face.body }, null, { face: init.face });
      editors.push(e);
      return e;
    },
    editExtrude(id) {
      if (id === "face-step") {
        const e = new FakeEditor(id, "", { region: null, extent: "oneSide", distance: { value: 5, unit: "mm" }, operation: "join", target: "b1" }, null, { face: { body: "b1", face: "f1:end" }, facePlane: { point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } } });
        editors.push(e);
        return e;
      }
      const e = new FakeEditor(id, "f1", { region: "r1", extent: "symmetric", distance: { value: 7.5, unit: "mm" } }, [area("r1"), area("r2")]);
      editors.push(e);
      return e;
    },
  };
  const committed: CommittedStep[] = [];
  const command = new ExtrudeCommand(model, { decimalComma: options.decimalComma ?? false, onCommitted: (s) => committed.push(s) });
  return { command, editors, inits, committed };
}

const problem = (code: Problem["code"] = "result_invalid"): Problem => ({ code, message: "The result is not a valid solid." });
const ref = (regionId: string, sketchId = "f1") => ({ sketchId, regionId });

describe("starting", () => {
  it("asks for an area first, and the dialog opens when one is picked", () => {
    const { command, editors, inits } = setup();
    expect(command.getState().phase).toBe("idle");
    command.begin(null);
    expect(command.getState()).toMatchObject({ phase: "pick", profile: null });
    expect(editors).toHaveLength(0);
    command.pick(ref("r1"));
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", profile: ref("r1"), sketchId: "f1" });
    // A new extrusion starts at 10 mm (owner, 2026-11-29): previewed at once, typing replaces it.
    expect(inits[0]).toMatchObject({ sketch: "f1", region: "r1", extent: "oneSide", distance: { value: 10, unit: "mm" } });
    expect(command.getState().form.text).toBe("10");
  });

  it("opens the dialog at once with an area chosen beforehand", () => {
    const { command } = setup();
    command.begin(ref("r2"));
    expect(command.getState()).toMatchObject({ phase: "dialog", profile: ref("r2") });
  });

  it("ignores a second begin while it runs", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.begin(ref("r2"));
    expect(editors).toHaveLength(1);
    expect(command.getState().profile).toEqual(ref("r1"));
  });

  it("starts the distance at 10 in German as well", () => {
    const { command } = setup({ decimalComma: true });
    command.begin(null);
    expect(command.getState().form.text).toBe("10");
  });

  it("edit opens an existing step with its values (symmetric 7.5 mm), and an existing step keeps its sketch", () => {
    const { command, editors } = setup({ decimalComma: true });
    command.edit("f7");
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "edit", featureId: "f7", sketchId: "f1", profile: ref("r1") });
    expect(command.getState().form).toEqual({ text: "7,5", reversed: false, extent: "symmetric" });
    command.pick(ref("x", "f2")); // another sketch: not for an existing step
    expect(editors).toHaveLength(1);
    expect(command.getState().profile).toEqual(ref("r1"));
  });
});

describe("the form goes to the editor", () => {
  it("sends every valid value (latest wins in the model) and none that is not valid", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    const editor = editors[0]!;
    command.setText("1");
    command.setText("12");
    command.setText("12,"); // a comma and no decimals yet still reads as 12
    command.setText("12,5");
    command.setText("abc");
    command.setText("");
    expect(editor.sets.map((s) => s.distance?.value)).toEqual([1, 12, 12, 12.5]);
    expect(command.getState().distance).toMatchObject({ ok: false, error: "empty" });
    // The preview keeps the last valid value while the text is wrong.
    expect(editor.view.params.distance.value).toBe(12.5);
  });

  it("flip sends the negative distance, and a typed value keeps the direction", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    const editor = editors[0]!;
    command.setText("10");
    command.flip();
    expect(editor.view.params.distance.value).toBe(-10);
    command.setText("4");
    expect(editor.view.params.distance.value).toBe(-4);
    command.flip();
    expect(editor.view.params.distance.value).toBe(4);
  });

  it("symmetric is the total thickness: positive, the flip is off, and one side restores the direction", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    const editor = editors[0]!;
    command.setText("10");
    command.flip();
    command.setExtent("symmetric");
    expect(editor.view.params).toMatchObject({ extent: "symmetric", distance: { value: 10 } });
    command.flip(); // no direction here
    expect(command.getState().form.reversed).toBe(true);
    expect(editor.view.params.distance.value).toBe(10);
    command.setExtent("oneSide");
    expect(editor.view.params).toMatchObject({ extent: "oneSide", distance: { value: -10 } });
  });

  it("an extent change goes to the editor even while the distance text is wrong", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.setText("x");
    command.setExtent("symmetric");
    expect(editors[0]!.view.params.extent).toBe("symmetric");
  });

  it("the arrow in the view sets the form: sign is the direction, length the distance", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.dragHandle(-15.5);
    expect(command.getState().form).toMatchObject({ text: "15.5", reversed: true });
    expect(editors[0]!.view.params.distance.value).toBe(-15.5);
  });

  it("picking another area of the same sketch changes only the area; one of another sketch starts a new editor with the typed values", () => {
    const { command, editors, inits } = setup();
    command.begin(ref("r1"));
    command.setText("6");
    command.flip();
    command.pick(ref("r2"));
    expect(editors).toHaveLength(1);
    expect(editors[0]!.view.params.region).toBe("r2");
    command.pick(ref("q1", "f5"));
    expect(editors).toHaveLength(2);
    expect(editors[0]!.cancelled).toBe(true);
    expect(inits[1]).toMatchObject({ sketch: "f5", region: "q1", distance: { value: -6, unit: "mm" } });
    expect(command.getState().profile).toEqual(ref("q1", "f5"));
  });
});

describe("a new extrusion starts at 10 mm", () => {
  it("the field holds 10, a valid length: the editor starts with it (so the preview runs at once) and OK is possible without typing", async () => {
    const { command, inits, committed } = setup();
    command.begin(ref("r1"));
    expect(command.getState().form.text).toBe("10");
    expect(command.getState().distance).toMatchObject({ ok: true, value: { value: 10, unit: "mm" } });
    expect(command.getState().distanceTouched).toBe(false);
    expect(inits[0]).toMatchObject({ distance: { value: 10, unit: "mm" } });
    expect((await command.confirm())?.ok).toBe(true);
    expect(committed).toHaveLength(1);
  });

  it("nothing but valid values goes to the editor: no zero is sent when typing 0 by hand", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.setText("8");
    command.setText("0");
    command.setText("0,0");
    expect(editors[0]!.sets.map((s) => s.distance?.value)).toEqual([8]);
    expect(command.getState().distance).toMatchObject({ ok: false, error: "zero" });
    expect(command.getState().distanceTouched).toBe(true);
  });

  it("a typed 0 makes no step: OK does nothing, the message shows, the editor is not asked to commit", async () => {
    const { command, editors, committed } = setup();
    command.begin(ref("r1"));
    command.setText("0");
    expect(command.getState()).toMatchObject({ distance: { ok: false, error: "zero" }, distanceTouched: true });
    expect(await command.confirm()).toBeNull();
    expect(command.getState()).toMatchObject({ phase: "dialog", distanceTouched: true, confirming: false });
    expect(committed).toEqual([]);
    expect(editors[0]!.cancelled).toBe(false);
    // A value makes OK work again.
    command.setText("3");
    expect((await command.confirm())?.ok).toBe(true);
    expect(committed).toHaveLength(1);
  });

  it("the arrow dragged to a length gives it; dragged back to 0 it is the zero state", () => {
    const { command } = setup();
    command.begin(ref("r1"));
    command.dragHandle(12);
    expect(command.getState().distance).toMatchObject({ ok: true, value: { value: 12 } });
    command.dragHandle(0);
    expect(command.getState().distance).toMatchObject({ ok: false, error: "zero" });
    expect(command.getState().distanceTouched).toBe(true);
  });

  it("a face starts at 10 too, and the typed length goes along when the input changes", () => {
    const { command, inits } = setup();
    command.begin({ kind: "face", face: { body: "b1", face: "f1:end" } });
    expect(command.getState().form.text).toBe("10");
    expect(inits[0]).toMatchObject({ distance: { value: 10, unit: "mm" } });
    command.pick(ref("r1"));
    expect(inits[1]).toMatchObject({ sketch: "f1", distance: { value: 10, unit: "mm" } });
    command.setText("25");
    command.pickFace({ body: "b2", face: "f2:end" });
    expect(inits[2]).toMatchObject({ distance: { value: 25, unit: "mm" } });
  });

  it("the next extrusion starts at 10 again, not with the last values", () => {
    const { command } = setup();
    command.begin(null);
    expect(command.getState().form.text).toBe("10");
    expect(command.getState().distanceTouched).toBe(false);
  });
});

describe("OK and Cancel", () => {
  it("OK commits through the editor, ends the command and reports the new step", async () => {
    const { command, editors, committed } = setup();
    command.begin(ref("r1"));
    command.setText("10");
    const outcome = await command.confirm();
    expect(outcome).toEqual({ ok: true });
    expect(command.getState().phase).toBe("idle");
    expect(committed).toEqual([{ featureId: "1", bodyId: "b1", mode: "create" }]);
    expect(editors[0]!.cancelled).toBe(false); // the editor closed itself by committing
  });

  it("OK does nothing while the distance is wrong or no area is chosen", async () => {
    const { command, committed } = setup();
    command.begin(null);
    expect(await command.confirm()).toBeNull();
    command.pick(ref("r1"));
    command.setText("0");
    expect(await command.confirm()).toBeNull();
    expect(command.getState().phase).toBe("dialog");
    expect(committed).toEqual([]);
  });

  it("a refused OK keeps the dialog, shows the engine's reason and clears it when a value changes", async () => {
    const { command, editors, committed } = setup();
    command.begin(ref("r1"));
    command.setText("10");
    editors[0]!.commitResult = Promise.resolve({ ok: false, reason: "rejected", problem: problem(), conflicting: [], redundant: [] });
    const outcome = await command.confirm();
    expect(outcome).toMatchObject({ ok: false, reason: "rejected" });
    expect(command.getState()).toMatchObject({ phase: "dialog", confirming: false, failure: { kind: "rejected" } });
    expect(committed).toEqual([]);
    command.setText("5");
    expect(command.getState().failure).toBeNull();
  });

  it("an engine that did not answer is shown as such and the values are kept", async () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.setText("33");
    editors[0]!.commitResult = Promise.resolve({ ok: false, reason: "engine", error: new Error("The engine crashed") });
    await command.confirm();
    expect(command.getState()).toMatchObject({ phase: "dialog", failure: { kind: "engine" } });
    expect(command.getState().form.text).toBe("33");
  });

  it("Cancel closes the editor without a commit", () => {
    const { command, editors, committed } = setup();
    command.begin(ref("r1"));
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(editors[0]!.cancelled).toBe(true);
    expect(committed).toEqual([]);
  });

  it("Cancel while asking for an area ends the command, and a cancel while OK waits wins", async () => {
    const { command, editors } = setup();
    command.begin(null);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    command.begin(ref("r1"));
    command.setText("10");
    let release: (o: EditOutcome) => void = () => undefined;
    editors[0]!.commitResult = new Promise<EditOutcome>((r) => (release = r));
    const pending = command.confirm();
    expect(command.getState().confirming).toBe(true);
    command.cancel();
    release({ ok: true });
    await pending;
    expect(command.getState().phase).toBe("idle");
  });

  it("the next extrusion starts at 10 mm, not with the last values", async () => {
    const { command } = setup();
    command.begin(ref("r1"));
    command.setText("99");
    await command.confirm();
    command.begin(null);
    expect(command.getState().form).toEqual({ text: "10", reversed: false, extent: "oneSide" });
  });

  it("a command that is disposed while it runs is cancelled", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.dispose();
    expect(editors[0]!.cancelled).toBe(true);
    expect(command.getState().phase).toBe("idle");
  });
});

describe("what the engine reports", () => {
  it("a refused preview is shown once the answer is in, and not for an answer to an older value", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.setText("10");
    const editor = editors[0]!;
    editor.report({ pending: true, step: { featureId: "1", state: "error", cached: false, ms: 1, problem: problem() } });
    expect(command.getState()).toMatchObject({ pending: true, failure: null });
    editor.report({ pending: false });
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "result_invalid" } });
    editor.report({ step: { featureId: "1", state: "ok", cached: false, ms: 1 } });
    expect(command.getState().failure).toBeNull();
  });

  it("an engine error shows the notice; when the engine is ready again the preview is asked for once more", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    const editor = editors[0]!;
    editor.report({ error: new Error("The engine crashed") });
    expect(command.getState().failure).toMatchObject({ kind: "engine" });
    editor.sets = [];
    command.engineReady();
    expect(editor.sets).toEqual([{}]);
  });

  it("an area that is not in the sketch any more is dropped, never guessed: the user picks again", () => {
    const { command, editors } = setup();
    command.edit("f7");
    const editor = editors[0]!;
    editor.report({ profiles: [area("other1"), area("other2")] });
    expect(command.getState()).toMatchObject({ profile: null, profileGone: true });
    expect(editor.view.params.region).toBeNull();
    command.pick(ref("other2"));
    expect(command.getState()).toMatchObject({ profile: ref("other2"), profileGone: false });
    expect(editor.view.params.region).toBe("other2");
  });

  it("while the areas are still loading the chosen one stays", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    editors[0]!.report({ profiles: null });
    expect(command.getState().profile).toEqual(ref("r1"));
  });
});

describe("a planar face of a body as the input", () => {
  const face = { body: "b1", face: "f1:end" };

  it("opens the dialog at once with a face chosen beforehand: join with the face's own body is the start", () => {
    const { command, inits } = setup();
    command.begin({ kind: "face", face });
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", profile: null, face, operation: "join", target: "b1", invalid: null });
    expect(inits[0]).toMatchObject({ face, extent: "oneSide", distance: { value: 10, unit: "mm" } });
  });

  it("asks first, and a picked face starts the extrusion; picking the same face again changes nothing", () => {
    const { command, editors } = setup();
    command.begin(null);
    command.pickFace(face);
    expect(command.getState()).toMatchObject({ phase: "dialog", face });
    command.pickFace(face);
    expect(editors).toHaveLength(1);
  });

  it("another face or an area replaces the input of a new step and takes the typed distance along", () => {
    const { command, editors, inits } = setup();
    command.begin({ kind: "face", face });
    command.setText("25");
    command.pickFace({ body: "b2", face: "f2:end" });
    expect(editors).toHaveLength(2);
    expect(editors[0]!.cancelled).toBe(true);
    expect(inits[1]).toMatchObject({ face: { body: "b2", face: "f2:end" }, distance: { value: 25, unit: "mm" } });
    command.pick(ref("r1"));
    expect(command.getState()).toMatchObject({ face: null, profile: ref("r1") });
  });

  it("the operation and the target go to the editor and come back into the state", () => {
    const { command, editors } = setup();
    command.begin({ kind: "face", face });
    command.setOperation("newBody");
    expect(editors[0]!.sets).toContainEqual({ operation: "newBody" });
    expect(command.getState().operation).toBe("newBody");
    command.setOperation("join");
    command.setTarget("b2");
    expect(editors[0]!.sets).toContainEqual({ target: "b2" });
    expect(command.getState()).toMatchObject({ operation: "join", target: "b2" });
    // Nothing is sent for what already holds.
    const count = editors[0]!.sets.length;
    command.setOperation("join");
    command.setTarget("b2");
    expect(editors[0]!.sets).toHaveLength(count);
  });

  it("OK is off while the editor says the values cannot become a step, and the reason is in the state", async () => {
    const { command, editors } = setup();
    command.begin({ kind: "face", face });
    command.setText("10");
    editors[0]!.report({ invalid: "Choose the body to join the extrusion to." });
    expect(command.getState().invalid).toBe("Choose the body to join the extrusion to.");
    expect(await command.confirm()).toBeNull();
    editors[0]!.report({ invalid: undefined });
    expect(command.getState().invalid).toBeNull();
    expect((await command.confirm())?.ok).toBe(true);
  });

  it("editing a face step opens it with its operation and target; another area never replaces its face", () => {
    const { command, editors } = setup();
    command.edit("face-step");
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "edit", face: { body: "b1", face: "f1:end" }, profile: null, operation: "join", target: "b1" });
    // The plane of the face as it was before the step comes from the editor (the step itself consumed the face on the body).
    expect(command.getState().facePlane).toEqual({ point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } });
    editors[0]!.report({ facePlane: { point: { x: 0, y: 0, z: 12 }, normal: { x: 0, y: 0, z: 1 } } });
    expect(command.getState().facePlane?.point.z).toBe(12);
    command.pick(ref("r1"));
    expect(editors).toHaveLength(1);
    expect(command.getState()).toMatchObject({ face: { body: "b1", face: "f1:end" }, profile: null });
  });

  it("a face step takes another face into the same editor: no new editor, the old refusal and plane are gone, one commit", async () => {
    const { command, editors, committed } = setup();
    command.edit("face-step");
    const editor = editors[0]!;
    // The step failed with face_not_found: the dialog shows the refusal for the old face.
    editor.report({ step: { featureId: "face-step", state: "error", cached: false, ms: 0, problem: problem("face_not_found") }, pending: false });
    expect(command.getState().failure).toMatchObject({ kind: "preview" });
    command.setText("5");

    command.pickFace({ body: "b1", face: "f2:start" });
    expect(editors).toHaveLength(1);
    expect(editor.cancelled).toBe(false);
    expect(editor.sets.at(-1)).toEqual({ face: { body: "b1", face: "f2:start" } });
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "edit", featureId: "face-step", face: { body: "b1", face: "f2:start" }, facePlane: null, failure: null });
    // The typed length and the operation stay as they were.
    expect(command.getState().form.text).toBe("5");
    expect(command.getState()).toMatchObject({ operation: "join", target: "b1" });

    // The same face again changes nothing; the answer for the new face is shown as usual.
    command.pickFace({ body: "b1", face: "f2:start" });
    expect(editor.sets.filter((x) => x.face)).toHaveLength(1);
    editor.report({ facePlane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 } } });
    expect(command.getState().facePlane?.normal.z).toBe(-1);

    expect((await command.confirm())?.ok).toBe(true);
    expect(committed).toEqual([{ featureId: "face-step", bodyId: "bface-step", mode: "edit" }]);
  });

  it("a step that starts from a sketch area keeps its sketch: a picked face changes nothing", () => {
    const { command, editors } = setup();
    command.edit("f7");
    command.pickFace({ body: "b1", face: "f2:start" });
    expect(editors).toHaveLength(1);
    expect(editors[0]!.sets).toEqual([]);
    expect(command.getState()).toMatchObject({ face: null, profile: ref("r1") });
  });

  it("a face picked while OK waits for the engine is ignored", async () => {
    const { command, editors } = setup();
    command.edit("face-step");
    command.setText("5");
    let release: (o: EditOutcome) => void = () => {};
    editors[0]!.commitResult = new Promise<EditOutcome>((resolve) => (release = resolve));
    const waiting = command.confirm();
    command.pickFace({ body: "b1", face: "f2:start" });
    expect(editors[0]!.sets.filter((x) => x.face)).toHaveLength(0);
    release({ ok: true });
    await waiting;
  });
});

describe("a step whose face is lost or cut into pieces is repaired by choosing again", () => {
  const lostProblem = (code: "reference_lost" | "reference_ambiguous" = "reference_lost"): Problem => ({
    code,
    message: "The face is gone.",
    refs: ["b1", "f1:end"],
    reference: { step: "face-step", field: "face", kind: "face", body: "b1", name: "f1:end", ...(code === "reference_ambiguous" ? { pieces: ["f1:end#1", "f1:end#2"] } : {}) },
  });
  const answer = (editor: FakeEditor, problem: Problem): void => editor.report({ step: { featureId: "face-step", state: "error", cached: false, ms: 0, problem }, pending: false });

  it("opens the dialog with the step's own values and the old face; nothing is dropped or chosen for the user", () => {
    const { command, editors } = setup();
    command.edit("face-step");
    answer(editors[0]!, lostProblem());
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "edit", face: { body: "b1", face: "f1:end" }, repicking: false });
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "reference_lost" } });
    expect(editors[0]!.sets.filter((x) => x.face)).toHaveLength(0);
  });

  it("'Neu wählen' only empties the field: the step keeps its old face until one is picked, and OK does nothing meanwhile", async () => {
    const { command, editors, committed } = setup();
    command.edit("face-step");
    answer(editors[0]!, lostProblem());
    command.repick();
    expect(command.getState()).toMatchObject({ repicking: true, face: { body: "b1", face: "f1:end" } });
    expect(editors[0]!.sets).toEqual([]);
    expect(await command.confirm()).toBeNull();
    expect(committed).toEqual([]);
    // A second press changes nothing.
    command.repick();
    expect(editors[0]!.sets).toEqual([]);
  });

  it("'Neu wählen' is offered only for an input that is lost or ambiguous", () => {
    const { command, editors } = setup();
    command.edit("face-step");
    command.repick();
    expect(command.getState().repicking).toBe(false);
    answer(editors[0]!, problem("result_invalid"));
    command.repick();
    expect(command.getState().repicking).toBe(false);
  });

  it("the picked face goes into the same editor and OK writes it as one step; the refusal of the old face is gone", async () => {
    const { command, editors, committed } = setup();
    command.edit("face-step");
    const editor = editors[0]!;
    answer(editor, lostProblem());
    command.repick();
    command.pickFace({ body: "b1", face: "f3:end" });
    expect(editors).toHaveLength(1);
    expect(editor.sets.at(-1)).toEqual({ face: { body: "b1", face: "f3:end" } });
    expect(command.getState()).toMatchObject({ face: { body: "b1", face: "f3:end" }, repicking: false, failure: null });
    expect((await command.confirm())?.ok).toBe(true);
    expect(committed).toEqual([{ featureId: "face-step", bodyId: "bface-step", mode: "edit" }]);
    expect(command.getState().phase).toBe("idle");
  });

  it("an ambiguous face is never chosen by the command: no piece is taken, however many the engine lists", () => {
    const { command, editors } = setup();
    command.edit("face-step");
    answer(editors[0]!, lostProblem("reference_ambiguous"));
    command.repick();
    expect(command.getState()).toMatchObject({ repicking: true, face: { body: "b1", face: "f1:end" } });
    expect(editors[0]!.sets.filter((x) => x.face)).toHaveLength(0);
  });

  it("Cancel after 'Neu wählen' commits nothing and the next dialog starts clean", async () => {
    const { command, editors, committed } = setup();
    command.edit("face-step");
    answer(editors[0]!, lostProblem());
    command.repick();
    command.cancel();
    expect(editors[0]!.cancelled).toBe(true);
    expect(committed).toEqual([]);
    expect(command.getState()).toMatchObject({ phase: "idle", repicking: false });
    command.edit("face-step");
    expect(command.getState().repicking).toBe(false);
  });

  it("opened from the menu entry 'Neu wählen' the dialog starts in the choosing state at once, before the engine has answered, and changes nothing", async () => {
    const { command, editors, committed } = setup();
    command.edit("face-step", { repick: true });
    // Straight away: the field is empty and waits for a click, OK is off, the old face is still the stored one, nothing was sent.
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "edit", repicking: true, face: { body: "b1", face: "f1:end" }, failure: null });
    expect(editors[0]!.sets).toEqual([]);
    expect(await command.confirm()).toBeNull();
    // The answer of the engine for the old face does not end the state; it only keeps the notice.
    answer(editors[0]!, lostProblem());
    expect(command.getState()).toMatchObject({ repicking: true, failure: { kind: "preview", problem: { code: "reference_lost" } } });
    expect(editors[0]!.sets).toEqual([]);
    // A click in the view ends it like after the dialog's own button, in the same editor.
    command.pickFace({ body: "b1", face: "f3:end" });
    expect(command.getState()).toMatchObject({ repicking: false, face: { body: "b1", face: "f3:end" }, failure: null });
    expect((await command.confirm())?.ok).toBe(true);
    expect(committed).toEqual([{ featureId: "face-step", bodyId: "bface-step", mode: "edit" }]);
  });

  it("opened from the menu entry, Cancel changes nothing and the next ordinary open is not in the choosing state", () => {
    const { command, editors, committed } = setup();
    command.edit("face-step", { repick: true });
    command.cancel();
    expect(editors[0]!.cancelled).toBe(true);
    expect(committed).toEqual([]);
    command.edit("face-step");
    expect(command.getState().repicking).toBe(false);
    command.edit("face-step", { repick: false });
    expect(command.getState().repicking).toBe(false);
  });

  it("opened from the menu entry for a step that starts from a sketch area, the area is chosen again too", () => {
    const { command } = setup();
    command.edit("f7", { repick: true });
    expect(command.getState()).toMatchObject({ repicking: true, profile: ref("r1") });
    // Choosing the same area again ends the state as well (it is a choice, not a no-op).
    command.pick(ref("r1"));
    expect(command.getState()).toMatchObject({ repicking: false, profile: ref("r1") });
  });

  it("a sketch area the sketch lost is chosen again the same way: 'Neu wählen' empties, the picked area ends the state", () => {
    const { command, editors } = setup();
    command.edit("f7");
    editors[0]!.report({ profiles: [area("other1"), area("other2")] });
    expect(command.getState()).toMatchObject({ profile: null, profileGone: true });
    command.repick();
    expect(command.getState().repicking).toBe(true);
    command.pick(ref("other2"));
    expect(command.getState()).toMatchObject({ profile: ref("other2"), profileGone: false, repicking: false });
  });
});

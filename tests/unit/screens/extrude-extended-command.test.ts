// The extrude command with the extended values, driven against a made-up model: the taper, the second side, the offset and the object
// go to the editor (only when they all read, and only what changed), the operations cut and intersect take several bodies, further areas are
// added and taken out, and a face input has the plain extents only.
import { MAX_EXTRUDE_REGIONS } from "../../../app/src/document/kinds/extrude.ts";
import { describe, expect, it } from "vitest";
import type { EditOutcome, ExtrudeEditor, ExtrudeParams, ExtrudePatch, ExtrudeView, ProfileView } from "../../../app/src/model/index.ts";
import { ExtrudeCommand, type ExtrudeModelApi } from "../../../app/src/steps/extrude/extrude-command.ts";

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
  private readonly listeners = new Set<() => void>();
  constructor(id: string, sketch: string, params: ExtrudeParams, profiles: ProfileView[] | null, extra: Partial<ExtrudeView> = {}) {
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
    const { face: _face, ...values } = patch;
    this.view = { ...this.view, params: { ...this.view.params, ...values } };
    for (const l of [...this.listeners]) l();
  }
  commit(): Promise<EditOutcome> {
    return Promise.resolve({ ok: true });
  }
  cancel(): void {}
}

const regions = [area("r1"), area("r2"), area("r3")];

function setup(existing?: Partial<ExtrudeParams>) {
  const editors: FakeEditor[] = [];
  const model: ExtrudeModelApi = {
    startExtrude(init) {
      const e = new FakeEditor(String(editors.length + 1), init.sketch, { region: init.region ?? null, extent: init.extent ?? "oneSide", distance: init.distance ?? { value: 10, unit: "mm" } }, regions);
      editors.push(e);
      return e;
    },
    startFaceExtrude(init) {
      const e = new FakeEditor(String(editors.length + 1), "", { region: null, extent: init.extent ?? "oneSide", distance: init.distance ?? { value: 10, unit: "mm" }, operation: "join", target: init.face.body }, null, { face: init.face });
      editors.push(e);
      return e;
    },
    editExtrude(id) {
      const e = new FakeEditor(id, "f1", { region: "r1", extent: "oneSide", distance: { value: 5, unit: "mm" }, ...existing }, regions);
      editors.push(e);
      return e;
    },
  };
  const command = new ExtrudeCommand(model, { decimalComma: false });
  return { command, editors };
}

const ref = (regionId: string, sketchId = "f1") => ({ sketchId, regionId });
const mm = (value: number) => ({ value, unit: "mm" as const });
const deg = (value: number) => ({ value, unit: "deg" as const });

function started() {
  const s = setup();
  s.command.begin(ref("r1"));
  return { ...s, editor: s.editors[0]! };
}

describe("the taper, the second side and the offset", () => {
  it("sends a typed taper and offset as quantities, and only when they differ from the editor's", () => {
    const { command, editor } = started();
    command.setExtra("taper", "5");
    expect(editor.sets.at(-1)).toEqual({ taper: deg(5) });
    command.setExtra("startOffset", "2");
    expect(editor.sets.at(-1)).toEqual({ startOffset: mm(2) });
    const n = editor.sets.length;
    // The same value again changes nothing for the editor.
    command.setExtra("taper", "5");
    expect(editor.sets).toHaveLength(n);
    // Emptying the field clears the value (null).
    command.setExtra("taper", "");
    expect(editor.sets.at(-1)).toEqual({ taper: null });
  });

  it("shows a taper outside -90..90 as an error, sends nothing, and clears the error when it reads again", () => {
    const { command, editor } = started();
    const n = editor.sets.length;
    command.setExtra("taper", "95");
    expect(editor.sets).toHaveLength(n);
    expect(command.getState().extraErrors).toMatchObject([{ key: "taper", range: true }]);
    command.setExtra("taper", "45");
    expect(command.getState().extraErrors).toEqual([]);
    expect(editor.sets.at(-1)).toEqual({ taper: deg(45) });
  });

  it("starts the second side at 10 mm when the extent becomes two sides, and keeps what the user typed after that", () => {
    const { command, editor } = started();
    command.setExtent("twoSides");
    expect(command.getState().form.extras?.texts.distance2).toBe("10");
    expect(editor.sets.at(-1)).toMatchObject({ extent: "twoSides", distance2: mm(10) });
    command.setExtra("distance2", "7,5".replace(",", "."));
    expect(editor.sets.at(-1)).toEqual({ distance2: mm(7.5) });
    command.setExtent("oneSide");
    // Going back to one side clears the second side for the editor, and the text is kept: two sides again restores it.
    expect(editor.sets.at(-1)).toMatchObject({ extent: "oneSide", distance2: null });
    command.setExtent("twoSides");
    expect(editor.sets.at(-1)).toMatchObject({ extent: "twoSides", distance2: mm(7.5) });
  });

  it("keeps the direction for one side and up to an object, and has none for two sides", () => {
    const { command, editor } = started();
    command.flip();
    expect(editor.sets.at(-1)).toMatchObject({ distance: mm(-10) });
    command.setExtent("toObject");
    command.flip();
    expect(command.getState().form.reversed).toBe(false);
    command.setExtent("twoSides");
    const n = editor.sets.length;
    command.flip();
    expect(editor.sets).toHaveLength(n);
  });

  it("opens an existing step with its values in the fields", () => {
    const { command } = setup({ extent: "twoSides", taper: deg(3), distance2: mm(4), taper2: deg(-2), startOffset: mm(1) });
    command.edit("f9");
    expect(command.getState().form.extras?.texts).toEqual({ taper: "3", distance2: "4", taper2: "-2", startOffset: "1" });
    expect(command.getState().form.extent).toBe("twoSides");
  });

  it("sends the values to the new editor when another sketch's area is picked", () => {
    const { command, editors } = started();
    command.setExtra("taper", "4");
    command.pick(ref("r1", "f7"));
    expect(editors).toHaveLength(2);
    expect(editors[1]!.sets.at(-1)).toEqual({ taper: deg(4) });
  });
});

describe("the object an extrusion runs up to", () => {
  it("is set and cleared", () => {
    const { command, editor } = started();
    command.setExtent("toObject");
    command.setToObject({ kind: "originPlane", plane: "xy" });
    expect(editor.sets.at(-1)).toEqual({ toObject: { kind: "originPlane", plane: "xy" } });
    expect(command.getState().toObject).toEqual({ kind: "originPlane", plane: "xy" });
    command.setToObject(null);
    expect(command.getState().toObject).toBeNull();
  });
});

describe("the operations and their bodies", () => {
  it("passes the first body as the target and the others as moreTargets", () => {
    const { command, editor } = started();
    command.setOperation("cut");
    command.setTargets(["b1", "b2", "b3"]);
    expect(editor.sets.at(-1)).toEqual({ target: "b1", moreTargets: ["b2", "b3"] });
    expect(command.getState()).toMatchObject({ operation: "cut", target: "b1", moreTargets: ["b2", "b3"] });
    command.setTargets([]);
    expect(command.getState()).toMatchObject({ target: null, moreTargets: [] });
  });
});

describe("several areas", () => {
  it("adds an area with toggleRegion, takes it out again, and a plain click replaces the whole choice", () => {
    const { command, editor } = started();
    expect(command.toggleRegion(ref("r2"))).toBe("added");
    expect(command.toggleRegion(ref("r3"))).toBe("added");
    expect(command.getState()).toMatchObject({ profile: ref("r1"), regions: ["r2", "r3"] });
    expect(editor.sets.at(-1)).toEqual({ regions: ["r2", "r3"] });
    expect(command.toggleRegion(ref("r2"))).toBe("removed");
    expect(command.getState().regions).toEqual(["r3"]);
    command.pick(ref("r2"));
    expect(command.getState()).toMatchObject({ profile: ref("r2"), regions: [] });
    expect(editor.sets.at(-1)).toEqual({ region: "r2", regions: [] });
  });

  it("promotes the first further area when the main one is taken out, and keeps the last one", () => {
    const { command, editor } = started();
    expect(command.toggleRegion(ref("r1"))).toBe("kept");
    command.toggleRegion(ref("r2"));
    command.toggleRegion(ref("r3"));
    expect(command.toggleRegion(ref("r1"))).toBe("removed");
    expect(command.getState()).toMatchObject({ profile: ref("r2"), regions: ["r3"] });
    expect(editor.sets.at(-1)).toEqual({ region: "r2", regions: ["r3"] });
  });

  it("says so when the most areas one extrusion takes are chosen, and one can still be taken out", () => {
    const { command, editor } = started();
    editor.view = { ...editor.view, profiles: [...Array.from({ length: MAX_EXTRUDE_REGIONS }, (_, i) => area(`r${i + 1}`)), area("one more")] };
    // All but the last free place are filled through the editor in one go: thousands of single toggles take seconds (each one
    // looks through all areas), and only the two toggles around the limit say anything about it.
    editor.set({ regions: Array.from({ length: MAX_EXTRUDE_REGIONS - 2 }, (_, i) => `r${i + 2}`) });
    expect(command.getState().regions).toHaveLength(MAX_EXTRUDE_REGIONS - 2);
    // The primary area plus the further ones reach the limit exactly with this one; the next is refused.
    expect(command.toggleRegion(ref(`r${MAX_EXTRUDE_REGIONS}`))).toBe("added");
    expect(command.toggleRegion(ref("one more"))).toBe("tooMany");
    expect(command.getState().regions).toHaveLength(MAX_EXTRUDE_REGIONS - 1);
    expect(command.toggleRegion(ref("r2"))).toBe("removed");
    expect(command.toggleRegion(ref("one more"))).toBe("added");
  });

  it("does not take an area of another sketch", () => {
    const { command } = started();
    expect(command.toggleRegion(ref("r1", "f7"))).toBe("otherSketch");
    expect(command.getState().regions).toEqual([]);
  });

  it("drops a further area the sketch lost, like the main one, without guessing", () => {
    const { command, editor } = started();
    command.toggleRegion(ref("r2"));
    command.toggleRegion(ref("r3"));
    editor.view = { ...editor.view, profiles: [area("r1"), area("r3")] };
    editor.set({});
    expect(command.getState().regions).toEqual(["r3"]);
    expect(editor.sets.at(-1)).toEqual({ regions: ["r3"] });
  });
});

describe("a face input", () => {
  it("has the plain extents only", () => {
    const { command } = setup();
    command.begin({ kind: "face", face: { body: "b1", face: "f2:end" } });
    command.setExtent("twoSides");
    command.setExtent("toObject");
    expect(command.getState().form.extent).toBe("oneSide");
    command.setExtent("symmetric");
    expect(command.getState().form.extent).toBe("symmetric");
  });

  it("turns a two-sided choice back to one side when the input becomes a face", () => {
    const { command, editors } = setup();
    command.begin(ref("r1"));
    command.setExtent("twoSides");
    command.pickFace({ body: "b1", face: "f2:end" });
    expect(editors).toHaveLength(2);
    expect(command.getState().form.extent).toBe("oneSide");
    expect(command.getState()).toMatchObject({ face: { body: "b1", face: "f2:end" }, regions: [], extraErrors: [] });
  });
});

// The quick key of the Extrude command (E in both presets of the key map, keys/presets.ts): which key event is it, when the window leaves it alone, and
// what the selection hands the command to start with.
import { describe, expect, it } from "vitest";
import type { DialogOwner } from "../../../app/src/commands/workspace.ts";
import type { EditOutcome, ExtrudeEditor, ProfileView } from "../../../app/src/model/index.ts";
import { ExtrudeCommand } from "../../../app/src/steps/extrude/extrude-command.ts";
import { beginFromSketch, extrudeSeed, isExtrudeKey, menuIsOpen, type ExtrudeKeyContext, type ExtrudeKeyEvent } from "../../../app/src/steps/extrude/extrude-key.ts";
import type { CatalogueEntry } from "../../../app/src/screens/main/profile-catalogue.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";

// The character a US or German layout types for a key code ("KeyE" types "e"); a test may override it to model another layout.
const charOf = (code: string): string => (/^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : /^Digit\d$/.test(code) ? code.slice(5) : code);
const key = (code: string, over: Partial<ExtrudeKeyEvent> = {}): ExtrudeKeyEvent => ({
  key: charOf(code),
  code,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  ...over,
});
const free: ExtrudeKeyContext = { keysBelongToTarget: false, inert: false, menuOpen: false };

describe("isExtrudeKey", () => {
  it("a plain E, by the character the layout types (the key labelled E)", () => {
    expect(isExtrudeKey(key("KeyE"), free)).toBe(true);
    expect(isExtrudeKey(key("KeyE", { key: "E" }), free)).toBe(true);
    // A layout without Latin letters (Cyrillic "у" on the E key) falls back to the physical key.
    expect(isExtrudeKey(key("KeyE", { key: "у" }), free)).toBe(true);
  });

  it("follows the key map: another key once the user gave Extrude one", () => {
    const keys = { commandOf: (event: { key: string }) => (event.key === "x" ? "body:extrude" : null), chordOf: () => "X" };
    expect(isExtrudeKey(key("KeyX"), { ...free, keys })).toBe(true);
    expect(isExtrudeKey(key("KeyE"), { ...free, keys })).toBe(false);
  });

  it("is no other key", () => {
    for (const code of ["KeyW", "KeyD", "Digit3", "Enter", "Escape", "NumpadEnter", ""]) expect(isExtrudeKey(key(code), free)).toBe(false);
  });

  it("leaves E with Ctrl, Alt (also AltGr), Meta or Shift to other shortcuts", () => {
    for (const mod of ["ctrlKey", "altKey", "metaKey", "shiftKey"] as const) expect(isExtrudeKey(key("KeyE", { [mod]: true }), free)).toBe(false);
    expect(isExtrudeKey(key("KeyE", { ctrlKey: true, altKey: true }), free)).toBe(false);
  });

  it("leaves the key to a text field, a dialog, an open menu, an earlier handler and a held key", () => {
    expect(isExtrudeKey(key("KeyE"), { ...free, keysBelongToTarget: true })).toBe(false);
    expect(isExtrudeKey(key("KeyE"), { ...free, inert: true })).toBe(false);
    expect(isExtrudeKey(key("KeyE"), { ...free, menuOpen: true })).toBe(false);
    expect(isExtrudeKey(key("KeyE", { defaultPrevented: true }), free)).toBe(false);
    expect(isExtrudeKey(key("KeyE", { repeat: true }), free)).toBe(false);
  });
});

describe("menuIsOpen", () => {
  const root = (found: boolean): ParentNode => ({ querySelector: (selector: string) => (found && selector.includes("[role='menu']") ? {} : null) }) as unknown as ParentNode;
  it("sees an open menu or list by its role", () => {
    expect(menuIsOpen(root(true))).toBe(true);
    expect(menuIsOpen(root(false))).toBe(false);
  });
});

const frame = { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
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
const entries: CatalogueEntry[] = [
  { sketchId: "f1", name: "Skizze1", frame, profiles: [area("a"), area("b")] },
  { sketchId: "f3", name: "Skizze2", frame, profiles: [area("c")] },
  { sketchId: "f5", name: "Skizze3", frame, profiles: [area("d")] },
];
const line = (sketchId: string, entityId = 1): EntityRef => ({ kind: "sketch", sketchId, entityId });
const profile = (sketchId: string, regionId: string): EntityRef => ({ kind: "profile", sketchId, regionId });
const none = { kind: "none" } as const;
const planar = { name: "f1:end", plane: { point: { x: 0, y: 0, z: 5 }, normal: { x: 0, y: 0, z: 1 } } };
const curved = { name: "f1:side:l2" };
const lookup = (bodyId: string, faceId: number) => (bodyId === "b1" ? [planar, curved][faceId] : undefined);

describe("extrudeSeed", () => {
  it("a selected step of a sketch with one closed area starts with that area", () => {
    expect(extrudeSeed(entries, "f3", [])).toEqual({ kind: "profile", profile: { sketchId: "f3", regionId: "c" } });
  });

  it("a selected step of a sketch with several areas asks: none is chosen for the user", () => {
    expect(extrudeSeed(entries, "f1", [])).toEqual(none);
  });

  it("nothing selected, or a step that has no area in the catalogue, asks", () => {
    expect(extrudeSeed(entries, null, [])).toEqual(none);
    expect(extrudeSeed(entries, "f9", [])).toEqual(none);
    expect(extrudeSeed([], "f3", [])).toEqual(none);
  });

  it("lines of one sketch selected in the view are that sketch", () => {
    expect(extrudeSeed(entries, null, [line("f3", 1), line("f3", 2)])).toEqual({ kind: "profile", profile: { sketchId: "f3", regionId: "c" } });
    expect(extrudeSeed(entries, null, [line("f1")])).toEqual(none);
  });

  it("lines of several sketches selected in the view ask", () => {
    expect(extrudeSeed(entries, "f3", [line("f3"), line("f5")])).toEqual(none);
  });

  it("the view wins over the selected step when it names a sketch", () => {
    expect(extrudeSeed(entries, "f3", [line("f5")])).toEqual({ kind: "profile", profile: { sketchId: "f5", regionId: "d" } });
  });

  it("a selection in the view that names no sketch leaves the selected step in charge", () => {
    expect(extrudeSeed(entries, "f3", [{ kind: "body", bodyId: "b1" }])).toEqual({ kind: "profile", profile: { sketchId: "f3", regionId: "c" } });
  });

  it("one selected area starts with it, also inside a sketch with several", () => {
    expect(extrudeSeed(entries, null, [profile("f1", "b")])).toEqual({ kind: "profile", profile: { sketchId: "f1", regionId: "b" } });
    expect(extrudeSeed(entries, "f3", [profile("f1", "b")])).toEqual({ kind: "profile", profile: { sketchId: "f1", regionId: "b" } });
  });

  it("several areas selected, or an area the catalogue does not know, ask", () => {
    expect(extrudeSeed(entries, null, [profile("f1", "a"), profile("f1", "b")])).toEqual(none);
    expect(extrudeSeed(entries, "f3", [profile("f1", "zz")])).toEqual(none);
  });

  it("exactly one flat face of a body selected in the view starts the extrusion with that face (its persistent name, not the view index)", () => {
    expect(extrudeSeed(entries, null, [{ kind: "face", bodyId: "b1", faceId: 0 }], lookup)).toEqual({ kind: "face", face: { body: "b1", face: "f1:end" } });
    // The face wins over a selected sketch step: the selection in the view is what the user just did.
    expect(extrudeSeed(entries, "f3", [{ kind: "face", bodyId: "b1", faceId: 0 }], lookup)).toEqual({ kind: "face", face: { body: "b1", face: "f1:end" } });
  });

  it("a face that is not flat is refused with a reason instead of starting", () => {
    expect(extrudeSeed(entries, null, [{ kind: "face", bodyId: "b1", faceId: 1 }], lookup)).toEqual({ kind: "none", refused: "notPlanar" });
  });

  it("several faces, a face with something else, an unknown face or no lookup ask (nothing is guessed)", () => {
    expect(extrudeSeed(entries, null, [{ kind: "face", bodyId: "b1", faceId: 0 }, { kind: "face", bodyId: "b1", faceId: 1 }], lookup)).toEqual(none);
    expect(extrudeSeed(entries, null, [{ kind: "face", bodyId: "b1", faceId: 0 }, line("f3")], lookup)).toEqual(none);
    expect(extrudeSeed(entries, "f3", [{ kind: "face", bodyId: "b9", faceId: 0 }], lookup)).toEqual(none);
    expect(extrudeSeed(entries, null, [{ kind: "face", bodyId: "b1", faceId: 0 }])).toEqual(none);
  });
});

describe("beginFromSketch", () => {
  const editor = (id: string): ExtrudeEditor => ({
    featureId: id,
    getView: () => ({ featureId: id, name: id, bodyId: "b", sketch: "f1", frame: null, params: { region: "r1", extent: "oneSide", distance: { value: 0, unit: "mm" } }, profiles: null, step: null, pending: false }),
    subscribe: () => () => {},
    set: () => {},
    commit: (): Promise<EditOutcome> => Promise.resolve({ ok: true }),
    cancel: () => {},
  });
  const model = {
    startExtrude: () => editor("e1"),
    startFaceExtrude: () => editor("e2"),
    editExtrude: () => editor("e3"),
  };
  const start = { kind: "profile" as const, profile: { sketchId: "f1", regionId: "r1" } };

  it("turns the camera once the command has started", () => {
    const command = new ExtrudeCommand(model, { decimalComma: false });
    let turns = 0;
    expect(beginFromSketch(command, start, () => turns++)).toBe(true);
    expect(command.active).toBe(true);
    expect(turns).toBe(1);
  });

  it("leaves the camera alone while the workspace refuses the command (another dialog or a gesture holds the preview)", () => {
    const refusing: DialogOwner = { claimDialog: () => null };
    const command = new ExtrudeCommand(model, { decimalComma: false }, refusing);
    let turns = 0;
    expect(beginFromSketch(command, start, () => turns++)).toBe(false);
    expect(command.active).toBe(false);
    expect(turns).toBe(0);
  });

  it("asks for an area when there are several, and turns the camera too; no turn is asked for without one", () => {
    const command = new ExtrudeCommand(model, { decimalComma: false });
    let turns = 0;
    expect(beginFromSketch(command, null, () => turns++)).toBe(true);
    expect(command.getState().phase).toBe("pick");
    expect(turns).toBe(1);
    command.cancel();
    expect(beginFromSketch(command, null, null)).toBe(true);
  });
});

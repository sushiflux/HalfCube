// The mouse buttons of the view: what a press does, the conflicts, the stored form, which keys count as held, and what the key map knows of them.
import { describe, expect, it } from "vitest";
import { checkKey, keyOf, resetKey, type KeymapState } from "../../../app/src/keys/keymap.ts";
import {
  checkMouseBinding,
  classifyMousePress,
  DEFAULT_MOUSE_BINDINGS,
  formatMouseBinding,
  heldCommandKeys,
  HOLD_KEYS,
  mouseBindingsOf,
  MOUSE_BINDING_TEXTS,
  NOTHING_HELD,
  parseMouseBinding,
  stepKeyOf,
  stepsHeld,
  withMouseBinding,
  type Held,
  type MouseBindings,
} from "../../../app/src/keys/mouse-binding.ts";
import { HeldKeys, type HeldEvent } from "../../../app/src/keys/mouse-input.ts";
import { MAX_SETTING_VALUE_LENGTH } from "../../../app/src/prefs/setting-keys.ts";

const b = (text: string) => parseMouseBinding(text)!;
const set = (orbit: string, pan = "Middle", ring = "Right"): MouseBindings => ({ orbit: b(orbit), pan: b(pan), ring: b(ring) });
const held = (over: Partial<Held>): Held => ({ ...NOTHING_HELD, ...over });
const noCommands = (): string[] => [];

describe("what a press does", () => {
  it("by default: middle pans, Shift + middle orbits, right opens the ring menu, left is no mouse combination", () => {
    const d = DEFAULT_MOUSE_BINDINGS;
    expect(classifyMousePress(d, "Middle", NOTHING_HELD)).toEqual({ action: "pan", deferred: false });
    expect(classifyMousePress(d, "Middle", held({ shift: true }))).toEqual({ action: "orbit", deferred: false });
    expect(classifyMousePress(d, "Right", NOTHING_HELD)?.action).toBe("ring");
    for (const h of [NOTHING_HELD, held({ shift: true }), held({ ctrl: true })]) expect(classifyMousePress(d, "Left", h)).toBeNull();
    expect(classifyMousePress(d, "Back", NOTHING_HELD)).toBeNull();
  });

  it("further held keys do not matter: Ctrl makes steps, AltGr shows the see-through look", () => {
    expect(classifyMousePress(DEFAULT_MOUSE_BINDINGS, "Middle", held({ shift: true, ctrl: true }))?.action).toBe("orbit");
    expect(classifyMousePress(DEFAULT_MOUSE_BINDINGS, "Middle", held({ shift: true, altGr: true }))?.action).toBe("orbit");
  });

  it("Alt + left orbits and Alt + Shift + left pans beside every own choice, unless one of them is on Alt + left", () => {
    for (const bindings of [DEFAULT_MOUSE_BINDINGS, set("Ctrl+Left"), set("Right", "Middle", "Shift+Middle")]) {
      expect(classifyMousePress(bindings, "Left", held({ alt: true }))).toEqual({ action: "orbit", deferred: false });
      expect(classifyMousePress(bindings, "Left", held({ alt: true, shift: true }))?.action).toBe("pan");
    }
    expect(classifyMousePress(set("Shift+Middle", "Alt+Left"), "Left", held({ alt: true }))?.action).toBe("pan");
  });

  it("left and right presses stay a click until the pointer moves", () => {
    expect(classifyMousePress(set("Ctrl+Left"), "Left", held({ ctrl: true }))).toEqual({ action: "orbit", deferred: true });
    expect(classifyMousePress(set("D+Right"), "Right", held({ keys: new Set(["D"]) }))).toEqual({ action: "orbit", deferred: true });
    expect(classifyMousePress(set("D+Right"), "Right", NOTHING_HELD)?.action).toBe("ring");
  });

  it("AltGr is neither Ctrl nor Alt of a combination; alone with the left button it orbits like Alt", () => {
    const altGr = held({ altGr: true });
    expect(classifyMousePress(set("Shift+Middle", "Ctrl+Left"), "Left", altGr)).toEqual({ action: "orbit", deferred: false });
    expect(classifyMousePress(set("Shift+Middle", "Alt+Left"), "Left", altGr)?.action).toBe("orbit");
    expect(classifyMousePress(set("Shift+Middle", "AltGr+Left"), "Left", altGr)?.action).toBe("pan");
    expect(classifyMousePress(set("AltGr+Left"), "Left", held({ ctrl: true }))).toBeNull();
  });
});

describe("steps", () => {
  it("are on Ctrl, and on Shift when Ctrl or AltGr is already held for orbiting", () => {
    expect(stepKeyOf(DEFAULT_MOUSE_BINDINGS)).toBe("Ctrl");
    expect(stepKeyOf(set("D+Right"))).toBe("Ctrl");
    expect(stepKeyOf(set("Ctrl+Left"))).toBe("Shift");
    expect(stepKeyOf(set("AltGr+Middle"))).toBe("Shift");
    expect(stepsHeld(set("Ctrl+Left"), held({ ctrl: true }))).toBe(false);
    expect(stepsHeld(set("Ctrl+Left"), held({ ctrl: true, shift: true }))).toBe(true);
  });

  it("can be reached with every combination: the step key never changes what the press does", () => {
    for (const text of MOUSE_BINDING_TEXTS) {
      const bindings = withMouseBinding(DEFAULT_MOUSE_BINDINGS, "orbit", b(text));
      const { hold, button } = bindings.orbit;
      const mods = { Shift: "shift", Ctrl: "ctrl", Alt: "alt", AltGr: "altGr" } as Record<string, keyof Held>;
      const base: Partial<Held> = hold === null ? {} : mods[hold] ? { [mods[hold]]: true } : { keys: new Set([hold]) };
      // The step key comes after the press, so only the press itself has to be the orbit.
      expect([text, classifyMousePress(bindings, button, held(base))?.action]).toEqual([text, "orbit"]);
      expect([text, stepsHeld(bindings, held(base))]).toEqual([text, false]);
    }
  });
});

describe("conflicts", () => {
  const check = (action: "orbit" | "pan" | "ring", text: string, bindings = DEFAULT_MOUSE_BINDINGS, commands: (key: string) => readonly string[] = noCommands) =>
    checkMouseBinding(bindings, action, b(text), commands);

  it("the left button alone is refused, and the ring menu takes no left button", () => {
    expect(checkMouseBinding(DEFAULT_MOUSE_BINDINGS, "orbit", { hold: null, button: "Left" }, noCommands)).toEqual({ kind: "left" });
    expect(check("ring", "Ctrl+Left")).toEqual({ kind: "ringLeft" });
  });

  it("fixed keys are refused with their reason", () => {
    for (const [key, reason] of [["Space", "space"], ["1", "digits"], ["Enter", "enter"], ["Escape", "escape"], ["Delete", "delete"], ["ArrowLeft", "arrows"]] as const)
      expect(checkMouseBinding(DEFAULT_MOUSE_BINDINGS, "orbit", { hold: key, button: "Right" }, noCommands)).toEqual({ kind: "reserved", reason });
  });

  it("another mouse action that has the combination is named, and swapping exchanges the two", () => {
    expect(check("orbit", "Middle")).toEqual({ kind: "taken", by: "pan" });
    expect(check("orbit", "Right")).toEqual({ kind: "taken", by: "ring" });
    expect(withMouseBinding(DEFAULT_MOUSE_BINDINGS, "orbit", b("Middle"))).toEqual(set("Middle", "Shift+Middle"));
    expect(withMouseBinding(DEFAULT_MOUSE_BINDINGS, "orbit", b("Right"))).toEqual(set("Right", "Middle", "Shift+Middle"));
  });

  it("a swap that would put the ring menu on the left button gives it a free place instead", () => {
    const next = withMouseBinding(set("Ctrl+Left"), "orbit", b("Right"));
    expect(next).toEqual(set("Right", "Middle", "Shift+Right"));
  });

  it("what lies under a combination otherwise is named and can be accepted", () => {
    expect(check("orbit", "Ctrl+Left")).toEqual({ kind: "overlap", with: { kind: "select", hold: "Ctrl" } });
    expect(check("orbit", "Shift+Left")).toEqual({ kind: "overlap", with: { kind: "select", hold: "Shift" } });
    expect(check("orbit", "AltGr+Middle")).toEqual({ kind: "overlap", with: { kind: "seeThrough" } });
    expect(check("orbit", "Back")).toEqual({ kind: "overlap", with: { kind: "history", button: "Back" } });
    expect(check("pan", "Alt+Left")).toEqual({ kind: "overlap", with: { kind: "altOrbit" } });
    expect(check("orbit", "E+Right", DEFAULT_MOUSE_BINDINGS, () => ["Extrudieren"])).toEqual({ kind: "overlap", with: { kind: "command", key: "E", commands: ["Extrudieren"] } });
  });

  it("the own combination is no change, an unused one is free", () => {
    expect(check("orbit", "Shift+Middle")).toEqual({ kind: "same" });
    for (const text of ["Alt+Left", "Ctrl+Middle", "Y+Right", "Shift+Right"]) expect([text, check("orbit", text).kind]).toEqual([text, "free"]);
  });
});

describe("the stored form", () => {
  it("every text reads back as itself and fits the settings file", () => {
    expect(new Set(MOUSE_BINDING_TEXTS).size).toBe(MOUSE_BINDING_TEXTS.length);
    for (const text of MOUSE_BINDING_TEXTS) {
      expect(formatMouseBinding(b(text))).toBe(text);
      expect(text.length).toBeLessThan(MAX_SETTING_VALUE_LENGTH);
    }
    expect(HOLD_KEYS.slice(0, 4)).toEqual(["Shift", "Ctrl", "Alt", "AltGr"]);
  });

  it("refuses the plain left button, fixed keys and anything else", () => {
    for (const text of ["Left", "Space+Left", "1+Right", "Shift+Ctrl+Middle", "", "Wheel", "Middle+Shift", "+Middle"]) expect([text, parseMouseBinding(text)]).toEqual([text, null]);
  });

  it("a damaged or contradictory set is the default as a whole", () => {
    const texts = (orbit: string, pan: string, ring: string) => mouseBindingsOf({ orbit, pan, ring });
    expect(texts("D+Right", "Middle", "Right")).toEqual(set("D+Right"));
    for (const bad of [texts("Left", "Middle", "Right"), texts("Middle", "Middle", "Right"), texts("Right", "Middle", "Right"), texts("Shift+Middle", "Middle", "Ctrl+Left")]) expect(bad).toEqual(DEFAULT_MOUSE_BINDINGS);
  });
});

describe("which keys are held", () => {
  const event = (type: string, over: Partial<HeldEvent> & { graph?: boolean } = {}): HeldEvent => ({ type, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...over, getModifierState: (key) => key === "AltGraph" && over.graph === true });

  it("a letter from its press to its release, also with the repeats of the keyboard", () => {
    const keys = new HeldKeys();
    for (let i = 0; i < 3; i++) keys.handle(event("keydown", { key: "d", code: "KeyD" }));
    keys.handle(event("pointermove"));
    expect([...keys.held.keys]).toEqual(["D"]);
    keys.handle(event("keyup", { key: "d", code: "KeyD" }));
    expect(keys.held.keys.size).toBe(0);
  });

  it("not a letter that is typed into a field, and nothing after the window lost the focus", () => {
    const keys = new HeldKeys();
    keys.handle(event("keydown", { key: "d", code: "KeyD" }), true);
    expect(keys.held.keys.size).toBe(0);
    keys.handle(event("keydown", { key: "F8", code: "F8" }), true);
    expect([...keys.held.keys]).toEqual(["F8"]);
    keys.clear();
    expect(keys.held).toEqual(NOTHING_HELD);
  });

  it("AltGr as Windows reports it (left Ctrl, then the right Alt key) is AltGr alone", () => {
    const keys = new HeldKeys();
    keys.handle(event("keydown", { key: "Control", code: "ControlLeft", ctrlKey: true }));
    keys.handle(event("keydown", { key: "AltGraph", code: "AltRight", ctrlKey: true, altKey: true, graph: true }));
    keys.handle(event("pointerdown", { ctrlKey: true, altKey: true, graph: true }));
    expect(keys.held).toEqual(held({ altGr: true }));
    keys.handle(event("keyup", { key: "AltGraph", code: "AltRight", ctrlKey: true }));
    keys.handle(event("keyup", { key: "Control", code: "ControlLeft" }));
    expect(keys.held).toEqual(NOTHING_HELD);
  });

  it("the left Alt key with Ctrl is both, and a right Alt key without AltGr counts as AltGr too", () => {
    const keys = new HeldKeys();
    keys.handle(event("keydown", { key: "Alt", code: "AltLeft", altKey: true }));
    keys.handle(event("pointerdown", { altKey: true, ctrlKey: true }));
    expect(keys.held).toEqual(held({ ctrl: true, alt: true }));
    keys.clear();
    keys.handle(event("keydown", { key: "Alt", code: "AltRight", altKey: true }));
    expect(keys.held).toEqual(held({ altGr: true }));
    // A release that never came: the next event without Alt ends it.
    keys.handle(event("pointermove"));
    expect(keys.held.altGr).toBe(false);
  });
});

describe("the key map", () => {
  const commands = [{ id: "body:extrude", scope: "global" as const }, { id: "body:hole", scope: "body" as const }];
  const mouse = heldCommandKeys(set("E+Right"));
  const state: KeymapState = { preset: "standard", overrides: {}, mouse };

  it("a key that is held for the mouse starts no command, and has its command again afterwards", () => {
    expect(mouse).toEqual(["E"]);
    expect(heldCommandKeys(DEFAULT_MOUSE_BINDINGS)).toEqual([]);
    expect(keyOf({ preset: "standard", overrides: {} }, commands, "body:extrude")).toBe("E");
    expect(keyOf(state, commands, "body:extrude")).toBe("");
  });

  it("cannot be given to a command, and resetting a command does not bring it back", () => {
    expect(checkKey(state, commands, "body:hole", "E")).toEqual({ kind: "reserved", reason: "mouse" });
    const result = resetKey({ ...state, overrides: { "body:extrude": "X" } }, commands, "body:extrude");
    expect("state" in result && keyOf(result.state, commands, "body:extrude")).toBe("");
  });
});

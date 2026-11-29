// Which key events are the saved-view keys, and when the window leaves them alone.
import { describe, expect, it } from "vitest";
import { digitOf, viewKeyAction, type ViewKeyContext, type ViewKeyEvent } from "../../../app/src/screens/main/view-keys.ts";

const key = (code: string, over: Partial<ViewKeyEvent> = {}): ViewKeyEvent => ({
  code,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  ...over,
});
const free: ViewKeyContext = { keysBelongToTarget: false, inert: false, sketchToolRunning: false };

describe("digitOf", () => {
  it("reads the digit row and the number pad by the physical key", () => {
    for (let d = 0; d <= 9; d++) {
      expect(digitOf(`Digit${d}`)).toBe(String(d));
      expect(digitOf(`Numpad${d}`)).toBe(String(d));
    }
  });
  it("knows nothing else", () => {
    for (const code of ["KeyA", "Minus", "NumpadAdd", "Digit", "Digit10", "F3", "", "digit3", "xDigit3"]) expect(digitOf(code)).toBeNull();
  });
});

describe("viewKeyAction", () => {
  it("a digit alone recalls and Ctrl + digit saves, on the digit row and the number pad", () => {
    expect(viewKeyAction(key("Digit3"), free)).toEqual({ kind: "recall", key: "3" });
    expect(viewKeyAction(key("Numpad3"), free)).toEqual({ kind: "recall", key: "3" });
    expect(viewKeyAction(key("Digit0", { ctrlKey: true }), free)).toEqual({ kind: "save", key: "0" });
    expect(viewKeyAction(key("Numpad9", { ctrlKey: true }), free)).toEqual({ kind: "save", key: "9" });
  });

  it("leaves a key with Alt (also AltGr), Meta or Shift to other shortcuts", () => {
    for (const mod of ["altKey", "metaKey", "shiftKey"] as const) {
      expect(viewKeyAction(key("Digit3", { [mod]: true }), free)).toBeNull();
      expect(viewKeyAction(key("Digit3", { [mod]: true, ctrlKey: true }), free)).toBeNull();
    }
  });

  it("is not a view key when the key belongs to a text field or a dialog: neither save nor recall", () => {
    const typing = { ...free, keysBelongToTarget: true };
    expect(viewKeyAction(key("Digit3"), typing)).toBeNull();
    expect(viewKeyAction(key("Digit3", { ctrlKey: true }), typing)).toBeNull();
  });

  it("is not a view key under a modal dialog (the page is inert)", () => {
    expect(viewKeyAction(key("Digit3"), { ...free, inert: true })).toBeNull();
    expect(viewKeyAction(key("Digit3", { ctrlKey: true }), { ...free, inert: true })).toBeNull();
  });

  it("ignores a held key and a key an earlier handler took", () => {
    expect(viewKeyAction(key("Digit3", { repeat: true }), free)).toBeNull();
    expect(viewKeyAction(key("Digit3", { ctrlKey: true, repeat: true }), free)).toBeNull();
    expect(viewKeyAction(key("Digit3", { defaultPrevented: true }), free)).toBeNull();
  });

  it("while a sketch tool runs the digit alone is a typed value, but Ctrl + digit still saves", () => {
    const sketching = { ...free, sketchToolRunning: true };
    expect(viewKeyAction(key("Digit3"), sketching)).toBeNull();
    expect(viewKeyAction(key("Numpad3"), sketching)).toBeNull();
    expect(viewKeyAction(key("Digit3", { ctrlKey: true }), sketching)).toEqual({ kind: "save", key: "3" });
  });

  it("ignores every other key", () => {
    expect(viewKeyAction(key("KeyZ", { ctrlKey: true }), free)).toBeNull();
    expect(viewKeyAction(key("Escape"), free)).toBeNull();
  });
});

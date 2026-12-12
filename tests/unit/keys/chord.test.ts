// Reading a key press as a chord (keys/chord.ts): letters by the character the layout types (so the German QWERTZ Z and Y are the keys labelled so),
// digits by the physical key, AltGr-typed punctuation as the plain character, modifiers alone ignored, and the chord text and its words.
import { describe, expect, it } from "vitest";
import { chordOf, formatChord, isChordText, parseChord, readChord, type KeyInput } from "../../../app/src/keys/chord.ts";
import { chordLabel, chordParts } from "../../../app/src/keys/chord-label.ts";

const press = (key: string, code: string, over: Partial<KeyInput> = {}): KeyInput => ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...over });

describe("reading a key press", () => {
  it("names a letter by the character, upper case, also with Shift", () => {
    expect(chordOf(press("e", "KeyE"))).toBe("E");
    expect(chordOf(press("F", "KeyF", { shiftKey: true }))).toBe("Shift+F");
    expect(chordOf(press("ä", "Quote"))).toBe("Ä");
  });

  it("on German QWERTZ the key labelled Z (code KeyY) is Z: Ctrl+Z undoes there, as printed on the key", () => {
    expect(chordOf(press("z", "KeyY", { ctrlKey: true }))).toBe("Ctrl+Z");
    expect(chordOf(press("y", "KeyZ", { ctrlKey: true }))).toBe("Ctrl+Y");
    expect(chordOf(press("Z", "KeyY", { ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+Z");
  });

  it("falls back to the place of the key for a layout without Latin letters", () => {
    expect(chordOf(press("у", "KeyE"))).toBe("E");
    expect(chordOf(press("с", "KeyC", { ctrlKey: true }))).toBe("Ctrl+C");
  });

  it("names a digit by the physical key (Shift on German types a sign there), also on the number block", () => {
    expect(chordOf(press("3", "Digit3"))).toBe("3");
    expect(chordOf(press("§", "Digit3", { shiftKey: true }))).toBe("Shift+3");
    expect(chordOf(press("7", "Numpad7"))).toBe("7");
    expect(chordOf(press("1", "Digit1", { ctrlKey: true }))).toBe("Ctrl+1");
  });

  it("names the named keys and the function keys; Meta counts as Ctrl", () => {
    expect(chordOf(press(" ", "Space"))).toBe("Space");
    expect(chordOf(press("Escape", "Escape"))).toBe("Escape");
    expect(chordOf(press("F2", "F2"))).toBe("F2");
    expect(chordOf(press("ArrowLeft", "ArrowLeft", { shiftKey: true }))).toBe("Shift+ArrowLeft");
    expect(chordOf(press("s", "KeyS", { metaKey: true }))).toBe("Ctrl+S");
  });

  it("takes a punctuation character typed with AltGr (Ctrl and Alt together) as the plain character", () => {
    expect(chordOf(press("[", "Digit8", { ctrlKey: true, altKey: true }))).toBe("[");
    expect(chordOf(press("]", "BracketRight"))).toBe("]");
    expect(chordOf(press("+", "BracketRight"))).toBe("+");
  });

  it("ignores a modifier alone and refuses a key no chord can name", () => {
    for (const key of ["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]) expect(readChord(press(key, key))).toEqual({ kind: "modifier" });
    expect(readChord(press("Dead", "Backquote"))).toEqual({ kind: "unsupported" });
    expect(readChord(press("Unidentified", ""))).toEqual({ kind: "unsupported" });
    expect(chordOf(press("Shift", "ShiftLeft"))).toBeNull();
  });
});

describe("the chord text", () => {
  it("is modifiers in a fixed order and the key, joined with +; the key may be + itself", () => {
    expect(formatChord({ modifiers: ["Ctrl", "Shift"], key: "S" })).toBe("Ctrl+Shift+S");
    expect(parseChord("Ctrl+Shift+S")).toEqual({ modifiers: ["Ctrl", "Shift"], key: "S" });
    expect(parseChord("+")).toEqual({ modifiers: [], key: "+" });
    expect(parseChord("Ctrl++")).toEqual({ modifiers: ["Ctrl"], key: "+" });
  });

  it("refuses everything else", () => {
    for (const text of ["", "e", "Shift+Ctrl+S", "Ctrl+Ctrl+S", "Ctrl+", "HH", "Super+E", "x".repeat(30), 7, null]) expect([text, isChordText(text)]).toEqual([text, false]);
  });

  it("shows the words of each language on the key caps", () => {
    expect(chordParts("Ctrl+Shift+S", "de")).toEqual(["Strg", "Umschalt", "S"]);
    expect(chordParts("Ctrl+Shift+S", "en")).toEqual(["Ctrl", "Shift", "S"]);
    expect(chordLabel("Space", "de")).toBe("Leertaste");
    expect(chordLabel("Delete", "en")).toBe("Del");
    expect(chordLabel("", "de")).toBe("");
  });
});

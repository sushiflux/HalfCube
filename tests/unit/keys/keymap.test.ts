// The key map as a pure model (keys/keymap.ts) and its two presets (keys/presets.ts): conflicts only within overlapping scopes, take away and swap,
// a reset that asks instead of overwriting, own changes that survive a preset switch, and the fixed keys no command can take.
import { describe, expect, it } from "vitest";
import { keyCommands } from "../../../app/src/keys/key-commands.ts";
import {
  bindingsOf,
  canSwap,
  changedCount,
  checkKey,
  commandAt,
  droppedPresetKeys,
  isChanged,
  keyOf,
  resetAllKeys,
  resetKey,
  resolveConflict,
  scopesOverlap,
  setKey,
  switchPreset,
  type KeyCommandScope,
  type KeymapState,
} from "../../../app/src/keys/keymap.ts";
import { KEY_PRESETS, reservedOf } from "../../../app/src/keys/keymap-schema.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

// A small list in the shape of the real one: extrude works everywhere, the sketch tools in a sketch, the rest in 3D.
const commands: KeyCommandScope[] = [
  { id: "body:extrude", scope: "global" },
  { id: "body:hole", scope: "body" },
  { id: "body:fillet", scope: "body" },
  { id: "body:pressPull", scope: "body" },
  { id: "body:move", scope: "body" },
  { id: "body:measure", scope: "body" },
  { id: "search:open", scope: "global" },
  { id: "sketch:line", scope: "sketch" },
  { id: "sketch:rectangle", scope: "sketch" },
  { id: "sketch:circle", scope: "sketch" },
  { id: "sketch:dimension", scope: "sketch" },
  { id: "sketch:trim", scope: "sketch" },
  { id: "sketch:offset", scope: "sketch" },
  { id: "select:nextTool", scope: "body" },
  { id: "select:filters", scope: "body" },
];
const standard: KeymapState = { preset: "standard", overrides: {} };
const fusion: KeymapState = { preset: "fusion", overrides: {} };

describe("the presets", () => {
  it("the standard preset holds E, S, L, R, C, D, the sketch letters A, P, B, T, O, M, F, J, W, Shift+F, Shift+X, [ and ], and P to play an animation", () => {
    expect(PRESETS.standard).toEqual({
      "body:extrude": "E",
      "search:open": "S",
      "sketch:line": "L",
      "sketch:rectangle": "R",
      "sketch:circle": "C",
      "sketch:dimension": "D",
      "sketch:arc3p": "A",
      "sketch:polygonInner": "P",
      "sketch:splineFit": "B",
      "sketch:trim": "T",
      "sketch:offset": "O",
      "sketch:mirror": "M",
      "sketch:fillet": "F",
      "sketch:project": "J",
      "select:nextTool": "W",
      "select:filters": "Shift+F",
      "select:through": "Shift+X",
      "select:brushSmaller": "[",
      "select:brushBigger": "]",
      "animation:play": "P",
    });
  });

  it("Fusion-like adds H, Q, F, M, I in 3D and keeps every standard key (T and O of a sketch are standard keys now)", () => {
    expect(PRESETS.fusion).toEqual({ ...PRESETS.standard, "body:hole": "H", "body:pressPull": "Q", "body:fillet": "F", "body:move": "M", "body:measure": "I" });
  });

  it("the sketch letters are single plain letters, each used once in a sketch, none on a global or reserved key, and never a Shift or Ctrl chord", () => {
    const real = keyCommands();
    const scope = (id: string) => real.find((c) => c.id === id)?.scope;
    for (const preset of KEY_PRESETS) {
      const sketchChords = Object.entries(PRESETS[preset]).filter(([id]) => scope(id) === "sketch");
      expect(sketchChords.map(([id]) => id).sort()).toEqual(
        ["arc3p", "circle", "dimension", "fillet", "line", "mirror", "offset", "polygonInner", "project", "rectangle", "splineFit", "trim"].map((t) => `sketch:${t}`).sort(),
      );
      const chords = sketchChords.map(([, chord]) => chord);
      expect(new Set(chords).size).toBe(chords.length);
      for (const chord of chords) expect(chord).toMatch(/^[A-Z]$/);
      const global = Object.entries(PRESETS[preset]).filter(([id]) => scope(id) === "global").map(([, chord]) => chord);
      for (const chord of chords) expect(global).not.toContain(chord);
    }
  });

  it("a letter of a sketch tool starts it only in an open sketch; in 3D the same letter is free for a 3D command", () => {
    expect(commandAt(standard, commands, "T", "sketch")).toBe("sketch:trim");
    expect(commandAt(standard, commands, "T", "body")).toBeNull();
    expect(checkKey(standard, commands, "body:hole", "T")).toEqual({ kind: "free" });
  });

  it("every preset names only real commands of the list, has no fixed key and no conflict", () => {
    const real = keyCommands();
    const ids = new Set(real.map((c) => c.id));
    for (const preset of KEY_PRESETS) {
      for (const [id, chord] of Object.entries(PRESETS[preset])) {
        expect([preset, id, ids.has(id), reservedOf(chord)]).toEqual([preset, id, true, null]);
        expect([preset, id, checkKey({ preset, overrides: {} }, real, id, chord).kind]).toEqual([preset, id, "same"]);
      }
    }
  });

  it("the list of commands has unique ids and puts Extrude and the search everywhere, the selection in 3D", () => {
    const real = keyCommands();
    expect(new Set(real.map((c) => c.id)).size).toBe(real.length);
    const scope = (id: string) => real.find((c) => c.id === id)?.scope;
    expect([scope("body:extrude"), scope("search:open"), scope("select:nextTool"), scope("body:hole"), scope("sketch:line")]).toEqual(["global", "global", "body", "body", "sketch"]);
  });
});

describe("scopes and conflicts", () => {
  it("3D and sketch do not overlap; everywhere overlaps both", () => {
    expect(scopesOverlap("body", "sketch")).toBe(false);
    expect(scopesOverlap("body", "body")).toBe(true);
    expect(scopesOverlap("global", "sketch")).toBe(true);
    expect(scopesOverlap("body", "global")).toBe(true);
  });

  it("a 3D command may share a key with a sketch command; the active place decides", () => {
    const state = setKey(standard, "body:hole", "L");
    expect(checkKey(standard, commands, "body:hole", "L")).toEqual({ kind: "free" });
    expect(commandAt(state, commands, "L", "body")).toBe("body:hole");
    expect(commandAt(state, commands, "L", "sketch")).toBe("sketch:line");
  });

  it("a key in an overlapping scope is a conflict and names who has it", () => {
    expect(checkKey(standard, commands, "body:hole", "W")).toEqual({ kind: "conflict", with: ["select:nextTool"] });
    // The search works everywhere: its key clashes with a 3D and with a sketch command.
    expect(checkKey(standard, commands, "search:open", "L")).toEqual({ kind: "conflict", with: ["sketch:line"] });
    expect(checkKey(standard, commands, "body:extrude", "E")).toEqual({ kind: "same" });
  });

  it("refuses the fixed keys with their reason", () => {
    expect(checkKey(standard, commands, "body:hole", "Space")).toEqual({ kind: "reserved", reason: "space" });
    expect(checkKey(standard, commands, "body:hole", "4")).toEqual({ kind: "reserved", reason: "digits" });
    expect(checkKey(standard, commands, "body:hole", "Ctrl+4")).toEqual({ kind: "reserved", reason: "ctrlDigits" });
    expect(checkKey(standard, commands, "body:hole", "Ctrl+Z")).toEqual({ kind: "reserved", reason: "ctrl" });
    expect(checkKey(standard, commands, "body:hole", "Ctrl+Shift+S")).toEqual({ kind: "reserved", reason: "ctrl" });
    expect(checkKey(standard, commands, "body:hole", "Escape")).toEqual({ kind: "reserved", reason: "escape" });
    expect(checkKey(standard, commands, "body:hole", "Alt+H")).toEqual({ kind: "reserved", reason: "alt" });
    expect(checkKey(standard, commands, "body:hole", "Delete")).toEqual({ kind: "reserved", reason: "delete" });
    expect(checkKey(standard, commands, "body:hole", "F2")).toEqual({ kind: "reserved", reason: "rename" });
    // Other Ctrl chords are free.
    expect(checkKey(standard, commands, "body:hole", "Ctrl+H")).toEqual({ kind: "free" });
  });
});

describe("answering a conflict", () => {
  it("take away: the other command keeps no key, the command gets it", () => {
    const next = resolveConflict(standard, commands, { id: "body:hole", chord: "W", with: ["select:nextTool"] }, "take")!;
    expect([keyOf(next, commands, "body:hole"), keyOf(next, commands, "select:nextTool")]).toEqual(["W", ""]);
    expect(next.overrides).toEqual({ "body:hole": "W", "select:nextTool": "" });
  });

  it("swap: the other command gets the command's old key", () => {
    const pending = { id: "select:filters", chord: "W", with: ["select:nextTool"] };
    expect(canSwap(standard, commands, pending)).toBe(true);
    const next = resolveConflict(standard, commands, pending, "swap")!;
    expect([keyOf(next, commands, "select:filters"), keyOf(next, commands, "select:nextTool")]).toEqual(["W", "Shift+F"]);
  });

  it("no swap when the command has no key now, or when several commands have the key", () => {
    const noKey = { id: "body:hole", chord: "W", with: ["select:nextTool"] };
    expect(canSwap(standard, commands, noKey)).toBe(false);
    expect(resolveConflict(standard, commands, noKey, "swap")).toBeNull();
    expect(canSwap(standard, commands, { id: "search:open", chord: "L", with: ["sketch:line", "body:hole"] })).toBe(false);
  });

  it("no swap when the old key would clash with a third command in the other one's place", () => {
    // Line (sketch, L) wants E of Extrude (everywhere): Extrude would get L, which only Line itself has, so they may swap.
    expect(canSwap(standard, commands, { id: "sketch:line", chord: "E", with: ["body:extrude"] })).toBe(true);
    // With Hole on R in 3D, Rectangle (R) wants S of the search: the search (everywhere) would get R, which Hole has too, so no swap.
    const state = setKey(standard, "body:hole", "R");
    expect(canSwap(state, commands, { id: "sketch:rectangle", chord: "S", with: ["search:open"] })).toBe(false);
  });
});

describe("own changes", () => {
  it("a change equal to the preset is no change; changed rows are counted", () => {
    const a = setKey(standard, "body:hole", "H");
    expect([isChanged(a, "body:hole"), changedCount(a, commands)]).toEqual([true, 1]);
    expect(setKey(a, "body:hole", "").overrides).toEqual({});
    const b = setKey(standard, "body:extrude", "");
    expect([keyOf(b, commands, "body:extrude"), isChanged(b, "body:extrude")]).toEqual(["", true]);
    expect(setKey(b, "body:extrude", "E").overrides).toEqual({});
  });

  it("survive a preset switch; one equal to the new preset is no change any more", () => {
    const own = setKey(setKey(standard, "body:extrude", "X"), "body:hole", "H");
    const next = switchPreset(own, "fusion");
    expect(next).toEqual({ preset: "fusion", overrides: { "body:extrude": "X" } });
    expect([keyOf(next, commands, "body:extrude"), keyOf(next, commands, "body:hole"), keyOf(next, commands, "body:fillet")]).toEqual(["X", "H", "F"]);
    expect(switchPreset(next, "standard").overrides).toEqual({ "body:extrude": "X" });
  });

  it("a preset key an own change took stays free after the switch, and the page can name it", () => {
    // In the standard preset the user gave Move the key F; Fusion-like gives F to Fillet.
    const own = setKey(standard, "body:move", "F");
    const next = switchPreset(own, "fusion");
    expect([keyOf(next, commands, "body:move"), keyOf(next, commands, "body:fillet")]).toEqual(["F", ""]);
    expect(droppedPresetKeys(next, commands)).toEqual(["body:fillet"]);
    expect(bindingsOf(next, commands).get("body:fillet")).toBeUndefined();
    expect(commandAt(next, commands, "F", "body")).toBe("body:move");
  });

  it("reset goes back to the preset key, and asks when another own change has it now", () => {
    const own = setKey(fusion, "body:hole", "X");
    expect(resetKey(own, commands, "body:hole")).toEqual({ state: fusion });
    // Fillet's F was given to Move; resetting Fillet would clash.
    const taken = setKey(setKey(fusion, "body:move", "F"), "body:fillet", "G");
    expect(resetKey(taken, commands, "body:fillet")).toEqual({ pending: { id: "body:fillet", chord: "F", with: ["body:move"] } });
    // Answered with "take": Move loses F, Fillet is back on its preset key.
    const answered = resolveConflict(taken, commands, { id: "body:fillet", chord: "F", with: ["body:move"] }, "take")!;
    expect([keyOf(answered, commands, "body:fillet"), keyOf(answered, commands, "body:move"), isChanged(answered, "body:fillet")]).toEqual(["F", "", false]);
  });

  it("reset all drops every own change and keeps the preset", () => {
    const own = setKey(setKey(fusion, "body:hole", "X"), "sketch:line", "");
    expect(resetAllKeys(own)).toEqual(fusion);
  });
});

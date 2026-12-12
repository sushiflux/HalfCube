// The list of recently used commands of the command search (E139): at most ten ids, newest first, stored as one short text in the settings file; a damaged or
// foreign stored value is ignored, never repaired, and the settings file refuses what is not such a list.
import { describe, expect, it } from "vitest";
import { createPreferences } from "../../../../app/src/prefs/preferences.ts";
import { isSettingKey, isSettingValue } from "../../../../app/src/prefs/setting-keys.ts";
import { createRecents } from "../../../../app/src/screens/main/search/recents.ts";
import { COMMAND_RECENTS_KEY, MAX_RECENTS, MAX_RECENTS_LENGTH, formatRecents, isRecentsText, noteRecent, parseRecents } from "../../../../app/src/screens/main/search/recents-schema.ts";

const memory = () => {
  const map = new Map<string, string>();
  return createPreferences(() => ({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }), "");
};

describe("the recent list", () => {
  it("the newest stands first, an id used again moves to the front, and there are at most ten", () => {
    let list: string[] = [];
    for (const id of ["a1", "b2", "c3"]) list = noteRecent(list, id);
    expect(list).toEqual(["c3", "b2", "a1"]);
    expect(noteRecent(list, "a1")).toEqual(["a1", "c3", "b2"]);
    let many: string[] = [];
    for (let k = 0; k < 15; k++) many = noteRecent(many, `tool:t${k}`);
    expect(many).toHaveLength(MAX_RECENTS);
    expect(many[0]).toBe("tool:t14");
    expect(many).not.toContain("tool:t4");
  });

  it("is a short text of ids; a text that is not such a list gives the empty list", () => {
    expect(parseRecents(formatRecents(["tool:extrude", "menu:save"]))).toEqual(["tool:extrude", "menu:save"]);
    for (const bad of [undefined, "", ",", "a,", "tool:extrude,tool:extrude", "Tool", "tool extrude", "tool:a\nb", `x,${"y".repeat(60)}`, Array.from({ length: 11 }, (_, k) => `t${k}`).join(","), "x".repeat(MAX_RECENTS_LENGTH + 1)]) {
      expect({ bad, parsed: parseRecents(bad) }).toEqual({ bad, parsed: [] });
    }
  });

  it("is kept in the preferences: written on every use, read once at the start, ignored when damaged", () => {
    const prefs = memory();
    const first = createRecents(prefs);
    expect(first.get()).toEqual([]);
    first.note("tool:extrude");
    first.note("menu:save");
    expect(prefs.get(COMMAND_RECENTS_KEY)).toBe("menu:save,tool:extrude");
    expect(createRecents(prefs).get()).toEqual(["menu:save", "tool:extrude"]);
    prefs.set(COMMAND_RECENTS_KEY, "not a list!");
    expect(createRecents(prefs).get()).toEqual([]);
  });
});

describe("the settings file's rule for the key", () => {
  it("is an allowed key whose value has to be a valid list, within its own size limit", () => {
    expect(isSettingKey(COMMAND_RECENTS_KEY)).toBe(true);
    expect(isSettingValue("tool:extrude,menu:save", COMMAND_RECENTS_KEY)).toBe(true);
    const full = Array.from({ length: MAX_RECENTS }, (_, k) => `setting:${"a".repeat(39)}${k}`.slice(0, 48));
    expect(isSettingValue(formatRecents(full), COMMAND_RECENTS_KEY)).toBe(true);
    for (const value of ["", "Dark", "a,a", "tool:extrude,", "x".repeat(MAX_RECENTS_LENGTH + 1), Array.from({ length: 11 }, (_, k) => `t${k}`).join(","), "a\u0000b"]) {
      expect({ value, ok: isSettingValue(value, COMMAND_RECENTS_KEY) }).toEqual({ value, ok: false });
    }
    expect(isRecentsText("tool:extrude")).toBe(true);
    expect(isRecentsText("")).toBe(false);
  });
});

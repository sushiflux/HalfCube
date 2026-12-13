// The stored form of the key map (keys/keymap-schema.ts) and its store (keys/keymap-store.ts): strict reading of the settings file, the own changes
// written at once and read back after a restart, and an invalid value ignored as a whole.
import { describe, expect, it } from "vitest";
import { formatKeyOverrides, KEY_OVERRIDES_KEY, KEY_PRESET_KEY, MAX_KEY_OVERRIDES, parseKeyOverrides } from "../../../app/src/keys/keymap-schema.ts";
import { setKey, switchPreset } from "../../../app/src/keys/keymap.ts";
import { createKeymapStore } from "../../../app/src/keys/keymap-store.ts";
import { isSettingValue } from "../../../app/src/prefs/setting-keys.ts";

function fakePreferences(start: Record<string, string> = {}) {
  const values = new Map(Object.entries(start));
  return {
    values,
    get: (key: string) => values.get(key),
    set: (key: string, value: string) => void values.set(key, value),
    remove: (key: string) => void values.delete(key),
  };
}

describe("the stored own changes", () => {
  it("are a sorted JSON object of command id to chord, nothing when empty", () => {
    expect(formatKeyOverrides({ "sketch:line": "", "body:hole": "H" })).toBe('{"body:hole":"H","sketch:line":""}');
    expect(formatKeyOverrides({})).toBeNull();
    expect(parseKeyOverrides('{"body:hole":"H","sketch:line":""}')).toEqual({ "body:hole": "H", "sketch:line": "" });
  });

  it("refuse anything that is not exactly that", () => {
    for (const text of [undefined, "", "{}", "[]", "[1]", "nonsense", '{"hole":"H"}', '{"body:hole":"h"}', '{"body:hole":"Space"}', '{"body:hole":"Ctrl+V"}', '{"__proto__":"H"}'])
      expect([text, parseKeyOverrides(text)]).toEqual([text, null]);
    const tooMany = Object.fromEntries(Array.from({ length: MAX_KEY_OVERRIDES + 1 }, (_, i) => [`body:t${i}`, "H"]));
    expect(parseKeyOverrides(JSON.stringify(tooMany))).toBeNull();
  });
});

describe("a stored key that has become a fixed key", () => {
  it("is left out alone: the other own changes stay (Ctrl+G was free before it became the fixed key of grouping)", () => {
    expect(parseKeyOverrides('{"body:hole":"H","body:extrude":"Ctrl+G","sketch:line":"","sketch:circle":"Space"}')).toEqual({ "body:hole": "H", "sketch:line": "" });
    expect(parseKeyOverrides('{"body:extrude":"Ctrl+G","body:hole":"H"}')).toEqual({ "body:hole": "H" });
    // Nothing left of a text that held only fixed keys: as before, no own changes.
    expect(parseKeyOverrides('{"body:extrude":"Ctrl+G"}')).toBeNull();
    // Damage elsewhere in the same text still ends the whole of it.
    expect(parseKeyOverrides('{"body:hole":"H","body:extrude":"Ctrl+G","hole":"X"}')).toBeNull();
  });

  it("is what the store and the settings file take: one fixed key in the file does not cost the user the rest", () => {
    const text = '{"body:extrude":"Ctrl+G","body:hole":"X"}';
    expect(isSettingValue(text, KEY_OVERRIDES_KEY)).toBe(true);
    expect(createKeymapStore(fakePreferences({ [KEY_OVERRIDES_KEY]: text })).getState()).toEqual({ preset: "standard", overrides: { "body:hole": "X" } });
  });
});

describe("the key map store", () => {
  it("starts with the standard preset and no own changes", () => {
    expect(createKeymapStore(fakePreferences()).getState()).toEqual({ preset: "standard", overrides: {} });
  });

  it("writes a change at once and reads it back after a restart", () => {
    const prefs = fakePreferences();
    const store = createKeymapStore(prefs);
    let heard = 0;
    store.subscribe(() => heard++);
    store.set(switchPreset(setKey(store.getState(), "body:hole", "X"), "fusion"));
    expect(heard).toBe(1);
    expect([prefs.values.get(KEY_PRESET_KEY), prefs.values.get(KEY_OVERRIDES_KEY)]).toEqual(["fusion", '{"body:hole":"X"}']);
    expect(createKeymapStore(prefs).getState()).toEqual({ preset: "fusion", overrides: { "body:hole": "X" } });
  });

  it("removes the own changes from the file when none are left", () => {
    const prefs = fakePreferences({ [KEY_OVERRIDES_KEY]: '{"body:hole":"X"}' });
    const store = createKeymapStore(prefs);
    store.set({ ...store.getState(), overrides: {} });
    expect(prefs.values.has(KEY_OVERRIDES_KEY)).toBe(false);
  });

  it("ignores an invalid stored value as a whole", () => {
    const store = createKeymapStore(fakePreferences({ [KEY_PRESET_KEY]: "other", [KEY_OVERRIDES_KEY]: '{"body:hole":"Space"}' }));
    expect(store.getState()).toEqual({ preset: "standard", overrides: {} });
  });
});

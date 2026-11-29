// The display accuracy setting: default, persistence, validation on read. The graphics tab of the settings dialog (later) is its only control.
import { describe, expect, it } from "vitest";
import { defaultDisplayAccuracy, displayAccuracies } from "../../../app/src/model/display-accuracy.ts";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";
import { createSettingsStore, defaultSettings, settingKeys } from "../../../app/src/prefs/settings.ts";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [`halfcube.${k}`, v]));
  return {
    data,
    prefs: createPreferences(() => ({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    })),
  };
}

describe("display accuracy setting", () => {
  it("offers the protocol's three levels, coarsest first, and starts at normal", () => {
    expect([...displayAccuracies]).toEqual(["normal", "fine", "veryFine"]);
    expect(defaultDisplayAccuracy).toBe("normal");
    expect(defaultSettings.displayAccuracy).toBe("normal");
    expect(settingKeys).toContain("displayAccuracy");
  });

  it("is stored as text under settings.displayAccuracy and read back after a restart", () => {
    const { data, prefs } = memory();
    createSettingsStore(prefs).set("displayAccuracy", "veryFine");
    expect(data.get("halfcube.settings.displayAccuracy")).toBe("veryFine");
    expect(createSettingsStore(prefs).getState().displayAccuracy).toBe("veryFine");
  });

  it("falls back to normal for a stored value that does not exist, without touching other settings", () => {
    const { prefs } = memory({ "settings.displayAccuracy": "ultra", "settings.inputDevice": "touchpad" });
    const state = createSettingsStore(prefs).getState();
    expect(state.displayAccuracy).toBe("normal");
    expect(state.inputDevice).toBe("touchpad");
  });

  it("refuses a value it does not know and tells its listeners about real changes only", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set("displayAccuracy", "ultra" as never);
    store.set("displayAccuracy", "normal");
    expect(calls).toBe(0);
    expect(data.has("halfcube.settings.displayAccuracy")).toBe(false);
    store.set("displayAccuracy", "fine");
    expect(calls).toBe(1);
  });

  it("returns to normal with the reset of the settings dialog", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    store.set("displayAccuracy", "fine");
    store.reset();
    expect(store.getState().displayAccuracy).toBe("normal");
    expect(data.has("halfcube.settings.displayAccuracy")).toBe(false);
  });
});

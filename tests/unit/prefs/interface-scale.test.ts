// The size of the interface: the levels, the reading of a stored value (a value that is not a level counts as 100 %), the rule for a window too small for a
// level, and the setting in the store (saved, read back, invalid value falls back).
import { describe, expect, it } from "vitest";
import { DEFAULT_INTERFACE_SCALE, INTERFACE_SCALES, MIN_PAGE, effectiveInterfaceScale, interfaceScaleFactor } from "../../../app/src/prefs/interface-scale.ts";
import { createSettingsStore } from "../../../app/src/prefs/settings.ts";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";

/** A settings store's storage in memory; the keys are the ones of the store ("halfcube." in front). */
function memoryBackend(initial: Record<string, string> = {}) {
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

describe("interface scale: levels and factors", () => {
  it("offers 90, 100, 110, 125 and 150 percent with 100 as the default", () => {
    expect([...INTERFACE_SCALES]).toEqual(["90", "100", "110", "125", "150"]);
    expect(DEFAULT_INTERFACE_SCALE).toBe("100");
  });
  it("turns each level into its zoom factor", () => {
    expect(INTERFACE_SCALES.map((s) => interfaceScaleFactor(s))).toEqual([0.9, 1, 1.1, 1.25, 1.5]);
  });
  it("reads anything that is not a level as 100 %", () => {
    for (const bad of ["175", "", "abc", "1.5", undefined, null, " 125"]) expect(interfaceScaleFactor(bad)).toBe(1);
  });
});

describe("interface scale: a window too small for a level", () => {
  const room = (level: number) => ({ width: MIN_PAGE.width * level, height: MIN_PAGE.height * level });
  it("keeps the chosen level where the page keeps the room the interface needs", () => {
    for (const level of [0.9, 1, 1.1, 1.25, 1.5]) expect(effectiveInterfaceScale(level, room(level))).toBe(level);
    expect(effectiveInterfaceScale(1.5, { width: 3000, height: 2000 })).toBe(1.5);
  });
  it("uses the largest smaller level that fits, in either direction of the window", () => {
    expect(effectiveInterfaceScale(1.5, { width: room(1.25).width, height: 4000 })).toBe(1.25);
    expect(effectiveInterfaceScale(1.5, { width: 4000, height: room(1.1).height })).toBe(1.1);
    expect(effectiveInterfaceScale(1.5, room(1))).toBe(1);
  });
  it("never goes below 100 % because of the window, and the levels under 100 % always apply", () => {
    expect(effectiveInterfaceScale(1.5, { width: 100, height: 100 })).toBe(1);
    expect(effectiveInterfaceScale(0.9, { width: 100, height: 100 })).toBe(0.9);
  });
  it("brings the chosen level back when the window grows", () => {
    expect(effectiveInterfaceScale(1.25, { width: 1000, height: 600 })).toBe(1);
    expect(effectiveInterfaceScale(1.25, room(1.25))).toBe(1.25);
  });
});

describe("interface scale: the setting", () => {
  it("is 100 by default and writes nothing for it", () => {
    const backend = memoryBackend();
    const store = createSettingsStore(backend.prefs);
    expect(store.getState().interfaceScale).toBe("100");
    expect(backend.data.size).toBe(0);
  });
  it("is stored and read back by a new store", () => {
    const backend = memoryBackend();
    createSettingsStore(backend.prefs).set("interfaceScale", "150");
    expect(backend.data.get(`halfcube.${INTERFACE_KEY}`)).toBe("150");
    expect(createSettingsStore(backend.prefs).getState().interfaceScale).toBe("150");
  });
  it("falls back to 100 for a stored value that is not a level", () => {
    const backend = memoryBackend({ [INTERFACE_KEY]: "175" });
    expect(createSettingsStore(backend.prefs).getState().interfaceScale).toBe("100");
  });
});

const INTERFACE_KEY = "settings.interfaceScale";

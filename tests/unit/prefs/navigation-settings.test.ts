// The navigation settings of the settings dialog: defaults, persistence, validation. They are the start values of the navigation
// bar's switches (display style, projection, orbit kind, grid) and the two navigation choices that apply at once.
import { describe, expect, it } from "vitest";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";
import { createSettingsStore, defaultSettings, inputDevices, onOffValues, orbitModes, projections } from "../../../app/src/prefs/settings.ts";
import { navigationPresets } from "../../../app/src/viewport/navigation.ts";
import { displayStyles } from "../../../app/src/viewport/types.ts";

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

describe("navigation settings: defaults", () => {
  it("start with shaded with visible edges, perspective, fixed up axis, grid on, mouse, orbit about the pointer on", () => {
    expect(defaultSettings).toMatchObject({
      startDisplayStyle: "shadedEdges",
      startProjection: "perspective",
      startOrbitMode: "turntable",
      startGrid: "on",
      inputDevice: "mouse",
      orbitAtPointer: "on",
    });
  });

  it("the choices are exactly the viewport's own values (a value the viewport does not know could never be applied)", () => {
    expect([...inputDevices].sort()).toEqual([...navigationPresets].sort());
    expect([...projections].sort()).toEqual(["orthographic", "perspective"]);
    expect([...orbitModes].sort()).toEqual(["free", "turntable"]);
    expect(displayStyles).toHaveLength(6);
    expect([...onOffValues]).toEqual(["on", "off"]);
  });
});

describe("navigation settings: storing and reading", () => {
  it("stores every choice under settings.<name> at once and reads it back in the next session", () => {
    const { prefs, data } = memory();
    const store = createSettingsStore(prefs);
    store.set("startDisplayStyle", "wireframeHidden");
    store.set("startProjection", "orthographic");
    store.set("startOrbitMode", "free");
    store.set("startGrid", "off");
    store.set("inputDevice", "touchpad");
    store.set("orbitAtPointer", "off");
    expect(data.get("halfcube.settings.startDisplayStyle")).toBe("wireframeHidden");
    expect(data.get("halfcube.settings.startGrid")).toBe("off");
    expect(createSettingsStore(prefs).getState()).toMatchObject({
      startDisplayStyle: "wireframeHidden",
      startProjection: "orthographic",
      startOrbitMode: "free",
      startGrid: "off",
      inputDevice: "touchpad",
      orbitAtPointer: "off",
    });
  });

  it("accepts every display style the viewport has", () => {
    const store = createSettingsStore(memory().prefs);
    for (const style of displayStyles) {
      store.set("startDisplayStyle", style);
      expect(store.getState().startDisplayStyle).toBe(style);
    }
  });

  it("falls back to the default for a stored value that does not exist", () => {
    const { prefs } = memory({
      "settings.startDisplayStyle": "gouraud",
      "settings.startProjection": "isometric",
      "settings.startOrbitMode": "trackball",
      "settings.startGrid": "yes",
      "settings.inputDevice": "pen",
      "settings.orbitAtPointer": "1",
    });
    expect(createSettingsStore(prefs).getState()).toMatchObject({
      startDisplayStyle: defaultSettings.startDisplayStyle,
      startProjection: defaultSettings.startProjection,
      startOrbitMode: defaultSettings.startOrbitMode,
      startGrid: defaultSettings.startGrid,
      inputDevice: defaultSettings.inputDevice,
      orbitAtPointer: defaultSettings.orbitAtPointer,
    });
  });

  it("refuses a value that is not an option and keeps the stored one", () => {
    const store = createSettingsStore(memory().prefs);
    store.set("inputDevice", "touchpad");
    store.set("inputDevice", "pen" as "mouse");
    expect(store.getState().inputDevice).toBe("touchpad");
    store.set("startDisplayStyle", "shaded");
    store.set("startDisplayStyle", "sketchy" as "shaded");
    expect(store.getState().startDisplayStyle).toBe("shaded");
  });

  it("the reset brings the defaults back and forgets the stored values", () => {
    const { prefs, data } = memory();
    const store = createSettingsStore(prefs);
    store.set("startGrid", "off");
    store.set("startProjection", "orthographic");
    store.reset();
    expect(store.getState()).toEqual(defaultSettings);
    expect([...data.keys()].filter((k) => k.includes("settings."))).toEqual([]);
  });
});

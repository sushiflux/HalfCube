// The navigation settings of the settings dialog: defaults, persistence, validation. They are the start values of the navigation
// bar's switches (display style, projection, orbit kind, grid) and the two navigation choices that apply at once.
import { describe, expect, it } from "vitest";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";
import { createSettingsStore, defaultSettings, inputDevices, onOffValues, orbitModes, projections } from "../../../app/src/prefs/settings.ts";
import { navigationPresets } from "../../../app/src/viewport/navigation.ts";
import { projectionEntries } from "../../../app/src/screens/main/nav-menu-model.ts";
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
  it("start with shaded with visible edges, orthographic, fixed up axis, grid on, mouse with the middle button, an orbit point that adapts", () => {
    expect(defaultSettings).toMatchObject({
      startDisplayStyle: "shadedEdges",
      startProjection: "orthographic",
      startOrbitMode: "turntable",
      startGrid: "on",
      inputDevice: "mouse",
      mouseOrbit: "Shift+Middle",
      mousePan: "Middle",
      mouseRing: "Right",
      orbitPivot: "auto",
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
    store.set("orbitPivot", "target");
    store.setMany({ mouseOrbit: "Middle", mousePan: "Shift+Middle" });
    expect(data.get("halfcube.settings.startDisplayStyle")).toBe("wireframeHidden");
    expect(data.get("halfcube.settings.startGrid")).toBe("off");
    expect(createSettingsStore(prefs).getState()).toMatchObject({
      startDisplayStyle: "wireframeHidden",
      startProjection: "orthographic",
      startOrbitMode: "free",
      startGrid: "off",
      inputDevice: "touchpad",
      orbitPivot: "target",
      mouseOrbit: "Middle",
      mousePan: "Shift+Middle",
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
      "settings.orbitPivot": "cursor",
      "settings.mouseOrbit": "Left",
    });
    expect(createSettingsStore(prefs).getState()).toMatchObject({
      startDisplayStyle: defaultSettings.startDisplayStyle,
      startProjection: defaultSettings.startProjection,
      startOrbitMode: defaultSettings.startOrbitMode,
      startGrid: defaultSettings.startGrid,
      inputDevice: defaultSettings.inputDevice,
      orbitPivot: defaultSettings.orbitPivot,
      mouseOrbit: defaultSettings.mouseOrbit,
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

describe("navigation settings: the switch of earlier versions", () => {
  const old = "settings.orbitAtPointer";

  it("reads a switch that was off as the view centre, and one that was on as the new default", () => {
    expect(createSettingsStore(memory({ [old]: "off" }).prefs).getState().orbitPivot).toBe("target");
    expect(createSettingsStore(memory({ [old]: "on" }).prefs).getState().orbitPivot).toBe("auto");
  });

  it("a choice of the new setting wins and takes the old one away, and so does the reset", () => {
    for (const change of [(s: ReturnType<typeof createSettingsStore>) => s.set("orbitPivot", "auto"), (s: ReturnType<typeof createSettingsStore>) => s.reset()]) {
      const { prefs, data } = memory({ [old]: "off" });
      change(createSettingsStore(prefs));
      expect(data.has(`halfcube.${old}`)).toBe(false);
      expect(createSettingsStore(prefs).getState().orbitPivot).toBe("auto");
    }
  });
});

describe("navigation settings: the start projection", () => {
  it("writes nothing for the defaults: a user who never chose follows the default of the version", () => {
    const { prefs, data } = memory();
    createSettingsStore(prefs);
    expect([...data.keys()]).toEqual([]);
  });

  it("keeps a stored perspective choice, also under the orthographic default", () => {
    const { prefs } = memory({ "settings.startProjection": "perspective" });
    expect(createSettingsStore(prefs).getState().startProjection).toBe("perspective");
  });

  it("stores a pick of perspective (a value other than the default) and keeps it in the next session", () => {
    const { prefs, data } = memory();
    createSettingsStore(prefs).set("startProjection", "perspective");
    expect(data.get("halfcube.settings.startProjection")).toBe("perspective");
    expect(createSettingsStore(prefs).getState().startProjection).toBe("perspective");
  });

  it("lists orthographic first in the menu and the settings dialog", () => {
    expect([...projections]).toEqual(["orthographic", "perspective"]);
    expect(projectionEntries.map((e) => e.value)).toEqual(["orthographic", "perspective"]);
  });
});

describe("timeline setting: show groups", () => {
  it("is off by default, stores the choice and reads it back", () => {
    const { prefs, data } = memory();
    const store = createSettingsStore(prefs);
    expect(store.getState().timelineGroups).toBe("off");
    store.set("timelineGroups", "on");
    expect(data.get("halfcube.settings.timelineGroups")).toBe("on");
    expect(createSettingsStore(prefs).getState().timelineGroups).toBe("on");
  });

  it("falls back to off for a stored value that does not exist", () => {
    const { prefs } = memory({ "settings.timelineGroups": "maybe" });
    expect(createSettingsStore(prefs).getState().timelineGroups).toBe("off");
  });
});

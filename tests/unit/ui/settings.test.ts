import { describe, expect, it } from "vitest";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";
import { createSettingsStore, defaultSettings, resolveSketchColour } from "../../../app/src/prefs/settings.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";

function memoryPreferences(initial: Record<string, string> = {}) {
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

describe("settings store", () => {
  it("starts with the decided defaults: inner band, green, symbols only, no group strips, view initials, wheel down zooms out, dimension-line fields, update check at every start, mouse navigation with the middle button and an orbit point that adapts, the navigation bar starting shaded with visible edges, orthographic, fixed up axis, grid on, display accuracy normal", () => {
    expect(defaultSettings).toEqual({
      timelineLabels: "icons",
      // The timeline shows every step on its own unless the user switches the group strips on.
      timelineGroups: "off",
      // The active component's band in the browser tree is tinted in the colour of the component.
      componentBand: "own",
      // The interface is drawn at the scale of Windows unless the user picks another level.
      interfaceScale: "100",
      axisLabels: "views",
      wheelZoom: "down-out",
      sketchFill: "band",
      sketchColour: "auto",
      fieldLook: "dimension",
      // The measure tool shows its result as the ruler look unless the user picks another one.
      measureLook: "ruler",
      // Finishing a sketch sets no constraints by itself unless the user switches it on.
      sketchAutoOnFinish: "off",
      updateCheck: "start",
      inputDevice: "mouse",
      mouseOrbit: "Shift+Middle",
      mousePan: "Middle",
      mouseRing: "Right",
      orbitPivot: "auto",
      startDisplayStyle: "shadedEdges",
      // A new window starts orthographic by default; "perspective" is the user's explicit choice.
      startProjection: "orthographic",
      startOrbitMode: "turntable",
      startGrid: "on",
      displayAccuracy: "normal",
      // The page "Drucken": the 3MF for the slicer in the mesh quality Normal (0.02 mm), enough for 3D printing.
      printQuality: "normal",
      renderQuality: "standard",
      renderSize: "fullHd",
      renderDevice: "auto",
      filmSeconds: "8",
      filmDirection: "left",
      // The graphics tab: level High, and the own set starts equal to it.
      graphicsQuality: "high",
      graphicsBase: "high",
      graphicsToneMapping: "on",
      graphicsGroundShadow: "on",
      graphicsShadowMapSize: "2048",
      graphicsEnvironment: "on",
      graphicsResolutionScale: "1",
      graphicsRestSamples: "32",
      graphicsAmbientOcclusion: "on",
      graphicsReflections: "off",
      // The help cards at the tools and their clips are on unless the user switches them off.
      helpCards: "on",
      helpClips: "on",
    });
    expect(createSettingsStore(memoryPreferences().prefs).getState()).toEqual(defaultSettings);
  });

  it("stores a choice at once and reads it back in the next session", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    store.set("sketchFill", "fill");
    store.set("sketchColour", "blue");
    expect(data.get("halfcube.settings.sketchFill")).toBe("fill");
    expect(createSettingsStore(prefs).getState()).toMatchObject({ sketchFill: "fill", sketchColour: "blue" });
  });

  it("the colour of fully constrained starts with the theme's own default and a stored choice always wins", () => {
    expect(defaultSettings.sketchColour).toBe("auto");
    // Only the light mode of Farbsicher starts blue; every other theme and mode starts green.
    for (const theme of themeKeys) {
      for (const mode of ["light", "dark"] as const) {
        expect(resolveSketchColour("auto", theme, mode), `${theme} ${mode}`).toBe(theme === "farbsicher" && mode === "light" ? "blue" : "green");
        expect(resolveSketchColour("green", theme, mode)).toBe("green");
        expect(resolveSketchColour("blue", theme, mode)).toBe("blue");
      }
    }
    // A stored explicit "green" stays green in Farbsicher light, an old stored value of the earlier two-value setting reads as before, and none stored is "auto".
    const { prefs } = memoryPreferences({ "settings.sketchColour": "green" });
    expect(createSettingsStore(prefs).getState().sketchColour).toBe("green");
    expect(createSettingsStore(memoryPreferences().prefs).getState().sketchColour).toBe("auto");
    const store = createSettingsStore(prefs);
    store.reset();
    expect(store.getState().sketchColour).toBe("auto");
  });

  it.each([["draft", "small"], ["fine", "4k"], ["ultra", "wqhd"]] as const)("a stored picture quality %s and size %s stay as they are, an unknown one falls back", (renderQuality, renderSize) => {
    expect(createSettingsStore(memoryPreferences({ "settings.renderQuality": renderQuality, "settings.renderSize": renderSize }).prefs).getState()).toMatchObject({ renderQuality, renderSize });
    expect(createSettingsStore(memoryPreferences({ "settings.renderQuality": "best", "settings.renderSize": "8k" }).prefs).getState()).toMatchObject({ renderQuality: "standard", renderSize: "fullHd" });
  });

  it("the wheel zoom direction is stored, read back, and an unknown stored value falls back to the default", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    expect(store.getState().wheelZoom).toBe("down-out");
    store.set("wheelZoom", "down-in");
    expect(data.get("halfcube.settings.wheelZoom")).toBe("down-in");
    expect(createSettingsStore(prefs).getState().wheelZoom).toBe("down-in");
    store.set("wheelZoom", "sideways" as "down-in");
    expect(store.getState().wheelZoom).toBe("down-in");
    expect(createSettingsStore(memoryPreferences({ "settings.wheelZoom": "sideways" }).prefs).getState().wheelZoom).toBe("down-out");
  });

  it("the look of the input fields is stored, read back, and an unknown stored value falls back to the dimension line", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    expect(store.getState().fieldLook).toBe("dimension");
    store.set("fieldLook", "tag");
    expect(data.get("halfcube.settings.fieldLook")).toBe("tag");
    expect(createSettingsStore(prefs).getState().fieldLook).toBe("tag");
    store.set("fieldLook", "box" as "tag");
    expect(store.getState().fieldLook).toBe("tag");
    expect(createSettingsStore(memoryPreferences({ "settings.fieldLook": "box" }).prefs).getState().fieldLook).toBe("dimension");
  });

  it("the look of the measure tool is stored, read back, falls back to the ruler for an unknown value and is reset with the rest", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    expect(store.getState().measureLook).toBe("ruler");
    store.set("measureLook", "leader");
    expect(data.get("halfcube.settings.measureLook")).toBe("leader");
    expect(createSettingsStore(prefs).getState().measureLook).toBe("leader");
    store.set("measureLook", "dimension");
    expect(createSettingsStore(prefs).getState().measureLook).toBe("dimension");
    store.set("measureLook", "hologram" as "leader");
    expect(store.getState().measureLook).toBe("dimension");
    expect(createSettingsStore(memoryPreferences({ "settings.measureLook": "hologram" }).prefs).getState().measureLook).toBe("ruler");
    store.reset();
    expect(store.getState().measureLook).toBe("ruler");
    expect(data.has("halfcube.settings.measureLook")).toBe(false);
  });

  it("falls back to the default for a stored value that does not exist (any more)", () => {
    const { prefs } = memoryPreferences({ "settings.sketchFill": "gradient", "settings.timelineLabels": "names" });
    expect(createSettingsStore(prefs).getState()).toMatchObject({ sketchFill: "band", timelineLabels: "names" });
  });

  it("refuses a value that is not an option and does not notify when nothing changes", () => {
    const store = createSettingsStore(memoryPreferences().prefs);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set("axisLabels", "views");
    store.set("axisLabels", "nonsense" as "xyz");
    expect(calls).toBe(0);
    store.set("axisLabels", "xyz");
    expect(calls).toBe(1);
    expect(store.getState().axisLabels).toBe("xyz");
  });

  it("resets to the defaults and forgets the stored values", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    store.set("timelineLabels", "names");
    store.reset();
    expect(store.getState()).toEqual(defaultSettings);
    expect([...data.keys()].filter((k) => k.includes("settings."))).toEqual([]);
  });
});

describe("update check setting", () => {
  it("keeps a valid choice and falls back to the default for a value that no longer exists", () => {
    const { prefs } = memoryPreferences({ "settings.updateCheck": "week" });
    expect(createSettingsStore(prefs).getState().updateCheck).toBe("week");
    const old = memoryPreferences({ "settings.updateCheck": "hourly" });
    expect(createSettingsStore(old.prefs).getState().updateCheck).toBe("start");
  });

  it("stores a choice at once and refuses an unknown one", () => {
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    store.set("updateCheck", "manual");
    expect(data.get("halfcube.settings.updateCheck")).toBe("manual");
    store.set("updateCheck", "never" as never);
    expect(store.getState().updateCheck).toBe("manual");
  });
});

describe("setting: set constraints automatically when finishing a sketch", () => {
  it("is off by default, also for settings stored before the option existed, and keeps a choice", () => {
    const old = memoryPreferences({ "settings.sketchFill": "fill" });
    expect(createSettingsStore(old.prefs).getState().sketchAutoOnFinish).toBe("off");
    const { prefs, data } = memoryPreferences();
    const store = createSettingsStore(prefs);
    store.set("sketchAutoOnFinish", "on");
    expect(data.get("halfcube.settings.sketchAutoOnFinish")).toBe("on");
    expect(createSettingsStore(prefs).getState().sketchAutoOnFinish).toBe("on");
  });

  it("refuses a value that is not an option and falls back for a stored one that is not", () => {
    const { prefs } = memoryPreferences();
    const store = createSettingsStore(prefs);
    store.set("sketchAutoOnFinish", "maybe" as "on");
    expect(store.getState().sketchAutoOnFinish).toBe("off");
    expect(createSettingsStore(memoryPreferences({ "settings.sketchAutoOnFinish": "maybe" }).prefs).getState().sketchAutoOnFinish).toBe("off");
  });
});

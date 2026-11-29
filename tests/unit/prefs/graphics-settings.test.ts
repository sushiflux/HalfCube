// The graphics settings of the "Grafik" tab: keys, defaults, storage and validation, the level / custom logic, the reset, and that
// the tab covers exactly the options the viewport has.
import { describe, expect, it } from "vitest";
import { catalogues } from "../../../app/src/i18n/core.ts";
import {
  allowedOptionTexts,
  customOptions,
  defaultGraphicsSettings,
  effectiveGraphics,
  graphicsOptionNames,
  graphicsOptionSpecs,
  graphicsSettingKey,
  patchForOption,
  patchForQuality,
  patchForReset,
  type GraphicsSettings,
} from "../../../app/src/prefs/graphics-settings.ts";
import { createPreferences } from "../../../app/src/prefs/preferences.ts";
import { createSettingsStore, defaultSettings, settingKeys } from "../../../app/src/prefs/settings.ts";
import { graphicsOptionRows } from "../../../app/src/screens/main/graphics-options.ts";
import { BASE_GRAPHICS, graphicsForQuality, graphicsPresets, graphicsQualities } from "../../../app/src/viewport/graphics.ts";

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

const stored = (data: Map<string, string>) => [...data.keys()].filter((k) => k.startsWith("halfcube.settings.graphics")).sort();
const from = (store: ReturnType<typeof createSettingsStore>): GraphicsSettings => store.getState();

describe("graphics settings: the tab covers the viewport's options", () => {
  it("has a spec and a row for every option the viewport has (a new viewport option fails here until the tab offers it)", () => {
    expect([...graphicsOptionNames].sort()).toEqual(Object.keys(BASE_GRAPHICS).sort());
    expect(graphicsOptionRows.map((row) => row.name).sort()).toEqual(Object.keys(BASE_GRAPHICS).sort());
  });

  it("offers every value that a level preset uses (a level can always be shown and turned into an own set)", () => {
    for (const level of graphicsQualities) {
      for (const name of graphicsOptionNames) {
        expect(allowedOptionTexts(name), `${level}.${name}`).toContain(String(graphicsPresets[level][name] === true ? "on" : graphicsPresets[level][name] === false ? "off" : graphicsPresets[level][name]));
      }
    }
  });

  it("has the texts of every row in German and English, and every choice value a label", () => {
    for (const language of ["de", "en"] as const) {
      const text = (key: string): unknown => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalogues[language]);
      const missing: string[] = [];
      for (const row of graphicsOptionRows) {
        for (const key of [row.label, row.help, row.cost, ...Object.values(row.valueLabels ?? {})]) if (typeof text(key) !== "string") missing.push(`${language} ${key}`);
        const spec = graphicsOptionSpecs[row.name];
        if (spec.kind === "choice") for (const v of spec.values) if (!row.valueLabels?.[v]) missing.push(`${row.name} ${v}`);
      }
      expect(missing).toEqual([]);
    }
  });

  it("a row that depends on another option points at a switch", () => {
    const wrong = graphicsOptionRows.filter((row) => row.needs && graphicsOptionSpecs[row.needs].kind !== "switch").map((row) => row.name);
    expect(wrong).toEqual([]);
  });
});

describe("graphics settings: defaults, storage and validation", () => {
  it("starts at level High with the own set equal to High", () => {
    expect(defaultGraphicsSettings.graphicsQuality).toBe("high");
    expect(defaultGraphicsSettings.graphicsBase).toBe("high");
    expect(customOptions(defaultGraphicsSettings)).toEqual(graphicsPresets.high);
    expect(effectiveGraphics(defaultSettings)).toEqual(graphicsPresets.high);
    for (const key of Object.keys(defaultGraphicsSettings)) expect(settingKeys).toContain(key);
  });

  it("stores every key as text under settings.graphics<Name> and reads it back in the next session", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    store.setMany(patchForOption(from(store), "environment", false));
    expect(data.get("halfcube.settings.graphicsQuality")).toBe("custom");
    // The base level equals the default, so nothing is written for it.
    expect(data.has("halfcube.settings.graphicsBase")).toBe(false);
    store.setMany(patchForOption(from(store), "shadowMapSize", 4096));
    expect(data.get("halfcube.settings.graphicsShadowMapSize")).toBe("4096");
    expect(data.get("halfcube.settings.graphicsEnvironment")).toBe("off");
    expect(graphicsSettingKey("resolutionScale")).toBe("graphicsResolutionScale");
    const again = createSettingsStore(prefs).getState();
    expect(again.graphicsQuality).toBe("custom");
    expect(effectiveGraphics(again)).toEqual({ ...graphicsPresets.high, environment: false, shadowMapSize: 4096 });
  });

  it("falls back to the default for a stored value that does not exist, without touching the others", () => {
    const { prefs } = memory({
      "settings.graphicsQuality": "ultra",
      "settings.graphicsBase": "custom",
      "settings.graphicsShadowMapSize": "3000",
      "settings.graphicsEnvironment": "yes",
      "settings.graphicsResolutionScale": "3",
      "settings.graphicsToneMapping": "off",
    });
    const state = createSettingsStore(prefs).getState();
    expect(state).toMatchObject({ graphicsQuality: "high", graphicsBase: "high", graphicsShadowMapSize: "2048", graphicsEnvironment: "on", graphicsResolutionScale: "1", graphicsToneMapping: "off" });
  });

  it("refuses a value it does not know and notifies about real changes only", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    let calls = 0;
    store.subscribe(() => calls++);
    store.set("graphicsQuality", "ultra" as never);
    store.set("graphicsQuality", "high");
    store.setMany({ graphicsShadowMapSize: "999" as never, graphicsQuality: "high" });
    expect(calls).toBe(0);
    expect(stored(data)).toEqual([]);
    store.set("graphicsQuality", "maximum");
    expect(calls).toBe(1);
  });

  it("setMany changes several keys with one notification and skips the ones that are not allowed", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    const seen: string[] = [];
    store.subscribe(() => seen.push(`${store.getState().graphicsQuality}/${store.getState().graphicsToneMapping}`));
    store.setMany({ graphicsQuality: "custom", graphicsToneMapping: "off", graphicsShadowMapSize: "7" as never });
    expect(seen).toEqual(["custom/off"]);
    expect(store.getState().graphicsShadowMapSize).toBe("2048");
    expect(stored(data)).toEqual(["halfcube.settings.graphicsQuality", "halfcube.settings.graphicsToneMapping"]);
  });

  it("the reset of the settings brings the defaults back and forgets every stored graphics value", () => {
    const { data, prefs } = memory();
    const store = createSettingsStore(prefs);
    store.setMany(patchForOption(from(store), "resolutionScale", 2));
    store.set("displayAccuracy", "fine");
    store.reset();
    expect(store.getState()).toEqual(defaultSettings);
    expect(stored(data)).toEqual([]);
  });
});

describe("graphics settings: levels and the own set", () => {
  const fresh = () => createSettingsStore(memory().prefs);

  it("each level gives the viewport its preset", () => {
    const store = fresh();
    for (const level of graphicsQualities) {
      store.setMany(patchForQuality(level));
      expect(effectiveGraphics(store.getState())).toEqual(graphicsForQuality(level));
    }
  });

  it("a single option makes the choice custom, starts from the shown level and changes only that option", () => {
    const store = fresh();
    store.setMany(patchForQuality("maximum"));
    store.setMany(patchForOption(from(store), "shadowMapSize", 1024));
    const s = store.getState();
    expect(s.graphicsQuality).toBe("custom");
    expect(s.graphicsBase).toBe("maximum");
    expect(effectiveGraphics(s)).toEqual({ ...graphicsPresets.maximum, shadowMapSize: 1024 });
  });

  it("another option while custom keeps the first one", () => {
    const store = fresh();
    store.setMany(patchForOption(from(store), "groundShadow", false));
    store.setMany(patchForOption(from(store), "resolutionScale", 2));
    expect(effectiveGraphics(store.getState())).toEqual({ ...graphicsPresets.high, groundShadow: false, resolutionScale: 2 });
    expect(store.getState().graphicsBase).toBe("high");
  });

  it("a level does not lose the own set: choosing custom again brings it back", () => {
    const store = fresh();
    store.setMany(patchForOption(from(store), "environment", false));
    store.setMany(patchForQuality("standard"));
    expect(store.getState().graphicsQuality).toBe("standard");
    expect(effectiveGraphics(store.getState())).toEqual(graphicsPresets.standard);
    store.setMany(patchForQuality("custom"));
    expect(effectiveGraphics(store.getState())).toEqual({ ...graphicsPresets.high, environment: false });
    // The level the own set came from is still the one the reset returns to, whatever level was looked at in between.
    expect(store.getState().graphicsBase).toBe("high");
  });

  it("the reset returns to the base level with its values as the own set", () => {
    const store = fresh();
    store.setMany(patchForQuality("maximum"));
    store.setMany(patchForOption(from(store), "toneMapping", false));
    store.setMany(patchForReset(from(store)));
    const s = store.getState();
    expect(s.graphicsQuality).toBe("maximum");
    expect(effectiveGraphics(s)).toEqual(graphicsPresets.maximum);
    expect(customOptions(s)).toEqual(graphicsPresets.maximum);
  });

  it("every option change is a value of the spec (a switch is on or off, a choice one of its numbers)", () => {
    for (const name of graphicsOptionNames) {
      const spec = graphicsOptionSpecs[name];
      const values = spec.kind === "switch" ? [true, false] : spec.values;
      for (const value of values) {
        const store = fresh();
        store.setMany(patchForOption(from(store), name, value));
        expect({ name, value: effectiveGraphics(store.getState())[name] }).toEqual({ name, value });
      }
    }
  });
});

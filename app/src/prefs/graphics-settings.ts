// The graphics settings of the settings dialog's "Grafik" tab (E91): the quality level and the individual options of the 3D view,
// stored like every other setting (text, validated on read). Pure functions, tested in Node.
//
// Model: `graphicsQuality` is what the tab shows as chosen: one of the three levels (the viewport's own presets, graphics.ts) or
// "custom". The individual options are stored under `graphics<Option>` and are the user's own set: a level never overwrites it, so
// choosing a level and coming back to "custom" returns exactly what the user had. Changing one option while a level is chosen
// starts the own set from that level's values and switches to "custom"; `graphicsBase` remembers that level for "Auf Stufe
// zurücksetzen". What the view gets is `effectiveGraphics`.
//
// A new viewport option needs its entry in `graphicsOptionSpecs` (its storage) here, its descriptor in
// screens/main/graphics-options.ts and its texts in the message catalogues. Everything else (keys, defaults, validation, level
// logic, reset, the row in the tab) follows from those.
import { graphicsForQuality, graphicsPresets, graphicsQualities, type GraphicsOptions, type GraphicsQuality } from "../viewport/graphics.ts";

/** How an option is stored and offered: a switch (on/off) or a choice among numbers. */
export type GraphicsOptionSpec = { kind: "switch" } | { kind: "choice"; values: readonly number[] };

/** Every option of the viewport's GraphicsOptions that the tab offers (a unit test fails when the viewport has one that is missing). */
export const graphicsOptionSpecs = {
  toneMapping: { kind: "switch" },
  groundShadow: { kind: "switch" },
  shadowMapSize: { kind: "choice", values: [1024, 2048, 4096] },
  environment: { kind: "switch" },
  resolutionScale: { kind: "choice", values: [1, 2] },
  restSamples: { kind: "choice", values: [0, 16, 32, 64] },
  ambientOcclusion: { kind: "switch" },
  reflections: { kind: "switch" },
} as const satisfies Partial<Record<keyof GraphicsOptions, GraphicsOptionSpec>>;

export type GraphicsOptionName = keyof typeof graphicsOptionSpecs;
export const graphicsOptionNames = Object.keys(graphicsOptionSpecs) as GraphicsOptionName[];

export type GraphicsSettingKey<N extends GraphicsOptionName> = `graphics${Capitalize<N>}`;
type SpecText<S> = S extends { kind: "switch" } ? "on" | "off" : S extends { values: readonly (infer V extends number)[] } ? `${V}` : never;

/** The stored own set: one text per option ("on"/"off" or the number as text). */
export type GraphicsCustomSettings = { [N in GraphicsOptionName as GraphicsSettingKey<N>]: SpecText<(typeof graphicsOptionSpecs)[N]> };

export const graphicsQualitySettings = [...graphicsQualities, "custom"] as const;
/** What the tab shows as chosen. */
export type GraphicsQualitySetting = (typeof graphicsQualitySettings)[number];

/** Default level of the tab (proposal of roadmap 1.2): "high". */
export const defaultGraphicsQuality: GraphicsQuality = "high";

export interface GraphicsSettings extends GraphicsCustomSettings {
  graphicsQuality: GraphicsQualitySetting;
  /** The level the own set started from; "Auf Stufe zurücksetzen" goes back to it. Always a level, never "custom". */
  graphicsBase: GraphicsQuality;
}

export const graphicsSettingKey = <N extends GraphicsOptionName>(name: N): GraphicsSettingKey<N> => `graphics${name.charAt(0).toUpperCase()}${name.slice(1)}` as GraphicsSettingKey<N>;

const specOf = (name: GraphicsOptionName): GraphicsOptionSpec => graphicsOptionSpecs[name];

/** The option's value as stored text. */
export function optionToText(name: GraphicsOptionName, value: boolean | number): string {
  return specOf(name).kind === "switch" ? (value ? "on" : "off") : String(value);
}

/** The option's value from its stored text. */
export function optionFromText(name: GraphicsOptionName, text: string): boolean | number {
  return specOf(name).kind === "switch" ? text === "on" : Number(text);
}

/** The texts a stored set may hold per option (the validation of reading). */
export function allowedOptionTexts(name: GraphicsOptionName): readonly string[] {
  const spec = specOf(name);
  return spec.kind === "switch" ? ["on", "off"] : spec.values.map(String);
}

/** The stored set of the given options (every option the spec table has). */
function customSettingsOf(options: GraphicsOptions): GraphicsCustomSettings {
  const out: Record<string, string> = {};
  for (const name of graphicsOptionNames) out[graphicsSettingKey(name)] = optionToText(name, options[name]);
  return out as unknown as GraphicsCustomSettings;
}

export const defaultGraphicsSettings: GraphicsSettings = {
  graphicsQuality: defaultGraphicsQuality,
  graphicsBase: defaultGraphicsQuality,
  ...customSettingsOf(graphicsPresets[defaultGraphicsQuality]),
};

export const graphicsSettingKeys = Object.keys(defaultGraphicsSettings) as (keyof GraphicsSettings)[];

/** Allowed stored texts per graphics key. */
export const graphicsAllowed: { [K in keyof GraphicsSettings]: readonly string[] } = (() => {
  const out: Record<string, readonly string[]> = { graphicsQuality: graphicsQualitySettings, graphicsBase: graphicsQualities };
  for (const name of graphicsOptionNames) out[graphicsSettingKey(name)] = allowedOptionTexts(name);
  return out as { [K in keyof GraphicsSettings]: readonly string[] };
})();

/** The own set as options; options the spec table does not know come from the default level. */
export function customOptions(s: GraphicsSettings): GraphicsOptions {
  const out: Record<string, boolean | number> = { ...graphicsPresets[defaultGraphicsQuality] };
  for (const name of graphicsOptionNames) out[name] = optionFromText(name, s[graphicsSettingKey(name)]);
  return out as unknown as GraphicsOptions;
}

/** What the 3D view gets: the chosen level's preset, or the own set. */
export function effectiveGraphics(s: GraphicsSettings): GraphicsOptions {
  return s.graphicsQuality === "custom" ? customOptions(s) : graphicsForQuality(s.graphicsQuality);
}

/** Choosing a level or "custom": only the choice changes; the own set and the level it started from stay as they are. */
export function patchForQuality(quality: GraphicsQualitySetting): Partial<GraphicsSettings> {
  return { graphicsQuality: quality };
}

/**
 * Changing one option. While a level is chosen, the own set starts from that level's values (so the other options keep what the
 * user sees), the one option changes, and the choice becomes "custom"; while "custom" is chosen only the option changes.
 */
export function patchForOption(s: GraphicsSettings, name: GraphicsOptionName, value: boolean | number): Partial<GraphicsSettings> {
  const from = s.graphicsQuality === "custom" ? customOptions(s) : graphicsForQuality(s.graphicsQuality);
  const patch: Record<string, string> = { ...customSettingsOf({ ...from, [name]: value }), graphicsQuality: "custom" };
  patch.graphicsBase = s.graphicsQuality === "custom" ? s.graphicsBase : s.graphicsQuality;
  return patch;
}

/** "Auf Stufe zurücksetzen": the level the own set started from, with its values as the own set. */
export function patchForReset(s: GraphicsSettings): Partial<GraphicsSettings> {
  const level = s.graphicsBase;
  return { ...customSettingsOf(graphicsPresets[level]), graphicsQuality: level, graphicsBase: level };
}

// ---- the section "Einzeln einstellen" of the tab --------------------------------------------------------------------------------

/** The individual options are open when the level is "Benutzerdefiniert" or the user opened them (remembered for the session). */
export const individualOptionsOpen = (quality: GraphicsQualitySetting, remembered: boolean): boolean => quality === "custom" || remembered;

let individualRemembered = false;

/** What the user last chose for the section, kept while the program runs (not stored: a new start begins closed). */
export const individualOptionsMemory = {
  get: (): boolean => individualRemembered,
  set: (open: boolean): void => {
    individualRemembered = open;
  },
};

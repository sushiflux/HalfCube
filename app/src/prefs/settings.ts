// User settings that only the settings dialog changes (no setting control lives in the work area). Colour theme,
// light or dark and the language have their own stores (theme/, i18n/); this is the rest. Values are validated when read,
// so a stored value that no longer exists falls back to the default instead of breaking the window.
import { MESH_QUALITIES, type MeshQuality } from "../files/export-types.ts";
import { defaultDisplayAccuracy, displayAccuracies, type DisplayAccuracy } from "../model/display-accuracy.ts";
import { defaultGraphicsSettings, graphicsAllowed, type GraphicsSettings } from "./graphics-settings.ts";
import { updateCheckModes, type UpdateCheckMode } from "../updates/schedule.ts";
import { displayStyles, type DisplayStyle, type OrbitMode, type Projection } from "../viewport/types.ts";
import { defaultSketchColour, type SketchFullColour } from "../theme/sketch-colour-default.ts";
import type { Mode, ThemeKey } from "../theme/themes.ts";
import type { Preferences } from "./preferences.ts";

export const timelineLabelModes = ["icons", "names"] as const;
/** "icons": the timeline shows only symbols; "names": symbols with the step names. */
export type TimelineLabelMode = (typeof timelineLabelModes)[number];

export const axisLabelModes = ["views", "xyz"] as const;
/** View initials (O, H, R) or X, Y, Z, for the axis navigator and the origin axes alike. */
export type AxisLabelSetting = (typeof axisLabelModes)[number];

export const sketchFillModes = ["band", "fill"] as const;
/** How the closed loops of a sketch are highlighted (green or blue when fully constrained, light red otherwise): the narrow inner band or the full area. */
export type SketchFillMode = (typeof sketchFillModes)[number];

export const sketchColourModes = ["auto", "green", "blue"] as const;
/**
 * The colour of the state "fully constrained": "auto" (default, nothing chosen yet) takes the start colour of the colour theme and mode
 * (theme/sketch-colour-default.ts: green, in the light "Farbsicher" blue), "green" and "blue" are the user's own choice and always win.
 */
export type SketchColourMode = (typeof sketchColourModes)[number];

/** The colour the sketch is drawn in: the user's choice, or the start colour of the active theme and mode while there is none. */
export function resolveSketchColour(setting: SketchColourMode, theme: ThemeKey, mode: Mode): SketchFullColour {
  return setting === "auto" ? defaultSketchColour(theme, mode) : setting;
}

export const fieldLooks = ["dimension", "tag"] as const;
/**
 * How a value looks that floats at the geometry while drawing or editing a dimension: "dimension" (default) draws the
 * measuring graphics and sets the value on the dimension line, "tag" is a filled label with a thin leader line.
 */
export type FieldLook = (typeof fieldLooks)[number];

export const measureLooks = ["ruler", "dimension", "leader"] as const;
/**
 * How the measure tool draws its result in the view: "ruler" (default; a neutral line with round foot points and the value
 * on it, the numbers in a palette), "dimension" (a drawing-style dimension line, the result in a strip at the bottom) or
 * "leader" (a thin accent line with ring foot points and a card on a leader line). Applies at once.
 */
export type MeasureLook = (typeof measureLooks)[number];

export const wheelZoomModes = ["down-out", "down-in"] as const;
/** Which way the mouse wheel zooms: "down-out" = wheel down zooms out (default), "down-in" = wheel down zooms in. */
export type WheelZoomSetting = (typeof wheelZoomModes)[number];

export const inputDevices = ["mouse", "touchpad"] as const;
/**
 * The input device the navigation is set up for (the viewport's navigation preset). "mouse": the wheel zooms, the middle button
 * pans. "touchpad": a two-finger swipe orbits, with Shift it pans, pinching zooms. Applies at once.
 */
export type InputDevice = (typeof inputDevices)[number];

export const onOffValues = ["on", "off"] as const;
/** A switch stored as text, like every other setting (the store keeps strings). */
export type OnOff = (typeof onOffValues)[number];

export const projections = ["perspective", "orthographic"] as const satisfies readonly Projection[];
/** Free orbiting may roll the view; "turntable" keeps Z vertical (shown to the user as "fixed up axis"). */
export const orbitModes = ["turntable", "free"] as const satisfies readonly OrbitMode[];

/** How often HalfCube looks for updates by itself (desktop program only; Einstellungen › Updates). */
export type UpdateCheckSetting = UpdateCheckMode;

export interface UiSettings extends GraphicsSettings {
  timelineLabels: TimelineLabelMode;
  axisLabels: AxisLabelSetting;
  wheelZoom: WheelZoomSetting;
  sketchFill: SketchFillMode;
  sketchColour: SketchColourMode;
  fieldLook: FieldLook;
  /** The look of the measure tool's result in the view (settings dialog, tab "view"). */
  measureLook: MeasureLook;
  /**
   * "on": finishing a sketch first sets the constraints its geometry says (the command "Abhängigkeiten automatisch setzen", as a step of its own
   * that can be undone). Default "off". A stored value that is neither is read as the default, so settings written before this one existed need no migration.
   */
  sketchAutoOnFinish: OnOff;
  updateCheck: UpdateCheckSetting;
  /** The input device of the navigation (applies at once). */
  inputDevice: InputDevice;
  /** An orbit that starts over a body turns around the surface point under the pointer, not around the view centre (applies at once). */
  orbitAtPointer: OnOff;
  // Start values of the navigation bar's switches: they set the state of a new window; the bar only changes the open window.
  startDisplayStyle: DisplayStyle;
  startProjection: Projection;
  startOrbitMode: OrbitMode;
  startGrid: OnOff;
  /**
   * How finely curved faces and edges are cut for display (the settings dialog's graphics tab). The model sends it
   * to the engine with every model.sync and a change rebuilds the current state at once. Display only.
   */
  displayAccuracy: DisplayAccuracy;
  /** How finely "3D drucken" cuts curved faces into triangles (the settings page "Drucken"; the same three steps as the mesh export). */
  printQuality: MeshQuality;
}

export const defaultSettings: UiSettings = {
  timelineLabels: "icons",
  axisLabels: "views",
  wheelZoom: "down-out",
  sketchFill: "band",
  sketchColour: "auto",
  fieldLook: "dimension",
  measureLook: "ruler",
  sketchAutoOnFinish: "off",
  updateCheck: "start",
  inputDevice: "mouse",
  orbitAtPointer: "on",
  startDisplayStyle: "shadedEdges",
  startProjection: "perspective",
  startOrbitMode: "turntable",
  startGrid: "on",
  displayAccuracy: defaultDisplayAccuracy,
  printQuality: "normal",
  // The graphics tab: the level, the level an own set started from, and the own set (graphics-settings.ts).
  ...defaultGraphicsSettings,
};

const allowed: { [K in keyof UiSettings]: readonly UiSettings[K][] } = {
  timelineLabels: timelineLabelModes,
  axisLabels: axisLabelModes,
  wheelZoom: wheelZoomModes,
  sketchFill: sketchFillModes,
  sketchColour: sketchColourModes,
  fieldLook: fieldLooks,
  measureLook: measureLooks,
  sketchAutoOnFinish: onOffValues,
  updateCheck: updateCheckModes,
  inputDevice: inputDevices,
  orbitAtPointer: onOffValues,
  startDisplayStyle: displayStyles,
  startProjection: projections,
  startOrbitMode: orbitModes,
  startGrid: onOffValues,
  displayAccuracy: displayAccuracies,
  printQuality: MESH_QUALITIES,
  ...graphicsAllowed,
} as { [K in keyof UiSettings]: readonly UiSettings[K][] };

export const settingKeys = Object.keys(defaultSettings) as (keyof UiSettings)[];

const preferenceKey = (key: keyof UiSettings): string => `settings.${key}`;

export interface SettingsStore {
  getState: () => UiSettings;
  subscribe: (listener: () => void) => () => void;
  set: <K extends keyof UiSettings>(key: K, value: UiSettings[K]) => void;
  /** Several settings in one step (one notification), for choices that belong together; a value that is not allowed is skipped. */
  setMany: (patch: Partial<UiSettings>) => void;
  /** Back to the defaults (the settings dialog's reset). */
  reset: () => void;
}

function read(preferences: Pick<Preferences, "get">): UiSettings {
  const out = { ...defaultSettings } as Record<keyof UiSettings, string>;
  for (const key of settingKeys) {
    const stored = preferences.get(preferenceKey(key));
    if (stored !== undefined && (allowed[key] as readonly string[]).includes(stored)) out[key] = stored;
  }
  return out as unknown as UiSettings;
}

export function createSettingsStore(preferences: Pick<Preferences, "get" | "set" | "remove">): SettingsStore {
  let state = read(preferences);
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of [...listeners]) listener();
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(key, value) {
      if (!(allowed[key] as readonly string[]).includes(value) || state[key] === value) return;
      state = { ...state, [key]: value };
      preferences.set(preferenceKey(key), value);
      emit();
    },
    setMany(patch) {
      const next = { ...state } as Record<string, string>;
      const changed: (keyof UiSettings)[] = [];
      for (const key of Object.keys(patch) as (keyof UiSettings)[]) {
        const value = patch[key];
        if (value === undefined || !(allowed[key] as readonly string[]).includes(value) || state[key] === value) continue;
        next[key] = value;
        changed.push(key);
      }
      if (changed.length === 0) return;
      state = next as unknown as UiSettings;
      for (const key of changed) preferences.set(preferenceKey(key), next[key] as string);
      emit();
    },
    reset() {
      for (const key of settingKeys) preferences.remove(preferenceKey(key));
      state = { ...defaultSettings };
      emit();
    },
  };
}

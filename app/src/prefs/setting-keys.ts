// The fixed list of program settings the page may store, and the shape of a stored value. Shared by the page, the preload script and
// the Electron main process: the main process refuses every key that is not listed here, so the page can never write anything else
// into the settings file. Kept free of imports except other import-free checks (the panel arrangement), because the preload bundle and the
// main process include it.
//
// A new setting needs its key here. tests/unit/prefs/setting-keys.test.ts fails while a key the page uses is missing (or a key here
// is no longer used), so the list cannot drift from the stores that read and write it.

import { isPanelLayoutText, MAX_PANEL_LAYOUT_LENGTH } from "../screens/main/panels/panel-layout-schema.ts";
import { COMMAND_RECENTS_KEY, isRecentsText, MAX_RECENTS_LENGTH } from "../screens/main/search/recents-schema.ts";
import { isKeyOverridesText, isKeyPresetText, KEY_OVERRIDES_KEY, KEY_PRESET_KEY, MAX_KEY_OVERRIDES_LENGTH } from "../keys/keymap-schema.ts";
import { isLineStylesText, LINE_STYLES_KEYS, MAX_LINE_STYLES_LENGTH } from "./line-styles-schema.ts";

export { COMMAND_RECENTS_KEY, KEY_OVERRIDES_KEY, KEY_PRESET_KEY };

/** The key of the arrangement of the movable panels (screens/main/panels/): a JSON text, checked by its own rule (see isSettingValue). */
export const PANEL_LAYOUT_KEY = "panels.layout";

/** The key of the place of the parameter window in the view ("left,top" in pixels; set by moving the window, screens/main/ParametersWindow.tsx). */
export const PARAMETERS_WINDOW_KEY = "parameters.window";

/** The key of the width of the manual panel beside the 3D view, in pixels (the panel is a column of its own, help/help-store.ts). */
export const HELP_WIDTH_KEY = "help.width";

/** What new drawings take over (screens/main/drawing/output/drawing-prefs.ts): the user's own name and default tolerance. The name is private. */
export const DRAWING_NAME_KEY = "drawing.name";
export const DRAWING_TOLERANCE_KEY = "drawing.tolerance";

/** What new sheets begin with, as a JSON text (app/src/drawing/template.ts). Its notes and texts are private like the name. */
export const DRAWING_TEMPLATE_KEY = "drawing.template";
export const MAX_DRAWING_TEMPLATE_LENGTH = 16_384;

/** The key of what the live helper has shown already: the names "intro", "main" and "sketch" separated by commas (help/live-helper-model.ts, parseSeen). */
export const HELP_SEEN_KEY = "help.seen";

/**
 * Keys outside the settings dialog: colour theme, light or dark, language, welcome screen, update bookkeeping, the arrangement of the panels
 * (changed in the work area by moving them; reset in the settings dialog), the list of recently used commands of the command search, and the
 * user's own line styles per colour theme and mode (set on the page "Darstellung → Linien" of the settings dialog; stored as their own keys
 * "lines.<theme>.<mode>" because each holds a JSON text with its own rule, see line-styles-schema.ts), and the key map of the page "Tastatur" (the
 * preset and the own changes on top of it, each with its own rule, see keys/keymap-schema.ts), and the format of the last successful export
 * ("export.lastFormat", set by the export dialog itself, no control in the settings dialog).
 */
const OTHER_KEYS = ["language", "theme.key", "theme.mode", "welcome.hidden", "updates.lastCheckAt", "updates.lastShownId", "export.lastFormat", PARAMETERS_WINDOW_KEY, PANEL_LAYOUT_KEY, HELP_WIDTH_KEY, HELP_SEEN_KEY, COMMAND_RECENTS_KEY, ...LINE_STYLES_KEYS, KEY_PRESET_KEY, KEY_OVERRIDES_KEY, DRAWING_NAME_KEY, DRAWING_TOLERANCE_KEY, DRAWING_TEMPLATE_KEY] as const;

/** The keys of the settings dialog (prefs/settings.ts and prefs/graphics-settings.ts), stored as `settings.<key>`. */
const DIALOG_KEYS = [
  "timelineLabels",
  "timelineGroups",
  "componentBand",
  "interfaceScale",
  "axisLabels",
  "wheelZoom",
  "sketchFill",
  "sketchColour",
  "fieldLook",
  "measureLook",
  "sketchAutoOnFinish",
  "helpCards",
  "helpClips",
  "updateCheck",
  "inputDevice",
  "mouseOrbit",
  "mousePan",
  "mouseRing",
  "orbitPivot",
  // Of earlier versions; still read (LEGACY_ORBIT_AT_POINTER_KEY in settings.ts).
  "orbitAtPointer",
  "startDisplayStyle",
  "startProjection",
  "startOrbitMode",
  "startGrid",
  "displayAccuracy",
  "graphicsQuality",
  "graphicsBase",
  "graphicsToneMapping",
  "graphicsGroundShadow",
  "graphicsShadowMapSize",
  "graphicsEnvironment",
  "graphicsResolutionScale",
  "graphicsRestSamples",
  "graphicsAmbientOcclusion",
  "graphicsReflections",
  "printQuality",
  "renderQuality",
  "renderSize",
  "filmSeconds",
  "filmDirection",
  "renderDevice",
] as const;

/** Every key a stored setting may have. */
export const SETTING_KEYS: readonly string[] = Object.freeze([...OTHER_KEYS, ...DIALOG_KEYS.map((k) => `settings.${k}`)]);

const KEY_SET: ReadonlySet<string> = new Set(SETTING_KEYS);

/** Longest stored value in UTF-16 code units. Today's values are a few characters (an ISO time is the longest); the limit leaves room. */
export const MAX_SETTING_VALUE_LENGTH = 1024;

/** Keys whose value has a rule of its own instead of the plain short text: the rule includes the length limit of that key. */
const VALUE_RULES: Readonly<Record<string, { maxLength: number; valid: (value: string) => boolean }>> = {
  [PANEL_LAYOUT_KEY]: { maxLength: MAX_PANEL_LAYOUT_LENGTH, valid: isPanelLayoutText },
  [COMMAND_RECENTS_KEY]: { maxLength: MAX_RECENTS_LENGTH, valid: isRecentsText },
  ...Object.fromEntries(LINE_STYLES_KEYS.map((key) => [key, { maxLength: MAX_LINE_STYLES_LENGTH, valid: isLineStylesText }])),
  [PARAMETERS_WINDOW_KEY]: { maxLength: 11, valid: (value) => /^\d{1,5},\d{1,5}$/.test(value) },
  [HELP_WIDTH_KEY]: { maxLength: 4, valid: (value) => /^\d{3,4}$/.test(value) },
  [HELP_SEEN_KEY]: { maxLength: 60, valid: (value) => /^[a-z]+(,[a-z]+)*$/.test(value) },
  [KEY_PRESET_KEY]: { maxLength: 16, valid: isKeyPresetText },
  [KEY_OVERRIDES_KEY]: { maxLength: MAX_KEY_OVERRIDES_LENGTH, valid: isKeyOverridesText },
  // Only the length here: a damaged template has to reach the page, which checks every value and tells the user (drawing/template.ts).
  [DRAWING_TEMPLATE_KEY]: { maxLength: MAX_DRAWING_TEMPLATE_LENGTH, valid: () => true },
};

/** Most entries one request may carry: every key once. */
export const MAX_SETTING_ENTRIES = SETTING_KEYS.length;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export function isSettingKey(key: unknown): key is string {
  return typeof key === "string" && KEY_SET.has(key);
}

/**
 * A stored value is a short text without control characters; what it means is checked by the store that reads it. A key with a rule of its
 * own (the panel arrangement, the recently used commands, the line styles, the key map) takes only a value that passes that rule, up to that key's own length limit.
 */
export function isSettingValue(value: unknown, key: string): value is string {
  if (typeof value !== "string" || value.length === 0 || CONTROL.test(value)) return false;
  const rule = Object.hasOwn(VALUE_RULES, key) ? VALUE_RULES[key] : undefined;
  if (rule) return value.length <= rule.maxLength && rule.valid(value);
  return value.length <= MAX_SETTING_VALUE_LENGTH;
}

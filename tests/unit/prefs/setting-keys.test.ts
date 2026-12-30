// The fixed key list of the settings file (app/src/prefs/setting-keys.ts) must be exactly the keys the page's stores use: a missing key
// would make the main process refuse a setting, an extra one would let the page store something nothing reads.
import { describe, expect, it } from "vitest";
import { DRAWING_NAME_KEY, DRAWING_TEMPLATE_KEY, DRAWING_TOLERANCE_KEY, isSettingKey, isSettingValue, MAX_SETTING_ENTRIES, HELP_SEEN_KEY, HELP_WIDTH_KEY, MAX_SETTING_VALUE_LENGTH, PARAMETERS_WINDOW_KEY, SETTING_KEYS } from "../../../app/src/prefs/setting-keys.ts";
import { LEGACY_ORBIT_AT_POINTER_KEY, settingKeys } from "../../../app/src/prefs/settings.ts";
import { languagePreferenceKey } from "../../../app/src/i18n/core.ts";
import { themePreferenceKeys } from "../../../app/src/theme/store.ts";
import { welcomeHiddenKey } from "../../../app/src/screens/welcome/preference.ts";
import { lastCheckPreferenceKey } from "../../../app/src/updates/controller.ts";
import { lastShownPreferenceKey } from "../../../app/src/updates/runtime.ts";
import { lastExportFormatKey } from "../../../app/src/screens/main/export-last-format.ts";
import { panelLayoutPreferenceKey } from "../../../app/src/screens/main/panels/panel-store.ts";
import { COMMAND_RECENTS_KEY } from "../../../app/src/screens/main/search/recents-schema.ts";
import { formatLineOverrides, lineStylesKey, MAX_LINE_STYLES_LENGTH } from "../../../app/src/prefs/line-styles-schema.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { KEY_OVERRIDES_KEY, KEY_PRESET_KEY, MAX_KEY_OVERRIDES_LENGTH } from "../../../app/src/keys/keymap-schema.ts";
import { defaultPanelLayout, formatPanelLayout, MAX_PANEL_LAYOUT_LENGTH } from "../../../app/src/screens/main/panels/panel-layout-schema.ts";

describe("setting keys", () => {
  it("are exactly the keys the stores read and write", () => {
    const used = [
      languagePreferenceKey,
      themePreferenceKeys.theme,
      themePreferenceKeys.mode,
      welcomeHiddenKey,
      lastCheckPreferenceKey,
      lastShownPreferenceKey,
      // The export dialog's memory of the format of the last successful export (screens/main/export-last-format.ts).
      lastExportFormatKey,
      panelLayoutPreferenceKey,
      // The place of the parameter window (screens/main/ParametersWindow.tsx).
      PARAMETERS_WINDOW_KEY,
      COMMAND_RECENTS_KEY,
      // The width of the manual panel beside the view (help/help-store.ts).
      HELP_WIDTH_KEY,
      // What the live helper has shown (help/live-helper-store.ts).
      HELP_SEEN_KEY,
      // The key map store (keys/keymap-store.ts): the preset and the user's own keys.
      KEY_PRESET_KEY,
      KEY_OVERRIDES_KEY,
      // The line styles store (prefs/line-styles-store.ts) reads and writes one key per colour theme and mode.
      ...themeKeys.flatMap((theme) => (["light", "dark"] as const).map((mode) => lineStylesKey(theme, mode))),
      // What new drawings take over (screens/main/drawing/output/drawing-prefs.ts).
      DRAWING_NAME_KEY,
      DRAWING_TOLERANCE_KEY,
      DRAWING_TEMPLATE_KEY,
      // A setting of earlier versions that is still read.
      LEGACY_ORBIT_AT_POINTER_KEY,
      ...settingKeys.map((k) => `settings.${k}`),
    ];
    expect([...SETTING_KEYS].sort()).toEqual([...new Set(used)].sort());
    expect(MAX_SETTING_ENTRIES).toBe(SETTING_KEYS.length);
  });

  it("refuse everything else", () => {
    expect(isSettingKey("theme.mode")).toBe(true);
    for (const key of ["", "theme", "settings.", "settings.unknown", "__proto__", "constructor", "halfcube.theme.mode", 42, null, undefined]) expect(isSettingKey(key)).toBe(false);
  });

  it("allow short texts without control characters as values", () => {
    expect(isSettingValue("dark", "theme.mode")).toBe(true);
    expect(isSettingValue("2026-12-11T10:00:00.000Z", "updates.lastCheckAt")).toBe(true);
    expect(isSettingValue("x".repeat(MAX_SETTING_VALUE_LENGTH), "theme.mode")).toBe(true);
    for (const value of ["", "x".repeat(MAX_SETTING_VALUE_LENGTH + 1), "a\u0000b", "line\nbreak", "\u007f", "\u0085", 1, true, null, undefined, {}]) expect(isSettingValue(value, "theme.mode")).toBe(false);
  });

  it("allow only a valid panel arrangement, up to its own length limit, as the value of the arrangement key", () => {
    const valid = formatPanelLayout(defaultPanelLayout());
    expect(isSettingValue(valid, "panels.layout")).toBe(true);
    // Any other text, however short, is refused for this key; a valid arrangement is an ordinary short text for other keys.
    for (const value of ["dark", "{}", "[]", "null", valid.replace('"v":2', '"v":3'), valid.replace("browser", "timeline"), `${valid} `.repeat(2)]) expect({ value, ok: isSettingValue(value, "panels.layout") }).toEqual({ value, ok: false });
    // Its own limit is above the plain one: a valid arrangement padded with spaces between the JSON tokens up to the limit still passes, one more character does not.
    const padded = valid.replace("{", "{" + " ".repeat(MAX_PANEL_LAYOUT_LENGTH - valid.length));
    expect(padded.length).toBe(MAX_PANEL_LAYOUT_LENGTH);
    expect(padded.length).toBeGreaterThan(MAX_SETTING_VALUE_LENGTH);
    expect(isSettingValue(padded, "panels.layout")).toBe(true);
    expect(isSettingValue(padded.replace("{", "{ "), "panels.layout")).toBe(false);
    expect(isSettingValue(padded, "theme.mode")).toBe(false);
  });

  it("allow only valid line styles, up to their own length limit, as the value of a line styles key", () => {
    const key = lineStylesKey("praezision", "dark");
    const valid = formatLineOverrides({ bodyEdge: { c: "#ff00ff", w: 2.5 }, construction: { d: "dotted" } })!;
    expect(isSettingValue(valid, key)).toBe(true);
    for (const value of ["dark", "{}", "[]", "null", valid.replace("bodyEdge", "unknownLine"), valid.replace("#ff00ff", "#FF00FF"), valid.replace("dotted", "wavy"), '{"sketchFull":{"d":"dashed"}}', '{"dimText":{"w":2}}'])
      expect({ value, ok: isSettingValue(value, key) }).toEqual({ value, ok: false });
    expect(isSettingValue(`{"bodyEdge":{"c":"#ff00ff"}}${" ".repeat(MAX_LINE_STYLES_LENGTH)}`, key)).toBe(false);
  });

  it("allow only a known preset and valid own keys, up to their own length limit, as the values of the key map keys", () => {
    expect(isSettingValue("standard", KEY_PRESET_KEY)).toBe(true);
    expect(isSettingValue("fusion", KEY_PRESET_KEY)).toBe(true);
    for (const value of ["", "solidworks", "Fusion", "halfcube "]) expect({ value, ok: isSettingValue(value, KEY_PRESET_KEY) }).toEqual({ value, ok: false });
    const valid = '{"body:hole":"H","sketch:line":""}';
    expect(isSettingValue(valid, KEY_OVERRIDES_KEY)).toBe(true);
    // A reserved key (Space, a digit, a fixed Ctrl shortcut, anything with Alt), an unknown kind of command, an empty map or no JSON at all is refused.
    for (const value of ["{}", "[]", "null", "dark", '{"body:hole":"Space"}', '{"body:hole":"3"}', '{"body:hole":"Ctrl+Z"}', '{"body:hole":"Alt+H"}', '{"menu:hole":"H"}', '{"body:hole":"HH"}', '{"body:hole":7}'])
      expect({ value, ok: isSettingValue(value, KEY_OVERRIDES_KEY) }).toEqual({ value, ok: false });
    expect(MAX_KEY_OVERRIDES_LENGTH).toBeGreaterThan(MAX_SETTING_VALUE_LENGTH);
    expect(isSettingValue(`${valid}${" ".repeat(MAX_KEY_OVERRIDES_LENGTH)}`, KEY_OVERRIDES_KEY)).toBe(false);
  });
});

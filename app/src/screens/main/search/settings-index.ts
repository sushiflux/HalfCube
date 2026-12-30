// What the command search knows of the settings dialog: one entry per row of the dialog, with the tab it is on and the test id of the row (the
// row the dialog scrolls to and marks when the search opens it). The names are the labels of the rows themselves (message keys, so the search always
// says what the dialog says, in the interface language). The rows of the graphics options come from the dialog's own list (graphics-options.ts),
// the others are listed here; tests/unit/screens/search/settings-index.test.ts compares this list with the rows the dialog's sources declare, so
// a new row that is not listed here (or a listed row that is gone) fails the test.
import type { MessageKey } from "../../../i18n/types.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";
import { LINE_STYLE_IDS } from "../../../prefs/line-styles-schema.ts";
import { graphicsOptionRows } from "../graphics-options.ts";
import { lineRowTestId } from "../lines-settings-model.ts";
import { hasDeviceChoice } from "../render/device-choice.ts";
import type { SettingsTab } from "../url-state.ts";

export interface SettingsIndexEntry {
  /** Unique; the entry's id in the search is "setting:<id>". */
  id: string;
  tab: SettingsTab;
  /** The `testId` of the row in the dialog (`data-testid`). */
  row: string;
  /** The row's name in the dialog. */
  label: MessageKey;
  /** More words it is found by (main.lines.alias.*, main.keys.pageAlias): see SearchEntry.alias. */
  alias?: MessageKey;
  /** The row is inside the folded section "Einzeln einstellen" of the graphics tab: the section has to be opened for the row to exist. */
  insideGraphicsSection?: boolean;
  /** Whether the dialog shows the row now; absent: always. */
  shown?: () => boolean;
}

/** The name of each tab (the second part of "Einstellungen › Navigation"). */
export const SETTINGS_TAB_LABEL: Readonly<Record<SettingsTab, MessageKey>> = {
  display: "main.settings.tabDisplay",
  lines: "main.lines.where",
  view: "main.settings.tabView",
  graphics: "main.settings.tabGraphics",
  navigation: "main.settings.tabNavigation",
  sketch: "main.settings.tabSketch",
  drawings: "main.drawingOutput.settings.tab",
  keys: "main.keys.tab",
  print: "steps.print.settings.tab",
  help: "main.help.settings.tab",
  updates: "main.settings.tabUpdates",
};

/** The rows of the settings dialog, in the order of its tabs. */
export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  { id: "theme", tab: "display", row: "setting-theme", label: "main.settings.theme" },
  { id: "mode", tab: "display", row: "setting-mode", label: "main.settings.mode" },
  { id: "language", tab: "display", row: "setting-language", label: "main.settings.language" },
  { id: "interfaceScale", tab: "display", row: "setting-interface-scale", label: "main.settings.interfaceScale" },
  { id: "timelineLabels", tab: "display", row: "setting-timeline", label: "main.settings.timeline" },
  { id: "timelineGroups", tab: "display", row: "setting-timeline-groups", label: "main.settings.timelineGroups" },
  { id: "componentBand", tab: "display", row: "setting-component-band", label: "steps.component.bandSetting" },
  { id: "axisLabels", tab: "display", row: "setting-axis-labels", label: "main.settings.axisLabels" },
  { id: "panelLayout", tab: "display", row: "setting-panel-layout", label: "main.settings.panelLayout" },
  // The page "Darstellung → Linien": the page itself and each line type of its list (the row chooses the line type).
  { id: "lines", tab: "lines", row: "setting-lines", label: "main.lines.pageName", alias: "main.lines.pageAlias" },
  ...LINE_STYLE_IDS.map((id): SettingsIndexEntry => ({ id: `line-${id}`, tab: "lines", row: lineRowTestId(id), label: `main.lines.types.${id}` as MessageKey, alias: `main.lines.alias.${id}` as MessageKey })),
  { id: "startDisplayStyle", tab: "view", row: "setting-start-display", label: "main.settings.bodyDisplay" },
  { id: "startProjection", tab: "view", row: "setting-start-projection", label: "main.settings.projection" },
  { id: "startGrid", tab: "view", row: "setting-start-grid", label: "main.settings.gridStart" },
  { id: "measureLook", tab: "view", row: "setting-measure-look", label: "main.settings.measureLook" },
  { id: "graphicsQuality", tab: "graphics", row: "setting-graphics-quality", label: "main.settings.graphics.quality" },
  { id: "displayAccuracy", tab: "graphics", row: "setting-display-accuracy", label: "main.settings.graphics.accuracy" },
  { id: "savedSteps", tab: "graphics", row: "setting-saved-steps", label: "main.settings.savedSteps.label" },
  { id: "renderDevice", tab: "graphics", row: "setting-render-device", label: "main.render.device.label", shown: hasDeviceChoice },
  ...graphicsOptionRows.map((row): SettingsIndexEntry => ({ id: `graphics-${row.name}`, tab: "graphics", row: `setting-graphics-${row.name}`, label: row.label, insideGraphicsSection: true })),
  { id: "inputDevice", tab: "navigation", row: "setting-input-device", label: "main.settings.inputDevice" },
  { id: "mouseOrbit", tab: "navigation", row: "setting-mouse-orbit", label: "main.mouse.orbit", alias: "main.mouse.orbitAlias" },
  { id: "mousePan", tab: "navigation", row: "setting-mouse-pan", label: "main.mouse.pan", alias: "main.mouse.panAlias" },
  { id: "mouseRing", tab: "navigation", row: "setting-mouse-ring", label: "main.mouse.ring", alias: "main.mouse.ringAlias" },
  { id: "orbitPivot", tab: "navigation", row: "setting-orbit-pivot", label: "main.mouse.pivot" },
  { id: "startOrbitMode", tab: "navigation", row: "setting-start-orbit", label: "main.settings.orbitKind" },
  { id: "wheelZoom", tab: "navigation", row: "setting-wheel-zoom", label: "main.settings.wheelZoom" },
  { id: "sketchFill", tab: "sketch", row: "setting-sketch-fill", label: "main.settings.sketchFill" },
  { id: "sketchColour", tab: "sketch", row: "setting-sketch-colour", label: "main.settings.sketchColour" },
  { id: "fieldLook", tab: "sketch", row: "setting-field-look", label: "main.settings.fieldLook" },
  { id: "sketchAutoOnFinish", tab: "sketch", row: "setting-sketch-auto-on-finish", label: "main.settings.sketchAutoOnFinish" },
  { id: "drawingName", tab: "drawings", row: "setting-drawing-name", label: "main.drawingOutput.settings.name" },
  { id: "drawingLogo", tab: "drawings", row: "setting-drawing-logo", label: "main.drawingOutput.settings.logo" },
  { id: "drawingTolerance", tab: "drawings", row: "setting-drawing-tolerance", label: "main.drawingOutput.settings.tolerance" },
  { id: "drawingTemplate", tab: "drawings", row: "setting-drawing-template", label: "main.drawingSheetSetup.template.title" },
  // The page "Tastatur": the page itself (its list of commands and keys) and the preset choice.
  { id: "keys", tab: "keys", row: "setting-keys", label: "main.keys.pageName", alias: "main.keys.pageAlias" },
  { id: "keysPreset", tab: "keys", row: "setting-keys-preset", label: "main.keys.presetName", alias: "main.keys.presetAlias" },
  { id: "printSlicer", tab: "print", row: "setting-print-slicer", label: "steps.print.settings.slicer" },
  { id: "printQuality", tab: "print", row: "setting-print-quality", label: "steps.print.settings.quality" },
  { id: "printCache", tab: "print", row: "setting-print-cache", label: "steps.print.settings.cache" },
  { id: "helpCards", tab: "help", row: "setting-help-cards", label: "main.help.settings.cards" },
  { id: "helpClips", tab: "help", row: "setting-help-clips", label: "main.help.settings.clips" },
  { id: "helpRestart", tab: "help", row: "setting-help-restart", label: "main.liveHelper.settings.restart" },
  { id: "updateChannel", tab: "updates", row: "setting-update-channel", label: "updates.settings.channel", alias: "updates.settings.channelAlias" },
  { id: "updateFrequency", tab: "updates", row: "setting-update-frequency", label: "updates.settings.frequency" },
  { id: "updateCheck", tab: "updates", row: "setting-update-check", label: "updates.settings.checkNow" },
];

/** What the window is asked to do for a settings entry: open the dialog on the tab and bring the row into view. */
export interface SettingsTarget {
  tab: SettingsTab;
  row: string;
  insideGraphicsSection: boolean;
}

export const targetOf = (entry: SettingsIndexEntry): SettingsTarget => ({ tab: entry.tab, row: entry.row, insideGraphicsSection: entry.insideGraphicsSection === true });

/** Glyph of every settings entry. */
export const SETTINGS_GLYPH: GlyphName = "settings";

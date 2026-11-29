// The rows of the "Grafik" tab: one descriptor per graphics option of the 3D view (storage and values are in
// prefs/graphics-settings.ts). The tab draws its option rows from this list, so a new viewport option is one entry here, one in
// graphicsOptionSpecs and its texts in the message catalogues.
import type { MessageKey } from "../../i18n/types.ts";
import type { GraphicsOptionName } from "../../prefs/graphics-settings.ts";

export interface GraphicsOptionRow {
  name: GraphicsOptionName;
  /** The row's name, a plain description of what it does, and what it costs (measured or labelled as an estimate). */
  label: MessageKey;
  help: MessageKey;
  cost: MessageKey;
  /** For a choice: the text of each value (by value). Switches use On / Off. */
  valueLabels?: Readonly<Record<number, MessageKey>>;
  /** The option does nothing while this switch is off: the choice stays visible, greyed out, with the reason. */
  needs?: GraphicsOptionName;
}

/** In the order the tab shows them. */
export const graphicsOptionRows: readonly GraphicsOptionRow[] = [
  { name: "toneMapping", label: "main.settings.graphics.toneMapping", help: "main.settings.graphics.toneMappingHelp", cost: "main.settings.graphics.toneMappingCost" },
  { name: "environment", label: "main.settings.graphics.environment", help: "main.settings.graphics.environmentHelp", cost: "main.settings.graphics.environmentCost" },
  { name: "groundShadow", label: "main.settings.graphics.groundShadow", help: "main.settings.graphics.groundShadowHelp", cost: "main.settings.graphics.groundShadowCost" },
  {
    name: "shadowMapSize",
    label: "main.settings.graphics.shadowMapSize",
    help: "main.settings.graphics.shadowMapSizeHelp",
    cost: "main.settings.graphics.shadowMapSizeCost",
    valueLabels: { 1024: "main.settings.graphics.size1024", 2048: "main.settings.graphics.size2048", 4096: "main.settings.graphics.size4096" },
    needs: "groundShadow",
  },
  {
    name: "resolutionScale",
    label: "main.settings.graphics.resolution",
    help: "main.settings.graphics.resolutionHelp",
    cost: "main.settings.graphics.resolutionCost",
    valueLabels: { 1: "main.settings.graphics.resolution1", 2: "main.settings.graphics.resolution2" },
  },
  {
    name: "restSamples",
    label: "main.settings.graphics.restSamples",
    help: "main.settings.graphics.restSamplesHelp",
    cost: "main.settings.graphics.restSamplesCost",
    valueLabels: {
      0: "main.settings.graphics.restSamples0",
      16: "main.settings.graphics.restSamples16",
      32: "main.settings.graphics.restSamples32",
      64: "main.settings.graphics.restSamples64",
    },
  },
  { name: "ambientOcclusion", label: "main.settings.graphics.ambientOcclusion", help: "main.settings.graphics.ambientOcclusionHelp", cost: "main.settings.graphics.ambientOcclusionCost" },
  { name: "reflections", label: "main.settings.graphics.reflections", help: "main.settings.graphics.reflectionsHelp", cost: "main.settings.graphics.reflectionsCost" },
];

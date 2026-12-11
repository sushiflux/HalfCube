// The words and numbers of an overlap entry, in the language and the units of the document: document/measured.ts writes the
// numbers, the same way in every checking tool. Pure functions.
import { measuredNumber, measuredUnit } from "../../document/measured.ts";
import type { DocumentSettings } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";

export interface OverlapFormat {
  readonly t: Translate;
  readonly decimalComma: boolean;
  readonly settings: DocumentSettings;
}

/** The unit of lengths and its third power: "mm", "mm³". */
export function unitsOf(settings: DocumentSettings): { length: string; volume: string } {
  return { length: measuredUnit("length", settings), volume: measuredUnit("volume", settings) };
}

/** A volume in mm³ as the number of the document unit's cube; no unit. */
export const volumeText = (f: OverlapFormat, mm3: number): string => measuredNumber("volume", mm3, f);

/** A length in mm as the number of the document unit, with its decimals; no unit. */
export const lengthText = (f: OverlapFormat, mm: number): string => measuredNumber("length", mm, f);

/** "3035.4 mm³" */
export const volumeWithUnit = (f: OverlapFormat, mm3: number): string => `${volumeText(f, mm3)} ${unitsOf(f.settings).volume}`;

/** The sides of the box that holds the overlap, along the three axes of the model, in mm. */
export interface Extent {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** "X 0,5 · Y 50 · Z 20 mm": every number says its axis, so no side can be taken for another. */
export const extentLine = (f: OverlapFormat, e: Extent): string => f.t("main.analysis.interference.extent", { x: lengthText(f, e.x), y: lengthText(f, e.y), z: lengthText(f, e.z), unit: unitsOf(f.settings).length });

/** "Bolzen × Halter" */
export const pairName = (f: OverlapFormat, a: string, b: string): string => f.t("main.analysis.interference.pairName", { a, b });

/** The text of the label beside the overlap in the view: "Überlappung 3035.4 mm³". */
export const chipText = (f: OverlapFormat, mm3: number): string => f.t("main.analysis.interference.chip", { volume: volumeText(f, mm3), unit: unitsOf(f.settings).volume });

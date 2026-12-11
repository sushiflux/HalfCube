// The words and numbers of a centre-of-mass entry, in the language and the units of the document: document/measured.ts
// writes the numbers, the same way in every checking tool. Pure functions.
import { measuredNumber, measuredUnit } from "../../document/measured.ts";
import type { DocumentSettings } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";

export interface MassFormat {
  readonly t: Translate;
  readonly decimalComma: boolean;
  readonly settings: DocumentSettings;
}

/** The unit of lengths, its third power and its fifth power: "mm", "mm³", "mm⁵". */
export function unitsOf(settings: DocumentSettings): { length: string; volume: string; moment: string } {
  return { length: measuredUnit("length", settings), volume: measuredUnit("volume", settings), moment: measuredUnit("moment", settings) };
}

/** A length in mm as the number of the document unit; no unit. */
export const lengthText = (f: MassFormat, mm: number): string => measuredNumber("length", mm, f);

/** A volume in mm³ as the number of the document unit's cube; no unit. */
export const volumeText = (f: MassFormat, mm3: number): string => measuredNumber("volume", mm3, f);

/** "X 70,0 · Y 66,1 · Z 31,2 mm" */
export function coordinatesLine(f: MassFormat, centre: { x: number; y: number; z: number }): string {
  return f.t("main.analysis.mass.coordinates", { x: lengthText(f, centre.x), y: lengthText(f, centre.y), z: lengthText(f, centre.z), unit: unitsOf(f.settings).length });
}

/** "Volumen 123 mm³" */
export const volumeLine = (f: MassFormat, mm3: number): string => f.t("main.analysis.mass.volumeLine", { volume: volumeText(f, mm3), unit: unitsOf(f.settings).volume });

/** "Masse 12,5 g" */
export const massLine = (f: MassFormat, mass: string, unit: string): string => f.t("main.analysis.mass.massLine", { mass, unit });

/** "Volumenschwerpunkt · Halter", or with every body made of a material "Massenschwerpunkt · Halter" */
export const titleOfBody = (f: MassFormat, name: string, byMass = false): string => f.t(byMass ? "main.analysis.mass.cardBodyMass" : "main.analysis.mass.cardBody", { name });

/** "Volumenschwerpunkt gesamt · 2 Körper", or "Massenschwerpunkt gesamt · 2 Körper" */
export const titleOfTotal = (f: MassFormat, count: number, byMass = false): string => f.t(byMass ? "main.analysis.mass.cardTotalMass" : "main.analysis.mass.cardTotal", { count });

// How the minimum radius display writes a length: in the unit of the document, with its decimals, with the unit behind it. Pure functions.
import type { DocumentSettings } from "../../document/types.ts";
import { numberText, numberUnit, type NumberRule } from "../common/number-field.ts";

const LENGTH: NumberRule = { kind: "length", min: 0, max: Infinity };

/** A length in mm as the number of the document unit, no unit behind it. */
export const lengthText = (mm: number, settings: DocumentSettings, decimalComma: boolean): string => numberText(LENGTH, mm, { settings, decimalComma });

/** A length in mm with the unit of the document behind it ("2,5 mm"). */
export const lengthWithUnit = (mm: number, settings: DocumentSettings, decimalComma: boolean): string => `${lengthText(mm, settings, decimalComma)} ${numberUnit(LENGTH, settings)}`;

/** The unit symbol of the document ("mm"). */
export const lengthUnit = (settings: DocumentSettings): string => numberUnit(LENGTH, settings);

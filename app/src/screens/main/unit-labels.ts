// The words for the length units in the interface: the short form the select field and the status bar show ("mm", "Zoll"),
// the name in the list ("Millimeter"), and the symbol (the data of units.ts: "mm", "in", "ft"). Stored lengths stay mm.
import type { LengthUnit } from "../../document/types.ts";
import { lengthUnitInfo } from "../../document/units.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";

const SHORT: Record<LengthUnit, MessageKey> = {
  mm: "files.units.shortMm",
  cm: "files.units.shortCm",
  m: "files.units.shortM",
  in: "files.units.shortIn",
  ft: "files.units.shortFt",
};

const NAME: Record<LengthUnit, MessageKey> = {
  mm: "files.units.mm",
  cm: "files.units.cm",
  m: "files.units.m",
  in: "files.units.in",
  ft: "files.units.ft",
};

/** What the select field and the status bar show: "mm", "cm", "m", and "Zoll" / "Fuß" in German ("in" / "ft" in English). */
export const unitShort = (t: Translate, unit: LengthUnit): string => t(SHORT[unit]);

/** "Millimeter", "Zoll" ... */
export const unitName = (t: Translate, unit: LengthUnit): string => t(NAME[unit]);

/** The symbol of the unit: "mm", "cm", "m", "in", "ft". */
export const unitSymbol = (unit: LengthUnit): string => lengthUnitInfo(unit).label;

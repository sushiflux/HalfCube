// Changing the document settings (units and decimals) as one undo step. Stored quantities stay in mm and degrees, so
// nothing but what is shown changes; the engine does not read the settings.
import { withCurrentFormat } from "./create.ts";
import { DEFAULT_PROJECTION, PROJECTION_METHODS, projectionOf } from "./drawings.ts";
import type { DocumentStore } from "./store.ts";
import type { DocumentSettings } from "./types.ts";
import { MAX_DECIMALS, isLengthUnit } from "./units.ts";

export type SettingsPatch = Partial<Pick<DocumentSettings, "lengthUnit" | "lengthDecimals" | "angleDecimals" | "massUnit" | "projection">>;

export type MassUnit = NonNullable<DocumentSettings["massUnit"]>;
export const MASS_UNITS: readonly MassUnit[] = ["g", "kg", "lb"];
/** The unit masses are shown in when the document names none. */
export const DEFAULT_MASS_UNIT: MassUnit = "g";

export const isMassUnit = (value: unknown): value is MassUnit => MASS_UNITS.includes(value as MassUnit);

/** The unit masses are shown in (the document stores the field only when it is not grams). */
export const massUnitOf = (settings: Pick<DocumentSettings, "massUnit">): MassUnit => settings.massUnit ?? DEFAULT_MASS_UNIT;

export type SettingsResult = { ok: true; settings: DocumentSettings } | { ok: false; field: keyof SettingsPatch; error: "invalid" };

const FIELDS = ["lengthUnit", "lengthDecimals", "angleDecimals"] as const;
const validDecimals = (n: unknown): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_DECIMALS;

/** Applies the given fields. A patch that changes nothing makes no undo step. */
export function changeDocumentSettings(store: DocumentStore, patch: SettingsPatch): SettingsResult {
  if (patch.lengthUnit !== undefined && !isLengthUnit(patch.lengthUnit)) return { ok: false, field: "lengthUnit", error: "invalid" };
  if (patch.lengthDecimals !== undefined && !validDecimals(patch.lengthDecimals)) return { ok: false, field: "lengthDecimals", error: "invalid" };
  if (patch.angleDecimals !== undefined && !validDecimals(patch.angleDecimals)) return { ok: false, field: "angleDecimals", error: "invalid" };
  if (patch.massUnit !== undefined && !isMassUnit(patch.massUnit)) return { ok: false, field: "massUnit", error: "invalid" };
  if (patch.projection !== undefined && !PROJECTION_METHODS.includes(patch.projection)) return { ok: false, field: "projection", error: "invalid" };
  const current = store.getSnapshot().settings;
  const next: DocumentSettings = { ...current };
  for (const k of FIELDS) {
    const v = patch[k];
    if (v !== undefined) Object.assign(next, { [k]: v });
  }
  // Grams is what an absent field means, so it is stored as no field: a document has one stored form per value.
  if (patch.massUnit !== undefined) {
    if (patch.massUnit === DEFAULT_MASS_UNIT) delete next.massUnit;
    else next.massUnit = patch.massUnit;
  }
  if (patch.projection !== undefined) {
    if (patch.projection === DEFAULT_PROJECTION) delete next.projection;
    else next.projection = patch.projection;
  }
  if (FIELDS.every((k) => next[k] === current[k]) && massUnitOf(next) === massUnitOf(current) && projectionOf(next) === projectionOf(current)) return { ok: true, settings: current };
  // Only the projection method decides about the format version (create.ts).
  store.commit((d) => (next.projection === current.projection ? { ...d, settings: next } : withCurrentFormat({ ...d, settings: next })));
  return { ok: true, settings: next };
}

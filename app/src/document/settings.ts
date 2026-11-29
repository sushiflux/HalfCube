// Changing the document settings (unit and decimals) as one undo step. Stored quantities stay in mm and degrees, so
// nothing but what is shown changes; the engine does not read the settings.
import type { DocumentStore } from "./store.ts";
import type { DocumentSettings } from "./types.ts";
import { MAX_DECIMALS, isLengthUnit } from "./units.ts";

export type SettingsPatch = Partial<Pick<DocumentSettings, "lengthUnit" | "lengthDecimals" | "angleDecimals">>;

export type SettingsResult = { ok: true; settings: DocumentSettings } | { ok: false; field: keyof SettingsPatch; error: "invalid" };

const FIELDS = ["lengthUnit", "lengthDecimals", "angleDecimals"] as const;
const validDecimals = (n: unknown): boolean => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_DECIMALS;

/** Applies the given fields. A patch that changes nothing makes no undo step. */
export function changeDocumentSettings(store: DocumentStore, patch: SettingsPatch): SettingsResult {
  if (patch.lengthUnit !== undefined && !isLengthUnit(patch.lengthUnit)) return { ok: false, field: "lengthUnit", error: "invalid" };
  if (patch.lengthDecimals !== undefined && !validDecimals(patch.lengthDecimals)) return { ok: false, field: "lengthDecimals", error: "invalid" };
  if (patch.angleDecimals !== undefined && !validDecimals(patch.angleDecimals)) return { ok: false, field: "angleDecimals", error: "invalid" };
  const current = store.getSnapshot().settings;
  const next: DocumentSettings = { ...current };
  for (const k of FIELDS) {
    const v = patch[k];
    if (v !== undefined) Object.assign(next, { [k]: v });
  }
  if (FIELDS.every((k) => next[k] === current[k])) return { ok: true, settings: current };
  store.commit((d) => ({ ...d, settings: next }));
  return { ok: true, settings: next };
}

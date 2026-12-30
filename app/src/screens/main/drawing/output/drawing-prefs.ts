// What new drawings take from the user: own name, default tolerance, own logo, template for sheets. The texts and the template lie in the program settings, the logo in the data folder of the program
// (files/drawing-logo-types.ts). The name is private: it goes into these settings and into drawings only, never into logs, reports or file names.
import { drawingTextIssue } from "../../../../document/drawings.ts";
import type { Drawing, DrawingSheet } from "../../../../document/types.ts";
import { formatTemplate, parseTemplate, templateOfSheet } from "../../../../drawing/template.ts";
import type { SheetTemplate } from "../../../../drawing/types.ts";
import type { DrawingDefaults } from "../../../../model/drawing-edit.ts";
import { formatTimestamp } from "../../../../i18n/core.ts";
import { i18n } from "../../../../i18n/runtime.ts";
import { getDesktopBridge } from "../../../../platform.ts";
import { preferences } from "../../../../prefs/preferences.ts";
import { DRAWING_NAME_KEY, DRAWING_TEMPLATE_KEY, DRAWING_TOLERANCE_KEY, isSettingValue } from "../../../../prefs/setting-keys.ts";

export type OwnTextKey = typeof DRAWING_NAME_KEY | typeof DRAWING_TOLERANCE_KEY;

export const ownText = (key: OwnTextKey): string => preferences.get(key) ?? "";

/** Stores a text that is fine to stand on a sheet; an empty one is forgotten. A text that is not fine is not stored. */
export function keepOwnText(key: OwnTextKey, value: string): boolean {
  if (drawingTextIssue(value) !== null) return false;
  const text = value.trim();
  if (text === "") preferences.remove(key);
  else preferences.set(key, text);
  return true;
}

/** Today's date as the language of the program writes it, without a time. */
export const todayText = (date: Date = new Date()): string => formatTimestamp(date, i18n.getState().language).split(" ")[0]!;

/** The kept template. "damaged": there is one, but it cannot be used; it stays until it is kept anew or forgotten. */
export type StoredTemplate = { readonly state: "none" | "damaged" } | { readonly state: "kept"; readonly template: SheetTemplate };

export function readTemplate(): StoredTemplate {
  const text = preferences.get(DRAWING_TEMPLATE_KEY);
  if (text === undefined) return { state: "none" };
  const template = parseTemplate(text);
  return template ? { state: "kept", template } : { state: "damaged" };
}

/** Keeps a sheet as the template for new ones. False, with nothing changed: the sheet cannot be one (parts list) or holds too much. */
export function keepTemplate(sheet: DrawingSheet, way: Drawing["way"]): boolean {
  const template = templateOfSheet(sheet, way);
  const text = template && formatTemplate(template);
  if (text === null || !isSettingValue(text, DRAWING_TEMPLATE_KEY)) return false;
  preferences.set(DRAWING_TEMPLATE_KEY, text);
  return true;
}

export const forgetTemplate = (): void => preferences.remove(DRAWING_TEMPLATE_KEY);

/** What a drawing that is made now takes over. A logo that cannot be read is left out: the drawing is made all the same. */
export async function newDrawingDefaults(): Promise<DrawingDefaults> {
  const logo = await getDesktopBridge()?.drawingLogo?.load().catch(() => null);
  const stored = readTemplate();
  return {
    name: ownText(DRAWING_NAME_KEY),
    tolerance: ownText(DRAWING_TOLERANCE_KEY),
    date: todayText(),
    ...(logo ? { logo } : {}),
    ...(stored.state === "kept" ? { template: stored.template } : {}),
    ...(stored.state === "damaged" ? { templateDamaged: true as const } : {}),
  };
}

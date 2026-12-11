// The rules of a section: the view cut at a plane, one side hidden, the cut closed with caps.
import { sectionTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type SectionSettings = SettingsOf<"section">;

/** Cut along the XZ plane, the cut closed. */
export const SECTION_DEFAULTS: Readonly<SectionSettings> = { plane: { kind: "originPlane", plane: "xz" }, offset: 0, flip: false, showCap: true };

export const sectionRules = defineAnalysisRules<"section">({
  kind: "section",
  ready: READY,
  group: "bodies",
  rank: 10,
  shows: "cut",
  targets: sectionTargets,
  defaults: () => structuredClone(SECTION_DEFAULTS) as SectionSettings,
});

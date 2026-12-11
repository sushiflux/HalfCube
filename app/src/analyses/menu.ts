// How the "Analyse" menu is laid out: the kinds that are offered under their headings, in one column or, when the window is too low for that, in two.
// A short menu (up to three kinds) has no headings. Pure functions.
import { rulesOf } from "./rules.ts";
import { ANALYSIS_GROUPS, type AnalysisGroup, type AnalysisKind } from "./types.ts";

export interface AnalysisMenuSection {
  /** The heading; null: none. */
  readonly group: AnalysisGroup | null;
  readonly kinds: readonly AnalysisKind[];
}

/** From this many kinds on the menu has headings. */
const HEADINGS_FROM = 4;
/** The heights (px) the layout reckons with: an entry with a sentence of two lines, a heading, and the title with the padding of the menu. */
const ENTRY_PX = 62;
const HEADING_PX = 28;
const FRAME_PX = 48;

/** The sections of the menu, from kinds that are in menu order already (ANALYSIS_KINDS). */
export function analysisMenuSections(kinds: readonly AnalysisKind[]): AnalysisMenuSection[] {
  if (kinds.length < HEADINGS_FROM) return kinds.length > 0 ? [{ group: null, kinds }] : [];
  return ANALYSIS_GROUPS.map((group) => ({ group, kinds: kinds.filter((k) => rulesOf(k).group === group) })).filter((s) => s.kinds.length > 0);
}

const heightOf = (sections: readonly AnalysisMenuSection[]): number => sections.reduce((px, s) => px + s.kinds.length * ENTRY_PX + (s.group ? HEADING_PX : 0), 0);

/** The sections in columns for a window of `room` px: one column when it fits, otherwise two that are cut between sections so the longer one is as short as possible. */
export function analysisMenuColumns(sections: readonly AnalysisMenuSection[], room: number): (readonly AnalysisMenuSection[])[] {
  if (sections.length < 2 || heightOf(sections) + FRAME_PX <= room) return [sections];
  const longer = (cut: number): number => Math.max(heightOf(sections.slice(0, cut)), heightOf(sections.slice(cut)));
  let best = 1;
  for (let cut = 2; cut < sections.length; cut++) if (longer(cut) < longer(best)) best = cut;
  return [sections.slice(0, best), sections.slice(best)];
}

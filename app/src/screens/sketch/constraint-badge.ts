// The look of the constraint symbols at the geometry (mockup round 2, variant A "Akzentstrich", decision E116).
// Pure, so the rules are tested in Node: which state a symbol is in, which cues tell the states apart WITHOUT colour, which classes
// draw them, and which ids count as "under the pointer" for the symbols' stronger rim.
//
// The states and how each one shows (the colour is never the only cue):
//   ok         the neutral rim in the constraint colour
//   partial    the notice colour on the accent part and the rim, a DASHED rim (partially redundant: the sketch is still solved)
//   conflict   the error colour on the accent part and the rim, a HEAVY rim (2 px) and a corner mark (conflicting or redundant)
//   selected   a ring in the selection colour round the symbol (any look)
//   hot        a dark rim (the text colour): the pointer is on the symbol, or on a curve or point the symbol is about
import { curveElements } from "../../document/sketch-elements.ts";
import type { Translate } from "../../i18n/core.ts";
import type { ConstraintState, SketchConstraintView, SketchView } from "../../model/editors.ts";

export type BadgeLook = "ok" | "partial" | "conflict";

/** The look of a state: ok stays calm, a partly repeated constraint is a notice, everything the engine refuses (or lost) is an error. */
export function badgeLook(state: ConstraintState): BadgeLook {
  if (state === "ok") return "ok";
  return state === "partiallyRedundant" ? "partial" : "conflict";
}

/** The accessible name of a symbol: its name, and for every state but "ok" the state in words (the rim and the corner mark are no use to a screen reader). */
export function badgeLabel(t: Translate, name: string, state: ConstraintState): string {
  return state === "ok" ? name : t("sketch.badge.withState", { name, state: t(`sketch.badge.state.${state}`) });
}

/** What tells a state apart when the colours are taken away. */
export interface BadgeCues {
  /** The rim is dashed (partial). */
  dashed: boolean;
  /** The rim is 2 px instead of 1 px (conflict). */
  heavy: boolean;
  /** A small triangle in the upper right corner (conflict). */
  corner: boolean;
  /** A ring in the selection colour outside the symbol (selected). */
  ring: boolean;
  /** The dark rim and the tint (the pointer is on the symbol or on what it is about). */
  dark: boolean;
}

export function badgeCues(look: BadgeLook, selected: boolean, hot: boolean): BadgeCues {
  return { dashed: look === "partial", heavy: look === "conflict", corner: look === "conflict", ring: selected, dark: hot };
}

/** The ids a hovered thing stands for. A curve stands for itself; a point also for the curves it is an end, a centre or a pole of. */
export function hotIds(hovered: string | null, view: Pick<SketchView, "lines" | "circles" | "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics" | "texts">): ReadonlySet<string> {
  const out = new Set<string>();
  if (hovered === null) return out;
  out.add(hovered);
  // A point wins the pick at the end of a line, so the symbols of that line would never be lit by pointing at the end; the owners of the point are lit too.
  for (const curve of curveElements(view)) if (curve.points.includes(hovered)) out.add(curve.id);
  return out;
}

/** The symbol is lit because the pointer is on one of the things it is about. */
export function isLitByHover(c: Pick<SketchConstraintView, "refs">, hot: ReadonlySet<string>): boolean {
  return hot.size > 0 && c.refs.some((r) => hot.has(r));
}

/** The id of the constraint behind an anchor: a constraint that joins two elements has a second anchor named "<id>#2". */
export function constraintIdOfAnchor(anchorId: string): string {
  return anchorId.split("#")[0]!;
}

const BASE = "absolute grid size-[24px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-sm border text-constraint";
// Operable (the selecting tool is active): the symbol takes the pointer. Otherwise it is only drawn and the pointer goes through to the geometry under it.
const TAKES_POINTER = "pointer-events-auto cursor-pointer";
const LETS_THROUGH = "pointer-events-none";

/**
 * Whether the symbols take the pointer: only while the selecting tool is active. A drawing, dimensioning, constraining or modifying tool needs every click
 * and every hover for the geometry, also where a symbol lies over a line, a dimension place or an edge; the symbols stay visible then.
 */
export function symbolsOperable(tool: string): boolean {
  return tool === "select";
}

// The dark rim of a lit symbol (or of one the pointer or the keyboard is on): the text colour as the rim and 1 px more inside it. No tint over the
// ground: a tint lowers the contrast of the notice colour in the light themes below 3:1 (Farbsicher) or 4.5:1 (Hoher Kontrast). Tailwind reads
// whole class names from the source, so every combination is written out; one box-shadow carries the selection ring and the inner rim together,
// so neither hides the other.
const LIT = "border-fg bg-viewport-2";
const ON_HOVER = "hover:border-fg focus-visible:border-fg";
const RING = "[box-shadow:0_0_0_2px_var(--c-selection)]";
const RIM = "[box-shadow:inset_0_0_0_1px_var(--c-text)]";
const RING_AND_RIM = "[box-shadow:0_0_0_2px_var(--c-selection),inset_0_0_0_1px_var(--c-text)]";
const RIM_ON_HOVER = "hover:[box-shadow:inset_0_0_0_1px_var(--c-text)] focus-visible:[box-shadow:inset_0_0_0_1px_var(--c-text)]";
const RING_AND_RIM_ON_HOVER =
  "hover:[box-shadow:0_0_0_2px_var(--c-selection),inset_0_0_0_1px_var(--c-text)] focus-visible:[box-shadow:0_0_0_2px_var(--c-selection),inset_0_0_0_1px_var(--c-text)]";

/**
 * The classes of a symbol. The accent part of the glyph reads the custom property --c-constraint-accent, which a notice or an error sets
 * on the button itself, so the glyph changes colour with no change to the glyph. The ring and the dark rim are shadows of the same box and
 * the heavy rim is part of its fixed size (border-box): nothing changes size and nothing around the symbol moves.
 */
export function badgeClasses(look: BadgeLook, selected: boolean, lit: boolean, operable = true): string {
  const cues = badgeCues(look, selected, lit);
  const parts: string[] = [BASE, operable ? TAKES_POINTER : LETS_THROUGH];
  // The accent part of the glyph always follows the state; a lit symbol replaces only the rim and the ground.
  if (look === "partial") parts.push("[--c-constraint-accent:var(--c-hover)]");
  else if (look === "conflict") parts.push("[--c-constraint-accent:var(--c-error)]");
  if (cues.dark) parts.push(LIT);
  else parts.push(look === "ok" ? "border-constraint" : look === "partial" ? "border-warning" : "border-error", "bg-viewport-2", ON_HOVER);
  if (cues.dashed) parts.push("border-dashed");
  if (cues.heavy) parts.push("border-2");
  if (cues.dark) parts.push(cues.ring ? RING_AND_RIM : RIM);
  else parts.push(cues.ring ? RING : "", cues.ring ? RING_AND_RIM_ON_HOVER : RIM_ON_HOVER);
  return parts.filter((p) => p !== "").join(" ");
}

/** The corner mark of a conflict: a triangle on the outer corner of the heavy rim. */
export const BADGE_CORNER_CLASSES = "pointer-events-none absolute -top-0.5 -right-0.5 size-0 border-t-[7px] border-l-[7px] border-t-error border-l-transparent";

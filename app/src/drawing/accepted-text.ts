// What a changed dimension said before, from the value the user last accepted. Pure functions.
import type { DrawingDimension } from "../document/types.ts";
import { lengthDecimalsOf } from "../document/units.ts";
import { chamferText } from "./chamfer.ts";
import type { HoleSource } from "./full-hole.ts";
import { acceptedHoleText } from "./hole-numbers.ts";
import { printedNumber, type DimensionFormat } from "./tolerance.ts";

/** The most decimals a dimension can have. */
const MOST_DECIMALS = 6;

/**
 * The accepted number as this dimension writes it, with more decimals where it would otherwise read like the one it has now: "9,998" and not "10" beside a 10. `hole`: the
 * text about the hole changed too, so the whole of it is said.
 */
export function acceptedText(d: DrawingDimension, now: number, format: DimensionFormat, hole?: { readonly words: HoleSource["words"] }): string {
  const written = (decimals: number | undefined, value: number): string => printedNumber({ kind: d.kind, decimals }, value, format);
  let decimals = d.decimals;
  if (Math.abs(d.was - now) > 1e-6)
    for (let more = decimals ?? (d.kind === "angle" ? 2 : lengthDecimalsOf(format.settings)); written(decimals, d.was) === written(decimals, now) && more < MOST_DECIMALS; ) decimals = ++more;
  const value = written(decimals, d.was);
  if (d.kind === "angle") return `${value}°`;
  if (d.kind === "chamfer" && d.wasAngle !== undefined) return chamferText({ length: d.was, angle: d.wasAngle }, (mm) => written(decimals, mm));
  return hole && d.wasHole ? acceptedHoleText(d.wasHole, value, hole.words) : value;
}

// What a hole and a shaft of two tolerance classes give together: how much play or interference, and which of the three kinds of fit that is. It is information only:
// no class is proposed or changed, and nothing of the model is touched. Pure functions.
import { limitsOf, parseClass, type ClassRefusal } from "./iso286.ts";

export type FitKind = "clearance" | "transition" | "interference";

export type FitInfo =
  /** `minClearance` and `maxClearance` in mm, the hole minus the shaft; below 0 it is interference. `hole` and `shaft`: the classes, the hole first as fits are written. */
  | { readonly state: "ok"; readonly hole: string; readonly shaft: string; readonly kind: FitKind; readonly minClearance: number; readonly maxClearance: number }
  /** `code`: the class that has no values. */
  | { readonly state: ClassRefusal; readonly code: string };

/** The fit of a class with the class of the other part at a nominal size in mm; undefined when both are holes or both are shafts. */
export function fitOf(code: string, partner: string, size: number): FitInfo | undefined {
  const first = parseClass(code), second = parseClass(partner);
  if (!first) return { state: "unknownClass", code };
  if (!second) return { state: "unknownClass", code: partner };
  if (first.hole === second.hole) return undefined;
  const [hole, shaft] = first.hole ? [code, partner] : [partner, code];
  const h = limitsOf(hole, size), s = limitsOf(shaft, size);
  if (h.state !== "ok") return { state: h.state, code: hole };
  if (s.state !== "ok") return { state: s.state, code: shaft };
  // In whole thousandths of a µm, so that 0 is 0.
  const mm = (um: number) => Math.round(um * 1000) / 1e6 + 0;
  const maxClearance = mm(h.upper - s.lower), minClearance = mm(h.lower - s.upper);
  const kind = minClearance >= 0 ? "clearance" : maxClearance <= 0 ? "interference" : "transition";
  return { state: "ok", hole, shaft, kind, minClearance, maxClearance };
}

/** Pairs in common use, hole first, to pick from; any other class can be typed. `basisHole`: the hole stays H; `basisShaft`: the shaft stays h. */
export const LISTED_FITS: Readonly<Record<"basisHole" | "basisShaft", readonly (readonly [hole: string, shaft: string])[]>> = {
  basisHole: [["H11", "c11"], ["H9", "d9"], ["H8", "f7"], ["H7", "g6"], ["H7", "h6"], ["H7", "k6"], ["H7", "n6"], ["H7", "p6"], ["H7", "s6"], ["H7", "u6"]],
  basisShaft: [["C11", "h11"], ["D9", "h9"], ["F8", "h7"], ["G7", "h6"], ["H7", "h6"], ["K7", "h6"], ["N7", "h6"], ["P7", "h6"], ["S7", "h6"], ["U7", "h6"]],
};

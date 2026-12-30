// The numbers and texts of tolerance frames and surface signs, as they are written on the sheet: a tolerance in the unit of the document like that of a dimension, a
// roughness always in µm. Nothing is rounded away.
import type { Drawing } from "../../document/types.ts";
import type { DrawingDatumSymbol, DrawingSymbol } from "../../engine/generated/protocol.ts";
import { lengthUnitOf, unitToMm } from "../../document/units.ts";
import { DIAMETER } from "../text.ts";
import { toleranceSize, type DimensionFormat } from "../tolerance.ts";
import { NEEDS_DATUM, NO_DATUM } from "./glyphs.ts";

/** A roughness, in µm whatever the unit of the document. */
export function symbolNumber(value: number, decimalComma: boolean): string {
  // Nine decimals are far finer than anything that is made; trailing zeros say nothing.
  const fixed = value.toFixed(9).replace(/\.?0+$/, "");
  const text = fixed === "0" || fixed === "" ? String(value) : fixed;
  return decimalComma ? text.replace(".", ",") : text;
}

/** What the middle compartment of a frame says. */
export const frameValue = (symbol: { readonly value: number; readonly round?: true }, format: DimensionFormat): string => `${symbol.round ? DIAMETER : ""}${toleranceSize(symbol.value, format)}`;

export const surfaceText = (symbol: { readonly parameter?: "Ra" | "Rz"; readonly value?: number; readonly text?: string }, decimalComma: boolean): string =>
  symbol.parameter !== undefined && symbol.value !== undefined ? `${symbol.parameter} ${symbolNumber(symbol.value, decimalComma)}` : (symbol.text ?? "");

/** Something worth a second look in what the user entered. A hint only: nothing is refused and nothing is changed. */
export type SymbolHint =
  /** A sign that relates two features has no datum. */
  | { readonly kind: "datumMissing" }
  /** A sign about the shape alone names a datum. */
  | { readonly kind: "datumNotNeeded" }
  /** A frame names a letter no datum of the drawing carries. */
  | { readonly kind: "datumUnknown"; readonly letters: string }
  /** Another datum of the drawing has the same letter. */
  | { readonly kind: "letterTwice"; readonly letter: string };

export function symbolHints(symbol: DrawingSymbol, all: readonly DrawingSymbol[]): SymbolHint[] {
  const datums = all.filter((s): s is DrawingDatumSymbol => s.kind === "datum");
  if (symbol.kind === "datum") return datums.some((d) => d.id !== symbol.id && d.letter === symbol.letter) ? [{ kind: "letterTwice", letter: symbol.letter }] : [];
  if (symbol.kind !== "frame") return [];
  const hints: SymbolHint[] = [];
  if (!symbol.datums?.length && NEEDS_DATUM.includes(symbol.sign)) hints.push({ kind: "datumMissing" });
  if (symbol.datums?.length && NO_DATUM.includes(symbol.sign)) hints.push({ kind: "datumNotNeeded" });
  const unknown = (symbol.datums ?? []).filter((letter) => !datums.some((d) => d.letter === letter));
  if (unknown.length) hints.push({ kind: "datumUnknown", letters: unknown.join(", ") });
  return hints;
}

/** The first letter no datum of the drawing has; I, O and Q are left out, they read like digits. */
export function nextDatumLetter(drawing: Pick<Drawing, "sheets">): string {
  const taken = new Set(drawing.sheets.flatMap((s) => (s.symbols ?? []).flatMap((x) => (x.kind === "datum" ? [x.letter] : []))));
  const letters = "ABCDEFGHJKLMNPRSTUVWXYZ".split("");
  return letters.find((l) => !taken.has(l)) ?? letters.map((l) => l + l).find((l) => !taken.has(l)) ?? "A";
}

/** The largest number a symbol holds. */
const MOST = 10_000_000;

/** A number above 0 as it is typed, with a comma or a point; null: it is none. */
export function typedNumber(typed: string): number | null {
  const text = typed.trim().replace(",", ".");
  const value = /^(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : Number.NaN;
  return value > 0 && value <= MOST ? value : null;
}

/** The same for a tolerance typed in the unit of the document; in mm. */
export function typedTolerance(typed: string, { settings }: Pick<DimensionFormat, "settings">): number | null {
  const value = typedNumber(typed), mm = value === null ? 0 : unitToMm(value, lengthUnitOf(settings));
  return mm > 0 && mm <= MOST ? mm : null;
}

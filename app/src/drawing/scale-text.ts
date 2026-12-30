// A scale as it is written and typed. It is stored as two whole numbers, paper and model, so that 1 : 2,5 is 2 to 5. Pure functions.
import type { DrawingScale } from "../document/types.ts";

/** The largest whole number on either side of a stored scale. */
export const MOST_SCALE_NUMBER = 1000;
/** A written side of a scale has at most this many decimals; more of them are kept as the two whole numbers. */
const MOST_DECIMALS = 3;
/** Longer than any scale that can be stored. */
const MOST_CHARS = 40;

const terminating = (value: number): string | undefined => {
  const shifted = value * 10 ** MOST_DECIMALS;
  return Math.abs(shifted - Math.round(shifted)) < 1e-9 * Math.max(1, shifted) ? String(Number(value.toFixed(MOST_DECIMALS))) : undefined;
};

/** "1:2", "5:1"; a scale with neither side 1 reads against 1 where that is a short number: 2 to 5 as "1:2,5", 5 to 2 as "2,5:1". */
export function scaleText({ paper, model }: DrawingScale, decimalComma: boolean): string {
  const plain = `${paper}:${model}`;
  if (paper === 1 || model === 1) return plain;
  const other = terminating(model >= paper ? model / paper : paper / model);
  if (other === undefined) return plain;
  const written = decimalComma ? other.replace(".", ",") : other;
  return model >= paper ? `1:${written}` : `${written}:1`;
}

/** form: it is not "number : number". range: it cannot be stored as two whole numbers from 1 to 1000. */
export type ParsedScale = { readonly scale: DrawingScale } | { readonly problem: "form" | "range" };

const TYPED = /^\s*(\d+)(?:[.,](\d+))?\s*:\s*(\d+)(?:[.,](\d+))?\s*$/;

const divisor = (a: bigint, b: bigint): bigint => (b === 0n ? a : divisor(b, a % b));

/** Reads what the user typed, such as "1:2,5" or "2 : 1", as the smallest two whole numbers of that ratio. */
export function parseScale(typed: string): ParsedScale {
  const found = typed.length <= MOST_CHARS ? TYPED.exec(typed) : null;
  if (!found) return { problem: "form" };
  const [, paperWhole, paperRest = "", modelWhole, modelRest = ""] = found;
  // Both sides are brought to the same number of decimals, so that they are whole numbers.
  const places = Math.max(paperRest.length, modelRest.length);
  const paper = BigInt(paperWhole + paperRest.padEnd(places, "0")), model = BigInt(modelWhole! + modelRest.padEnd(places, "0"));
  if (paper === 0n || model === 0n) return { problem: "range" };
  const by = divisor(paper, model), most = BigInt(MOST_SCALE_NUMBER);
  if (paper / by > most || model / by > most) return { problem: "range" };
  return { scale: { paper: Number(paper / by), model: Number(model / by) } };
}

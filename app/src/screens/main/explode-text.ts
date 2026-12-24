// What a typed percentage of the exploded view means and what is wrong with it. Pure, tested in Node.
export type PercentProblem = "percentEmpty" | "percentNotNumber" | "percentRange";

const PLAIN = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
const read = (text: string): number => Number(text.trim().replace(/\s*%$/, "").replace(",", "."));

/** Why the text is no percentage, or null. */
export function percentProblem(text: string): PercentProblem | null {
  const plain = text.trim().replace(/\s*%$/, "");
  if (plain === "") return "percentEmpty";
  if (!PLAIN.test(plain)) return "percentNotNumber";
  const value = read(text);
  return value < 0 || value > 100 ? "percentRange" : null;
}

/** The whole percentage the text means, or null when it means none. */
export const percentValue = (text: string): number | null => (percentProblem(text) === null ? Math.round(read(text)) : null);

export const explodeKey = (id: string): `steps.explode.${PercentProblem}` => `steps.explode.${id as PercentProblem}`;

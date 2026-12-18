// The pseudo language of the layout checks (?lang=pseudo, dev builds only): every text of the window gets longer and carries marks at both ends, so a place
// that has no room for a longer language shows itself - the closing mark is missing on the screen or the element is wider inside than outside. It is
// no language of the registry: nothing can choose it, and no other build loads it.

/** Opens and closes every text; a text that is cut off has lost the closing mark. */
export const PSEUDO_OPEN = "⟦";
export const PSEUDO_CLOSE = "⟧";

/** How much longer a text gets: short words grow the most when they are translated, whole sentences the least. */
export function extraLength(length: number): number {
  const share = length <= 10 ? 0.6 : length <= 25 ? 0.45 : length <= 60 ? 0.35 : 0.25;
  return Math.max(2, Math.round(length * share));
}

const FILL = "ëßâg ";

/** The text with its marks and its extra length; placeholders stay whole, and an empty text stays empty. */
export function pseudoText(text: string): string {
  if (text.trim() === "") return text;
  const visible = text.replace(/\{\w+\}/g, "").length;
  const fill = FILL.repeat(Math.ceil(extraLength(visible) / FILL.length)).slice(0, extraLength(visible)).trimEnd();
  return `${PSEUDO_OPEN}${text}·${fill}${PSEUDO_CLOSE}`;
}

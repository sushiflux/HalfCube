// Where a long word may break in a narrow place. The window has no hyphenation dictionaries, so `hyphens: auto` does nothing here; the break points are put in as
// soft hyphens, which show only where the line really breaks. The rule goes by the sound of the letters (a syllable starts with the last consonant before its
// vowel), so it serves names in any of the languages, also those a user typed. Pure.
const SOFT = "\u00ad";
/** Shorter words fit in the narrowest tile whole. A wide letter counts for one and a half. */
const LONG = 12;
const WIDE = /[mwжмфшщю]/gi;
const lengthOf = (word: string): number => word.length + (word.match(WIDE)?.length ?? 0) / 2;
/** The fewest letters before and after a break. */
const KEEP = 3;

const VOWELS = /[aeiouyàáâãäåæèéêëìíîïòóôöøœùúûüýÿаеёиоуыэюя]+/gi;
// Letters that stay together at the start of a syllable; "st" only before the vowels compounds begin with (Edel-stahl, but gebürs-tet).
const ONSET = /(?:sch|ch|ck|ph|th|gn|st(?=$)|[bcdfgkpt]r|[bcfgkp]l|[бвгдкпт]р|[бгкп]л|.[ьъ]*)$/i;
const STEM = /^(?:[aäoöuü]|ei)/i;

function breaksOf(word: string): number[] {
  const nuclei = [...word.matchAll(VOWELS)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
  return nuclei.slice(1).flatMap(({ from }, i) => {
    const between = word.slice(nuclei[i]!.to, from);
    const found = ONSET.exec(between)?.[0] ?? "";
    // The end of the consonants reads "st": it opens a stem or is split.
    const onset = found.toLowerCase() === "st" && !STEM.test(word.slice(from)) ? 1 : found.length;
    const at = from - onset;
    return at >= KEEP && word.length - at >= KEEP ? [at] : [];
  });
}

/** The text with a soft hyphen at every place a long word may break; short words stay whole. */
export const softHyphens = (text: string): string =>
  text.replace(/\p{L}+…?/gu, (word) => {
    if (lengthOf(word) < LONG) return word;
    const at = new Set(breaksOf(word));
    return word.split("").map((letter, i) => (at.has(i) ? SOFT + letter : letter)).join("");
  });

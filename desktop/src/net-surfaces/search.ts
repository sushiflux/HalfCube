// Searching in the list of the service, on this computer. Every word the user typed has to be found, itself or as one of its English words (words.ts). It finds what
// was asked for and nothing else: no surface is ever proposed for a part. Pure functions, tested in Node.
import type { NetSurfaceGroup } from "../../../app/src/net-surfaces/types.ts";
import type { ListedSurface } from "./service-answers.ts";
import { FILL_WORDS, SEARCH_WORDS } from "./words.ts";

/**
 * The words of a text without accents and capitals: "Weiße Eiche" gives "weisse" and "eiche". Some signs become up to 18 when they are taken apart; what goes beyond
 * twice the length is dropped, so that a list full of them does not keep the program busy. A letter with one accent becomes two.
 */
export const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll("œ", "oe")
    .normalize("NFKD")
    .slice(0, 2 * text.length)
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");

const FILL = new Set(wordsOf(FILL_WORDS));
const DICTIONARY = SEARCH_WORDS.map(([english, others]) => ({ english: wordsOf(english), others: wordsOf(others) }));

/** From this length on the beginning of a word finds it, and a longer word with it at its beginning too ("eichenbretter": "eichen"). */
const MIN_BEGINNING = 3;
const MIN_STEM = 4;

const meaning = (fits: (other: string) => boolean): string[] => DICTIONARY.filter(({ others }) => others.some(fits)).flatMap(({ english }) => english);

/** The words of the service one typed word stands for. A whole word of the list counts before one with another ending ("roter": "rot"), and that before a beginning. */
function englishOf(word: string): string[] {
  const whole = meaning((other) => other === word);
  if (whole.length > 0 || word.length < MIN_BEGINNING) return whole;
  const cut = [word.slice(0, -1), word.slice(0, -2)].filter((stem) => stem.length >= MIN_BEGINNING);
  // Or the last letter is another one: "rossi" and "rosso".
  const bent = meaning((other) => cut.includes(other) || (other.length >= MIN_STEM && other.slice(0, -1) === cut[0]));
  if (bent.length > 0) return bent;
  const stem = cut.at(-1);
  return meaning((other) => other.startsWith(word) || (other.length >= MIN_STEM && word.startsWith(other)) || (stem !== undefined && stem.length >= MIN_STEM && other.startsWith(stem)));
}

const GROUP_OF = new Map<string, NetSurfaceGroup>(Object.entries({
  Wood: "wood",
  "Textiles & Leather": "soft",
  Metal: "metal",
  Stone: "stone",
  "Brick & Block": "stone",
  Concrete: "stone",
  Ceramic: "stone",
}));
export const groupOf = (surface: Pick<ListedSurface, "category">): NetSurfaceGroup => GROUP_OF.get(surface.category.split("/")[0]!) ?? "other";

/** How well a word fits among others: 2 the whole word, 1 its beginning, 0 not at all. */
const fit = (words: readonly string[], word: string): number => (words.includes(word) ? 2 : word.length >= MIN_BEGINNING && words.some((w) => w.startsWith(word)) ? 1 : 0);

interface Indexed {
  surface: ListedSurface;
  /** The words of the name, the category and the tags, with what a find among them counts. */
  fields: readonly { words: readonly string[]; weight: number }[];
}

/** The category without a first part that names two things at once: not everything under "Textiles & Leather" is leather. */
const ownCategory = (category: string): string => category.replace(/^[^/]* & [^/]*\/?/, "");

export type SurfaceIndex = readonly Indexed[];

export const indexOf = (list: readonly ListedSurface[]): SurfaceIndex =>
  list.map((surface) => ({
    surface,
    fields: [
      { words: wordsOf(`${surface.name} ${surface.id.replaceAll("_", " ")}`), weight: 9 },
      { words: wordsOf(ownCategory(surface.category)), weight: 3 },
      { words: wordsOf(surface.tags.join(" ")), weight: 1 },
    ],
  }));

/** What was asked for, the best first; with the same rank the one that is used more. Without words: everything of the group. */
export function searchIn(index: SurfaceIndex, query: string, group: NetSurfaceGroup | null): ListedSurface[] {
  const typed = wordsOf(query), telling = typed.filter((word) => !FILL.has(word));
  // Signs without a letter or a digit ask for something that is not there, not for everything.
  if (typed.length === 0 && query.trim() !== "") return [];
  const asked = (telling.length > 0 ? telling : typed).map((word) => [word, ...englishOf(word)]);
  const found: { surface: ListedSurface; rank: number }[] = [];
  for (const { surface, fields } of index) {
    if (group !== null && groupOf(surface) !== group) continue;
    let rank = 0;
    const all = asked.every((words) => {
      const best = Math.max(...words.flatMap((word) => fields.map((field) => field.weight * fit(field.words, word))));
      rank += best;
      return best > 0;
    });
    if (all) found.push({ surface, rank });
  }
  return found.sort((a, b) => b.rank - a.rank || b.surface.downloads - a.surface.downloads || (a.surface.id < b.surface.id ? -1 : 1)).map(({ surface }) => surface);
}

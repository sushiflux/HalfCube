// The search words of the program's languages for the words the service uses. Its names and tags are English; what the user types is looked up here on this computer.
// Left: the words of the service, right: German, Spanish, French, Italian and Russian ones, each a single word. The beginning of a word is enough in a search.
// The table is words.json.
import table from "./words.json" with { type: "json" };

export const SEARCH_WORDS = table.words as unknown as readonly (readonly [english: string, others: string])[];

/** Small words that say nothing about a surface. */
export const FILL_WORDS: string = table.fill;

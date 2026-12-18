// Stable section ids of the user manual, shared by the HTML build (build.mjs), the anchor check (check-anchors.mjs) and the program
// (app/src/help/manual-anchors.ts names ids from here).
//
// THE RULE (the same section gets the same id in German and English, because both manuals number their sections alike):
//   "# 7 ..."        -> s-7              chapter
//   "## 7.12 ..."    -> s-7-12           numbered section; this is the id code refers to
//   "### 7.12.3 ..." -> s-7-12-3         numbered sub-section (if a manual ever numbers them)
//   "### Title"      -> s-7-12--title    unnumbered sub-heading: id of the nearest numbered heading above it, "--", then the slug of
//                                        its text. The slug is language-specific and moves when the text is reworded, so code never
//                                        refers to it; it only exists so a link to such a heading can be copied from the page.
// Repeated slugs below one section get -2, -3 ... A number that occurs twice in one manual is an error.
import { Lexer, marked } from "marked";

/** What a section id looks like (numbered ids and the slug form), also used to validate an id that comes from outside. */
export const ANCHOR_PATTERN = /^s-\d+(?:-\d+)*(?:--[a-z0-9]+(?:-[a-z0-9]+)*)?$/;

/** The slug of a heading text: lower case, ASCII letters and digits, single hyphens (the same rule the PDF uses for its ids). */
export function slugOf(text) {
  return text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "abschnitt";
}

/** Splits "7.12 Title" into the number and the title; number is "" for an unnumbered heading. */
export function splitHeading(text) {
  const match = /^(\d+(?:\.\d+)*)\s+([\s\S]*)$/.exec(text.trim());
  return match ? { number: match[1], title: match[2].trim() } : { number: "", title: text.trim() };
}

/** Section id of a number such as "7.12" (no slug). */
export const idOfNumber = (number) => `s-${number.replace(/\./g, "-")}`;

/**
 * Returns a function that gives each heading token, in document order, its id. Pass it the heading tokens of one manual only.
 * Throws when a section number repeats.
 */
export function createIdAssigner() {
  const used = new Set();
  let parent = "s-0";
  return (token) => {
    const { number, title } = splitHeading(token.text);
    let id;
    if (number) {
      id = idOfNumber(number);
      if (used.has(id)) throw new Error(`Die Abschnittsnummer ${number} kommt zweimal vor ("${token.text}").`);
      parent = id;
    } else if (token.depth === 1) {
      id = slugOf(title);
      while (used.has(id)) id += "-x";
    } else {
      const base = `${parent}--${slugOf(title)}`;
      id = base;
      for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
    }
    used.add(id);
    return id;
  };
}

/**
 * Every heading of a manual with its id, in document order: [{ id, depth, number, title }]. `title` is the heading text without
 * the number and without Markdown markup that marked has already resolved (code spans keep their text).
 */
export function collectAnchors(markdown) {
  const text = markdown.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "");
  const assign = createIdAssigner();
  const anchors = [];
  // walkTokens visits nested tokens too, in the order the renderer meets the headings
  void marked.walkTokens(new Lexer().lex(text), (token) => {
    if (token.type !== "heading") return;
    const { number, title } = splitHeading(token.text);
    anchors.push({ id: assign(token), depth: token.depth, number, title });
  });
  return anchors;
}

/**
 * Checks topic -> section id tables against the anchors of both languages.
 * @param {Record<string, string>} topics         help topic key -> section id
 * @param {Record<string, {id: string}[]>} byLang language -> collectAnchors() result
 * @returns {string[]} one message per problem (empty = fine)
 */
export function checkTopics(topics, byLang) {
  const errors = [];
  const languages = Object.keys(byLang);
  for (const [topic, id] of Object.entries(topics)) {
    if (!ANCHOR_PATTERN.test(id)) {
      errors.push(`Thema "${topic}": "${id}" ist keine Abschnittskennung (Form s-7-12).`);
      continue;
    }
    for (const lang of languages) {
      if (!byLang[lang].some((a) => a.id === id)) errors.push(`Thema "${topic}": ${id} fehlt im Handbuch (${lang}).`);
    }
  }
  return errors;
}

/** Numbered ids must be the same in all languages (the stable part of the rule); returns one message per difference. */
export function compareNumberedIds(byLang) {
  const errors = [];
  const [first, ...others] = Object.keys(byLang);
  if (first === undefined) return errors;
  const numbered = (lang) => new Set(byLang[lang].filter((a) => a.number).map((a) => a.id));
  const base = numbered(first);
  for (const lang of others) {
    const other = numbered(lang);
    for (const id of base) if (!other.has(id)) errors.push(`${id} gibt es in ${first}, aber nicht in ${lang}.`);
    for (const id of other) if (!base.has(id)) errors.push(`${id} gibt es in ${lang}, aber nicht in ${first}.`);
  }
  return errors;
}

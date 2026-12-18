// Cross references of the HTML manual: "Abschnitt 7.12", "Abschnitte 7.3 und 7.4", "Kapitel 9" (English: "section 7.12", "sections 7.3 and 7.4",
// "chapter 9") become links to the section they name. Only the numbers are linked. Text inside code, preformatted blocks, headings and existing
// links is left alone. The PDF is made from the same Markdown without this step, so it does not change.
// A reference to a section the manual does not have stops the build: the Markdown is wrong, not the link.
import { idOfNumber } from "./anchors.mjs";

const NUMBER = String.raw`\d+(?:\.\d+)*`;
const KEYWORD = String.raw`(?:Abschnitt(?:e|en|s)?|Kapitel(?:n)?|[Ss]ections?|[Cc]hapters?)`;
const SEPARATOR = String.raw`(?:,\s+(?:und|oder|and|or)\s+|,\s+|\s+(?:und|oder|bis|and|or|to)\s+)`;
/** A keyword and the list of numbers after it: "Abschnitte 7.3, 7.4 und 7.5". */
const REFERENCE = new RegExp(String.raw`\b${KEYWORD}\s+${NUMBER}(?:${SEPARATOR}${NUMBER})*`, "g");

/** The elements whose text is never turned into links. */
const SKIPPED = new Set(["a", "code", "pre", "kbd", "h1", "h2", "h3", "h4", "h5", "h6", "script", "style"]);

/** Whether the text ends inside an open quotation mark of the language („ and “ in German, “ and ” in English). */
function inQuotation(before, lang) {
  const count = (mark) => before.split(mark).length - 1;
  return lang === "de" ? count("„") > count("“") : count("“") > count("”");
}

/** The parts of a piece of HTML: tags (and comments) and the text between them. */
const PARTS = /(<!--[\s\S]*?-->|<[^>]+>)/;

/**
 * Turns the references in `html` into links.
 * @param {string} html                      the rendered body of one manual
 * @param {{ ids: ReadonlySet<string>, lang: string }} options  `ids`: every section id the manual has
 * @returns {{ html: string, count: number }}
 */
export function linkCrossReferences(html, { ids, lang }) {
  let depth = 0;
  let count = 0;
  const parts = html.split(PARTS).map((part, index) => {
    if (index % 2 === 1) {
      const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(part);
      if (tag && SKIPPED.has(tag[2].toLowerCase()) && !/\/>$/.test(part)) depth += tag[1] === "/" ? -1 : 1;
      return part;
    }
    if (depth > 0 || part === "") return part;
    return part.replace(REFERENCE, (reference, offset) =>
      // A reference inside a quotation is a text of the program ("Section 2 added"), not a pointer into the manual.
      inQuotation(part.slice(0, offset), lang) ? reference : reference.replace(new RegExp(NUMBER, "g"), (number) => {
        const id = idOfNumber(number);
        if (!ids.has(id)) throw new Error(`Querverweis im ${lang}-Handbuch: "${reference}" nennt ${number}, aber dieser Abschnitt existiert nicht.`);
        count += 1;
        return `<a class="xref" href="#${id}">${number}</a>`;
      }),
    );
  });
  return { html: parts.join(""), count };
}

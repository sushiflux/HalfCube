// Checks the user manual (German and English) before it is rendered: images exist, both languages match, figure
// references carry the number the renderer gives, and no internal content leaks into the public text.
// Usage: node scripts/docs-pdf/check-manual.mjs [--fix]
// Figure rule (copied from render.mjs): an image alone in its paragraph becomes a numbered figure; the renderer counts them
// in document order. References are written "Abbildung N<!--abb:NAME-->" / "Figure N<!--abb:NAME-->" (NAME = file name
// without .png); --fix rewrites N.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Lexer } from "marked";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const MANUALS = [
  { lang: "de", word: "Abbildung", file: join(ROOT, "docs", "handbuch", "de", "HANDBUCH.md") },
  { lang: "en", word: "Figure", file: join(ROOT, "docs", "handbuch", "en", "HANDBOOK.md") },
];

const imageName = (href) => decodeURI(href).replace(/^.*\//, "").replace(/\.png$/i, "");
const blank = (s) => s.replace(/[^\n]/g, " ");
const FENCE = /^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm;
const lineOf = (text, offset) => text.slice(0, offset).split("\n").length;

/** Walks block tokens in document order and calls visit(paragraphToken). Mirrors the renderer's paragraph() hook. */
function walkParagraphs(tokens, visit) {
  for (const t of tokens) {
    if (t.type === "paragraph") visit(t);
    else if (t.type === "list") for (const item of t.items) walkParagraphs(item.tokens ?? [], visit);
    else if (t.type === "blockquote") walkParagraphs(t.tokens ?? [], visit);
  }
}

/** Parses headings and numbered figures the way the renderer sees them. */
export function parseManual(markdown) {
  const tokens = new Lexer().lex(markdown);
  const headings = [];
  const images = [];
  for (const t of tokens) {
    if (t.type === "heading") {
      const m = /^(\d+(?:\.\d+)*)\s+(.*)$/.exec(t.text);
      headings.push({ depth: t.depth, text: t.text, number: m ? m[1] : "" });
    }
  }
  walkParagraphs(tokens, (p) => {
    const parts = p.tokens.filter((x) => !(x.type === "text" && !x.text.trim()));
    if (parts.length === 1 && parts[0].type === "image") {
      images.push({ href: parts[0].href, name: imageName(parts[0].href), title: parts[0].text, number: images.length + 1 });
    }
  });
  return { headings, images };
}

/** Every image href in the text (also images inside a sentence), outside code. */
export function allImageHrefs(markdown) {
  const text = markdown.replace(FENCE, blank).replace(/`[^`\n]*`/g, blank);
  return [...text.matchAll(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1]);
}

/** Finds every figure reference in running text. word is "Abbildung" or "Figure". */
export function findReferences(markdown, word) {
  const text = markdown.replace(FENCE, blank).replace(/`[^`\n]*`/g, blank).replace(/!\[[^\]]*\]\([^)]*\)/g, blank);
  const re = new RegExp(`\\b${word}(\\s+)(\\d+)(<!--abb:([A-Za-z0-9_-]+)-->)?`, "g");
  const refs = [];
  for (const m of text.matchAll(re)) {
    refs.push({
      line: lineOf(text, m.index),
      n: Number(m[2]),
      name: m[4] ?? null,
      numberIndex: m.index + word.length + m[1].length,
      numberLength: m[2].length,
    });
  }
  return refs;
}

/** (a) every image file exists. */
export function checkImagesExist(markdown, dir, exists = existsSync) {
  return allImageHrefs(markdown)
    .filter((h) => !/^(https?:|data:)/i.test(h))
    .filter((h) => !exists(resolve(dir, decodeURI(h))))
    .map((h) => `Bild fehlt: ${h}`);
}

/** (b) same images in the same order and same heading numbers in both languages. */
export function compareLanguages(a, b) {
  const errors = [];
  const namesA = a.images.map((i) => i.name);
  const namesB = b.images.map((i) => i.name);
  if (namesA.length !== namesB.length) errors.push(`Bildanzahl verschieden: de ${namesA.length}, en ${namesB.length}`);
  for (let i = 0; i < Math.min(namesA.length, namesB.length); i++) {
    if (namesA[i] !== namesB[i]) errors.push(`Bild ${i + 1}: de "${namesA[i]}", en "${namesB[i]}"`);
  }
  const numsA = a.headings.map((h) => `${h.depth}:${h.number}`);
  const numsB = b.headings.map((h) => `${h.depth}:${h.number}`);
  if (numsA.length !== numsB.length) errors.push(`Überschriftenzahl verschieden: de ${numsA.length}, en ${numsB.length}`);
  for (let i = 0; i < Math.min(numsA.length, numsB.length); i++) {
    if (numsA[i] !== numsB[i]) {
      errors.push(`Überschrift ${i + 1}: de "${a.headings[i].text}", en "${b.headings[i].text}" (Nummern verschieden)`);
      break;
    }
  }
  return errors;
}

/** (c) figure references: marker present, image in the document, number right. */
export function checkReferences(markdown, parsed, word) {
  const errors = [];
  const numberOf = new Map();
  for (const img of parsed.images) {
    if (numberOf.has(img.name)) errors.push(`Bild mehrfach als Abbildung: ${img.name}`);
    else numberOf.set(img.name, img.number);
  }
  for (const r of findReferences(markdown, word)) {
    if (r.name === null) errors.push(`Zeile ${r.line}: "${word} ${r.n}" ohne Marke <!--abb:NAME-->`);
    else if (!numberOf.has(r.name)) errors.push(`Zeile ${r.line}: Verweis auf Bild, das nicht im Dokument steht: ${r.name}`);
    else if (numberOf.get(r.name) !== r.n) errors.push(`Zeile ${r.line}: "${word} ${r.n}" muss ${numberOf.get(r.name)} sein (${r.name})`);
  }
  return errors;
}

/** (d) every numbered image has a title. */
export function checkTitles(parsed) {
  return parsed.images.filter((i) => !i.title.trim()).map((i) => `Bild ohne Titel: ${i.href}`);
}

/** --fix: rewrites N in every marked reference. Returns the new text and the changes. */
export function fixReferences(markdown, parsed, word) {
  const numberOf = new Map();
  for (const img of parsed.images) if (!numberOf.has(img.name)) numberOf.set(img.name, img.number);
  const refs = findReferences(markdown, word).filter((r) => r.name !== null && numberOf.has(r.name) && numberOf.get(r.name) !== r.n);
  const changes = refs.map((r) => `Zeile ${r.line}: ${word} ${r.n} -> ${numberOf.get(r.name)} (${r.name})`);
  let out = markdown;
  for (const r of [...refs].reverse()) {
    out = out.slice(0, r.numberIndex) + String(numberOf.get(r.name)) + out.slice(r.numberIndex + r.numberLength);
  }
  return { text: out, changes };
}

const FORBIDDEN = [
  [/intern\//, 'Verweis auf "intern/"'],
  [/Konzept E\d+/, "Konzept-Entscheidungsnummer"],
  [/\(E\d{1,3}\)/, "Entscheidungsnummer in Klammern"],
  [/\bG:[\\/]/, "Laufwerkspfad G:"],
  [/\b[A-Za-z]:[\\/]Users[\\/](?!Name[\\/])/i, "echter Benutzerpfad"],
  [/localhost/i, '"localhost"'],
  [/127\.0\.0\.1/, "Adresse 127.0.0.1"],
  [/\b531[345]\b/, "Entwicklungsport 5313/5314/5315"],
];

/** (e) forbidden content, line by line. The made-up path C:\Users\Name\... is allowed. */
export function checkForbidden(markdown) {
  const errors = [];
  markdown.split("\n").forEach((line, i) => {
    for (const [re, label] of FORBIDDEN) if (re.test(line)) errors.push(`Zeile ${i + 1}: verbotener Inhalt (${label})`);
  });
  return errors;
}

/** Runs all checks. docs: [{ word, file, text }]. Returns [{ file, errors }]. */
export function checkAll(docs, exists = existsSync) {
  const parsed = docs.map((d) => parseManual(d.text));
  const report = docs.map((d, i) => ({
    file: d.file,
    errors: [
      ...checkImagesExist(d.text, dirname(d.file), exists),
      ...checkTitles(parsed[i]),
      ...checkReferences(d.text, parsed[i], d.word),
      ...checkForbidden(d.text),
    ],
  }));
  if (docs.length === 2) report.push({ file: "de gegen en", errors: compareLanguages(parsed[0], parsed[1]) });
  return report;
}

function main() {
  const fix = process.argv.includes("--fix");
  const docs = MANUALS.map((m) => ({ ...m, text: readFileSync(m.file, "utf8") }));
  if (fix) {
    for (const d of docs) {
      const { text, changes } = fixReferences(d.text, parseManual(d.text), d.word);
      if (changes.length > 0) {
        writeFileSync(d.file, text);
        d.text = text;
        console.log(`${d.file}: ${changes.length} Verweis(e) korrigiert`);
        for (const c of changes) console.log(`  ${c}`);
      }
    }
  }
  let count = 0;
  for (const r of checkAll(docs)) {
    for (const e of r.errors) console.error(`FEHLER ${r.file}: ${e}`);
    count += r.errors.length;
  }
  if (count > 0) {
    console.error(`Handbuch-Prüfung: ${count} Fehler.`);
    process.exit(1);
  }
  console.log("Handbuch-Prüfung: in Ordnung.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

// The names of the open document, for taking them out of an error text (scrub.ts). The main window says where the document is; the crash page asks here too, and
// gets nothing instead of an error when that is what broke. The own name, tolerance and template for drawings lie in the program settings, not in the document.
import { preferences } from "../prefs/preferences.ts";
import { DRAWING_NAME_KEY, DRAWING_TEMPLATE_KEY, DRAWING_TOLERANCE_KEY } from "../prefs/setting-keys.ts";

let source: (() => unknown) | undefined;

/** Set by the main window: hands out the open document. */
export function setDocumentSource(read: (() => unknown) | undefined): void {
  source = read;
}

const NAME_FIELDS: ReadonlySet<string> = new Set(["name", "title", "label", "text", "comment", "fileName", "displayName", "group"]);
const LIMIT = 5_000;

/** The texts the user writes on a drawing. Their field names mean something else elsewhere (a body names its material by an id), so they are read where they lie. */
function drawingTexts(document: unknown): unknown[] {
  type Loose = Record<string, unknown> | null | undefined;
  const list = (value: unknown): Loose[] => (Array.isArray(value) ? (value as Loose[]) : []);
  return list((document as Loose)?.["drawings"])
    .flatMap((drawing) => list(drawing?.["sheets"]))
    .flatMap((sheet) => {
      const title = sheet?.["title"] as Loose;
      return [
        ...["material", "edges", "tolerance"].map((field) => title?.[field]),
        ...list(sheet?.["notes"]),
        ...list(sheet?.["dimensions"]).flatMap((dimension) => [dimension?.["before"], dimension?.["after"]]),
      ];
    });
}

/** Every name in a document, whatever kind of thing carries it: steps, bodies, components, parameters, views, sets, texts in a sketch. */
export function namesIn(document: unknown): string[] {
  const names = new Set<string>();
  const seen = new Set<object>();
  const waiting: unknown[] = [document];
  while (waiting.length > 0 && names.size < LIMIT && seen.size < 200_000) {
    const value = waiting.pop();
    if (typeof value !== "object" || value === null || seen.has(value) || ArrayBuffer.isView(value)) continue;
    seen.add(value);
    for (const [key, inner] of Object.entries(value)) {
      if (typeof inner !== "string") waiting.push(inner);
      else if (NAME_FIELDS.has(key) && inner.trim().length >= 2) names.add(inner.trim());
    }
  }
  for (const text of drawingTexts(document)) if (typeof text === "string" && text.trim().length >= 2) names.add(text.trim());
  return [...names];
}

/** The words in the stored template. It is read as it lies there: one that is damaged still holds words of the user. */
function templateTexts(): string[] {
  const stored = preferences.get(DRAWING_TEMPLATE_KEY);
  if (!stored) return [];
  try {
    const sheet: unknown = JSON.parse(stored);
    return drawingTexts({ drawings: [{ sheets: [sheet] }] }).filter((text): text is string => typeof text === "string");
  } catch {
    // Only the values: the names of the fields are words of the program.
    return [...stored.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?/g)].flatMap(([, text, field]) => (field ? [] : [text!]));
  }
}

function ownDrawingTexts(): string[] {
  try {
    return [...[DRAWING_NAME_KEY, DRAWING_TOLERANCE_KEY].map((key) => preferences.get(key) ?? ""), ...templateTexts()].map((text) => text.trim()).filter((text) => text.length >= 2);
  } catch {
    return [];
  }
}

/** What an error text is cleaned of: the names of the open document and the user's own drawing texts from the settings. */
export function documentNames(): string[] {
  const own = ownDrawingTexts();
  try {
    return [...new Set([...own, ...namesIn(source?.())])];
  } catch {
    return own;
  }
}

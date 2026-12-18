// The names of the open document, for taking them out of an error text (scrub.ts). The main window says where the document is; the crash page asks here too, and
// gets nothing instead of an error when that is what broke.
let source: (() => unknown) | undefined;

/** Set by the main window: hands out the open document. */
export function setDocumentSource(read: (() => unknown) | undefined): void {
  source = read;
}

const NAME_FIELDS: ReadonlySet<string> = new Set(["name", "title", "label", "text", "comment", "fileName", "displayName", "group"]);
const LIMIT = 5_000;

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
  return [...names];
}

export function documentNames(): string[] {
  try {
    return namesIn(source?.());
  } catch {
    return [];
  }
}

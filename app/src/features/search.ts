// Search and the model of the feature dialog, pure functions without React so they can be tested on their own.
// An entry matches when every word of the query occurs in its title, its note or its key caps (as the language shows them), or when
// one of its sub-entries matches; then only the matching sub-entries are kept under it. An area's hit count is the number of its
// top-level entries that remain.
import type { Language } from "../i18n/types.ts";
import { areaById, entryCount, keyCaps, pick, totalEntries, type FeatureArea, type FeatureAreaId, type FeatureCatalogue, type FeatureItem } from "./data.ts";

/** The words of a query, lower case; none for an empty or blank query. */
export function queryWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function ownText(item: FeatureItem, language: Language): string {
  return [pick(item.title, language), item.note ? pick(item.note, language) : "", item.key ? keyCaps(item.key, language).join(" ") : ""].join(" ").toLowerCase();
}

/** The entries that match the query, with the sub-entries reduced to the matching ones. All of them for a blank query. */
export function filterItems(items: readonly FeatureItem[], query: string, language: Language): FeatureItem[] {
  const words = queryWords(query);
  if (words.length === 0) return [...items];
  const out: FeatureItem[] = [];
  for (const item of items) {
    const text = ownText(item, language);
    if (words.every((word) => text.includes(word))) {
      out.push(item);
      continue;
    }
    const kids = item.items ? filterItems(item.items, query, language) : [];
    if (kids.length > 0) out.push({ ...item, items: kids });
  }
  return out;
}

/** The entries of an area that match the query. */
export function areaHits(area: FeatureArea, query: string, language: Language): FeatureItem[] {
  return filterItems(area.items, query, language);
}

/** A piece of text and whether it is a query hit (for the marker). */
export interface TextPart {
  text: string;
  hit: boolean;
}

/** The text cut at the query words: hit parts alternate with the rest. One part with `hit: false` when nothing matches. */
export function highlight(text: string, query: string): TextPart[] {
  const words = queryWords(query);
  if (words.length === 0 || text === "") return [{ text, hit: false }];
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts: TextPart[] = [];
  text.split(pattern).forEach((piece, index) => {
    if (piece !== "") parts.push({ text: piece, hit: index % 2 === 1 });
  });
  return parts.length > 0 ? parts : [{ text, hit: false }];
}

// ---------- the model of the dialog ----------

export interface AreaRow {
  id: FeatureAreaId;
  title: string;
  /** The entries of the area, or its hits while a query is typed. */
  count: number;
  /** A query is typed and this area has no hit: greyed out and not choosable. */
  disabled: boolean;
}

export interface DialogView {
  rows: AreaRow[];
  /** The area whose entries show on the right. */
  selected: FeatureAreaId;
  /** Its entries, reduced to the hits while a query is typed. */
  items: FeatureItem[];
  searching: boolean;
  /** The hits in all areas (entries, not sub-entries); null without a query. */
  totalHits: number | null;
}

/**
 * What the dialog shows for a chosen area and a query. The chosen area stays while it has hits; while the query leaves it empty
 * the first area with hits shows instead (the choice itself is kept, so clearing the query returns to it). An unknown or missing id
 * means the first area.
 */
export function buildDialogView(catalogue: FeatureCatalogue, requested: string | null | undefined, query: string, language: Language): DialogView {
  const searching = queryWords(query).length > 0;
  const hits = new Map(catalogue.areas.map((area) => [area.id, areaHits(area, query, language)] as const));
  const rows = catalogue.areas.map((area): AreaRow => {
    const count = searching ? (hits.get(area.id)?.length ?? 0) : entryCount(area);
    return { id: area.id, title: pick(area.title, language), count, disabled: searching && count === 0 };
  });
  const wanted = areaById(catalogue, requested) ?? catalogue.areas[0];
  if (!wanted) throw new Error("The feature catalogue has no areas.");
  let selected = wanted.id;
  if (searching && (hits.get(selected)?.length ?? 0) === 0) {
    const first = rows.find((row) => !row.disabled);
    if (first) selected = first.id;
  }
  const totalHits = searching ? rows.reduce((sum, row) => sum + row.count, 0) : null;
  return { rows, selected, items: hits.get(selected) ?? [], searching, totalHits };
}

/** "32 entries in 6 areas" as numbers: what the welcome page and the dialog sum up. */
export function catalogueSize(catalogue: FeatureCatalogue): { entries: number; areas: number } {
  return { entries: totalEntries(catalogue), areas: catalogue.areas.length };
}

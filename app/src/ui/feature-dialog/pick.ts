// What a selection field shows: the symbol of its kind and the text for what is chosen. Pure, so the choice of the words is tested without a window.
import type { GlyphName } from "../glyph-data.ts";
import type { DialogMessage, FieldSpec, PickFieldSpec, PickKind } from "./types.ts";
import { shownFields } from "./validate.ts";

/** The symbol of a selection field per kind (a field may name its own). */
export const PICK_GLYPH: Record<PickKind, GlyphName> = { profile: "rectangle", face: "rectangle", edge: "line", body: "body", axis: "axis", plane: "plane", point: "point", vertex: "point", curve: "line" };

/** The text a selection field shows for what is chosen: the name of one thing, "3 gewählt" for several, the empty text for none. */
export function pickText(spec: Pick<PickFieldSpec, "chosen" | "multiple" | "emptyText">, count: (n: number) => string): string {
  if (spec.chosen.length === 0) return spec.emptyText;
  if (spec.multiple && spec.chosen.length > 1) return count(spec.chosen.length);
  return spec.chosen[0] ?? spec.emptyText;
}

/**
 * The message the dialog's line says when a pick field is lost or ambiguous: the sentence of the first such field in the order of the fields, as a
 * problem, or null when none is. It goes before every other message (a hint, a refused number): with the reference gone nothing can be computed, and
 * once the field is chosen again the next lost field, or the usual message, follows. A field that is not there (collapsed) or only keeps its room
 * unseen (hidden) does not count, and neither does a row inside a list of sets that is not shown; the rows inside a shown list do. A lost field without a sentence leaves the line alone (it says its state in its own few words).
 */
export function lostMessageOf(fields: readonly FieldSpec[]): DialogMessage | null {
  for (const field of shownFields(fields)) {
    if (field.type !== "pick" || field.hidden === true) continue;
    const text = field.lost?.text;
    if (text !== undefined && text !== "") return { text, problem: true };
  }
  return null;
}

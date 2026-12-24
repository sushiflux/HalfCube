// The offsets of the exploded view as undo steps: one for every drag, one for "all back". Only they are stored; the slider, the guide lines and the depth of the
// view belong to the window. The places of the parts never change here (document/explode-offsets.ts).
import { modelLimitProblems } from "../document/model-limits.ts";
import { withCurrentFormat } from "../document/create.ts";
import { allExplodeOffsets, withExplodeChange, type ExplodeChange } from "../document/explode-offsets.ts";
import type { DocumentStore } from "../document/store.ts";

export type ExplodeEditResult = { ok: true; changed: boolean } | { ok: false; refusal: ExplodeRefusal };
export type ExplodeRefusal = { reason: "not_found"; kind: "occurrence" | "body"; id: string } | { reason: "fixed"; id: string } | { reason: "too_far"; problems: readonly string[] };

/** Sets offsets by hand as one undo step; the same values again are none. A held part takes no offset. */
export function setExplodeOffsets(store: DocumentStore, change: ExplodeChange): ExplodeEditResult {
  const doc = store.getSnapshot();
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const bodies = new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
  for (const [id, offset] of change.occurrences ?? []) {
    const o = occurrences.get(id);
    if (!o) return { ok: false, refusal: { reason: "not_found", kind: "occurrence", id } };
    if (o.fixed === true && offset !== null) return { ok: false, refusal: { reason: "fixed", id } };
  }
  for (const id of change.bodies?.keys() ?? []) if (!bodies.has(id)) return { ok: false, refusal: { reason: "not_found", kind: "body", id } };
  const changed = withExplodeChange(doc, change);
  if (changed === doc) return { ok: true, changed: false };
  const next = withCurrentFormat(changed);
  const problems = modelLimitProblems(next);
  if (problems.length > 0) return { ok: false, refusal: { reason: "too_far", problems } };
  store.commit(next);
  return { ok: true, changed: true };
}

/** Takes every offset away, in all parts and bodies, as one undo step. */
export function resetExplodeOffsets(store: DocumentStore): { changed: boolean } {
  const doc = store.getSnapshot();
  const next = withExplodeChange(doc, allExplodeOffsets(doc));
  if (next === doc) return { changed: false };
  store.commit(withCurrentFormat(next));
  return { changed: true };
}

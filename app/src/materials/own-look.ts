// Materials and appearances of linked parts, used for something else. They belong to the part and change with its file, so nothing of the document may name one: it
// gets an entry of its own with the same values instead, and uses that one again the next time. Each addition is a commit of its own; the callers have a group open.
import { linkedParts } from "../document/links.ts";
import { addAppearance, addMaterial, appearancesOf, findAppearance, findMaterial, materialsOf } from "../document/materials.ts";
import type { DocumentStore } from "../document/store.ts";
import { sameSurface } from "../document/surface.ts";
import type { Appearance, HalfCubeDocument, PhysicalMaterial } from "../document/types.ts";

/** The materials that belong to the document and to no linked part. */
export const ownMaterialsOf = (doc: Pick<HalfCubeDocument, "materials" | "links">): readonly PhysicalMaterial[] => {
  const parts = linkedParts(doc);
  return doc.links === undefined ? materialsOf(doc) : materialsOf(doc).filter((m) => parts.outer(m.id) === null);
};

/** The appearances that belong to the document and to no linked part. */
export const ownAppearancesOf = (doc: Pick<HalfCubeDocument, "appearances" | "links">): readonly Appearance[] => {
  const parts = linkedParts(doc);
  return doc.links === undefined ? appearancesOf(doc) : appearancesOf(doc).filter((a) => parts.outer(a.id) === null);
};

/** The id of an appearance of the document with the values of this one: itself when it is one, else one that is equal, else a copy. Null when there is no room for one. */
export function ownAppearance(store: DocumentStore, id: string): string | null {
  const doc = store.getSnapshot();
  const from = findAppearance(doc, id);
  if (!from || linkedParts(doc).outer(id) === null) return from ? id : null;
  const equal = ownAppearancesOf(doc).find((a) => a.name === from.name && a.baseColor === from.baseColor && a.metalness === from.metalness && a.roughness === from.roughness && sameSurface(a, from));
  if (equal) return equal.id;
  const { id: _id, ...values } = from;
  const added = addAppearance(store, values);
  return added.ok ? added.id : null;
}

/** The same for a material; the appearance it names is one of the document then as well. */
export function ownMaterial(store: DocumentStore, id: string): string | null {
  const doc = store.getSnapshot();
  const from = findMaterial(doc, id);
  if (!from || linkedParts(doc).outer(id) === null) return from ? id : null;
  const appearance = from.appearance === undefined ? undefined : ownAppearance(store, from.appearance);
  if (appearance === null) return null;
  const equal = ownMaterialsOf(doc).find((m) => m.name === from.name && m.density === from.density && m.appearance === appearance);
  if (equal) return equal.id;
  const { id: _id, appearance: _appearance, ...values } = from;
  const added = addMaterial(store, { ...values, ...(appearance === undefined ? {} : { appearance }) });
  return added.ok ? added.id : null;
}

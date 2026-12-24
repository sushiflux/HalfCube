// The offsets of the exploded view that were set by hand: the optional field `explode` of an occurrence and of a body, in mm and in the coordinates of the
// component the thing lies in. They say how far a part or a body stands from where the view would put it by itself, when the view is fully open; the place
// of the thing in the document never changes. A thing that was not dragged has no field, so "not dragged" has exactly one stored form.
//
// The first offset needs the document format DOCUMENT_FORMAT_EXPLODE (create.ts sufficientFormat). The engine checks the same (checkExplodeOffsets in
// engine/src/model/document.cpp) and reads them for nothing else; the shared list of documents is tests/fixtures/engine/occurrence-cases.json.
import { DOCUMENT_FORMAT_EXPLODE, type HalfCubeDocument } from "./types.ts";
import type { Vec3 } from "../engine/generated/protocol.ts";

type Doc = Pick<HalfCubeDocument, "components" | "occurrences">;

export const hasExplodeOffsets = (doc: Doc): boolean =>
  (doc.occurrences ?? []).some((o) => o.explode !== undefined) || doc.components.some((c) => c.bodies.some((b) => b.explode !== undefined));

/** What is wrong with the offsets (empty: fine); that they are within the model extent stands in model-limits.ts. */
export function explodeOffsetProblems(doc: HalfCubeDocument): string[] {
  if (doc.format >= DOCUMENT_FORMAT_EXPLODE) return [];
  const where = [
    ...(doc.occurrences ?? []).flatMap((o, i) => (o.explode === undefined ? [] : [`document.occurrences[${i}].explode`])),
    ...doc.components.flatMap((c, i) => c.bodies.flatMap((b, k) => (b.explode === undefined ? [] : [`document.components[${i}].bodies[${k}].explode`]))),
  ];
  return where.map((path) => `${path} belongs to the format version ${DOCUMENT_FORMAT_EXPLODE}, but the document has the version ${doc.format}.`);
}

/** Offsets are kept to a millionth of a millimetre: a drag in a turned part gives 150 and not 149.99999999999997. */
const DIGITS = 1e6;

/** The one stored form of an offset: without rounding noise and negative zeros; undefined for none. */
export function storedExplode(offset: Vec3): Vec3 | undefined {
  const [x, y, z] = [offset.x, offset.y, offset.z].map((v) => Math.round(v * DIGITS) / DIGITS + 0) as [number, number, number];
  return x === 0 && y === 0 && z === 0 ? undefined : { x, y, z };
}

/** New offsets by the id of the occurrence and of the body; null takes one away. */
export interface ExplodeChange {
  occurrences?: ReadonlyMap<string, Vec3 | null>;
  bodies?: ReadonlyMap<string, Vec3 | null>;
}

const same = (a: Vec3 | undefined, b: Vec3 | undefined): boolean => a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.z === b.z);

function changed<T extends { id: string; explode?: Vec3 }>(list: readonly T[], change: ReadonlyMap<string, Vec3 | null> | undefined): readonly T[] {
  if (!change || change.size === 0) return list;
  let any = false;
  const out = list.map((entry) => {
    const asked = change.get(entry.id);
    if (asked === undefined) return entry;
    const next = asked === null ? undefined : storedExplode(asked);
    if (same(entry.explode, next)) return entry;
    any = true;
    const { explode: _explode, ...rest } = entry;
    return (next === undefined ? rest : { ...rest, explode: next }) as T;
  });
  return any ? out : list;
}

/** The document with these offsets; its format number is the caller's (create.ts withCurrentFormat). The same object when nothing is different. */
export function withExplodeChange(doc: HalfCubeDocument, change: ExplodeChange): HalfCubeDocument {
  const occurrences = changed(doc.occurrences ?? [], change.occurrences);
  let any = false;
  const components = doc.components.map((c) => {
    const bodies = changed(c.bodies, change.bodies);
    if (bodies === c.bodies) return c;
    any = true;
    return { ...c, bodies: [...bodies] };
  });
  if (!any && (doc.occurrences === undefined || occurrences === doc.occurrences)) return doc;
  return { ...doc, ...(any ? { components } : {}), ...(doc.occurrences === undefined ? {} : { occurrences: [...occurrences] }) };
}

/** Every offset of the document, as the change that takes it away. */
export const allExplodeOffsets = (doc: Doc): { occurrences: Map<string, null>; bodies: Map<string, null> } => ({
  occurrences: new Map((doc.occurrences ?? []).filter((o) => o.explode !== undefined).map((o) => [o.id, null])),
  bodies: new Map(doc.components.flatMap((c) => c.bodies.filter((b) => b.explode !== undefined).map((b) => [b.id, null] as const))),
});

/** How many parts and bodies have an offset set by hand. */
export function explodeHandOffsets(doc: Doc): number {
  const all = allExplodeOffsets(doc);
  return all.occurrences.size + all.bodies.size;
}

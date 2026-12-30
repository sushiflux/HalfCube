// Keeping the bodies a step makes in line with its values once expression values have settled. A step that makes one body per copy (a pattern,
// later a mirror) lists those bodies in the components; when a parameter changes the number of copies, the values follow (settleExpressions)
// and the list of bodies has to follow them, or the document check refuses the whole change. The kind states the rule as `reconcileBodies`
// (kinds/types.ts); this file is the generic building block it uses and the id source the callers hand it.
//
// Pure functions of the document, run in Node like the rest of the document layer: nothing here imports steps/ or the model layer. Nor does it
// import kinds/derive.ts: the register of the kinds (kinds/index.ts) imports the kinds, which import this file, and derive.ts imports the register.
import { pruneAnalyses } from "../analysis-targets.ts";
import { bodiesOfStep, componentOfBody, hasComponent, ROOT_COMPONENT, withPlace } from "../components.ts";
import type { Body, Feature, HalfCubeDocument, IdKind } from "../types.ts";

/** Where the ids of new bodies come from: the store's counter (so an id is never handed out twice, not even to an open dialog). */
export type BodyIdSource = (kind: IdKind) => string;

/**
 * The id of the body each record a step makes is a copy (or a piece) of, in the order of the records, or undefined where the source is unknown.
 * The k-th record of a pattern is the copy of object k mod n (place by place, object by object), of a mirror or a copying move and align the
 * image of object k; the further pieces of a split are pieces of the split body. Objects that are steps, not bodies, name no source.
 */
function copySources(feature: Feature | undefined, count: number): (string | undefined)[] {
  const none = (): (string | undefined)[] => Array.from({ length: count }, () => undefined);
  if (feature?.type === "pattern" || feature?.type === "mirror") {
    if (feature.operation !== "newBody" || feature.source !== "bodies" || feature.objects.length === 0) return none();
    return Array.from({ length: count }, (_, k) => feature.objects[k % feature.objects.length]);
  }
  if (feature?.type === "move" || feature?.type === "align") return feature.copy ? Array.from({ length: count }, (_, k) => feature.objects[k]) : none();
  if (feature?.type === "splitBody") return Array.from({ length: count }, () => feature.body);
  return none();
}

/**
 * The body a body is a copy or a piece of. `suffix`: what the names of its faces, edges and corners have behind those of the source, for the copy of a move or an
 * align step (engine/src/features/transform_ops.hpp). For a copy of a pattern or a mirror step there is none, so it gets no lamps of its own: it has those of the original
 * for as long as it is there (document/body-copies.ts).
 */
export function bodyOrigin(doc: Pick<HalfCubeDocument, "components" | "timeline">, body: string): { source: string; suffix?: string } | undefined {
  const record = doc.components.flatMap((c) => c.bodies).find((b) => b.id === body);
  const step = record && doc.timeline.find((f) => f.id === record.createdBy);
  if (!step) return undefined;
  const made = bodiesOfStep(doc.components, step.id);
  const source = copySources(step, made.length)[made.findIndex((b) => b.id === body)];
  if (source === undefined || source === body) return undefined;
  return step.type === "move" || step.type === "align" ? { source, suffix: `@${step.id}` } : { source };
}

/**
 * The record with the material and the appearance of `source` where it has none of its own. The faces the source colours are not handed on:
 * a face name of one body says nothing about the faces of another, and a name is never guessed.
 */
export function inheritLook(record: Body, source: Body | undefined): Body {
  if (!source) return record;
  const material = record.material === undefined ? source.material : undefined;
  const appearance = record.appearance === undefined ? source.appearance : undefined;
  if (material === undefined && appearance === undefined) return record;
  return { ...record, ...(material === undefined ? {} : { material }), ...(appearance === undefined ? {} : { appearance }) };
}

/** The number a name ends with ("Körper3" gives 3), or 0 for a name that ends with none. */
const trailingNumber = (name: string): number => {
  const digits = /(\d{1,9})\s*$/.exec(name);
  return digits ? Number(digits[1]) : 0;
};

/**
 * The ids of a document that has no store at hand: counting from the document's own counter, skipping the ids its bodies and sketches already
 * use. `next()` is the highest counter value handed out, so the caller can raise the document's nextId and the next id of the store cannot be the same.
 */
export function documentIdSource(doc: Pick<HalfCubeDocument, "nextId" | "components"> & Partial<Pick<HalfCubeDocument, "timeline">>): { newId: BodyIdSource; next(): number } {
  const taken = new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
  for (const f of doc.timeline ?? []) {
    if (f.type !== "sketch") continue;
    for (const list of Object.values(f.sketch)) if (Array.isArray(list)) for (const e of list as { id?: string }[]) if (typeof e.id === "string") taken.add(e.id);
  }
  let counter = doc.nextId;
  return {
    newId: (kind) => {
      while (taken.has(`${kind}${counter}`)) counter++;
      taken.add(`${kind}${counter}`);
      return `${kind}${counter++}`;
    },
    next: () => counter,
  };
}

/**
 * The document with the bodies a step makes replaced by `made`, in that order. Records the document lists already keep everything they carry
 * (name, visibility, transparency, material, appearance) and stay in the component they lie in; a record the step makes anew goes to the component of the
 * step and takes the material and the appearance of the body it copies (inheritLook; the step's copies and pieces, copySources). In every component the
 * step's records stand in one run, where its first record stood there, else at the end. While they lie in several components each has its place in `made`
 * (Body.place). Records of the step that `made` no longer has leave the document, with the analyses that named them. The step has to be in the timeline already.
 * Returns the same document object when nothing changes.
 */
export function replaceStepBodies(doc: HalfCubeDocument, stepId: string, made: readonly Body[]): HalfCubeDocument {
  const before = bodiesOfStep(doc.components, stepId);
  if (before.length === made.length && before.every((b, i) => b.id === made[i]!.id)) return doc;
  const step = doc.timeline.find((f) => f.id === stepId);
  const sources = copySources(step, made.length);
  const bodyById = new Map(doc.components.flatMap((c) => c.bodies).map((b) => [b.id, b] as const));
  const home = step !== undefined && hasComponent(doc, step.component) ? step.component : ROOT_COMPONENT;
  const homes = made.map((m) => (before.some((b) => b.id === m.id) ? componentOfBody(doc, m.id)!.id : home));
  const spread = homes.some((h) => h !== homes[0]);
  const kept = made.map((m, k) => withPlace(before.find((b) => b.id === m.id) ?? inheritLook(m, bodyById.get(sources[k] ?? "")), spread ? k : undefined));
  const components = doc.components.map((c) => {
    const others = c.bodies.filter((b) => b.createdBy !== stepId);
    const run = kept.filter((_, k) => homes[k] === c.id);
    if (run.length === 0) return others.length === c.bodies.length ? c : { ...c, bodies: others };
    // The bodies before the step's first record are exactly the others before its run.
    const first = c.bodies.findIndex((b) => b.createdBy === stepId);
    const at = first >= 0 ? first : others.length;
    return { ...c, bodies: [...others.slice(0, at), ...run, ...others.slice(at)] };
  });
  const next = { ...doc, components };
  const removed = before.some((b) => !made.some((m) => m.id === b.id));
  return removed ? pruneAnalyses(next).doc : next;
}

/**
 * The bodies the components list as made by a step that makes one body per copy, brought in line with the copies it makes now. Each copy has a
 * key (its place and the object it copies, kinds/pattern.ts patternCopyKeys); the k-th record listed is the copy with the k-th key, the order in
 * which the engine gives the copies their bodies. `previousKeys` are the keys the records were made for (the step before its values changed): a
 * record follows its key, so leaving a place out or changing a count never hands the record of one copy (its name, whether it is hidden, its
 * transparency, the steps after it that use it) to another copy. Records whose key is gone leave, with the analyses that named them (a later step
 * that still uses one is then refused by the document check, which names the missing body). New keys get new records, named like the first
 * with the next free number ("Körper4"), visible, in the component of the step.
 *
 * Without previous keys, or with previous keys that do not match the records listed (a document that was not in line), the records are taken
 * by position: the first ones stay the first copies, trailing ones leave or new ones follow. Nothing listed while the previous keys say there
 * should be: left to the document check. Returns the same document object when the records fit already.
 */
export function reconcileCopyBodies(
  doc: HalfCubeDocument,
  step: { readonly id: string },
  keys: readonly string[],
  previousKeys: readonly string[] | null,
  newId: BodyIdSource,
): HalfCubeDocument {
  const listed = bodiesOfStep(doc.components, step.id);
  // No copy left (a count of 1 that a formula gives): the records go. Copies again: new records, when the step is known to have had none.
  if (keys.length < 1) return previousKeys === null || listed.length === 0 ? doc : replaceStepBodies(doc, step.id, []);
  if (listed.length === 0 && (previousKeys === null || previousKeys.length > 0)) return doc;
  let found: (Body | undefined)[];
  if (previousKeys !== null && previousKeys.length === listed.length) {
    if (previousKeys.length === keys.length && previousKeys.every((k, i) => k === keys[i])) return doc;
    const byKey = new Map(previousKeys.map((k, i) => [k, listed[i]!] as const));
    found = keys.map((k) => byKey.get(k));
  } else {
    if (listed.length === keys.length) return doc;
    found = keys.map((_, i) => listed[i]);
  }
  const stem = (listed[0] ?? doc.components.flatMap((c) => c.bodies)[0] ?? { name: "" }).name.replace(/\s*\d{1,9}\s*$/, "");
  let number = Math.max(doc.components.reduce((n, c) => n + c.bodies.length, 0), ...doc.components.flatMap((c) => c.bodies.map((b) => trailingNumber(b.name)))) + 1;
  const made = found.map((b): Body => b ?? { id: newId("b"), name: `${stem}${number++}`, createdBy: step.id, visible: true });
  return replaceStepBodies(doc, step.id, made);
}

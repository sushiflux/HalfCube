// What a document with occurrences has to keep (document/occurrences.ts says what they mean). The engine's twin is engine/src/model/occurrences.cpp, with the
// same sentences; both are held against one list of documents, tests/fixtures/engine/occurrence-cases.json. Two of the rules stand elsewhere, with their kind: the ids
// are unique in the whole document (id-rules.ts), and a place is within the model extent (model-limits.ts).
//
// Only called for a document whose components, steps and references are right already, so everything named here but the occurrences themselves exists.
// Everything is counted without laying the places out and walked with lists, so a file with any nesting is answered at once.
import { DOCUMENT_FORMAT_OCCURRENCES } from "../engine/generated/protocol.ts";
import { containmentOf, MAX_COMPONENT_DEPTH, ROOT_COMPONENT } from "./components.ts";
import { stepNeeds } from "./kinds/derive.ts";
import { countPlaces, MAX_OCCURRENCE_PLACES, occurrencesOf, spacesOf } from "./occurrences.ts";
import type { HalfCubeDocument, Occurrence } from "./types.ts";

/** How far the length of a stored turn may be from 1 (assembly/placement.ts takes the same). */
const TURN_TOLERANCE = 1e-6;

/** What is wrong with the occurrences and what they make of the components and steps (empty: fine). */
export function occurrenceProblems(doc: HalfCubeDocument): string[] {
  const list = doc.occurrences;
  if (list === undefined) return [];
  if (doc.format < DOCUMENT_FORMAT_OCCURRENCES) return [`document.occurrences belongs to the format version ${DOCUMENT_FORMAT_OCCURRENCES}, but the document has the version ${doc.format}.`];
  // The length first: every entry is one place at least, and nothing below walks a list of any length.
  if (list.length > MAX_OCCURRENCE_PLACES) return [`document.occurrences has ${list.length} entries; a document has at most ${MAX_OCCURRENCE_PLACES} places.`];
  const out: string[] = [];
  const byId = new Map(doc.components.map((c, i) => [c.id, { component: c, where: `document.components[${i}] (${c.id})` }]));
  list.forEach((o, i) => out.push(...entryProblems(o, `document.occurrences[${i}] (${o.id})`, (id) => byId.get(id)?.component)));
  if (out.length > 0) return out;

  const containment = containmentOf(doc);
  if (containment.circle !== null) return [`${byId.get(containment.circle)!.where} lies in itself: what the components and their occurrences lie in forms a circle.`];
  for (const c of containment.order) {
    const depth = containment.depth.get(c.id)!;
    if (depth > MAX_COMPONENT_DEPTH) return [`${byId.get(c.id)!.where} lies ${depth} levels below root; at most ${MAX_COMPONENT_DEPTH} are allowed.`];
  }
  const { places, bodies } = countPlaces(doc, containment);
  if (places > MAX_OCCURRENCE_PLACES) return [`document.occurrences puts components at more than ${MAX_OCCURRENCE_PLACES} places, counted through everything they lie in.`];
  if (bodies > MAX_OCCURRENCE_PLACES) return [`document.occurrences shows more than ${MAX_OCCURRENCE_PLACES} bodies, each counted once for every place of its component.`];
  return spaceProblems(doc, spacesOf(doc, containment));
}

function entryProblems(o: Occurrence, where: string, componentOf: (id: string) => { parent?: string } | undefined): string[] {
  const out: string[] = [];
  const odd = /[/@]/.exec(o.id);
  if (o.id === "") out.push(`${where} has an empty id.`);
  if (odd) out.push(`${where} has the id "${o.id}" with the character '${odd[0]}'; the id of an occurrence holds none of / @ (a place is written as the ids on the way to it).`);
  const component = componentOf(o.component);
  if (o.component === ROOT_COMPONENT) out.push(`${where} places the top component, which lies in no other one.`);
  else if (!component) out.push(`${where} places the component "${o.component}", which the document does not have.`);
  else if (component.parent !== undefined) out.push(`${where} places the component "${o.component}", which names the parent "${component.parent}"; a component with occurrences has none, they say what it lies in.`);
  if (!componentOf(o.in)) out.push(`${where} lies in the component "${o.in}", which the document does not have.`);
  if (o.place) {
    const { x, y, z, w } = o.place.turn;
    const length = Math.sqrt(x * x + y * y + z * z + w * w);
    if (!(Math.abs(length - 1) <= TURN_TOLERANCE)) out.push(`${where}.place.turn has not the length 1; a turn is a unit quaternion.`);
  }
  return out;
}

/** One thing of a step that lies in another space than the step: a body it makes, or a step it needs. */
interface Crossing {
  index: number;
  step: string;
  own: string | undefined;
  space: string | undefined;
  body?: string;
  needed?: string;
}

/**
 * The steps that cross from one space into another: a body a step makes lies in the space of the step, and so does every step it needs. That covers every body
 * a step reads, changes or uses up as well, because it needs the step that made it.
 */
function crossings(doc: HalfCubeDocument, spaces: ReadonlyMap<string, string>): Crossing[] {
  const out: Crossing[] = [];
  const spaceOfStep = new Map(doc.timeline.map((f) => [f.id, spaces.get(f.component)]));
  const made = new Map<string, { body: string; space: string | undefined }[]>();
  for (const c of doc.components) for (const b of c.bodies) (made.get(b.createdBy) ?? made.set(b.createdBy, []).get(b.createdBy)!).push({ body: b.id, space: spaces.get(c.id) });
  doc.timeline.forEach((f, i) => {
    const own = spaceOfStep.get(f.id);
    for (const { body, space } of made.get(f.id) ?? []) if (space !== own) out.push({ index: i, step: f.id, own, space, body });
    for (const needed of stepNeeds(f, doc)) {
      const space = spaceOfStep.get(needed);
      if (space !== undefined && space !== own) out.push({ index: i, step: f.id, own, space, needed });
    }
  });
  return out;
}

const spaceProblems = (doc: HalfCubeDocument, spaces: ReadonlyMap<string, string>): string[] =>
  crossings(doc, spaces).map(({ index, step, own, space, body, needed }) => {
    const does = body !== undefined ? `makes the body "${body}"` : `uses the step "${needed}"`;
    return `document.timeline[${index}] (${step}) works in the space of "${own}" but ${does} in the space of "${space}"; a step stays in one space.`;
  });

/** The steps that would cross from one space into another, in timeline order: what an edit asks before it commits. Empty without occurrences. */
export const crossingSteps = (doc: HalfCubeDocument): string[] => (occurrencesOf(doc).length === 0 ? [] : [...new Set(crossings(doc, spacesOf(doc)).map((c) => c.step))]);

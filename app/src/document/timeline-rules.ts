// What the timeline's own fields must satisfy, beyond what the schema says: the rollback marker stands before a step the timeline has
// (the engine refuses a document whose marker names no step as bad_document, so the app never sends or stores one). Pure functions, tested in Node.
import type { HalfCubeDocument } from "./types.ts";

/** What is wrong with the rollback marker of a document (empty = fine). Call it only for a document that matches the schema. */
export function rollbackProblems(doc: Pick<HalfCubeDocument, "timeline" | "rollbackBefore">): string[] {
  const id = doc.rollbackBefore;
  if (id === undefined) return [];
  return doc.timeline.some((f) => f.id === id) ? [] : [`document.rollbackBefore names "${id}", which is no step of the timeline.`];
}

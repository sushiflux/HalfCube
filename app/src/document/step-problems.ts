// What is wrong with the steps of a document, walked in timeline order. Each step is held against the rules of its own kind (kinds/): what it
// refers to must exist before it, the body it makes must be listed once, a step of the wrong shape is named with its path. One walk for
// every kind, so a new kind needs no code here. Pure functions, run in Node.
import { bodiesMadeBy, stepProblemsOf } from "./kinds/derive.ts";
import { creatorLookup } from "./kinds/refs.ts";
import type { Feature, HalfCubeDocument } from "./types.ts";

/**
 * Every problem of the steps of a document, one text per problem with its path, in timeline order (empty: every step refers only to what
 * comes before it). `only` limits the walk to the steps of one type; the steps before still count as what exists. Call it only for a document
 * that matches the schema; the engine checks the same and answers bad_document.
 */
export function stepProblems(doc: Pick<HalfCubeDocument, "timeline" | "components">, only?: Feature["type"]): string[] {
  const out: string[] = [];
  const creatorOf = creatorLookup(doc.components);
  // The bodies whose creating step lies before the step being checked, and the steps before it.
  const built = new Set<string>();
  const earlier = new Map<string, Feature>();
  doc.timeline.forEach((feature, i) => {
    if (only === undefined || feature.type === only) {
      // A step id is part of the names the engine builds ("<step>:<part>", "<name>@<step>.<place>", "#k"): none of . : @ # may be in it
      // (engine/src/model/document.cpp). The app's own ids (f12, s3) never have them; a file made elsewhere may.
      const bad = /[.:@#]/.exec(feature.id);
      if (bad) out.push(`document.timeline[${i}] has the id "${feature.id}" with the character '${bad[0]}'; a step id holds none of . : @ # (they are part of the names the engine builds).`);
      out.push(...stepProblemsOf(feature, { doc, path: `document.timeline[${i}]`, built, earlier, creatorOf }));
    }
    for (const body of bodiesMadeBy(feature, doc)) built.add(body);
    earlier.set(feature.id, feature);
  });
  return out;
}

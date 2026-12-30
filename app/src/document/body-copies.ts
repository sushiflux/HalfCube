// Which bodies are copies of a body, and what the names of their faces, edges and corners have behind those of the original. The engine names every part of a copy
// "<name of the source>@<step>.<place>" (engine/src/features/replicate.hpp; the image of a mirror has the place "m", engine/src/features/mirror_ops.hpp) or, for the copy
// of a move or an align step, "<name>@<step>" (engine/src/features/transform_ops.hpp). A copy of a copy has one word behind the other.
//
// Derived from the steps and never stored: with another count, a place left out or an undo it follows by itself.
import { bodiesOfStep } from "./components.ts";
import { mirrorCopyKeys } from "./kinds/mirror.ts";
import { patternCopyKeys } from "./kinds/pattern.ts";
import type { Feature, HalfCubeDocument } from "./types.ts";

export interface BodyCopy {
  readonly body: string;
  /** Behind the name of every part of the original. */
  readonly suffix: string;
  /** It is a mirror image: left and right are the other way round. */
  readonly mirrored: boolean;
}

type CopyDoc = Pick<HalfCubeDocument, "components" | "timeline">;
/** `repeated`: by a pattern or a mirror step; the copies of a move or an align step stand for themselves. */
interface Link extends BodyCopy {
  readonly source: string;
  readonly repeated: boolean;
}

/** The copies a step makes as bodies of their own, each from the body it copies. Bodies that do not fit the values of the step are nobody's copies. */
function linksOf({ components }: CopyDoc, step: Feature): Link[] {
  if (step.type === "pattern" || step.type === "mirror") {
    if (step.operation !== "newBody" || step.source !== "bodies") return [];
    const keys = step.type === "pattern" ? patternCopyKeys(step) : mirrorCopyKeys(step), made = bodiesOfStep(components, step.id);
    if (keys?.length !== made.length) return [];
    return made.map(({ id }, k): Link => {
      const key = keys[k]!, colon = key.indexOf(":");
      // The second number of a place is in the name only when it is not 0.
      return { body: id, source: key.slice(colon + 1), suffix: `@${step.id}.${key.slice(0, colon).replace(/\.0$/, "")}`, mirrored: step.type === "mirror", repeated: true };
    });
  }
  if ((step.type !== "move" && step.type !== "align") || !step.copy) return [];
  return bodiesOfStep(components, step.id).flatMap(({ id }, k): Link[] => {
    const source = step.objects[k];
    return source === undefined ? [] : [{ body: id, source, suffix: `@${step.id}`, mirrored: false, repeated: false }];
  });
}

const LINKS = new WeakMap<CopyDoc["timeline"], { components: CopyDoc["components"]; bySource: ReadonlyMap<string, readonly Link[]> }>();

/** Worked out once for the same steps and bodies. */
function linksBySource(doc: CopyDoc): ReadonlyMap<string, readonly Link[]> {
  const known = LINKS.get(doc.timeline);
  if (known?.components === doc.components) return known.bySource;
  const bySource = new Map<string, Link[]>();
  for (const step of doc.timeline) for (const link of linksOf(doc, step)) (bySource.get(link.source) ?? bySource.set(link.source, []).get(link.source)!).push(link);
  LINKS.set(doc.timeline, { components: doc.components, bySource });
  return bySource;
}

/**
 * The bodies that pattern and mirror steps make of a body, and every further copy of those. What a move or an align step copies directly is not among them: such a copy
 * gets its own of what belongs to the original (document/lights.ts, withCopies).
 */
export function repeatsOfBody(doc: CopyDoc, body: string): readonly BodyCopy[] {
  const links = linksBySource(doc);
  if (!links.has(body)) return [];
  const out: BodyCopy[] = [], seen = new Set([body]);
  const follow = (source: string, suffix: string, mirrored: boolean): void => {
    for (const link of links.get(source) ?? []) {
      if ((source === body && !link.repeated) || seen.has(link.body)) continue;
      seen.add(link.body);
      out.push({ body: link.body, suffix: suffix + link.suffix, mirrored: mirrored !== link.mirrored });
    }
  };
  follow(body, "", false);
  // It grows while it is read: copies of copies.
  for (const copy of out) follow(copy.body, copy.suffix, copy.mirrored);
  return out;
}

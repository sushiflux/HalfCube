// How much room a part takes: the box around everything in it, in its own coordinates, from the boxes of the bodies as the model shows them. Pure.
import { hasOwnSpace, occurrencesOf, placementOf } from "../document/occurrences.ts";
import { parentOf } from "../document/components.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import { placedBox } from "./placed-bodies.ts";

export function joinBoxes(boxes: readonly BoundingBox[]): BoundingBox | null {
  const [first, ...rest] = boxes;
  if (!first) return null;
  return rest.reduce((a, b): BoundingBox => ({
    min: { x: Math.min(a.min.x, b.min.x), y: Math.min(a.min.y, b.min.y), z: Math.min(a.min.z, b.min.z) },
    max: { x: Math.max(a.max.x, b.max.x), y: Math.max(a.max.y, b.max.y), z: Math.max(a.max.z, b.max.z) },
  }), first);
}

/** The box around a component with everything in it, or null when nothing in it is built. Each component is worked out once, so nested assemblies cost nothing. */
export function partBox(doc: Pick<HalfCubeDocument, "components" | "occurrences">, component: string, boxOf: (body: string) => BoundingBox | undefined): BoundingBox | null {
  const known = new Map<string, BoundingBox | null>();
  const of = (id: string): BoundingBox | null => {
    const before = known.get(id);
    if (before !== undefined) return before;
    // Nothing lies in itself in a valid document; a damaged one ends here.
    known.set(id, null);
    const boxes: BoundingBox[] = [];
    for (const c of doc.components) {
      if (c.id === id) boxes.push(...c.bodies.flatMap((b) => boxOf(b.id) ?? []));
      else if (!hasOwnSpace(doc, c.id) && parentOf(doc, c) === id) boxes.push(...[of(c.id)].flatMap((b) => b ?? []));
    }
    for (const o of occurrencesOf(doc)) {
      const inner = o.in === id ? of(o.component) : null;
      if (inner) boxes.push(placedBox(inner, placementOf(o)));
    }
    const box = joinBoxes(boxes);
    known.set(id, box);
    return box;
  };
  return of(component);
}

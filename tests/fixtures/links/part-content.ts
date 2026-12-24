// What a linked part consists of, read straight from the ids and written as one text: two texts are equal when nothing of the part changed. Made without the lock
// (document/link-lock.ts), so a hole in it is seen here. Left out is what belongs to the document around the part: what is shown and how, and how far things are dragged
// apart, and of the part as a whole its name, its colour, the component it lies in and its eye.
import { markOf } from "../../../app/src/document/id-number.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

const LISTS = ["parameters", "components", "timeline", "occurrences", "joints", "materials", "appearances", "stepGroups", "selectionSets"] as const;
const SHOWN = new Set(["visible", "hidden", "transparency", "explode"]);

export function partContent(doc: HalfCubeDocument, part: string): string {
  const inside = new RegExp(`^[a-z]${markOf(Number(part.slice(1)))}(?:[a-y]+z)*\\d+$`);
  const text = (thing: object): string => JSON.stringify(thing, (key, value: unknown) => (SHOWN.has(key) ? undefined : value));
  const lines = LISTS.flatMap((list) => ((doc[list] ?? []) as { id: string }[]).filter((x) => inside.test(x.id)).map((x) => `${list} ${text(x)}`));
  const top = doc.components.find((c) => c.id === part);
  const steps = doc.timeline.map((f) => inside.test(f.id));
  const between = doc.timeline.slice(steps.indexOf(true), steps.lastIndexOf(true) + 1).filter((f) => !inside.test(f.id));
  return [...lines, `bodies ${text(top?.bodies ?? [])}`, `between ${between.map((f) => f.id).join(" ")}`, `links ${text((doc.links ?? []).filter((l) => l.component === part || inside.test(l.component)))}`].join("\n");
}

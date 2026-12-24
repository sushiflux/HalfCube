// At which of its places the active component is worked on. A part that is there several times has one set of steps, so this only says where the window shows the
// work; the document does not know it. Pure, tested in Node.
import { placesByComponent } from "./occurrences.ts";
import type { HalfCubeDocument } from "./types.ts";

type Tree = Pick<HalfCubeDocument, "components" | "occurrences">;

/** The paths a component is shown at, worked out once for each document: the store asks at every change. */
const PATHS = new WeakMap<object, ReadonlyMap<string, readonly string[]>>();
const TOP: readonly string[] = [""];

/** The ways to the places of a component, in the order they are listed; only "" in a document without places of their own. */
export function pathsOf(doc: Tree, component: string): readonly string[] {
  if (!doc.occurrences || doc.occurrences.length === 0) return TOP;
  let known = PATHS.get(doc);
  if (!known) PATHS.set(doc, (known = new Map([...placesByComponent(doc)].map(([id, places]) => [id, places.map((p) => p.path)]))));
  return known.get(component) ?? TOP;
}

const shared = (a: readonly string[], b: readonly string[]): number => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
};

/** The place wanted when the component is there, otherwise the one that has most of its way in common with it, the first of equals. */
export function activePlaceOf(doc: Tree, component: string, wanted: string): string {
  const paths = pathsOf(doc, component);
  if (paths.includes(wanted)) return wanted;
  const way = wanted === "" ? [] : wanted.split("/");
  let best = paths[0] ?? "";
  let most = -1;
  for (const path of paths) {
    const n = shared(path.split("/"), way);
    if (n > most) [best, most] = [path, n];
  }
  return best;
}

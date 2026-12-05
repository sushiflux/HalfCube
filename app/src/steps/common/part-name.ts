// The name a new reference to a face of a body stores when the face is a piece of a modelled thread's groove: naming rule 6 lets another step
// refer to such a face only as a set, by its name without a piece number (threadSetName in document/kinds/thread.ts), because the pieces are numbered
// along the axis and change with the length of the thread. Every face a view pick turns into a stored name goes through here. Pure functions, run in Node.
import { threadSetName } from "../../document/kinds/thread.ts";
import type { Feature } from "../../document/types.ts";

/** The ids of the modelled thread steps of a timeline (a cosmetic thread makes no faces). */
export function modelledThreadSteps(timeline: readonly Feature[]): ReadonlySet<string> {
  return new Set(timeline.flatMap((f) => (f.type === "thread" && f.modelled ? [f.id] : [])));
}

/** The name to store for a face: the set name when it is a piece of a thread groove's face, else the name as it is. */
export function storedFaceName(name: string, timeline: readonly Feature[]): string {
  return threadSetName(name, modelledThreadSteps(timeline)) ?? name;
}

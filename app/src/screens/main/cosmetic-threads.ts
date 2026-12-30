// The cosmetic threads of the shown model as things the 3D view draws (viewport/thread-cosmetic.ts): one item per thread that a step reported.
// A pure converter, run in Node; the window hands its result to viewport.setCosmeticThreads at every model update.
//
// A step reports the threads where it made them (StepStatus.threads). When later steps moved, cut or replaced them, the engine also says where they are
// on the bodies as they are shown (threadsNow, empty when none is left), and that is what is drawn.
//
// A modelled thread is real geometry of the body and is never drawn again here; every other step that reports threads (a cosmetic thread step, a hole
// with a cosmetic thread, a pattern, a mirror or a moved copy of one) is. A step that failed, is suppressed or lies behind the rollback marker reports none. A thread on a body
// the view does not show (its eye is off, or an isolation hides it) is not drawn either: it belongs to the body's face.
import type { Feature } from "../../document/types.ts";
import type { StepStatus, Vec3 } from "../../engine/generated/protocol.ts";
import type { CosmeticThread } from "../../viewport/thread-cosmetic.ts";

const view = (v: Vec3): [number, number, number] => [v.x, v.y, v.z];

export function cosmeticThreadsOf(doc: { timeline: readonly Feature[] }, steps: readonly StepStatus[], hiddenBodies: ReadonlySet<string> = new Set()): CosmeticThread[] {
  const features = new Map(doc.timeline.map((f) => [f.id, f] as const));
  const out: CosmeticThread[] = [];
  for (const step of steps) {
    const threads = step.threadsNow ?? step.threads;
    if (!threads || (step.state !== "ok" && step.state !== "warning")) continue;
    const feature = features.get(step.featureId);
    // A step that is not in the document any more (a stale answer) draws nothing; a modelled thread has its groove in the body.
    if (!feature || (feature.type === "thread" && feature.modelled)) continue;
    for (const t of threads) {
      if (hiddenBodies.has(t.face.body)) continue;
      out.push({ stepId: step.featureId, bodyId: t.face.body, origin: view(t.origin), direction: view(t.direction), length: t.length, majorDiameter: t.majorDiameter, minorDiameter: t.minorDiameter, internal: t.internal });
    }
  }
  return out;
}

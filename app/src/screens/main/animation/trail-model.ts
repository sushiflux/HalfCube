// The way a part takes in an animation ("Bewegungsspur"): which part is meant, and the points its middle passes. It is only looked at, nothing of it can be
// taken hold of. Pure.
import type { Picture, Stage } from "../../../animation/index.ts";
import { applyPlacement, type Vec3 } from "../../../assembly/placement.ts";
import type { BoundingBox } from "../../../engine/generated/protocol.ts";
import type { Animation, HalfCubeDocument } from "../../../document/types.ts";
import { rowKeyOf } from "./timeline-model.ts";

/** A sample every so often, and never more than this many for a long animation. */
const STEP_MS = 50;
const MAX_SAMPLES = 600;
/** Points nearer to each other than this (mm) are one, so a part that rests draws nothing. */
const STILL_MM = 0.5;

/** The first part the animation moves, in the order of its rows; null when it moves none. */
export function firstMovedPart(doc: Pick<HalfCubeDocument, "joints">, animation: Pick<Animation, "moves">): string | null {
  for (const move of animation.moves) {
    if (move.kind === "fade") continue;
    const key = rowKeyOf(doc, move);
    if (key.startsWith("part:")) return key.slice("part:".length);
  }
  return null;
}

/** The bodies of a part, or the body itself: all that is looked at in every sample. */
const bodiesOf = (stage: Stage, part: string): Stage["bodies"] => stage.bodies.filter((body) => body.body === part || stage.places[body.place]!.occurrences.includes(part));

/** The middle of these bodies in a picture: the mean of their middles; null when none is built. */
function middleIn(stage: Stage, picture: Picture, bodies: Stage["bodies"], boxOf: (body: string) => BoundingBox | undefined): Vec3 | null {
  const sum: [number, number, number] = [0, 0, 0];
  let count = 0;
  for (const body of bodies) {
    const place = stage.places[body.place]!;
    const box = boxOf(body.body);
    if (!box) continue;
    const at = applyPlacement(picture.places.get(body.id) ?? place.at, [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2]);
    sum[0] += at[0];
    sum[1] += at[1];
    sum[2] += at[2];
    count++;
  }
  return count === 0 ? null : [sum[0] / count, sum[1] / count, sum[2] / count];
}

/** The points of the way from the beginning to the end, in the coordinates of the document; empty when the part never leaves its place. */
export function trailPoints(stage: Stage, pictureAt: (time: number) => Picture | null, end: number, part: string, boxOf: (body: string) => BoundingBox | undefined): Vec3[] {
  const points: Vec3[] = [];
  const bodies = bodiesOf(stage, part);
  if (bodies.length === 0) return points;
  const step = Math.max(STEP_MS, end / MAX_SAMPLES);
  const samples = end > 0 ? Math.ceil(end / step) : 0;
  for (let i = 0; i <= samples; i++) {
    const picture = pictureAt(Math.min(end, i * step));
    const at = picture && middleIn(stage, picture, bodies, boxOf);
    if (!at) continue;
    const last = points[points.length - 1];
    if (!last || Math.hypot(at[0] - last[0], at[1] - last[1], at[2] - last[2]) >= STILL_MM) points.push(at);
  }
  return points.length > 1 ? points : [];
}

/** `run` once in the next screen frame, however often it is asked for until then; `stop` takes a waiting one back. */
export function oncePerFrame(run: () => void, request: (cb: () => void) => number, cancel: (frame: number) => void): { ask: () => void; stop: () => void } {
  let waiting: number | null = null;
  return {
    ask: () => {
      waiting ??= request(() => {
        waiting = null;
        run();
      });
    },
    stop: () => {
      if (waiting !== null) cancel(waiting);
      waiting = null;
    },
  };
}

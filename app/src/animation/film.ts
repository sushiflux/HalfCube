// Animations as a row of pictures, one after the other: which moment each picture of a video shows. Pure.
//
// The pictures of an animation stand at exact times (picture i at i / rate) and are never counted up, so nothing drifts. The end of an animation rarely falls on one
// of them, and a player goes on showing the last picture: without a picture of its own the end would be missing, a door would stay a little open. So the end gets one
// more picture, unless the picture that follows shows the same: the beginning of the next animation, or after the last one the beginning of the video, which is what
// comes next when a player repeats it. A turntable therefore turns on without standing still for a picture.
import { placementsClose, SNAP_TOLERANCE, type Placement } from "../assembly/placement.ts";
import type { SceneId } from "../viewport/scene-id.ts";
import type { CameraPose } from "../viewport/types.ts";
import type { Picture } from "./picture.ts";

/** One animation of the row. */
export interface FilmPart {
  /** When its last movement ends, ms. */
  readonly end: number;
  readonly pictureAt: (time: number) => Picture;
}

export interface FilmPicture {
  /** The animation it belongs to: its place in the row. */
  readonly part: number;
  /** ms from the beginning of that animation. */
  readonly time: number;
}

export interface Film {
  readonly count: number;
  at(index: number): FilmPicture;
}

/** The pictures of an animation before its end. */
const before = (end: number, fps: number): number => Math.ceil((end * fps) / 1000);

/** How many pictures the animations have at most, without working one out: for what is said before the video is made. */
export const filmLength = (ends: readonly number[], fps: number): number => ends.reduce((n, end) => n + before(end, fps) + 1, 0);

export function filmOf(parts: readonly FilmPart[], fps: number): Film {
  const stretches: { part: number; from: number; moving: number; end: number }[] = [];
  let count = 0;
  parts.forEach((part, i) => {
    const moving = before(part.end, fps);
    const next = parts[(i + 1) % parts.length]!;
    // An animation in which nothing moves is one picture.
    const ownEnd = moving === 0 || !samePicture(part.pictureAt(part.end), next.pictureAt(0));
    stretches.push({ part: i, from: count, moving, end: part.end });
    count += moving + (ownEnd ? 1 : 0);
  });
  return {
    count,
    at(index) {
      if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError(`There is no picture ${index}.`);
      const stretch = stretches.findLast((s) => s.from <= index)!;
      const i = index - stretch.from;
      return { part: stretch.part, time: i < stretch.moving ? (i * 1000) / fps : stretch.end };
    },
  };
}

/** A part of an opacity nobody sees, and of the distance of a camera. */
const SEEN = 1e-4;

/** Whether two pictures show the same. */
export function samePicture(a: Picture, b: Picture): boolean {
  if (a === b) return true;
  if ((a.text?.text ?? "") !== (b.text?.text ?? "") || Math.abs((a.text?.opacity ?? 0) - (b.text?.opacity ?? 0)) > SEEN) return false;
  return samePlaces(a.places, b.places) && sameFades(a.fades, b.fades) && sameCamera(a.camera, b.camera);
}

function samePlaces(a: ReadonlyMap<SceneId, Placement>, b: ReadonlyMap<SceneId, Placement>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, at] of a) {
    const other = b.get(id);
    if (!other || !placementsClose(at, other, SNAP_TOLERANCE)) return false;
  }
  return true;
}

function sameFades(a: ReadonlyMap<SceneId, number>, b: ReadonlyMap<SceneId, number>): boolean {
  return [...new Set([...a.keys(), ...b.keys()])].every((id) => Math.abs((a.get(id) ?? 1) - (b.get(id) ?? 1)) <= SEEN);
}

function sameCamera(a: CameraPose | null, b: CameraPose | null): boolean {
  if (a === null || b === null) return a === b;
  const far = Math.hypot(a.eye[0] - a.target[0], a.eye[1] - a.target[1], a.eye[2] - a.target[2]);
  const close = (p: readonly number[], q: readonly number[], by: number): boolean => p.every((v, i) => Math.abs(v - q[i]!) <= by);
  return a.projection === b.projection && close(a.eye, b.eye, far * SEEN) && close(a.target, b.target, far * SEEN) && close(a.up, b.up, SEEN) && Math.abs(a.orthoHeight - b.orthoHeight) <= a.orthoHeight * SEEN;
}

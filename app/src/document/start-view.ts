// The start view of the document: the viewing direction the Home button of the 3D view returns to. It is stored as the optional
// field `startView`; a document without the field has the standard isometric start view (from the front, the right and above), so
// "no own start view" has exactly one form (no field) and an older file simply has none. The projection is not part of it: Home
// keeps the projection the view has, as it always did.
//
// Setting or clearing it is one undo step and marks the document as changed, like the saved camera views (views.ts): it is part of
// what the user saved. The same direction again changes nothing (no undo step). The engine never reads the field.
// Pure functions, tested in Node.
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument, StartView } from "./types.ts";

type Vec = StartView["direction"];

const length = (v: Vec): number => Math.hypot(v.x, v.y, v.z);

/** The start view of the document, or null for the standard isometric one. */
export const startViewOf = (doc: Pick<HalfCubeDocument, "startView">): StartView | null => doc.startView ?? null;

/** What is wrong with a start view, one text per problem (empty: the 3D view can turn to it). Paths are relative to `path`. */
export function startViewProblems(view: StartView | undefined, path = "document.startView"): string[] {
  if (view === undefined) return [];
  const out: string[] = [];
  const dl = length(view.direction);
  const ul = length(view.up);
  if (!(dl > 0)) out.push(`${path}.direction is the zero vector, so the view has no direction to look from.`);
  if (!(ul > 0)) out.push(`${path}.up is the zero vector, so the view has no up direction.`);
  if (dl > 0 && ul > 0) {
    const cx = view.direction.y * view.up.z - view.direction.z * view.up.y;
    const cy = view.direction.z * view.up.x - view.direction.x * view.up.z;
    const cz = view.direction.x * view.up.y - view.direction.y * view.up.x;
    // Parallel: the cross product vanishes (compared relative to both lengths, not absolutely).
    if (Math.hypot(cx, cy, cz) <= 1e-9 * dl * ul) out.push(`${path}.up points along ${path}.direction, so the screen's up direction is undefined.`);
  }
  return out;
}

const DECIMALS = 1e9;
const tidy = (n: number): number => {
  const r = Math.round(n * DECIMALS) / DECIMALS;
  // No negative zero in the file.
  return r === 0 ? 0 : r;
};
const unit = (v: Vec): Vec => {
  const n = length(v);
  return { x: tidy(v.x / n), y: tidy(v.y / n), z: tidy(v.z / n) };
};

/**
 * The start view of a camera: the direction from its target to its eye and its up vector, both as unit vectors rounded to nine
 * decimals (so the stored text is short and the same view always gives the same text). Null when the camera has no usable
 * direction (eye on the target, no up, up along the line of sight).
 */
export function startViewOfCamera(camera: { target: Vec; eye: Vec; up: Vec }): StartView | null {
  const direction = { x: camera.eye.x - camera.target.x, y: camera.eye.y - camera.target.y, z: camera.eye.z - camera.target.z };
  const candidate: StartView = { direction, up: camera.up };
  if (startViewProblems(candidate).length > 0) return null;
  return { direction: unit(direction), up: unit(camera.up) };
}

const sameVec = (a: Vec, b: Vec): boolean => a.x === b.x && a.y === b.y && a.z === b.z;
/** The same start view, exactly (the stored values are rounded, so two equal views are equal numbers). */
export function sameStartView(a: StartView | null | undefined, b: StartView | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a === b || (sameVec(a.direction, b.direction) && sameVec(a.up, b.up));
}

/** Whether the camera looks along the start view, up to rounding (the camera keeps its own numbers, the file the rounded ones). */
export function cameraLooksAlong(camera: { target: Vec; eye: Vec; up: Vec }, view: StartView, tolerance = 1e-6): boolean {
  const mine = startViewOfCamera(camera);
  if (!mine) return false;
  const stored = unit(view.direction);
  const storedUp = unit(view.up);
  const near = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= tolerance;
  return near(mine.direction, stored) && near(mine.up, storedUp);
}

export type SetStartViewResult = { ok: true; changed: boolean; view: StartView | null } | { ok: false; reason: "invalid"; problems: string[] };

/**
 * Makes `view` the start view of the document (one undo step), or takes it away with null. The view is stored normalised and
 * rounded; the same view as the stored one, or null for a document that has none, changes nothing. A view the 3D view cannot turn to
 * (zero vectors, an up along the direction) is refused and nothing is committed.
 */
export function setStartView(store: DocumentStore, view: StartView | null): SetStartViewResult {
  const doc = store.getSnapshot();
  if (view === null) {
    if (doc.startView === undefined) return { ok: true, changed: false, view: null };
    store.commit((d) => {
      const rest = { ...d };
      delete rest.startView;
      return rest;
    });
    return { ok: true, changed: true, view: null };
  }
  const problems = startViewProblems(view, "startView");
  if (problems.length > 0) return { ok: false, reason: "invalid", problems };
  const next: StartView = { direction: unit(view.direction), up: unit(view.up) };
  if (sameStartView(doc.startView, next)) return { ok: true, changed: false, view: next };
  store.commit((d) => ({ ...d, startView: next }));
  return { ok: true, changed: true, view: next };
}

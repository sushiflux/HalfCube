// Saved camera views of the document: the ten places of the digit keys (Ctrl + digit saves, the digit alone jumps there) and the
// named views without a key. A view is plain data (a camera pose in mm); the viewport's own camera type is mapped to it where
// the window meets the document, so this file knows nothing about drawing. A view is only a stored pose: no history of camera
// moves is kept anywhere, and a view never records how the camera got there.
//
// Every edit here (save, add, rename, update, assign a key, delete) is one undo step and marks the document as changed, like any
// other edit of it; recalling a view changes nothing in the document. The engine never reads the views.
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument, NamedView, ViewPose } from "./types.ts";

/** The digit keys a view can sit on. */
export const VIEW_KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];

/**
 * A sanity limit on the whole list, not on the digit keys (those are at most ten by the one-view-per-key rule): the list of
 * named views must not grow without bound in a document that is read back into memory whole.
 */
export const MAX_NAMED_VIEWS = 100;

/** The longest name of a view, in characters (counted like a text field counts them). */
export const MAX_VIEW_NAME_LENGTH = 80;

export const isViewKey = (value: unknown): value is ViewKey => typeof value === "string" && (VIEW_KEYS as readonly string[]).includes(value);

/** The views of the document (an empty list for a document without any). */
export const viewsOf = (doc: HalfCubeDocument): readonly NamedView[] => doc.views ?? [];

/** The view on a digit key, or undefined. */
export const viewOnKey = (doc: HalfCubeDocument, key: ViewKey): NamedView | undefined => viewsOf(doc).find((v) => v.key === key);

/** The digit keys in the order of the keyboard's digit row (1 to 9, then 0): the order in which a new view takes the next free key. */
export const VIEW_KEY_ORDER: readonly ViewKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

/** The first digit key (in keyboard order) that holds no view, or null when all ten are taken. */
export const nextFreeKey = (views: readonly NamedView[]): ViewKey | null => VIEW_KEY_ORDER.find((k) => !views.some((v) => v.key === k)) ?? null;

const vecLength = (v: ViewPose["eye"]): number => Math.hypot(v.x, v.y, v.z);

/** What is wrong with a pose, one text per problem (empty: the camera can be set to it). Paths are relative to the pose. */
export function poseProblems(pose: ViewPose, path: string): string[] {
  const out: string[] = [];
  const dir = { x: pose.eye.x - pose.target.x, y: pose.eye.y - pose.target.y, z: pose.eye.z - pose.target.z };
  const distance = vecLength(dir);
  if (distance === 0) out.push(`${path}.eye is the same point as ${path}.target, so the camera has no direction to look in.`);
  const upLength = vecLength(pose.up);
  if (upLength === 0) out.push(`${path}.up is the zero vector, so the camera has no up direction.`);
  if (distance > 0 && upLength > 0) {
    // Parallel up and view direction: the cross product vanishes (compared relative to both lengths, not absolutely).
    const cx = dir.y * pose.up.z - dir.z * pose.up.y;
    const cy = dir.z * pose.up.x - dir.x * pose.up.z;
    const cz = dir.x * pose.up.y - dir.y * pose.up.x;
    if (Math.hypot(cx, cy, cz) <= 1e-9 * distance * upLength) out.push(`${path}.up points along the line of sight (parallel to eye - target), so the screen's up direction is undefined.`);
  }
  if (!(pose.orthoHeight > 0)) out.push(`${path}.orthoHeight must be greater than 0, got ${pose.orthoHeight}.`);
  return out;
}

/** What is wrong with a name typed for a view, or null: "empty" (nothing but spaces) or "too_long" (more than MAX_VIEW_NAME_LENGTH). */
export function viewNameIssue(name: string): "empty" | "too_long" | null {
  if (name.trim() === "") return "empty";
  return name.length > MAX_VIEW_NAME_LENGTH ? "too_long" : null;
}

const nameProblems = (name: string, path = "name"): string[] => {
  const issue = viewNameIssue(name);
  if (issue === "empty") return [`${path} must not be empty.`];
  if (issue === "too_long") return [`${path} is ${name.length} characters long; a name has at most ${MAX_VIEW_NAME_LENGTH}.`];
  return [];
};

/** The rules the schema cannot say: at most one view per key, unique ids, a name, a camera that can be set. Empty = valid. */
export function viewProblems(views: readonly NamedView[], path = "document.views"): string[] {
  const out: string[] = [];
  if (views.length > MAX_NAMED_VIEWS) out.push(`${path} holds ${views.length} views; a document holds at most ${MAX_NAMED_VIEWS}.`);
  const ids = new Map<string, number>();
  const keys = new Map<string, number>();
  views.forEach((v, i) => {
    const at = `${path}[${i}]`;
    const sameId = ids.get(v.id);
    if (sameId !== undefined) out.push(`${at}.id "${v.id}" is also the id of ${path}[${sameId}]; ids are unique.`);
    else ids.set(v.id, i);
    if (v.key !== null) {
      const sameKey = keys.get(v.key);
      if (sameKey !== undefined) out.push(`${at}.key "${v.key}" is also the key of ${path}[${sameKey}]; a key holds at most one view.`);
      else keys.set(v.key, i);
    }
    out.push(...nameProblems(v.name, `${at}.name`));
    out.push(...poseProblems(v.pose, `${at}.pose`));
  });
  return out;
}

const sameVec = (a: ViewPose["eye"], b: ViewPose["eye"]): boolean => a.x === b.x && a.y === b.y && a.z === b.z;
export const samePose = (a: ViewPose, b: ViewPose): boolean =>
  sameVec(a.target, b.target) && sameVec(a.eye, b.eye) && sameVec(a.up, b.up) && a.projection === b.projection && a.orthoHeight === b.orthoHeight;

const sub = (a: ViewPose["eye"], b: ViewPose["eye"]): ViewPose["eye"] => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const unit = (v: ViewPose["eye"]): ViewPose["eye"] => {
  const n = vecLength(v);
  return n === 0 ? v : { x: v.x / n, y: v.y / n, z: v.z / n };
};
const apart = (a: ViewPose["eye"], b: ViewPose["eye"]): number => vecLength(sub(a, b));

/** Relative tolerance of poseMatches: far below what any camera move or screen pixel can tell apart. */
const POSE_TOLERANCE = 1e-6;

/**
 * Whether the camera stands where a saved view looks from, up to rounding (the viewport keeps its own numbers, so a camera that was
 * sent to a pose reads back a hair different). In an orthographic view only the viewing direction counts, not how far the eye
 * sits: the rays are parallel there and the zoom is the visible height.
 */
export function poseMatches(a: ViewPose, b: ViewPose): boolean {
  if (a.projection !== b.projection) return false;
  const scale = Math.max(1, vecLength(sub(a.eye, a.target)), vecLength(sub(b.eye, b.target)));
  if (apart(a.target, b.target) > POSE_TOLERANCE * scale) return false;
  if (a.projection === "perspective") {
    if (apart(a.eye, b.eye) > POSE_TOLERANCE * scale) return false;
  } else if (apart(unit(sub(a.eye, a.target)), unit(sub(b.eye, b.target))) > POSE_TOLERANCE) {
    return false;
  }
  if (apart(unit(a.up), unit(b.up)) > POSE_TOLERANCE) return false;
  return Math.abs(a.orthoHeight - b.orthoHeight) <= POSE_TOLERANCE * Math.max(1, a.orthoHeight, b.orthoHeight);
}

/** The ids of the views the camera stands on (usually none or one; two views saved from the same place both count). */
export const viewsAtPose = (views: readonly NamedView[], pose: ViewPose): ReadonlySet<string> => new Set(views.filter((v) => poseMatches(v.pose, pose)).map((v) => v.id));

/**
 * A default name for a new view, with or without a key, that no view carries yet: "<base> <n>" with the smallest n from the number
 * of views plus one upwards that is free ("Ansicht 5" after four views). The window passes the base word in its language.
 */
export function nextViewName(views: readonly NamedView[], base: string): string {
  const taken = new Set(views.map((v) => v.name));
  for (let n = views.length + 1; ; n += 1) {
    const name = `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
}

/**
 * Why an edit of the views was refused (nothing was committed): the camera pose cannot be set (problems), the name is not allowed
 * (problems), the list is full (limit) or no view has the id.
 */
export type ViewEditFailure =
  | { ok: false; reason: "invalid_pose"; problems: string[] }
  | { ok: false; reason: "invalid_name"; problems: string[] }
  | { ok: false; reason: "too_many"; limit: number }
  | { ok: false; reason: "not_found"; id: string };

type Failure<R extends ViewEditFailure["reason"]> = Extract<ViewEditFailure, { reason: R }>;

export type SaveViewResult = { ok: true; view: NamedView; created: boolean; changed: boolean } | Failure<"invalid_pose" | "invalid_name" | "too_many">;

export interface SaveViewOptions {
  /** Name of a view that is created; a view that exists on the key keeps its name. Default "View 3". */
  name?: string;
}

const find = (store: DocumentStore, id: string): NamedView | undefined => viewsOf(store.getSnapshot()).find((v) => v.id === id);

/** Replaces one view of the document (the list keeps its order); the caller has checked that it exists. */
const replaceView = (store: DocumentStore, next: NamedView): void => {
  store.commit((d) => ({ ...d, views: viewsOf(d).map((v) => (v.id === next.id ? next : v)) }));
};

/**
 * Saves a camera pose on a digit key as one undo step: an existing view on the key gets the new pose (id and name stay), otherwise
 * a view is created. Saving the pose that is stored already changes nothing (no undo step, the document stays clean). A pose the
 * camera cannot be set to, a name that is not allowed and a full list are refused and nothing is committed.
 */
export function saveViewOnKey(store: DocumentStore, key: ViewKey, pose: ViewPose, options: SaveViewOptions = {}): SaveViewResult {
  const problems = poseProblems(pose, "pose");
  if (problems.length) return { ok: false, reason: "invalid_pose", problems };
  const doc = store.getSnapshot();
  const existing = viewOnKey(doc, key);
  if (existing && samePose(existing.pose, pose)) return { ok: true, view: existing, created: false, changed: false };
  // A created view without a given name gets a name no other view carries, never one made from the key (the key can change).
  const name = options.name?.trim() || nextViewName(viewsOf(doc), "View");
  if (!existing) {
    const bad = nameProblems(name);
    if (bad.length) return { ok: false, reason: "invalid_name", problems: bad };
    if (viewsOf(doc).length >= MAX_NAMED_VIEWS) return { ok: false, reason: "too_many", limit: MAX_NAMED_VIEWS };
  }
  const view: NamedView = existing ? { ...existing, pose } : { id: store.newId("v"), name, key, pose };
  store.commit((d) => {
    const views = viewsOf(d);
    return { ...d, views: existing ? views.map((v) => (v.id === existing.id ? view : v)) : [...views, view] };
  });
  return { ok: true, view, created: !existing, changed: true };
}

/** Adds a view without a key (one undo step). */
export function addView(store: DocumentStore, pose: ViewPose, name: string): { ok: true; view: NamedView } | Failure<"invalid_pose" | "invalid_name" | "too_many"> {
  const problems = poseProblems(pose, "pose");
  if (problems.length) return { ok: false, reason: "invalid_pose", problems };
  const trimmed = name.trim();
  const bad = nameProblems(trimmed);
  if (bad.length) return { ok: false, reason: "invalid_name", problems: bad };
  if (viewsOf(store.getSnapshot()).length >= MAX_NAMED_VIEWS) return { ok: false, reason: "too_many", limit: MAX_NAMED_VIEWS };
  const view: NamedView = { id: store.newId("v"), name: trimmed, key: null, pose };
  store.commit((d) => ({ ...d, views: [...viewsOf(d), view] }));
  return { ok: true, view };
}

/** Gives a view another name (trimmed). The same name changes nothing: no undo step. */
export function renameView(store: DocumentStore, id: string, name: string): { ok: true; view: NamedView; changed: boolean } | Failure<"invalid_name" | "not_found"> {
  const view = find(store, id);
  if (!view) return { ok: false, reason: "not_found", id };
  const trimmed = name.trim();
  const bad = nameProblems(trimmed);
  if (bad.length) return { ok: false, reason: "invalid_name", problems: bad };
  if (trimmed === view.name) return { ok: true, view, changed: false };
  const next: NamedView = { ...view, name: trimmed };
  replaceView(store, next);
  return { ok: true, view: next, changed: true };
}

/** Moves a view to a new camera pose (id, name and key stay). The same pose changes nothing: no undo step. */
export function updateViewPose(store: DocumentStore, id: string, pose: ViewPose): { ok: true; view: NamedView; changed: boolean } | Failure<"invalid_pose" | "not_found"> {
  const view = find(store, id);
  if (!view) return { ok: false, reason: "not_found", id };
  const problems = poseProblems(pose, "pose");
  if (problems.length) return { ok: false, reason: "invalid_pose", problems };
  if (samePose(view.pose, pose)) return { ok: true, view, changed: false };
  const next: NamedView = { ...view, pose };
  replaceView(store, next);
  return { ok: true, view: next, changed: true };
}

export type AssignKeyResult = { ok: true; view: NamedView; changed: boolean; displaced: NamedView | null } | Failure<"not_found">;

/**
 * Puts a view on a digit key, or takes its key away (key null), as one undo step. A key holds at most one view: the view that was on
 * it keeps everything but the key (returned as displaced, with its key already null). The key the view already has changes nothing.
 */
export function assignViewKey(store: DocumentStore, id: string, key: ViewKey | null): AssignKeyResult {
  const doc = store.getSnapshot();
  const view = viewsOf(doc).find((v) => v.id === id);
  if (!view) return { ok: false, reason: "not_found", id };
  if (view.key === key) return { ok: true, view, changed: false, displaced: null };
  const holder = key === null ? undefined : viewOnKey(doc, key);
  const next: NamedView = { ...view, key };
  store.commit((d) => ({
    ...d,
    views: viewsOf(d).map((v) => (v.id === id ? next : holder && v.id === holder.id ? { ...v, key: null } : v)),
  }));
  return { ok: true, view: next, changed: true, displaced: holder ? { ...holder, key: null } : null };
}

/** Removes a view and, with it, its key (one undo step). */
export function deleteView(store: DocumentStore, id: string): { ok: true; view: NamedView } | Failure<"not_found"> {
  const view = find(store, id);
  if (!view) return { ok: false, reason: "not_found", id };
  store.commit((d) => {
    const views = viewsOf(d).filter((v) => v.id !== id);
    if (views.length > 0) return { ...d, views };
    // A document without views carries no field at all, like one that never had any.
    const rest = { ...d };
    delete rest.views;
    return rest;
  });
  return { ok: true, view };
}

// The ids of the 3D view. A thing of the document (a body, a sketch, a construction step, a component) is shown once at every place of the space it lies in,
// and the view has to tell these apart: what it draws, hovers and selects is named by a scene id, "b12@i7/i3", the id in the document and the way to the
// place (document/occurrences.ts). Whatever is shown only once, in the space of the document itself, keeps its plain id: "b12".
//
// This file is the only one that puts the two together or takes them apart. The type of a scene id is no string, so the compiler lets none of them into a
// step, a command, a message to the engine or the document, all of which take the ids of the document; documentIdOf is the only way there.
import type { EntityRef } from "./types.ts";

declare const scene: unique symbol;
/** The name of a thing at one place in the view. A string while the program runs, but none for the compiler. */
export interface SceneId {
  readonly [scene]: "scene id";
}

export type SceneRef = EntityRef<SceneId>;

/** The path of what lies in the space of the document itself. */
export const TOP_PATH = "";

/** A thing of the document and the way to the place it is shown at. */
export interface DocumentId {
  id: string;
  /** The ids of the occurrences on the way, "i7/i3" (Place.path); "" in the space of the document. */
  path: string;
}

// A part of a coordinate system is named by its step and the part ("f3:xy"); the path stands behind the step, so the part stays the end of the name.
const SCENE_ID = /^([^@:]*)@([^:]*)(:.*)?$/;

/** Whether an id names a part of the origin, which belongs to the view and is there once, at the place the view works in. */
export const isOriginId = (id: string): boolean => id === "origin" || id.startsWith("origin:");

export function sceneIdOf(id: string, path: string): SceneId {
  if (path === TOP_PATH || isOriginId(id)) return id as unknown as SceneId;
  const part = id.indexOf(":");
  return (part < 0 ? `${id}@${path}` : `${id.slice(0, part)}@${path}${id.slice(part)}`) as unknown as SceneId;
}

export function documentIdOf(id: SceneId): DocumentId {
  const text = id as unknown as string;
  const found = SCENE_ID.exec(text);
  return found ? { id: found[1]! + (found[3] ?? ""), path: found[2]! } : { id: text, path: TOP_PATH };
}

/** Whether a text is the name of a thing at a place ("b12@i7"): no id of a document has this form. */
export const namesPlace = (text: string): boolean => SCENE_ID.test(text);

function renamed<From, To>(ref: EntityRef<From>, rename: (id: From) => To): EntityRef<To> {
  switch (ref.kind) {
    case "plane":
      return ref;
    case "face":
    case "body":
    case "edge":
    case "vertex":
      return { ...ref, bodyId: rename(ref.bodyId) };
    case "component":
      return { ...ref, componentId: rename(ref.componentId) };
    case "construction":
      return { ...ref, stepId: rename(ref.stepId) };
    case "sketch":
    case "sketchPoint":
    case "profile":
      return { ...ref, sketchId: rename(ref.sketchId) };
  }
}

/** A thing of the document as the view names it at one place. */
export const sceneRefOf = (ref: EntityRef, path: string): SceneRef => renamed(ref, (id) => sceneIdOf(id, path));

/** A thing of the view as the document names it, without the place. */
export const documentRefOf = (ref: SceneRef): EntityRef => renamed(ref, (id) => documentIdOf(id).id);

/** The way to the place a thing of the view is at ("" for an origin plane, which belongs to the view itself). */
export function pathOfRef(ref: SceneRef): string {
  switch (ref.kind) {
    case "plane":
      return TOP_PATH;
    case "face":
    case "body":
    case "edge":
    case "vertex":
      return documentIdOf(ref.bodyId).path;
    case "component":
      return documentIdOf(ref.componentId).path;
    case "construction":
      return documentIdOf(ref.stepId).path;
    case "sketch":
    case "sketchPoint":
    case "profile":
      return documentIdOf(ref.sketchId).path;
  }
}

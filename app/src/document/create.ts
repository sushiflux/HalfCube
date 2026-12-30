// A new, empty document: the root component without bodies and an empty timeline.
import { ROOT_COMPONENT } from "./components.ts";
import { hasExplodeOffsets } from "./explode-offsets.ts";
import { hasRichSurfaces } from "./surface.ts";
import {
  DOCUMENT_FORMAT,
  DOCUMENT_FORMAT_ANIMATIONS,
  DOCUMENT_FORMAT_EXPLODE,
  DOCUMENT_FORMAT_JOINTS,
  DOCUMENT_FORMAT_LINKS,
  DOCUMENT_FORMAT_OCCURRENCES,
  DOCUMENT_FORMAT_PLAIN,
  DOCUMENT_FORMAT_RENDER,
  DOCUMENT_FORMAT_SURFACES,
  type HalfCubeDocument,
} from "./types.ts";
import { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS, DEFAULT_LENGTH_UNIT } from "./units.ts";

export { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS };

export interface NewDocumentOptions {
  /** Name of the root component as the user sees it (translated by the caller). */
  rootName: string;
  /** Default: a random UUID. */
  documentId?: string;
}

/**
 * The smallest format version that covers what the document holds: appearances with pictures, a clear coat or a glow, lamps, light groups, a picture of the surroundings, drawings and their projection method need the newest one, the setup of its pictures the one before, links the one before, animations the one before, offsets of the exploded view the one before that, joints the one
 * before that, then occurrences, everything else the plain one. A program that does not know one of them still opens every file without it.
 */
export const sufficientFormat = (doc: Pick<HalfCubeDocument, "components" | "occurrences" | "joints" | "animations" | "links" | "render" | "appearances" | "lamps" | "lightGroups" | "drawings"> & { settings?: HalfCubeDocument["settings"] }): number => {
  if (hasRichSurfaces(doc) || doc.lamps !== undefined || doc.lightGroups !== undefined || doc.render?.surroundings !== undefined || doc.drawings !== undefined || doc.settings?.projection !== undefined) return DOCUMENT_FORMAT_SURFACES;
  if (doc.render !== undefined) return DOCUMENT_FORMAT_RENDER;
  if (doc.links !== undefined) return DOCUMENT_FORMAT_LINKS;
  if (doc.animations !== undefined) return DOCUMENT_FORMAT_ANIMATIONS;
  if (hasExplodeOffsets(doc)) return DOCUMENT_FORMAT_EXPLODE;
  if (doc.joints !== undefined) return DOCUMENT_FORMAT_JOINTS;
  return doc.occurrences !== undefined ? DOCUMENT_FORMAT_OCCURRENCES : DOCUMENT_FORMAT_PLAIN;
};

/**
 * The document with the format version it is written with (sufficientFormat) and without an empty list of occurrences, joints, animations, links, lamps, light groups or drawings. Everything an older version wrote is
 * still valid (the engine reads every version up to its own), and a file is never written with an older version than it needs: a document opened from an
 * older file, or one of an older version held anywhere else, never becomes unsaveable, and an older program refuses a file that holds more than it knows as
 * written by a newer version instead of calling it damaged. A document of a version this program does not know stays as it is.
 */
export function withCurrentFormat(doc: HalfCubeDocument): HalfCubeDocument {
  if (doc.format > DOCUMENT_FORMAT) return doc;
  if (doc.occurrences?.length === 0) {
    const { occurrences: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.joints?.length === 0) {
    const { joints: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.animations?.length === 0) {
    const { animations: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.links?.length === 0) {
    const { links: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.lamps?.length === 0) {
    const { lamps: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.lightGroups?.length === 0) {
    const { lightGroups: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  if (doc.drawings?.length === 0) {
    const { drawings: _none, ...rest } = doc;
    return withCurrentFormat(rest);
  }
  const format = sufficientFormat(doc);
  return doc.format === format ? doc : { ...doc, format };
}

export function createEmptyDocument(options: NewDocumentOptions): HalfCubeDocument {
  return {
    format: DOCUMENT_FORMAT_PLAIN,
    documentId: options.documentId ?? crypto.randomUUID(),
    settings: { lengthUnit: DEFAULT_LENGTH_UNIT, lengthDecimals: DEFAULT_LENGTH_DECIMALS, angleDecimals: DEFAULT_ANGLE_DECIMALS },
    nextId: 1,
    parameters: [],
    components: [{ id: ROOT_COMPONENT, name: options.rootName, bodies: [] }],
    timeline: [],
  };
}

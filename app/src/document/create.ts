// A new, empty document: the root component without bodies and an empty timeline.
import { ROOT_COMPONENT } from "./components.ts";
import { DOCUMENT_FORMAT, type HalfCubeDocument } from "./types.ts";
import { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS, DEFAULT_LENGTH_UNIT } from "./units.ts";

export { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS };

export interface NewDocumentOptions {
  /** Name of the root component as the user sees it (translated by the caller). */
  rootName: string;
  /** Default: a random UUID. */
  documentId?: string;
}

/**
 * The document with the current format version. Everything an older version wrote is still valid (the engine reads every version
 * up to its own), and files are written with the current version only: a document opened from an older file, or one of an older
 * version held anywhere else, is saved with the current version, so it never becomes unsaveable and an older program refuses
 * the saved file as written by a newer version instead of calling it damaged.
 */
export function withCurrentFormat(doc: HalfCubeDocument): HalfCubeDocument {
  return doc.format < DOCUMENT_FORMAT ? { ...doc, format: DOCUMENT_FORMAT } : doc;
}

export function createEmptyDocument(options: NewDocumentOptions): HalfCubeDocument {
  return {
    format: DOCUMENT_FORMAT,
    documentId: options.documentId ?? crypto.randomUUID(),
    settings: { lengthUnit: DEFAULT_LENGTH_UNIT, lengthDecimals: DEFAULT_LENGTH_DECIMALS, angleDecimals: DEFAULT_ANGLE_DECIMALS },
    nextId: 1,
    parameters: [],
    components: [{ id: ROOT_COMPONENT, name: options.rootName, bodies: [] }],
    timeline: [],
  };
}

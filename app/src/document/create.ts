// A new, empty document: the root component without bodies and an empty timeline.
import { DOCUMENT_FORMAT, type HalfCubeDocument } from "./types.ts";
import { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS, DEFAULT_LENGTH_UNIT } from "./units.ts";

export { DEFAULT_ANGLE_DECIMALS, DEFAULT_LENGTH_DECIMALS };

export interface NewDocumentOptions {
  /** Name of the root component as the user sees it (translated by the caller). */
  rootName: string;
  /** Default: a random UUID. */
  documentId?: string;
}

export function createEmptyDocument(options: NewDocumentOptions): HalfCubeDocument {
  return {
    format: DOCUMENT_FORMAT,
    documentId: options.documentId ?? crypto.randomUUID(),
    settings: { lengthUnit: DEFAULT_LENGTH_UNIT, lengthDecimals: DEFAULT_LENGTH_DECIMALS, angleDecimals: DEFAULT_ANGLE_DECIMALS },
    nextId: 1,
    parameters: [],
    components: [{ id: "root", name: options.rootName, bodies: [] }],
    timeline: [],
  };
}

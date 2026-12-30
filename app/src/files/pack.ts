// Packing a document into the bytes of a .hcube file through the engine (document.pack). The engine writes the manifest and
// the digest; this side only sends the canonical history.json text (and, optionally, a thumbnail PNG) and gets the
// container back. Used by the autosave; an explicit save packs the same way.
import type { EngineClient } from "../engine/client.ts";
import { MAX_HISTORY_BYTES, MAX_THUMBNAIL_BYTES, PAYLOAD_ALIGNMENT, type LimitDetail } from "../engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { ProjectPicture } from "../render/pictures.ts";
import { meshesNamedBy, namersOf } from "../model/meshes.ts";
import { withCurrentFormat } from "../document/create.ts";
import { serializeDocument } from "../document/validate.ts";

const alignUp = (n: number): number => Math.ceil(n / PAYLOAD_ALIGNMENT) * PAYLOAD_ALIGNMENT;

/** Where the files a document names are (model/meshes.ts), by their checksum. */
export type MeshFileSource = (checksum: string) => Uint8Array | undefined;

/** The document names files that are not there: packed without them it would lose them for good, so it is not packed. */
export class MeshFileMissing extends Error {
  /** The names of the steps whose file is missing. */
  readonly steps: readonly string[];
  /** The names of the appearances of which a picture is missing. */
  readonly appearances: readonly string[];
  /** The name of the picture of the surroundings when it is missing. */
  readonly surroundings: string | null;
  constructor(steps: readonly string[], appearances: readonly string[] = [], surroundings: string | null = null) {
    super(`The files of these steps, appearances or surroundings are not available: ${[...steps, ...appearances, ...(surroundings === null ? [] : [surroundings])].join(", ")}.`);
    this.name = "MeshFileMissing";
    this.steps = steps;
    this.appearances = appearances;
    this.surroundings = surroundings;
  }

  /** For the files of a document that are missing. */
  static of(doc: HalfCubeDocument, missing: ReadonlySet<string>): MeshFileMissing {
    const { steps, appearances, surroundings } = namersOf(doc, missing);
    return new MeshFileMissing(steps, appearances, surroundings);
  }
}

/** The history of the document is longer than a project file may hold: packed all the same, the program itself would refuse the file. Nothing was packed. */
export class HistoryTooLong extends Error {
  readonly limit: LimitDetail;
  constructor(bytes: number) {
    super(`The document history has ${bytes} bytes; at most ${MAX_HISTORY_BYTES} bytes can be saved.`);
    this.name = "HistoryTooLong";
    this.limit = { what: "historyBytes", actual: bytes, allowed: MAX_HISTORY_BYTES };
  }
}

export interface PackedDocument {
  /** The container, the bytes of the .hcube file. */
  bytes: Uint8Array<ArrayBuffer>;
  /** The checksum of the history the engine wrote into it. */
  historyDigest: string;
}

/**
 * Packs the document as it is at the moment of the call (the history text is made before the first await). Throws with a
 * complete cause when the history (HistoryTooLong) or the thumbnail exceeds the protocol limits, when the engine refuses or is not running
 * (the engine's own error), when a mesh file it names is not there (MeshFileMissing), or when its answer is not a container. The thumbnail may be left out (autosave). It is written with the smallest format version that covers it (withCurrentFormat).
 */
export async function packDocument(client: Pick<EngineClient, "request">, doc: HalfCubeDocument, thumbnail?: Uint8Array, meshFile: MeshFileSource = () => undefined, pictures: readonly ProjectPicture[] = []): Promise<PackedDocument> {
  const history = new TextEncoder().encode(serializeDocument(withCurrentFormat(doc)));
  if (history.byteLength > MAX_HISTORY_BYTES) throw new HistoryTooLong(history.byteLength);
  if (thumbnail && thumbnail.byteLength > MAX_THUMBNAIL_BYTES) throw new Error(`The thumbnail has ${thumbnail.byteLength} bytes; at most ${MAX_THUMBNAIL_BYTES} bytes are allowed.`);

  const parts: { offset: number; bytes: Uint8Array }[] = [];
  let length = 0;
  const place = (bytes: Uint8Array): { offset: number; byteLength: number } => {
    const offset = alignUp(length);
    parts.push({ offset, bytes });
    length = offset + bytes.byteLength;
    return { offset, byteLength: bytes.byteLength };
  };
  const historyRef = place(history);
  const thumbnailRef = thumbnail ? place(thumbnail) : undefined;
  const checksums = [...new Set(meshesNamedBy(doc).map((m) => m.checksum))];
  const missing = checksums.filter((c) => meshFile(c) === undefined);
  if (missing.length > 0) throw MeshFileMissing.of(doc, new Set(missing));
  const meshes = checksums.map((checksum) => ({ checksum, data: place(meshFile(checksum)!) }));
  const pictureRefs = pictures.map(({ bytes, ...facts }) => ({ ...facts, data: place(bytes) }));
  const payload = new Uint8Array(length);
  for (const part of parts) payload.set(part.bytes, part.offset);

  const { message, payload: answer } = await client.request(
    {
      type: "document.pack",
      history: historyRef,
      ...(thumbnailRef ? { thumbnail: thumbnailRef } : {}),
      ...(meshes.length > 0 ? { meshes } : {}),
      ...(pictureRefs.length > 0 ? { pictures: pictureRefs } : {}),
    },
    { payload: payload.buffer },
  ).reply;
  const { offset, byteLength } = message.file;
  if (!answer || offset < 0 || byteLength <= 0 || offset + byteLength > answer.byteLength) {
    throw new Error("The engine's answer to document.pack carries no valid container.");
  }
  return { bytes: new Uint8Array(answer.slice(offset, offset + byteLength)), historyDigest: message.historyDigest };
}

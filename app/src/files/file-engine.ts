// The two engine calls the file flow needs, on bytes only: pack a document into the bytes of a .hcube file, and read such bytes
// back into a document. The engine checks the container (structure, limits, digest, format version); the document inside is
// then checked against the document schema here, because the engine does not read the history.
import type { EngineClient } from "../engine/client.ts";
import { EngineCommandError, EngineNotRunningError } from "../engine/errors.ts";
import { PAYLOAD_ALIGNMENT, type LimitDetail } from "../engine/generated/protocol.ts";
import { withCurrentFormat } from "../document/create.ts";
import { lengthUnitOfDocument, modelLimitFindings } from "../document/model-limits.ts";
import { documentProblems } from "../document/validate.ts";
import type { HalfCubeDocument, LengthUnit } from "../document/types.ts";
import type { ProjectPicture } from "../render/pictures.ts";
import { withoutPlaceholders } from "./mesh-placeholder.ts";
import { packDocument, type MeshFileSource } from "./pack.ts";
import { withoutHalfCharacters } from "./repair-halves.ts";

export interface UnpackedDocument {
  doc: HalfCubeDocument;
  /** historyDigest of the manifest, checked by the engine against the history it read: which state of the project this is. */
  digest: string;
  /** When the file was written (manifest), ISO 8601; absent when the manifest has none. */
  savedAt?: string | undefined;
  /** The program version that wrote the file; absent when unknown. */
  writtenBy?: string | undefined;
  /** The mesh files the document names, checked by the engine against their checksums but not read yet. */
  meshes?: readonly { checksum: string; bytes: Uint8Array }[];
  /** The rendered pictures of the project, checked by the engine against their size and checksum; absent when it has none. */
  pictures?: readonly ProjectPicture[];
  /** The file held half of a character in a text and was made readable again: some characters of names are replaced (repair-halves.ts). */
  repaired?: true;
  /** The surfaces that lost pictures, by name: the file is a backup that was written when these pictures were nowhere any more (mesh-placeholder.ts). */
  lostSurfaces?: readonly string[];
}

/** The container was fine but its history is not a valid document. */
export class DocumentCheckFailure extends Error {
  readonly problems: readonly string[];
  /** The first model limit the document breaks (a length beyond 500 m, too many constraints or elements), with its unit. */
  readonly limit: { detail: LimitDetail; lengthUnit: LengthUnit } | undefined;
  constructor(problems: readonly string[], limit?: { detail: LimitDetail; lengthUnit: LengthUnit }) {
    super(`The history inside the project file is not a valid document: ${problems.slice(0, 3).join(" ")}`);
    this.name = "DocumentCheckFailure";
    this.problems = problems;
    this.limit = limit;
  }
}

export interface FileEngine {
  /**
   * Packs the document as it is now (the history text is made before the first await) and reads the result back the way opening does, so a file the
   * program would refuse is never handed out. Throws the engine's error, or what packDocument throws.
   */
  pack(doc: HalfCubeDocument, thumbnail?: Uint8Array, pictures?: readonly ProjectPicture[]): Promise<Uint8Array>;
  /** Reads the bytes of a .hcube file. Throws the engine's error, or DocumentCheckFailure. */
  unpack(bytes: Uint8Array): Promise<UnpackedDocument>;
  /** The highest document format version the engine reads (for the "newer file" message), when it is running. */
  supportedFormat(): number | undefined;
}

type ClientLike = Pick<EngineClient, "request"> & { hello: { documentFormat: number } | null };

const alignUp = (n: number): number => Math.ceil(n / PAYLOAD_ALIGNMENT) * PAYLOAD_ALIGNMENT;

/**
 * The file engine on the running engine client; `getClient` returns null while there is no engine (demo scenes). `meshFile` gives the mesh files a
 * document is packed with.
 */
export function createFileEngine(getClient: () => ClientLike | null, meshFile?: MeshFileSource): FileEngine {
  const client = (): ClientLike => getClient() ?? fail();
  const readContainer = (bytes: Uint8Array) => {
    // The buffer is handed over to the transport, so it gets its own copy and the caller's bytes stay usable.
    const payload = new Uint8Array(alignUp(bytes.byteLength));
    payload.set(bytes, 0);
    return client().request({ type: "document.unpack", file: { offset: 0, byteLength: bytes.byteLength } }, { payload: payload.buffer }).reply;
  };
  const read = async (bytes: Uint8Array): Promise<UnpackedDocument> => {
    const { message, payload: answer } = await readContainer(bytes);
    const { offset, byteLength } = message.history;
    if (!answer || offset < 0 || byteLength <= 0 || offset + byteLength > answer.byteLength) {
      throw new Error("The engine's answer to document.unpack carries no valid history.json.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(answer, offset, byteLength)));
    } catch (error) {
      throw new DocumentCheckFailure([`history.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`]);
    }
    const problems = documentProblems(parsed);
    if (problems.length > 0) {
      // A broken model limit is named as such (HC-FILE-006 with the limit), not as damage.
      const finding = modelLimitFindings(parsed)[0];
      const limit = finding ? { detail: { what: finding.what, actual: finding.actual, allowed: finding.allowed }, lengthUnit: lengthUnitOfDocument(parsed) } : undefined;
      throw new DocumentCheckFailure(problems, limit);
    }
    // Copies: the answer also holds the history and every other part, and would be kept with the first mesh.
    const meshes = (message.meshes ?? []).map(({ checksum, data }) => {
      if (data.offset < 0 || data.offset + data.byteLength > answer.byteLength) throw new Error("The engine's answer to document.unpack names a mesh file outside its bytes.");
      return { checksum, bytes: new Uint8Array(answer.slice(data.offset, data.offset + data.byteLength)) };
    });
    const pictures = (message.pictures ?? []).map(({ data, ...facts }) => {
      if (data.offset < 0 || data.offset + data.byteLength > answer.byteLength) throw new Error("The engine's answer to document.unpack names a picture outside its bytes.");
      return { ...facts, bytes: new Uint8Array(answer.slice(data.offset, data.offset + data.byteLength)) };
    });
    // A backup that had to be written without a mesh file names the file it stands for: the document names that one again, and the file is missing. A picture of a surface
    // that was missing is taken out of it.
    const kept = withoutPlaceholders(parsed as HalfCubeDocument, meshes);
    return { doc: withCurrentFormat(kept.doc), digest: message.historyDigest, savedAt: message.savedAt, writtenBy: message.writtenBy, ...(kept.meshes.length > 0 ? { meshes: kept.meshes } : {}), ...(pictures.length > 0 ? { pictures } : {}), ...(kept.lostSurfaces.length > 0 ? { lostSurfaces: kept.lostSurfaces } : {}) };
  };
  return {
    async pack(doc, thumbnail, pictures) {
      const { bytes, historyDigest } = await packDocument(client(), doc, thumbnail, meshFile, pictures);
      // The same reader with the same limits as opening: the structure, the limits, the checksums and the history are checked here, before anything on
      // the drive is touched. The document itself is valid, the store refuses any other.
      const { message } = await readContainer(bytes);
      if (message.historyDigest !== historyDigest) throw new Error("The packed project file does not read back as the document it was made from.");
      return bytes;
    },
    async unpack(bytes) {
      try {
        return await read(bytes);
      } catch (error) {
        if (!(error instanceof EngineCommandError) || error.code !== "damaged_project_file") throw error;
        const whole = await withoutHalfCharacters(bytes).catch(() => null);
        const repaired = whole && (await read(whole).catch(() => null));
        if (!repaired) throw error;
        return { ...repaired, repaired: true };
      }
    },
    supportedFormat() {
      return getClient()?.hello?.documentFormat;
    },
  };
}

function fail(): never {
  throw new EngineNotRunningError("The engine is not running, so the file cannot be packed or read.");
}

// The mesh files of the open document, and the shape files of its base steps. A meshImport step only names its file by a checksum, a cadImport step its
// shape file the same way; the bytes themselves live here, because the engine forgets them when it ends and the document is saved together with them.
// A shape file goes to the engine with shape.load instead of mesh.load and is missing there with shape_missing instead of mesh_missing; apart from that
// both kinds of file are kept, sent and sent again the same way (format "brep" stands for a shape file below). The pictures of the appearances and of the surroundings are kept
// here too, by the same rules; the engine never gets them, only the project file does.
//
// - The engine is given a file once (mesh.load), right before the first model.sync that names it. It drops meshes no step shows when they grow too
//   many (engine/src/mesh/mesh_data.hpp) and everything when it ends; the step then fails with mesh_missing and the file is sent again.
// - A file is kept as long as the document or an open dialog names it. Files that only an undo or a redo could bring back are kept up to
//   KEEP_FOR_UNDO_BYTES, the most recent ones first; an older one is dropped, and going back to its step shows the step without its mesh (the file can
//   be chosen again in its dialog). So replacing large files for hours does not fill the memory.
import { isCommandError } from "../engine/errors.ts";
import { MAX_PROJECT_FILE_BYTES, type CadReadResult, type LimitDetail, type MeshLoadResult, type StepStatus } from "../engine/generated/protocol.ts";
import type { DocumentStore } from "../document/store.ts";
import { surfacePicturesOf } from "../document/surface.ts";
import { surroundingsOf } from "../document/surroundings.ts";
import { drawingsOf, drawingPicturesOf } from "../document/drawings.ts";
import type { HalfCubeDocument, MeshImportFeature, SurfacePicture } from "../document/types.ts";
import type { EngineLink } from "./engine-link.ts";

export type MeshFormat = MeshImportFeature["format"];
/** A file the document names: a mesh file in its format, the shape file of a base step ("brep"), a picture of a surface, or the picture of the surroundings ("hdr"). */
export type KeptFormat = MeshFormat | "brep" | PictureFormat;
export type PictureFormat = SurfacePicture["type"] | "hdr";
export const isPictureFormat = (format: KeptFormat): format is PictureFormat => format === "png" || format === "jpeg" || format === "hdr";

/** Time limit of one cad.read: a large STEP file takes the kernel a while to translate. */
export const CAD_READ_TIMEOUT_MS = 600_000;

/** What the engine said about a mesh file when it read it. Lengths are in the units of the file. */
export type MeshFacts = Pick<MeshLoadResult, "checksum" | "format" | "triangleCount" | "vertexCount" | "bbox" | "closed">;

/** Time limit of one mesh.load: the largest file the limits allow takes some seconds, a slow computer several times that. */
export const MESH_LOAD_TIMEOUT_MS = 120_000;

/**
 * The largest sum of the mesh files of one document. They go into the project file unchanged, which may have MAX_PROJECT_FILE_BYTES; the rest is room for
 * the history and the picture. Kept when a file is inserted, so a document can always be saved, also when its meshes cannot be packed any smaller.
 */
export const MAX_DOCUMENT_MESH_BYTES = MAX_PROJECT_FILE_BYTES - 16 * 1024 * 1024;

/**
 * The limit a project with these files would break, or null. Asked when files are added, so that a project does not turn out too large only when it is saved. `rendered`: the
 * sizes of the pictures that were rendered, which lie in the same file.
 */
export function projectSizeLimit(files: ReadonlyMap<string, number>, rendered: readonly number[] = []): (LimitDetail & { what: "fileBytes" }) | null {
  let bytes = 0;
  for (const n of files.values()) bytes += n;
  for (const n of rendered) bytes += n;
  return bytes > MAX_DOCUMENT_MESH_BYTES ? { what: "fileBytes", actual: bytes, allowed: MAX_DOCUMENT_MESH_BYTES } : null;
}

/** What files that only the undo history names may take together. */
export const KEEP_FOR_UNDO_BYTES = 512 * 1024 * 1024;

export interface ModelMeshesOptions {
  keepForUndoBytes?: number;
  /** Operator log lines. */
  log?: (line: string) => void;
}

/** A STEP or IGES file the engine read: what it says, and the shapes of its bodies. */
export interface CadFileRead {
  facts: CadReadResult;
  /** The shape file of CadReadResult.checksum. */
  shapeFile: Uint8Array;
  /** Every shape file of the answer: that one, or with CadReadResult.spaces one for each of them. */
  shapeFiles: { checksum: string; bytes: Uint8Array }[];
}

const keyOf = (checksum: string, format: string): string => `${checksum} ${format}`;

/** What of a document names files. */
export type NamingFiles = Pick<HalfCubeDocument, "timeline" | "appearances" | "render" | "drawings">;

/** The files a document names: each mesh step's file and each base step's shape file, every file and format once, in the order of the timeline; then the pictures of its appearances, that of the surroundings and those of its drawings. */
export function meshesNamedBy(doc: NamingFiles): { checksum: string; format: KeptFormat }[] {
  const seen = new Set<string>();
  const out: { checksum: string; format: KeptFormat }[] = [];
  for (const f of doc.timeline) {
    if (!keepsFile(f)) continue;
    const format: KeptFormat = f.type === "meshImport" ? f.format : "brep";
    if (seen.has(keyOf(f.checksum, format))) continue;
    seen.add(keyOf(f.checksum, format));
    out.push({ checksum: f.checksum, format });
  }
  for (const { checksum, type } of surfacePicturesOf(doc)) out.push({ checksum, format: type });
  const surroundings = surroundingsOf(doc);
  if (surroundings) out.push({ checksum: surroundings.checksum, format: "hdr" });
  const pictures = new Set(surfacePicturesOf(doc).map((p) => p.checksum));
  for (const { checksum, type } of drawingPicturesOf(doc)) if (!pictures.has(checksum)) out.push({ checksum, format: type });
  return out;
}

/** The names of the steps, and of the appearances and drawings, that name one of these files, and that of the picture of the surroundings when it is one of them. */
export const namersOf = (doc: NamingFiles, checksums: ReadonlySet<string>): { steps: string[]; appearances: string[]; surroundings: string | null } => ({
  steps: doc.timeline.flatMap((f) => (keepsFile(f) && checksums.has(f.checksum) ? [f.name] : [])),
  appearances: [
    ...(doc.appearances ?? []).flatMap((a) => (surfacePicturesOf({ appearances: [a] }).some((p) => checksums.has(p.checksum)) ? [a.name] : [])),
    ...drawingsOf(doc).flatMap((d) => (drawingPicturesOf({ drawings: [d] }).some((p) => checksums.has(p.checksum)) ? [d.name] : [])),
  ],
  surroundings: checksums.has(surroundingsOf(doc)?.checksum ?? "") ? surroundingsOf(doc)!.name : null,
});

/** Whether the step brings a file of its own that the project file holds: a mesh (meshImport) or the shapes of a STEP or IGES file (cadImport). */
export const keepsFile = (f: HalfCubeDocument["timeline"][number]): f is Extract<HalfCubeDocument["timeline"][number], { type: "meshImport" | "cadImport" }> => f.type === "meshImport" || f.type === "cadImport";

export class ModelMeshes {
  private readonly link: EngineLink;
  private readonly store: DocumentStore;
  private readonly options: ModelMeshesOptions;
  private readonly files = new Map<string, Uint8Array>();
  private readonly known = new Map<string, MeshFacts>();
  /** Files an open dialog works with: checksum to how many hold it. */
  private readonly held = new Map<string, number>();
  /** What the running engine was given (file and format). */
  private sent = new Set<string>();
  /** Files that were sent again because the engine had dropped them, until an answer shows that it has them: no endless sending. */
  private readonly sentAgain = new Set<string>();
  private readonly arrivals = new Set<(checksum: string) => void>();
  private readonly offs: (() => void)[];

  constructor(link: EngineLink, store: DocumentStore, options: ModelMeshesOptions = {}) {
    this.link = link;
    this.store = store;
    this.options = options;
    this.offs = [
      // A new engine knows nothing. Made before ModelSync, so this runs before the state is sent again.
      link.onReady(() => {
        this.sent = new Set();
        this.sentAgain.clear();
      }),
      store.subscribe(() => this.prune()),
    ];
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  // ---- files ------------------------------------------------------------------------------------------------------------

  /**
   * Gives a file that was just chosen to the engine, which reads it and says what is in it. The file is kept from then on; hold it while a dialog
   * works with it. Rejects with the engine's error (mesh_unreadable with the reason, limit_exceeded, the engine not running).
   */
  async read(format: MeshFormat, bytes: Uint8Array): Promise<MeshFacts> {
    const { message } = await this.request(format, bytes).reply;
    this.files.set(message.checksum, bytes);
    const facts = this.learn(message);
    this.sent.add(keyOf(facts.checksum, facts.format));
    return facts;
  }

  /** Like `read`, for a 3MF file opened as a document: the whole answer, with the objects of the file (parts) and the unit it named. */
  async readParts(bytes: Uint8Array): Promise<MeshLoadResult> {
    const { message } = await this.request("3mf", bytes).reply;
    this.files.set(message.checksum, bytes);
    this.learn(message);
    this.sent.add(keyOf(message.checksum, message.format));
    return message;
  }

  /**
   * Gives a STEP or IGES file to the engine (cad.read), which translates it into bodies and answers them with the shape file. The shape file is kept from
   * then on (the engine has it already); the original file is not. Rejects with the engine's error (cad_unreadable with the reason, limit_exceeded, the
   * engine not running). `places`: a part the file has at several places is read once, with its places (CadReadCommand.places); the bodies of each such part are
   * then in a shape file of their own, all of them in `shapeFiles`.
   */
  async readCad(bytes: Uint8Array, { places = false }: { places?: boolean } = {}): Promise<CadFileRead> {
    const payload = new Uint8Array(bytes);
    const { message, payload: answer } = await this.link.request(
      { type: "cad.read", file: { offset: 0, byteLength: payload.byteLength }, ...(places ? { places } : {}) },
      { payload: payload.buffer, timeoutMs: CAD_READ_TIMEOUT_MS },
    ).reply;
    const shapeFiles = (message.spaces ?? [message]).map(({ checksum, file: { offset, byteLength } }) => {
      if (answer === null || offset + byteLength > answer.byteLength) throw new Error("cad.read: the answer has no shape file.");
      return { checksum, bytes: new Uint8Array(answer.slice(offset, offset + byteLength)) };
    });
    for (const { checksum, bytes: shapeFile } of shapeFiles) {
      this.files.set(checksum, shapeFile);
      this.sent.add(keyOf(checksum, "brep"));
    }
    return { facts: message, shapeFile: shapeFiles[0]!.bytes, shapeFiles };
  }

  /** Takes over a file of an opened project; the engine gets it with the first model.sync that needs it. Call it before the document is loaded. */
  add(checksum: string, bytes: Uint8Array): void {
    this.files.set(checksum, bytes);
    for (const listener of [...this.arrivals]) listener(checksum);
  }

  /** Called with the checksum of every file that is taken over with `add`: a picture that was missing can be shown then. */
  onAdded(listener: (checksum: string) => void): () => void {
    this.arrivals.add(listener);
    return () => void this.arrivals.delete(listener);
  }

  bytesOf(checksum: string): Uint8Array | undefined {
    return this.files.get(checksum);
  }

  /** What the engine said about the file; undefined until it has read it. */
  factsOf(checksum: string, format: MeshFormat): MeshFacts | undefined {
    return this.known.get(keyOf(checksum, format));
  }

  /** Keeps a file although the document does not name it (a dialog is open). Returns the function that lets go. */
  hold(checksum: string): () => void {
    this.held.set(checksum, (this.held.get(checksum) ?? 0) + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = (this.held.get(checksum) ?? 1) - 1;
      if (left > 0) this.held.set(checksum, left);
      else this.held.delete(checksum);
      this.prune();
    };
  }

  /** The files the document names and nobody has: after a reload of the page, or after a very long way back in the undo history. */
  missingOf(doc: NamingFiles): string[] {
    return [...new Set(meshesNamedBy(doc).map((m) => m.checksum))].filter((c) => !this.files.has(c));
  }

  /** The size of all files the document names, without those of the step `except`. */
  bytesIn(doc: NamingFiles, except?: string): Map<string, number> {
    const out = new Map<string, number>();
    for (const f of doc.timeline)
      if ((f.type === "meshImport" || f.type === "cadImport") && f.id !== except) out.set(f.checksum, this.files.get(f.checksum)?.byteLength ?? 0);
    for (const p of surfacePicturesOf(doc)) out.set(p.checksum, p.bytes);
    const surroundings = surroundingsOf(doc);
    if (surroundings) out.set(surroundings.checksum, surroundings.bytes);
    for (const p of drawingPicturesOf(doc)) out.set(p.checksum, p.bytes);
    return out;
  }

  /** How many files are kept, and their size (tests and diagnostics). */
  get kept(): { files: number; bytes: number } {
    let bytes = 0;
    for (const b of this.files.values()) bytes += b.byteLength;
    return { files: this.files.size, bytes };
  }

  private prune(): void {
    if (this.files.size === 0) return;
    const keep = new Set(meshesNamedBy(this.store.getSnapshot()).map((m) => m.checksum));
    for (const checksum of this.held.keys()) keep.add(checksum);
    let room = this.options.keepForUndoBytes ?? KEEP_FOR_UNDO_BYTES;
    for (const doc of this.store.history()) {
      for (const { checksum } of meshesNamedBy(doc)) {
        if (keep.has(checksum)) continue;
        const bytes = this.files.get(checksum)?.byteLength ?? 0;
        if (bytes > room) continue;
        room -= bytes;
        keep.add(checksum);
      }
    }
    for (const checksum of [...this.files.keys()]) if (!keep.has(checksum)) this.files.delete(checksum);
    for (const [key, facts] of [...this.known]) if (!keep.has(facts.checksum)) this.known.delete(key);
  }

  // ---- the engine -------------------------------------------------------------------------------------------------------

  /**
   * Sends the engine every mesh the document names and it was not given yet. Called right before the document itself is sent: the engine works in order,
   * so nothing has to be waited for.
   */
  sendFor(doc: NamingFiles): void {
    for (const { checksum, format } of meshesNamedBy(doc)) {
      if (isPictureFormat(format)) continue;
      const key = keyOf(checksum, format);
      const bytes = this.files.get(checksum);
      if (!bytes || this.sent.has(key)) continue;
      this.sent.add(key);
      if (format === "brep") {
        this.requestShape(bytes, checksum).reply.then(
          () => undefined,
          (error: unknown) => this.options.log?.(`Formdatei ${checksum.slice(0, 8)} nicht geladen: ${isCommandError(error) ? `${error.code}: ` : ""}${error instanceof Error ? error.message : String(error)}`),
        );
        continue;
      }
      this.request(format, bytes, checksum).reply.then(
        ({ message }) => void this.learn(message),
        // The step fails with mesh_missing and says what to do; the engine's reason goes to the log.
        (error: unknown) => this.options.log?.(`Netzdatei ${checksum.slice(0, 8)} nicht geladen: ${isCommandError(error) ? `${error.code}: ` : ""}${error instanceof Error ? error.message : String(error)}`),
      );
    }
  }

  /**
   * Looks at the steps of an answer: true when a mesh the engine was given is missing there (it dropped it) and the document has to be sent again. Each
   * file is sent again once, until an answer shows that the engine has it. One that waits to be sent again still counts as missing: the answer may belong
   * to a state that went out before the first one was looked at.
   */
  needsAgain(doc: Pick<HalfCubeDocument, "timeline">, steps: readonly StepStatus[]): boolean {
    const missing = new Set(steps.filter((s) => s.problem?.code === "mesh_missing" || s.problem?.code === "shape_missing").map((s) => s.featureId));
    if (missing.size === 0) {
      this.sentAgain.clear();
      return false;
    }
    let again = false;
    for (const f of doc.timeline) {
      if ((f.type !== "meshImport" && f.type !== "cadImport") || !missing.has(f.id) || !this.files.has(f.checksum)) continue;
      const key = keyOf(f.checksum, f.type === "cadImport" ? "brep" : f.format);
      if (this.sent.has(key)) {
        if (this.sentAgain.has(key)) continue;
        this.sentAgain.add(key);
        this.sent.delete(key);
      }
      again = true;
    }
    return again;
  }

  private request(format: MeshFormat, bytes: Uint8Array, checksum?: string) {
    // The buffer is handed over to the transport, so it gets its own copy and the kept file stays usable.
    const payload = new Uint8Array(bytes);
    return this.link.request(
      { type: "mesh.load", format, file: { offset: 0, byteLength: payload.byteLength }, ...(checksum !== undefined ? { checksum } : {}) },
      { payload: payload.buffer, timeoutMs: MESH_LOAD_TIMEOUT_MS },
    );
  }

  private requestShape(bytes: Uint8Array, checksum: string) {
    const payload = new Uint8Array(bytes);
    return this.link.request(
      { type: "shape.load", checksum, file: { offset: 0, byteLength: payload.byteLength } },
      { payload: payload.buffer, timeoutMs: MESH_LOAD_TIMEOUT_MS },
    );
  }

  private learn(message: MeshFacts): MeshFacts {
    const { checksum, format, triangleCount, vertexCount, bbox, closed } = message;
    const facts: MeshFacts = { checksum, format, triangleCount, vertexCount, bbox, closed };
    this.known.set(keyOf(checksum, format), facts);
    return facts;
  }
}

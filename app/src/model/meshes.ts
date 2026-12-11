// The mesh files of the open document. A meshImport step only names its file by a checksum; the bytes themselves live here, because the engine forgets
// them when it ends and the document is saved together with them.
//
// - The engine is given a file once (mesh.load), right before the first model.sync that names it. It drops meshes no step shows when they grow too
//   many (engine/src/mesh/mesh_data.hpp) and everything when it ends; the step then fails with mesh_missing and the file is sent again.
// - A file is kept as long as the document or an open dialog names it. Files that only an undo or a redo could bring back are kept up to
//   KEEP_FOR_UNDO_BYTES, the most recent ones first; an older one is dropped, and going back to its step shows the step without its mesh (the file can
//   be chosen again in its dialog). So replacing large files for hours does not fill the memory.
import { isCommandError } from "../engine/errors.ts";
import { MAX_PROJECT_FILE_BYTES, type MeshLoadResult, type StepStatus } from "../engine/generated/protocol.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument, MeshImportFeature } from "../document/types.ts";
import type { EngineLink } from "./engine-link.ts";

export type MeshFormat = MeshImportFeature["format"];

/** What the engine said about a mesh file when it read it. Lengths are in the units of the file. */
export type MeshFacts = Pick<MeshLoadResult, "checksum" | "format" | "triangleCount" | "vertexCount" | "bbox" | "closed">;

/** Time limit of one mesh.load: the largest file the limits allow takes some seconds, a slow computer several times that. */
export const MESH_LOAD_TIMEOUT_MS = 120_000;

/**
 * The largest sum of the mesh files of one document. They go into the project file unchanged, which may have MAX_PROJECT_FILE_BYTES; the rest is room for
 * the history and the picture. Kept when a file is inserted, so a document can always be saved, also when its meshes cannot be packed any smaller.
 */
export const MAX_DOCUMENT_MESH_BYTES = MAX_PROJECT_FILE_BYTES - 16 * 1024 * 1024;

/** What files that only the undo history names may take together. */
export const KEEP_FOR_UNDO_BYTES = 512 * 1024 * 1024;

export interface ModelMeshesOptions {
  keepForUndoBytes?: number;
  /** Operator log lines. */
  log?: (line: string) => void;
}

const keyOf = (checksum: string, format: string): string => `${checksum} ${format}`;

/** The mesh files a document names: each step's file, every file and format once, in the order of the timeline. */
export function meshesNamedBy(doc: Pick<HalfCubeDocument, "timeline">): { checksum: string; format: MeshFormat }[] {
  const seen = new Set<string>();
  const out: { checksum: string; format: MeshFormat }[] = [];
  for (const f of doc.timeline) {
    if (f.type !== "meshImport" || seen.has(keyOf(f.checksum, f.format))) continue;
    seen.add(keyOf(f.checksum, f.format));
    out.push({ checksum: f.checksum, format: f.format });
  }
  return out;
}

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

  /** Takes over a file of an opened project; the engine gets it with the first model.sync that needs it. Call it before the document is loaded. */
  add(checksum: string, bytes: Uint8Array): void {
    this.files.set(checksum, bytes);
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
  missingOf(doc: Pick<HalfCubeDocument, "timeline">): string[] {
    return [...new Set(meshesNamedBy(doc).map((m) => m.checksum))].filter((c) => !this.files.has(c));
  }

  /** The size of all mesh files the document names, without those of the step `except`. */
  bytesIn(doc: Pick<HalfCubeDocument, "timeline">, except?: string): Map<string, number> {
    const out = new Map<string, number>();
    for (const f of doc.timeline) if (f.type === "meshImport" && f.id !== except) out.set(f.checksum, this.files.get(f.checksum)?.byteLength ?? 0);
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
  sendFor(doc: Pick<HalfCubeDocument, "timeline">): void {
    for (const { checksum, format } of meshesNamedBy(doc)) {
      const key = keyOf(checksum, format);
      const bytes = this.files.get(checksum);
      if (!bytes || this.sent.has(key)) continue;
      this.sent.add(key);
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
    const missing = new Set(steps.filter((s) => s.problem?.code === "mesh_missing").map((s) => s.featureId));
    if (missing.size === 0) {
      this.sentAgain.clear();
      return false;
    }
    let again = false;
    for (const f of doc.timeline) {
      if (f.type !== "meshImport" || !missing.has(f.id) || !this.files.has(f.checksum)) continue;
      const key = keyOf(f.checksum, f.format);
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

  private learn(message: MeshFacts): MeshFacts {
    const { checksum, format, triangleCount, vertexCount, bbox, closed } = message;
    const facts: MeshFacts = { checksum, format, triangleCount, vertexCount, bbox, closed };
    this.known.set(keyOf(checksum, format), facts);
    return facts;
  }
}

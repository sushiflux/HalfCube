// Inserts a project file that was read into the open document, as one undo step: the plan is made (insert-project.ts), the engine builds the result once as a
// preview, and only a document it accepts is committed. The engine's check knows more than the document's own (the elements of two sketches with the same id,
// for one); without asking it first, a file made by hand could leave the open document in a state that cannot be built any more. What the preview built stays in
// the engine's cache, so the commit after it costs nothing. A step of the file that fails on its own is no reason to refuse: it came so from the file.
import { isCancelled, isCommandError } from "../engine/errors.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { DocumentStore } from "../document/store.ts";
import type { ModelMeshes } from "../model/meshes.ts";
import type { ModelSync } from "../model/model-sync.ts";
import { planInsertProject, type InsertFacts, type InsertPlace, type InsertRefusal } from "./insert-project.ts";

/** A project file as the engine read it, its document ready to be inserted (projectToInsert). */
export interface ReadProject {
  doc: HalfCubeDocument;
  /** The mesh and shape files its steps name. */
  files: readonly { checksum: string; bytes: Uint8Array }[];
}

export interface InsertTarget {
  document: DocumentStore;
  meshes: ModelMeshes;
  sync: Pick<ModelSync, "setPreview" | "clearPreview" | "refusalFor">;
}

export type InsertOutcome =
  | { kind: "done"; component: string; facts: InsertFacts }
  | { kind: "refused"; refusal: InsertRefusal }
  /** The engine did not get to an answer (it is not running, it crashed, it stopped on this document before). Nothing was changed. */
  | { kind: "failed"; error: Error }
  | { kind: "cancelled" };

/** Another change of the document can come between the preview and the commit (a command of another program); the plan is then made anew, this often at most. */
export const ATTEMPTS = 3;

/** What the engine said to a planned document it did not build: the plan is refused, or there is no answer. */
export function notBuilt(error: Error): { kind: "refused"; refusal: InsertRefusal } | { kind: "failed"; error: Error } | { kind: "cancelled" } {
  if (isCancelled(error)) return { kind: "cancelled" };
  if (isCommandError(error) && (error.code === "bad_document" || error.code === "limit_exceeded")) {
    return error.limit && error.code === "limit_exceeded" ? { kind: "refused", refusal: { reason: "limit", limit: error.limit } } : { kind: "refused", refusal: { reason: "invalid", problems: [error.message] } };
  }
  return { kind: "failed", error };
}

/** The mesh and shape files of what comes in, kept while the document does not name them yet. */
export class HeldFiles {
  private readonly sizes: ReadonlyMap<string, number>;
  private readonly releases: (() => void)[] = [];
  private readonly meshes: ModelMeshes;
  private readonly files: ReadProject["files"];

  constructor(meshes: ModelMeshes, files: ReadProject["files"]) {
    this.meshes = meshes;
    this.files = files;
    this.sizes = new Map(files.map((f) => [f.checksum, f.bytes.byteLength]));
  }

  /** The size of a file by its checksum, for the plan (InsertOptions.fileBytes). */
  sizeOf = (checksum: string): number | undefined => this.sizes.get(checksum) ?? this.meshes.bytesOf(checksum)?.byteLength;

  /** The engine asks for the files with the first state that names them. */
  hold(): void {
    if (this.releases.length > 0) return;
    for (const file of this.files) {
      this.releases.push(this.meshes.hold(file.checksum));
      if (this.meshes.bytesOf(file.checksum) === undefined) this.meshes.add(file.checksum, file.bytes);
    }
  }

  release(): void {
    for (const release of this.releases.splice(0)) release();
  }
}

/**
 * Makes a plan, lets the engine build it as a preview and commits it as one undo step. `plan` makes it for the document as it is, once more when the document changed
 * meanwhile. Nothing is changed unless the outcome is "done".
 */
export async function commitBuilt<P extends { doc: HalfCubeDocument }, R>(
  { document: store, meshes, sync }: InsertTarget,
  files: ReadProject["files"],
  plan: (before: HalfCubeDocument, sizeOf: (checksum: string) => number | undefined) => ({ ok: true } & P) | { ok: false; refusal: R },
): Promise<{ kind: "done"; plan: P } | { kind: "refused"; refusal: R | InsertRefusal } | { kind: "failed"; error: Error } | { kind: "cancelled" }> {
  const held = new HeldFiles(meshes, files);
  let previewed = false;
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const before = store.getSnapshot();
      const planned = plan(before, held.sizeOf);
      if (!planned.ok) return { kind: "refused", refusal: planned.refusal };
      const stopped = sync.refusalFor(planned.doc);
      if (stopped) return { kind: "failed", error: stopped };
      held.hold();
      previewed = true;
      const built = await sync.setPreview({ build: () => planned.doc, features: [] });
      if (built.kind === "failed") return notBuilt(built.error);
      if (built.kind === "superseded" || store.getSnapshot() !== before) continue;
      store.commit(planned.doc);
      return { kind: "done", plan: planned };
    }
    return { kind: "cancelled" };
  } finally {
    if (previewed) void sync.clearPreview();
    held.release();
  }
}

/** Inserts the project; the document is only changed when the outcome is "done". */
export async function insertProject(target: InsertTarget, project: ReadProject, place: InsertPlace): Promise<InsertOutcome> {
  const { document: store } = target;
  const outcome = await commitBuilt(target, project.files, (before, fileBytes) => planInsertProject(before, project.doc, { ...place, nextId: store.nextIdValue, nextParameter: store.nextParameterValue, fileBytes }));
  return outcome.kind === "done" ? { kind: "done", component: outcome.plan.component, facts: outcome.plan.facts } : outcome;
}

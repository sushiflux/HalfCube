// A mesh file on its way into the document: chosen by the user, read by the engine, checked against what a document can hold. No React.
import type { FileError, MeshOpenResult } from "../../files/types.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { MAX_DOCUMENT_MESH_BYTES, type MeshFacts, type ModelMeshes } from "../../model/meshes.ts";

/** Lets the user choose a file (the native dialog of the main process). */
export type ChooseMeshFile = () => Promise<MeshOpenResult>;

/** Why a chosen file did not come into the document. `name` is the name of the file. */
export type MeshFileFailure =
  /** The main process could not read it. */
  | { kind: "bridge"; name: string; error: FileError }
  /** The engine says what is wrong with it (mesh_unreadable, limit_exceeded), or did not answer. */
  | { kind: "engine"; name: string; error: Error }
  /** The file has no bytes. */
  | { kind: "empty"; name: string }
  /** Together with the mesh files the document already has it would not fit into a project file. */
  | { kind: "documentBytes"; name: string; bytes: number; allowed: number };

export interface ReadMeshFile {
  name: string;
  facts: MeshFacts;
  /** Lets go of the file; the document keeps it once a step names it. */
  release: () => void;
}

export type MeshFileResult = { kind: "read"; file: ReadMeshFile } | { kind: "cancelled" } | { kind: "failed"; failure: MeshFileFailure };

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/**
 * What the mesh files of the document take together with the file `checksum`, when that is more than a project file can hold; null when it fits. `replaced` is
 * the step whose file it replaces (its size does not count); a file the document has already counts once.
 */
export function tooManyMeshBytes(meshes: Pick<ModelMeshes, "bytesIn" | "bytesOf">, doc: Pick<HalfCubeDocument, "timeline">, checksum: string, replaced?: string): number | null {
  const others = meshes.bytesIn(doc, replaced);
  let total = others.has(checksum) ? 0 : (meshes.bytesOf(checksum)?.byteLength ?? 0);
  for (const bytes of others.values()) total += bytes;
  return total > MAX_DOCUMENT_MESH_BYTES ? total : null;
}

/**
 * Asks for a file and reads it. `replaced` is the step whose file the new one replaces (its size does not count). Never throws. A file that was read is held
 * (ModelMeshes.hold) until `release` is called.
 */
export async function chooseAndRead(choose: ChooseMeshFile, meshes: ModelMeshes, doc: () => Pick<HalfCubeDocument, "timeline">, replaced?: string): Promise<MeshFileResult> {
  let chosen: MeshOpenResult;
  try {
    chosen = await choose();
  } catch (error) {
    return { kind: "failed", failure: { kind: "engine", name: "", error: asError(error) } };
  }
  if (chosen.kind === "cancelled") return chosen;
  if (chosen.kind === "error") return { kind: "failed", failure: { kind: "bridge", name: baseName(chosen.error.path), error: chosen.error } };
  const { displayName: name, format, bytes } = chosen;
  const failed = (failure: MeshFileFailure): MeshFileResult => ({ kind: "failed", failure });
  if (bytes.byteLength === 0) return failed({ kind: "empty", name });
  return meshes.read(format, bytes).then(
    (facts) => {
      const release = meshes.hold(facts.checksum);
      const total = tooManyMeshBytes(meshes, doc(), facts.checksum, replaced);
      if (total !== null) {
        release();
        return failed({ kind: "documentBytes", name, bytes: total, allowed: MAX_DOCUMENT_MESH_BYTES });
      }
      return { kind: "read", file: { name, facts, release } };
    },
    (error: unknown) => failed({ kind: "engine", name, error: asError(error) }),
  );
}

/** The last part of a path of either system. */
const baseName = (path: string): string => path.split(/[\\/]/).at(-1) ?? "";

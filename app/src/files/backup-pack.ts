// Packs the open document for its automatic backup. Unlike a save it must not depend on what the engine is doing and not fail over one lost file:
// - A document that is not large is packed by the page itself (plain-pack.ts), so its backup is made in time also while the engine computes or is restarted.
//   A large one (mesh files) is packed by the engine, which compresses it without stopping the window.
// - A mesh file the page does not have is first looked for in the last backup and in the project file. Until that is settled no backup is written: it would
//   replace the one backup that may still hold the file. Only a file that is in neither is left out, with a stand-in (mesh-placeholder.ts).
import type { HalfCubeDocument } from "../document/types.ts";
import { meshesNamedBy } from "../model/meshes.ts";
import { withPlaceholders } from "./mesh-placeholder.ts";
import type { MeshFileSource } from "./pack.ts";
import { packPlain } from "./plain-pack.ts";

/** The mesh files of the document are still being looked for: the backup has to wait a moment. */
export class MeshFilesPending extends Error {
  constructor() {
    super("The mesh files of the document are still being looked for.");
    this.name = "MeshFilesPending";
  }
}

export interface BackupPackerOptions {
  /** Packs through the engine (packDocument). */
  packLarge: (doc: HalfCubeDocument, meshFile: MeshFileSource) => Promise<Uint8Array>;
  meshFile: MeshFileSource;
  /** Looks for the missing mesh files of the open document (FileFlow.bringBackMeshes). */
  findMeshes: () => Promise<unknown>;
  /** Whether a file was looked for everywhere and is nowhere (FileFlow.isMeshLost). */
  isLost: (checksum: string) => boolean;
  /** The version of the program, for the manifest. */
  version: string;
}

export function createBackupPacker({ packLarge, meshFile, findMeshes, isLost, version }: BackupPackerOptions): (doc: HalfCubeDocument) => Promise<Uint8Array> {
  return async (doc) => {
    const missing = (): string[] => [...new Set(meshesNamedBy(doc).map((m) => m.checksum))].filter((c) => meshFile(c) === undefined);
    if (missing().some((c) => !isLost(c))) await findMeshes();
    const lost = missing();
    if (lost.some((c) => !isLost(c))) throw new MeshFilesPending();
    const { doc: complete, files } = lost.length > 0 ? await withPlaceholders(doc, new Set(lost)) : { doc, files: new Map<string, Uint8Array>() };
    const source: MeshFileSource = (checksum) => files.get(checksum) ?? meshFile(checksum);
    return (await packPlain(complete, version, source)) ?? (await packLarge(complete, source));
  };
}

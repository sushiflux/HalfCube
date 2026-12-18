// The automatic backup of a document whose mesh file is not there any more. A project file without a file its steps name is refused as damaged, so the backup
// gets a file that stands for the missing one: a short text that names the checksum of the original, and the step in the backup names the checksum of that
// text. The container is a sound project file. Reading it turns the step back (withoutPlaceholders), so the restored document is exactly the one that was
// open: the step says that its file is missing, and the file can be found or chosen again. An explicit save never does this; it names the steps and refuses.
import type { HalfCubeDocument } from "../document/types.ts";
import { keepsFile } from "../model/meshes.ts";
import { sha256Hex } from "./plain-pack.ts";

const PREFIX = "This mesh file was not available when the backup was written. SHA-256 of the original: ";
const LENGTH = PREFIX.length + 64;

type MeshFile = { readonly checksum: string; readonly bytes: Uint8Array };

/** The document with every step that names a missing file pointing to the text that stands for it, and those texts by their checksum. */
export async function withPlaceholders(doc: HalfCubeDocument, missing: ReadonlySet<string>): Promise<{ doc: HalfCubeDocument; files: ReadonlyMap<string, Uint8Array> }> {
  const files = new Map<string, Uint8Array>();
  const standIn = new Map<string, string>();
  for (const original of missing) {
    const bytes = new TextEncoder().encode(PREFIX + original);
    const checksum = await sha256Hex(bytes);
    files.set(checksum, bytes);
    standIn.set(original, checksum);
  }
  return { doc: renamed(doc, standIn), files };
}

/** The document and the mesh files of a container that was read: steps that point to a stand-in name their original file again, and the stand-ins are gone. */
export function withoutPlaceholders<M extends MeshFile>(doc: HalfCubeDocument, meshes: readonly M[]): { doc: HalfCubeDocument; meshes: readonly M[] } {
  const original = new Map<string, string>();
  for (const { checksum, bytes } of meshes) {
    if (bytes.byteLength !== LENGTH) continue;
    const text = new TextDecoder().decode(bytes);
    const named = text.slice(PREFIX.length);
    if (text.startsWith(PREFIX) && /^[0-9a-f]{64}$/.test(named)) original.set(checksum, named);
  }
  return original.size === 0 ? { doc, meshes } : { doc: renamed(doc, original), meshes: meshes.filter((m) => !original.has(m.checksum)) };
}

function renamed(doc: HalfCubeDocument, names: ReadonlyMap<string, string>): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (keepsFile(f) && names.has(f.checksum) ? { ...f, checksum: names.get(f.checksum)! } : f)) };
}

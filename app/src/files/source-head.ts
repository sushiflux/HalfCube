// Reads which project and which state a project file holds from nothing but its start. manifest.json is always the first entry of the container and is stored as it is
// (engine/src/file/project_file.cpp), so the first 66 KB say it without reading the rest.
//
// The bytes come from a file anybody may have made. Only exactly the form the program writes is taken, every length is checked before it is used, and nothing of the
// content goes any further than the two fields. A start that lies can cause a wrong hint at most: the whole file is read and checked by the engine before anything
// of it is taken over.
import { HIDDEN_CHARACTERS, isDigest, MAX_LINK_DOCUMENT_ID_CHARS } from "../document/links.ts";
import { DOCUMENT_FORMAT_ID, MAX_MANIFEST_BYTES } from "../engine/generated/protocol.ts";
import { crc32 } from "./plain-pack.ts";

export interface SourceHead {
  /** documentId of the project. */
  document: string;
  /** historyDigest of the state. */
  digest: string;
}

const ENTRY = "manifest.json";
const LOCAL_HEADER = 0x04034b50;
const HEADER_BYTES = 30;
/** Bits that would make the header say something else than it seems: encrypted, sizes that stand behind the content, a masked header. */
const REFUSED_FLAGS = 0x0001 | 0x0008 | 0x2000;

/** What the start of a project file says, or null when it is not the start of one. Never throws. */
export function readSourceHead(head: Uint8Array): SourceHead | null {
  if (head.byteLength < HEADER_BYTES) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (view.getUint32(0, true) !== LOCAL_HEADER || (view.getUint16(6, true) & REFUSED_FLAGS) !== 0 || view.getUint16(8, true) !== 0) return null;
  const size = view.getUint32(18, true);
  if (size === 0 || size > MAX_MANIFEST_BYTES || view.getUint32(22, true) !== size || view.getUint16(26, true) !== ENTRY.length) return null;
  const start = HEADER_BYTES + ENTRY.length + view.getUint16(28, true);
  if (start + size > head.byteLength) return null;
  for (let i = 0; i < ENTRY.length; i++) if (head[HEADER_BYTES + i] !== ENTRY.charCodeAt(i)) return null;
  const content = head.subarray(start, start + size);
  if (crc32(content) !== view.getUint32(14, true)) return null;
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(content));
  } catch {
    return null;
  }
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) return null;
  const { format, documentId, historyDigest } = manifest as Record<string, unknown>;
  if (format !== DOCUMENT_FORMAT_ID || typeof documentId !== "string" || typeof historyDigest !== "string") return null;
  if (documentId === "" || documentId.length > 2 * MAX_LINK_DOCUMENT_ID_CHARS || HIDDEN_CHARACTERS.test(documentId) || !isDigest(historyDigest)) return null;
  return { document: documentId, digest: historyDigest };
}

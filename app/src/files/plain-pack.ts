// Writes the container of a .hcube file without the engine, for the automatic backup of a document that is not large: the engine works off its commands one by
// one, so a backup it packs would wait for a long computation, and there would be none at all while the engine is restarted. The container is the one
// the engine writes (engine/src/file/project_file.cpp: manifest.json, history.json, the mesh files, shape files and pictures of surfaces), only not compressed, and it reads it like its own.
// A project the user saves is always packed and checked by the engine.
import { branding } from "../branding.ts";
import { withCurrentFormat } from "../document/create.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { serializeDocument } from "../document/validate.ts";
import { DOCUMENT_FORMAT_ID, HISTORY_DIGEST_CONTEXT } from "../engine/generated/protocol.ts";
import { meshesNamedBy, type KeptFormat } from "../model/meshes.ts";
import { MeshFileMissing, type MeshFileSource } from "./pack.ts";

/** The largest document that is packed here (history and mesh files together): its checksums take the page a few hundredths of a second. */
export const MAX_PLAIN_BYTES = 8 * 1024 * 1024;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The SHA-256 checksum as 64 lowercase hex characters. */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The digest of the text of a history: it covers the context, one zero byte and the text (engine/src/file/checksum.hpp). */
export function historyDigestOf(history: Uint8Array): Promise<string> {
  const context = new TextEncoder().encode(HISTORY_DIGEST_CONTEXT);
  const digested = new Uint8Array(context.length + 1 + history.length);
  digested.set(context);
  digested.set(history, context.length + 1);
  return sha256Hex(digested);
}

const VERSION = 20;
const FIXED_DATE = (1 << 5) | 1; // 1980-01-01: the same document gives the same bytes

/** A ZIP container with every entry stored as it is. The names are plain ASCII. */
export function storedZip(entries: readonly { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const all = entries.map((e) => ({ ...e, nameBytes: new TextEncoder().encode(e.name), crc: crc32(e.data) }));
  const size = all.reduce((n, e) => n + 30 + 46 + 2 * e.nameBytes.length + e.data.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  const put = (...fields: [bytes: 2 | 4, value: number][]): void => {
    for (const [bytes, value] of fields) {
      if (bytes === 2) view.setUint16(at, value, true);
      else view.setUint32(at, value, true);
      at += bytes;
    }
  };
  const putBytes = (bytes: Uint8Array): void => {
    out.set(bytes, at);
    at += bytes.length;
  };
  // What the local header and the directory record share: needed version, flags, method (stored), time, date, checksum, sizes, length of the name, no extra field.
  const common = (e: (typeof all)[number]): [2 | 4, number][] => [[2, VERSION], [2, 0], [2, 0], [2, 0], [2, FIXED_DATE], [4, e.crc], [4, e.data.length], [4, e.data.length], [2, e.nameBytes.length], [2, 0]];
  const offsets: number[] = [];
  for (const e of all) {
    offsets.push(at);
    put([4, 0x04034b50], ...common(e));
    putBytes(e.nameBytes);
    putBytes(e.data);
  }
  const directory = at;
  all.forEach((e, i) => {
    // After the shared fields: no comment, first disk, no attributes, the place of the local header.
    put([4, 0x02014b50], [2, VERSION], ...common(e), [2, 0], [2, 0], [2, 0], [4, 0], [4, offsets[i]!]);
    putBytes(e.nameBytes);
  });
  const directorySize = at - directory;
  put([4, 0x06054b50], [2, 0], [2, 0], [2, all.length], [2, all.length], [4, directorySize], [4, directory], [2, 0]);
  return out;
}

/** The name under which the reader looks for a file (meshEntry, shapeEntry, textureEntry and surroundingsEntry in project_file.cpp). */
function entryOf(checksum: string, format: KeptFormat): string {
  if (format === "brep") return `shapes/${checksum}.brep`;
  if (format === "png") return `textures/${checksum}.png`;
  if (format === "hdr") return `surroundings/${checksum}.hdr`;
  return format === "jpeg" ? `textures/${checksum}.jpg` : `meshes/${checksum}.bin`;
}

/**
 * The container of the document, or null when it is too large for the page (MAX_PLAIN_BYTES). The document is read before the first await. Throws
 * MeshFileMissing like packDocument when a mesh file is not there. `writtenBy` is the version of the program.
 */
export async function packPlain(doc: HalfCubeDocument, writtenBy: string, meshFile: MeshFileSource = () => undefined): Promise<Uint8Array<ArrayBuffer> | null> {
  const written = withCurrentFormat(doc);
  const history = new TextEncoder().encode(serializeDocument(written));
  // Each entry once. A file that is a mesh and a picture at the same time (a binary STL file may start with anything) has two, as the reader asks for both.
  const entries = new Map(meshesNamedBy(doc).map(({ checksum, format }) => [entryOf(checksum, format), checksum]));
  const meshes = Array.from(entries, ([name, checksum]) => ({ checksum, name, data: meshFile(checksum) }));
  const missing = new Set(meshes.filter((m) => m.data === undefined).map((m) => m.checksum));
  if (missing.size > 0) throw MeshFileMissing.of(doc, missing);
  if (history.length + meshes.reduce((n, m) => n + m.data!.length, 0) > MAX_PLAIN_BYTES) return null;

  const manifest = {
    format: DOCUMENT_FORMAT_ID,
    formatVersion: written.format,
    generator: { name: branding.name, version: writtenBy },
    documentId: doc.documentId,
    historyDigest: await historyDigestOf(history),
  };
  return storedZip([
    { name: "manifest.json", data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`) },
    { name: "history.json", data: history },
    ...meshes.map((m) => ({ name: m.name, data: m.data! })),
  ]);
}

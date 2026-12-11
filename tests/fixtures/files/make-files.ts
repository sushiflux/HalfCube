// Writes the project files of tests/fixtures/files, one per document format version, that the engine tests
// (engine/tests/unit/project_file_test.cpp) and the app tests (tests/unit/engine/native-files.test.ts) open:
//
//   format-1-box.hcube          format 1, the version of the first Nightly: a sketch on an origin plane and its extrusion.
//   format-2-face-sketch.hcube  format 2: the same box with a sketch on its top face (BodyFacePlaneRef) extruded onto it,
//                               packed by an engine that writes format 2 (document.pack), so it is a file as that engine wrote it.
//   format-4-newer.hcube        format 4, a version no program reads yet, with a field nobody knows: must be refused as newer.
//
//   node tests/fixtures/files/make-files.ts [path to a halfcube-engine.exe that writes format 2]
//
// Formats 1 and 4 are laid out here (stored manifest.json, deflated history.json, as the engine writes them). Format 2 needs
// an engine whose helloResult.documentFormat is 2; with any other engine that file is left as it is. The files are kept in
// the repository: they stand for what older versions wrote and must open in every later one.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { EngineClient } from "../../../app/src/engine/client.ts";
import { DOCUMENT_FORMAT_ID, HISTORY_DIGEST_CONTEXT, PAYLOAD_ALIGNMENT } from "../../../app/src/engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { document, faceDisc, faceSketchDocument, rectangle } from "../engine/cases.ts";

const dir = join(repoRoot, "tests", "fixtures", "files");
mkdirSync(dir, { recursive: true });

/** A plain ZIP container: sizes in the headers, no data descriptors, a fixed date, so the same input gives the same bytes. */
function zip(entries: { name: string; data: Buffer; deflate: boolean }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const packed = e.deflate ? deflateRawSync(e.data) : e.data;
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, packed);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(e.deflate ? 8 : 0, 10);
    head.writeUInt16LE(0x21, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(e.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** A project file with this history text and format version, written by the named program version. */
function projectFile(history: string, formatVersion: number, documentId: string, writtenBy: string): Buffer {
  const digest = createHash("sha256")
    .update(Buffer.concat([Buffer.from(HISTORY_DIGEST_CONTEXT, "ascii"), Buffer.from([0]), Buffer.from(history, "utf8")]))
    .digest("hex");
  const manifest = { format: DOCUMENT_FORMAT_ID, formatVersion, generator: { name: "HalfCube", version: writtenBy }, documentId, historyDigest: digest };
  return zip([
    { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8"), deflate: false },
    { name: "history.json", data: Buffer.from(history, "utf8"), deflate: true },
  ]);
}

const write = (name: string, bytes: Uint8Array): void => {
  writeFileSync(join(dir, name), bytes);
  console.log(`wrote ${name} (${bytes.byteLength} bytes)`);
};

// Format 1: what the first Nightly could store (sketches on origin planes only).
const box: HalfCubeDocument = { ...document(rectangle(3)), documentId: "fixture-format-1" };
write("format-1-box.hcube", projectFile(JSON.stringify(box), 1, box.documentId, "v2026.11.13.1.8"));

// Format 4: newer than every program so far, with a field of that future version.
const newer = { ...document(rectangle(3)), format: 4, documentId: "fixture-format-4", somethingOfFormat4: { kind: "unknown" } };
write("format-4-newer.hcube", projectFile(JSON.stringify(newer), 4, newer.documentId, "v2099.1.1"));

// Format 2: packed by an engine that writes format 2.
const exe = process.argv[2] ?? join(repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");
if (!existsSync(exe)) {
  console.log(`format-2-face-sketch.hcube left as it is: no engine at ${exe}`);
} else {
  const client = new EngineClient({ clientName: "fixture-files", createTransport: () => new NativeTransport({ exe }) });
  const hello = await client.start();
  try {
    if (hello.documentFormat !== 2) {
      console.log(`format-2-face-sketch.hcube left as it is: this engine writes format ${hello.documentFormat}, not 2`);
    } else {
      const doc: HalfCubeDocument = { ...faceSketchDocument(faceDisc(), { region: "c5" }), format: 2, documentId: "fixture-format-2" };
      const history = new TextEncoder().encode(JSON.stringify(doc));
      const payload = new Uint8Array(Math.ceil(history.byteLength / PAYLOAD_ALIGNMENT) * PAYLOAD_ALIGNMENT);
      payload.set(history);
      const reply = await client.request({ type: "document.pack", history: { offset: 0, byteLength: history.byteLength } }, { payload: payload.buffer }).reply;
      const { offset, byteLength } = reply.message.file;
      write("format-2-face-sketch.hcube", new Uint8Array(reply.payload!, offset, byteLength));
      console.log(`  packed by ${hello.engine.versionFull}`);
    }
  } finally {
    await client.stop();
  }
}

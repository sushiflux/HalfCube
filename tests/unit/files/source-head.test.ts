// The start of a project file as the page reads it (files/source-head.ts): the project and the state of a real file, and nothing from a start that is in any way different.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOCUMENT_FORMAT_ID, MAX_MANIFEST_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import { crc32, packPlain } from "../../../app/src/files/plain-pack.ts";
import { readSourceHead } from "../../../app/src/files/source-head.ts";
import { partFile } from "../../fixtures/links/linked-document.ts";

const DIGEST = "c".repeat(64);
const good = { format: DOCUMENT_FORMAT_ID, formatVersion: 4, documentId: "doc-1", historyDigest: DIGEST };

interface Fields {
  signature: number;
  flags: number;
  method: number;
  crc: number;
  packed: number;
  size: number;
  name: string;
  nameLength: number;
  extra: number;
}
/** A first entry with this content; any field of its header can lie. */
function start(content: string | Uint8Array, lie: Partial<Fields> = {}): Uint8Array {
  const data = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const name = new TextEncoder().encode(lie.name ?? "manifest.json");
  const extra = lie.extra ?? 0;
  const out = new Uint8Array(30 + name.length + extra + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, lie.signature ?? 0x04034b50, true);
  view.setUint16(6, lie.flags ?? 0, true);
  view.setUint16(8, lie.method ?? 0, true);
  view.setUint32(14, lie.crc ?? crc32(data), true);
  view.setUint32(18, lie.packed ?? data.length, true);
  view.setUint32(22, lie.size ?? data.length, true);
  view.setUint16(26, lie.nameLength ?? name.length, true);
  view.setUint16(28, extra, true);
  out.set(name, 30);
  out.set(data, 30 + name.length + extra);
  return out;
}
const json = (change: object = {}): string => JSON.stringify({ ...good, ...change });

describe("the start of a project file", () => {
  it("says the project and the state of a file the engine wrote, also when only the start is there and the bytes lie inside others", () => {
    const file = readFileSync("website/assets/parts/barhocker.hcube");
    const whole = readSourceHead(file)!;
    expect(whole.document).not.toBe("");
    expect(whole.digest).toMatch(/^[0-9a-f]{64}$/);
    const around = new Uint8Array(3000);
    around.set(file.subarray(0, 2000), 777);
    expect(readSourceHead(around.subarray(777, 2777))).toEqual(whole);
  });

  it("and of one the page wrote", async () => {
    const doc = partFile();
    expect(readSourceHead((await packPlain(doc, "test"))!)).toMatchObject({ document: doc.documentId });
    expect(readSourceHead(start(json(), { extra: 12 }))).toEqual({ document: "doc-1", digest: DIGEST });
  });

  it.each<[string, Uint8Array]>([
    ["nothing", new Uint8Array()],
    ["less than a header", start(json()).subarray(0, 29)],
    ["another signature", start(json(), { signature: 0x06054b50 })],
    ["a packed entry", start(json(), { method: 8 })],
    ["an encrypted entry", start(json(), { flags: 1 })],
    ["sizes behind the content", start(json(), { flags: 8 })],
    ["two different sizes", start(json(), { size: 5 })],
    ["no content", start("")],
    ["more than is there", start(json(), { packed: 60_000, size: 60_000 })],
    ["the size of a 64-bit container", start(json(), { packed: 0xffffffff, size: 0xffffffff })],
    ["a longer manifest than there can be", start(json({ more: "x".repeat(MAX_MANIFEST_BYTES) }))],
    ["another first entry", start(json(), { name: "history1.json" })],
    ["another first entry of another length", start(json(), { name: "a/manifest.json" })],
    ["a name that reaches behind the end", start(json(), { nameLength: 0xffff })],
    ["a wrong checksum", start(json(), { crc: 1 })],
    ["no text", start(new Uint8Array([0xff, 0xfe, 0x7b, 0x7d]))],
    ["no JSON", start("{")],
    ["deeply nested JSON", start("[".repeat(60_000))],
    ["a list", start("[]")],
    ["null", start("null")],
    ["another format", start(json({ format: "zip" }))],
    ["no project id", start(json({ documentId: undefined }))],
    ["an empty project id", start(json({ documentId: "" }))],
    ["an endless project id", start(json({ documentId: "x".repeat(5000) }))],
    ["a project id that turns the direction of writing", start(json({ documentId: "doc\u202e1" }))],
    ["a digest in capitals", start(json({ historyDigest: "C".repeat(64) }))],
    ["a digest that is a number", start(json({ historyDigest: 7 }))],
  ])("takes nothing from %s", (_what, bytes) => {
    expect(readSourceHead(bytes)).toBeNull();
  });

  it("never throws and never makes something up, whatever byte is changed", () => {
    const bytes = start(json());
    for (let i = 0; i < bytes.length; i++) {
      for (const value of [0, 0xff, bytes[i]! ^ 1]) {
        const broken = bytes.slice();
        broken[i] = value;
        const read = readSourceHead(broken) ?? { document: "doc-1", digest: DIGEST };
        expect(read).toEqual({ document: "doc-1", digest: DIGEST });
      }
      expect(readSourceHead(bytes.subarray(0, i))).toBeNull();
    }
  });
});

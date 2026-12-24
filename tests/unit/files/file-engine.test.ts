// Reading and writing a .hcube file: a document of an older format version carries the current one when it is opened and when it
// is packed, so it is always saved with it (the engine packs only the current version) and a program that reads only the older
// version refuses the saved file as written by a newer version.
import { describe, expect, it } from "vitest";
import { DOCUMENT_FORMAT, DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_PLAIN } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

/** A file engine whose unpack answers this history, as the engine does after its container checks. */
function engineFor(history: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(history));
  const client = {
    hello: { documentFormat: DOCUMENT_FORMAT },
    request: () => ({ id: 1, reply: Promise.resolve({ message: { history: { offset: 0, byteLength: bytes.byteLength } }, payload: bytes.buffer }) }),
  };
  return createFileEngine(() => client as never);
}

describe("opening a document of an older format version", () => {
  it.each([1, 2])("gives a document of format %i the current format; everything else stays as it was", async (format) => {
    expect(DOCUMENT_FORMAT_PLAIN).toBe(4);
    const old: HalfCubeDocument = { ...document(rectangle(3)), format };
    const { doc } = await engineFor(old).unpack(new Uint8Array([1]));
    expect(doc.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect({ ...doc, format }).toEqual(old);
  });

  it("leaves a document of the current format untouched", async () => {
    const current: HalfCubeDocument = { ...document(rectangle(3)), format: DOCUMENT_FORMAT_PLAIN };
    const { doc } = await engineFor(current).unpack(new Uint8Array([1]));
    expect(doc).toEqual(current);
  });
});

describe("a file with occurrences", () => {
  const placed: HalfCubeDocument = {
    ...document(rectangle(3)),
    format: DOCUMENT_FORMAT_OCCURRENCES,
    components: [...document(rectangle(3)).components, { id: "h50", name: "Halter", bodies: [] }],
    occurrences: [{ id: "i51", component: "h50", in: "root" }],
  };

  it("opens unchanged, and one whose list is empty opens as a document without any", async () => {
    expect((await engineFor(placed).unpack(new Uint8Array([1]))).doc).toEqual(placed);
    const { occurrences: _none, ...rest } = placed;
    expect((await engineFor({ ...placed, occurrences: [] }).unpack(new Uint8Array([1]))).doc).toEqual({ ...rest, format: DOCUMENT_FORMAT_PLAIN });
  });
});

describe("the mesh files of an opened document", () => {
  const answer = (meshes: unknown) => {
    const history = new TextEncoder().encode(JSON.stringify(document(rectangle(3))));
    const payload = new Uint8Array(history.byteLength + 5);
    payload.set(history);
    payload.set([1, 2, 3, 4, 5], history.byteLength);
    const client = {
      hello: { documentFormat: DOCUMENT_FORMAT },
      request: () => ({ id: 1, reply: Promise.resolve({ message: { history: { offset: 0, byteLength: history.byteLength }, meshes }, payload: payload.buffer }) }),
    };
    return { engine: createFileEngine(() => client as never), at: history.byteLength };
  };

  it("come as copies of their own, so the answer is not kept", async () => {
    const { at } = answer([]);
    const { meshes } = await answer([{ checksum: "a", data: { offset: at, byteLength: 2 } }, { checksum: "b", data: { offset: at + 2, byteLength: 3 } }]).engine.unpack(new Uint8Array([1]));
    expect(meshes?.map((m) => [m.checksum, [...m.bytes], m.bytes.buffer.byteLength])).toEqual([["a", [1, 2], 2], ["b", [3, 4, 5], 3]]);
  });

  it("a place outside the answer is refused", async () => {
    const { at } = answer([]);
    await expect(answer([{ checksum: "a", data: { offset: at, byteLength: 6 } }]).engine.unpack(new Uint8Array([1]))).rejects.toThrow("outside");
  });
});

describe("packing a document of an older format version", () => {
  it("sends the history with the current format, so the engine (which packs only the current version) accepts it", async () => {
    const sent: string[] = [];
    const client = {
      hello: { documentFormat: DOCUMENT_FORMAT },
      request: (message: { type: string; history: { offset: number; byteLength: number } }, options: { payload: ArrayBuffer }) => {
        if (message.type === "document.unpack") return { id: 2, reply: Promise.resolve({ message: { historyDigest: "d" }, payload: null }) };
        sent.push(new TextDecoder().decode(new Uint8Array(options.payload, message.history.offset, message.history.byteLength)));
        return { id: 1, reply: Promise.resolve({ message: { file: { offset: 0, byteLength: 1 }, historyDigest: "d" }, payload: new Uint8Array([7]).buffer }) };
      },
    };
    const old: HalfCubeDocument = { ...document(rectangle(3)), format: 1 };
    await createFileEngine(() => client as never).pack(old);
    expect(sent).toHaveLength(1);
    const history = JSON.parse(sent[0]!) as HalfCubeDocument;
    expect(history.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect({ ...history, format: 1 }).toEqual(JSON.parse(JSON.stringify(old)));
    expect(old.format).toBe(1);
  });
});

describe("reading a packed file back before it is handed out", () => {
  const engine = (readBack: () => Promise<unknown>) => {
    const asked: string[] = [];
    const client = {
      hello: { documentFormat: DOCUMENT_FORMAT },
      request: (message: { type: string }, options: { payload: ArrayBuffer }) => {
        asked.push(message.type);
        if (message.type === "document.pack") return { id: 1, reply: Promise.resolve({ message: { file: { offset: 0, byteLength: 3 }, historyDigest: "d" }, payload: new Uint8Array([7, 8, 9]).buffer }) };
        expect([...new Uint8Array(options.payload).slice(0, 3)]).toEqual([7, 8, 9]);
        return { id: 2, reply: readBack() };
      },
    };
    return { files: createFileEngine(() => client as never), asked };
  };

  it("gives the bytes when they read back with the same checksum", async () => {
    const { files, asked } = engine(() => Promise.resolve({ message: { historyDigest: "d" }, payload: null }));
    expect([...(await files.pack(document(rectangle(3))))]).toEqual([7, 8, 9]);
    expect(asked).toEqual(["document.pack", "document.unpack"]);
  });

  it("gives nothing when the program would refuse them, or when they hold another history", async () => {
    await expect(engine(() => Promise.reject(new Error("refused"))).files.pack(document(rectangle(3)))).rejects.toThrow("refused");
    await expect(engine(() => Promise.resolve({ message: { historyDigest: "other" }, payload: null })).files.pack(document(rectangle(3)))).rejects.toThrow("does not read back");
  });
});

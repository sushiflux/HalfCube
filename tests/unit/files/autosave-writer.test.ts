// The page side of an autosave write: packing a document through the engine (document.pack) and handing the bytes to the
// recovery bridge (app/src/files/pack.ts, autosave-writer.ts).
import { describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { MAX_HISTORY_BYTES, MAX_THUMBNAIL_BYTES, PAYLOAD_ALIGNMENT } from "../../../app/src/engine/generated/protocol.ts";
import { createRecoveryWriter, newRecoveryId } from "../../../app/src/files/autosave-writer.ts";
import { HistoryTooLong, MeshFileMissing, packDocument } from "../../../app/src/files/pack.ts";
import type { FileError, RecoveryBridge } from "../../../app/src/files/types.ts";
import { meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";

const doc = createEmptyDocument({ rootName: "Root", documentId: "00000000-0000-4000-8000-000000000001" });

interface Sent {
  command: Record<string, unknown>;
  payload: ArrayBuffer | undefined;
}

/** A stand-in for the engine client that answers document.pack with the given container bytes. */
function fakeClient(container: Uint8Array, answer: { offset?: number; byteLength?: number; payload?: ArrayBuffer | null } = {}) {
  const sent: Sent[] = [];
  const client = {
    request: (command: Record<string, unknown>, options: { payload?: ArrayBuffer } = {}) => {
      sent.push({ command, payload: options.payload });
      const payload = answer.payload === undefined ? container.slice().buffer : answer.payload;
      return {
        id: 1,
        reply: Promise.resolve({
          message: { type: "documentPackResult", replyTo: 1, file: { offset: answer.offset ?? 0, byteLength: answer.byteLength ?? container.byteLength }, formatVersion: 1, historyDigest: "0".repeat(64) },
          payload,
        }),
      };
    },
  };
  return { client: client as never, sent };
}

describe("packDocument", () => {
  it("sends the canonical history text as the payload and returns the container from the answer", async () => {
    const { client, sent } = fakeClient(new Uint8Array([9, 8, 7]));
    const { bytes } = await packDocument(client, doc);
    expect([...bytes]).toEqual([9, 8, 7]);
    const text = serializeDocument(doc);
    const length = new TextEncoder().encode(text).byteLength;
    expect(sent[0]?.command).toEqual({ type: "document.pack", history: { offset: 0, byteLength: length } });
    expect(new TextDecoder().decode(new Uint8Array(sent[0]?.payload ?? new ArrayBuffer(0)))).toBe(text);
  });

  it("puts an optional thumbnail at the next aligned offset", async () => {
    const { client, sent } = fakeClient(new Uint8Array([1]));
    const png = new Uint8Array([137, 80, 78, 71]);
    await packDocument(client, doc, png);
    const history = sent[0]?.command.history as { byteLength: number };
    const thumbnail = sent[0]?.command.thumbnail as { offset: number; byteLength: number };
    expect(thumbnail.offset % PAYLOAD_ALIGNMENT).toBe(0);
    expect(thumbnail.offset).toBeGreaterThanOrEqual(history.byteLength);
    expect(thumbnail.offset - history.byteLength).toBeLessThan(PAYLOAD_ALIGNMENT);
    expect([...new Uint8Array(sent[0]?.payload ?? new ArrayBuffer(0)).slice(thumbnail.offset)]).toEqual([...png]);
  });

  it("sends the mesh files the document names along, each once, at aligned places", async () => {
    const { client, sent } = fakeClient(new Uint8Array([1]));
    const files = new Map([[sum("a"), new Uint8Array([1, 2, 3])], [sum("b"), new Uint8Array([4, 5])], [sum("c"), new Uint8Array([6])]]);
    await packDocument(client, meshDocument([meshStep("f1", sum("b")), meshStep("f2", sum("a")), meshStep("f3", sum("b"), { format: "obj" })]), new Uint8Array([9]), (c) => files.get(c));
    const meshes = sent[0]?.command.meshes as { checksum: string; data: { offset: number; byteLength: number } }[];
    expect(meshes.map((m) => m.checksum)).toEqual([sum("b"), sum("a")]);
    for (const m of meshes) {
      expect(m.data.offset % PAYLOAD_ALIGNMENT).toBe(0);
      expect([...new Uint8Array(sent[0]!.payload!, m.data.offset, m.data.byteLength)]).toEqual([...files.get(m.checksum)!]);
    }
  });

  it("a document whose mesh file is not there is not packed, and the steps are named", async () => {
    const { client, sent } = fakeClient(new Uint8Array([1]));
    const error = await packDocument(client, meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("b")), meshStep("f3", sum("a"))]), undefined, (c) => (c === sum("b") ? new Uint8Array([1]) : undefined)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MeshFileMissing);
    expect((error as MeshFileMissing).steps).toEqual(["Netz f1", "Netz f3"]);
    expect(sent).toHaveLength(0);
  });

  it("reads the container at the offset the engine names", async () => {
    const answerPayload = new Uint8Array([0, 0, 0, 0, 5, 6, 7, 8]).buffer;
    const { client } = fakeClient(new Uint8Array(), { offset: 4, byteLength: 3, payload: answerPayload });
    expect([...(await packDocument(client, doc)).bytes]).toEqual([5, 6, 7]);
  });

  it("refuses an answer without a payload or with a range outside it", async () => {
    await expect(packDocument(fakeClient(new Uint8Array([1]), { payload: null }).client, doc)).rejects.toThrow("no valid container");
    await expect(packDocument(fakeClient(new Uint8Array([1]), { byteLength: 99 }).client, doc)).rejects.toThrow("no valid container");
    await expect(packDocument(fakeClient(new Uint8Array([1]), { byteLength: 0 }).client, doc)).rejects.toThrow("no valid container");
  });

  it("refuses a thumbnail over the limit before it asks the engine", async () => {
    const { client, sent } = fakeClient(new Uint8Array([1]));
    await expect(packDocument(client, doc, new Uint8Array(MAX_THUMBNAIL_BYTES + 1))).rejects.toThrow(String(MAX_THUMBNAIL_BYTES + 1));
    expect(sent).toHaveLength(0);
  });

  it("refuses a history over the limit before it asks the engine", async () => {
    const big = { ...doc, components: [{ id: "root", name: "x".repeat(MAX_HISTORY_BYTES), bodies: [] }] };
    const { client, sent } = fakeClient(new Uint8Array([1]));
    const error = await packDocument(client, big).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HistoryTooLong);
    expect((error as HistoryTooLong).message).toContain("at most");
    expect((error as HistoryTooLong).limit).toEqual({ what: "historyBytes", actual: new TextEncoder().encode(serializeDocument(big)).byteLength, allowed: MAX_HISTORY_BYTES });
    expect(sent).toHaveLength(0);
  });

  it("stores the history without indentation, and one of exactly the allowed size is packed", async () => {
    const named = (n: number) => ({ ...doc, components: [{ id: "root", name: "x".repeat(n), bodies: [] }] });
    const rest = new TextEncoder().encode(serializeDocument(named(1))).byteLength - 1;
    const { client, sent } = fakeClient(new Uint8Array([1]));
    await packDocument(client, named(MAX_HISTORY_BYTES - rest));
    expect(sent[0]?.command.history).toEqual({ offset: 0, byteLength: MAX_HISTORY_BYTES });
    expect(serializeDocument(doc)).not.toMatch(/\n|": /);
    await expect(packDocument(client, named(MAX_HISTORY_BYTES - rest + 1))).rejects.toBeInstanceOf(HistoryTooLong);
    expect(sent).toHaveLength(1);
  });
});

describe("createRecoveryWriter", () => {
  const written = { kind: "written", autosavedAt: "2026-11-27T10:00:00.000Z" } as const;
  const failure: FileError = { code: "HC-FILE-020", systemCode: "ENOSPC", systemText: "no space", path: "x" };

  function setup(result: Awaited<ReturnType<RecoveryBridge["write"]>> = written) {
    const recovery = {
      write: vi.fn<RecoveryBridge["write"]>(async () => result),
      discard: vi.fn<RecoveryBridge["discard"]>(async () => ({ kind: "discarded" })),
    };
    let current = doc;
    let token: string | null = null;
    const writer = createRecoveryWriter({
      recovery,
      id: "doc-writer-0001",
      getDocument: () => current,
      getDisplayName: () => "Unbenannt",
      getToken: () => token,
      pack: async (d) => new TextEncoder().encode(d.documentId),
    });
    return { recovery, writer, setDoc: (d: typeof doc) => (current = d), setToken: (t: string | null) => (token = t) };
  }

  it("packs the document and writes it under the document id with the current token", async () => {
    const t = setup();
    t.setToken("a".repeat(32));
    expect(await t.writer.write()).toEqual({ ok: true, bytes: doc.documentId.length });
    expect(t.recovery.write).toHaveBeenCalledWith({ id: "doc-writer-0001", displayName: "Unbenannt", token: "a".repeat(32), bytes: new TextEncoder().encode(doc.documentId) });
  });

  it("takes the document at the call, not after packing: edits during packing belong to the next write", async () => {
    const t = setup();
    const later = { ...doc, documentId: "11111111-1111-4111-8111-111111111111" };
    let current = doc;
    const packed: unknown[] = [];
    let finishPack: () => void = () => undefined;
    const slow = createRecoveryWriter({
      recovery: t.recovery,
      id: "doc-writer-0002",
      getDocument: () => current,
      getDisplayName: () => "x",
      getToken: () => null,
      pack: (d) => {
        packed.push(d);
        return new Promise<Uint8Array>((resolve) => (finishPack = () => resolve(new Uint8Array([1]))));
      },
    });
    const pending = slow.write();
    current = later; // an edit while the engine packs
    finishPack();
    expect(await pending).toEqual({ ok: true, bytes: 1 });
    expect(packed).toEqual([doc]);
  });

  it("passes the main process's error on, complete", async () => {
    const t = setup({ kind: "error", error: failure });
    expect(await t.writer.write()).toEqual({ ok: false, error: failure });
  });

  it("lets a failure of the packing reach the scheduler as a rejection", async () => {
    const t = setup();
    const writer = createRecoveryWriter({
      recovery: t.recovery,
      id: "doc-writer-0003",
      getDocument: () => doc,
      getDisplayName: () => "x",
      getToken: () => null,
      pack: () => Promise.reject(new Error("The engine is not running.")),
    });
    await expect(writer.write()).rejects.toThrow("The engine is not running.");
    expect(t.recovery.write).not.toHaveBeenCalled();
  });

  it("discard deletes the entry and turns an error answer into a rejection with the code", async () => {
    const t = setup();
    await t.writer.discard();
    expect(t.recovery.discard).toHaveBeenCalledWith("doc-writer-0001");
    t.recovery.discard.mockResolvedValueOnce({ kind: "error", error: failure });
    await expect(t.writer.discard()).rejects.toThrow("HC-FILE-020");
  });

  it("makes ids the main process accepts", () => {
    expect(newRecoveryId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newRecoveryId()).not.toBe(newRecoveryId());
  });
});

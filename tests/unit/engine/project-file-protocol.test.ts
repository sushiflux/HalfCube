// The protocol side of the .hcube project file: constants, limits, error codes, the two commands that carry a payload,
// and the client sending that payload. The container code itself is tested with the engine.
import { describe, expect, it } from "vitest";
import { EngineClient } from "../../../app/src/engine/client.ts";
import {
  COMMAND_TYPES,
  DOCUMENT_FORMAT,
  DOCUMENT_FORMAT_ANIMATIONS,
  DOCUMENT_FORMAT_EXPLODE,
  DOCUMENT_FORMAT_JOINTS,
  DOCUMENT_FORMAT_LINKS,
  DOCUMENT_FORMAT_OCCURRENCES,
  DOCUMENT_FORMAT_PLAIN,
  DOCUMENT_FORMAT_RENDER,
  DOCUMENT_FORMAT_SURFACES,
  DOCUMENT_FORMAT_ID,
  ERROR_CODES,
  HISTORY_DIGEST_CONTEXT,
  IMMEDIATE_COMMAND_TYPES,
  MAX_COMPRESSION_RATIO,
  MAX_ENTRY_NAME_BYTES,
  MAX_HISTORY_BYTES,
  MAX_JSON_DEPTH,
  MAX_MANIFEST_BYTES,
  MAX_PAYLOAD_BYTES,
  MAX_PROJECT_ENTRIES,
  MAX_PROJECT_FILE_BYTES,
  MAX_THUMBNAIL_BYTES,
  MAX_THUMBNAIL_PIXELS,
  MAX_UNPACKED_BYTES,
  PAYLOAD_COMMAND_TYPES,
  PROTOCOL_ID,
  REPLY_TYPES,
} from "../../../app/src/engine/generated/protocol.ts";
import { commandProblems, engineMessageProblems } from "./helpers/schema.ts";
import { FakeTransport, healthyEngine } from "./helpers/fake-transport.ts";

const MIB = 1024 * 1024;

describe("project file constants", () => {
  it("the format id and the digest context are 16 lowercase hex characters, distinct from each other and from the protocol id", () => {
    expect(DOCUMENT_FORMAT_ID).toMatch(/^[0-9a-f]{16}$/);
    expect(HISTORY_DIGEST_CONTEXT).toMatch(/^[0-9a-f]{16}$/);
    expect(new Set([DOCUMENT_FORMAT_ID, HISTORY_DIGEST_CONTEXT, PROTOCOL_ID]).size).toBe(3);
  });

  it("the limits for reading project files are the decided ones", () => {
    expect(MAX_PROJECT_FILE_BYTES).toBe(256 * MIB);
    expect(MAX_PROJECT_ENTRIES).toBe(1000);
    expect(MAX_MANIFEST_BYTES).toBe(64 * 1024);
    expect(MAX_HISTORY_BYTES).toBe(12 * MIB);
    expect(MAX_THUMBNAIL_BYTES).toBe(2 * MIB);
    expect(MAX_THUMBNAIL_PIXELS).toBe(1024);
    expect(MAX_UNPACKED_BYTES).toBe(512 * MIB);
    expect(MAX_COMPRESSION_RATIO).toBe(1000);
    expect(MAX_JSON_DEPTH).toBe(64);
    expect(MAX_ENTRY_NAME_BYTES).toBe(255);
  });

  it("a project file fits into one message; format 4 since the tree of components, 5 only with occurrences, 6 only with joints, 7 only with offsets of the exploded view, 8 only with animations, 9 only with linked parts, 10 only with a setup or pictures of rendering, 11 only with pictures, a clear coat or a glow on a surface", () => {
    expect(MAX_PROJECT_FILE_BYTES).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect([DOCUMENT_FORMAT_PLAIN, DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_JOINTS, DOCUMENT_FORMAT_EXPLODE, DOCUMENT_FORMAT_ANIMATIONS, DOCUMENT_FORMAT_LINKS, DOCUMENT_FORMAT_RENDER, DOCUMENT_FORMAT_SURFACES]).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(DOCUMENT_FORMAT).toBe(DOCUMENT_FORMAT_SURFACES);
  });

  it("names the new error codes", () => {
    for (const code of ["not_a_project_file", "damaged_project_file", "newer_format", "refused_structure", "limit_exceeded"]) {
      expect(ERROR_CODES).toContain(code);
    }
  });
});

describe("document.pack and document.unpack", () => {
  it("are payload commands with their own answers; besides them only the readers of outside files and of saved steps take a payload", () => {
    expect([...PAYLOAD_COMMAND_TYPES]).toEqual(["document.pack", "document.unpack", "mesh.load", "model.loadSteps", "cad.read", "shape.load"]);
    expect(REPLY_TYPES["document.pack"]).toBe("documentPackResult");
    expect(REPLY_TYPES["document.unpack"]).toBe("documentUnpackResult");
    for (const type of PAYLOAD_COMMAND_TYPES) {
      expect(COMMAND_TYPES).toContain(type);
      expect(IMMEDIATE_COMMAND_TYPES as readonly string[]).not.toContain(type);
    }
  });

  it("match their schemas: a thumbnail is optional, unknown fields are refused", () => {
    const history = { offset: 0, byteLength: 120 };
    const pack = { type: "document.pack", id: 1, history };
    expect(commandProblems(pack)).toEqual([]);
    expect(commandProblems({ ...pack, thumbnail: { offset: 128, byteLength: 40 } })).toEqual([]);
    expect(commandProblems({ ...pack, extra: 1 })).not.toEqual([]);
    expect(commandProblems({ type: "document.unpack", id: 2, file: { offset: 0, byteLength: 300 } })).toEqual([]);
    expect(commandProblems({ type: "document.unpack", id: 2 })).not.toEqual([]);
  });

  it("the error message can carry the machine-readable limit and the format version of the file", () => {
    const limit = { what: "historyBytes", actual: MAX_HISTORY_BYTES + 1, allowed: MAX_HISTORY_BYTES };
    expect(engineMessageProblems({ type: "error", replyTo: 3, code: "limit_exceeded", message: "m", limit })).toEqual([]);
    expect(engineMessageProblems({ type: "error", replyTo: 3, code: "newer_format", message: "m", fileFormat: 2 })).toEqual([]);
    expect(engineMessageProblems({ type: "error", replyTo: 3, code: "limit_exceeded", message: "m", limit: { ...limit, what: "nonsense" } })).not.toEqual([]);
  });

  it("the client hands the payload of a command to the transport", async () => {
    let transport!: FakeTransport;
    const client = new EngineClient({
      createTransport: () => {
        transport = new FakeTransport();
        transport.autoReply = healthyEngine;
        return transport;
      },
    });
    await client.start();
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    client.request({ type: "document.unpack", file: { offset: 0, byteLength: 4 } }, { payload: bytes });
    const sent = transport.last("document.unpack");
    expect(sent.raw).toMatchObject({ type: "document.unpack", file: { offset: 0, byteLength: 4 } });
    expect(Array.from(new Uint8Array(sent.payload!))).toEqual([1, 2, 3, 4]);
    // A command without a payload sends none.
    client.request({ type: "ping" });
    expect(transport.last("ping").payload).toBeNull();
  });
});

// How the automatic backup is packed: a document that is not large without the engine, a large one through it, and a document with a mesh file that is not there:
// first the file is looked for, then the backup is written with a stand-in, and reading it gives back the very same document.
import { describe, expect, it, vi } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { EngineCommandError, EngineNotRunningError } from "../../../app/src/engine/errors.ts";
import { createBackupPacker, MeshFilesPending } from "../../../app/src/files/backup-pack.ts";
import { withoutPlaceholders, withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { MeshFileMissing, type MeshFileSource } from "../../../app/src/files/pack.ts";
import { MAX_PLAIN_BYTES, packPlain, sha256Hex } from "../../../app/src/files/plain-pack.ts";
import { MESH_SEARCH_TRIES } from "../../../app/src/files/flow.ts";
import type { RecoveryRestoreResult } from "../../../app/src/files/types.ts";
import { meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";
import { opened, rig } from "./flow-helpers.ts";

/** The entries of a stored container, read by the directory at its end. */
function entriesOf(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.byteLength - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const out = new Map<string, Uint8Array>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const size = view.getUint32(at + 24, true);
    const name = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    out.set(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name)), zip.slice(local + 30 + name, local + 30 + name + size));
    at += 46 + name;
  }
  return out;
}
const historyOf = (zip: Uint8Array) => JSON.parse(new TextDecoder().decode(entriesOf(zip).get("history.json"))) as HalfCubeDocument;

function packer(files: Map<string, Uint8Array>, over: { lost?: Set<string>; findMeshes?: () => Promise<unknown> } = {}) {
  const packLarge = vi.fn<(doc: HalfCubeDocument, files: MeshFileSource) => Promise<Uint8Array>>(async () => new Uint8Array([9]));
  const findMeshes = vi.fn<() => Promise<unknown>>(over.findMeshes ?? (async () => undefined));
  const pack = createBackupPacker({ packLarge, meshFile: (c) => files.get(c), findMeshes, isLost: (c) => over.lost?.has(c) ?? false, version: "v1.2.3.4.5" });
  return { pack, packLarge, findMeshes };
}

describe("a file that is a mesh and a picture at the same time", () => {
  it("lies in the backup under both names, because the reader asks for both", async () => {
    const step = meshStep("f1", "a"), bytes = new Uint8Array([1, 2, 3]);
    const appearances: HalfCubeDocument["appearances"] = [{ id: "y1", name: "M", baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom", texture: { color: { checksum: step.checksum, type: "png", width: 1, height: 1, bytes: 3 }, tileWidth: 1, tileHeight: 1, rotation: 0 } }];
    const zip = await packPlain({ ...meshDocument([step]), appearances }, "1", () => bytes);
    expect([...entriesOf(zip!).keys()].slice(2)).toEqual([`meshes/${step.checksum}.bin`, `textures/${step.checksum}.png`]);
  });
});

describe("a document that is not large", () => {
  it("is packed without the engine, with its mesh files", async () => {
    const doc = meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("a"))]);
    const { pack, packLarge, findMeshes } = packer(new Map([[sum("a"), new Uint8Array([1, 2, 3])]]));
    const zip = await pack(doc);
    expect([...entriesOf(zip).keys()]).toEqual(["manifest.json", "history.json", `meshes/${sum("a")}.bin`]);
    expect(historyOf(zip)).toEqual(doc);
    expect([...entriesOf(zip).get(`meshes/${sum("a")}.bin`)!]).toEqual([1, 2, 3]);
    expect(packLarge).not.toHaveBeenCalled();
    expect(findMeshes).not.toHaveBeenCalled();
  });

  it("a larger one goes through the engine", async () => {
    const doc = meshDocument([meshStep("f1", sum("a"))]);
    const files = new Map([[sum("a"), new Uint8Array(MAX_PLAIN_BYTES)]]);
    const { pack, packLarge } = packer(files);
    expect([...(await pack(doc))]).toEqual([9]);
    expect(packLarge.mock.calls[0]![0]).toBe(doc);
    expect(packLarge.mock.calls[0]![1](sum("a"))).toBe(files.get(sum("a")));
  });

  it("packPlain itself refuses a missing mesh file like the engine's way", async () => {
    await expect(packPlain(meshDocument([meshStep("f1", sum("a"))]), "v1")).rejects.toBeInstanceOf(MeshFileMissing);
  });
});

describe("a mesh file that is not there", () => {
  const doc = meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("b"))]);

  it("is looked for first, and nothing is written while that is open: the backup before may be the only place that has it", async () => {
    const { pack, findMeshes } = packer(new Map([[sum("a"), new Uint8Array([1])]]));
    await expect(pack(doc)).rejects.toBeInstanceOf(MeshFilesPending);
    expect(findMeshes).toHaveBeenCalledTimes(1);
  });

  it("is packed as usual when the search brought it", async () => {
    const files = new Map([[sum("a"), new Uint8Array([1])]]);
    const { pack } = packer(files, { findMeshes: async () => files.set(sum("b"), new Uint8Array([2])) });
    expect(historyOf(await pack(doc))).toEqual(doc);
  });

  it("that is nowhere does not stop the backup: the container holds a stand-in of its own checksum, and reading it gives back the same document", async () => {
    const { pack, findMeshes } = packer(new Map([[sum("a"), new Uint8Array([1])]]), { lost: new Set([sum("b")]) });
    const zip = await pack(doc);
    expect(findMeshes).not.toHaveBeenCalled();
    const written = historyOf(zip);
    const standIn = written.timeline[1]!;
    if (standIn.type !== "meshImport") throw new Error("not a mesh step");
    expect(standIn.checksum).not.toBe(sum("b"));
    // Sound for everyone who reads it: every file the history names is there, with the checksum it names.
    const bytes = entriesOf(zip).get(`meshes/${standIn.checksum}.bin`)!;
    expect(await sha256Hex(new Uint8Array(bytes))).toBe(standIn.checksum);
    const read = withoutPlaceholders(written, [{ checksum: sum("a"), bytes: new Uint8Array([1]) }, { checksum: standIn.checksum, bytes }]);
    expect(read.doc).toEqual(doc);
    expect(read.meshes.map((m) => m.checksum)).toEqual([sum("a")]);
  });

  it("reading leaves every real mesh file alone, also one of the same length", async () => {
    const { files } = await withPlaceholders(doc, new Set([sum("b")]));
    const length = [...files.values()][0]!.byteLength;
    const meshes = [{ checksum: sum("b"), bytes: new Uint8Array(length).fill(32) }];
    const read = withoutPlaceholders(doc, meshes);
    expect(read.doc).toBe(doc);
    expect(read.meshes).toBe(meshes);
  });
});

describe("the search for mesh files", () => {
  const A = { checksum: sum("a"), bytes: new Uint8Array([1]) };
  const doc = meshDocument([meshStep("f1", A.checksum)]);
  const identity = { file: { token: "tok-1", displayName: "part.hcube", displayPath: "" }, dirty: true, recoveryId: "rec-old" };
  const restored: RecoveryRestoreResult = { kind: "restored", id: "rec-old", bytes: new Uint8Array([7]), displayName: "part.hcube", original: null, originalGone: false };
  const setup = () => {
    const r = rig({ identity });
    r.store.load(doc);
    return r;
  };

  it("a file that the backup and the project file were read without is lost, and is not looked for again", async () => {
    const r = setup();
    r.bridge.restoreResults.push(restored);
    r.bridge.openResults.push(opened("tok-1", "part.hcube"));
    r.engine.unpacks.push({ doc }, { doc });
    expect(r.flow.isMeshLost(A.checksum)).toBe(false);
    expect(await r.flow.bringBackMeshes()).toBe(false);
    expect(r.flow.isMeshLost(A.checksum)).toBe(true);
    expect(await r.flow.bringBackMeshes()).toBe(false);
    expect(r.bridge.recovery.restore).toHaveBeenCalledTimes(1);
  });

  it("an engine that is not there is no answer, however often it is asked", async () => {
    const r = setup();
    for (let i = 0; i <= MESH_SEARCH_TRIES; i++) {
      r.bridge.restoreResults.push(restored);
      r.engine.unpacks.push(new EngineNotRunningError());
      await r.flow.bringBackMeshes();
    }
    expect(r.flow.isMeshLost(A.checksum)).toBe(false);
  });

  it("a source that cannot be read is tried some times before it counts as empty; one the engine calls damaged counts at once", async () => {
    const r = setup();
    for (let i = 1; i <= MESH_SEARCH_TRIES; i++) {
      expect(r.flow.isMeshLost(A.checksum)).toBe(false);
      r.bridge.restoreResults.push({ kind: "error", error: { code: "HC-FILE-021", systemCode: "EBUSY", systemText: "busy", path: "" } });
      r.bridge.openResults.push(opened("tok-1", "part.hcube"));
      r.engine.unpacks.push({ doc });
      await r.flow.bringBackMeshes();
    }
    expect(r.flow.isMeshLost(A.checksum)).toBe(true);

    const damaged = setup();
    const broken = () => new EngineCommandError({ type: "error", replyTo: 1, code: "damaged_project_file", message: "damaged" }, 1);
    damaged.bridge.restoreResults.push(restored);
    damaged.bridge.openResults.push(opened("tok-1", "part.hcube"));
    damaged.engine.unpacks.push(broken(), broken());
    await damaged.flow.bringBackMeshes();
    expect(damaged.flow.isMeshLost(A.checksum)).toBe(true);
  });

  it("two callers share one search", async () => {
    const r = setup();
    r.bridge.restoreResults.push(restored);
    r.engine.unpacks.push({ doc, meshes: [A] });
    expect(await Promise.all([r.flow.bringBackMeshes(), r.flow.bringBackMeshes()])).toEqual([true, true]);
    expect(r.bridge.recovery.restore).toHaveBeenCalledTimes(1);
  });
});

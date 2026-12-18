// The container the page writes for a backup (files/plain-pack.ts), read by the real engine: the same document and files as from the container the engine writes,
// and one with a stand-in for a lost mesh file is sound. Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { CadImportFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { createBackupPacker } from "../../../app/src/files/backup-pack.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { packPlain, sha256Hex } from "../../../app/src/files/plain-pack.ts";
import { binaryStl, boxTriangles, meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

/** The document with one more step: a body from a STEP file whose shapes have this checksum. */
function withShapeStep(doc: HalfCubeDocument, checksum: string): HalfCubeDocument {
  const step: CadImportFeature = { id: "f90", type: "cadImport", name: "Halter", component: "root", checksum, source: "step", bodies: ["b90"] };
  return {
    ...doc,
    timeline: [...doc.timeline, step],
    components: doc.components.map((c) => ({ ...c, bodies: [...c.bodies, { id: "b90", name: "Halter", createdBy: "f90", visible: true }] })),
  };
}

describeUnless(skipUnlessNativeTesting, "a backup written without the engine", () => {
  let engine: TestEngine;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeTestingExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  it("is read by the engine like its own container, with umlauts in the names and a mesh file", async () => {
    const file = new Uint8Array(binaryStl(boxTriangles(1, 2, 3)));
    const checksum = await sha256Hex(file);
    const doc = meshDocument([meshStep("f1", checksum, { name: "Gehäuse „groß“" })]);
    const source = (c: string) => (c === checksum ? file : undefined);
    const files = createFileEngine(() => engine.client, source);
    const own = await files.unpack((await packPlain(doc, "v1.2.3.4.5", source))!);
    const theirs = await files.unpack(await files.pack(doc));
    expect(own.writtenBy).toBe("v1.2.3.4.5");
    expect(own.doc).toEqual(doc);
    expect(own.doc).toEqual(theirs.doc);
    expect(own.meshes).toEqual(theirs.meshes);
  }, 30_000);

  it("with a stand-in for a lost mesh file opens as the document that was open, its file missing", async () => {
    const doc = meshDocument([meshStep("f1", sum("a"))]);
    const pack = createBackupPacker({ packLarge: () => Promise.reject(new Error("not asked")), meshFile: () => undefined, findMeshes: async () => undefined, isLost: () => true, version: "v1" });
    const read = await createFileEngine(() => engine.client).unpack(await pack(doc));
    expect(read.doc).toEqual(doc);
    expect(read.meshes).toBeUndefined();
  }, 30_000);

  it("keeps the shapes of an imported STEP file where the engine looks for them, also next to a mesh file", async () => {
    const shape = new TextEncoder().encode("the shapes of a STEP file");
    const mesh = new Uint8Array(binaryStl(boxTriangles(1, 2, 3)));
    const held = new Map([[await sha256Hex(shape), shape], [await sha256Hex(mesh), mesh]]);
    const [shapeSum, meshSum] = [...held.keys()] as [string, string];
    const doc = withShapeStep(meshDocument([meshStep("f1", meshSum)]), shapeSum);
    const files = createFileEngine(() => engine.client, (c) => held.get(c));
    const own = await files.unpack((await packPlain(doc, "v1", (c) => held.get(c)))!);
    const theirs = await files.unpack(await files.pack(doc));
    expect(own.doc).toEqual(doc);
    expect(own.meshes).toHaveLength(2);
    expect(own.meshes).toEqual(theirs.meshes);
  }, 30_000);

  it("with a stand-in for the lost shapes of a STEP file opens as the document that was open", async () => {
    const doc = withShapeStep(meshDocument([]), sum("b"));
    const pack = createBackupPacker({ packLarge: () => Promise.reject(new Error("not asked")), meshFile: () => undefined, findMeshes: async () => undefined, isLost: () => true, version: "v1" });
    const read = await createFileEngine(() => engine.client).unpack(await pack(doc));
    expect(read.doc).toEqual(doc);
    expect(read.meshes).toBeUndefined();
  }, 30_000);
});

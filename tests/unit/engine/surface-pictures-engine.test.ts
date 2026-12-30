// The pictures on surfaces in a .hcube file through the real release engine: they come back byte for byte, lie in the file once and only when something names them, a
// file with a changed one is refused, and a backup written by the app reads the same.
import { describe, expect, it } from "vitest";
import type { Appearance, HalfCubeDocument, SurfacePicture } from "../../../app/src/document/types.ts";
import { DOCUMENT_FORMAT_SURFACES } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { createBackupPacker } from "../../../app/src/files/backup-pack.ts";
import { withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { packDocument, type MeshFileSource } from "../../../app/src/files/pack.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { asFile, checker, hills, noise } from "../../fixtures/surfaces/patterns.ts";
import { jointBase } from "../../fixtures/engine/joint-cases.ts";
import { docWith } from "../render/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };
const look = (id: string, picture: SurfacePicture, height?: SurfacePicture): Appearance => ({
  id, name: `Muster ${id}`, baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom",
  texture: { color: picture, ...(height ? { height, relief: 0.5 } : {}), tileWidth: 40, tileHeight: 25.5, rotation: -30 },
});
const withLooks = (...appearances: Appearance[]): HalfCubeDocument => ({ ...docWith([]), nextId: 50, format: DOCUMENT_FORMAT_SURFACES, appearances });
const count = (file: Uint8Array, part: Uint8Array): number => {
  let n = 0;
  for (let at = Buffer.from(file).indexOf(part); at >= 0; at = Buffer.from(file).indexOf(part, at + 1)) n++;
  return n;
};

describeUnless(skipUnlessNativeRelease, "pictures on surfaces in a project file", () => {
  it("come back byte for byte, lie in the file once however often they are used, and one that nothing names is left out", async () => {
    const e = await startEngine(release);
    const [a, b, unused] = [await asFile(checker()), await asFile(hills()), await asFile(noise(32))];
    const at = new Map([a, b, unused].map((f) => [f.picture.checksum, f.bytes]));
    const files = createFileEngine(() => e.client, (checksum) => at.get(checksum));
    const doc = withLooks(look("y1", a.picture, b.picture), look("y2", a.picture), { ...look("y3", b.picture), clearcoat: 0.7, glow: { color: "#ffcc00", strength: 3 } });
    const file = await files.pack(doc), read = await files.unpack(file);
    expect(read.doc).toEqual(doc);
    expect(read.meshes!.map((m) => m.checksum)).toEqual([a.picture.checksum, b.picture.checksum]);
    for (const m of read.meshes!) expect(Buffer.from(m.bytes).equals(Buffer.from(at.get(m.checksum)!))).toBe(true);
    expect([a, b, unused].map((f) => count(file, f.bytes))).toEqual([1, 1, 0]);
    // The backup the app writes by itself, without the engine.
    const backup = await files.unpack((await packPlain(doc, "1", (checksum) => at.get(checksum)))!);
    expect(backup.doc).toEqual(doc);
    expect(backup.meshes).toEqual(read.meshes);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("the engine computes a document with them, as it is in the program and as it comes out of the file", async () => {
    const e = await startEngine(release);
    const a = await asFile(checker()), files = createFileEngine(() => e.client, () => a.bytes);
    const base = jointBase(), full = look("y901", a.picture, a.picture);
    const doc: HalfCubeDocument = { ...base, format: DOCUMENT_FORMAT_SURFACES, nextId: Math.max(base.nextId, 950), appearances: [{ ...full, clearcoat: 1, texture: { ...full.texture!, strength: 0.5, seamless: true } }] };
    const computed = async (document: HalfCubeDocument, revision: number): Promise<number> =>
      (await e.client.request(forEngine({ type: "model.sync", revision, document, purpose: "commit" })).reply).message.bodies.length;
    const bodies = await computed(base, 1);
    expect(bodies).toBeGreaterThan(0);
    expect(await computed(doc, 2)).toBe(bodies);
    expect(await computed((await files.unpack(await files.pack(doc))).doc, 3)).toBe(bodies);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("one that is missing is said before the engine is asked; one that was changed in the file or is not what the document says is refused", async () => {
    const e = await startEngine(release);
    const a = await asFile(checker());
    const files = createFileEngine(() => e.client, (checksum) => (checksum === a.picture.checksum ? a.bytes : undefined));
    const b = await asFile(hills());
    await expect(files.pack(withLooks(look("y1", b.picture)))).rejects.toMatchObject({ name: "MeshFileMissing", appearances: ["Muster y1"] });
    await expect(files.pack(withLooks(look("y1", { ...a.picture, width: a.picture.width + 1 })))).rejects.toMatchObject({ code: "bad_message" });
    const file = await files.pack(withLooks(look("y1", a.picture))), at = Buffer.from(file).indexOf(a.bytes);
    file[at + a.bytes.byteLength - 20]! ^= 1;
    await expect(files.unpack(file)).rejects.toMatchObject({ code: "damaged_project_file" });
    await e.client.stop();
  });

  it("a backup without a picture that is lost for good is sound for the engine too, and says which surface lost it", async () => {
    const e = await startEngine(release), a = await asFile(checker()), b = await asFile(hills());
    const doc = withLooks(look("y1", a.picture, b.picture), look("y2", b.picture)), kept = (c: string) => (c === a.picture.checksum ? a.bytes : undefined);
    const packLarge = async (d: HalfCubeDocument, source: MeshFileSource): Promise<Uint8Array> => (await packDocument(e.client, d, undefined, source)).bytes;
    const plain = createBackupPacker({ packLarge, meshFile: kept, findMeshes: async () => undefined, isLost: (c) => c === b.picture.checksum, version: "v1" });
    for (const engineWrites of [false, true]) {
      // The second is what the packer hands to the engine when a document is large.
      const standIns = await withPlaceholders(doc, new Set([b.picture.checksum]));
      const file = engineWrites ? await packLarge(standIns.doc, (c) => kept(c) ?? standIns.files.get(c)) : await plain(doc);
      const read = await createFileEngine(() => e.client).unpack(file);
      expect(read.lostSurfaces).toEqual(["Muster y1", "Muster y2"]);
      expect(read.doc.appearances).toEqual([look("y1", a.picture), { ...look("y2", b.picture), texture: undefined }].map(({ texture, ...rest }) => (texture ? { ...rest, texture } : rest)));
      expect(read.meshes?.map((m) => m.checksum)).toEqual([a.picture.checksum]);
    }
    await e.client.stop();
  });
});

describe("the format", () => {
  it("of such a file is 11", () => {
    expect(DOCUMENT_FORMAT_SURFACES).toBe(11);
  });
});

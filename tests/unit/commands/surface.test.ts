// The command body.setSurface: a shipped surface, one from pictures that were taken over, one of the document, only its settings, or none; each one undo step.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { addMaterial, appearancesOf } from "../../../app/src/document/materials.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import { MAX_SURFACE_PICTURES } from "../../../app/src/engine/generated/protocol.ts";
import { SurfaceEditor } from "../../../app/src/materials/surface-editor.ts";
import { surfacePicturesOf } from "../../../app/src/document/surface.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { deleteMaterialAndSurface } from "../../../app/src/materials/surface-edit.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import { MAX_DOCUMENT_MESH_BYTES } from "../../../app/src/model/meshes.ts";
import { asFile, checker, hills } from "../../fixtures/surfaces/patterns.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const folder = join(import.meta.dirname, "../../../app/src/materials/surfaces");
afterEach(() => vi.unstubAllGlobals());

function ready() {
  const s = setup(), { model, store } = s;
  store.commit((d) => ({ ...d, components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: true }] }] }));
  // No decoder in Node: every picture is grey.
  const pictures = new SurfacePictures(model.meshes, { decode: (_f, { width, height }) => Promise.resolve({ width, height, rgba: new Uint8Array(width * height * 4).fill(128) }) });
  Object.defineProperty(model, "surfacePictures", { value: pictures });
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(new Response(new Uint8Array(readFileSync(join(folder, url.split("/surfaces/")[1]!.split("?")[0]!))))));
  return { ...s, pictures };
}
const first = (store: DocumentStore) => appearancesOf(store.getSnapshot()).find((a) => a.id === allBodies(store.getSnapshot())[0]!.appearance);

describe("another project while the pictures are loading", () => {
  it("a surface does not land in it", async () => {
    const { commands, store } = ready(), real = globalThis.fetch, other = { ...store.getSnapshot(), documentId: "another-project" };
    let go = (): void => undefined;
    const gate = new Promise<void>((done) => (go = done));
    vi.stubGlobal("fetch", async (url: string) => (await gate, real(url)));
    // The first one is loading, the others wait behind it.
    const answers = [commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural" }), commands.run("body.setSurface", { bodies: ["b2"], surface: "walnut" }), commands.run("body.setAppearance", { bodies: ["b2"], library: "steel" })];
    await new Promise((done) => setTimeout(done, 5));
    store.load(other);
    const loaded = store.getSnapshot();
    go();
    for (const answer of await Promise.all(answers)) expect(answer).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "other_document" } } });
    expect(store.getSnapshot()).toBe(loaded);
  });

  it("nor a picture of the user", async () => {
    const { store, model, commands } = ready(), file = new Uint8Array((await asFile(checker(32))).bytes);
    let go = (): void => undefined;
    const gate = new Promise<void>((done) => (go = done));
    const editor = new SurfaceEditor(store, { take: async (f) => (await gate, model.surfacePictures.take(f)) }, (id, params) => commands.run(id, params));
    const answer = editor.useOwnPicture({ kind: "bodies", targets: { bodies: ["b1"] } }, file, "Mine");
    store.load({ ...store.getSnapshot(), documentId: "another-project" });
    const loaded = store.getSnapshot();
    go();
    expect(await answer).toBeNull();
    expect(store.getSnapshot()).toBe(loaded);
    expect(model.meshes.kept.files).toBe(0);
  });
});

describe("close to the limit", () => {
  it("a surface that takes the place of another is taken when the result fits", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural" }));
    const mine = MAX_SURFACE_PICTURES - surfacePicturesOf(store.getSnapshot()).length;
    // The rest of the room is taken by pictures of the user on the other body's faces.
    store.commit((d) => ({
      ...d,
      nextId: 500,
      appearances: [
        ...d.appearances!,
        ...Array.from({ length: mine }, (_, i) => ({ id: `y${100 + i}`, name: `P${i}`, baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom" as const, texture: { color: { checksum: i.toString(16).padStart(64, "0"), type: "png" as const, width: 4, height: 4, bytes: 50 }, tileWidth: 10, tileHeight: 10, rotation: 0 } })),
      ],
    }));
    expect(surfacePicturesOf(store.getSnapshot())).toHaveLength(MAX_SURFACE_PICTURES);
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], surface: "walnut" }));
    expect(first(store)!.libraryId).toBe("surface/walnut");
    expect(await commands.run("body.setSurface", { bodies: ["b2"], surface: "oaknatural" })).toMatchObject({ ok: false, error: { details: { reason: "limit" } } });
  });
});

describe("body.setSurface", () => {
  it("copies a shipped surface with its pictures into the document, laid as asked, in one step", async () => {
    const { commands, store, model } = ready(), base = undoDepth(store);
    const answer = okResult<{ appearances: string[]; changed: boolean }>(await commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural", language: "de", size: 300, rotation: 90 }));
    expect(answer).toMatchObject({ changed: true });
    expect(first(store)).toMatchObject({ name: "Eiche natur", libraryId: "surface/oaknatural", texture: { tileWidth: 300, tileHeight: 300, rotation: 90 } });
    expect(undoDepth(store)).toBe(base + 1);
    const { color, roughness, height } = first(store)!.texture!;
    expect([color, roughness, height].map((p) => model.meshes.bytesOf(p!.checksum)?.byteLength)).toEqual([color, roughness, height].map((p) => p!.bytes));
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], strength: 0.3 }));
    expect(first(store)!.texture!.strength).toBe(0.3);
    expect(undoDepth(store)).toBe(base + 2);
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], none: true }));
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
  });

  it("makes one from pictures that were taken over, and keeps it on single faces", async () => {
    const { commands, store, pictures } = ready();
    const color = await pictures.take((await asFile(checker(32))).bytes), height = await pictures.take((await asFile(hills(32))).bytes);
    if (!color.ok || !height.ok) throw new Error("refused");
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], faces: ["f1:top"], color: color.picture.checksum, height: height.picture.checksum, name: "Mine", relief: 1, seamless: true }));
    color.release();
    height.release();
    expect(allBodies(store.getSnapshot())[0]!.faceAppearances).toHaveLength(1);
    expect(appearancesOf(store.getSnapshot())[0]).toMatchObject({ name: "Mine", baseColor: "#808080", source: "custom", texture: { relief: 1, seamless: true, color: color.picture } });
  });

  it("cuts a name that is too long and takes out half characters, with which the document could not be saved", async () => {
    const { commands, store, pictures } = ready(), taken = await pictures.take((await asFile(checker(32))).bytes);
    if (!taken.ok) throw new Error("refused");
    for (const [name, kept] of [["a".repeat(300), "a".repeat(200)], ["Holz \ud83d", "Holz"], ["\ude00", "Picture"], ["  ", "Picture"], ["Holz \u{1f600}", "Holz \u{1f600}"]] as const) {
      okResult(await commands.run("body.setSurface", { bodies: ["b1"], color: taken.picture.checksum, name }));
      expect(first(store)!.name).toBe(kept);
    }
    taken.release();
  });

  it("body.setAppearance removes the surface it replaces once nothing shows it, in the same step, and keeps a picture of the user", async () => {
    const { commands, store, pictures } = ready();
    okResult(await commands.run("body.setSurface", { bodies: ["b1", "b2"], surface: "oaknatural" }));
    const covered = store.getSnapshot(), base = undoDepth(store);
    expect(covered.format).toBe(11);
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"], library: "brass" }));
    expect(appearancesOf(store.getSnapshot()).map((a) => a.libraryId)).toEqual(["surface/oaknatural", "brass"]);
    okResult(await commands.run("body.setAppearance", { bodies: ["b2"], library: "brass" }));
    expect(appearancesOf(store.getSnapshot()).map((a) => a.libraryId)).toEqual(["brass"]);
    expect(store.getSnapshot().format).toBe(4);
    expect(undoDepth(store)).toBe(base + 2);
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toEqual(covered);
    okResult(await commands.run("body.setAppearance", { bodies: ["b1", "b2"] }));
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
    const own = await pictures.take((await asFile(checker(32))).bytes);
    if (!own.ok) throw new Error("refused");
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], color: own.picture.checksum, name: "Mine" }));
    own.release();
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"], library: "brass" }));
    expect(appearancesOf(store.getSnapshot()).map((a) => a.name)).toContain("Mine");
  });

  it("body.setMaterial leaves no surface behind that nothing uses: what a body shows itself stays, and so does what its old material shows", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural" }));
    const surface = appearancesOf(store.getSnapshot())[0]!.id;
    const used = (): boolean => {
      const doc = store.getSnapshot();
      return doc.components.some((c) => c.bodies.some((b) => b.appearance === surface)) || (doc.materials ?? []).some((m) => m.appearance === surface);
    };
    const material = addMaterial(store, { name: "Holz", density: 0.7, source: "custom", appearance: surface });
    if (!material.ok) throw new Error("refused");
    okResult(await commands.run("body.setMaterial", { bodies: ["b1"], material: material.id }));
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"] }));
    for (const choice of [{ library: "pla" }, { material: material.id }, {}]) {
      okResult(await commands.run("body.setMaterial", { bodies: ["b1"], ...choice }));
      expect(appearancesOf(store.getSnapshot()).some((a) => a.id === surface)).toBe(true);
      expect(used()).toBe(true);
    }
  });

  it("deleting a material takes the surface with it that nothing uses then, in one step", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], surface: "oaknatural" }));
    const surface = appearancesOf(store.getSnapshot())[0]!.id;
    const ids = ["Eins", "Zwei"].map((name) => {
      const r = addMaterial(store, { name, density: 0.7, source: "custom", appearance: surface });
      if (!r.ok) throw new Error("refused");
      return r.id;
    });
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], none: true }));
    const base = undoDepth(store), before = store.getSnapshot();
    expect(deleteMaterialAndSurface(store, ids[0]!)).toMatchObject({ ok: true });
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    expect(deleteMaterialAndSurface(store, ids[1]!)).toMatchObject({ ok: true });
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
    expect(undoDepth(store)).toBe(base + 2);
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toEqual(before);
    expect(deleteMaterialAndSurface(store, "x99")).toMatchObject({ ok: false, reason: "unknown_entry" });
  });

  it("appearance.delete takes a loaded surface out of the project, off everything that shows it, as one step", async () => {
    const { commands, store, pictures } = ready(), own = await pictures.take((await asFile(checker(32))).bytes);
    if (!own.ok) throw new Error("refused");
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], color: own.picture.checksum, name: "Oak", origin: "polyhaven/oak_veneer_01" }));
    const { id } = appearancesOf(store.getSnapshot())[0]!;
    // Nothing shows it: it stays until the user takes it out.
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], none: true }));
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    okResult(await commands.run("body.setSurface", { bodies: ["b1", "b2"], appearance: id }));
    const before = store.getSnapshot(), base = undoDepth(store);
    expect(okResult(await commands.run("appearance.delete", { appearance: id }))).toEqual({ appearance: id, bodies: 2 });
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
    expect(allBodies(store.getSnapshot()).some((b) => b.appearance !== undefined)).toBe(false);
    // What is saved: the pictures are named by nothing, so they are not in the file (surface-pictures-engine.test.ts).
    expect(surfacePicturesOf(store.getSnapshot())).toEqual([]);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(store.getSnapshot()).toEqual(before);
    expect(await commands.run("appearance.delete", { appearance: "y99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    own.release();
  });

  it("pictures with which the project would be too large to save are refused when they are added, and nothing else is", async () => {
    const { commands, store, model: { meshes }, pictures } = ready(), other = await pictures.take((await asFile(checker(16))).bytes), taken = await pictures.take((await asFile(checker(32))).bytes);
    if (!taken.ok || !other.ok) throw new Error("refused");
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], color: other.picture.checksum, size: 20 }));
    const before = store.getSnapshot(), real = meshes.bytesIn.bind(meshes);
    // As if imported parts took all the room that is left.
    const spy = vi.spyOn(meshes, "bytesIn").mockImplementation((doc) => new Map([...real(doc), ["part", MAX_DOCUMENT_MESH_BYTES - other.picture.bytes]]));
    const refused = await commands.run("body.setSurface", { bodies: ["b2"], color: taken.picture.checksum });
    expect(refused).toMatchObject({ ok: false, error: { code: "refused", details: { limit: { what: "fileBytes", actual: MAX_DOCUMENT_MESH_BYTES + taken.picture.bytes, allowed: MAX_DOCUMENT_MESH_BYTES } } } });
    expect(store.getSnapshot()).toBe(before);
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], size: 30 }));
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], none: true }));
    spy.mockRestore();
    okResult(await commands.run("body.setSurface", { bodies: ["b2"], color: taken.picture.checksum }));
    other.release();
    taken.release();
  });

  it("checks its parameters and says what is not there", async () => {
    const { commands, store } = ready(), before = store.getSnapshot();
    const code = async (p: object): Promise<string> => {
      const r = await commands.run("body.setSurface", p);
      return r.ok ? "ok" : r.error.code;
    };
    expect(await code({ surface: "oaknatural" })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"] })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], surface: "oaknatural", none: true })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], size: 0 })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], surface: "gold" })).toBe("not_found");
    expect(await code({ bodies: ["b1"], color: "0".repeat(64) })).toBe("not_found");
    expect(await code({ bodies: ["b9"], none: true })).toBe("not_found");
    expect(await code({ bodies: ["b1"], size: 10 })).toBe("refused");
    expect(store.getSnapshot()).toBe(before);
  });

  it("has a title in both languages", () => {
    for (const l of ["de", "en"] as const) expect(lookup(catalogues[l], "commands.body.setSurface")).toBeTruthy();
  });
});

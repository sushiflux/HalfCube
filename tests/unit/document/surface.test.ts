// Pictures, clear coat and glow of an appearance through everything that copies, moves or keeps a document: their rules and limits, undo, a duplicate, a part that comes
// from another file, a backup that lacks a picture. The document holds facts about a picture, never its bytes.
import { describe, expect, it } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { withoutComponents } from "../../../app/src/document/components.ts";
import { addAppearance, appearancesOf, deleteAppearance, findAppearance, materialsProblems, updateAppearance } from "../../../app/src/document/materials.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { storedSurface, surfaceLimit, surfacePicturesOf, surfaceProblems, withoutSurfacePictures } from "../../../app/src/document/surface.ts";
import type { Appearance, HalfCubeDocument, SurfacePicture, SurfaceTexture } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT_PLAIN, DOCUMENT_FORMAT_SURFACES, MAX_SURFACE_PICTURES, MAX_SURFACE_PICTURE_BYTES, MAX_SURFACE_PICTURE_SIDE } from "../../../app/src/engine/generated/protocol.ts";
import { sha256Hex } from "../../../app/src/files/plain-pack.ts";
import { pictureHeader } from "../../../app/src/materials/picture-file.ts";
import { withoutPlaceholders, withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { planLink } from "../../../app/src/files/link-project.ts";
import { planOptions, sourceOf } from "../../fixtures/links/source.ts";
import { lookKey, lookOf, sameLook } from "../../../app/src/materials/appearance.ts";
import { meshesNamedBy, namersOf } from "../../../app/src/model/meshes.ts";
import { withPartCopy } from "../../../app/src/model/part-copy.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const sum = (c: string): string => c.repeat(64);
const picture = (c: string, over: Partial<SurfacePicture> = {}): SurfacePicture => ({ checksum: sum(c), type: "png", width: 64, height: 32, bytes: 1000, ...over });
const wood: SurfaceTexture = { color: picture("a"), roughness: picture("b"), height: picture("c"), tileWidth: 200, tileHeight: 100, rotation: 30, relief: 0.4 };
const rich = { name: "Eiche", baseColor: "#a07040", metalness: 0, roughness: 0.6, source: "custom" as const, texture: wood, clearcoat: 0.5, glow: { color: "#ff8800", strength: 2 } };
const empty = (): HalfCubeDocument => createEmptyDocument({ rootName: "Teil", documentId: "doc-surface" });

function added(input = rich): { store: DocumentStore; id: string } {
  const store = new DocumentStore(empty());
  const r = addAppearance(store, input);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { store, id: r.id };
}

describe("an appearance with pictures, coat and glow", () => {
  it("raises the format only while there is one, through undo, a change and a deletion", () => {
    const { store, id } = added();
    expect(store.getSnapshot().format).toBe(DOCUMENT_FORMAT_SURFACES);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    store.undo();
    expect(store.getSnapshot().format).toBe(DOCUMENT_FORMAT_PLAIN);
    store.redo();
    expect(updateAppearance(store, id, { texture: null, clearcoat: null, glow: null })).toMatchObject({ ok: true, changed: true });
    expect(store.getSnapshot().format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(findAppearance(store.getSnapshot(), id)).not.toHaveProperty("texture");
    store.undo();
    expect(findAppearance(store.getSnapshot(), id)).toMatchObject({ texture: wood, clearcoat: 0.5 });
    deleteAppearance(store, id);
    expect(store.getSnapshot().format).toBe(DOCUMENT_FORMAT_PLAIN);
  });

  it("a coat or a glow without effect is not stored, and the same again is no step", () => {
    expect(storedSurface({ clearcoat: 0, glow: { color: "#ffffff", strength: 0 } })).toEqual({});
    const { store, id } = added();
    expect(updateAppearance(store, id, { texture: { ...wood }, glow: { color: "#FF8800", strength: 2 } })).toMatchObject({ ok: true, changed: false });
  });

  it.each<[string, Partial<Appearance>]>([
    ["a texture without a picture", { texture: { tileWidth: 1, tileHeight: 1, rotation: 0 } }],
    ["a tile of nothing", { texture: { ...wood, tileWidth: 0 } }],
    ["a height without a relief", { texture: { ...wood, relief: undefined as never } }],
    ["a relief without a height", { texture: { color: wood.color!, tileWidth: 1, tileHeight: 1, rotation: 0, relief: 1 } }],
    ["a wrong checksum", { texture: { ...wood, color: picture("a", { checksum: "../../x" }) } }],
    ["a coat above 1", { clearcoat: 1.5 }],
    ["a glow of no colour", { glow: { color: "red", strength: 1 } }],
    ["a glow that is not finite", { glow: { color: "#ffffff", strength: Infinity } }],
  ])("%s is refused", (_name, over) => {
    expect(addAppearance(new DocumentStore(empty()), { ...rich, ...over })).toMatchObject({ ok: false, reason: "invalid" });
    expect(materialsProblems({ ...empty(), format: DOCUMENT_FORMAT_SURFACES, appearances: [{ id: "y2", ...rich, ...over }] })).not.toEqual([]);
  });

  it("the limits: one picture's side and bytes, their number, and two descriptions of one file", () => {
    expect(surfaceLimit([picture("a", { width: MAX_SURFACE_PICTURE_SIDE + 1 })])).toMatchObject({ what: "surfacePictureSide" });
    expect(surfaceLimit([picture("a", { bytes: MAX_SURFACE_PICTURE_BYTES + 1 })])).toMatchObject({ what: "surfacePictureBytes" });
    expect(surfaceLimit(Array.from({ length: 40 }, (_, i) => picture("a", { checksum: `${i}`, bytes: MAX_SURFACE_PICTURE_BYTES })))).toMatchObject({ what: "surfacePicturesBytes" });
    expect(surfaceLimit(Array.from({ length: 9 }, (_, i) => picture("a", { checksum: `${i}`, width: 4096, height: 4096 })))).toMatchObject({ what: "surfacePixels" });
    expect(surfaceLimit(Array.from({ length: MAX_SURFACE_PICTURES + 1 }, (_, i) => picture("a", { checksum: `${i}` })))).toMatchObject({ what: "surfacePictures" });
    expect(surfaceLimit(Array.from({ length: 1000 }, () => picture("a")))).toBeNull();
    expect(addAppearance(new DocumentStore(empty()), { ...rich, texture: { ...wood, color: picture("a", { height: 9000 }) } })).toMatchObject({ ok: false, reason: "limit" });
    const twice = [{ id: "y2", ...rich }, { id: "y3", ...rich, name: "B", texture: { ...wood, color: picture("a", { width: 65 }) } }];
    expect(surfaceProblems({ format: DOCUMENT_FORMAT_SURFACES, appearances: twice })).toHaveLength(1);
    expect(surfaceProblems({ format: 10, appearances: twice.slice(0, 1) })).toHaveLength(1);
  });

  it("is another look than the plain one, and never glass", () => {
    const glass = { baseColor: "#ffffff", metalness: 0, roughness: 0, libraryId: "glass-clear" };
    const plain = lookOf(glass), coated = lookOf({ ...glass, clearcoat: 1 });
    expect(coated).not.toHaveProperty("glass");
    expect(coated).not.toHaveProperty("clear");
    expect(sameLook(plain, coated)).toBe(false);
    expect(lookKey(lookOf(rich))).not.toBe(lookKey(lookOf({ ...rich, texture: { ...wood, rotation: 31 } })));
    expect(lookKey(lookOf(rich))).toBe(lookKey(lookOf(structuredClone(rich))));
  });
});

describe("the files of the pictures", () => {
  const withRich = (): HalfCubeDocument => added().store.getSnapshot();

  it("are named by the document, each once, with who names them", () => {
    const doc = withRich();
    expect(meshesNamedBy(doc)).toEqual(["a", "b", "c"].map((c) => ({ checksum: sum(c), format: "png" })));
    expect(namersOf(doc, new Set([sum("b")]))).toEqual({ steps: [], appearances: ["Eiche"], surroundings: null });
  });

  it("a backup without one of them has a picture that stands for it; read again the surface is without it and is named, and the rest is valid", async () => {
    const written = await withPlaceholders(withRich(), new Set([sum("c")]));
    expect(documentProblems(written.doc)).toEqual([]);
    // Sound for every reader: each file is a picture with the facts and the checksum the document says.
    const [[checksum, bytes]] = [...written.files] as [[string, Uint8Array<ArrayBuffer>]];
    const facts = surfacePicturesOf(written.doc).find((p) => p.checksum === checksum);
    expect(facts).toEqual({ checksum, ...pictureHeader(bytes), bytes: bytes.byteLength });
    expect(await sha256Hex(bytes)).toBe(checksum);
    const others = [{ checksum: sum("a"), bytes: new Uint8Array([1]) }];
    const { doc, meshes, lostSurfaces } = withoutPlaceholders(written.doc, [...others, { checksum, bytes }]);
    expect(lostSurfaces).toEqual(["Eiche"]);
    expect(meshes).toEqual(others);
    expect(appearancesOf(doc)[0]!.texture).toEqual({ color: wood.color, roughness: wood.roughness, tileWidth: 200, tileHeight: 100, rotation: 30 });
    expect(documentProblems(doc)).toEqual([]);
    const none = withoutSurfacePictures(withRich(), new Set(["a", "b", "c"].map(sum)));
    expect(appearancesOf(none)[0]).not.toHaveProperty("texture");
    expect(appearancesOf(none)[0]).toHaveProperty("clearcoat");
  });
});

describe("copies", () => {
  /** A box whose body has the appearance. */
  const part = (over: Partial<Appearance> = {}): HalfCubeDocument => {
    const doc = withCurrentFormat({ ...withCurrentFormat(KIND_SAMPLES.box()), appearances: [{ id: "y5", ...rich, ...over }] });
    return projectToInsert({ ...doc, components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, appearance: "y5" })) })) });
  };

  it.each([false, true])("a part from another file brings its surface with everything on it (linked: %s)", (linked) => {
    const host = empty(), plan = linked ? planLink(host, sourceOf(part()), { ...planOptions(new DocumentStore(host)), name: "Teil", parent: "root" }) : planInsertProject(host, part(), { name: "Teil", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    expect(plan.doc.format).toBeGreaterThanOrEqual(DOCUMENT_FORMAT_SURFACES);
    const { id, ...surface } = plan.doc.appearances![0]!;
    expect(surface).toEqual(rich);
    expect(plan.doc.components.at(-1)!.bodies.every((b) => b.appearance === id)).toBe(true);
    expect(documentProblems(plan.doc)).toEqual([]);
  });

  it("the same surface is shared, one with another picture is not, and too many pictures are refused before anything is changed", () => {
    const at = (name: string) => ({ name, parent: "root" });
    const once = planInsertProject(empty(), part(), at("Eins"));
    if (!once.ok) throw new Error("refused");
    const same = planInsertProject(once.doc, part(), at("Zwei")), other = planInsertProject(once.doc, part({ texture: { ...wood, color: picture("d") } }), at("Zwei"));
    expect([same, other].map((p) => p.ok && p.doc.appearances!.length)).toEqual([1, 2]);
    const large = (c: string): SurfacePicture => picture(c, { width: 4096, height: 4096 });
    const full = part({ texture: { ...wood, color: large("1"), roughness: large("2"), height: large("3") } });
    const more = { ...full, appearances: ["4", "7"].map((c, i) => ({ id: `y${10 + i}`, ...rich, name: c, texture: { ...wood, color: large(c), roughness: large(String(Number(c) + 1)), height: large(String(Number(c) + 2)) } })) };
    const first = planInsertProject(empty(), { ...full, format: DOCUMENT_FORMAT_SURFACES }, at("Eins"));
    if (!first.ok) throw new Error("refused");
    const both = { ...first.doc, appearances: [...first.doc.appearances!, ...more.appearances] };
    const refused = planInsertProject({ ...both, appearances: both.appearances.slice(0, 2) }, part({ texture: { ...wood, color: large("a"), roughness: large("b"), height: large("c") } }), at("Zwei"));
    expect(refused).toMatchObject({ ok: false, refusal: { reason: "limit", limit: { what: "surfacePixels" } } });
  });

  it("the engine is sent the plain look with the format it then has, so a surface is no other input", () => {
    const { appearances: [covered], ...rest } = part() as HalfCubeDocument & { appearances: Appearance[] };
    const { texture: _t, clearcoat: _c, glow: _g, ...look } = covered!;
    const sent = withoutComponents({ ...rest, appearances: [covered!], format: DOCUMENT_FORMAT_SURFACES });
    expect(sent).toEqual(withoutComponents({ ...rest, appearances: [look], format: DOCUMENT_FORMAT_PLAIN }));
    expect(sent.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(documentProblems(sent)).toEqual([]);
  });

  it("a component copied with its content keeps the surface", () => {
    const plan = planInsertProject(empty(), part(), { name: "Teil", parent: "root" });
    if (!plan.ok) throw new Error("refused");
    const store = new DocumentStore(plan.doc);
    const copy = withPartCopy(plan.doc, plan.component, { name: "Kopie", newId: () => store.newId("f"), nextParameter: 1 });
    expect(copy.doc.components.at(-1)!.bodies[0]!.appearance).toBe(plan.doc.appearances![0]!.id);
    expect(copy.doc.format).toBe(plan.doc.format);
  });
});

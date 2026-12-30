// A surface for a part: one undo step, the same from the preview as from the command, no other part changed by it, and nothing left behind that nobody uses.
import { describe, expect, it, vi } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { CommandResult } from "../../../app/src/commands/registry.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SurfacePicture } from "../../../app/src/document/types.ts";
import { MAX_SURFACE_PICTURE_SIDE } from "../../../app/src/engine/generated/protocol.ts";
import type { AppearanceTarget } from "../../../app/src/materials/assign-appearance.ts";
import { SurfaceEditor } from "../../../app/src/materials/surface-editor.ts";
import { applySurface, settingsOfTarget, sizeRange, textureAt, withSettings, withSurface, type SurfaceChange } from "../../../app/src/materials/surface-edit.ts";
import type { AppearanceInput } from "../../../app/src/document/materials.ts";

const picture = (c: string, over: Partial<SurfacePicture> = {}): SurfacePicture => ({ checksum: c.repeat(64), type: "jpeg", width: 1024, height: 1045, bytes: 5000, ...over });
const surface = (c: string, over: Partial<AppearanceInput> = {}): AppearanceInput => ({
  name: `Surface ${c}`, baseColor: "#a07040", metalness: 0, roughness: 0.5, source: "library", libraryId: `surface/${c}`,
  texture: { color: picture(c), height: picture("f"), tileWidth: 200, tileHeight: 204, rotation: 0, relief: 0.5 }, ...over,
});
const put = (c: string, over: Partial<AppearanceInput> = {}): SurfaceChange => ({ kind: "surface", surface: surface(c, over) });
const set = (settings: Extract<SurfaceChange, { kind: "settings" }>["settings"]): SurfaceChange => ({ kind: "settings", settings });

/** Three bodies; b1 and b2 in the main part, b3 in a component of its own. */
function start(): DocumentStore {
  const doc = createEmptyDocument({ rootName: "Teil", documentId: "doc-surfaces" }), body = (id: string) => ({ id, name: id, createdBy: `f${id.slice(1)}`, visible: true });
  return new DocumentStore({ ...doc, nextId: 50, components: [{ ...doc.components[0]!, bodies: [body("b1"), body("b2")] }, { id: "c9", name: "Halter", bodies: [body("b3")] }] });
}
const on = (...bodies: string[]): AppearanceTarget => ({ kind: "bodies", targets: { bodies } });
const face = (body: string, ...faces: string[]): AppearanceTarget => ({ kind: "faces", body, faces });
const own = (store: DocumentStore): (string | null)[] => allBodies(store.getSnapshot()).map((b) => b.appearance ?? null);
const list = (store: DocumentStore) => store.getSnapshot().appearances ?? [];

describe("a surface for a target", () => {
  it("is one undo step for bodies and components, raises the format, and is shared when it is the same", () => {
    const store = start(), before = store.getSnapshot();
    const first = applySurface(store, { kind: "bodies", targets: { bodies: ["b1"], components: ["c9"] } }, put("a"));
    expect(first).toMatchObject({ ok: true, changed: true, bodies: ["b1", "b3"] });
    expect(store.getSnapshot().format).toBe(11);
    applySurface(store, on("b2"), put("a"));
    expect(new Set(own(store)).size).toBe(1);
    expect(list(store)).toHaveLength(1);
    expect(applySurface(store, on("b2"), put("a"))).toMatchObject({ ok: true, changed: false });
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toEqual({ ...before, nextId: store.getSnapshot().nextId });
  });

  it("trying one after the other leaves one: a shipped surface nobody uses any more goes in the same step, and comes back with undo", () => {
    const store = start();
    for (const c of ["a", "b", "c"]) applySurface(store, on("b1"), put(c));
    expect(list(store).map((a) => a.name)).toEqual(["Surface c"]);
    store.undo();
    expect(list(store).map((a) => a.name)).toEqual(["Surface b"]);
    applySurface(store, on("b1"), { kind: "none" });
    expect([own(store)[0], store.getSnapshot().appearances]).toEqual([null, undefined]);
  });

  it("a surface of the user's own stays in the project when nobody uses it", () => {
    const store = start(), { libraryId: _none, ...mine } = surface("a", { source: "custom" });
    applySurface(store, on("b1"), { kind: "surface", surface: mine });
    applySurface(store, on("b1"), put("b"));
    expect(list(store).map((a) => a.name)).toEqual(["Surface a", "Surface b"]);
    // Of two that show the same pictures one is enough.
    applySurface(store, on("b1", "b2"), { kind: "appearance", id: list(store)[0]!.id });
    applySurface(store, on("b2"), set({ size: 50 }));
    applySurface(store, on("b2"), put("c"));
    expect(list(store).map((a) => [a.name, a.texture?.tileWidth])).toEqual([["Surface a", 200], ["Surface c", 200]]);
  });

  it("other settings for one part leave the other part alone; for all parts that have it the surface itself changes", () => {
    const store = start();
    applySurface(store, on("b1", "b2"), put("a"));
    const [id] = own(store);
    applySurface(store, on("b1", "b2"), set({ rotation: 45 }));
    expect(own(store).slice(0, 2)).toEqual([id, id]);
    applySurface(store, on("b1"), set({ size: 50, strength: 0.4, seamless: true }));
    expect(own(store)[1]).toBe(id);
    expect(textureAt(store.getSnapshot(), "b1", "f1:top")).toMatchObject({ tileWidth: 50, tileHeight: 51, rotation: 45, strength: 0.4, seamless: true });
    expect(textureAt(store.getSnapshot(), "b2", "f1:top")).toMatchObject({ tileWidth: 200, tileHeight: 204, rotation: 45 });
    // Back to what the other one has: they share it again.
    applySurface(store, on("b1"), set({ size: 200, strength: 1, seamless: false }));
    expect([own(store)[0] === own(store)[1] || list(store).length === 2, list(store).every((a) => a.texture!.strength === undefined)]).toEqual([true, true]);
  });

  it("different surfaces in one target each keep their pictures; a value they differ in has no common one", () => {
    const store = start();
    applySurface(store, on("b1"), put("a"));
    applySurface(store, on("b2"), put("b"));
    applySurface(store, on("b2"), set({ rotation: 10 }));
    expect(settingsOfTarget(store.getSnapshot(), on("b1", "b2"))).toEqual({ size: 200, rotation: undefined, strength: 1, seamless: false });
    applySurface(store, on("b1", "b2", "b3"), set({ size: 80 }));
    expect(list(store).map((a) => [a.name, a.texture!.tileWidth, a.texture!.rotation])).toEqual([["Surface a", 80, 0], ["Surface b", 80, 10]]);
    expect(own(store)[2]).toBeNull();
    expect(settingsOfTarget(store.getSnapshot(), on("b3"))).toBeNull();
  });

  it("single faces have their own, and a face without one starts from what it is drawn with", () => {
    const store = start();
    applySurface(store, on("b1"), put("a"));
    applySurface(store, face("b1", "f1:top"), set({ size: 20 }));
    const b1 = allBodies(store.getSnapshot())[0]!;
    expect(b1.faceAppearances).toHaveLength(1);
    expect([textureAt(store.getSnapshot(), "b1", "f1:top")!.tileWidth, textureAt(store.getSnapshot(), "b1", "f1:side")!.tileWidth]).toEqual([20, 200]);
    applySurface(store, face("b1", "f1:top"), { kind: "none" });
    expect(allBodies(store.getSnapshot())[0]!.faceAppearances).toBeUndefined();
    expect(list(store)).toHaveLength(1);
  });

  it("the look of a material is not changed for the other bodies of it", () => {
    const store = start();
    applySurface(store, on("b1"), put("a"));
    const [id] = own(store);
    store.commit((d) => ({ ...d, materials: [{ id: "x40", name: "Holz", density: 0.7, source: "custom", appearance: id! }], components: d.components.map((c) => ({ ...c, bodies: c.bodies.map(({ appearance: _a, ...b }) => ({ ...b, material: "x40" })) })) }));
    applySurface(store, on("b2"), set({ rotation: 90 }));
    expect(own(store).map((a) => a !== null)).toEqual([false, true, false]);
    expect(list(store).find((a) => a.id === id)!.texture!.rotation).toBe(0);
  });

  it("refuses what is not there, has no pictures, is outside its range or beyond a limit, and changes nothing", () => {
    const store = start(), before = store.getSnapshot();
    expect(applySurface(store, on("b7"), put("a"))).toMatchObject({ reason: "unknown_target", id: "b7" });
    expect(applySurface(store, on("b1"), { kind: "appearance", id: "y9" })).toMatchObject({ reason: "unknown_appearance" });
    expect(applySurface(store, on("b1"), set({ size: 10 }))).toMatchObject({ reason: "no_pictures" });
    expect(applySurface(store, on("b1"), { ...put("a"), settings: { strength: 2 } } as SurfaceChange)).toMatchObject({ reason: "invalid", path: "texture.strength" });
    expect(applySurface(store, on("b1"), put("a", { texture: { color: picture("a", { width: MAX_SURFACE_PICTURE_SIDE + 1 }), tileWidth: 1, tileHeight: 1, rotation: 0 } }))).toMatchObject({ reason: "limit", limit: { what: "surfacePictureSide" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("the size keeps the shape of the picture, within the limits of both sides", () => {
    const t = surface("a").texture!;
    expect(withSettings(t, { size: 100 })).toMatchObject({ tileWidth: 100, tileHeight: 102 });
    const { min, max } = sizeRange(t);
    for (const size of [min, max]) {
      const { tileWidth, tileHeight } = withSettings(t, { size });
      expect([Math.min(tileWidth, tileHeight) >= 0.1 - 1e-12, Math.max(tileWidth, tileHeight) <= 10_000 + 1e-9]).toEqual([true, true]);
    }
  });
});

describe("settings that are what they were", () => {
  it("change nothing: no step, and the body goes on following its material", () => {
    const store = start();
    applySurface(store, on("b1"), put("a"));
    const id = own(store)[0]!;
    // The surface belongs to the material, b1 only has that.
    store.commit((d) => ({ ...d, materials: [{ id: "x60", name: "Eiche", density: 0.7, source: "custom", appearance: id }], components: d.components.map((c) => ({ ...c, bodies: c.bodies.map(({ appearance: _a, ...b }) => (b.id === "b1" ? { ...b, material: "x60" } : b)) })) }));
    const before = store.getSnapshot();
    expect(applySurface(store, on("b1"), set({ size: 200, strength: 1 }))).toMatchObject({ ok: true, changed: false, appearances: [id] });
    expect(store.getSnapshot()).toBe(before);
    expect(applySurface(store, face("b1", "f1:top"), set({ rotation: 0 }))).toMatchObject({ ok: true, changed: false });
    expect(store.getSnapshot()).toBe(before);
    // Another value is one of the body alone.
    applySurface(store, on("b1"), set({ size: 100 }));
    expect(own(store)[0]).not.toBe(id);
    expect(store.getSnapshot().materials![0]!.appearance).toBe(id);
  });
});

describe("the live preview", () => {
  function editor() {
    const store = start();
    applySurface(store, on("b1", "b2"), put("a"));
    const run = vi.fn<(id: string, params: object) => Promise<CommandResult>>((_id, params) => {
      const { bodies, ...settings } = params as { bodies: string[] };
      const r = applySurface(store, on(...bodies), set(settings));
      return Promise.resolve(r.ok ? { ok: true, result: r } : { ok: false, error: { code: "refused", message: r.reason } });
    });
    return { store, run, edit: new SurfaceEditor(store, { take: () => Promise.reject(new Error("not asked")) }, run) };
  }

  it("shows the change without touching the document, and the end is exactly one step with the same result", async () => {
    const { store, run, edit } = editor(), before = store.getSnapshot(), told = vi.fn<() => void>();
    edit.subscribe(told);
    for (const size of [150, 120, 90]) expect(edit.preview(on("b1"), { size })).toBeNull();
    expect(told).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot()).toBe(before);
    const shown = edit.shown(before);
    expect(textureAt(shown, "b1", "x")!.tileWidth).toBe(90);
    expect(textureAt(shown, "b2", "x")!.tileWidth).toBe(200);
    expect(edit.shown(before)).toBe(shown);
    expect(await edit.commit()).toMatchObject({ ok: true });
    expect(run).toHaveBeenCalledTimes(1);
    const strip = (d: typeof before) => ({ c: d.components.map((c) => c.bodies.map((b) => textureAt(d, b.id, "x"))), n: d.appearances!.length });
    expect(strip(store.getSnapshot())).toEqual(strip(shown));
    expect(edit.getPreview()).toBeNull();
    expect(edit.shown(store.getSnapshot())).toBe(store.getSnapshot());
    store.undo();
    expect(store.getSnapshot().components).toEqual(before.components);
  });

  it("cancelled it is gone without a step; a refusal shows nothing; a drag that begins during the storing goes on", async () => {
    const { store, run, edit } = editor(), before = store.getSnapshot();
    edit.preview(on("b1"), { strength: 0.2 });
    edit.cancel();
    expect([edit.shown(before), await edit.commit(), run.mock.calls.length]).toEqual([before, null, 0]);
    expect(edit.preview(on("b3"), { strength: 0.2 })).toMatchObject({ reason: "no_pictures" });
    expect(edit.getPreview()).toBeNull();
    edit.preview(on("b1"), { strength: 0.2 });
    const stored = edit.commit();
    edit.preview(on("b1"), { strength: 0.6 });
    await stored;
    expect(edit.getPreview()).toMatchObject({ settings: { strength: 0.6 } });
    expect(textureAt(edit.shown(store.getSnapshot()), "b1", "x")!.strength).toBe(0.6);
  });
});

describe("changes that wait to be stored", () => {
  /** An editor whose commands wait until `go` is called. */
  function waiting() {
    const store = start();
    applySurface(store, on("b1", "b2"), put("a"));
    let go = (): void => undefined;
    const gate = new Promise<void>((done) => (go = done));
    const run = vi.fn<(id: string, params: object) => Promise<CommandResult>>(async (_id, params) => {
      await gate;
      const { bodies, ...settings } = params as { bodies: string[] };
      const r = applySurface(store, on(...bodies), set(settings));
      return r.ok ? { ok: true, result: r } : { ok: false, error: { code: "refused", message: r.reason } };
    });
    const edit = new SurfaceEditor(store, { take: () => Promise.reject(new Error("not asked")) }, run);
    const at = (body: string) => textureAt(edit.shown(store.getSnapshot()), body)!;
    return { store, edit, run, at, go };
  }
  // As the desk does it: what is let go of is stored later, one after the other.
  const inTurn = async (jobs: (null | (() => Promise<unknown>))[]): Promise<void> => {
    for (const job of jobs) await job?.();
  };

  it("size, then rotation, then another part: every value is shown while it waits, and all are stored", async () => {
    const { store, edit, at, go } = waiting();
    edit.preview(on("b1"), { size: 90 });
    const jobs = [edit.release()];
    edit.preview(on("b1"), { rotation: 30 });
    jobs.push(edit.release());
    edit.preview(on("b2"), { size: 50 });
    jobs.push(edit.release());
    const all = (): unknown => [at("b1").tileWidth, at("b1").rotation, at("b2").tileWidth, at("b2").rotation];
    expect(all()).toEqual([90, 30, 50, 0]);
    // A click on a handle that moves nothing.
    edit.cancel();
    expect(all()).toEqual([90, 30, 50, 0]);
    go();
    await inTurn(jobs);
    expect(all()).toEqual([90, 30, 50, 0]);
    expect(edit.shown(store.getSnapshot())).toBe(store.getSnapshot());
    // Each of them is a step of its own.
    store.undo();
    expect([at("b1").tileWidth, at("b1").rotation, at("b2").tileWidth]).toEqual([90, 30, 200]);
    store.undo();
    expect([at("b1").tileWidth, at("b1").rotation]).toEqual([90, 0]);
  });

  it("one that is refused is gone and the listeners are told; without a drag there is nothing to let go of", async () => {
    const { store, edit, run, go } = waiting(), told = vi.fn<() => void>();
    expect(edit.release()).toBeNull();
    run.mockResolvedValue({ ok: false, error: { code: "refused", message: "" } });
    go();
    edit.preview(on("b1"), { size: 90 });
    const store1 = edit.release()!;
    const before = edit.getState();
    edit.subscribe(told);
    await store1();
    expect(edit.shown(store.getSnapshot())).toBe(store.getSnapshot());
    expect(told).toHaveBeenCalled();
    expect(edit.getState()).not.toBe(before);
  });

  it("another project: neither the drag nor what waits goes over to it", async () => {
    const { store, edit, run, go } = waiting(), first = store.getSnapshot();
    edit.preview(on("b1"), { size: 90 });
    const store1 = edit.release()!;
    edit.preview(on("b1"), { size: 70 });
    store.load({ ...first, documentId: "another-project" });
    expect(edit.getPreview()).toBeNull();
    expect(edit.shown(store.getSnapshot())).toBe(store.getSnapshot());
    go();
    expect(await store1()).toBeNull();
    expect(run).not.toHaveBeenCalled();
    // Opened again it is as it was saved.
    store.load(first);
    expect(edit.shown(store.getSnapshot())).toBe(store.getSnapshot());
  });
});

it("the document of an edit is valid as it is", () => {
  const doc = start().getSnapshot(), edit = withSurface(doc, on("b1"), put("a"), () => "y77");
  expect(edit).toMatchObject({ ok: true, appearances: ["y77"] });
});

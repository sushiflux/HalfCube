// The films as a view works with them: the real store over a real main process part with a scripted picture program, so both sides of the contract are held together.
// Decoding and the video encoder belong to the browser and are replaced or left to the end-to-end tests.
import { describe, expect, it, vi } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { MAX_FILM_PIECE_BYTES, type FilmBridge, type FilmListing } from "../../../app/src/film/bridge.ts";
import { FILM_CODES, filmFailureText, type FilmFailure } from "../../../app/src/film/failure.ts";
import { DesktopFilmStore, type FilmStoreDeps } from "../../../app/src/film/film-store.ts";
import { playbackOf } from "../../../app/src/film/pictures.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { changeRenderSetup } from "../../../app/src/render/session.ts";
import { PictureTimes } from "../../../app/src/render/times.ts";
import type { FilmService } from "../../../desktop/src/films/film-service.ts";
import { DOCUMENT_FORMAT_SURFACES } from "../../../app/src/document/types.ts";
import { ModelMeshes } from "../../../app/src/model/meshes.ts";
import { SurfacePictures } from "../../../app/src/materials/surface-pictures.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { boxView, docWith, modelView } from "../render/helpers.ts";
import { encodePng } from "../../../app/src/render/png.ts";
import { boxes, boxesDoc, desk, folder, noEngine, POSE, ScriptedProgram } from "./helpers.ts";

const view = { pose: POSE, project: "Regal" };

async function rig(over: Partial<FilmStoreDeps> = {}) {
  const program = new ScriptedProgram(), listeners = new Set<(l: FilmListing) => void>();
  const { service } = desk(await folder(), program.make, { onState: (l) => listeners.forEach((f) => f(structuredClone(l))) });
  const calls: string[] = [];
  const through = <K extends Exclude<keyof FilmBridge & keyof FilmService, "picture">>(name: K) =>
    (async (arg: never) => {
      calls.push(name);
      return structuredClone(await (service[name] as (a: never) => Promise<unknown>).call(service, structuredClone(arg)));
    }) as unknown as FilmBridge[K];
  const bridge: FilmBridge = {
    list: through("list"), begin: through("begin"), write: through("write"), commit: through("commit"), discard: through("discard"),
    pause: through("pause"), resume: through("resume"), delete: through("delete"), picture: (id, index) => service.picture(id, index),
    onState: (f) => (listeners.add(f), () => void listeners.delete(f)),
  };
  const render = { job: null as object | null, rest: vi.fn<() => void>(), start: vi.fn<(request: unknown) => unknown>(() => ({ ok: true, job: 1, done: Promise.resolve({ kind: "done", checksum: null }) })) };
  const document = new DocumentStore(boxesDoc());
  const times = new PictureTimes();
  const store = new DesktopFilmStore({
    bridge, document, view: boxes, analysis: noEngine, render: { getState: () => ({ job: render.job }), start: render.start, rest: render.rest } as never, times, ...over,
  });
  store.choose({ seconds: 3, quality: "draft", size: "hd" });
  await vi.waitFor(() => expect(store.getState().loaded).toBe(true));
  return { store, program, calls, render, document, times, service, bridge };
}

describe("the store", () => {
  it("makes a film: told as preparing, then running, then finished with all its pictures", async () => {
    const r = await rig(), seen = new Set<string>();
    r.store.subscribe(() => {
      const { preparing, films } = r.store.getState();
      seen.add(preparing ? "preparing" : (films[0]?.phase ?? "none"));
    });
    const started = await r.store.start(view);
    expect(started.ok).toBe(true);
    await vi.waitFor(() => expect(r.store.getState().films[0]?.phase).toBe("finished"), 15_000);
    expect(r.store.getState()).toMatchObject({ preparing: null, failure: null, films: [{ count: 90, done: 90, fps: 30, project: "Regal", kind: "turntable", secondsLeft: null, failure: null }] });
    expect([...seen]).toEqual(["preparing", "running", "finished"]);
    expect(r.render.rest).toHaveBeenCalled();
    expect(r.store.occupied).toBe(false);
  });

  it("films what was there when it was started, whatever is done to the project right after it", async () => {
    const r = await rig();
    r.program.before = () => new Promise(() => undefined);
    const start = r.store.start(view);
    r.document.load(docWith([{ id: "other" }]));
    await start;
    await vi.waitFor(() => expect(r.program.scenes).toHaveLength(1));
    expect(r.program.scenes[0]!.instances).toHaveLength(2);
  });

  it("answers busy next to a film or a picture, and says so to the picture side", async () => {
    const r = await rig();
    r.program.before = () => new Promise(() => undefined);
    const first = r.store.start(view);
    expect(r.store.occupied).toBe(true);
    expect(await r.store.start(view)).toEqual({ ok: false, reason: "busy" });
    const { film } = (await first) as { film: string };
    expect(r.store.occupied).toBe(true);
    expect(await r.store.trial(view)).toEqual({ ok: false, reason: "busy" });
    expect(await r.store.pause(film)).toEqual({ ok: true });
    expect(r.store.occupied).toBe(false);
    r.render.job = {};
    expect(await r.store.resume(film)).toEqual({ ok: false, reason: "busy" });
    expect(await r.store.start(view)).toEqual({ ok: false, reason: "busy" });
  });

  it("a start that is cancelled leaves nothing", async () => {
    const r = await rig();
    const start = r.store.start(view);
    r.store.cancelStart();
    expect(await start).toEqual({ ok: false, reason: "cancelled" });
    expect(r.store.getState()).toMatchObject({ films: [], preparing: null, failure: null });
    expect((await r.service.list()).films).toEqual([]);
    expect(r.calls).not.toContain("commit");
  });

  it("a start that is cancelled while the film is being begun leaves nothing either", async () => {
    const r = await rig(), commit = r.bridge.commit.bind(r.bridge);
    r.program.before = () => new Promise(() => undefined);
    r.bridge.commit = async (id) => {
      r.store.cancelStart();
      return commit(id);
    };
    expect(await r.store.start(view)).toEqual({ ok: false, reason: "cancelled" });
    expect(r.store.getState()).toMatchObject({ films: [], preparing: null, failure: null });
    expect((await r.service.list()).films).toEqual([]);
    expect(r.service.running).toBe(false);
    expect(r.calls).toContain("commit");
  });

  it("does not wait for timers while it hands over: those of a hidden window hardly come", async () => {
    const r = await rig();
    let now = 0;
    // Every look at the clock says that the window has waited long enough.
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 50));
    const timers = vi.spyOn(globalThis, "setTimeout");
    try {
      expect(await r.store.start(view)).toMatchObject({ ok: true });
      expect(timers.mock.calls.filter(([, ms]) => ms === undefined || ms === 0)).toEqual([]);
    } finally {
      timers.mockRestore();
      clock.mockRestore();
    }
  });

  it("keeps single pictures and other films away from the moment one shall go on", async () => {
    const r = await rig();
    r.program.before = () => new Promise(() => undefined);
    const { film } = (await r.store.start(view)) as { film: string };
    await r.store.pause(film);
    expect(r.store.occupied).toBe(false);
    const resume = r.bridge.resume.bind(r.bridge);
    let go = (): void => undefined;
    const held = new Promise<void>((resolve) => (go = resolve));
    r.bridge.resume = (id) => held.then(() => resume(id));
    const going = r.store.resume(film);
    expect(r.store.occupied).toBe(true);
    expect(await r.store.start(view)).toEqual({ ok: false, reason: "busy" });
    expect(await r.store.resume(film)).toEqual({ ok: false, reason: "busy" });
    go();
    expect(await going).toEqual({ ok: true });
    expect(r.store.occupied).toBe(true);
    await r.store.pause(film);
    r.bridge.resume = () => Promise.reject(new Error("gone"));
    expect(await r.store.resume(film)).toMatchObject({ ok: false, reason: "failed" });
    expect(r.store.occupied).toBe(false);
  });

  it("a trial that finds a film running is told to wait and is no error", async () => {
    const r = await rig();
    r.render.start.mockReturnValue({ ok: true, job: 1, done: Promise.resolve({ kind: "busy" }) });
    expect(await r.store.trial(view)).toEqual({ ok: false, reason: "busy" });
    expect(r.store.getState().failure).toBeNull();
  });

  it("says what is missing: nothing to see, no animation, no main process", async () => {
    const empty = await rig({ view: () => ({ ...boxes(), bodies: [] }) });
    expect(await empty.store.start(view)).toMatchObject({ failure: { kind: "render", failure: { reason: "nothing_visible" } } });
    const r = await rig();
    r.store.choose({ kind: "animation" });
    expect(await r.store.start(view)).toMatchObject({ failure: { kind: "film", reason: "nothing_moves" } });
    expect(r.store.getState().failure).toMatchObject({ reason: "nothing_moves" });
    r.store.dismissFailure();
    expect(r.store.getState().failure).toBeNull();
    const demo = await rig({ bridge: undefined });
    expect(demo.store.getState()).toMatchObject({ available: false, loaded: true });
    expect(await demo.store.start(view)).toMatchObject({ failure: { reason: "not_here" } });
  });

  it("asks for a trial picture in the size of the film, and knows the time afterwards", async () => {
    const r = await rig();
    expect(r.store.plan().time).toBeNull();
    expect(await r.store.trial(view)).toEqual({ ok: true });
    expect(r.render.start).toHaveBeenCalledWith(expect.objectContaining({ quality: "draft", trial: { width: 1280, height: 720 } }));
    const told = vi.fn<() => void>();
    r.store.subscribe(told);
    r.times.add("draft", { width: 1280, height: 720 }, 4);
    expect(told).toHaveBeenCalled();
    expect(r.store.plan().time).toEqual({ secondsPerPicture: 4, seconds: 360 });
  });

  it("hands over in pieces the main process takes", () => {
    expect(MAX_FILM_PIECE_BYTES).toBeLessThanOrEqual(8 * 1024 * 1024);
  });
});

describe("another project that is opened while a film is prepared", () => {
  const PICTURE = { checksum: "a".repeat(64), type: "png" as const, width: 4, height: 2, bytes: 100 };
  const patterned = () =>
    docWith([{ id: "b1", appearance: "y1" }, { id: "b2" }], {
      appearances: [{ id: "y1", name: "Wood", baseColor: "#a07040", metalness: 0, roughness: 0.6, source: "custom", texture: { color: PICTURE, tileWidth: 10, tileHeight: 5, rotation: 0 } }],
      format: DOCUMENT_FORMAT_SURFACES,
    });
  const refused = (code: string) => new EngineCommandError({ type: "error", replyTo: 1, code, message: code } as never, 1);
  const link = { onReady: () => () => undefined } as never;
  /** A document whose first body has a picture on it, with the files where the program keeps them. */
  async function withPicture(over: Partial<FilmStoreDeps> = {}) {
    const document = new DocumentStore(patterned()), meshes = new ModelMeshes(link, document);
    meshes.add(PICTURE.checksum, await encodePng(PICTURE.width, PICTURE.height, new Uint8Array(PICTURE.width * PICTURE.height * 4)));
    const surfaces = new SurfacePictures(meshes, { decode: (_file, { width, height }) => Promise.resolve({ width, height, rgba: new Uint8Array(width * height * 4).fill(90) }) });
    return { ...(await rig({ document, surfaces, ...over })), document, meshes, surfaces };
  }

  it("does not take the pictures off its surfaces, and they are let go afterwards", async () => {
    const r = await withPicture();
    r.program.before = () => new Promise(() => undefined);
    const start = r.store.start(view);
    r.document.load(docWith([{ id: "other" }]));
    expect(await start).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(r.program.scenes).toHaveLength(1));
    expect(r.program.scenes[0]!.textures).toHaveLength(1);
    expect(r.meshes.kept.files).toBe(0);
  });

  it("has the picture of the user as its light, held while it is prepared; without its file there is no film", async () => {
    const lit = new DocumentStore(patterned()), rgbe = new Uint8Array(64 * 32 * 4), released = vi.fn<() => void>();
    changeRenderSetup(lit, { surroundings: { name: "Hof", checksum: "e".repeat(64), width: 64, height: 32, bytes: 900 } });
    const hold = vi.fn<(checksum: string) => () => void>(() => released);
    const r = await rig({ document: lit, surroundings: { hold, pixels: async () => ({ width: 64, height: 32, rgbe }) as never } });
    expect(await r.store.start(view)).toMatchObject({ ok: true });
    expect(hold).toHaveBeenCalledWith("e".repeat(64));
    expect(released).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(r.program.scenes).toHaveLength(1));
    expect(r.program.scenes[0]!.light).toMatchObject({ lamps: [], surroundings: { width: 64, height: 32 } });
    const lost = await rig({ document: lit, surroundings: { hold, pixels: async () => null } });
    expect(await lost.store.start(view)).toMatchObject({ ok: false, failure: { kind: "render", failure: { reason: "light_lost" } } });
    expect(released).toHaveBeenCalledTimes(2);
  });

  it("lets them go when the film is cancelled or cannot be prepared", async () => {
    const cancelled = await withPicture(), start = cancelled.store.start(view);
    cancelled.document.load(docWith([{ id: "other" }]));
    expect(cancelled.meshes.kept.files).toBe(1);
    cancelled.store.cancelStart();
    expect(await start).toEqual({ ok: false, reason: "cancelled" });
    expect(cancelled.meshes.kept.files).toBe(0);

    const failed = await withPicture({ view: () => modelView(boxView("b1", [0, 0, 0], [40, 40, 20]), boxView("b2", [50, 10, 0], [10, 20, 40])) }), other = failed.store.start(view);
    failed.document.load(docWith([{ id: "other" }]));
    expect(await other).toMatchObject({ ok: false, reason: "failed" });
    expect(failed.meshes.kept.files).toBe(0);
  });

  it("a picture that is gone all the same is said, and one the project never had is not", async () => {
    const lost = await withPicture();
    const { surfaces } = lost;
    vi.spyOn(surfaces, "all").mockImplementation(() => {
      vi.spyOn(surfaces, "factsOf").mockReturnValue(null);
      return Promise.resolve(new Map());
    });
    expect(await lost.store.start(view)).toMatchObject({ ok: false, failure: { kind: "film", reason: "surface_lost", detail: expect.stringContaining("surface") as string } });
    expect(FILM_CODES.surface_lost).toBe("HC-FILM-014");
    expect(lost.calls).not.toContain("begin");

    const document = new DocumentStore(patterned());
    const without = await rig({ document, surfaces: new SurfacePictures(new ModelMeshes(link, document)) });
    expect(await without.store.start(view)).toMatchObject({ ok: true });
  });

  it.each<[string, () => Promise<unknown>]>([
    ["knows its bodies no more", () => Promise.reject(refused("unknown_body"))],
    ["has other bodies by the same name", () => Promise.resolve({ message: { type: "renderMesh", meshKey: "another", triangleCount: 1 }, payload: null })],
    ["has a mesh by that name", () => Promise.reject(refused("unsuitable_body"))],
  ])("does not leave the film with coarse bodies: the engine %s", async (_, request) => {
    const r = await rig({ view: () => modelView(boxView("b1", [0, 0, 0], [40, 40, 20]), boxView("b2", [50, 10, 0], [10, 20, 40])), analysis: { request } as never });
    expect(await r.store.start(view)).toMatchObject({ ok: false, reason: "failed", failure: { kind: "render", failure: { reason: "mesh_failed" } } });
    expect(r.calls).not.toContain("begin");
    expect(r.store.getState()).toMatchObject({ films: [], preparing: null });
  });
});

describe("playing", () => {
  const bitmaps = () => {
    const open = new Set<number>(), loads: number[] = [];
    const load = (index: number) => {
      loads.push(index);
      open.add(index);
      return Promise.resolve({ index, close: () => open.delete(index) } as unknown as ImageBitmap);
    };
    return { open, loads, load };
  };

  it("fetches ahead, round and round over the finished pictures only, and keeps few", async () => {
    const b = bitmaps(), playback = playbackOf(b, () => 20);
    for (let i = 0; i < 60; i++) {
      await playback.load(i % 20);
      expect(playback.peek(i % 20)).toMatchObject({ index: i % 20 });
      await new Promise((resolve) => setTimeout(resolve));
      expect(playback.peek((i + 1) % 20)).not.toBeNull();
    }
    expect(Math.max(...b.loads)).toBe(19);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(b.open.size).toBeLessThanOrEqual(12);
    playback.close();
    expect(b.open.size).toBe(0);
    expect(playback.peek(0)).toBeNull();
    await expect(playback.load(0)).rejects.toThrow("not played any more");
  });

  it("closes a picture that comes after the end", async () => {
    const b = bitmaps(), playback = playbackOf(b, () => 20);
    const late = playback.load(3);
    playback.close();
    await expect(late).rejects.toThrow("not played any more");
    expect(b.open.size).toBe(0);
  });
});

describe("the messages", () => {
  it("every failure has its code, a headline and an explanation in all languages", () => {
    const { t } = makeState("de"), en = makeState("en").t;
    for (const [reason, code] of Object.entries(FILM_CODES)) {
      const failure = { kind: "film", reason, detail: "EIO", picture: 7, bytes: { needed: 5e9, free: 1e9 } } as FilmFailure;
      for (const [translate, language] of [[t, "de"], [en, "en"]] as const) {
        const text = filmFailureText(translate, language, failure);
        expect(text.code).toBe(code);
        expect(text.headline.length).toBeGreaterThan(5);
        expect(JSON.stringify(text)).not.toMatch(/\{\w+\}|steps\./);
      }
    }
  });
});

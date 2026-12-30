// A picture of the user as light: read beside the page, kept once per project, one undo step per change, dropped when nothing names it, and words for everything
// that can go wrong.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import { surroundingsNameFrom, surroundingsOf } from "../../../app/src/document/surroundings.ts";
import type { LightFileBridge, LightOpenResult } from "../../../app/src/files/light-file-types.ts";
import { withoutPlaceholders, withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { MeshFileMissing } from "../../../app/src/files/pack.ts";
import { packPlain, sha256Hex } from "../../../app/src/files/plain-pack.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { languages } from "../../../app/src/i18n/registry.ts";
import { surroundingsJobs, type SurroundingsJobs } from "../../../app/src/surroundings/jobs.ts";
import { OwnLight, type OwnLightFailure } from "../../../app/src/surroundings/own-light.ts";
import { SurroundingsPictures } from "../../../app/src/surroundings/pictures.ts";
import type { SurroundingsPixels } from "../../../app/src/surroundings/prepare.ts";
import { LIGHT_PICTURE_CODES, type UnsupportedLight } from "../../../app/src/surroundings/problem.ts";
import { ownLightFailureText } from "../../../app/src/surroundings/problem-text.ts";
import { readSurroundings, writeSurroundings } from "../../../app/src/surroundings/rgbe.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";
import { directionsPicture } from "./pictures-made.ts";

const picture = directionsPicture(64);
const file = (): Uint8Array<ArrayBuffer> => writeSurroundings(64, 32, picture.rgbe);
/** Another picture. */
const other = (): Uint8Array<ArrayBuffer> => writeSurroundings(64, 32, directionsPicture(64).rgbe.map((v, i) => (i % 4 === 3 && v > 0 ? v - 1 : v)));

/** The commands of a program whose dialog gives these answers. */
function rig(...answers: LightOpenResult[]) {
  const s = setup();
  const open = vi.fn<LightFileBridge["open"]>(async () => answers.shift() ?? { kind: "cancelled" });
  const light = new OwnLight({ store: s.store, pictures: s.model.surroundings, bridge: { open } });
  (s.model as { ownLight: OwnLight }).ownLight = light;
  return { ...s, light, open, now: () => surroundingsOf(s.store.getSnapshot()) };
}
const opened = (bytes = file(), displayName = "Mein Hof.hdr"): LightOpenResult => ({ kind: "opened", displayName, bytes });

describe("render.loadLight, render.removeLight and render.setLight", () => {
  it("load a picture in one undo step, with its name and a small picture, and take it out again", async () => {
    const { commands, store, light, open, model, now } = rig(opened());
    okResult(await commands.run("render.setLight", { mood: "evening", direction: 30 }));
    const seen: unknown[] = [];
    light.subscribe(() => seen.push(light.getState().loading));
    expect(okResult(await commands.run("render.loadLight"))).toEqual({ loaded: true, changed: true, name: "Mein Hof", width: 64, height: 32 });
    expect(seen).toEqual(expect.arrayContaining([{ step: "choosing" }, { step: "reading", name: "Mein Hof.hdr" }, null]));
    expect(open).toHaveBeenCalledWith({ labels: { title: "Rundum-Foto als Licht öffnen", filterName: expect.any(String) as unknown } });
    const checksum = await sha256Hex(file());
    expect(store.getSnapshot()).toMatchObject({ format: 11, render: { mood: "evening", direction: 30, surroundings: { name: "Mein Hof", checksum, width: 64, height: 32, bytes: file().length } } });
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(light.getState()).toMatchObject({ loading: null, failure: null, picture: { state: "ready", checksum, thumbnail: expect.stringMatching(/^data:image\/png;base64,iVBOR/) as unknown } });
    expect(model.meshes.bytesOf(checksum)).toEqual(file());
    expect(undoDepth(store)).toBe(2);
    // The sliders of the light leave it; so does a live preview.
    okResult(await commands.run("render.setLight", { direction: -90, brightness: 10 }));
    expect(now()?.checksum).toBe(checksum);
    expect(okResult(await commands.run("render.removeLight"))).toEqual({ changed: true });
    expect(store.getSnapshot().render).toEqual({ ...DEFAULT_RENDER_SETUP, mood: "evening", direction: -90, brightness: 10 });
    expect(light.getState().picture).toBeNull();
    expect(await commands.run("render.removeLight")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_own_light" } } });
    store.undo();
    expect(now()?.checksum).toBe(checksum);
    await vi.waitFor(() => expect(light.getState().picture).toMatchObject({ state: "ready" }));
    // A mood takes its place, also the one that is stored.
    expect(okResult(await commands.run("render.setLight", { mood: "evening" }))).toEqual({ changed: true });
    expect(now()).toBeUndefined();
  });

  it("change nothing when the dialog is cancelled or the same picture comes again", async () => {
    const { commands, store, now } = rig({ kind: "cancelled" }, opened(), opened());
    const before = store.getSnapshot();
    expect(okResult(await commands.run("render.loadLight"))).toEqual({ loaded: false });
    expect(store.getSnapshot()).toBe(before);
    okResult(await commands.run("render.loadLight"));
    const { checksum } = now()!;
    expect(okResult(await commands.run("render.loadLight"))).toMatchObject({ loaded: true, changed: false });
    expect([now()!.checksum, undoDepth(store)]).toEqual([checksum, 1]);
  });

  it("say why a file is not taken, and keep the picture there was", async () => {
    const error = { code: "HC-FILE-002" as const, systemCode: "", systemText: "", path: "Groß.hdr", size: 9, maxSize: 3 };
    const { commands, light, now } = rig(opened(), { kind: "other", displayName: "Foto.png" }, opened(new Uint8Array([1, 2, 3]), "Unsinn.hdr"), { kind: "error", error });
    okResult(await commands.run("render.loadLight"));
    const { checksum } = now()!;
    for (const [name, code] of [["Foto.png", "HC-LIGHT-001"], ["Unsinn.hdr", "HC-LIGHT-001"], ["Groß.hdr", "HC-FILE-002"]]) {
      expect(await commands.run("render.loadLight")).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "not_taken", code } } });
      expect(light.getState()).toMatchObject({ loading: null, failure: { name }, picture: { checksum } });
    }
    light.dismissFailure();
    expect(light.getState().failure).toBeNull();
  });

  it("give a project that was opened meanwhile nothing, and one file is loaded at a time", async () => {
    let answer!: (result: LightOpenResult) => void;
    const { commands, model, light, open, now } = rig();
    open.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const first = commands.run("render.loadLight");
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    expect(await light.choose({}, "x")).toEqual({ ok: false, reason: "busy" });
    model.document.load({ ...model.document.getSnapshot(), documentId: crypto.randomUUID() });
    answer(opened());
    expect(await first).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "other_document" } } });
    expect(now()).toBeUndefined();
    expect(model.meshes.bytesOf(await sha256Hex(file()))).toBeUndefined();
  });

  it("say what went wrong only in the project it went wrong in", async () => {
    let answer!: (result: LightOpenResult) => void;
    const { commands, model, light, open } = rig({ kind: "other", displayName: "Foto.png" });
    const next = () => model.document.load({ ...model.document.getSnapshot(), documentId: crypto.randomUUID() });
    await commands.run("render.loadLight");
    expect(light.getState().failure).toMatchObject({ name: "Foto.png" });
    // A change of the same project leaves it.
    okResult(await commands.run("render.setLight", { direction: 40 }));
    expect(light.getState().failure).not.toBeNull();
    next();
    expect(light.getState().failure).toBeNull();
    open.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const late = commands.run("render.loadLight");
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    next();
    answer({ kind: "other", displayName: "Foto.png" });
    expect(await late).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "other_document" } } });
    expect(light.getState()).toMatchObject({ failure: null, loading: null });
  });

  it("asked whether they can run, they read no picture", async () => {
    const { commands, model } = rig(opened());
    okResult(await commands.run("render.loadLight"));
    const { checksum } = surroundingsOf(model.document.getSnapshot())!;
    model.surroundings.use(null);
    model.surroundings.use(checksum);
    const read = vi.spyOn(model.surroundings, "pixels");
    commands.list();
    expect(commands.availability("render.loadLight")).toMatchObject({ available: true });
    expect(read).not.toHaveBeenCalled();
  });

  it("are not there where the page has no files", async () => {
    const { commands, model } = setup();
    expect(model.ownLight.getState()).toEqual({ available: false, loading: null, picture: null, failure: null });
    expect(await commands.run("render.loadLight")).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_desktop" } } });
  });
});

describe("the file of the picture in the project", () => {
  const entries = (zip: Uint8Array): string[] => new TextDecoder("latin1").decode(zip).split("PK\u0001\u0002").slice(1).flatMap((entry) => /^.{42}(surroundings\/[0-9a-f]{64}\.hdr)/s.exec(entry)?.[1] ?? []);

  it("lies there once, only while the document names it, and an older document is written as before", async () => {
    const { commands, model, store, now } = rig(opened(), opened(other(), "Zweites.hdr"));
    const plain = await packPlain(store.getSnapshot(), "1", () => undefined);
    okResult(await commands.run("render.loadLight"));
    const first = now()!.checksum;
    const pack = () => packPlain(store.getSnapshot(), "1", (c) => model.meshes.bytesOf(c));
    expect(entries((await pack())!)).toEqual([`surroundings/${first}.hdr`]);
    okResult(await commands.run("render.loadLight"));
    expect(now()!.checksum).not.toBe(first);
    expect(entries((await pack())!)).toEqual([`surroundings/${now()!.checksum}.hdr`]);
    // Undo brings the first one back, with its file.
    store.undo();
    expect(entries((await pack())!)).toEqual([`surroundings/${first}.hdr`]);
    store.undo();
    expect(store.getSnapshot().format).toBeLessThan(11);
    expect(await pack()).toEqual(plain);
  });

  it("a missing one is named, a backup has one that stands for it, and read again the mood gives the light", async () => {
    const { commands, store } = rig(opened());
    okResult(await commands.run("render.setLight", { mood: "evening" }));
    okResult(await commands.run("render.loadLight"));
    const doc = store.getSnapshot(), { checksum } = surroundingsOf(doc)!;
    const missing = await packPlain(doc, "1", () => undefined).catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(MeshFileMissing);
    expect(missing).toMatchObject({ surroundings: "Mein Hof" });
    const written = await withPlaceholders(doc, new Set([checksum]));
    expect(documentProblems(written.doc)).toEqual([]);
    const [[sum, bytes]] = [...written.files] as [[string, Uint8Array]];
    expect(surroundingsOf(written.doc)).toMatchObject({ checksum: sum, bytes: bytes.length });
    expect(readSurroundings(bytes)).toMatchObject({ width: surroundingsOf(written.doc)!.width });
    const again = withoutPlaceholders(written.doc, [{ checksum: sum, bytes }]);
    expect(again).toMatchObject({ meshes: [], lostSurfaces: ["Mein Hof"], doc: { render: { mood: "evening" } } });
    expect(surroundingsOf(again.doc)).toBeUndefined();
  });

  it("is checked: its name, its checksum and the version of the document", () => {
    const { store } = setup();
    const good = { name: "Hof", checksum: "a".repeat(64), width: 64, height: 32, bytes: 900 };
    const doc = (s: object, format?: number) => {
      const made = withRenderSetup(store.getSnapshot(), { ...DEFAULT_RENDER_SETUP, surroundings: { ...good, ...s } });
      return format ? { ...made, format } : { ...made, format: 11 };
    };
    expect(documentProblems(doc({}) as never)).toEqual([]);
    const wrong = [{ name: " " }, { name: "x".repeat(2000) }, { checksum: "../x" }, { width: 5000 }, { width: 0 }, { bytes: -1 }, { path: "C:\\x" }];
    expect(wrong.filter((w) => documentProblems(doc(w) as never).length === 0)).toEqual([]);
    expect(documentProblems(doc({}, 10) as never)).not.toEqual([]);
    expect([surroundingsNameFrom("Mein.Hof.hdr"), surroundingsNameFrom(".exr")]).toEqual(["Mein.Hof", ""]);
  });

  it("that cannot be read is lost, not tried for ever, and forgotten pixels are read again", async () => {
    const { commands, model, light } = rig(opened());
    const { surroundings, meshes } = model;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const bad = new Uint8Array([1, 2, 3]);
    const release = meshes.hold("b".repeat(64));
    meshes.add("b".repeat(64), bad);
    expect(await surroundings.pixels("b".repeat(64))).toBeNull();
    expect(surroundings.get("b".repeat(64))).toEqual({ state: "lost" });
    expect(surroundings.get("c".repeat(64))).toEqual({ state: "lost" });
    release();
    okResult(await commands.run("render.loadLight"));
    const { checksum } = light.getState().picture!;
    surroundings.use(null);
    surroundings.use(checksum);
    expect(surroundings.get(checksum)).toEqual({ state: "reading" });
    expect((await surroundings.pixels(checksum))!.rgbe).toEqual(picture.rgbe);
    expect(surroundings.get(checksum)).toBe(surroundings.get(checksum));
  });
});

describe("the pixels", () => {
  const [A, B] = ["a".repeat(64), "b".repeat(64)];
  /** Pictures whose files are read when the test says so. */
  function reading() {
    const done = new Map<number, () => void>();
    const pixels = (width: number) => ({ width, height: 1, rgbe: new Uint8Array(4), view: {}, thumbnail: new Uint8Array(1) }) as unknown as SurroundingsPixels;
    const jobs = { open: (bytes: Uint8Array) => new Promise<SurroundingsPixels>((resolve) => done.set(bytes[0]!, () => resolve(pixels(bytes[0]!)))) } as unknown as SurroundingsJobs;
    const pictures = new SurroundingsPictures({ bytesOf: (checksum) => new Uint8Array([checksum === A ? 1 : 2]), add: () => undefined, hold: () => () => undefined, onAdded: () => () => undefined }, { jobs });
    return { pictures, end: (n: number) => done.get(n)!() };
  }

  it("of a picture that is read late do not push out those of the present one, and who asked for them still gets them", async () => {
    const { pictures, end } = reading();
    pictures.use(A);
    expect(pictures.get(A)).toEqual({ state: "reading" });
    const late = pictures.pixels(A);
    pictures.use(B);
    const now = pictures.pixels(B);
    end(2);
    await now;
    end(1);
    expect((await late)!.width).toBe(1);
    expect(pictures.get(B)).toMatchObject({ state: "ready", pixels: { width: 2 } });
    // The late ones are not kept: they would only take memory.
    expect(pictures.get(A)).toEqual({ state: "reading" });
  });

  it("are not kept when the project has come to have none meanwhile", async () => {
    const { pictures, end } = reading();
    pictures.use(A);
    const late = pictures.pixels(A);
    pictures.use(null);
    end(1);
    await late;
    expect(pictures.get(A)).toEqual({ state: "reading" });
  });
});

describe("reading beside the page", () => {
  /** A worker that says what the test wants. */
  class Fake {
    ended = 0;
    private readonly listeners = new Map<string, (event: { data?: unknown; message?: string }) => void>();
    private readonly say: (fake: Fake) => void;
    constructor(say: (fake: Fake) => void) {
      this.say = say;
    }
    addEventListener(type: string, listener: (event: { data?: unknown; message?: string }) => void): void {
      this.listeners.set(type, listener);
    }
    send = (type: string, event: { data?: unknown; message?: string }): void => this.listeners.get(type)!(event);
    postMessage(): void {
      queueMicrotask(() => this.say(this));
    }
    terminate(): void {
      this.ended++;
    }
  }
  const run = async (say: (fake: Fake) => void, timeout = 5000) => {
    const fake = new Fake(say);
    return { answer: await surroundingsJobs(() => fake as unknown as Worker, timeout).prepare(file()), ended: fake.ended };
  };

  it("ends the worker in every case, and says what happened", async () => {
    const good = await run((f) => f.send("message", { data: { ok: true, result: { ok: true, picture: 1 } } }));
    expect(good).toEqual({ answer: { ok: true, picture: 1 }, ended: 1 });
    expect(await run((f) => f.send("error", { message: "out of memory" }))).toEqual({ answer: { ok: false, problem: { code: "HC-LIGHT-006", detail: "out of memory" } }, ended: 1 });
    expect(await run(() => undefined, 30)).toMatchObject({ answer: { ok: false, problem: { code: "HC-LIGHT-006" } }, ended: 1 });
    // Stuck in a block: damaged, long before the time for the whole file is over.
    expect(await run((f) => f.send("message", { data: { beat: 30 } }))).toMatchObject({ answer: { ok: false, problem: { code: "HC-LIGHT-005" } }, ended: 1 });
    const slow = await run((f) => {
      f.send("message", { data: { beat: 30 } });
      f.send("message", { data: { beat: null } });
      setTimeout(() => f.send("message", { data: { ok: true, result: { ok: true, picture: 2 } } }), 80);
    });
    expect(slow.answer).toEqual({ ok: true, picture: 2 });
  });

  it("a block says how long it may take before it is unpacked", async () => {
    const { prepareSurroundings } = await import("../../../app/src/surroundings/prepare.ts");
    const beats: (number | null)[] = [];
    await prepareSurroundings(new Uint8Array(readFileSync("tests/fixtures/light/piz.exr")), (beat) => beats.push(beat));
    expect(beats).toEqual([8000 + 32 * 16 * 0.004, null]);
  });
});

describe("the words", () => {
  it("are there for every failure in every language, with the name of the file and nothing left open", () => {
    const kinds: UnsupportedLight[] = ["deep", "parts", "channels", "compression", "colors", "layout", "cube"];
    const c = LIGHT_PICTURE_CODES;
    const failures: OwnLightFailure[] = [
      { code: c.notAPicture } as const,
      ...kinds.map((what) => ({ code: c.unsupported, what }) as const),
      ...(["bytes", "pixels", "small", "project"] as const).map((what) => ({ code: c.limit, what, actual: 5_000_000, allowed: 4_000_000 }) as const),
      { code: c.shape, width: 1920, height: 1080 } as const,
      { code: c.damaged, detail: "Row 3" } as const,
      { code: c.failed, detail: "x" } as const,
    ].map((problem) => ({ kind: "picture", name: "Hof.hdr", problem }));
    failures.push({ kind: "file", name: "Hof.hdr", error: { code: "HC-FILE-001", systemCode: "EACCES", systemText: "no", path: "Hof.hdr" } });
    for (const language of languages) {
      const { t } = makeState(language);
      for (const failure of failures) {
        const said = ownLightFailureText(t, language, failure), all = JSON.stringify(said);
        expect(all, `${language} ${all}`).not.toMatch(/\{\w+\}|files\.|undefined/);
        expect(all).toContain("Hof.hdr");
        expect(said.code).toMatch(/^HC-(LIGHT|FILE)-00\d$/);
      }
    }
  });
});

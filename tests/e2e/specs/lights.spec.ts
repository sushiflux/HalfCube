// Lamps and light groups in the real program, with a shelf a user could have modelled: made by commands, drawn in the 3D view, saved and opened again by the engine.
// With HALFCUBE_LIGHT_SHOTS=<folder> it saves pictures the real render program makes; with HALFCUBE_LIGHT_TIMES=1 it measures what lamps cost the 3D view.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { GLOW_COLOURS } from "../../../app/src/materials/glow.ts";
import { MAX_VIEW_LIGHTS } from "../../../app/src/viewport/view-lights.ts";
import { engineExecutable } from "../support/electron-app.ts";
import { expect, test } from "../support/files.ts";
import { bodiesBuilt, idle, look, openScene, type V3 } from "../support/inspect.ts";
import { documentOf, run, undoByKey, undoDepth } from "../support/materials.ts";
import { decodePng, type Image } from "../support/png.ts";
import { diodes, FRONT, namesAt, SHELF, shelfDocument, UNDER } from "../support/shelf.ts";

type App = Parameters<typeof openScene>[0];
const SHOTS = process.env.HALFCUBE_LIGHT_SHOTS;
type Made = { id: string; changed: boolean };
type Hooks = { __halfcube: { viewport: { getView(): { azimuth: number }; perfFrames(path: object[]): Promise<{ wallMs: number[]; cpuMs: number[] }>; getCameraPose(): object; setCameraPose(pose: object, animate: boolean): void } } };

async function open(app: App, o: { doc?: HalfCubeDocument; bodies?: number; renderer?: "webgl2"; large?: boolean } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), o.doc ?? shelfDocument(), o.bodies ?? 5, { lang: "de", mode: "light", ...(o.large ? { scale: 2, size: { width: 1920, height: 1080 } } : { scale: 1, size: { width: 1440, height: 900 } }), ...(o.renderer ? { renderer: o.renderer } : {}) });
  await look(page, [0, 0, 380], [0.12, -1, 0.1] as V3, 2300);
  await page.evaluate(() => {
    const view = (window as unknown as Hooks).__halfcube.viewport;
    view.setCameraPose({ ...view.getCameraPose(), up: [0, 0, 1] }, false);
  });
  await openRender(page);
  return page;
}
async function openRender(page: Page): Promise<void> {
  if ((await page.getByTestId("render-panel").count()) > 0) return;
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await expect(page.getByTestId("render-panel")).toBeVisible();
}
const under = async (page: Page, x: number, y = -20) => ({ body: SHELF.shelf, face: (await namesAt(page, SHELF.shelf, [x, y, UNDER])).face, point: { x, y, z: UNDER } });
const lampsOf = async (page: Page) => (await documentOf(page)).lamps ?? [];
/** The 3D view without what the panels do beside it. */
async function view(page: Page): Promise<Image> {
  await page.mouse.move(5, 5);
  await idle(page);
  await page.waitForTimeout(700);
  // The signs of the lamps lie over the view as part of the page, also of a lamp that is off; this is about the light.
  const signs = page.getByTestId("lamp-signs");
  const show = (as: string) => signs.evaluateAll((list, value) => list.forEach((el) => (el as HTMLElement).style.setProperty("opacity", value)), as);
  await show("0");
  const image = decodePng(await page.getByTestId("viewport").screenshot());
  await show("1");
  return image;
}
const mean = (image: Image): number => image.data.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (image.width * image.height * 3);
const differing = (a: Image, b: Image): number => a.data.reduce((n, v, i) => (Math.abs(v - b.data[i]!) > 2 ? n + 1 : n), 0) / a.data.length;

test.describe("lamps and light groups", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  test("made by commands, one step each, saved and opened again with everything", async ({ app, files }) => {
    const page = await open(app), format = (await documentOf(page)).format, steps = await undoDepth(page);
    const bulb = (await run(page, "lamp.create", { kind: "bulb", seat: await under(page, 0), name: "Birne", lift: 40 })) as Made;
    const spot = (await run(page, "lamp.create", { kind: "spot", seat: await under(page, 100), target: { body: SHELF.ball, point: { x: -270, y: 0, z: 80 } }, cone: 30 })) as Made;
    await run(page, "lamp.create", { kind: "panel", seat: await under(page, -200), color: "#2f7bff" });
    await run(page, "lamp.create", { kind: "strip", seat: { body: SHELF.shelf, edge: (await namesAt(page, SHELF.shelf, FRONT)).edge } });
    await run(page, "lightGroup.create", { name: "Oben", members: [{ kind: "lamp", lamp: bulb.id }, { kind: "lamp", lamp: spot.id }, { kind: "body", body: SHELF.ball }], brightness: 0.5 });
    await run(page, "lamp.set", { lamps: [bulb.id], on: false });
    expect(await undoDepth(page)).toBe(steps + 6);
    const { lamps, lightGroups, format: now } = await documentOf(page);
    expect([format < 11, now, lamps!.length, lightGroups!.length]).toEqual([true, 11, 4, 1]);

    const path = files.path("Regal.hcube");
    await files.answerSave(path);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText(basename(path));
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await run(page, "document.new", {});
    await expect.poll(() => lampsOf(page)).toEqual([]);
    await files.answerOpen(path);
    await run(page, "document.open", {});
    await bodiesBuilt(page, 5);
    const again = await documentOf(page);
    expect([again.format, again.lamps, again.lightGroups]).toEqual([11, lamps, lightGroups]);
  });

  for (const renderer of ["auto", "webgl2"] as const) {
    test(`the 3D view shows them in the render workspace, and without them it is what it was (${renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"})`, async ({ app }) => {
      const page = await open(app, renderer === "webgl2" ? { renderer } : {});
      await run(page, "render.setLight", { mood: "dark" });
      const without = await view(page);
      const { id } = (await run(page, "lamp.create", { kind: "bulb", seat: await under(page, 0), lift: 60, strength: 50 })) as Made;
      const lit = await view(page);
      expect(mean(lit)).toBeGreaterThan(mean(without) + 5);
      await run(page, "lamp.set", { lamps: [id], on: false });
      expect(differing(without, await view(page))).toBeLessThan(0.0005);
      await run(page, "lamp.set", { lamps: [id], on: true });
      expect(differing(lit, await view(page))).toBeLessThan(0.0005);
      // Away with the part: the lamp stays in the list and lights nothing; one undo brings both back.
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-design").click();
      await run(page, "timeline.delete", { steps: ["f3"] });
      await bodiesBuilt(page, 4);
      await openRender(page);
      expect(await lampsOf(page)).toHaveLength(1);
      expect(mean(await view(page))).toBeLessThan(mean(lit) - 4);
      await undoByKey(page);
      await bodiesBuilt(page, 5);
      expect(differing(lit, await view(page))).toBeLessThan(0.0005);
      await undoByKey(page);
      await undoByKey(page);
      await undoByKey(page);
      expect(await lampsOf(page)).toEqual([]);
      expect(differing(without, await view(page))).toBeLessThan(0.0005);
    });
  }

  test("a gradient over a group colours what its lamps throw onto the model, and without it the view is what it was", async ({ app }) => {
    const page = await open(app);
    await run(page, "render.setLight", { mood: "dark" });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(((await run(page, "lamp.create", { kind: "bulb", seat: await under(page, -450 + 180 * i), color: "#ffffff", lift: 40, strength: 12 })) as Made).id);
    const { id } = (await run(page, "lightGroup.create", { members: ids.map((lamp) => ({ kind: "lamp", lamp })) })) as Made;
    const white = await view(page);
    await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: ["#ffa200", "#2f7bff"] } });
    const graded = await view(page);
    /** Red above blue, of a half of the view. */
    const warmth = (image: Image, half: 0 | 1): number => {
      let sum = 0;
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width / 2; x++) {
        const i = 4 * (y * image.width + x + half * Math.floor(image.width / 2));
        sum += image.data[i]! - image.data[i + 2]!;
      }
      return sum / (image.width * image.height);
    };
    expect(warmth(graded, 0) - warmth(white, 0)).toBeGreaterThan(warmth(graded, 1) - warmth(white, 1) + 1);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      writeFileSync(join(SHOTS, "gradient-lamps-view.png"), await page.getByTestId("viewport").screenshot());
    }
    await run(page, "lightGroup.setGradient", { group: id });
    expect(differing(white, await view(page))).toBeLessThan(0.0005);
  });

  test("the colours of glowing parts can be told in the view, however bright they are", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await run(page, "render.setLight", { mood: "dark" });
    await run(page, "body.setGlow", { bodies: diodes, on: true, color: "#ffffff", strength: 100 });
    const { id } = (await run(page, "lightGroup.create", { name: "Regal", members: diodes.map((body) => ({ kind: "body", body })) })) as Made;
    await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: ["#ffa200", "#2f7bff"] } });
    /** Pixels of the view that are clearly orange, and clearly blue. */
    const told = async (): Promise<[number, number]> => {
      const { data } = await view(page);
      let orange = 0, blue = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
        if (r > 200 && r - b > 100 && g < r) orange++;
        if (b > 200 && b - r > 80 && g < b) blue++;
      }
      return [orange, blue];
    };
    const [orange, blue] = await told();
    if (SHOTS) writeFileSync(join(SHOTS, "gradient-parts-view.png"), await page.getByTestId("viewport").screenshot());
    expect(orange).toBeGreaterThan(40);
    expect(blue).toBeGreaterThan(40);
  });

  test("pictures of a gradient from the render program", async ({ app }) => {
    const real = join(dirname(engineExecutable()), "halfcube-render.exe");
    test.skip(!SHOTS || !existsSync(real), "only on request: HALFCUBE_LIGHT_SHOTS=<folder>, with the picture program built");
    test.setTimeout(900_000);
    mkdirSync(SHOTS!, { recursive: true });
    const standIn = await app.electron.evaluate((_, exe) => {
      const old = process.env.HALFCUBE_RENDER_EXE ?? "";
      process.env.HALFCUBE_RENDER_EXE = exe;
      return old;
    }, real);
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await run(page, "render.setCamera", { aspect: "wide" });
    await run(page, "render.setLight", { mood: "dark" });
    await run(page, "body.setAppearance", { bodies: [SHELF.shelf, SHELF.block], library: "beech" });
    await run(page, "body.setGlow", { bodies: diodes, on: true, color: "#ffffff", strength: 30 });
    const { id } = (await run(page, "lightGroup.create", { name: "Regal", members: diodes.map((body) => ({ kind: "body", body })) })) as Made;
    for (const [name, colors] of [["verlauf-orange-violett-blau", ["#ffa200", "#b44cff", "#2f7bff"]], ["verlauf-blau-gelb", ["#2f7bff", "#ffd400"]]] as const) {
      await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: [...colors] } });
      await view(page);
      await page.getByTestId("viewport").screenshot({ path: join(SHOTS!, `${name}-ansicht.png`) });
      type Session = { getState(): { last: { job: number; kind: string; checksum: string | null } | null; failure: unknown } };
      type Model = { __halfcube: { model: { render: Session; pictures: { byChecksum(checksum: string): { bytes: Uint8Array } | undefined } } } };
      const { job } = (await run(page, "render.start", { quality: "standard", size: "small" })) as { job: number };
      const state = () => page.evaluate(() => (window as unknown as Model).__halfcube.model.render.getState());
      await expect.poll(async () => (await state()).last?.job, { timeout: 300_000 }).toBe(job);
      const { last, failure } = await state();
      expect(last, `${name} ${JSON.stringify(failure)}`).toMatchObject({ kind: "done" });
      const bytes = await page.evaluate((checksum) => Array.from((window as unknown as Model).__halfcube.model.pictures.byChecksum(checksum)!.bytes), last!.checksum!);
      writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from(bytes));
    }
    await app.electron.evaluate((_, exe) => {
      process.env.HALFCUBE_RENDER_EXE = exe;
    }, standIn);
  });

  /** The shelf with a small block under it, `count` times in a row, and the row mirrored to the other side. */
  const made = (count: number): HalfCubeDocument => {
    const plain = shelfDocument(), root = plain.components[0]!;
    const block = { ...plain.timeline.find((f) => f.id === "f3")!, id: "f20", name: "Lamp", center: { x: 60, y: -20 }, width: { value: 20, unit: "mm" }, depth: { value: 20, unit: "mm" }, height: { value: 10, unit: "mm" }, body: "b20" };
    const copying = { component: "root", source: "bodies", operation: "newBody" };
    const row = (count: number) => ({ ...copying, id: "f21", name: "Row", type: "pattern", objects: ["b20"], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: count }, distribution: "extent", spacing1: { value: 400, unit: "mm" }, body: "b21" });
    const other = (count: number) => ({ ...copying, id: "f22", name: "Other side", type: "mirror", objects: Array.from({ length: count }, (_, i) => `b${20 + i}`), plane: { kind: "originPlane", plane: "yz" }, body: "b50" });
    return ({ ...plain, nextId: 200, timeline: [...plain.timeline, block, row(count), other(count)], components: [{ ...root, bodies: [...root.bodies, { id: "b20", name: "Lampe", createdBy: "f20", visible: true }, ...Array.from({ length: count - 1 }, (_, i) => ({ id: `b${21 + i}`, name: `R${i}`, createdBy: "f21", visible: true })), ...Array.from({ length: count }, (_, i) => ({ id: `b${50 + i}`, name: `S${i}`, createdBy: "f22", visible: true }))] }] }) as unknown as HalfCubeDocument;
  };

  test("copies of a pattern and a mirror shine too, with one lamp in the list; the view names it when it cannot draw all of them", async ({ app }) => {
    // Its lower side is at the height of the plane it stands on.
    const seat = async (page: Page) => ({ body: "b20", face: (await namesAt(page, "b20", [60, -20, UNDER])).face, point: { x: 60, y: -20, z: UNDER } });

    const page = await open(app, { doc: made(5), bodies: 15 });
    await run(page, "render.setLight", { mood: "dark" });
    const without = await view(page);
    const { id } = (await run(page, "lamp.create", { kind: "spot", seat: await seat(page), target: { point: { x: 160, y: -20, z: 0 } }, strength: 60, cone: 40 })) as Made;
    const all = await view(page);
    if (SHOTS) writeFileSync(join(SHOTS, "copies-view.png"), await page.getByTestId("viewport").screenshot());
    /** How much brighter a half of the view got. */
    const gained = (image: Image, half: 0 | 1): number => {
      let sum = 0;
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width / 2; x++) {
        const i = 4 * (y * image.width + x + half * Math.floor(image.width / 2));
        sum += image.data[i]! + image.data[i + 1]! + image.data[i + 2]! - without.data[i]! - without.data[i + 1]! - without.data[i + 2]!;
      }
      return sum / (image.width * image.height);
    };
    // The mirror images light the left side, where the lamp of the document is not.
    expect(gained(all, 0)).toBeGreaterThan(1);
    expect(gained(all, 1)).toBeGreaterThan(1);
    expect(await lampsOf(page)).toHaveLength(1);
    await expect(page.getByTestId("lights-list").getByRole("listitem")).toHaveCount(1);
    await expect(page.getByTestId("lights-left")).toHaveCount(0);
    await run(page, "lamp.set", { lamps: [id], on: false });
    expect(differing(without, await view(page))).toBeLessThan(0.0005);
    await undoByKey(page);
    expect(differing(all, await view(page))).toBeLessThan(0.0005);

    // Four times as many places: more than the view draws at once.
    await page.evaluate((doc) => (window as unknown as { __halfcube: { model: { document: { commit(next: (now: object) => object): void } } } }).__halfcube.model.document.commit((now) => ({ ...now, timeline: doc.timeline, components: doc.components })), made(20));
    await bodiesBuilt(page, 45);
    await expect(page.getByTestId("lights-left")).toBeVisible();
    expect(await lampsOf(page)).toHaveLength(1);
    await expect(page.getByTestId("lights-list").getByRole("listitem")).toHaveCount(1);
    await undoByKey(page);
    await bodiesBuilt(page, 15);
    await expect(page.getByTestId("lights-left")).toHaveCount(0);
    expect(differing(all, await view(page))).toBeLessThan(0.0005);
  });

  for (const renderer of ["auto", "webgl2"] as const) {
    test(`what lamps cost a frame (${renderer})`, async ({ app }) => {
      test.skip(process.env.HALFCUBE_LIGHT_TIMES !== "1", "only on request: HALFCUBE_LIGHT_TIMES=1");
      const page = await open(app, { large: true, ...(renderer === "webgl2" ? { renderer } : {}) });
      const seat = await under(page, 0);
      const measure = (): Promise<number[]> =>
        page.evaluate(async () => {
          const { viewport } = (window as unknown as Hooks).__halfcube, at = viewport.getView();
          const path = Array.from({ length: 90 }, (_, i) => ({ ...at, azimuth: at.azimuth + 0.004 * Math.sin(i / 5) }));
          await viewport.perfFrames(path.slice(0, 20));
          return (await viewport.perfFrames(path)).wallMs.sort((a, b) => a - b);
        });
      const line: string[] = [], ids: string[] = [];
      for (const count of [0, 1, 4, 8, 16, 32]) {
        while (ids.length < count) ids.push(((await run(page, "lamp.create", { kind: ids.length % 2 ? "spot" : "bulb", seat: { ...seat, point: { x: -500 + 32 * ids.length, y: -20, z: UNDER } }, strength: 10 })) as Made).id);
        await idle(page);
        const ms = await measure();
        line.push(`${count}: ${ms[45]!.toFixed(2)} (95 %: ${ms[85]!.toFixed(2)})`);
      }
      const size = await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>("[data-testid=viewport] canvas")!;
        return `${canvas.width} x ${canvas.height}`;
      });
      console.info(`frame with lamps, ms until the graphics card is done, ${renderer}, ${size}: ${line.join(", ")}; the view draws at most ${MAX_VIEW_LIGHTS}`);
    });
  }

  test("pictures of every kind of lamp from the render program", async ({ app }) => {
    const real = join(dirname(engineExecutable()), "halfcube-render.exe");
    test.skip(!SHOTS || !existsSync(real), "only on request: HALFCUBE_LIGHT_SHOTS=<folder>, with the picture program built");
    test.setTimeout(900_000);
    mkdirSync(SHOTS!, { recursive: true });
    const standIn = await app.electron.evaluate((_, exe) => {
      const old = process.env.HALFCUBE_RENDER_EXE ?? "";
      process.env.HALFCUBE_RENDER_EXE = exe;
      return old;
    }, real);
    const picture = async (page: Page, name: string): Promise<void> => {
      type Session = { getState(): { last: { job: number; kind: string; checksum: string | null } | null; failure: unknown } };
      type Model = { __halfcube: { model: { render: Session; pictures: { byChecksum(checksum: string): { bytes: Uint8Array } | undefined } } } };
      const { job } = (await run(page, "render.start", { quality: "standard", size: "small" })) as { job: number };
      const state = () => page.evaluate(() => (window as unknown as Model).__halfcube.model.render.getState());
      await expect.poll(async () => (await state()).last?.job, { timeout: 300_000 }).toBe(job);
      const { last, failure } = await state();
      expect(last, `${name} ${JSON.stringify(failure)}`).toMatchObject({ kind: "done" });
      const bytes = await page.evaluate((checksum) => Array.from((window as unknown as Model).__halfcube.model.pictures.byChecksum(checksum)!.bytes), last!.checksum!);
      writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from(bytes));
    };
    const seen = async (page: Page, name: string): Promise<void> => {
      await view(page);
      await page.getByTestId("viewport").screenshot({ path: join(SHOTS!, `${name}-ansicht.png`) });
    };
    const dress = async (page: Page): Promise<void> => {
      await run(page, "render.setCamera", { aspect: "wide" });
      await run(page, "render.setLight", { mood: "dark" });
      await run(page, "body.setAppearance", { bodies: [SHELF.shelf, SHELF.block], library: "beech" });
      await run(page, "body.setAppearance", { bodies: [SHELF.tin], library: "rubberblack" });
    };
    const page = await open(app);
    await dress(page);
    const kinds: [string, object][] = [
      ["leuchten-1-strahler", { kind: "spot", seat: await under(page, 60), target: { body: SHELF.ball, point: { x: -270, y: 0, z: 80 } }, cone: 40 }],
      ["leuchten-2-birne", { kind: "bulb", seat: await under(page, 130), lift: 60, strength: 20 }],
      ["leuchten-3-panel", { kind: "panel", seat: await under(page, 0), width: 600, height: 120, strength: 20 }],
      ["leuchten-4-streifen", { kind: "strip", seat: { body: SHELF.shelf, edge: (await namesAt(page, SHELF.shelf, FRONT)).edge }, strength: 30 }],
    ];
    // First as the 3D view shows them: a finished picture lies over the view.
    for (const shot of [seen, picture])
      for (const [name, params] of kinds) {
        const { id } = (await run(page, "lamp.create", params)) as Made;
        await shot(page, name);
        await run(page, "lamp.delete", { lamps: [id] });
      }

    await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await dress(page);
    const colours = GLOW_COLOURS.map((c) => c.color);
    for (const [i, id] of diodes.entries()) await run(page, "body.setGlow", { bodies: [id], on: true, color: colours[Math.floor((i * colours.length) / diodes.length)], strength: 20 });
    const { id: spot } = (await run(page, "lamp.create", { kind: "spot", seat: await under(page, 60, 40), target: { body: SHELF.ball, point: { x: -270, y: 0, z: 80 } }, cone: 35, strength: 20 })) as Made;
    await run(page, "lightGroup.create", { name: "Regal", members: [...diodes.map((body) => ({ kind: "body", body })), { kind: "lamp", lamp: spot }], brightness: 0.8 });
    await seen(page, "leuchten-5-gruppe");
    await picture(page, "leuchten-5-gruppe");

    // One lamp on a body that a pattern and a mirror repeat.
    await open(app, { doc: made(5), bodies: 15 });
    await dress(page);
    await run(page, "lamp.create", { kind: "spot", seat: { body: "b20", face: (await namesAt(page, "b20", [60, -20, UNDER])).face, point: { x: 60, y: -20, z: UNDER } }, target: { point: { x: 160, y: -20, z: 0 } }, strength: 60, cone: 40 });
    await seen(page, "leuchten-6-kopien");
    await picture(page, "leuchten-6-kopien");
    await app.electron.evaluate((_, exe) => {
      process.env.HALFCUBE_RENDER_EXE = exe;
    }, standIn);
  });

  test("a calculated film with a lamp on repeated bodies, from the render program", async ({ app }) => {
    const real = join(dirname(engineExecutable()), "halfcube-render.exe");
    test.skip(!SHOTS || !existsSync(real), "only on request: HALFCUBE_LIGHT_SHOTS=<folder>, with the picture program built");
    test.setTimeout(900_000);
    mkdirSync(SHOTS!, { recursive: true });
    const standIn = await app.electron.evaluate((_, exe) => {
      const old = process.env.HALFCUBE_RENDER_EXE ?? "";
      process.env.HALFCUBE_RENDER_EXE = exe;
      return old;
    }, real);
    const page = await open(app, { doc: made(5), bodies: 15 });
    // From above, with narrow cones: each copy has its own spot on the ground.
    await look(page, [0, 0, 300], [0.12, -1, 0.7] as V3, 2300);
    await run(page, "render.setCamera", { aspect: "wide" });
    await run(page, "render.setLight", { mood: "dark" });
    const { id } = (await run(page, "lamp.create", { kind: "spot", seat: { body: "b20", face: (await namesAt(page, "b20", [60, -20, UNDER])).face, point: { x: 60, y: -20, z: UNDER } }, target: { point: { x: 160, y: -20, z: 0 } }, strength: 60, cone: 8 })) as Made;
    type Film = { id: string; phase: string; done: number; failure: unknown };
    type Model = { __halfcube: { viewport: { getCameraPose(): object }; model: { films: { getState(): { films: Film[] }; choose(s: object): void; start(view: object): Promise<{ ok: boolean; film?: string }>; pause(id: string): Promise<unknown>; delete(id: string): Promise<unknown>; play(id: string): { load(i: number): Promise<ImageBitmap>; close(): void } } } } };
    /** A turn of the shortest length in the smallest size; `wanted`: the pictures to keep. A turn that is not needed to its end is paused. */
    const turn = async (name: string, wanted: number[]): Promise<void> => {
      const film = (await page.evaluate(() => {
        const { model, viewport } = (window as unknown as Model).__halfcube;
        model.films.choose({ kind: "turntable", quality: "draft", size: "hd", seconds: 3 });
        return model.films.start({ pose: viewport.getCameraPose(), project: "Regal" });
      })).film!;
      const state = () => page.evaluate((i) => (window as unknown as Model).__halfcube.model.films.getState().films.find((f) => f.id === i)!, film);
      const last = Math.max(...wanted) + 1;
      await expect.poll(async () => { const f = await state(); return f.failure !== null || f.done >= last; }, { timeout: 600_000 }).toBe(true);
      expect((await state()).failure).toBeNull();
      if (last < 90) await page.evaluate((i) => (window as unknown as Model).__halfcube.model.films.pause(i), film);
      for (const index of wanted) {
        const url = await page.evaluate(async ([i, at]) => {
          const playback = (window as unknown as Model).__halfcube.model.films.play(i), picture = await playback.load(at);
          const canvas = document.createElement("canvas");
          [canvas.width, canvas.height] = [picture.width, picture.height];
          canvas.getContext("2d")!.drawImage(picture, 0, 0);
          playback.close();
          return canvas.toDataURL("image/png");
        }, [film, index] as const);
        writeFileSync(join(SHOTS!, `${name}-${String(index).padStart(2, "0")}.png`), Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
      }
      await page.evaluate((i) => (window as unknown as Model).__halfcube.model.films.delete(i), film);
    };
    await turn("film-leuchten", [0, 4, 8, 22, 45, 67]);
    await run(page, "lamp.set", { lamps: [id], on: false });
    await turn("film-ohne", [0]);
    await app.electron.evaluate((_, exe) => {
      process.env.HALFCUBE_RENDER_EXE = exe;
    }, standIn);
  });
});

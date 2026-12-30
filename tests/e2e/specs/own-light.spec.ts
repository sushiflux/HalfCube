// A picture of the user as light in the real program with the stand-in picture program: loaded through the dialog, turned, rendered, saved, opened again and taken out;
// what is said about a file that cannot be used; and that the 3D view shows every direction of it where the rendered picture has it, not mirrored.
// With HALFCUBE_OWN_LIGHT_SHOTS=<folder> and HALFCUBE_OWN_LIGHT_FILES=<.hdr or .exr files, separated by ;> it saves pictures of the view and what the real render
// program makes of the same (HALFCUBE_OWN_LIGHT_QUALITY: draft, standard or fine).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { OwnLightState } from "../../../app/src/surroundings/own-light.ts";
import { photoStrengthOf } from "../../../app/src/render/light.ts";
import { cssOf, toned } from "../../../app/src/render/tone.ts";
import { writeSurroundings } from "../../../app/src/surroundings/rgbe.ts";
import { COLORS, directionsPicture, irradiance, type Direction } from "../../unit/surroundings/pictures-made.ts";
import { engineExecutable } from "../support/electron-app.ts";
import { expect, test } from "../support/files.ts";
import { bodiesBuilt, boxOn, cylinderOn, documentWith, idle, openScene, renderers, sphereOn, type V3 } from "../support/inspect.ts";
import { documentOf, run, undoDepth } from "../support/materials.ts";
import { decodePng, encodePng, meanColour, type Image } from "../support/png.ts";
import { projectEntryBytes } from "../support/project-file.ts";

type App = Parameters<typeof openScene>[0];
interface Failure { reason: string }
interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): object; setCameraPose(pose: object, animate: boolean): void };
    model: {
      ownLight: { getState(): OwnLightState; subscribe(listener: () => void): () => void };
      render: { getState(): { job: object | null; failure: Failure | null; last: { kind: string; checksum: string | null } | null } };
      pictures: { list(): { checksum: string; mood: string }[]; byChecksum(id: string): { bytes: Uint8Array } | undefined };
      commands: { run(id: string, params?: object): Promise<{ ok: boolean; result?: unknown; error?: { code: string; details?: { code?: string } } }> };
    };
  };
}

const SHOTS = process.env.HALFCUBE_OWN_LIGHT_SHOTS;
/** A cube of 40 mm with its middle at the origin. */
const CUBE = documentWith([boxOn("f1", "Block", [0, 0], [40, 40, 40], { body: "b1" })], [{ id: "b1", name: "Block", createdBy: "f1" }]);

async function open(app: App, doc = CUBE, bodies = 1, renderer: (typeof renderers)[number] = "auto"): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), doc, bodies, { lang: "de", scale: 1, renderer, size: { width: 1440, height: 900 } });
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await expect(page.getByTestId("render-frame")).toBeVisible();
  return page;
}
const light = (page: Page): Promise<OwnLightState> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.ownLight.getState());
const call = (page: Page, id: string, params: object = {}) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const setupOf = async (page: Page) => (await documentOf(page)).render;

async function aim(page: Page, target: V3, eye: V3, projection: "perspective" | "orthographic", orthoHeight: number): Promise<void> {
  await page.evaluate(
    ([pose]) => {
      const view = (window as unknown as Hooks).__halfcube.viewport;
      view.setCameraPose({ ...view.getCameraPose(), ...pose }, false);
    },
    [{ target, eye, up: [0, 0, 1], projection, orthoHeight }] as const,
  );
  await idle(page);
}

/** What the view shows inside the frame of the picture. */
async function viewPicture(page: Page): Promise<Image> {
  const frame = (await page.getByTestId("render-frame").boundingBox())!;
  await page.mouse.move(5, 5);
  await idle(page);
  return decodePng(await page.screenshot({ clip: { x: Math.round(frame.x) + 2, y: Math.round(frame.y) + 2, width: Math.round(frame.width) - 4, height: Math.round(frame.height) - 4 } }));
}

async function rendered(page: Page): Promise<Image> {
  expect(await call(page, "render.start", { quality: "draft", size: "small" })).toMatchObject({ ok: true });
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().job), { timeout: 120_000 }).toBeNull();
  const bytes = await page.evaluate(() => {
    const { render, pictures } = (window as unknown as Hooks).__halfcube.model;
    const { last, failure } = render.getState();
    if (!last?.checksum) throw new Error(`No picture: ${JSON.stringify(failure)}`);
    return Array.from(pictures.byChecksum(last.checksum)!.bytes);
  });
  return decodePng(Buffer.from(bytes));
}

/** Which of the coloured directions a place of the picture shows. */
function directionAt(image: Image, across: number, down: number, among: Readonly<Record<string, readonly number[]>> = COLORS): string {
  const seen = meanColour(image, Math.round(image.width * across), Math.round(image.height * down), 3);
  const linear = seen.map((v) => (v / 255) ** 2.2), length = Math.hypot(...linear);
  const like = (c: readonly number[]): number => c.reduce((sum, v, i) => sum + v * linear[i]!, 0) / Math.hypot(...c) / length;
  return Object.keys(among).reduce((best, name) => (like(among[name]!) > like(among[best]!) ? name : best));
}

test.describe("a picture of the user as light", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  const picture = directionsPicture(512), file = writeSurroundings(512, 256, picture.rgbe);

  test("loaded, turned, rendered, saved, opened again and taken out", async ({ app, files }) => {
    const page = await open(app);
    const source = files.path("Mein Hof.hdr"), project = files.path("licht.hcube");
    writeFileSync(source, file);
    expect(await light(page)).toEqual({ available: true, loading: null, picture: null, failure: null });
    const steps = await undoDepth(page), before = await documentOf(page);

    // Cancelled: nothing happens.
    await files.answerOpen(null);
    expect(await call(page, "render.loadLight")).toMatchObject({ ok: true, result: { loaded: false } });
    expect(await documentOf(page)).toEqual(before);

    await files.answerOpen(source);
    expect(await call(page, "render.loadLight")).toMatchObject({ ok: true, result: { loaded: true, name: "Mein Hof", width: 512, height: 256 } });
    expect((await files.calls()).at(-1)).toMatchObject({ kind: "open", title: "Rundum-Foto als Licht öffnen", extensions: ["hdr", "exr"], modal: true });
    expect(await undoDepth(page)).toBe(steps + 1);
    expect(await light(page)).toMatchObject({ loading: null, failure: null, picture: { name: "Mein Hof", state: "ready", thumbnail: expect.stringMatching(/^data:image\/png;base64,/) as unknown } });
    const facts = (await setupOf(page))!.surroundings!;

    // Turned and made brighter: one step each, and the picture has it.
    await run(page, "render.setLight", { direction: 90 });
    await run(page, "render.setLight", { brightness: 20 });
    expect(await undoDepth(page)).toBe(steps + 3);
    await aim(page, [0, 0, 20], [0, -300, 60], "perspective", 200);
    await rendered(page);
    expect((await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.pictures.list().map((p) => p.mood)))).toEqual(["own"]);

    await files.answerSave(project);
    await page.keyboard.press("Control+s");
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { isDirty: boolean } } } }).__halfcube.model.document.isDirty)).toBe(false);
    expect(Buffer.compare(projectEntryBytes(project, `surroundings/${facts.checksum}.hdr`), Buffer.from(file))).toBe(0);

    await run(page, "document.new", {});
    await expect.poll(async () => (await light(page)).picture).toBeNull();
    await files.answerOpen(project);
    await run(page, "document.open", {});
    await bodiesBuilt(page, 1);
    expect(await setupOf(page)).toMatchObject({ surroundings: facts, direction: 90, brightness: 20 });
    await expect.poll(async () => (await light(page)).picture?.state, { timeout: 20_000 }).toBe("ready");
    expect((await light(page)).picture?.thumbnail).toContain("data:image/png");

    // Taken out, brought back, and replaced by a mood.
    await run(page, "render.removeLight", {});
    expect((await setupOf(page))?.surroundings).toBeUndefined();
    await run(page, "edit.undo", {});
    await expect.poll(async () => (await light(page)).picture?.state, { timeout: 20_000 }).toBe("ready");
    await run(page, "render.setLight", { mood: "evening" });
    expect((await light(page)).picture).toBeNull();
    await files.answerSave(project);
    await run(page, "document.saveAs", {});
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { isDirty: boolean } } } }).__halfcube.model.document.isDirty)).toBe(false);
    expect(() => projectEntryBytes(project, `surroundings/${facts.checksum}.hdr`)).toThrow();
  });

  test("a file that is no such picture is refused with its reason, and nothing changes", async ({ app, files }) => {
    const page = await open(app);
    const before = await documentOf(page);
    const wide = Buffer.concat([Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 90 +X 160\n"), Buffer.alloc(160 * 90 * 4, 128)]);
    const huge = Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 500000 +X 1000000\n");
    // Damaged so that unpacking it would go on for ever.
    const endless = readFileSync("tests/fixtures/light/piz.exr");
    for (const [at, v] of [[2474, 127], [1915, 162], [1277, 160]] as const) endless[at] = v;
    for (const [name, bytes, code] of [
      ["Endlos.exr", endless, "HC-LIGHT-005"],
      ["Foto.hdr", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), "HC-LIGHT-001"],
      ["Foto.jpg", Buffer.from(file), "HC-LIGHT-001"],
      ["Breitbild.hdr", wide, "HC-LIGHT-004"],
      ["Riesig.hdr", huge, "HC-LIGHT-003"],
      ["Halb.hdr", Buffer.from(file.subarray(0, file.length / 2)), "HC-LIGHT-005"],
    ] as const) {
      writeFileSync(files.path(name), bytes);
      await files.answerOpen(files.path(name));
      expect(await call(page, "render.loadLight"), name).toMatchObject({ ok: false, error: { code: "refused", details: { code } } });
      expect(await light(page), name).toMatchObject({ loading: null, picture: null, failure: { kind: "picture", name, problem: { code } } });
    }
    await files.answerOpen(files.path("Weg.hdr"));
    expect(await call(page, "render.loadLight")).toMatchObject({ ok: false, error: { details: { code: "HC-FILE-001" } } });
    expect(await documentOf(page)).toEqual(before);
  });

  for (const renderer of renderers) {
    test(`the 3D view has every direction where the rendered picture has it (${renderer})`, async ({ app, files }) => {
      const page = await open(app, CUBE, 1, renderer);
      writeFileSync(files.path("Richtungen.hdr"), file);
      await files.answerOpen(files.path("Richtungen.hdr"));
      await run(page, "render.loadLight", {});
      const out: Record<string, V3> = { right: [1, 0, 0], left: [-1, 0, 0], back: [0, 1, 0], front: [0, -1, 0] };
      // What a white face gets that looks there: half of all the light there is, most of it from right in front.
      const faces = Object.fromEntries(Object.entries({ ...out, up: [0, 0, 1] as V3 }).map(([name, d]) => [name, irradiance(picture, d)]));
      const opposite: Record<string, string> = { right: "left", left: "right", back: "front", front: "back" };
      for (const direction of [0, 90]) {
        await run(page, "render.setLight", { direction });
        /** What has come to where this direction was: everything went counter-clockwise by the angle. */
        const was = (name: string): string => (direction === 0 ? name : { right: "front", front: "left", left: "back", back: "right" }[name]!);
        for (const projection of ["perspective", "orthographic"] as const)
          for (const [name, d] of Object.entries(out)) {
            const label = `${projection}, turned by ${direction}, looking to the ${name}`;
            // The cube is in the middle; above it and beside it there is the picture.
            await aim(page, [0, 0, 20], d.map((v, i) => (i === 2 ? 20 : -400 * v)) as unknown as V3, projection, 260);
            const view = await viewPicture(page);
            if (SHOTS) {
              mkdirSync(SHOTS, { recursive: true });
              writeFileSync(join(SHOTS, `richtungen-${renderer}-${projection}-${direction}-${name}.png`), encodePng(view));
            }
            expect(directionAt(view, 0.5, 0.12), label).toBe(was(name));
            // In the very colour the curve of the pictures makes of it.
            const seen = `#${meanColour(view, Math.round(view.width / 2), Math.round(view.height * 0.12), 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
            expect(seen, label).toBe(cssOf(toned([...COLORS[was(name) as Direction]])));
            // The side one looks at has the light from behind the viewer.
            expect(directionAt(view, 0.5, 0.5, faces), `${label}: the cube`).toBe(was(opposite[name]!));
            if (projection === "perspective" ? name === "right" : name === "back") {
              expect(directionAt(await rendered(page), 0.5, 0.12), `${label}, rendered`).toBe(was(name));
              await page.getByTestId("render-strip").getByRole("radio").first().click();
            }
          }
      }
      // Darker and brighter as a rendered picture is, up to the ends of the slider.
      await aim(page, [0, 0, 20], [-400, 0, 20], "perspective", 260);
      await run(page, "render.setLight", { direction: 0 });
      for (const brightness of [-100, -50, 15, 100]) {
        await run(page, "render.setLight", { brightness });
        const view = await viewPicture(page), factor = photoStrengthOf({ brightness });
        const seen = meanColour(view, Math.round(view.width / 2), Math.round(view.height * 0.12), 3);
        const wanted = cssOf(toned(COLORS.right.map((v) => v * factor) as V3));
        // The file holds a colour in steps, so the last of the 255 levels may differ.
        seen.forEach((v, i) => expect(Math.abs(v - Number.parseInt(wanted.slice(1 + 2 * i, 3 + 2 * i), 16)), `brightness ${brightness}: ${seen.join(" ")} for ${wanted}`).toBeLessThanOrEqual(1.01));
      }
    });
  }

  test("pictures of the view and of the real render program", async ({ app, files }) => {
    test.skip(!SHOTS || !process.env.HALFCUBE_OWN_LIGHT_FILES, "only for looking at it");
    test.setTimeout(1_200_000);
    mkdirSync(SHOTS!, { recursive: true });
    const { page } = app;
    const real = join(dirname(engineExecutable()), "halfcube-render.exe");
    test.skip(!existsSync(real), "the real picture program is not built");
    const standIn = await app.electron.evaluate((_, exe) => {
      const before = process.env.HALFCUBE_RENDER_EXE!;
      process.env.HALFCUBE_RENDER_EXE = exe;
      return before;
    }, real);
    try {
      await open(app, documentWith(
        [cylinderOn("f1", "Dose", [-30, 20], 104, 74, { body: "b1" }), sphereOn("f2", "Kugel", [58, -22], 60, { body: "b2" }), boxOn("f3", "Platte", [12, -66], [44, 30, 14], { body: "b3" })],
        [{ id: "b1", name: "Dose", createdBy: "f1" }, { id: "b2", name: "Kugel", createdBy: "f2" }, { id: "b3", name: "Platte", createdBy: "f3" }],
      ), 3);
      await run(page, "body.setAppearance", { bodies: ["b2"], library: "chrome" }).catch(() => run(page, "body.setAppearance", { bodies: ["b2"], library: "aluminium" }));
      await run(page, "body.setAppearance", { bodies: ["b3"], library: "beech" });
      const save = async (name: string): Promise<void> => {
        // Back from the last picture to the model.
        await page.getByTestId("render-strip").getByRole("radio").first().click();
        await page.mouse.move(5, 5);
        await idle(page);
        writeFileSync(join(SHOTS!, `${name}-ansicht.png`), await page.screenshot());
        await call(page, "render.start", { quality: process.env.HALFCUBE_OWN_LIGHT_QUALITY ?? "draft", size: "small" });
        await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.getState().job), { timeout: 600_000, intervals: [500] }).toBeNull();
        const bytes = await page.evaluate(() => {
          const { render, pictures } = (window as unknown as Hooks).__halfcube.model;
          return Array.from(pictures.byChecksum(render.getState().last!.checksum!)!.bytes);
        });
        writeFileSync(join(SHOTS!, `${name}-bild.png`), Buffer.from(bytes));
      };
      const list = process.env.HALFCUBE_OWN_LIGHT_FILES!.split(";");
      const made = files.path("Richtungen.hdr");
      writeFileSync(made, file);
      for (const path of [made, ...list]) {
        await files.answerOpen(path);
        await run(page, "render.loadLight", {});
        const name = `rundum-${basename(path).replace(/\.\w+$/, "").toLowerCase()}`;
        await aim(page, [0, 0, 35], [230, -520, 260], "perspective", 300);
        await page.waitForTimeout(1200);
        await save(name);
        if (path !== list[0]) continue;
        await run(page, "render.setLight", { direction: 120 });
        await page.waitForTimeout(1200);
        await save(`${name}-gedreht`);
        await run(page, "render.setLight", { direction: 0 });
        await run(page, "render.setGround", { transparent: true });
        await page.waitForTimeout(1200);
        await save(`${name}-ohne-hintergrund`);
        await run(page, "render.setGround", { transparent: false });
        await aim(page, [0, 0, 35], [230, -520, 260], "orthographic", 300);
        await page.waitForTimeout(1200);
        await save(`${name}-parallel`);
      }
    } finally {
      await app.electron.evaluate((_, exe) => {
        process.env.HALFCUBE_RENDER_EXE = exe;
      }, standIn);
    }
  });
});

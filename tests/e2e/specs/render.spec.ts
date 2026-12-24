// A rendered picture in the real program with the stand-in picture program, driven by the commands (there is no workspace for it yet): the fine meshes come
// from the engine, the picture lands in the project file and comes back from it, and a crash of the picture program leaves engine and document alone.
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, readDocument, test } from "../support/files.ts";
import { projectEntryBytes } from "../support/project-file.ts";

type Result = { ok: boolean; result?: unknown; error?: { code: string; message: string } };
interface State { phase: string; job: { samples: number } | null; failure: { reason: string } | null; sandbox: string | null; program: { name: string } | null }
interface Hooks { __halfcube: { model: { commands: { run(id: string, p?: object): Promise<Result> }; render: { getState(): State; open(): void } } } }

const run = (page: Page, id: string, params: object = {}): Promise<Result> => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const state = (page: Page): Promise<State> =>
  page.evaluate(() => {
    const { phase, job, failure, sandbox, program } = (window as unknown as Hooks).__halfcube.model.render.getState();
    return { phase, job: job && { samples: job.samples }, failure: failure && { reason: failure.reason }, sandbox, program };
  });
const images = async (page: Page): Promise<{ image: string; width: number; height: number; mood: string }[]> => ((await run(page, "render.image.list")).result as { images: never[] }).images;
const finished = (page: Page) => expect.poll(async () => (await state(page)).job, { timeout: 60_000 }).toBeNull();

// The program is shared with the specs that follow.
test.afterEach(({ app }) =>
  app.electron.evaluate(() => {
    delete process.env.HALFCUBE_TEST_RENDER;
  }),
);

test("a picture is made, goes into the project file and comes back; a crash of the picture program leaves the rest alone", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "12.5");

  await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.render.open());
  await expect.poll(async () => (await state(page)).phase, { timeout: 20_000 }).toBe("idle");
  expect(await state(page)).toMatchObject({ program: { name: "stand-in" }, sandbox: "lpac" });

  // The setup is changed while the picture is being made: the picture keeps the one it was started with.
  expect(await run(page, "render.setLight", { mood: "evening" })).toMatchObject({ ok: true });
  expect(await run(page, "render.start", { quality: "draft", size: "small" })).toMatchObject({ ok: true, result: { quality: "draft", size: "small" } });
  expect(await run(page, "render.setLight", { mood: "dark" })).toMatchObject({ ok: true });
  await finished(page);
  expect((await state(page)).failure).toBeNull();
  const [picture] = await images(page);
  expect(picture).toMatchObject({ width: 1280, height: 720, mood: "evening" });
  expect((await readDocument(page)).dirty).toBe(true);

  const target = files.path("picture.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  expect(projectEntryBytes(target, `pictures/${picture!.image}.png`).subarray(1, 4).toString("latin1")).toBe("PNG");

  // Every picture program from here on crashes at its first picture.
  await app.electron.evaluate(() => {
    process.env.HALFCUBE_TEST_RENDER = "crash";
  });
  await run(page, "document.new");
  await expect.poll(async () => (await images(page)).length).toBe(0);
  await files.answerOpen(target);
  await run(page, "document.open");
  await expect.poll(async () => (await images(page)).map((i) => i.image)).toEqual([picture!.image]);
  const before = await readDocument(page);
  expect(await run(page, "render.start")).toMatchObject({ ok: true });
  await finished(page);
  expect((await state(page)).failure).toEqual({ reason: "crashed" });
  expect(await readDocument(page)).toEqual(before);
  // The engine still builds.
  expect(await run(page, "parameter.add", { name: "Width", value: "10" })).toMatchObject({ ok: true });
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(true);
});

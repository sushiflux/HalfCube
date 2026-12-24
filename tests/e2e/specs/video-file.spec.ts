// The video file channel in the real program: the page hands a video over in pieces through the preload bridge, the main process writes them beside the
// chosen file and puts the finished video in its place. The native save dialog is answered by the test. However the video ends early (abort, a refused
// piece, a reload, a crash of the page, the window closing), no part file stays and the older file is unchanged. What happens on faults of the drive is
// covered by the unit tests (tests/unit/files/video-ipc.test.ts).
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";
import { launchElectron } from "../support/electron-app.ts";
import { expect, makeHarness, startMain, test, type FilesHarness } from "../support/files.ts";

/** The largest piece the channel takes (app/src/video/sink.ts). */
const PIECE = 8 * 1024 * 1024;

/** Begins a video on the file of this name, which exists already ("OLD"), and answers its id. */
async function begin(page: Page, files: FilesHarness, name: string): Promise<string> {
  writeFileSync(files.path(name), "OLD");
  await files.answerSave(files.path(name));
  const begun = await page.evaluate(() => window.desktopBridge!.video!.begin({ suggestedName: "Nightstand", labels: { title: "Export video", filterName: "MP4 video" } }));
  if (begun.kind !== "ready") throw new Error(`begin answered ${JSON.stringify(begun)}`);
  expect(begun.id).toMatch(/^[0-9a-f]{32}$/);
  expect(begun.name).toBe(name);
  return begun.id;
}

/** Writes `length` bytes of the value `fill` at the position; the first ones start like an MP4 file when the position is 0. */
const write = (page: Page, id: string, position: number, length: number, fill: number) =>
  page.evaluate(
    (a) => {
      const bytes = new Uint8Array(a.length).fill(a.fill);
      if (a.position === 0) bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
      return window.desktopBridge!.video!.write({ id: a.id, position: a.position, bytes });
    },
    { id, position, length, fill },
  );

/** Only the older file is in the folder, as it was. */
async function expectOnlyOld(files: FilesHarness, name: string): Promise<void> {
  await expect.poll(() => readdirSync(files.dir)).toEqual([name]);
  expect(readFileSync(files.path(name), "utf8")).toBe("OLD");
}

test("a video arrives piece by piece, replaces the older file at the end, and only that file is shown in its folder", async ({ app, files }) => {
  const { page } = app;
  await startMain(app);
  const id = await begin(page, files, "Nightstand.mp4");
  // The program offers the folder of the last video, when there was one before this test.
  const call = (await files.calls()).at(-1)!;
  expect({ ...call, defaultPath: basename(call.defaultPath!) }).toEqual({ kind: "save", title: "Export video", defaultPath: "Nightstand.mp4", extensions: ["mp4"], modal: true });
  expect(await write(page, id, 0, PIECE, 9)).toEqual({ kind: "written" });
  expect(await write(page, id, PIECE, 1000, 8)).toEqual({ kind: "written" });
  expect(await write(page, id, 0, 64, 5)).toEqual({ kind: "written" });
  expect(readdirSync(files.dir)).toHaveLength(2);
  expect(readFileSync(files.path("Nightstand.mp4"), "utf8")).toBe("OLD");
  // A second one meanwhile is refused and does not disturb the first.
  await expect(page.evaluate(() => window.desktopBridge!.video!.begin())).rejects.toThrow("Another video");

  expect(await page.evaluate((a) => window.desktopBridge!.video!.finish({ id: a, size: 8 * 1024 * 1024 + 500 }), id)).toEqual({ kind: "saved", name: "Nightstand.mp4" });
  const saved = readFileSync(files.path("Nightstand.mp4"));
  expect(saved.length).toBe(PIECE + 500);
  expect([saved.toString("latin1", 4, 8), saved[63], saved[64], saved[PIECE - 1], saved[PIECE], saved.at(-1)]).toEqual(["ftyp", 5, 9, 9, 8, 8]);
  expect(readdirSync(files.dir)).toEqual(["Nightstand.mp4"]);

  // The file manager would open a window of its own: the call is recorded instead.
  await app.electron.evaluate(({ shell }) => {
    const g = globalThis as unknown as { __shown: string[] };
    g.__shown = [];
    shell.showItemInFolder = (path) => void g.__shown.push(path);
  });
  expect(await page.evaluate((a) => window.desktopBridge!.video!.reveal(a), id)).toEqual({ ok: true });
  await expect(page.evaluate(() => window.desktopBridge!.video!.reveal("0".repeat(32)))).rejects.toThrow("not the video saved last");
  expect(await app.electron.evaluate(() => (globalThis as unknown as { __shown: string[] }).__shown)).toEqual([files.path("Nightstand.mp4")]);
  expect(app.errors).toEqual([]);
});

test("abort, a piece over the limit and a reload of the page remove the part file and keep the older file", async ({ app, files }) => {
  const { page } = app;
  await startMain(app);
  let id = await begin(page, files, "a.mp4");
  await write(page, id, 0, 1000, 1);
  await page.evaluate((a) => window.desktopBridge!.video!.abort(a), id);
  await expectOnlyOld(files, "a.mp4");

  id = await begin(page, files, "a.mp4");
  await write(page, id, 0, 1000, 1);
  await expect(write(page, id, 1000, PIECE + 1, 1)).rejects.toThrow("more than");
  await expectOnlyOld(files, "a.mp4");

  id = await begin(page, files, "a.mp4");
  await write(page, id, 0, PIECE, 1);
  await startMain(app);
  await expectOnlyOld(files, "a.mp4");
  // The page after the reload has nothing to do with the video of the one before.
  await expect(write(page, id, 0, 10, 1)).rejects.toThrow("unknown in this window");
  expect(app.errors).toEqual([]);
});

const ends: Array<[string, (electron: ElectronApplication) => Promise<unknown>]> = [
  ["the page crashes", (electron) => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer())],
  ["the program quits", (electron) => electron.evaluate(({ app }) => app.quit())],
];
for (const [what, end] of ends) {
  test(`${what} while a video is written: no part file stays and the older file is unchanged`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-video-"));
    const launched = await launchElectron({ language: "en" });
    try {
      const page = await startMain(launched);
      const files = await makeHarness(launched.app, dir);
      const id = await begin(page, files, "a.mp4");
      await write(page, id, 0, PIECE, 1);
      // Not awaited: the end comes while the pieces are on their way.
      void write(page, id, PIECE, PIECE, 1).catch(() => undefined);
      await end(launched.app).catch(() => undefined);
      await expectOnlyOld(files, "a.mp4");
    } finally {
      await launched.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
}

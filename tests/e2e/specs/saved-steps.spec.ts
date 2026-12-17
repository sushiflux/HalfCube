// What the program keeps of a document that took long to compute, in the real program: after the first opening one encrypted file lies in the data
// folder, the next start takes the steps from it, a damaged file does no harm, and "Leeren" in the settings deletes it. Needs an engine built with
// test commands, which waits before every step it builds (HALFCUBE_TEST_SLOW_STEPS):
//   HALFCUBE_E2E_ENGINE_EXE=<testing engine> node tests/e2e/run.mjs saved-steps
import { test, expect, type Page } from "@playwright/test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EngineClient } from "../../../app/src/engine/client.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { engineExecutable, launchElectron, sizeWindow, type LaunchedElectron } from "../support/electron-app.ts";
import { makeHarness, startMain } from "../support/files.ts";
import { expectNoHorizontalOverflow } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

const STEP_MS = 1200;
let dir = "";
let file = "";
let program: LaunchedElectron | null = null;

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-steps-"));
  file = join(dir, "slow.hcube");
  const client = new EngineClient({ createTransport: () => new NativeTransport({ exe: engineExecutable() }) });
  const hello = await client.start();
  if (hello.engine.testCommands) writeFileSync(file, await createFileEngine(() => client).pack(document(rectangle(3))));
  await client.stop();
  test.skip(!hello.engine.testCommands, "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");
});
test.afterEach(async () => {
  await program?.close();
  program = null;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const folder = () => join(dir, "user", "data", "saved-steps");
const kept = (): string[] => (existsSync(folder()) ? readdirSync(folder()).filter((n) => n.endsWith(".steps")) : []);

/** Starts the program with the data folder of this test, opens the file and waits until its body is computed. */
async function open(lang: Lang): Promise<Page> {
  program = await launchElectron({ language: lang, userDataFolder: join(dir, "user"), env: { HALFCUBE_TEST_SLOW_STEPS: String(STEP_MS) } });
  const page = await startMain(program, lang);
  const files = await makeHarness(program.app, dir);
  await files.answerOpen(file);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("slow.hcube", { timeout: 30_000 });
  await expect(page.getByTestId("timeline-step-f2")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  return page;
}

async function close(): Promise<void> {
  expect(program!.errors).toEqual([]);
  await program!.close();
  program = null;
}

test("a slow document leaves one file, the next start uses it, and a damaged one is replaced", async () => {
  test.setTimeout(180_000);
  await open("de");
  await expect.poll(() => kept().length, { timeout: 20_000 }).toBe(1);
  await close();
  const path = join(folder(), kept()[0]!);
  const bytes = readFileSync(path);
  for (const text of ["slow", "hcube", document(rectangle(3)).documentId]) expect(bytes.includes(Buffer.from(text))).toBe(false);

  await open("de");
  // Only the sketch was built, which is too little to write a file for: the same file lies there again.
  await program!.page.waitForTimeout(6000);
  expect(readFileSync(path).equals(bytes)).toBe(true);
  await close();

  writeFileSync(path, bytes.subarray(0, bytes.length - 10));
  await open("de");
  await expect.poll(() => existsSync(path) && readFileSync(path).length, { timeout: 20_000 }).toBe(bytes.length);
  await close();
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  test(`the settings say how much is kept and delete it (${lang})`, async () => {
    test.setTimeout(120_000);
    const page = await open(lang);
    await sizeWindow(program!.app, page, NARROWEST_WIDTH, 800);
    await expect.poll(() => kept().length, { timeout: 20_000 }).toBe(1);
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-graphics").click();
    const row = page.getByTestId("setting-saved-steps");
    await row.scrollIntoViewIfNeeded();
    const status = page.getByTestId("saved-steps-status");
    await expect(status).toHaveText(lang === "de" ? /^Belegt: / : /^In use: /);
    const below = page.getByTestId("setting-graphics-individual");
    const before = await below.boundingBox();
    await page.getByTestId("saved-steps-clear").click();
    await expect(status).toHaveText(lang === "de" ? "Geleert." : "Emptied.");
    expect(await below.boundingBox()).toEqual(before);
    expect(readdirSync(folder())).toEqual([]);
    await expectNoHorizontalOverflow(page, "the graphics settings with the remembered calculations");
    if (process.env.HALFCUBE_E2E_SHOTS) await page.screenshot({ path: join(process.env.HALFCUBE_E2E_SHOTS, `saved-steps-${lang}.png`) });
    await close();
  });
}

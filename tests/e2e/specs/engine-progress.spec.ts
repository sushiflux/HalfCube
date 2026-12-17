// A document that takes long to compute, in the real program: while it opens, the "still computing" notice says which step the engine is on,
// and the document opens however long all its steps take together; "Abbrechen" closes it again. Needs an engine built with test commands,
// which waits before every step it builds (HALFCUBE_TEST_SLOW_STEPS, set by this spec for the program it starts):
//   HALFCUBE_E2E_ENGINE_EXE=<testing engine> node tests/e2e/run.mjs engine-progress
import { test, expect } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EngineClient } from "../../../app/src/engine/client.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { engineExecutable, launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { makeHarness, readDocument, startMain } from "../support/files.ts";

const STEPS = 15;
const STEP_MS = 700;

/** The sketch and box of the fixtures with construction planes behind them. */
function manySteps(): HalfCubeDocument {
  const doc = document(rectangle(3));
  const planes = Array.from({ length: STEPS - doc.timeline.length }, (_, i): Feature => {
    return { id: `f${50 + i}`, type: "constructionPlane", name: `Plane${i + 1}`, component: "root", visible: false, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: i + 1, unit: "mm" } } };
  });
  return { ...doc, timeline: [...doc.timeline, ...planes] };
}

/** Writes the document as a project file with the engine of this run; false when that engine has no test commands. */
async function writeProject(path: string): Promise<boolean> {
  const client = new EngineClient({ createTransport: () => new NativeTransport({ exe: engineExecutable() }) });
  const hello = await client.start();
  if (hello.engine.testCommands) writeFileSync(path, await createFileEngine(() => client).pack(manySteps()));
  await client.stop();
  return hello.engine.testCommands;
}

let dir = "";
let file = "";
let program: LaunchedElectron | null = null;

test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-progress-"));
  file = join(dir, "long.hcube");
  test.skip(!(await writeProject(file)), "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");
  program = await launchElectron({ language: "de", env: { HALFCUBE_TEST_SLOW_STEPS: String(STEP_MS) } });
});

test.afterEach(async () => {
  await program?.close();
  program = null;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** Opens the file with Ctrl+O and waits for the notice. */
async function openFile(): Promise<void> {
  const page = await startMain(program!, "de");
  const files = await makeHarness(program!.app, dir);
  await files.answerOpen(file);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 10_000 });
}

test("the notice counts the steps while a long document opens, and the document opens", async () => {
  test.setTimeout(120_000);
  await openFile();
  const { page } = program!;
  const title = page.getByTestId("engine-busy-title");
  await expect(title).toHaveText(new RegExp(`^long\\.hcube wird berechnet … \\d+ s · Schritt \\d+ von ${STEPS}$`), { timeout: 5000 });
  const step = async (): Promise<number> => Number(/Schritt (\d+) von/.exec((await title.textContent({ timeout: 500 }).catch(() => "")) ?? "")?.[1] ?? 0);
  const first = await step();
  await expect.poll(step, { timeout: 10_000 }).toBeGreaterThan(first + 2);
  // Everything the user needs while it computes is in the notice: it fits its box and the button stays there.
  expect(await title.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("engine-busy-cancel")).toBeEnabled();
  await expect(page.getByTestId("engine-busy-notice")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId("document-name")).toHaveText("long.hcube");
  expect((await readDocument(page)).timeline).toHaveLength(STEPS);
  await expect(page.getByTestId("timeline-step-f2")).toHaveAttribute("data-state", "ok");
  expect(program!.errors).toEqual([]);
});

test("Abbrechen closes the document again while its steps are being computed", async () => {
  test.setTimeout(120_000);
  await openFile();
  const { page } = program!;
  await expect(page.getByTestId("engine-busy-title")).toContainText(`von ${STEPS}`, { timeout: 5000 });
  await page.getByTestId("engine-busy-cancel").click();
  await expect(page.getByTestId("engine-busy-notice")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId("document-name")).not.toHaveText("long.hcube");
  expect((await readDocument(page)).timeline).toHaveLength(0);
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 20_000 });
});

// Files of earlier format versions in the real program: opened with the window's own command, everything in them is built, saved they are files of the format
// of this program, and opened again they hold the same document. The fixtures were written by the programs and engines of their time
// (tests/fixtures/files/make-files.ts). The last test opens a whole folder of projects and runs only on request:
//   HALFCUBE_E2E_OPEN_FOLDER=<folder> node tests/e2e/run.mjs files-formats
// It works on copies, so nothing in that folder changes.
import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DOCUMENT_FORMAT_PLAIN } from "../../../app/src/engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { builtBodies, computed, troubledSteps } from "../support/components.ts";
import { expect, fileMenu, openMain, saveAs, test, type FilesHarness } from "../support/files.ts";
import { documentOf } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";
import { projectEntry } from "../support/project-file.ts";

const formatOf = (file: string): number => (JSON.parse(projectEntry(file, "manifest.json")) as { formatVersion: number }).formatVersion;

async function openFile(page: Page, files: FilesHarness, name: string): Promise<void> {
  await files.answerOpen(files.path(name));
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText(name, { timeout: 120_000 });
  await computed(page, 300_000);
}

/** What has to be the same after a round trip: everything but the number of the format and the id counter. */
const content = ({ format: _format, nextId: _nextId, ...doc }: HalfCubeDocument) => doc;

for (const [fixture, format, bodies] of [
  ["format-1-box.hcube", 1, ["b1"]],
  ["format-2-face-sketch.hcube", 2, ["b1"]],
  ["format-3-pattern.hcube", 3, ["b1", "b2", "b3", "b4"]],
] as const) {
  test(`a file of format ${format} opens, is saved in the format of this program and opens again with the same content`, async ({ app, files }) => {
    const { page } = app;
    copyFileSync(join(repoRoot, "tests", "fixtures", "files", fixture), files.path("old.hcube"));
    expect(formatOf(files.path("old.hcube"))).toBe(format);
    await openMain(app, "en");
    await openFile(page, files, "old.hcube");
    await expect.poll(() => builtBodies(page)).toEqual([...bodies]);
    expect(await troubledSteps(page)).toEqual([]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    const opened = await documentOf(page);
    expect(opened.components.map((c) => c.id)).toEqual(["root"]);

    await saveAs(page, files, files.path("new.hcube"));
    expect(formatOf(files.path("new.hcube"))).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(formatOf(files.path("old.hcube")), "the old file stays as it was").toBe(format);

    await fileMenu(page, "new");
    await expect.poll(async () => (await documentOf(page)).timeline).toEqual([]);
    await openFile(page, files, "new.hcube");
    await expect.poll(() => builtBodies(page)).toEqual([...bodies]);
    expect(content(await documentOf(page))).toEqual(content(opened));
    expect(app.errors).toEqual([]);
  });
}

const folder = process.env.HALFCUBE_E2E_OPEN_FOLDER;
const projects = folder !== undefined && existsSync(folder) ? readdirSync(folder).filter((n) => n.endsWith(".hcube")) : [];
test.describe("a folder of projects (HALFCUBE_E2E_OPEN_FOLDER)", () => {
  test.skip(projects.length === 0, "HALFCUBE_E2E_OPEN_FOLDER names no folder with projects");
  for (const name of projects) {
    test(`${name} opens: every step is ok, nothing in the console, and it comes back the same after a save`, async ({ app, files }) => {
      test.setTimeout(600_000);
      const { page } = app;
      copyFileSync(join(folder!, name), files.path(name));
      await openMain(app, "en");
      await openFile(page, files, name);
      await expect.poll(async () => (await builtBodies(page)).length, { timeout: 300_000 }).toBeGreaterThan(0);
      expect(await troubledSteps(page)).toEqual([]);
      expect(app.errors, "opened").toEqual([]);
      const opened = await documentOf(page);
      const built = await builtBodies(page);
      test.info().annotations.push({ type: "project", description: `${name}: format ${formatOf(files.path(name))}, ${opened.timeline.length} steps, ${opened.components.length} components, ${built.length} bodies` });
      await saveAs(page, files, files.path("saved.hcube"));
      await fileMenu(page, "new");
      await expect.poll(async () => (await documentOf(page)).timeline.length).toBe(0);
      await openFile(page, files, "saved.hcube");
      await expect.poll(() => builtBodies(page), { timeout: 300_000 }).toEqual(built);
      expect(await troubledSteps(page)).toEqual([]);
      expect(content(await documentOf(page))).toEqual(content(opened));
      expect(app.errors, "saved and opened again").toEqual([]);
    });
  }
});

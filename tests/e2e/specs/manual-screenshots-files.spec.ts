// Captures the figures of the file chapter of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): the File menu,
// the dot on the document tab, the unit of the document, "Save changes?", "already open", a problem message and the recovery dialog.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-files
// Every language runs its own program (inactive window on the secondary monitor, own throw-away data folder); the figures are taken
// through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, with made-up demo data only. The
// native file dialogs are answered by the test. The folder of the throw-away files is replaced by a made-up path in the text of the
// page before a figure is taken, so no real path is ever visible.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import {
  expect,
  extrudeWithDialog,
  fileMenu,
  lockV2,
  makeHarness,
  makeSketchWithRectangle,
  newerFormatFile,
  recoveryContainers,
  saveAs,
  startMain,
  test,
  writeLock,
  type FilesHarness,
} from "../support/files.ts";
import { DOCUMENT_FORMAT } from "../../../app/src/document/types.ts";
import { around, capture, languages, manualDisabled, saver, settle, VIEWPORT, type Lang } from "../support/manual-shots.ts";

/** The path shown instead of the real folder of the throw-away files. */
const SHOWN_FOLDER: Record<Lang, string> = { de: String.raw`C:\Users\Anna\Dokumente\Konstruktion`, en: String.raw`C:\Users\Anna\Documents\Designs` };
const FILE_NAME: Record<Lang, string> = { de: "Halterung.hcube", en: "Bracket.hcube" };

/** Replaces the real folder of the demo files by the made-up one in every text of the page (the page's own data stays). */
async function hideRealFolder(page: Page, realFolder: string, shown: string): Promise<void> {
  await page.evaluate(
    ({ real, shown }) => {
      const variants = [real, real.replace(/\\/g, "/")];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let text = node.nodeValue ?? "";
        for (const v of variants) text = text.split(v).join(shown);
        if (text !== node.nodeValue) node.nodeValue = text;
      }
    },
    { real: realFolder, shown },
  );
}

/** The main window of a program in the look of the manual, with the 1280 x 800 viewport at scale 2. */
async function showMain(launched: LaunchedElectron, lang: Lang): Promise<{ page: Page; cdp: CDPSession }> {
  const { page } = launched;
  await startMain(launched, lang);
  await page.goto(`app://halfcube/index.html?screen=main&lang=${lang}&theme=praezision&mode=light&updates-look=windows`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(2, 2);
  return { page, cdp };
}

test.describe("manual figures: files", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of the file chapter (${lang})`, async () => {
      const dir = mkdtempSync(join(tmpdir(), "halfcube-manual-files-"));
      const save = saver(lang);
      let first: LaunchedElectron | undefined;
      let second: LaunchedElectron | undefined;
      try {
        first = await launchElectron({ language: lang });
        const { page, cdp } = await showMain(first, lang);
        const files: FilesHarness = await makeHarness(first.app, dir);
        const project = files.path(FILE_NAME[lang]);

        // A demo part, saved: the tab shows the file name and no dot.
        await makeSketchWithRectangle(page, 60, 40);
        await extrudeWithDialog(page, "12");
        await saveAs(page, files, project);

        // Figure: the File menu.
        await page.getByTestId("file-menu-button").click();
        await expect(page.getByTestId("file-menu-list")).toBeVisible();
        await settle(page);
        const button = (await page.getByTestId("file-menu-button").boundingBox())!;
        const list = (await page.getByTestId("file-menu-list").boundingBox())!;
        save("datei-menue", await capture(cdp, { x: 0, y: 0, width: Math.max(button.width, list.width) + button.x + 60, height: list.y + list.height + 14 }));
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("file-menu-list")).toHaveCount(0);

        // Figure: the unit of the document (the list of the select field is open).
        if ((await page.getByTestId("units-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
        await page.getByTestId("units-select").click();
        await settle(page);
        const tree = (await page.getByTestId("browser-tree").boundingBox())!;
        const sel = (await page.getByTestId("units-select").boundingBox())!;
        const top = Math.max(0, sel.y - 70);
        save("datei-einheiten", await capture(cdp, { x: tree.x, y: top, width: Math.min(VIEWPORT.width - tree.x, tree.width + 140), height: 300 }));
        await page.getByTestId("unit-option-cm").click();
        await expect(page.getByTestId("units-select")).toHaveAttribute("data-unit", "cm");

        // Figure: the dot on the tab (the change of the unit is an unsaved change).
        await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
        await page.mouse.move(2, 2);
        await settle(page);
        save("datei-tab-punkt", await around(cdp, page.getByTestId("document-tab"), 24));

        // Figure: "Save changes?" (New with unsaved changes).
        await fileMenu(page, "new");
        await expect(page.getByTestId("save-dialog")).toBeVisible();
        await settle(page);
        await hideRealFolder(page, dir, SHOWN_FOLDER[lang]);
        save("datei-speichern-fragen", await around(cdp, page.getByRole("alertdialog"), 14));
        await page.getByTestId("save-confirm").click();
        await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
        await expect.poll(async () => page.getByTestId("document-name").textContent()).not.toBe(FILE_NAME[lang]);

        // Figure: the project is open elsewhere (a lock file of a colleague: made with another key, it names nobody).
        writeLock(project, lockV2(new Uint8Array(32).fill(5), { user: "colleague", host: "OTHER-PC", pid: 4242, since: new Date(Date.now() - 2 * 3600 * 1000) }));
        await files.answerOpen(project);
        await page.keyboard.press("Control+o");
        await expect(page.getByTestId("lock-dialog")).toBeVisible();
        await settle(page);
        await hideRealFolder(page, dir, SHOWN_FOLDER[lang]);
        await page.mouse.move(2, 2);
        save("datei-bereits-geoeffnet", await around(cdp, page.getByRole("alertdialog"), 14));
        await page.getByTestId("lock-cancel").click();
        await expect(page.getByTestId("lock-dialog")).toHaveCount(0);

        // Figure: a project of a newer HalfCube is refused with a complete message.
        const newer = files.path(lang === "de" ? "Zukunft.hcube" : "Future.hcube");
        writeFileSync(newer, newerFormatFile(DOCUMENT_FORMAT + 1, "2027.3.1.1.1"));
        await files.answerOpen(newer);
        await page.keyboard.press("Control+o");
        await expect(page.getByTestId("file-problem")).toBeVisible();
        await settle(page);
        await hideRealFolder(page, dir, SHOWN_FOLDER[lang]);
        await page.mouse.move(2, 2);
        save("datei-fehler-neuere-version", await around(cdp, page.getByTestId("file-problem"), 14));
        await page.getByTestId("problem-close").click();

        // Figure: after a crash, the offer to restore. A new unsaved document is backed up, the program is ended from outside.
        await fileMenu(page, "new");
        await makeSketchWithRectangle(page, 30, 20);
        await expect.poll(() => recoveryContainers(first!.userData).length, { timeout: 30_000 }).toBeGreaterThan(0);
        await first.kill();

        second = await launchElectron({ language: lang, userDataFolder: first.userData });
        const again = await showMain(second, lang);
        await expect(again.page.getByTestId("recovery-dialog")).toBeVisible({ timeout: 30_000 });
        await settle(again.page);
        await again.page.mouse.move(2, 2);
        save("datei-wiederherstellung", await around(again.cdp, again.page.getByRole("dialog").filter({ has: again.page.getByTestId("recovery-dialog") }), 14));
        await again.cdp.detach().catch(() => undefined);
        await cdp.detach().catch(() => undefined);
      } finally {
        await second?.close().catch(() => undefined);
        await first?.close().catch(() => undefined);
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    });
  }
});

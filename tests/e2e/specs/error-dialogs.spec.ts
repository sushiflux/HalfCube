// The failure dialogs of the main window, through the real window and the real clipboard, in German and English (roadmap 1.4, "error dialogs
// complete and copyable"). A command of the program is made to fail (the answer a refused or crashed engine gives, put in front of the command
// registry of the page), then the user's own action is done with the real controls: the failure dialog must show the headline with the code,
// the explaining sentence, the technical line of the command, and "Copy" must put headline, code, sentence, technical line, version and time
// on the clipboard. Nothing may be cut off, and the dialog is the program's own (no window.alert/confirm).
// The inventory of all codes and the words of every family (files, export, updates, settings, 3D view, step dialogs, engine session) are
// checked in tests/unit/errors/error-catalogue.test.ts; the file codes with real files in files-prompts.spec.ts.
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, makeSketchWithRectangle, openMain as openMainWindow, test } from "../support/files.ts";
import { openMain } from "../support/block4.ts";
import { expectNotTruncated } from "../support/layout.ts";
import type { Lang } from "../support/paths.ts";

/** The text the stubbed command answers; the dialog shows it as the technical line. */
const refusal = (id: string): string => `${id}: The engine did not answer, nothing was changed: simulated for the test.`;

/** From now on the commands with these ids answer like a failed engine; every other command runs as before. */
async function failCommands(page: Page, ids: readonly string[]): Promise<void> {
  await page.evaluate(
    ([list]) => {
      const commands = (window as unknown as { __halfcube: { model: { commands: { run: (id: string, params?: unknown, options?: unknown) => Promise<unknown> } } } }).__halfcube.model.commands;
      const original = commands.run.bind(commands);
      commands.run = (id, params, options) =>
        list.includes(id) ? Promise.resolve({ ok: false, error: { code: "engine", message: `${id}: The engine did not answer, nothing was changed: simulated for the test.`, details: {} } }) : original(id, params, options);
    },
    [ids] as const,
  );
}

interface Case {
  code: string;
  /** Parts of the headline (the words of the catalogue around the parameters), per language; all must be in it. */
  title: Record<Lang, readonly string[]>;
  /** The explaining sentence, when the failure has one, per language. */
  text?: Record<Lang, string>;
  /** The command that fails. */
  command: string;
  /** What the user does; the failure dialog comes up. */
  act: (page: Page) => Promise<void>;
  /** Steps before the command is made to fail (a real sketch, for example). */
  prepare?: (page: Page) => Promise<void>;
}

async function openSketch(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
}

const CASES: Case[] = [
  {
    code: "HC-MAIN-008",
    title: { de: ["Die Einheit konnte nicht geändert werden"], en: ["The unit could not be changed"] },
    text: {
      de: "Das Dokument bleibt, wie es war. Warte einen Moment, bis eine laufende Änderung abgeschlossen ist, und wähle die Einheit erneut.",
      en: "The document stays as it was. Wait a moment until a running change has finished, and choose the unit again.",
    },
    command: "document.setUnits",
    act: async (page) => {
      if ((await page.getByTestId("units-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
      await page.getByTestId("units-select").click();
      await page.getByTestId("unit-option-in").click();
    },
  },
  {
    code: "HC-MAIN-018",
    title: { de: ["„", "“ konnte nicht aus- oder eingeblendet werden"], en: ["“", "” could not be hidden or shown"] },
    text: { de: "Das Dokument bleibt, wie es war. Die Einzelheiten stehen unter den technischen Details.", en: "The document stays as it was. The details are under the technical details." },
    command: "origin.setHidden",
    act: async (page) => {
      await page.getByTestId("tree-row-origin").dblclick();
      await page.getByTestId("tree-eye-plane:xz").click();
    },
  },
  {
    code: "HC-MAIN-009",
    title: { de: ["Ansicht 1 konnte nicht gespeichert werden"], en: ["View 1 could not be saved"] },
    text: {
      de: "Das Dokument bleibt, wie es war. Die Kamera lässt sich nicht als Ansicht ablegen; die Einzelheiten stehen unter den technischen Details.",
      en: "The document stays as it was. The camera could not be stored as a view; the details are under the technical details.",
    },
    command: "view.save",
    act: async (page) => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Control+1");
    },
  },
  {
    code: "HC-MAIN-001",
    title: { de: ["Skizze konnte nicht gestartet werden"], en: ["The sketch could not be started"] },
    text: {
      de: "Die Skizze wurde im Dokument angelegt, aber die Engine hat sie nicht geöffnet. Du kannst sie in der Zeitleiste mit Doppelklick erneut öffnen, sobald die Engine bereit ist.",
      en: "The sketch was created in the document, but the engine did not open it. You can open it again with a double-click in the timeline once the engine is ready.",
    },
    command: "sketch.create",
    act: openSketch,
  },
  {
    code: "HC-MAIN-002",
    title: { de: ["Skizze konnte nicht geöffnet werden"], en: ["The sketch could not be opened"] },
    text: {
      de: "Die Skizze wurde nicht geöffnet, das Dokument ist unverändert. Warte einen Moment, bis die Engine bereit ist, und öffne die Skizze mit Doppelklick in der Zeitleiste erneut. Bleibt der Fehler, melde ihn mit „Kopieren“; die Einzelheiten stehen unter den technischen Details.",
      en: "The sketch was not opened and the document is unchanged. Wait a moment until the engine is ready, and open the sketch again with a double-click in the timeline. If the error stays, report it with “Copy”; the details are under the technical details.",
    },
    command: "sketch.edit",
    prepare: async (page) => {
      await makeSketchWithRectangle(page, 30, 20);
    },
    act: async (page) => {
      await page.locator('[data-testid^="timeline-step-"]').first().dblclick();
    },
  },
  {
    code: "HC-MAIN-003",
    title: { de: ["Skizze konnte nicht beendet werden"], en: ["Sketch could not be finished"] },
    text: {
      de: "Beim Beenden der Skizze ist ein Fehler aufgetreten. Prüfe in der Zeitleiste, ob deine Zeichnung noch vollständig ist (ein Doppelklick auf die Skizze öffnet sie), und beende sie bei Bedarf noch einmal. Mit Strg+Z nimmst du die letzte Änderung zurück. Bleibt der Fehler, melde ihn mit „Kopieren“; die Einzelheiten stehen unter den technischen Details.",
      en: "An error occurred while finishing the sketch. Check in the timeline whether your drawing is still complete (a double-click on the sketch opens it), and finish it again if needed. Ctrl+Z takes back the last change. If the error stays, report it with “Copy”; the details are under the technical details.",
    },
    command: "sketch.finish",
    prepare: async (page) => {
      await openSketch(page);
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    },
    act: async (page) => {
      await page.getByTestId("finish-sketch").click();
    },
  },
];

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const words = {
    de: { close: "Schließen", copied: "Kopiert", copy: "Kopieren", unfold: "Details anzeigen" },
    en: { close: "Close", copied: "Copied", copy: "Copy", unfold: "Show details" },
  }[lang];

  test.describe(`failure dialogs of the main window (${lang === "de" ? "German" : "English"})`, () => {
    for (const c of CASES) {
      test(`${c.code}: headline with code, explanation, technical line, copy puts it all on the clipboard`, { tag: "@clipboard" }, async ({ app }) => {
        const page = await openMain(app, lang);
        await c.prepare?.(page);
        await failCommands(page, [c.command]);
        await c.act(page);

        const dialog = page.getByTestId("failure-dialog");
        await expect(dialog).toBeVisible({ timeout: 15_000 });
        // It is the program's own dialog: a modal dialog with a Close button, nothing from the operating system.
        await expect(page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ has: dialog })).toBeVisible();
        const notice = dialog.locator(`[data-error-code="${c.code}"]`);
        await expect(notice).toHaveCount(1);

        const headline = notice.locator("div.min-w-0").first();
        for (const part of c.title[lang]) await expect(headline).toContainText(part);
        await expect(headline).toContainText(`(${c.code})`);
        await expectNotTruncated(headline, `${c.code} headline`);
        // What the headline says, as shown: the copied text must start with exactly this.
        const shown = (await headline.innerText()).replace(/\s+/g, " ").trim();
        expect(shown.endsWith(`(${c.code})`)).toBe(true);

        // A single failure opens with its details unfolded: the explanation (when it has one) and the technical line.
        const toggle = notice.locator("button[aria-expanded]");
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        if (c.text) await expect(notice).toContainText(c.text[lang]);
        await expect(notice).toContainText(refusal(c.command));

        const copy = notice.locator("button[data-copy-state]");
        await expect(copy).toHaveAccessibleName(words.copy);
        await copy.click();
        await expect(copy).toHaveAttribute("data-copy-state", "copied");
        await expect(copy).toHaveAccessibleName(words.copied);
        const copied = await app.readClipboard();
        expect(copied.replace(/\s+/g, " ").startsWith(shown), `the copied text starts with the headline and the code:\n${copied}`).toBe(true);
        if (c.text) expect(copied).toContain(c.text[lang]);
        expect(copied).toContain(refusal(c.command));
        // The last line: the code, the program version, the platform and the time.
        const lastLine = copied.trim().split("\n").at(-1)!;
        expect(lastLine).toMatch(new RegExp(`^${c.code} · v\\d`));
        expect(lastLine.split(" · ").length, "code, version, environment, time").toBe(4);

        // The same copy while folded (the clipboard is emptied first, so the second copy must be the one that fills it).
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(toggle).toHaveAccessibleName(words.unfold);
        await app.electron.evaluate(({ clipboard }) => clipboard.writeText("cleared by the test"));
        await copy.click();
        // The label of the first copy may still show "copied", so the clipboard itself is waited for.
        await expect.poll(() => app.readClipboard(), { message: "Copy while the details are folded copies the same complete text" }).toBe(copied);
        await expect(copy).toHaveAttribute("data-copy-state", "copied");

        await page.getByRole("button", { name: words.close }).click();
        await expect(dialog).toHaveCount(0);
        expect(app.errors.filter((e) => !/engine|Engine/.test(e))).toEqual([]);
      });
    }
  });
}

// ---- failures of the file system, with real files -----------------------------------------------------------------------------------

interface SaveCase {
  code: string;
  /** The place the user chooses in "Save as"; made ready (and later cleaned) by the case. */
  target: (dir: string) => string;
  prepare?: (target: string) => void;
  cleanup?: (target: string) => void;
  /** What the headline says, per language (the file name is part of it). */
  headline: Record<Lang, string>;
  text: Record<Lang, string>;
}

const SAVE_CASES: SaveCase[] = [
  {
    code: "HC-FILE-011",
    target: (dir) => join(dir, "locked.hcube"),
    prepare: (target) => {
      writeFileSync(target, "kept");
      chmodSync(target, 0o444);
    },
    cleanup: (target) => {
      if (existsSync(target)) chmodSync(target, 0o666);
    },
    headline: { de: "locked.hcube konnte nicht gespeichert werden: Keine Schreibrechte", en: "locked.hcube could not be saved: no permission to write" },
    text: {
      de: "Du darfst an dieser Stelle nicht schreiben (die Datei, der Ordner oder das Laufwerk ist schreibgeschützt). Die bisherige Datei ist unverändert, deine Änderungen sind noch im Programm. Wähle „Speichern unter…“ für einen anderen Ort.",
      en: "You may not write at this location (the file, folder or drive is read-only). The previous file is unchanged and your changes are still in the program. Choose “Save as…” for another location.",
    },
  },
  {
    code: "HC-FILE-012",
    target: (dir) => join(dir, "no-such-folder", "part.hcube"),
    headline: { de: "part.hcube konnte nicht gespeichert werden: Dateiname oder Pfad ungültig", en: "part.hcube could not be saved: file name or path not valid" },
    text: {
      de: "Der Dateiname oder der Pfad ist ungültig oder zu lang, oder der Ordner existiert nicht mehr. Deine Änderungen sind noch im Programm. Wähle „Speichern unter…“ mit einem anderen Namen oder Ort.",
      en: "The file name or path is not valid or too long, or the folder no longer exists. Your changes are still in the program. Choose “Save as…” with another name or location.",
    },
  },
];

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const words = {
    de: { copied: "Kopiert", file: "Datei" },
    en: { copied: "Copied", file: "File" },
  }[lang];
  test.describe(`a save the file system refuses, with real files (${lang === "de" ? "German" : "English"})`, () => {
    for (const c of SAVE_CASES) {
      test(`${c.code}: the dialog says what happened and what to do, nothing is lost, Copy puts it all on the clipboard`, { tag: "@clipboard" }, async ({ app, files }) => {
        const { page } = app;
        const target = c.target(files.dir);
        c.prepare?.(target);
        try {
          await openMainWindow(app, lang);
          await makeSketchWithRectangle(page, 30, 20);
          await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
          await files.answerSave(target);
          await page.keyboard.press("Control+Shift+s");

          const notice = page.locator(`[data-testid="file-problem"] [data-error-code="${c.code}"]`);
          await expect(notice).toBeVisible({ timeout: 30_000 });
          const headline = notice.locator("div.min-w-0").first();
          await expect(headline).toContainText(`${c.headline[lang]} (${c.code})`);
          await expectNotTruncated(headline, `${c.code} headline`);
          // What to do: the explaining sentence is there, then the file and the system's own words.
          await expect(notice).toContainText(c.text[lang]);
          await expect(notice).toContainText(`${words.file}: ${target}`);

          const copy = notice.locator("button[data-copy-state]");
          await copy.click();
          await expect(copy).toHaveAttribute("data-copy-state", "copied");
          await expect(copy).toHaveAccessibleName(words.copied);
          const copied = await app.readClipboard();
          for (const part of [`${c.headline[lang]} (${c.code})`, c.text[lang], target]) expect(copied).toContain(part);
          expect(copied.trim().split("\n").at(-1)).toMatch(new RegExp(`^${c.code} · v\\d`));
          // The system's reason is in the copied text too (an error code of the operating system).
          expect(copied).toMatch(/\b(EPERM|EACCES|EROFS|ENOENT|ENOTDIR)\b/);

          await page.getByTestId("problem-close").click();
          await expect(page.getByTestId("file-problem")).toHaveCount(0);
          // Nothing is lost: the document is still the same untitled, unsaved work, and a file that was there is as it was.
          await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
          await expect(page.getByTestId("document-name")).toHaveText(lang === "de" ? "Unbenannt" : "Untitled");
          expect(app.errors).toEqual([]);
        } finally {
          c.cleanup?.(target);
        }
      });
    }
  });
}

// Captures the figures of the parts that come from a file in the user manual (9.61, folder "bilder" of docs/handbuch/de and en): the choice in the import window,
// the signs, the menu of such a part, its properties, the list of new states, the list of one new state and the note for a file that is gone.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-linked
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// files. The native file dialogs are answered by the test; all files lie in a throw-away folder.
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, fileMenu, saveAs, test, type FilesHarness } from "../support/files.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt } from "../support/inspect.ts";
import { around, aroundAll, compose, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle } from "../support/manual-shots.ts";
import { documentOf, run } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const asset = (name: string): string => join(repoRoot, "website", "assets", "parts", name);
/** The program looks by itself at most this often (link-watch.ts). */
const LOOK_WAIT_MS = 31_000;

const words = {
  de: { table: "Beistelltisch", screen: "Monitor", host: "Wohnzimmer", peg: "Zapfen", pin: "Stift", lid: "Deckel", set: "Zum Drucken", bodies: {} as Record<string, string> },
  en: { table: "Side table", screen: "Monitor", host: "Living room", peg: "Peg", pin: "Pin", lid: "Lid", set: "To print", bodies: { Tischplatte: "Table top", Fußplatte: "Base plate", Plattenschrauben: "Plate screws", Bodenring: "Floor ring" } as Record<string, string> },
};

async function open(page: Page, files: FilesHarness, path: string, bodies: number): Promise<void> {
  await files.answerOpen(path);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText(basename(path), { timeout: 30_000 });
  await bodiesBuilt(page, bodies);
}

/** Renames the bodies into the language of the manual and adds boxes, as somebody working on the file would. */
async function edit(page: Page, names: Record<string, string>, boxes: readonly { name: string; x: number; size: number }[]): Promise<void> {
  await page.evaluate(
    ([rename, list]) => {
      type Doc = { timeline: unknown[]; components: { id: string; bodies: { name: string }[] }[] };
      const store = (window as unknown as { __halfcube: { model: { document: { newId(kind: string): string; commit(change: (d: Doc) => Doc): void } } } }).__halfcube.model.document;
      store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, name: rename[b.name] ?? b.name })) })) }));
      for (const box of list) {
        const feature = store.newId("f");
        const body = store.newId("b");
        const q = { value: box.size, unit: "mm" };
        const step = { id: feature, type: "box", name: box.name, component: "root", plane: { kind: "originPlane", plane: "xy" }, center: { x: box.x, y: 0 }, width: q, depth: q, height: q, operation: "newBody", body };
        store.commit((d) => ({ ...d, timeline: [...d.timeline, step], components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { id: body, name: box.name, createdBy: feature, visible: true }] } : c)) }));
      }
    },
    [names, boxes] as const,
  );
}

async function comeBack(page: Page): Promise<void> {
  await page.waitForTimeout(LOOK_WAIT_MS);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

test.describe("manual figures: parts from a file", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(420_000);

  for (const lang of languages) {
    test(`figures of parts from a file (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const w = words[lang];
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const quiet = async (): Promise<void> => {
        await pointerAway(page);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await settle(page);
      };

      try {
        await openMain(app, cdp, lang, "", { rest: true });
        for (const folder of ["Parts", "New", "Room", "Away", "Start"]) mkdirSync(files.path(folder));
        const table = join(files.path("Parts"), `${w.table}.hcube`);
        const screen = join(files.path("Parts"), `${w.screen}.hcube`);
        const base = join(files.path("Start"), "base.hcube");

        // The file of the table, and the same file continued in another way.
        copyFileSync(asset("beistelltisch.hcube"), join(files.path("Start"), "raw.hcube"));
        await open(page, files, join(files.path("Start"), "raw.hcube"), 4);
        await edit(page, w.bodies, []);
        await saveAs(page, files, base);
        await edit(page, {}, [{ name: w.peg, x: 500, size: 60 }, { name: w.pin, x: 700, size: 40 }]);
        await bodiesBuilt(page, 6);
        await saveAs(page, files, table);
        copyFileSync(base, join(files.path("Start"), "other.hcube"));
        await open(page, files, join(files.path("Start"), "other.hcube"), 4);
        await edit(page, {}, [{ name: w.lid, x: -600, size: 120 }]);
        await bodiesBuilt(page, 5);
        await saveAs(page, files, join(files.path("New"), `${w.table}.hcube`));
        // The monitor and a newer state of it.
        copyFileSync(asset("monitor.hcube"), screen);
        copyFileSync(screen, join(files.path("Start"), "screen.hcube"));
        await open(page, files, join(files.path("Start"), "screen.hcube"), 7);
        const size = (await documentOf(page)).parameters.find((p) => p.name === "Bildschirmdiagonale")!;
        await run(page, "parameter.set", { id: size.id, value: "32 in" });
        await bodiesBuilt(page, 7);
        await saveAs(page, files, join(files.path("New"), `${w.screen}.hcube`));
        await fileMenu(page, "new");
        await bodiesBuilt(page, 0);

        const host = join(files.path("Room"), `${w.host}.hcube`);
        await openImport(page, files, table);
        await page.getByTestId("import-target-linked").click();
        await figures.run("datei-teil-einfuegen", async () => {
          await quiet();
          await restImageDone(page);
          save("datei-teil-einfuegen", await around(cdp, page.getByRole("dialog").filter({ has: page.getByTestId("import-dialog") }), 14));
        });
        await runImport(page);
        await bodiesBuilt(page, 6);
        await saveAs(page, files, host);
        await openImport(page, files, screen);
        await page.getByTestId("import-target-linked").click();
        await runImport(page);
        await bodiesBuilt(page, 13);
        const inParts = (await documentOf(page)).components.flatMap((c) => c.bodies) as unknown as { id: string; name: string }[];
        const id = (name: string): string => inParts.find((b) => b.name === name)!.id;
        await run(page, "selectionSet.create", { name: w.set, members: [{ kind: "body", body: id(w.peg) }, { kind: "body", body: id(w.pin) }] });
        await page.keyboard.press("Control+s");
        await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
        const [first, second] = ((await documentOf(page)) as unknown as { links: { component: string }[] }).links.map((l) => l.component) as [string, string];
        const row = (component: string) => page.getByTestId(`tree-row-component:${component}`);
        const sign = (component: string) => page.getByTestId(`tree-linked-component:${component}`);
        const menu = () => page.getByRole("menu").filter({ has: page.getByTestId("component-menu-takeOver") });

        await figures.run("datei-teil-zeichen", async () => {
          await quiet();
          await restImageDone(page);
          const rows = await aroundAll(cdp, [row(first), row(second)], 6);
          const steps = await aroundAll(cdp, [page.getByTestId(`timeline-part-${first}`), page.getByTestId(`timeline-part-expand-${second}`)], 8);
          save("datei-teil-zeichen", await compose(page, cdp, [rows, steps], "column", 16));
        });

        await figures.run("datei-teil-menue", async () => {
          await row(first).click({ button: "right" });
          await expect(menu()).toBeVisible();
          // Away from the first entry, whose list at the side would stand in the picture.
          await page.getByTestId("component-menu-takeOver").hover();
          // The list at the side closes a moment later.
          await page.waitForTimeout(1200);
          await settle(page);
          save("datei-teil-menue", await around(cdp, menu(), 0));
        });
        await page.keyboard.press("Escape");
        await expect(menu()).toHaveCount(0);

        await figures.run("datei-teil-eigenschaften", async () => {
          await row(first).click({ button: "right" });
          await page.getByTestId("component-menu-properties").click();
          await expect(page.getByTestId("component-file")).toContainText(`${w.table}.hcube`);
          await quiet();
          save("datei-teil-eigenschaften", await around(cdp, page.getByRole("dialog").filter({ has: page.getByTestId("component-file") }), 14));
        });
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("component-properties")).toHaveCount(0);

        // Both files change while the project is open.
        copyFileSync(join(files.path("New"), `${w.table}.hcube`), table);
        copyFileSync(join(files.path("New"), `${w.screen}.hcube`), screen);
        await comeBack(page);
        await expect(sign(first)).toHaveAttribute("data-linked-state", "newer", { timeout: 20_000 });
        await expect(sign(second)).toHaveAttribute("data-linked-state", "newer");

        await figures.run("datei-teil-neue-staende", async () => {
          await page.getByTestId("status-linked-newer").click();
          await expect(page.getByTestId("linked-new-list")).toBeVisible();
          await pointerAway(page);
          await settle(page);
          save("datei-teil-neue-staende", await aroundAll(cdp, [page.getByTestId("linked-new-list"), page.getByTestId("status-linked-newer")], 10));
        });
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("linked-new-list")).toHaveCount(0);

        await figures.run("datei-teil-neuer-stand", async () => {
          await sign(first).click();
          await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });
          // No wait for the rest image: the view shows a state nobody has taken over yet.
          await quiet();
          await page.waitForTimeout(1500);
          save("datei-teil-neuer-stand", await around(cdp, page.getByTestId("take-over-window"), 14));
        });
        await page.getByTestId("take-over-leave").click();
        await expect(page.getByTestId("take-over-window")).toHaveCount(0);

        renameSync(table, join(files.path("Away"), `${w.table}.hcube`));
        await comeBack(page);
        await expect(sign(first)).toHaveAttribute("data-linked-state", "missing", { timeout: 20_000 });
        await figures.run("datei-teil-fehlt", async () => {
          await row(first).click({ button: "right" });
          await page.getByTestId("component-menu-takeOver").click();
          await expect(page.getByTestId("take-over-no-file")).toBeVisible({ timeout: 30_000 });
          await quiet();
          save("datei-teil-fehlt", await around(cdp, page.getByTestId("take-over-no-file"), 14));
        });
      } finally {
        figures.finish();
      }
    });
  }
});

// The bill of materials ("Stückliste") and the export of it as a CSV file in the real program: the table with its rows and sums, the unit of the
// mass in its head, sorting, a double-click that picks the body, nothing written to the document; the button "Exportieren…" and the entry of the File menu
// open the one export dialog; the file written through the (stubbed) native save dialog has the byte order mark, the separator and decimal sign of the
// language, protects a formula in a body name and quotes a name with the separator; a cancelled save dialog and a target that cannot be written are
// handled; nothing moves while the dialog says "saved". The sizes are those of the scene below: Block 10 cm³ of brass (84.7 g), a body without material,
// a hidden body.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, saveAs, test, type FilesHarness } from "../support/files.ts";
import { boxOn, documentWith, look, openScene } from "../support/inspect.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, snapshot as layoutOf } from "../support/layout.ts";
import { bodyRow, changeCount, documentOf, openTool, run } from "../support/materials.ts";

type Lang = "en" | "de";
const LANGS: readonly Lang[] = ["en", "de"];

/** The names are those a spreadsheet could misread: a formula and a name with the separator and quotes of both languages. */
const FORMULA_NAME = "=1+1";
const QUOTED_NAME = 'Dübel; "lang", 3';

/** Block (brass, 10 cm³), a body named like a formula (no material, 8 cm³) and a hidden body with a quoted name (no material, 1 cm³). */
function scene(): HalfCubeDocument {
  const doc = documentWith(
    [boxOn("f1", "Block step", [-30, 0], [40, 25, 10], { body: "b1" }), boxOn("f2", "Formula step", [30, 0], [20, 20, 20], { body: "b2" }), boxOn("f3", "Pin step", [0, 40], [10, 10, 10], { body: "b3" })],
    [
      { id: "b1", name: "Block", createdBy: "f1" },
      { id: "b2", name: FORMULA_NAME, createdBy: "f2" },
      { id: "b3", name: QUOTED_NAME, createdBy: "f3", visible: false },
    ],
  );
  return { ...doc, components: doc.components.map((c) => ({ ...c, name: "Part" })) } satisfies HalfCubeDocument;
}

async function start(app: AppUnderTest, lang: Lang, size?: { width: number; height: number }): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), scene(), 3, { lang, scale: 1, ...(size ? { size } : {}) });
  await look(page, [0, 20, 8], [0.45, -0.75, 0.8], 230);
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass", language: lang });
  return page;
}

const decimal = (lang: Lang, text: string): string => (lang === "de" ? text.replace(".", ",") : text);
const table = (page: Page) => page.getByTestId("bom-table");
const cell = (page: Page, bodyId: string, column: number) => page.getByTestId(`bom-row-${bodyId}`).locator("td").nth(column);

/** Opens the export dialog from the bill of materials. */
async function exportFromBom(page: Page): Promise<void> {
  await openTool(page, "bom");
  await expect(table(page)).toBeVisible();
  await page.getByTestId("bom-export").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
  // The table's window has done its part.
  await expect(table(page)).toHaveCount(0);
}

/** Runs the export into `path` (the stubbed save dialog answers with it); returns the bytes of the file. */
async function exportInto(page: Page, files: FilesHarness, path: string): Promise<Buffer> {
  await files.answerSave(path);
  await page.getByTestId("export-run").click();
  await expect(page.getByTestId("export-saved")).toBeVisible();
  expect(existsSync(path)).toBe(true);
  return readFileSync(path);
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

// ---- the table --------------------------------------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`the table lists every body with material, density, volume and mass, and adds up the mass: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang);
    const edits = await changeCount(page);
    await openTool(page, "bom");
    await expect(table(page)).toBeVisible();
    await expect(table(page).locator("tbody tr")).toHaveCount(3);

    // Block: brass 8.47 g/cm³, 10 cm³, 84.7 g (volume and mass are written alike: the length decimals, three significant digits at least, no zeros at the end).
    const block = page.getByTestId("bom-row-b1");
    await expect(block).toContainText(lang === "de" ? "Messing" : "Brass");
    await expect(cell(page, "b1", 5)).toHaveText(decimal(lang, "8.47"));
    await expect(cell(page, "b1", 6)).toHaveText(decimal(lang, "10"));
    await expect(cell(page, "b1", 7)).toHaveText(decimal(lang, "84.7"));
    // The others have no material: no density, no mass, and the row says so; the hidden body is marked and still listed.
    await expect(cell(page, "b2", 4)).toContainText(lang === "de" ? "kein Material" : "no material");
    await expect(cell(page, "b2", 5)).toHaveText("–");
    await expect(cell(page, "b2", 7)).toHaveText("–");
    await expect(page.getByTestId("bom-row-b3")).toHaveAttribute("data-hidden", "true");
    await expect(page.getByTestId("bom-row-b3")).toContainText(lang === "de" ? "ausgeblendet" : "hidden");
    // The sum: three bodies, only the one with a material has a mass, so the sum is no number ("–", never a sum that leaves two bodies out) and says how many bodies
    // are the reason; the note says what is missing in it, and that the mass is that of a full body.
    await expect(page.getByTestId("bom-sum")).toContainText("3");
    await expect(page.getByTestId("bom-sum").locator("td").last()).toHaveText("–");
    await expect(page.getByTestId("bom-sum-missing")).toContainText("2");
    await expect(page.getByTestId("bom-missing")).toContainText("2");
    await expect(page.getByTestId("bom-note")).toBeVisible();
    await expect(table(page).locator("thead th").nth(7)).toContainText("[g]");

    // The window reads and writes nothing.
    expect(await changeCount(page)).toBe(edits);
    await page.getByTestId("bom-close").click();
    await expect(table(page)).toHaveCount(0);
    expect(await changeCount(page)).toBe(edits);
  });
}

test("the unit of the mass in the head and the sum follows the document; a material for the others fills the sum", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await run(page, "document.setMassUnit", { unit: "kg" });
  await openTool(page, "bom");
  await expect(table(page).locator("thead th").nth(7)).toContainText("[kg]");
  // The mass of the one body that has a material, in kilograms (three significant digits at least); the sum waits for a material on the others.
  await expect(cell(page, "b1", 7)).toHaveText("0.0847");
  await expect(page.getByTestId("bom-sum").locator("td").last()).toHaveText("–");
  await page.getByTestId("bom-close").click();
  await run(page, "document.setMassUnit", { unit: "g" });
  // The other two get PLA: 8 cm³ and 1 cm³ at 1.24 g/cm³; the sum is the whole mass and nothing is missing any more.
  await run(page, "body.setMaterial", { bodies: ["b2", "b3"], library: "pla" });
  await openTool(page, "bom");
  await expect(cell(page, "b2", 7)).toHaveText("9.92");
  await expect(cell(page, "b3", 7)).toHaveText("1.24");
  await expect(page.getByTestId("bom-sum").locator("td").last()).toHaveText("95.86");
  await expect(page.getByTestId("bom-missing")).toHaveCount(0);
});

test("a click on a head sorts, a second click turns the order, and nothing in the table moves; a double-click picks the body and closes the window", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await openTool(page, "bom");
  const heads = () => layoutOf(page, { nr: page.getByTestId("bom-sort-nr"), body: page.getByTestId("bom-sort-body"), mass: page.getByTestId("bom-sort-mass"), table: table(page) });
  const before = await heads();
  const bodies = () => table(page).locator("tbody tr").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
  expect(await bodies()).toEqual(["bom-row-b1", "bom-row-b2", "bom-row-b3"]);
  await page.getByTestId("bom-sort-mass").click();
  await expect(page.getByTestId("bom-sort-mass").locator("xpath=ancestor::th")).toHaveAttribute("aria-sort", "ascending");
  await page.getByTestId("bom-sort-mass").click();
  await expect(page.getByTestId("bom-sort-mass").locator("xpath=ancestor::th")).toHaveAttribute("aria-sort", "descending");
  // The body with a mass comes first in the descending order.
  expect((await bodies())[0]).toBe("bom-row-b1");
  await page.getByTestId("bom-sort-body").click();
  await expect(page.getByTestId("bom-sort-body").locator("xpath=ancestor::th")).toHaveAttribute("aria-sort", "ascending");
  expectNothingMoved(before, await heads(), "the heads of the table after sorting", { height: ["table"] });

  // A click marks a row, a double-click picks the body in the view and in the tree.
  await page.getByTestId("bom-row-b2").click();
  await expect(page.getByTestId("bom-row-b2")).toHaveAttribute("aria-selected", "true");
  await expect(table(page)).toBeVisible();
  await page.getByTestId("bom-row-b2").dblclick();
  await expect(table(page)).toHaveCount(0);
  await expect(bodyRow(page, "b2")).toHaveAttribute("aria-selected", "true");
  const selection = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSelection(): { kind: string; bodyId?: string }[] } } }).__halfcube.viewport.getSelection());
  expect(selection.some((s) => s.bodyId === "b2"), JSON.stringify(selection)).toBe(true);
});

test("the table at the narrowest window, in German, is cut off nowhere and the page does not grow", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "de", { width: 960, height: 700 });
  await openTool(page, "bom");
  await expect(table(page)).toBeVisible();
  await expectNoHorizontalOverflow(page, "bill of materials at 960 px");
  const widths = await table(page).evaluate((el) => ({ table: el.scrollWidth, shown: (el.parentElement as HTMLElement).clientWidth }));
  expect(widths.table, `table ${widths.table} px in a ${widths.shown} px window`).toBeLessThanOrEqual(widths.shown + 1);
  // The column heads are whole words (a head is the only text of its column that must not be cut).
  const cut: Record<string, number> = {};
  for (const column of ["nr", "component", "body", "quantity", "material", "density", "volume", "mass"]) {
    cut[column] = await page.getByTestId(`bom-sort-${column}`).locator("span").first().evaluate((el) => el.scrollWidth - el.clientWidth);
  }
  expect(Object.entries(cut).filter(([, px]) => px > 1), `heads that are cut off (column, px): ${JSON.stringify(cut)}`).toEqual([]);
  await expect(page.getByTestId("bom-close")).toBeVisible();
  await expect(page.getByTestId("bom-export")).toBeVisible();
});

// ---- the export -------------------------------------------------------------------------------------------------------------------------------

test("export from the bill of materials, English: comma, decimal point, byte order mark, a formula protected and a name with quotes quoted", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  const edits = await changeCount(page);
  await exportFromBom(page);
  await expect(page.getByTestId("export-format-bom-csv")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("export-count")).toContainText("3");
  await expect(page.getByTestId("export-name")).toHaveText("Part-BOM.csv");

  const target = files.path("bom-en.csv");
  const bytes = await exportInto(page, files, target);
  // The system's save dialog: asked once, for CSV only, starting with the suggested name.
  const call = (await files.calls()).filter((c) => c.kind === "save").at(-1)!;
  expect(call.extensions).toEqual(["csv"]);
  expect(call.defaultPath ?? "").toContain("Part-BOM.csv");
  await expect(page.getByTestId("export-saved")).toContainText("bom-en.csv");

  // EF BB BF, then the text; lines end with CR LF.
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.subarray(3).toString("utf8");
  const lines = text.split("\r\n");
  expect(lines.at(-1)).toBe("");
  const rows = lines.slice(0, -1);
  expect(rows[0]).toBe("No.,Component,Body,Quantity,Material,Density [g/cm³],Volume [cm³],Mass [g],Hidden,Path");
  expect(rows[1]).toBe("1,Part,Block,1,Brass CW614N,8.47,10,84.7,,Part");
  // A name that a spreadsheet would read as a formula gets an apostrophe, never a formula.
  expect(rows[2]).toBe("2,Part,'=1+1,1,,,8,,,Part");
  // A name with the separator and quotes is in quotes with its quotes doubled; the hidden body is marked.
  expect(rows[3]).toBe('3,Part,"Dübel; ""lang"", 3",1,,,1,,yes,Part');
  // Two bodies have no material, so the sum is empty and the row says why (the same words as the sum row of the window).
  expect(rows[4]).toBe(",,Total,3,2 bodies without material,,,,,");
  expect(rows).toHaveLength(5);
  // Nothing of the document changed.
  expect(await changeCount(page)).toBe(edits);
});

test("export from the File menu, German: semicolon, decimal comma, only the chosen bodies; closing the dialog leaves nothing open", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "de");
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-export").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
  // The File menu starts with the first format (3MF) and the shown bodies; the bill of materials is chosen in the list.
  await expect(page.getByTestId("export-format-3mf")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("export-format-bom-csv").click();
  await expect(page.getByTestId("export-format-bom-csv")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("export-name")).toHaveText("Part-Stueckliste.csv");
  // The hidden body is part of the list, with its mark, and not chosen (the dialog opened on a geometry format); choosing it and taking it out again
  // leaves the two shown bodies.
  await expect(page.getByTestId("export-body-b3")).not.toBeChecked();
  await page.getByTestId("export-body-b3").check();
  await expect(page.getByTestId("export-count")).toContainText("3");
  await page.getByTestId("export-body-b3").uncheck();
  await expect(page.getByTestId("export-count")).toContainText("2");

  const target = files.path("stueckliste.csv");
  const bytes = await exportInto(page, files, target);
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const rows = bytes.subarray(3).toString("utf8").split("\r\n").slice(0, -1);
  expect(rows[0]).toBe("Nr.;Komponente;Körper;Anzahl;Material;Dichte [g/cm³];Volumen [cm³];Masse [g];Ausgeblendet;Pfad");
  expect(rows[1]).toBe("1;Part;Block;1;Messing CW614N;8,47;10;84,7;;Part");
  expect(rows[2]).toBe("2;Part;'=1+1;1;;;8;;;Part");
  expect(rows[3]).toBe(";;Summe;2;1 Körper ohne Material;;;;;");
  expect(rows).toHaveLength(4);

  // "Close" after saving, and the dialog is gone.
  await page.getByTestId("export-cancel").click();
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
});

test("the options: another separator, no byte order mark; no body chosen cannot be exported and says why", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await exportFromBom(page);
  await page.getByTestId("export-separator-tab").click();
  await page.getByTestId("export-bom").uncheck();
  const bytes = await exportInto(page, files, files.path("tab.csv"));
  expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
  const rows = bytes.toString("utf8").split("\r\n");
  expect(rows[0]).toBe("No.\tComponent\tBody\tQuantity\tMaterial\tDensity [g/cm³]\tVolume [cm³]\tMass [g]\tHidden\tPath");
  expect(rows[1]).toBe("1\tPart\tBlock\t1\tBrass CW614N\t8.47\t10\t84.7\t\tPart");

  // Nothing chosen: the button is off and the line under the list says so at once (a text with a role, not a colour alone).
  await page.getByTestId("export-none").click();
  await expect(page.getByTestId("export-run")).toBeDisabled();
  await expect(page.getByTestId("export-count")).toHaveAttribute("role", "alert");
  await expect(page.getByTestId("export-count")).not.toHaveText("");
  await page.getByTestId("export-all").click();
  await expect(page.getByTestId("export-run")).toBeEnabled();
});

test("a cancelled save dialog writes nothing and says nothing; a target that cannot be written shows the error with its code and a way to try again", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await exportFromBom(page);
  // Cancelled: no file, no message of saving, no error.
  await files.answerSave(null);
  await page.getByTestId("export-run").click();
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "save").length).toBe(1);
  await expect(page.getByTestId("export-run")).toBeEnabled();
  await expect(page.getByTestId("export-saved")).toHaveCount(0);
  await expect(page.getByTestId("export-retry")).toHaveCount(0);

  // A folder that does not exist: the write fails; the dialog stays, with the error and "Try again".
  const missing = join(files.dir, "no-such-folder", "list.csv");
  await files.answerSave(missing);
  await page.getByTestId("export-run").click();
  await expect(page.getByTestId("export-retry")).toBeVisible();
  expect(existsSync(missing)).toBe(false);
  await expect(page.getByTestId("export-dialog")).toContainText(/HC-EXPORT/);
  // Trying again with a good target works and the error goes.
  const good = files.path("again.csv");
  await files.answerSave(good);
  await page.getByTestId("export-retry").click();
  await expect(page.getByTestId("export-saved")).toBeVisible();
  await expect(page.getByTestId("export-retry")).toHaveCount(0);
  expect(readFileSync(good).length).toBeGreaterThan(50);
});

for (const lang of LANGS) {
  const targets = (page: Page) => layoutOf(page, { formats: page.getByTestId("export-format-bom-csv"), all: page.getByTestId("export-all"), none: page.getByTestId("export-none"), options: page.getByTestId("export-options"), name: page.getByTestId("export-name"), run: page.getByTestId("export-run"), cancel: page.getByTestId("export-cancel") });
  // The button "Cancel" becomes "Close" once the file is saved (its own text, so its width and place at the right edge change by design); nothing else may move.
  test(`nothing moves when the export dialog says "saved": ${lang}`, async ({ app, files }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang, { width: 960, height: 700 });
    await exportFromBom(page);
    const before = await targets(page);
    await exportInto(page, files, files.path("moves.csv"));
    expectNothingMoved(before, await targets(page), `the dialog after "saved" (${lang})`, { all: ["cancel"] });
    await expectNoHorizontalOverflow(page, `the export dialog at 960 px (${lang})`);
  });

  test(`nothing moves when the export dialog shows an error: ${lang}`, async ({ app, files }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang, { width: 960, height: 700 });
    await exportFromBom(page);
    const before = await targets(page);
    await files.answerSave(join(files.dir, "no-such-folder", "list.csv"));
    await page.getByTestId("export-run").click();
    await expect(page.getByTestId("export-retry")).toBeVisible();
    expectNothingMoved(before, await targets(page), `the dialog with an error (${lang})`);
    await expectNoHorizontalOverflow(page, `the export dialog with an error at 960 px (${lang})`);
  });
}

test("save and open: the bill of materials of the opened file is the same", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await run(page, "body.setMaterial", { bodies: ["b2"], library: "steel" });
  const target = files.path("bom.hcube");
  await saveAs(page, files, target);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await documentOf(page)).components.flatMap((c) => c.bodies).length).toBe(0);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await openTool(page, "bom");
  await expect(table(page).locator("tbody tr")).toHaveCount(3, { timeout: 60_000 });
  // The 8 cm³ of steel at 7.85 g/cm³ = 62.8 g; the third body has no material, so the sum stays empty.
  await expect(cell(page, "b2", 7)).toHaveText("62.8");
  await expect(page.getByTestId("bom-sum").locator("td").last()).toHaveText("–");
});

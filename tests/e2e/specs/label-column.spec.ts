// The column of the row names of the function dialogs, through the real window: it measures the real width of the names (German is longer), is between 78 and
// 104 px, never lets a name run into the control beside it or be cut, and never changes while the dialog stays open. Every dialog of the groups "Modify" and
// "Create" that opens at once, in German and English, at the usual width and at the narrowest supported one. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodyShown, box, openFromMenu, openMain } from "../support/block4.ts";
import { FRONT_RIGHT, lookFrom, modelSettled, openModify } from "../support/block5.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

const LANGS = ["de", "en"] as const satisfies readonly Lang[];

/** A dialog and how it is opened: a tool of the group "Modify" (its button or menu entry), or an entry of the menu of the group "Create". */
interface Dialog {
  id: string;
  open(page: Page): Promise<void>;
}
const modify = (tool: string, id = tool): Dialog => ({ id, open: (page) => openModify(page, tool) });
const create = (tool: string): Dialog => ({ id: tool, open: (page) => openFromMenu(page, "create", tool) });

const DIALOGS: Dialog[] = [
  modify("fillet"),
  modify("chamfer"),
  modify("shell"),
  modify("scale"),
  modify("offsetFace", "offset-face"),
  modify("move"),
  modify("draft"),
  modify("replaceFace", "replace-face"),
  modify("splitBody"),
  modify("splitFace"),
  modify("splitSilhouette"),
  modify("align"),
  modify("combine"),
  create("box"),
  create("coil"),
  create("pipe"),
  create("thread"),
];

interface LabelFacts {
  text: string;
  /** The widest line of the name as drawn, and the width of the cell it stands in. */
  textWidth: number;
  cellWidth: number;
  /** How far the name's box and the box of the control beside it overlap, in px (0: they do not touch); null when nothing stands beside the name. */
  overlap: number | null;
  /** The column width the dialog says (px; 78 when it says nothing). */
  column: number;
}

/** Every row name of the open dialog as the window draws it. */
function readLabels(page: Page, dialog: string): Promise<LabelFacts[]> {
  return page.getByTestId(`${dialog}-dialog`).evaluate((root) => {
    const out: LabelFacts[] = [];
    const overlapOf = (a: DOMRect, b: DOMRect): number => {
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return w > 0.5 && h > 0.5 ? w : 0;
    };
    for (const label of root.querySelectorAll<HTMLElement>("[data-row-label]")) {
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect().width;
      const cell = label.getBoundingClientRect();
      const next = label.nextElementSibling ?? label.parentElement?.nextElementSibling ?? null;
      const var_ = Number.parseFloat(getComputedStyle(label).getPropertyValue("--hc-label-w"));
      out.push({
        text: label.textContent ?? "",
        textWidth: text,
        cellWidth: cell.width,
        overlap: next ? overlapOf(cell, next.getBoundingClientRect()) : null,
        column: Number.isFinite(var_) ? var_ : 78,
      });
    }
    return out;
  });
}

for (const lang of LANGS) {
  for (const width of [undefined, NARROWEST_WIDTH] as const) {
    test(`the names of the dialogs fit their column, never run into a control and the column stays still (${lang}${width ? `, ${width} px` : ""})`, async ({ app }) => {
      test.setTimeout(300_000);
      const page = await openMain(app, lang);
      const a = await box(page, { w: 20, d: 20, h: 10 });
      const b = await box(page, { w: 10, d: 10, h: 30, x: 40 });
      await bodyShown(page, a.body);
      await bodyShown(page, b.body);
      await lookFrom(page, [20, 0, 5], FRONT_RIGHT, 110);
      await modelSettled(page);
      if (width !== undefined) {
        const inner = await app.setWidth(width);
        test.info().annotations.push({ type: "width", description: `window ${width} px, page ${inner} px` });
      }
      const failures: string[] = [];
      for (const d of DIALOGS) {
        await d.open(page);
        await expect(page.getByTestId(`${d.id}-dialog`), `${d.id}: the dialog opens`).toBeVisible({ timeout: 15_000 });
        const labels = await readLabels(page, d.id);
        if (labels.length === 0) failures.push(`${d.id}: no row names found`);
        for (const l of labels) {
          if (l.textWidth > l.cellWidth + 0.5) failures.push(`${d.id}: “${l.text}” is ${l.textWidth.toFixed(1)} px wide in a cell of ${l.cellWidth.toFixed(1)} px`);
          if (l.overlap !== null && l.overlap > 0.5) failures.push(`${d.id}: “${l.text}” runs ${l.overlap.toFixed(1)} px into the control beside it`);
          if (l.column < 78 || l.column > 104) failures.push(`${d.id}: the column is ${l.column} px (it is between 78 and 104)`);
        }
        // The column only ever grows with the names of the open dialog: reading it again changes nothing.
        expect(await readLabels(page, d.id), `${d.id}: the names stand still`).toEqual(labels);
        await page.getByTestId(`${d.id}-cancel`).click();
        await expect(page.getByTestId(`${d.id}-dialog`)).toHaveCount(0);
      }
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}

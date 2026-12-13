// The full, copyable message of a failed step (roadmap 3.6): "Show error" in the menu of the red step (timeline and tree) opens the existing
// failure dialog with the headline and the code visible, the details unfolded and the copy button, and the copied text is the complete one. A step
// that works has no such entry; the dialog is German in the German interface.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { lostFaceDocument, openWithDocument } from "../support/timeline-document.ts";

const step = (page: Page, id: string) => page.getByTestId(`timeline-step-${id}`);
const row = (page: Page, id: string) => page.getByTestId(`tree-row-${id}`);

for (const lang of ["en", "de"] as const) {
  test(`a red step has the entry that opens its full message, copyable (${lang === "de" ? "German" : "English"})`, { tag: "@clipboard" }, async ({ app }) => {
    const page = await openWithDocument(app, lostFaceDocument(), `?screen=main&lang=${lang}`, 1);
    await expect(step(page, "f3")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
    const entry = page.getByTestId("edit-menu-showError");

    // Timeline: the entry stands first and is never off.
    await step(page, "f3").click({ button: "right" });
    await expect(entry).toHaveText(lang === "de" ? "Fehler anzeigen" : "Show error");
    await expect(entry).not.toHaveAttribute("aria-disabled", /.*/);
    await entry.click();

    const dialog = page.getByTestId("failure-dialog");
    await expect(dialog).toBeVisible();
    const notice = dialog.locator("[data-error-code]");
    await expect(notice).toHaveAttribute("data-error-code", "HC-STEP-REFERENCE_LOST");
    // The headline names the step, whole (it wraps, it is never cut); the details are unfolded, with the engine's own text.
    await expect(notice).toContainText("Extrusion2");
    await expect(notice.getByText("HC-STEP-REFERENCE_LOST").first()).toBeVisible();
    await expect(notice.getByRole("button", { expanded: true })).toBeVisible();
    const copy = notice.locator("button[data-copy-state]");
    await copy.click();
    await expect(copy).toHaveAttribute("data-copy-state", "copied");
    // The Windows clipboard turns line breaks into CR LF.
    const copied = (await app.readClipboard()).replace(/\r\n/g, "\n");
    expect(copied).toContain("HC-STEP-REFERENCE_LOST");
    expect(copied).toContain("Extrusion2");
    // The copied text is the complete one: the headline with its code, the detail line of the engine and the line with version and time.
    expect(copied.split("\n\n").length).toBeGreaterThanOrEqual(3);
    const shown = (await notice.innerText()).replace(/\s+/g, " ");
    for (const part of copied.split("\n").filter((l) => l.trim() !== "" && !l.includes(" · "))) expect(shown, part).toContain(part.replace(/\s+/g, " ").replace(/ \(HC-STEP-REFERENCE_LOST\)$/, ""));

    await page.getByRole("button", { name: lang === "de" ? "Schließen" : "Close" }).click();
    await expect(dialog).toHaveCount(0);

    // A step that works (and a sketch) has no such entry.
    await step(page, "f2").click({ button: "right" });
    await expect(page.getByTestId("step-menu")).toBeVisible();
    await expect(entry).toHaveCount(0);
    await page.keyboard.press("Escape");

    // The tree: the red body row has it, for the step that failed on the body.
    await expect(row(page, "body:b1")).toHaveAttribute("data-state", "error");
    await row(page, "body:b1").click({ button: "right" });
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(dialog.locator("[data-error-code]")).toHaveAttribute("data-error-code", "HC-STEP-REFERENCE_LOST");
    await page.getByRole("button", { name: lang === "de" ? "Schließen" : "Close" }).click();
    await expect(dialog).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

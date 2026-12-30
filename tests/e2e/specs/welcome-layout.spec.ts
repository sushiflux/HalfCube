// "Nothing moves" on the welcome screen at the narrowest supported width, in German and English: the dialog keeps its
// place and size when the page changes, when the checkbox is ticked and when the "not available" dialog opens on top;
// the page has no horizontal scrollbar and nothing sticks out.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

const words: Record<Lang, { title1: string; titleFeatures: string; title2: string; next: string; back: string; open: RegExp; checkbox: string; infoTitle: string }> = {
  en: {
    title1: "Sketch first, then build.",
    titleFeatures: "Already in here",
    title2: "How do you want to start?",
    next: "Next",
    back: "Back",
    open: /Open or import/,
    checkbox: "Don’t show this at the next start",
    infoTitle: "Not available yet",
  },
  de: {
    title1: "Sketch first, then build.",
    titleFeatures: "Das ist schon drin",
    title2: "Womit möchtest du anfangen?",
    next: "Weiter",
    back: "Zurück",
    open: /Öffnen oder importieren/,
    checkbox: "Beim nächsten Start nicht mehr anzeigen",
    infoTitle: "Noch nicht verfügbar",
  },
};

function panelTargets(page: Page): Targets {
  const panel = page.getByRole("dialog").first();
  const footer = panel.locator("div.border-t").last();
  // The label itself stretches over the free room of the footer (it is invisible); what a user sees is the drawn box and its text.
  const checkbox: Locator = footer.locator("label");
  return {
    panel,
    footer,
    checkboxBox: checkbox.locator("span").first(),
    checkboxText: checkbox.locator("span").last(),
    closeButton: panel.getByRole("button", { name: /Close|schließen/i }).first(),
    sidebarVersion: panel.locator("aside .mono"),
  };
}

for (const lang of ["en", "de"] as const) {
  test(`welcome screen: nothing moves (${lang === "de" ? "German" : "English"}, narrowest width)`, async ({ app }) => {
    const { page } = app;
    const w = words[lang];
    await app.open(`?demo=welcome&lang=${lang}`);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });

    const dialog = page.getByRole("dialog", { name: w.title1 });
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page, "welcome page 1");
    const targets = panelTargets(page);
    const page1 = await snapshot(page, targets);

    // Tick the checkbox: nothing moves.
    await dialog.getByText(w.checkbox).click();
    await expect(dialog.getByRole("checkbox")).toBeChecked();
    expectNothingMoved(page1, await snapshot(page, targets), "checkbox ticked");

    // Page 2 (what this version can do, six area cards): the dialog keeps place and size, the footer and the checkbox stay where they are.
    await dialog.getByRole("button", { name: w.next }).click();
    const features = page.getByRole("dialog", { name: w.titleFeatures });
    await expect(features).toBeVisible();
    await expect(features.getByTestId("welcome-features").locator("button[data-testid^='welcome-area-']")).toHaveCount(6);
    await expectNoHorizontalOverflow(page, "welcome page 2 (features)");
    expectNothingMoved(page1, await snapshot(page, targets), "page 1 to the features page");
    await features.getByRole("button", { name: w.next }).click();
    // Page 3: the same.
    const second = page.getByRole("dialog", { name: w.title2 });
    await expect(second).toBeVisible();
    await expectNoHorizontalOverflow(page, "welcome page 3");
    const page2 = await snapshot(page, targets);
    expectNothingMoved(page1, page2, "page 1 to page 3");

    // The info dialog opens on top: the welcome dialog stays exactly where it is.
    await second.getByRole("button", { name: w.open }).click();
    const info = page.getByRole("dialog", { name: w.infoTitle });
    await expect(info).toBeVisible();
    const withInfo = await snapshot(page, { ...targets, panel: second, footer: second.locator("div.border-t").last() });
    expectNothingMoved(page2, withInfo, "info dialog opens");
    // It is a dialog of ours, centred in the window and not wider than the window.
    const infoBox = await info.boundingBox();
    expect(infoBox, "the info dialog has a box").not.toBeNull();
    if (infoBox) {
      expect(infoBox.x).toBeGreaterThanOrEqual(0);
      expect(infoBox.x + infoBox.width).toBeLessThanOrEqual(innerWidth);
    }
    await expect(info).toContainText(lang === "de" ? "Dateien öffnen geht in dieser Ansicht nicht, weil hier kein Dateidienst läuft" : "Opening files is not possible in this view because no file service runs here");
    await expectNotCut(info);
    await page.keyboard.press("Escape");
    await expect(info).toHaveCount(0);
    expectNothingMoved(page2, await snapshot(page, targets), "info dialog closes");
    expect(app.errors).toEqual([]);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`welcome screen: page 1 shows its picture and needs no scrolling in any language (${mode})`, async ({ app }) => {
    const { page } = app;
    for (const lang of ["de", "en", "es", "fr", "it", "ru"]) {
      await app.open(`?demo=welcome&lang=${lang}&mode=${mode}`);
      await page.setViewportSize({ width: NARROWEST_WIDTH, height: 600 });
      const picture = page.getByTestId("welcome-picture");
      await expect(picture).toBeVisible();
      const facts = await picture.evaluate(async (el) => {
        const url = /url\("(.+?)"\)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "";
        const image = new Image();
        image.src = url;
        await image.decode();
        const viewport = el.closest("section")!.parentElement!;
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const heading = document.querySelector<HTMLElement>(".hc-intro-slogan")!;
        const middle = (r: DOMRect) => r.left + r.width / 2;
        const [title, shot, note] = [box(".hc-intro-slogan"), el.getBoundingClientRect(), box(".hc-intro-note")];
        return { url, width: image.naturalWidth, shown: Math.min(shot.width, (shot.height * image.naturalWidth) / image.naturalHeight), scrolls: viewport.scrollHeight - viewport.clientHeight,
          lines: Math.round(title.height / parseFloat(getComputedStyle(heading).lineHeight)), wide: heading.scrollWidth - heading.clientWidth,
          order: title.bottom <= shot.top && shot.bottom <= note.top, axis: Math.max(Math.abs(middle(title) - middle(shot)), Math.abs(middle(note) - middle(shot))) };
      });
      expect(facts.url, lang).toContain(mode);
      expect(facts.width, `${lang}: sharp on a display scaled to 200 %`).toBeGreaterThanOrEqual(2 * facts.shown);
      expect(facts.scrolls, `${lang}: nothing scrolls`).toBeLessThanOrEqual(0);
      expect(facts.lines, `${lang}: the slogan is one line`).toBe(1);
      expect(facts.wide, `${lang}: the slogan is not cut`).toBeLessThanOrEqual(0);
      expect(facts.order, `${lang}: slogan, picture, note from top to bottom`).toBe(true);
      expect(facts.axis, `${lang}: all three on one axis`).toBeLessThan(1);
    }
    expect(app.errors).toEqual([]);
  });
}

async function expectNotCut(dialog: Locator): Promise<void> {
  // The message text of the info dialog is shown completely: its scroll box needs no scrolling.
  const clipped = await dialog.evaluate((el) => {
    const out: string[] = [];
    for (const node of Array.from(el.querySelectorAll("*"))) {
      if (node.scrollHeight - node.clientHeight > 1 && ["auto", "scroll", "hidden"].includes(getComputedStyle(node).overflowY) && node.clientHeight > 0) {
        out.push(`${node.tagName.toLowerCase()} scrollHeight ${node.scrollHeight} > clientHeight ${node.clientHeight}`);
      }
    }
    return out;
  });
  expect(clipped, "text in the info dialog is cut off").toEqual([]);
}

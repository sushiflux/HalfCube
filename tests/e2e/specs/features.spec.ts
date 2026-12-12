// The feature overview "Was kann HalfCube?": page 2 of the welcome screen (six area cards, the link, a card opens its area), the own dialog
// (areas with counts, entries with key caps, search with hit counts, Esc, focus, nothing moves while switching areas and typing, nothing is
// cut), the link in "About HalfCube", the address keeping the dialog over a reload, German and English. Runs in the Electron program.
// The expected texts come from docs/funktionen/funktionen.json, the file the program reads.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNothingMoved, settleMotion, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH, repoRoot, type Lang } from "../support/paths.ts";

interface Loc {
  de: string;
  en: string;
}
interface Item {
  title: Loc;
  note?: Loc;
  key?: string;
  items?: Item[];
}
interface Area {
  id: string;
  title: Loc;
  summary: Loc;
  items: Item[];
}
const catalogue = JSON.parse(readFileSync(join(repoRoot, "docs", "funktionen", "funktionen.json"), "utf8")) as { areas: Area[] };

const words: Record<Lang, { dialog: string; welcome1: string; page2: string; page3: string; next: string; back: string; allFeatures: string; noMore: string; close: string; aboutTitle: string; allChanges: string; hits: (n: number) => string; entries: (n: number) => string }> = {
  en: {
    dialog: "What can HalfCube do?",
    welcome1: "Sketch first, then build.",
    page2: "What this pre-release can do",
    page3: "How do you want to start?",
    next: "Next",
    back: "Back",
    allFeatures: "Show all features",
    noMore: "Don’t show this at the next start",
    close: "Close the “What can HalfCube do?” window",
    aboutTitle: "About HalfCube",
    allChanges: "Show all changes",
    hits: (n) => (n === 1 ? "1 match" : `${n} matches`),
    entries: (n) => (n === 1 ? "1 entry" : `${n} entries`),
  },
  de: {
    dialog: "Was kann HalfCube?",
    welcome1: "Sketch first, then build.",
    page2: "Was diese Vorabversion kann",
    page3: "Womit möchtest du anfangen?",
    next: "Weiter",
    back: "Zurück",
    allFeatures: "Alle Funktionen anzeigen",
    noMore: "Beim nächsten Start nicht mehr anzeigen",
    close: "Fenster „Was kann HalfCube?“ schließen",
    aboutTitle: "Über HalfCube",
    allChanges: "Alle Änderungen anzeigen",
    hits: (n) => (n === 1 ? "1 Treffer" : `${n} Treffer`),
    entries: (n) => (n === 1 ? "1 Eintrag" : `${n} Einträge`),
  },
};

const dialogOf = (page: Page, lang: Lang) => page.getByRole("dialog", { name: words[lang].dialog });

/** Opens the main window past the welcome screen with the overview already open on an area (through the address, as a reload would). */
async function openDialog(app: AppUnderTest, lang: Lang, area = "sketch"): Promise<void> {
  await app.open(`?screen=main&lang=${lang}&features=${area}`);
  await expect(dialogOf(app.page, lang)).toBeVisible({ timeout: 60_000 });
  await expect(app.page.getByTestId("loading-screen")).toHaveCount(0);
}

/** The welcome screen on page 2. */
async function openWelcomePage2(app: AppUnderTest, lang: Lang): Promise<void> {
  const { page } = app;
  await app.open(`?demo=welcome&lang=${lang}`);
  await page.getByRole("dialog", { name: words[lang].welcome1 }).getByRole("button", { name: words[lang].next }).click();
  await expect(page.getByRole("dialog", { name: words[lang].page2 })).toBeVisible();
}

function dialogTargets(page: Page): Targets {
  return {
    dialog: page.getByTestId("features-dialog"),
    version: page.getByTestId("features-version"),
    search: page.getByTestId("features-search"),
    hits: page.getByTestId("features-hits"),
    areaFirst: page.getByTestId("features-area-sketch"),
    areaLast: page.getByTestId("features-area-general"),
    right: page.getByTestId("features-right"),
    allChanges: page.getByTestId("all-changes-link"),
    close: page.getByTestId("features-close"),
  };
}

/** Nothing in the dialog is cut: no entry, no area row and no text of the right side needs more room than it has. */
async function expectNothingCut(page: Page, label: string): Promise<void> {
  const cut = await page.getByTestId("features-dialog").evaluate((root) => {
    const out: string[] = [];
    const sel = "[data-testid=features-area-sketch],[data-testid=features-area-body],[data-testid=features-area-view],[data-testid=features-area-ui],[data-testid=features-area-install],[data-testid=features-area-general],[data-testid=feature-entry],[data-testid=feature-subentry],[data-testid=features-area-title],[data-testid=features-version],[data-testid=features-hits]";
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(sel))) {
      if (el.scrollWidth - el.clientWidth > 1) out.push(`${el.dataset.testid} scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
    }
    return out;
  });
  expect(cut, `${label}: text is cut off`).toEqual([]);
}

for (const lang of ["en", "de"] as const) {
  const w = words[lang];
  const lc = lang === "de" ? "German" : "English";

  test.describe(`welcome screen page 2 (${lc})`, () => {
    test("has three steps, six area cards with their summaries, the real version and the link", async ({ app }) => {
      const { page } = app;
      await openWelcomePage2(app, lang);
      const panel = page.getByRole("dialog", { name: w.page2 });
      // The step list on the left: three steps, the second one is active.
      const steps = panel.locator("aside li");
      await expect(steps).toHaveCount(3);
      await expect(steps.nth(0)).toHaveAttribute("data-state", "done");
      await expect(steps.nth(1)).toHaveAttribute("data-state", "active");
      await expect(steps.nth(2)).toHaveAttribute("data-state", "todo");
      // Six cards in the order of the changelog, each with its title and the summary from the file.
      const cards = panel.locator("button[data-testid^='welcome-area-']");
      await expect(cards).toHaveCount(6);
      for (const [index, area] of catalogue.areas.entries()) {
        const card = cards.nth(index);
        await expect(card).toHaveAttribute("data-testid", `welcome-area-${area.id}`);
        await expect(card).toContainText(area.title[lang]);
        await expect(card).toContainText(area.summary[lang]);
      }
      // The version line shows the version of the program (the one in the side panel), never a typed-in one.
      const sidebarVersion = (await panel.locator("aside .mono").first().textContent())?.trim() ?? "";
      expect(sidebarVersion).toMatch(/^v\d+\.\d+\.\d+\.\d+\.\d+/);
      await expect(page.getByTestId("welcome-features-version")).toContainText(sidebarVersion);
      const entries = catalogue.areas.reduce((n, a) => n + a.items.length, 0);
      await expect(page.getByTestId("welcome-features-version")).toContainText(lang === "de" ? `${entries} Einträge in 6 Bereichen` : `${entries} entries in 6 areas`);
      await expect(panel.getByRole("button", { name: w.allFeatures })).toBeVisible();
      // The keyboard focus is on "Next".
      await expect(panel.getByRole("button", { name: w.next })).toBeFocused();
      expect(app.errors).toEqual([]);
    });

    test("a card opens the dialog on its area, Esc closes the dialog only", async ({ app }) => {
      const { page } = app;
      await openWelcomePage2(app, lang);
      await page.getByTestId("welcome-area-view").click();
      const dialog = dialogOf(page, lang);
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "view");
      await expect(page.getByTestId("features-area-title")).toHaveText(catalogue.areas[2]?.title[lang] ?? "");
      expect(new URL(page.url()).searchParams.get("features")).toBe("view");
      await expect(page.getByTestId("features-search")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      expect(new URL(page.url()).searchParams.has("features")).toBe(false);
      // The welcome screen is still there, on page 2.
      await expect(page.getByRole("dialog", { name: w.page2 })).toBeVisible();
      expect(app.errors).toEqual([]);
    });

    test(`the link "${w.allFeatures}" opens the dialog on the first area`, async ({ app }) => {
      const { page } = app;
      await openWelcomePage2(app, lang);
      await page.getByTestId("welcome-all-features").click();
      await expect(dialogOf(page, lang)).toBeVisible();
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "sketch");
      // The red corner button closes it as well.
      await page.getByRole("button", { name: w.close }).click();
      await expect(dialogOf(page, lang)).toHaveCount(0);
      await expect(page.getByRole("dialog", { name: w.page2 })).toBeVisible();
    });

    test('"do not show again" works on this page, Back and Next lead to the neighbours', async ({ app }) => {
      const { page } = app;
      await openWelcomePage2(app, lang);
      const panel = page.getByRole("dialog", { name: w.page2 });
      const checkbox = panel.getByRole("checkbox", { name: w.noMore });
      await panel.getByText(w.noMore).click();
      await expect(checkbox).toBeChecked();
      await expect.poll(() => app.settings.read("welcome.hidden")).toBe("1");
      await panel.getByText(w.noMore).click();
      await expect(checkbox).not.toBeChecked();
      await expect.poll(() => app.settings.read("welcome.hidden")).toBeNull();
      await panel.getByRole("button", { name: w.back }).click();
      await expect(page.getByRole("dialog", { name: w.welcome1 })).toBeVisible();
      await page.getByRole("dialog", { name: w.welcome1 }).getByRole("button", { name: w.next }).click();
      await page.getByRole("dialog", { name: w.page2 }).getByRole("button", { name: w.next }).click();
      await expect(page.getByRole("dialog", { name: w.page3 })).toBeVisible();
    });
  });

  test.describe(`dialog "${w.dialog}" (${lc})`, () => {
    test("lists the six areas with their entry counts and shows the entries with key caps", async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang);
      await expect(page.getByTestId("features-search")).toBeFocused();
      for (const area of catalogue.areas) {
        const row = page.getByTestId(`features-area-${area.id}`);
        await expect(row).toContainText(area.title[lang]);
        await expect(row.getByTestId("features-area-count")).toHaveText(String(area.items.length));
      }
      await expect(page.getByTestId("features-area-sketch")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("features-area-meta")).toHaveText(w.entries(catalogue.areas[0]?.items.length ?? 0));
      // The entries of the first area: top-level titles in the file's order.
      const entries = page.getByTestId("features-scroll").getByTestId("feature-entry");
      await expect(entries).toHaveCount(catalogue.areas[0]?.items.length ?? 0);
      await expect(entries.first()).toContainText(catalogue.areas[0]?.items[0]?.title[lang] ?? "");
      await expect(page.getByTestId("features-version")).toContainText(lang === "de" ? "Vorabversion: Stand v" : "Pre-release: as of v");

      // Key caps in the language: "Ctrl+Z, Ctrl+Y" is two caps; German writes Strg, English Ctrl. V is the eye of the
      // selected browser row and comes first because the browser entry stands before undo in the file; the Space bar (repeat last action) stands between them.
      await page.getByTestId("features-area-ui").click();
      const caps = page.getByTestId("features-scroll").getByTestId("feature-key");
      await expect(caps).toHaveText(lang === "de" ? ["V", "Leertaste", "Strg+Z", "Strg+Y"] : ["V", "Space", "Ctrl+Z", "Ctrl+Y"]);
      await page.getByTestId("features-area-general").click();
      await expect(page.getByTestId("features-scroll").getByTestId("feature-key")).toHaveText(
        lang === "de" ? ["Strg+N", "Strg+O", "Strg+S", "Strg+Umschalt+S"] : ["Ctrl+N", "Ctrl+O", "Ctrl+S", "Ctrl+Shift+S"],
      );
      await page.getByTestId("features-area-sketch").click();
      expect(await page.getByTestId("features-scroll").getByTestId("feature-key").allTextContents()).toContain("L");
      await page.getByTestId("features-area-view").click();
      // The view area starts with the command search (S); the named views on the digit keys come right after it.
      await expect(page.getByTestId("features-scroll").getByTestId("feature-key").nth(0)).toHaveText("S");
      await expect(page.getByTestId("features-scroll").getByTestId("feature-key").nth(1)).toHaveText("1–0");
      expect(app.errors).toEqual([]);
    });

    test("nothing moves when the area changes or the search is typed, at the narrowest width; nothing is cut", async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang);
      await app.setWidth(NARROWEST_WIDTH);
      const targets = dialogTargets(page);
      const rest = await snapshot(page, targets);
      await expectNothingCut(page, "first area");
      await expectNoHorizontalOverflow(page, "dialog");

      // Switching through every area replaces only the right side: the window, the search, the hit line, the list and the link keep their place.
      for (const area of catalogue.areas) {
        await page.getByTestId(`features-area-${area.id}`).click();
        await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", area.id);
        expectNothingMoved(rest, await snapshot(page, targets), `area ${area.id}`);
        await expectNothingCut(page, `area ${area.id}`);
      }
      await page.getByTestId("features-area-sketch").click();

      // Typing: the hit line was there before; the first and every further hit count move nothing.
      await page.getByTestId("features-search").pressSequentially("ma", { delay: 40 });
      await expect(page.getByTestId("features-hits")).toContainText(lang === "de" ? "Treffer" : "match");
      expectNothingMoved(rest, await snapshot(page, targets), "typing 'ma'");
      await page.getByTestId("features-search").pressSequentially("ß", { delay: 40 });
      expectNothingMoved(rest, await snapshot(page, targets), "typing 'maß'");
      await expectNothingCut(page, "search maß");
      // No match anywhere: the message sits in the right side, the window stays.
      await page.getByTestId("features-search").fill("qqqq");
      await expect(page.getByTestId("features-none")).toBeVisible();
      await expect(page.getByTestId("features-hits")).toHaveText(w.hits(0));
      expectNothingMoved(rest, await snapshot(page, targets), "no match");
      await page.getByTestId("features-search-clear").click();
      await expect(page.getByTestId("features-hits")).toHaveText("");
      expectNothingMoved(rest, await snapshot(page, targets), "search cleared");
      expect(app.errors).toEqual([]);
    });

    test("search: hit counts per area, areas without a hit are greyed out, hits are marked, clearing returns", async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang, "body");
      // A word that only the area "Sketch" holds (words such as "tangent" are also in the construction tools of "Bodies").
      const word = lang === "de" ? "konzentr" : "concentric";
      await page.getByTestId("features-search").fill(word);
      const total = await page.getByTestId("features-hits").textContent();
      const totalN = Number(/\d+/.exec(total ?? "")?.[0]);
      expect(totalN).toBeGreaterThan(0);
      expect(total).toBe(w.hits(totalN));
      // The per-area counts add up to the total; the areas with count 0 are disabled, the others are not.
      let sum = 0;
      for (const area of catalogue.areas) {
        const row = page.getByTestId(`features-area-${area.id}`);
        const n = Number(await row.getByTestId("features-area-count").textContent());
        sum += n;
        if (n === 0) await expect(row).toBeDisabled();
        else await expect(row).toBeEnabled();
      }
      expect(sum).toBe(totalN);
      // "Körper" has no hit for the word, so the first area with hits is shown; the hit words carry a marker.
      const shown = await page.getByTestId("features-dialog").getAttribute("data-area");
      expect(shown).not.toBe("body");
      const marks = page.getByTestId("features-scroll").getByTestId("feature-hit");
      expect(await marks.count()).toBeGreaterThan(0);
      for (const text of await marks.allTextContents()) expect(text.toLowerCase()).toBe(word);
      // The area header counts hits, not entries.
      const shownArea = catalogue.areas.find((a) => a.id === shown);
      expect(shownArea).toBeDefined();
      const headerHits = Number(/\d+/.exec((await page.getByTestId("features-area-meta").textContent()) ?? "")?.[0]);
      expect(headerHits).toBe(Number(await page.getByTestId(`features-area-${shown}`).getByTestId("features-area-count").textContent()));
      // Clearing: counts are entry counts again, the first choice (body) is back, no markers.
      await page.getByTestId("features-search-clear").click();
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "body");
      await expect(page.getByTestId("features-scroll").getByTestId("feature-hit")).toHaveCount(0);
      await expect(page.getByTestId("features-area-sketch").getByTestId("features-area-count")).toHaveText(String(catalogue.areas[0]?.items.length));
      await expect(page.getByTestId("features-hits")).toHaveText("");
    });

    test("Esc closes, the address keeps the dialog over a reload and the choice of the area", async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang, "view");
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "view");
      await page.getByTestId("features-area-install").click();
      expect(new URL(page.url()).searchParams.get("features")).toBe("install");
      await page.reload();
      await expect(dialogOf(page, lang)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "install");
      await page.keyboard.press("Escape");
      await expect(dialogOf(page, lang)).toHaveCount(0);
      expect(new URL(page.url()).searchParams.has("features")).toBe(false);
    });

    test("keyboard: the focus stays inside, the red close button has a name and a 48 px target, arrow keys choose the area", async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang);
      await expect(page.getByRole("dialog", { name: w.dialog })).toHaveAttribute("aria-modal", "true");
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest("[data-testid='features-dialog']"))).toBe(true);
      }
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press("Shift+Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest("[data-testid='features-dialog']"))).toBe(true);
      }
      // The panel springs in (scale 0.985 to 1): the button's box is scaled while its ::after offset is not, so an early read is short of 48.
      await settleMotion(page);
      const close = page.getByRole("button", { name: w.close });
      const box = await close.evaluate((el) => {
        const after = getComputedStyle(el, "::after");
        return { w: el.getBoundingClientRect().width + 2 * Math.abs(parseFloat(after.left)), h: el.getBoundingClientRect().height + 2 * Math.abs(parseFloat(after.top)) };
      });
      expect(box.w).toBeGreaterThanOrEqual(47.9);
      expect(box.h).toBeGreaterThanOrEqual(47.9);
      // Arrow keys on the area list move and choose.
      await page.getByTestId("features-area-sketch").focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("features-dialog")).toHaveAttribute("data-area", "body");
      await expect(page.getByTestId("features-area-body")).toBeFocused();
    });

    test(`"${w.allChanges}" gives way to the changes dialog`, async ({ app }) => {
      const { page } = app;
      await openDialog(app, lang);
      await page.getByTestId("features-dialog").getByTestId("all-changes-link").click();
      await expect(page.getByTestId("changes-window")).toBeVisible();
      await expect(dialogOf(page, lang)).toHaveCount(0);
      expect(new URL(page.url()).searchParams.has("features")).toBe(false);
      expect(new URL(page.url()).searchParams.get("changes")).toBe("app");
    });
  });

  test.describe(`link in "${w.aboutTitle}" (${lc})`, () => {
    test("sits next to the news link, opens the overview and leaves the About view", async ({ app }) => {
      const { page } = app;
      await app.open(`?screen=main&lang=${lang}&about=info`);
      const about = page.getByRole("dialog", { name: w.aboutTitle });
      await expect(about).toBeVisible({ timeout: 60_000 });
      const link = about.getByTestId("about-features-link");
      await expect(link).toBeVisible();
      await expect(link).toHaveText(w.dialog);
      // Same row as the other links of the Info tab (nothing wraps into a second line, the view keeps its height rule).
      const aboutBefore = await snapshot(page, { about: page.getByTestId("about-dialog"), panes: page.getByTestId("about-panes") });
      const news = about.getByTestId("update-news-link");
      if ((await news.count()) > 0) {
        const a = await link.boundingBox();
        const b = await news.boundingBox();
        expect(a && b && Math.abs(a.y - b.y)).toBeLessThan(2);
      }
      const linkBox = await link.boundingBox();
      const rowEnd = (await about.getByTestId("about-info").boundingBox())!;
      expect(linkBox && linkBox.x + linkBox.width).toBeLessThanOrEqual(rowEnd.x + rowEnd.width);
      expect(aboutBefore.scrollWidth).toBe(aboutBefore.clientWidth);
      await link.click();
      await expect(dialogOf(page, lang)).toBeVisible();
      await expect(page.getByRole("dialog", { name: w.aboutTitle })).toHaveCount(0);
      const url = new URL(page.url());
      expect(url.searchParams.get("features")).toBe("sketch");
      expect(url.searchParams.has("about")).toBe(false);
      await page.keyboard.press("Escape");
      await expect(dialogOf(page, lang)).toHaveCount(0);
      expect(app.errors).toEqual([]);
    });

    test("with the update slot the three links stay in one row and the About view keeps its height", async ({ app }) => {
      const { page } = app;
      const heights: number[] = [];
      for (const scenario of ["uptodate", "found", "failed"]) {
        await app.open(`?screen=main&lang=${lang}&about=info&updates-demo=${scenario}&updates-auto=off`);
        const about = page.getByRole("dialog", { name: w.aboutTitle });
        await expect(about).toBeVisible({ timeout: 60_000 });
        await expect(page.getByTestId("update-slot")).toBeVisible();
        // The panel also moves 10 px while it springs in; the three boxes are read one after the other, so wait for it to rest.
        await settleMotion(page);
        const links = ["update-news-link", "about-features-link", "update-settings-link"].map((id) => about.getByTestId(id));
        const boxes = [];
        for (const link of links) {
          await expect(link).toBeVisible();
          boxes.push(await link.boundingBox());
        }
        const ys = boxes.map((b) => b?.y ?? -1);
        expect(Math.max(...ys) - Math.min(...ys), `links of ${scenario} wrap into a second row`).toBeLessThan(2);
        const info = (await about.getByTestId("about-info").boundingBox())!;
        const last = boxes[2]!;
        expect(last.x + last.width, "the last link sticks out of the Info tab").toBeLessThanOrEqual(info.x + info.width);
        heights.push((await snapshot(page, { dialog: page.getByTestId("about-dialog") })).boxes.dialog?.height ?? 0);
      }
      // The slot has a reserved height: the three states give the same dialog height.
      expect(new Set(heights.map((h) => Math.round(h))).size, `dialog heights ${heights.join(", ")}`).toBe(1);
    });
  });
}

// The menu "Analysis" and the panels of the analyses: every kind in its group, nothing cut, the properties inside the browser at the normal and at the smallest
// window, and the colour bar beside the navigation bar, in both languages.
import { expect, test } from "../support/fixtures.ts";
import { addAnalysis, entries, idle, openScene, overlapScene, setSettings } from "../support/inspect.ts";
import { expectNotTruncated } from "../support/layout.ts";
import { openTool } from "../support/tools.ts";

const GROUPS = {
  faces: ["zebra", "curvatureMap", "environmentMap", "draft", "minRadius", "accessibility"],
  bodies: ["section", "interference", "centerOfMass", "meshFaceGroups"],
  curves: ["curvatureComb", "isocurves"],
} as const;
const KINDS = ["interference", "centerOfMass", "draft", "minRadius", "environmentMap", "isocurves", "accessibility", "section"] as const;

/** The page of the smallest window the program allows (960 x 600 with its frame). */
const SMALLEST = { width: 944, height: 561 };
const NORMAL = { width: 1280, height: 800 };

for (const lang of ["de", "en"] as const) {
  test(`${lang}: the menu offers every kind in its group, with a reason where one cannot be used, and nothing is cut`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { lang, scale: 1 });
    await openTool(page, "inspect", "analysis");
    const menu = page.getByTestId("analysis-kind-menu");
    for (const [group, kinds] of Object.entries(GROUPS)) {
      const items = menu.getByTestId(`analysis-group-${group}`).getByRole("menuitem");
      expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).toEqual(kinds.map((k) => `analysis-new-${k}`));
      // The words, not the button: the text of its tooltip counts to the button's height although it is not shown.
      for (const k of kinds) await expectNotTruncated(page.getByTestId(`analysis-new-${k}`).locator("span").last(), k);
    }
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(NORMAL.width);
    expect(box.y + box.height).toBeLessThanOrEqual(NORMAL.height);
    expect(await menu.innerText()).not.toMatch(/Kollision|collision/i);

    // Without a mesh there are no face groups: the entry says why and does nothing.
    const groups = page.getByTestId("analysis-new-meshFaceGroups");
    await expect(groups).toHaveAttribute("aria-disabled", "true");
    await expect(groups).toHaveAttribute("data-tip", lang === "de" ? /Importiere zuerst/ : /Import an STL or OBJ file first/);
    await groups.dispatchEvent("click");
    expect(await entries(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  for (const size of [NORMAL, SMALLEST]) {
    test(`${lang}, ${size.width} x ${size.height}: the properties of every kind stay inside the browser and the window does not scroll`, async ({ app }) => {
      test.setTimeout(180_000);
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { lang, scale: 1, size });
      for (const kind of KINDS) {
        const id = await addAnalysis(page, kind);
        if (kind === "interference") {
          await setSettings(page, id, { showTouching: true });
          await expect(page.getByTestId("analysis-interference-touching-list")).toBeVisible();
        }
        await idle(page);
        const facts = await page.evaluate(() => {
          const bottom = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().bottom;
          const aside = document.querySelector('[data-testid="analysis-properties"]')!.closest("aside")!.getBoundingClientRect();
          const root = document.scrollingElement!;
          return { panel: Math.max(bottom("analysis-properties"), bottom("analysis-hint")), browser: aside.bottom, scrolls: root.scrollHeight - root.clientHeight };
        });
        expect.soft(facts.panel - facts.browser, `${kind}: how far the panel runs out of the browser at the bottom, ${JSON.stringify(facts)}`).toBeLessThanOrEqual(0.5);
        expect.soft(facts.scrolls, `${kind}: how far the window scrolls`).toBe(0);
        // The entry that was just made can be seen in the tree, with its eye.
        await expect.soft(page.getByTestId(`tree-row-analysis:${id}`), `${kind}: the row of the new entry`).toBeInViewport({ ratio: 0.9, timeout: 1500 });
      }
      expect(app.errors).toEqual([]);
    });
  }

  test(`${lang}: the colour bar covers no button of the navigation bar`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), overlapScene(), 4, { lang, scale: 1 });
    for (const kind of ["draft", "minRadius", "accessibility"] as const) {
      await addAnalysis(page, kind);
      const bar = (await page.getByTestId("analysis-legend").boundingBox())!;
      const covered = await page.locator("[data-testid^='nav-']").evaluateAll(
        (els, b) =>
          els
            .filter((e) => e.tagName === "BUTTON")
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && r.left < b.x + b.width && r.right > b.x && r.top < b.y + b.height && r.bottom > b.y;
            })
            .map((e) => e.getAttribute("data-testid")),
        bar,
      );
      expect.soft(covered, `${kind}: buttons under the colour bar`).toEqual([]);
    }
    expect(app.errors).toEqual([]);
  });
}

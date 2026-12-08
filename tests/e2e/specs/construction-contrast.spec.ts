// Contrast of what the extended construction tools and the coordinate system add, in every theme, light and dark (the seven themes: Praezision, Skizze,
// Graphit, Blaupause, Kontrast, Farbsicher, Daemmerung): the real, rendered colours (getComputedStyle, composited over the real backgrounds) of the bar that
// pages through crossings (its position text, its border), the hint line under it, the warning card and the failure card under the dialog, the message under
// a wrong share, and of the coordinate system's letters on their discs (at rest, under the pointer, selected) and its tag in the 3D view. Targets: 4.5:1 for
// text and 3:1 for the parts of the interface that carry meaning; the High-contrast theme must reach 7:1 for text.
import { expect, test } from "../support/fixtures.ts";
import { openMain } from "../support/block4.ts";
import { readContrast, type ContrastResult, type ContrastTarget } from "../support/contrast.ts";
import { settleMotion } from "../support/layout.ts";
import {
  acrossPoints,
  apartPoints,
  boxEdge,
  buildScene,
  circlePoints,
  clickThe,
  curveOf,
  cylinderRim,
  edgeOf,
  frameFree,
  makeSystem,
  readyToConfirm,
  rimOf,
  startTool,
  CYL,
  type V3,
} from "../support/construction-more.ts";
import { clientNow } from "../support/faces.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the crossing bar, the cards, the message, the system's letters and tag: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(240_000);
      const page = await openMain(app, "en", `&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const ui = theme === "kontrast" ? 4.5 : 3;
      const results: ContrastResult[] = [];
      const measure = async (targets: ContrastTarget[]) => {
        await settleMotion(page);
        results.push(...(await readContrast(page, targets)));
      };
      const scene = await buildScene(page);

      // The bar with two crossings, its hint, and the bar at none with the failure card.
      await startTool(page, "twoCurves");
      await frameFree(page);
      await clickThe(page, curveOf(scene, scene.circle), circlePoints());
      await clickThe(page, curveOf(scene, scene.across), acrossPoints());
      await readyToConfirm(page);
      await measure([
        { name: "crossing bar: the position text", selector: "[data-testid='browse-position'] span[aria-hidden='true']:not([data-reserve])", need: text },
        { name: "crossing bar: its frame", selector: "[data-testid='construction-which']", border: true, need: ui },
        { name: "hint under the bar", selector: "[data-testid='construction-hint']", need: text },
      ]);
      await page.getByTestId("construction-curve2-clear").click();
      await clickThe(page, curveOf(scene, scene.apart), apartPoints());
      await expect(page.getByTestId("construction-failure")).toBeVisible();
      await measure([
        { name: "bar at none: the position text", selector: "[data-testid='browse-position'] span[aria-hidden='true']:not([data-reserve])", need: text },
        { name: "failure card: its text", selector: "[data-testid='construction-failure']", need: text },
        { name: "hint at none", selector: "[data-testid='construction-hint']", need: text },
      ]);
      await page.getByTestId("construction-cancel").click();

      // The warning card of a point beyond the end of the curve.
      await startTool(page, "normalToCurve");
      await frameFree(page);
      await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      await clickThe(page, rimOf(scene), cylinderRim());
      await readyToConfirm(page);
      await measure([{ name: "warning card: its text", selector: "[data-testid='construction-warning']", need: text }]);
      await page.getByTestId("construction-cancel").click();

      // The message under a wrong share.
      await startTool(page, "pointAlongPath");
      await frameFree(page);
      await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      await clickThe(page, edgeOf(scene, "top-right"), boxEdge.topRight());
      await readyToConfirm(page);
      const fraction = page.getByTestId("construction-fraction");
      await fraction.click();
      await fraction.press("Control+a");
      await fraction.pressSequentially("7");
      await expect(page.getByTestId("construction-hint")).toHaveAttribute("data-invalid", "true");
      await measure([
        { name: "message under a wrong share", selector: "[data-testid='construction-hint']", need: text },
        { name: "the wrong share's number", selector: "[data-testid='construction-fraction']", need: text },
      ]);
      await page.getByTestId("construction-cancel").click();

      // The coordinate system: the letters on their discs at rest, under the pointer and selected, and the tag.
      const system = await makeSystem(page, scene);
      await page.mouse.move(2, 2);
      const disc = (axis: string) => `[data-testid='ucs-${system}-disc-${axis}']`;
      await measure([
        { name: "system: letter X at rest", selector: disc("x"), need: text },
        { name: "system: letter Y at rest", selector: disc("y"), need: text },
        { name: "system: letter Z at rest", selector: disc("z"), need: text },
        { name: "system: the tag", selector: `[data-testid='ucs-${system}-tag']`, need: text },
      ]);
      await frameFree(page);
      const onAxis: V3 = [CYL.x + 20, CYL.y, CYL.h];
      const a = await clientNow(page, onAxis);
      await page.mouse.move(a.x, a.y, { steps: 4 });
      await expect(page.getByTestId(`ucs-${system}-disc-x`)).toHaveAttribute("data-state", "hover");
      await measure([
        { name: "system: letter X under the pointer", selector: disc("x"), need: text },
        { name: "system: the tag with the part's name", selector: `[data-testid='ucs-${system}-tag']`, need: text },
      ]);
      await page.mouse.down();
      await page.mouse.up();
      await page.mouse.move(2, 2);
      await expect(page.getByTestId(`ucs-${system}-disc-x`)).toHaveAttribute("data-state", "selected");
      await measure([{ name: "system: letter X selected", selector: disc("x"), need: text }]);

      const failed = results.filter((r) => !r.reportOnly && r.ratio < r.need);
      test.info().annotations.push({ type: "pairs", description: results.map((r) => `${r.name}: ${r.ratio.toFixed(2)} (need ${r.need}) ${r.foreground} on ${r.background}`).join("\n") });
      expect(failed.map((r) => `${r.name}: ${r.ratio.toFixed(2)} < ${r.need} (${r.foreground} on ${r.background})`)).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}

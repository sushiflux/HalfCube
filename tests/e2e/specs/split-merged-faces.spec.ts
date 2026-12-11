// A face that is one face after two boxes were joined (the two coplanar tops became one) is chosen in the dialog of "Split face" and "Split along silhouette":
// the whole merged face shows the selection look, not only the part under the pointer, and a second click on any part of it takes it out of the choice again.
// The real program, both languages; the colours of the finished rest picture decide (a hover or a half-lit face would leave one of the two halves unchanged). The
// rest picture is the same every time, so "as before" means within 2 levels and the selection tint (about 17 levels on this face) is well above that.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, openMain } from "../support/block4.ts";
import { FRONT_RIGHT, lookFrom, modelSettled, openModify } from "../support/block5.ts";
import { colourAt, picture, type V3 } from "../support/inspect.ts";
import { colourDistance, type Rgb } from "../support/png.ts";

/** One point on each of the two halves of the merged top face (z = 10), far from the seam at x = 10. */
const LEFT: V3 = [-4, 3, 10];
const RIGHT: V3 = [24, 3, 10];

/** Two boxes of 20 x 20 x 10 mm side by side (x from -10 to 30) joined into one body: their tops are one face. */
async function joined(page: Page): Promise<string> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  await box(page, { w: 20, d: 20, h: 10, x: 20 }, { operation: "join", targets: [a.body] });
  await bodyShown(page, a.body);
  await modelSettled(page);
  await lookFrom(page, [10, 0, 5], FRONT_RIGHT, 95);
  return a.body;
}

/** The colours of the two halves in the finished rest picture. */
async function halves(page: Page): Promise<{ left: Rgb; right: Rgb }> {
  const shot = await picture(page);
  return { left: await colourAt(page, shot, LEFT), right: await colourAt(page, shot, RIGHT) };
}

for (const lang of ["en", "de"] as const) {
  for (const tool of ["splitFace", "splitSilhouette"] as const) {
    test(`${tool}: a merged face shows the selection on all of it and leaves it with one more click (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      const body = await joined(page);
      // The joined body has one face per side: the seam at x = 10 is gone.
      const faces = await page.evaluate((id) => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; faces: unknown[] }[] } } } }).__halfcube.model.getModelView().bodies.find((b) => b.id === id)?.faces.length, body);
      expect(faces, "faces of the joined body (all six sides of the long block are one face each)").toBe(6);

      await openModify(page, tool);
      const before = await halves(page);
      await clickWorld(page, LEFT, "face");
      const chosen = await halves(page);
      const { left, right } = chosen;
      expect(colourDistance(left, before.left), "the half under the click changes").toBeGreaterThan(10);
      expect(colourDistance(right, before.right), "the other half of the merged face changes too").toBeGreaterThan(10);
      expect(colourDistance(left, right), "both halves show the same selection colour").toBeLessThan(4);

      // A click on the other half is a click on the same face: it leaves the choice, both halves are as before.
      await clickWorld(page, RIGHT, "face");
      const again = await halves(page);
      expect(colourDistance(again.left, before.left), "left half after the second click").toBeLessThan(3);
      expect(colourDistance(again.right, before.right), "right half after the second click").toBeLessThan(3);
      expect(app.errors).toEqual([]);
    });
  }
}

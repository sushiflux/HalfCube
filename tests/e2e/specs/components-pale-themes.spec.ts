// What belongs to the other components is pale while one component is active: in every theme, light and dark, most of what tells a body from the empty space behind it
// is gone, and it stays just visible. In the real program with the real engine. The colours are read on the face towards the viewer and compared with the same place
// without the body, so the measure is the same on a light and on a dark background.
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { must } from "../support/block4.ts";
import { activate, mixedDocument, pointOf } from "../support/components.ts";
import { expect, test } from "../support/fixtures.ts";
import { restImageDone } from "../support/manual-shots.ts";
import { colourDistance, meanColour, type Rgb } from "../support/png.ts";
import { openWithDocument } from "../support/timeline-document.ts";
import { shootHost } from "../support/viewport.ts";

const LID_FRONT = [95, 0, 10] as [number, number, number];

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const theme of themeKeys) {
  test(`an inactive component is clearly paler than an active one, theme ${theme}`, async ({ app }) => {
    test.setTimeout(120_000);
    for (const mode of ["light", "dark"] as const) {
      const page = await openWithDocument(app, mixedDocument(), `?screen=main&lang=en&theme=${theme}&mode=${mode}`, 4);
      await page.evaluate(() => {
        const v = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(p: object, animate: boolean): void } } }).__halfcube.viewport;
        v.setCameraPose({ ...v.getCameraPose(), target: [40, 25, 10], eye: [150, -260, 260], up: [0, 0, 1], orthoHeight: 190 }, false);
      });
      const lid = async (): Promise<Rgb> => {
        await page.mouse.move(2, 2);
        await restImageDone(page);
        const shot = await shootHost(page), at = shot.at(await pointOf(page, LID_FRONT));
        return meanColour(shot.image, at.x, at.y, 3);
      };
      const solid = await lid();
      await activate(page, "c1");
      const pale = await lid();
      await must(page, "body.setVisible", { bodies: ["b2"], visible: false });
      const empty = await lid();
      const left = colourDistance(pale, empty) / colourDistance(solid, empty);
      const text = (c: Rgb): string => c.map((v) => Math.round(v)).join("/");
      console.log(`[pale] ${theme} ${mode}: solid ${text(solid)}, pale ${text(pale)}, empty ${text(empty)}, left ${left.toFixed(2)}`);
      expect(colourDistance(solid, empty), `${mode}: the solid body stands out`).toBeGreaterThan(12);
      expect(left, `${mode}: at most half of it is left`).toBeLessThanOrEqual(0.5);
      expect(left, `${mode}: the pale body is still there`).toBeGreaterThan(0.05);
    }
  });
}

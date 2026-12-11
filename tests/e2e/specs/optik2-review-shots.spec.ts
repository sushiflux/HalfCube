// Pictures and numbers for the second look round of the 3D view: the tint of a hovered or selected face on light bodies, the brightness of the
// studio around the metals, and the axis tags next to the bodies. NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set
// to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- optik2-review-shots
// Per backend (default and WebGL2), theme ("Präzision", "Graphit") and mode it writes pictures of six bodies (no look of its own, white plastic,
// aluminium, black rubber, brass, copper) at rest, with their top faces selected, hovered, plus the axis tags over a body at the origin, and one
// JSON file with the measured contrast of the selected and hovered top face against the same face at rest.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { expect, test } from "../support/files.ts";
import { boxOn, documentWith, look, openScene, picture, renderers, backendLabel, colourAt } from "../support/inspect.ts";
import { encodePng, type Rgb } from "../support/png.ts";
import { run, setHover, setSelection } from "../support/materials.ts";
import type { Page } from "@playwright/test";
import type { V3 } from "../support/section.ts";

const outDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const FRONT: V3 = [0.45, -0.75, 0.8];

const SIX = [
  { id: "b1", name: "Standard", library: null },
  { id: "b2", name: "Weiss", library: "plasticwhite" },
  { id: "b3", name: "Aluminium", library: "aluminium" },
  { id: "b4", name: "Schwarz", library: "rubberblack" },
  { id: "b5", name: "Messing", library: "brass" },
  { id: "b6", name: "Kupfer", library: "copper" },
] as const;
const X = (i: number): number => (i - 2.5) * 44;
const HEIGHT = 24;

const hex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

async function topFace(page: Page, world: V3): Promise<unknown> {
  return page.evaluate((p) => {
    const vp = (window as unknown as { __halfcube: { viewport: { worldToClient(p: number[]): { x: number; y: number } | null; surfaceAt(x: number, y: number): { bodyId: string; faceId: number } | null } } }).__halfcube.viewport;
    const at = vp.worldToClient(p);
    const hit = at ? vp.surfaceAt(at.x, at.y) : null;
    return hit ? { kind: "face", bodyId: hit.bodyId, faceId: hit.faceId } : null;
  }, world);
}

test.describe("pictures of the second look round", () => {
  test.skip(outDir === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.beforeEach(() => test.setTimeout(600_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  for (const renderer of renderers) {
    for (const [theme, mode] of [["praezision", "light"], ["praezision", "dark"], ["graphit", "light"], ["graphit", "dark"]] as const) {
      test(`bodies, tint and axis tags: ${backendLabel(renderer)} ${theme} ${mode}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        const doc = documentWith(
          SIX.map((b, i) => boxOn(`f${i + 1}`, `${b.name} step`, [X(i), 0], [30, 30, HEIGHT], { body: b.id })),
          SIX.map((b, i) => ({ id: b.id, name: b.name, createdBy: `f${i + 1}` })),
        );
        await openScene(app, cdp, doc, SIX.length, { mode, theme, lang: "de", renderer });
        for (const b of SIX) if (b.library) await run(page, "body.setAppearance", { bodies: [b.id], library: b.library, language: "de" });
        // The origin tags are out of the way here (they are looked at in the second scene).
        await look(page, [0, 0, 12], FRONT, 380);
        mkdirSync(outDir, { recursive: true });
        const name = (what: string) => join(outDir, `optik2-${theme}-${mode}-${renderer}-${what}.png`);
        const shoot = async (what: string) => {
          const shot = await picture(page);
          writeFileSync(name(what), encodePng(shot.image));
          return shot;
        };

        const top = (i: number): V3 => [X(i), 0, HEIGHT];
        const rest = await shoot("ruhe");
        const restColours = await Promise.all(SIX.map((_, i) => colourAt(page, rest, top(i), 3)));
        const refs = await Promise.all(SIX.map((_, i) => topFace(page, top(i))));
        expect(refs.every((r) => r !== null)).toBe(true);

        await setSelection(page, refs);
        const selected = await shoot("flaeche-gewaehlt");
        const selectedColours = await Promise.all(SIX.map((_, i) => colourAt(page, selected, top(i), 3)));
        await setSelection(page, SIX.map((b) => ({ kind: "body", bodyId: b.id })));
        await shoot("koerper-gewaehlt");
        await setSelection(page, []);

        const hovered: Rgb[] = [];
        for (const [i] of SIX.entries()) {
          await setHover(page, refs[i]);
          const shot = await picture(page);
          hovered.push(await colourAt(page, shot, top(i), 3));
          if (i === 0 || i === 1) writeFileSync(name(`ueberfahren-${SIX[i].name.toLowerCase()}`), encodePng(shot.image));
        }
        await setHover(page, null);

        const rows = SIX.map((b, i) => ({
          body: b.name,
          rest: hex(restColours[i]!),
          selected: hex(selectedColours[i]!),
          hover: hex(hovered[i]!),
          selectedContrast: Number(contrastRatio(hex(selectedColours[i]!), hex(restColours[i]!)).toFixed(2)),
          hoverContrast: Number(contrastRatio(hex(hovered[i]!), hex(restColours[i]!)).toFixed(2)),
        }));
        writeFileSync(join(outDir, `optik2-messwerte-${theme}-${mode}-${renderer}.json`), JSON.stringify(rows, null, 2));
        console.log(`MESSWERTE ${theme} ${mode} ${renderer}\n${rows.map((r) => `${r.body.padEnd(10)} rest ${r.rest} gewaehlt ${r.selected} (${r.selectedContrast}:1) ueberfahren ${r.hover} (${r.hoverContrast}:1)`).join("\n")}`);
      });
    }
  }

  for (const renderer of renderers) {
    for (const mode of ["light", "dark"] as const) {
      test(`axis tags over a body at the origin: ${backendLabel(renderer)} ${mode}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        const doc = documentWith(
          [boxOn("f1", "Block step", [0, 0], [90, 60, 50], { body: "b1" }), boxOn("f2", "Cube step", [120, -40], [30, 30, 30], { body: "b2" })],
          [
            { id: "b1", name: "Block", createdBy: "f1" },
            { id: "b2", name: "Cube", createdBy: "f2" },
          ],
        );
        await openScene(app, cdp, doc, 2, { mode, theme: "praezision", lang: "de", renderer });
        mkdirSync(outDir, { recursive: true });
        const views: [string, V3, number][] = [["vorne", FRONT, 330], ["hinten", [-0.6, 0.8, 0.5], 330], ["nah", FRONT, 140]];
        for (const [view, from, distance] of views) {
          await look(page, [0, 0, 20], from, distance);
          const shot = await picture(page);
          writeFileSync(join(outDir, `optik2-achsen-${view}-${mode}-${renderer}.png`), encodePng(shot.image));
          const tags = await page.evaluate(() => Array.from(document.querySelectorAll("[data-testid^='origin-axis-'][data-axis]")).map((n) => ({ axis: n.getAttribute("data-axis"), box: n.getBoundingClientRect().toJSON() })));
          console.log(`ACHSEN ${view} ${mode} ${renderer} ${JSON.stringify(tags)}`);
        }
      });
    }
  }
});

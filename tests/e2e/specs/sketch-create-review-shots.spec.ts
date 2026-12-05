// Screenshots of the sketch for the design review. NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set (the
// value 1 writes into _build/design-review/block1, any other value is the target folder):
//   HALFCUBE_REVIEW_SHOTS=1 npm run test:e2e -- sketch-create-review-shots
// The program is the suite's Electron program (inactive window on the secondary monitor); the pictures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and device scale 2 (PNG, high pixel density), theme "Präzision", light and dark, in German; English only
// where the length of the texts matters (the text dialog, the count fields, the line type choice). The system pointer is not in a screenshot;
// the small square with the symbol of the tool is part of the page and is.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { capture, composeGrid, figureRunner, installSettings, padded, settle, VIEWPORT, type Rect } from "../support/manual-shots.ts";
import { repoRoot } from "../support/paths.ts";
import { at, chooseTool, clickAt, command, readView, selectIds, settled } from "../support/sketch-drive.ts";

const requested = process.env.HALFCUBE_REVIEW_SHOTS;
const outDir = requested === "1" ? join(repoRoot, "_build", "design-review", "block1") : (requested ?? "");

type Mode = "light" | "dark";
type Lang = "de" | "en";

/** Opens the main window in the look of the review (theme Präzision) with the 1280 x 800 viewport at scale 2, and a sketch on the top plane. */
async function freshSketch(app: AppUnderTest, cdp: CDPSession, lang: Lang, mode: Mode): Promise<Page> {
  const { page } = app;
  await installSettings(page);
  await app.open(`?screen=main&lang=${lang}&theme=praezision&mode=${mode}&updates-look=windows&e2e-set=${encodeURIComponent("updateCheck:manual")}`);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  await page.mouse.move(2, 2);
  await settle(page);
  return page;
}

/** The part of the view that is not under the palette, as a rectangle of the page. */
async function viewRect(page: Page): Promise<Rect> {
  const host = (await page.getByTestId("viewport-host").boundingBox())!;
  const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
  return { x: host.x, y: host.y, width: Math.min(host.width, palette.x - 8 - host.x), height: host.height };
}

const sleeve = (mode: Mode): string => (mode === "light" ? "hell" : "dunkel");

test.describe("design review pictures", () => {
  test.skip(requested === undefined || requested === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.setTimeout(1_800_000);

  for (const lang of ["de", "en"] as const) {
    for (const mode of ["light", "dark"] as const) {
      test(`pictures (${lang}, ${mode})`, async ({ app }) => {
        const figures = figureRunner();
        const cdp = await app.page.context().newCDPSession(app.page);
        await app.page.emulateMedia({ reducedMotion: "reduce" });
        mkdirSync(outDir, { recursive: true });
        const save = (name: string, body: Buffer) => writeFileSync(join(outDir, `${name}-${lang}-${sleeve(mode)}.png`), body);
        const fresh = () => freshSketch(app, cdp, lang, mode);
        const only = (...langs: Lang[]) => langs.includes(lang);

        // 01: the menu under "Create" with its families: as the window shows it (cut off at the bottom) and, with a taller window, complete.
        if (only("de")) {
          await figures.run("01 menu", async () => {
            const page = await fresh();
            await page.getByTestId("toolgroup-create-menu").click();
            await expect(page.getByTestId("toolgroup-create-list")).toBeVisible();
            await page.mouse.move(2, 2);
            await settle(page);
            save("01a-menue-erstellen-im-fenster", await capture(cdp, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }));
            // A taller window (the page only: the metrics override, the program's window stays) shows every entry and the separators.
            await cdp.send("Emulation.setDeviceMetricsOverride", { width: VIEWPORT.width, height: 1500, deviceScaleFactor: 2, mobile: false });
            await page.keyboard.press("Escape");
            await expect(page.getByTestId("toolgroup-create-list")).toHaveCount(0);
            await page.getByTestId("toolgroup-create-menu").click();
            const list = page.getByTestId("toolgroup-create-list");
            await expect(list).toBeVisible();
            await page.mouse.move(2, 2);
            await settle(page);
            const box = (await list.boundingBox())!;
            save("01b-menue-erstellen-vollstaendig", await capture(cdp, { x: 0, y: 0, width: Math.max(box.x + box.width + 16, 420), height: Math.min(1500, box.y + box.height + 16) }));
            await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
          });
        }

        // 02: the palette with the line type: a line selected, nothing selected (greyed out), a mixed selection; and a circle among them.
        await figures.run("02 palette", async () => {
          const page = await fresh();
          await command(page, "sketch.line.add", { start: { x: -140, y: 30 }, end: { x: -60, y: 44 } });
          await command(page, "sketch.line.add", { start: { x: -140, y: 70 }, end: { x: -60, y: 84 }, construction: true });
          await command(page, "sketch.circle.add", { center: { x: -100, y: 120 }, diameter: "30 mm" });
          const v = await readView(page);
          const [first, second] = v.lines.map((l) => l.id) as [string, string];
          const circle = v.circles[0]!.id;
          const palette = page.getByTestId("sketch-palette");
          const piece = async (ids: string[]) => {
            await selectIds(page, ids);
            await page.mouse.move(2, 2);
            await settle(page);
            return capture(cdp, padded((await palette.boundingBox())!, 0));
          };
          const normal = await piece([first]);
          const greyed = await piece([]);
          const mixed = await piece([first, second]);
          const withCircle = await piece([first, circle]);
          const captionOf = lang === "de" ? ["Linie gewählt", "nichts gewählt", "gemischte Auswahl", "Linie und Kreis"] : ["a line selected", "nothing selected", "mixed selection", "line and circle"];
          save("02-palette-linienart", await composeGrid(page, cdp, [
            { image: normal, caption: captionOf[0]! }, { image: greyed, caption: captionOf[1]! }, { image: mixed, caption: captionOf[2]! },
          ], { columns: 3, gap: 14, fit: true }));
          save("02b-palette-linienart-linie-und-kreis", withCircle);
        });

        // 03: the count fields of the polygon and of the rectangular pattern, without and with a message.
        await figures.run("03 counts", async () => {
          const page = await fresh();
          const pieces: { image: Buffer; caption: string }[] = [];
          const around = async (u: number, v: number): Promise<Buffer> => {
            const centre = await at(page, u, v);
            const view = await viewRect(page);
            const x = Math.min(Math.max(view.x, centre.x - 230), view.x + view.width - 460);
            const y = Math.min(Math.max(view.y, centre.y - 130), view.y + view.height - 260);
            return capture(cdp, { x, y, width: 460, height: 260 });
          };
          await chooseTool(page, "polygonInner");
          await clickAt(page, [-60, 60]);
          const p = await at(page, -30, 75);
          await page.mouse.move(p.x, p.y, { steps: 4 });
          await expect(page.getByTestId("typed-sides")).toBeVisible();
          await settle(page);
          pieces.push({ image: await around(-45, 68), caption: lang === "de" ? "Polygon, Seitenzahl ohne Meldung" : "Polygon, sides without a message" });
          await page.keyboard.press("2");
          await expect(page.locator("#typed-error")).toBeVisible();
          await settle(page);
          pieces.push({ image: await around(-45, 68), caption: lang === "de" ? "Polygon, Seitenzahl mit Meldung" : "Polygon, sides with a message" });
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await page.evaluate(() => (window as unknown as { __halfcube: { session: { setTool(id: string): void } } }).__halfcube.session.setTool("select"));
          await command(page, "sketch.circle.add", { center: { x: -80, y: -10 }, diameter: "14 mm" });
          const circle = (await readView(page)).circles[0]!.id;
          await selectIds(page, [circle]);
          await chooseTool(page, "patternRect");
          const q = await at(page, -40, -4);
          await page.mouse.move(q.x, q.y, { steps: 4 });
          await expect(page.getByTestId("typed-count")).toBeVisible();
          await settle(page);
          pieces.push({ image: await around(-60, -8), caption: lang === "de" ? "Rechteckige Anordnung ohne Meldung" : "Rectangular pattern without a message" });
          await page.keyboard.press("6");
          await page.keyboard.type("00");
          // The message of a wrong count of a pattern is not shown at present (the fields disappear, see the report); the picture shows what is there.
          await page.locator("#typed-error").waitFor({ state: "visible", timeout: 3_000 }).catch(() => undefined);
          await settle(page);
          pieces.push({ image: await around(-60, -8), caption: lang === "de" ? "Rechteckige Anordnung mit Meldung" : "Rectangular pattern with a message" });
          save("03-anzahlfelder", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12, fit: true }));
        });

        // 04: the text dialog, over the view, with a message (the weight is out of range).
        await figures.run("04 text dialog", async () => {
          const page = await fresh();
          await chooseTool(page, "text");
          await clickAt(page, [-120, 60]);
          await expect(page.getByTestId("text-panel")).toBeVisible();
          await page.getByTestId("text-text").pressSequentially("Hello");
          await page.getByTestId("text-weight").fill("50");
          await expect(page.getByTestId("text-hint")).toHaveAttribute("data-invalid", "true");
          await page.mouse.move(2, 2);
          await settle(page);
          save("04-textdialog-mit-meldung", await capture(cdp, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }));
          await page.getByTestId("text-weight").fill("400");
          await settle(page);
          save("04b-textdialog-ohne-meldung", await capture(cdp, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }));
        });

        if (!only("de")) return figures.finish();

        // 05: the symbols of tangent, symmetric, concentric and collinear on real curves.
        await figures.run("05 constraints", async () => {
          const page = await fresh();
          await command(page, "sketch.line.add", { start: { x: -170, y: 60 }, end: { x: -130, y: 60 } });
          await command(page, "sketch.circle.add", { center: { x: -150, y: 85 }, diameter: "30 mm" });
          await command(page, "sketch.centerline.add", { start: { x: -60, y: 50 }, end: { x: -60, y: 110 } });
          // The two circles of the symmetric pair have no diameter dimension: symmetry already makes them equal, a dimension on each would be redundant.
          await command(page, "sketch.circle2p.add", { p1: { x: -90, y: 80 }, p2: { x: -70, y: 80 } });
          await command(page, "sketch.circle2p.add", { p1: { x: -45, y: 82 }, p2: { x: -25, y: 82 } });
          await command(page, "sketch.circle.add", { center: { x: -150, y: -20 }, diameter: "40 mm" });
          await command(page, "sketch.circle.add", { center: { x: -145, y: -18 }, diameter: "20 mm" });
          await command(page, "sketch.line.add", { start: { x: -90, y: -30 }, end: { x: -50, y: -26 } });
          await command(page, "sketch.line.add", { start: { x: -45, y: -20 }, end: { x: -10, y: -10 } });
          const v = await readView(page);
          const [tangentLine, axis, collA, collB] = [v.lines[0]!, v.lines[1]!, v.lines[2]!, v.lines[3]!];
          const [tangentCircle, symA, symB, conA, conB] = v.circles;
          await command(page, "sketch.constraint.add", { kind: "tangent", refs: [tangentLine.id, tangentCircle!.id] });
          await command(page, "sketch.constraint.add", { kind: "symmetric", refs: [symA!.id, symB!.id, axis.id] });
          await command(page, "sketch.constraint.add", { kind: "concentric", refs: [conA!.id, conB!.id] });
          await command(page, "sketch.constraint.add", { kind: "collinear", refs: [collA.id, collB.id] });
          await page.mouse.move(2, 2);
          await settle(page);
          save("05-abhaengigkeiten-tangent-symmetrisch-konzentrisch-kollinear", await capture(cdp, await viewRect(page)));
        });

        // 06: the arc length and the radii of an ellipse as dimensions.
        await figures.run("06 dimensions", async () => {
          const page = await fresh();
          await command(page, "sketch.arc.add", { center: { x: -170, y: 40 }, start: { x: -130, y: 40 }, end: { x: -170, y: 80 } });
          await command(page, "sketch.ellipse.add", { center: { x: -30, y: 40 }, majorEnd: { x: 10, y: 40 }, minorRadius: "20 mm" });
          const v = await readView(page);
          await command(page, "sketch.dimension.add", { kind: "arcLength", refs: [v.arcs[0]!.id], value: "70 mm" });
          await command(page, "sketch.dimension.add", { kind: "majorRadius", refs: [v.ellipses[0]!.id], value: "42 mm" });
          await command(page, "sketch.dimension.add", { kind: "minorRadius", refs: [v.ellipses[0]!.id], value: "22 mm" });
          await page.mouse.move(2, 2);
          await settle(page);
          save("06-masse-bogenlaenge-und-ellipsenradien", await capture(cdp, await viewRect(page)));
        });

        // 07: the ellipse with its two radius fields (second step).
        await figures.run("07 ellipse", async () => {
          const page = await fresh();
          await chooseTool(page, "ellipse");
          await clickAt(page, [-100, 50]);
          const first = await at(page, -70, 56);
          await page.mouse.move(first.x, first.y, { steps: 4 });
          await page.keyboard.press("3");
          await page.keyboard.type("0");
          await page.keyboard.press("Enter");
          const second = await at(page, -103, 65);
          await page.mouse.move(second.x, second.y, { steps: 4 });
          await expect(page.getByTestId("typed-radius2")).toBeVisible();
          await settle(page);
          const view = await viewRect(page);
          const centre = await at(page, -100, 50);
          save("07-ellipse-erster-zweiter-radius", await capture(cdp, { x: Math.max(view.x, centre.x - 220), y: Math.max(view.y + 60, centre.y - 150), width: 520, height: 300 }));
        });

        // 08: the conic while it is drawn: start, end and apex set, the last point is the pointer.
        await figures.run("08 conic", async () => {
          const page = await fresh();
          await chooseTool(page, "conic");
          await clickAt(page, [-150, 30], [-70, 30], [-110, 110]);
          const through = await at(page, -110, 76);
          await page.mouse.move(through.x, through.y, { steps: 5 });
          await settle(page);
          const centre = await at(page, -110, 70);
          save("08-kegelschnitt-beim-zeichnen", await capture(cdp, { x: Math.max(0, centre.x - 230), y: Math.max(0, centre.y - 200), width: 460, height: 330 }));
        });

        // 09: the tangent circle tool after a click into empty space.
        await figures.run("09 tangent empty", async () => {
          const page = await fresh();
          await command(page, "sketch.line.add", { start: { x: -160, y: 20 }, end: { x: -60, y: 40 } });
          await command(page, "sketch.line.add", { start: { x: -160, y: 120 }, end: { x: -70, y: 70 } });
          await chooseTool(page, "circleTan2");
          await clickAt(page, [-120, 90]);
          await page.mouse.move(2, 2);
          await settle(page);
          save("09-tangentenkreis-klick-ins-leere", await capture(cdp, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }));
        });

        // 10: the centre line beside an ordinary line and a construction line.
        await figures.run("10 centerline", async () => {
          const page = await fresh();
          await command(page, "sketch.line.add", { start: { x: -170, y: 60 }, end: { x: -50, y: 60 } });
          await command(page, "sketch.line.add", { start: { x: -170, y: 90 }, end: { x: -50, y: 90 }, construction: true });
          await command(page, "sketch.centerline.add", { start: { x: -170, y: 120 }, end: { x: -50, y: 120 } });
          await page.getByRole("checkbox", { name: lang === "de" ? "Abhängigkeiten" : "Constraints" }).uncheck();
          await page.getByRole("checkbox", { name: lang === "de" ? "Maße" : "Dimensions" }).uncheck();
          await page.mouse.move(2, 2);
          await settle(page);
          const centre = await at(page, -110, 90);
          save("10-mittellinie-neben-linie-und-hilfslinie", await capture(cdp, { x: Math.max(0, centre.x - 230), y: Math.max(0, centre.y - 110), width: 460, height: 220 }));
        });

        // 11: the pointer with the symbol of two new tools.
        await figures.run("11 pointer", async () => {
          const page = await fresh();
          const pieces: { image: Buffer; caption: string }[] = [];
          for (const [id, caption] of [["ellipse", "Ellipse"], ["slotCenters", "Langloch über Mittelpunkte"], ["polygonInner", "Polygon innen"]] as const) {
            await chooseTool(page, id);
            const spot = await at(page, -100, 60);
            await page.mouse.move(spot.x + 30, spot.y + 20);
            await page.mouse.move(spot.x, spot.y, { steps: 4 });
            await expect(page.getByTestId("sketch-cursor")).toHaveCount(1);
            await expect(page.getByTestId("sketch-cursor-tool")).toBeVisible();
            await settle(page);
            pieces.push({ image: await capture(cdp, { x: spot.x - 45, y: spot.y - 35, width: 110, height: 90 }), caption });
            await page.keyboard.press("Escape");
          }
          save("11-zeiger-mit-werkzeugsymbol", await composeGrid(page, cdp, pieces, { columns: 3, gap: 14 }));
        });

        // 12: a sketch with a text, fully determined: the edge is green.
        await figures.run("12 text green", async () => {
          const page = await fresh();
          await command(page, "sketch.text.add", { text: "HalfCube", anchor: { x: -170, y: 60 }, height: "30 mm" });
          const view = await readView(page);
          const text = view.texts[0]!;
          await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.anchor] });
          await command(page, "sketch.constraint.add", { kind: "fix", refs: [text.direction] });
          await command(page, "sketch.text.add", { text: "free", anchor: { x: -170, y: 0 }, height: "20 mm" });
          await page.mouse.move(2, 2);
          await settle(page);
          save("12-skizze-mit-text-und-gruener-kante", await capture(cdp, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }));
        });

        figures.finish();
      });
    }
  }
});

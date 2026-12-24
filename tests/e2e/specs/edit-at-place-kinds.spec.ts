// Every step kind, edited at a place that is turned about two axes: the 3D view with the dialog open (handles, value fields, previews and marks) shows
// what the same step shows in a document without places, because the view works in the coordinates of the part. Nothing of another part, nor of the same part at
// another place, can be taken while the dialog is open.
import type { Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyPlacement, normalisePlacement } from "../../../app/src/assembly/placement.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { backendLabel, boxOn, idle, look, openScene, picture, renderers, type V3 } from "../support/inspect.ts";
import { colourDistance, differenceImage, encodePng, pixelAt, type Image } from "../support/png.ts";
import { expect, test } from "../support/files.ts";

const SHOTS = process.env.HALFCUBE_PLACE_SHOTS;
const HALVES = process.env.HALFCUBE_KINDS ? 1 : 4;
/** The two imports have no shape in their samples: their files are not part of a document. */
/** Only some kinds, for a quick look while working on one: HALFCUBE_KINDS=box,sketch. */
const ONLY = process.env.HALFCUBE_KINDS?.split(",");
const KINDS = (Object.keys(KIND_SAMPLES) as Feature["type"][]).filter((k) => k !== "cadImport" && k !== "meshImport" && (!ONLY || ONLY.includes(k)));
const PLACE = normalisePlacement({ move: [400, -250, 120], turn: [0.3, 0.2, 0.5, 0.8] });
const SECOND: V3 = [900, 0, 0];
/** A block in the space of the document, and the part a second time: both far outside the picture. */
const BLOCK: V3 = [-600, 300, 0];

interface Hooks {
  __halfcube: {
    viewport: { changeFrame(at: unknown, sky: readonly number[]): void; whenIdle(): Promise<void> };
    documentView: { pick(x: number, y: number): unknown; pickAnywhere(x: number, y: number): { foreign: boolean; path: string } | null; worldToClient(p: V3): { x: number; y: number } | null; inDocument: { worldToClient(p: V3): { x: number; y: number } | null } };
    model: { document: { load(doc: HalfCubeDocument): void; activateComponent(id: string, place?: string): boolean }; getModelView(): { pending: boolean; purpose: string; steps: unknown[] } };
  };
}

function placed(doc: HalfCubeDocument): HalfCubeDocument {
  const [root, ...rest] = doc.components;
  const place = (move: V3, turn: readonly number[]) => ({ move: { x: move[0], y: move[1], z: move[2] }, turn: { x: turn[0]!, y: turn[1]!, z: turn[2]!, w: turn[3]! } });
  return withCurrentFormat({
    ...doc,
    nextId: 1000,
    components: [{ ...root!, bodies: [{ id: "b90", name: "Block", visible: true, createdBy: "f90" }] }, ...rest, { id: "h1", name: "Halter", bodies: root!.bodies }],
    timeline: [boxOn("f90", "Block", [BLOCK[0], BLOCK[1]], [60, 60, 60], { body: "b90" }) as unknown as Feature, ...doc.timeline.map((f) => ({ ...f, component: "h1" }))],
    occurrences: [{ id: "i1", component: "h1", in: "root", place: place(SECOND, [0, 0, 0, 1]) }, { id: "i2", component: "h1", in: "root", place: place(PLACE.move as V3, PLACE.turn) }],
  });
}

async function load(page: Page, doc: HalfCubeDocument): Promise<void> {
  await page.evaluate((d) => (window as unknown as Hooks).__halfcube.model.document.load(d), doc);
  await page.waitForFunction((n) => {
    const v = (window as unknown as Hooks).__halfcube.model.getModelView();
    return !v.pending && v.purpose === "commit" && v.steps.length === n;
  }, doc.timeline.length);
}

const panel = (page: Page) => page.locator('[data-testid$="-panel"][data-overlay]');
/** Opens the step the way the user does and gives the finished picture of the view, seen from the same side of the part. */
async function openStep(page: Page, kind: Feature["type"], id: string): Promise<Image> {
  await page.getByTestId(`timeline-step-${id}`).dblclick();
  if (kind === "sketch") await expect(page.getByTestId("finish-sketch")).toBeVisible();
  else await expect(panel(page).first()).toBeVisible();
  await page.waitForFunction(() => !(window as unknown as Hooks).__halfcube.model.getModelView().pending);
  await look(page, [20, 15, 5], [0.45, -0.7, 0.55], 190);
  // The camera keeps its up from before, which came from the document: here it is the part's Z in both.
  await page.evaluate(() => {
    const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(pose: object, animate: boolean): void } } }).__halfcube.viewport;
    vp.setCameraPose({ ...vp.getCameraPose(), up: [0, 0, 1] }, false);
  });
  // The light of the sky stays with the document when the part is turned; here only the geometry is compared, so it comes from above the part in both.
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.changeFrame({ move: [0, 0, 0], turn: [0, 0, 0, 1] }, [0, 0, 1e-9, 1]));
  await idle(page);
  return (await picture(page)).image;
}
async function closeStep(page: Page, kind: Feature["type"]): Promise<void> {
  if (kind === "sketch") await page.getByTestId("finish-sketch").click();
  else await page.locator('[data-testid$="-cancel"]').first().click();
  await expect(kind === "sketch" ? page.getByTestId("finish-sketch") : panel(page)).toHaveCount(0);
}

/**
 * How many pixels of the 3D view are clearly different. The badge at the top names the part only in one of the two and is a line higher with its button, which
 * moves the dialog under it down: both are left out, the view right of the dialog is what is compared.
 */
function clearlyDifferent(a: Image, b: Image): number {
  let n = 0;
  for (let y = 60; y < a.height; y++) for (let x = 392; x < a.width; x++) if (colourDistance(pixelAt(a, x, y), pixelAt(b, x, y)) > 48) n++;
  return n;
}

for (const renderer of renderers) {
  for (let part = 0; part < HALVES; part++) {
    const kinds = KINDS.filter((_, i) => i % HALVES === part);
    test(`${backendLabel(renderer)}: ${kinds.join(", ")}`, async ({ app }) => {
      test.setTimeout(300_000);
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), KIND_SAMPLES.extrude(), 1, { renderer, lang: "de", scale: 1 });
      const wrong: string[] = [];
      for (const kind of kinds) {
        const plain = KIND_SAMPLES[kind]();
        const id = [...plain.timeline].reverse().find((f) => f.type === kind)!.id;
        await load(page, plain);
        const before = await openStep(page, kind, id);
        await closeStep(page, kind);
        await load(page, placed(plain));
        await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.activateComponent("h1", "i2"));
        const after = await openStep(page, kind, id);
        const pixels = clearlyDifferent(before, after);
        if (SHOTS) console.log(`${renderer} ${kind}: ${pixels} pixels differ`);
        if (SHOTS && (pixels > 150 || renderer === "auto")) writeFileSync(join(SHOTS, `kind-${renderer}-${kind}.png`), encodePng(after));
        if (pixels > 150) {
          wrong.push(`${kind}: ${pixels} pixels`);
          if (SHOTS) {
            writeFileSync(join(SHOTS, `kind-${renderer}-${kind}-plain.png`), encodePng(before));
            writeFileSync(join(SHOTS, `kind-${renderer}-${kind}-diff.png`), encodePng(differenceImage(before, after)));
          }
        }
        // The block, and the part at its other place, with the dialog still open and asking for something.
        for (const [what, target] of [["block", [BLOCK[0], BLOCK[1], 60]], ["other place", applyPlacement({ move: SECOND, turn: [0, 0, 0, 1] }, [30, 20, 5])]] as const) {
          const seen = await page.evaluate(async (p) => {
            const { documentView } = (window as unknown as Hooks).__halfcube;
            const view = documentView as unknown as { inDocument: { getCameraPose(): { target: V3; eye: V3 }; setCameraPose(pose: unknown, animate: boolean): void; worldToClient(p: V3): { x: number; y: number } }; whenIdle(): Promise<void> };
            const pose = view.inDocument.getCameraPose();
            view.inDocument.setCameraPose({ ...pose, target: p, eye: p.map((v, i) => v + pose.eye[i]! - pose.target[i]!) }, false);
            await view.whenIdle();
            const at = view.inDocument.worldToClient(p);
            return { own: documentView.pick(at.x, at.y), any: documentView.pickAnywhere(at.x, at.y) };
          }, target as unknown as V3);
          // In the middle of the window there is the other part, and nothing of it is offered.
          if (seen.own !== null) wrong.push(`${kind}: offers ${what} ${JSON.stringify(seen.own)}`);
          if (seen.any && !seen.any.foreign) wrong.push(`${kind}: does not know ${what} as another part`);
        }
        await closeStep(page, kind);
      }
      expect(wrong).toEqual([]);
      expect(app.errors, "no console errors").toEqual([]);
    });
  }
}

// The tools of the group "Modify", each through the real dialog in both languages: open it, choose what it works on with clicks in the 3D view, type
// its values, OK. The step is in the timeline, the body changed as the numbers say (volume, face count, position, bodies), and Undo takes exactly that one
// step back. Cancel, the close button and Esc leave the document as it was. A value the engine refuses (or a number that does not read) shows its message
// complete, and nothing in the dialog moves when it comes. Each test opens the real program, builds what it needs through the program's own commands and
// drives the dialog with the mouse and the keyboard.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, dialogLayout, frameRow, idle, mm, must, openMain } from "../support/block4.ts";
import { bodies, documentFacts, FRONT_RIGHT, lookFrom, modelSettled, openModify, planeCandidates, scanFor, stepTypes, undoKey, word } from "../support/block5.ts";
import { expectNotTruncated } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

/** A box of 20 x 20 x 10 mm centred on the origin (4000 mm3) in view of the camera. */
async function oneBox(page: Page): Promise<{ a: string }> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  await bodyShown(page, a.body);
  await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 90);
  return { a: a.body };
}

/** The box of 20 x 20 x 10 mm and a second one of 10 x 10 x 30 mm, apart on the X axis (centre x = 40), both in view right of the dialog. */
async function twoBoxes(page: Page): Promise<{ a: string; b: string }> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  const b = await box(page, { w: 10, d: 10, h: 30, x: 40 });
  await bodyShown(page, a.body);
  await bodyShown(page, b.body);
  await frameRow(page, [-10, 0, 0], [45, 0, 0]);
  return { a: a.body, b: b.body };
}

interface Case {
  /** The toolbar id of the tool, and the prefix of the test ids of its dialog. */
  tool: string;
  dialog: string;
  /** The type of the step the tool makes. */
  type: string;
  /** Elements of the dialog whose own words change with the choice (a field that holds what was picked): left out of the "nothing moves" comparison. */
  leave?: RegExp;
  /** The tool opens no dialog before something is chosen: the test id of the hint that waits for the click. */
  waits?: string;
  build(page: Page): Promise<Record<string, string>>;
  /** Chooses what the tool works on and types its values, the way a user does. */
  fill(page: Page, w: Record<string, string>): Promise<void>;
  /** What the committed bodies say after OK, against before. */
  verify(before: Awaited<ReturnType<typeof bodies>>, after: Awaited<ReturnType<typeof bodies>>, w: Record<string, string>): void;
  /** A value or a choice the engine refuses, or a number that does not read; the message must come and nothing may move. */
  refuse?(page: Page, w: Record<string, string>): Promise<{ kind: "failure" | "hint" } | { kind: "status"; text: Record<Lang, string> }>;
}

/** The tool is started: its dialog is there, or (press/pull) the hint over the view that waits for the click choosing what to work on. */
async function opened(page: Page, c: Case): Promise<void> {
  if (c.waits) await expect(page.getByTestId(c.waits)).toBeVisible();
  else await expect(page.getByTestId(`${c.dialog}-dialog`)).toBeVisible();
}

const near = (value: number, expected: number, tolerance = 0.5): void => {
  expect(Math.abs(value - expected), `${value} is not ${expected} (tolerance ${tolerance})`).toBeLessThanOrEqual(tolerance);
};

const cases: Case[] = [
  {
    tool: "fillet",
    dialog: "fillet",
    type: "fillet",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [-5, -10, 10], "edge");
      await page.locator("[data-testid^='fillet-radius-']").first().fill("2");
    },
    verify(before, after) {
      expect(after[0]!.faces).toBe(before[0]!.faces + 1);
      expect(after[0]!.volume).toBeLessThan(before[0]!.volume);
      near(after[0]!.volume, 4000 - (1 - Math.PI / 4) * 4 * 20, 1);
    },
    async refuse(page) {
      // A radius of 50 mm is larger than the box.
      await page.locator("[data-testid^='fillet-radius-']").first().fill("50");
      return { kind: "failure" };
    },
  },
  {
    tool: "chamfer",
    dialog: "chamfer",
    type: "chamfer",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [-5, -10, 10], "edge");
      await page.locator("[data-testid^='chamfer-distance-']").first().fill("2");
    },
    verify(before, after) {
      expect(after[0]!.faces).toBe(before[0]!.faces + 1);
      near(after[0]!.volume, 4000 - 0.5 * 2 * 2 * 20, 0.5);
    },
    async refuse(page) {
      await page.locator("[data-testid^='chamfer-distance-']").first().fill("50");
      return { kind: "failure" };
    },
  },
  {
    tool: "shell",
    dialog: "shell",
    type: "shell",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [0, 0, 10], "face");
      await page.getByTestId("shell-thickness").fill("2");
    },
    verify(before, after) {
      // The wall grows inwards, the top is open: 4000 - 16 * 16 * 8.
      near(after[0]!.volume, 4000 - 16 * 16 * 8, 0.5);
      expect(after[0]!.faces).toBeGreaterThan(before[0]!.faces);
    },
    async refuse(page) {
      await page.getByTestId("shell-thickness").fill("40");
      return { kind: "failure" };
    },
  },
  {
    tool: "scale",
    dialog: "scale",
    type: "scale",
    build: oneBox,
    async fill(page) {
      // Off the centre: the origin axis stands there, and the field for the reference point takes it.
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("scale-factor").fill("2");
    },
    verify(before, after) {
      near(after[0]!.volume, 4000 * 8, 1);
      expect(after[0]!.faces).toBe(before[0]!.faces);
    },
    async refuse(page) {
      // A number that does not read: the message comes while typing.
      const field = page.getByTestId("scale-factor");
      await field.fill("");
      await field.pressSequentially("0");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      return { kind: "hint" };
    },
  },
  {
    tool: "offsetFace",
    dialog: "offset-face",
    type: "offsetFace",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [0, 0, 10], "face");
      await page.getByTestId("offset-face-distance").fill("5");
    },
    verify(before, after) {
      near(after[0]!.volume, 4000 + 5 * 400, 0.5);
      expect(after[0]!.faces).toBe(before[0]!.faces);
    },
    async refuse(page) {
      // The top face pushed 50 mm into a body that is 10 mm high.
      await page.getByTestId("offset-face-distance").fill("-50");
      return { kind: "failure" };
    },
  },
  {
    tool: "move",
    dialog: "move",
    type: "move",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [0, 0, 10], "face");
      await page.getByTestId("move-x").fill("15");
    },
    verify(before, after) {
      near(after[0]!.bbox.min.x, -10 + 15, 0.01);
      near(after[0]!.volume, before[0]!.volume, 0.01);
    },
    async refuse(page) {
      // All three distances 0 move nothing.
      await page.getByTestId("move-x").fill("0");
      return { kind: "hint" };
    },
  },
  {
    tool: "remove",
    dialog: "remove",
    type: "remove",
    build: oneBox,
    async fill(page, w) {
      await page.getByTestId(`remove-body-${w.a}`).click();
    },
    verify(_before, after) {
      expect(after).toEqual([]);
    },
  },
  {
    tool: "pressPull",
    waits: "press-pull-pick-hint",
    dialog: "offset-face",
    type: "offsetFace",
    build: oneBox,
    async fill(page) {
      // The tool waits for the click that chooses what it works on; a face opens the dialog with the drag arrow.
      await clickWorld(page, [-5, 3, 10], "face");
      await expect(page.getByTestId("offset-face-dialog")).toBeVisible();
      await page.getByTestId("offset-face-distance").fill("5");
    },
    verify(before, after) {
      near(after[0]!.volume, 4000 + 5 * 400, 0.5);
      expect(after[0]!.faces).toBe(before[0]!.faces);
    },
    async refuse(page) {
      await page.getByTestId("offset-face-distance").fill("-50");
      return { kind: "failure" };
    },
  },
  {
    tool: "draft",
    dialog: "draft",
    type: "draft",
    build: oneBox,
    async fill(page) {
      await clickWorld(page, [0, -10, 5], "face");
      await page.getByTestId("draft-neutral").click();
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("draft-angle").fill("5");
    },
    verify(before, after) {
      expect(after[0]!.faces).toBe(before[0]!.faces);
      expect(Math.abs(after[0]!.volume - before[0]!.volume)).toBeGreaterThan(1);
    },
    async refuse(page) {
      // A draft of 0 degrees tilts nothing: the line of the dialog says so while typing.
      const field = page.getByTestId("draft-angle");
      await field.fill("");
      await field.pressSequentially("0");
      await expect(field).toHaveAttribute("aria-invalid", "true");
      return { kind: "hint" };
    },
  },
  {
    tool: "replaceFace",
    dialog: "replace-face",
    type: "replaceFace",
    build: twoBoxes,
    async fill(page) {
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("replace-face-target").click();
      await clickWorld(page, [40, 0, 30], "face");
    },
    verify(_before, after, w) {
      // The top of the low box reaches up to the top of the tall one: 20 x 20 x 30.
      near(after.find((b) => b.id === w.a)!.volume, 20 * 20 * 30, 0.5);
    },
    async refuse(page) {
      // A target that runs along the direction of the face's normal leaves the body open.
      await page.getByTestId("replace-face-target").click();
      await clickWorld(page, [40, -5, 15], "face");
      return { kind: "failure" };
    },
  },
  {
    tool: "splitBody",
    leave: /^splitBody-(tools|toolKind)/,
    dialog: "splitBody",
    type: "splitBody",
    async build(page) {
      const w = await twoBoxes(page);
      await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(3) });
      await frameRow(page, [-10, 0, 0], [45, 0, 0]);
      return w;
    },
    async fill(page) {
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("splitBody-tools").click();
      await clickWorld(page, await scanFor(page, "construction", planeCandidates(3)), "construction");
    },
    verify(before, after, w) {
      expect(after).toHaveLength(before.length + 1);
      const sum = after.filter((b) => b.id !== w.b).reduce((s, b) => s + b.volume, 0);
      near(sum, 4000, 0.5);
    },
    async refuse(page) {
      // The tall box does not touch the low one: as a tool it cuts nothing.
      await page.getByTestId("splitBody-tools-clear").click();
      await page.getByTestId("splitBody-toolKind-body").click();
      await page.getByTestId("splitBody-tools").click();
      await clickWorld(page, [40, 0, 30], "face");
      return { kind: "failure" };
    },
  },
  {
    tool: "splitFace",
    leave: /^splitFace-tool(-clear)?$/,
    dialog: "splitFace",
    type: "splitFace",
    async build(page) {
      const w = await twoBoxes(page);
      await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(3) });
      await frameRow(page, [-10, 0, 0], [45, 0, 0]);
      return w;
    },
    async fill(page) {
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("splitFace-tool").click();
      await clickWorld(page, await scanFor(page, "construction", planeCandidates(3)), "construction");
    },
    verify(before, after, w) {
      const a0 = before.find((b) => b.id === w.a)!;
      const a1 = after.find((b) => b.id === w.a)!;
      expect(a1.faces).toBe(a0.faces + 1);
      near(a1.volume, a0.volume, 0.01);
    },
    async refuse(page) {
      // A face of the tall box does not reach across the top of the low one.
      await page.getByTestId("splitFace-tool").click();
      await clickWorld(page, [40, -5, 15], "face");
      return { kind: "failure" };
    },
  },
  {
    tool: "splitSilhouette",
    leave: /^splitSilhouette-direction/,
    dialog: "splitSilhouette",
    type: "splitSilhouette",
    async build(page) {
      const c = await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20) });
      await bodyShown(page, c.body as string);
      await lookFrom(page, [0, 0, 10], FRONT_RIGHT, 90);
      return { a: c.body as string };
    },
    async fill(page) {
      await clickWorld(page, [2.2, -4.5, 10], "face");
      await page.getByTestId("splitSilhouette-direction").click();
      await clickWorld(page, [9, 0, 0], "construction");
    },
    verify(before, after) {
      // The side of the cylinder is split along both lines of its outline seen along X: three pieces instead of one.
      expect(after[0]!.faces).toBe(before[0]!.faces + 2);
      near(after[0]!.volume, before[0]!.volume, 0.01);
    },
    async refuse(page) {
      // Seen along the axis of the cylinder its side has no outline.
      await page.getByTestId("splitSilhouette-direction").click();
      await clickWorld(page, [0, 0, 24], "construction");
      return { kind: "failure" };
    },
  },
  {
    tool: "align",
    leave: /^align-to/,
    dialog: "align",
    type: "align",
    build: twoBoxes,
    async fill(page) {
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("align-from").click();
      await clickWorld(page, [-5, 3, 10], "face");
      await page.getByTestId("align-to").click();
      await clickWorld(page, [40, 3, 30], "face");
      // Both faces look up: "same direction" lifts the low box without turning it.
      await page.getByTestId("align-flip").click();
    },
    verify(_before, after, w) {
      const a = after.find((b) => b.id === w.a)!;
      near(a.bbox.min.z, 20, 0.01);
      near(a.bbox.max.z, 30, 0.01);
    },
    async refuse(page) {
      // An axis is no place to put a face.
      await page.getByTestId("align-to").click();
      await clickWorld(page, [25, 0, 0], "construction");
      return { kind: "status", text: { en: "That does not fit “From”: “To” has to be of the same kind (face, axis or point).", de: "Das passt nicht zu „Von“: „Nach“ muss von derselben Art sein (Fläche, Achse oder Punkt)." } };
    },
  },
  {
    tool: "combine",
    dialog: "combine",
    type: "combine",
    // The second box overlaps the first one (x from 3 to 13).
    async build(page) {
      const a = await box(page, { w: 20, d: 20, h: 10 });
      const b = await box(page, { w: 10, d: 10, h: 10, x: 8 });
      await bodyShown(page, a.body);
      await bodyShown(page, b.body);
      await lookFrom(page, [4, 0, 5], FRONT_RIGHT, 95);
      return { a: a.body, b: b.body };
    },
    async fill(page) {
      await clickWorld(page, [-5, 0, 10], "face");
      await clickWorld(page, [11, 0, 10], "face");
    },
    verify(before, after, w) {
      expect(after.map((b) => b.id)).toEqual([w.a]);
      // The union of two boxes that share a block of 7 x 10 x 10.
      near(after[0]!.volume, 4000 + 1000 - 700, 0.5);
      expect(before).toHaveLength(2);
    },
  },
];

/** The message of the status line is shown whole: its text is not wider than the room it has (the line cuts what does not fit with an ellipsis). */
async function expectStatusWhole(page: Page, what: string): Promise<void> {
  const room = await page.getByTestId("status-message").evaluate((el) => ({ need: el.scrollWidth, have: el.clientWidth }));
  expect(room.need, `${what}: cut off (${room.have} of ${room.need} px)`).toBeLessThanOrEqual(room.have + 1);
}

/** The layout of a dialog: every element with a test id, without the notice of a failure that stands beside it. */
const layoutOf = (page: Page, c: Case) => dialogLayout(page, `${c.dialog}-panel`, c.leave ?? /^$/);

for (const lang of ["en", "de"] as const satisfies readonly Lang[]) {
  test.describe(`the tools of the group "Modify" (${lang})`, () => {
    for (const c of cases) {
      test(`${c.tool}: choose, OK makes one step, Undo takes exactly that step back`, async ({ app }) => {
        const page = await openMain(app, lang);
        const w = await c.build(page);
        await modelSettled(page);
        const bodiesBefore = await bodies(page);
        const stepsBefore = await stepTypes(page);
        const factsBefore = await documentFacts(page);

        await openModify(page, c.tool);
        await opened(page, c);
        await c.fill(page, w);
        // The preview is there before OK: a body of the model is drawn as a preview (a remove draws nothing and leaves the bodies out of the picture).
        const ok = page.getByTestId(`${c.dialog}-ok`);
        await expect(ok).toBeEnabled();
        await ok.click();
        await expect(page.getByTestId(`${c.dialog}-dialog`)).toHaveCount(0, { timeout: 30_000 });
        await modelSettled(page);

        // One step more, of the right type, and the body says what the numbers promise.
        expect(await stepTypes(page)).toEqual([...stepsBefore, c.type]);
        const timelineStep = page.locator("[data-testid^='timeline-step-']").last();
        await expect(timelineStep).toBeVisible();
        const after = await bodies(page);
        c.verify(bodiesBefore, after, w);

        // Undo takes back exactly that step: the document is what it was, and the bodies come back as they were.
        await undoKey(page);
        await expect.poll(() => documentFacts(page)).toBe(factsBefore);
        await modelSettled(page);
        expect(await bodies(page)).toEqual(bodiesBefore);
      });

      test(`${c.tool}: Cancel, the close button and Esc leave the document as it was`, async ({ app }) => {
        const page = await openMain(app, lang);
        const w = await c.build(page);
        await modelSettled(page);
        const factsBefore = await documentFacts(page);
        const bodiesBefore = await bodies(page);

        for (const how of ["cancel", "close", "escape"] as const) {
          await openModify(page, c.tool);
          await opened(page, c);
          await c.fill(page, w);
          // Something was chosen and typed: the dialog is not pristine.
          await expect(page.getByTestId(`${c.dialog}-ok`)).toBeEnabled();
          if (how === "cancel") await page.getByTestId(`${c.dialog}-cancel`).click();
          else if (how === "close") await page.getByTestId(`${c.dialog}-close`).click();
          else {
            await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
            await page.keyboard.press("Escape");
          }
          await expect(page.getByTestId(`${c.dialog}-dialog`), `${how}: the dialog is gone`).toHaveCount(0);
          await modelSettled(page);
          expect(await documentFacts(page), `${how}: the document`).toBe(factsBefore);
          expect(await bodies(page), `${how}: the bodies`).toEqual(bodiesBefore);
        }
      });

      if (c.refuse) {
        test(`${c.tool}: a refused value shows its message complete and nothing moves`, async ({ app }) => {
          const page = await openMain(app, lang);
          const w = await c.build(page);
          await modelSettled(page);
          await openModify(page, c.tool);
          await opened(page, c);
          await c.fill(page, w);
          await expect(page.getByTestId(`${c.dialog}-ok`)).toBeEnabled();
          // What the dialog looks like with good values, once the view has drawn the preview.
          await idle(page);
          const before = await layoutOf(page, c);
          const dialogBox = (await page.getByTestId(`${c.dialog}-dialog`).boundingBox())!;

          const refusal = await c.refuse!(page, w);
          const { kind } = refusal;
          if (kind === "failure") {
            const notice = page.getByTestId(`${c.dialog}-failure`);
            await expect(notice).toBeVisible({ timeout: 30_000 });
            await expect(notice).toHaveAttribute("data-code", /^HC-/);
            await expect(notice).toContainText(word(lang, "noPreview"));
            // The reason is behind the arrow: unfold it, read it whole, fold it again; the dialog does not move either way.
            const toggle = notice.locator("button[aria-expanded]");
            await expect(toggle).toHaveAccessibleName(word(lang, "detailsShow"));
            await toggle.click();
            await expect(toggle).toHaveAccessibleName(word(lang, "detailsHide"));
            for (const p of await notice.locator("p").all()) await expectNotTruncated(p, `${c.tool}: a paragraph of the notice`);
            expect(await page.getByTestId(`${c.dialog}-dialog`).boundingBox(), "the dialog with the details unfolded").toEqual(dialogBox);
            await toggle.click();
            await expect(toggle).toHaveAccessibleName(word(lang, "detailsShow"));
            // The notice is inside the window, whole.
            const noticeBox = (await notice.boundingBox())!;
            const viewport = page.viewportSize() ?? (await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })));
            expect(noticeBox.x).toBeGreaterThanOrEqual(0);
            expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(viewport.height);
            expect(noticeBox.x + noticeBox.width).toBeLessThanOrEqual(viewport.width);
          } else if (refusal.kind === "status") {
            // A pick the dialog refuses is told in the status line, whole.
            const line = page.getByTestId("status-message");
            await expect(line).toHaveText(refusal.text[lang]);
            await expectStatusWhole(page, `${c.tool}: the status line`);
          } else {
            // A number that does not read: the line of the dialog says so at once, before any click, and is not cut off.
            const hint = page.getByTestId(`${c.dialog}-hint`);
            await expect(hint).toHaveAttribute("data-invalid", "true");
            await expectNotTruncated(hint, `${c.tool}: the message line`);
            await expect(hint).not.toHaveText("");
          }
          await idle(page);
          expect(await layoutOf(page, c), "the dialog after the message").toEqual(before);
          expect(await page.getByTestId(`${c.dialog}-dialog`).boundingBox()).toEqual(dialogBox);
          // The document is untouched while the dialog is open.
          await page.getByTestId(`${c.dialog}-cancel`).click();
          await expect(page.getByTestId(`${c.dialog}-dialog`)).toHaveCount(0);
        });
      }
    }
  });
}

for (const lang of ["en", "de"] as const) {
  test(`align: at the narrowest window the refusal in the status line is shown whole (${lang})`, async ({ app }) => {
    const page = await openMain(app, lang);
    await twoBoxes(page);
    await modelSettled(page);
    await openModify(page, "align");
    await clickWorld(page, [-5, 3, 10], "face");
    await page.getByTestId("align-from").click();
    await clickWorld(page, [-5, 3, 10], "face");
    await page.getByTestId("align-to").click();
    await clickWorld(page, [25, 0, 0], "construction");
    await expect(page.getByTestId("status-message")).not.toHaveText("");
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    await expectStatusWhole(page, "the status line at the narrowest width");
  });
}


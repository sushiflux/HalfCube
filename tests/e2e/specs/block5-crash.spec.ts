// A step that ends the real engine, through the whole program: the window "Engine restarts" names the step; a command that makes such a step is refused and the
// document stays as it was; a document that holds such a step opens with that step failed and everything else built; and "Recompute all" of the group "Modify"
// tries the step again with its old values (it ends the engine once more and the step is listed again). Needs the engine built with test commands, started with
// HALFCUBE_TEST_CRASH_STEP=f3 (the third step of the fixture document, and the second box of a new document), so run it on its own:
//   HALFCUBE_E2E_ENGINE_EXE=<testing engine> HALFCUBE_TEST_CRASH_STEP=f3 node tests/e2e/run.mjs block5-crash
// Without the variable the specs are skipped, because no step would crash.
import { expect, test } from "../support/fixtures.ts";
import { openWith } from "../support/faces.ts";
import { bodyShown, box, openMain, snapshot } from "../support/block4.ts";
import { bodies, modelSettled, openModify } from "../support/block5.ts";
import type { Lang } from "../support/paths.ts";
import { twoBodies } from "../../unit/model/crash-fixture.ts";

const CRASH_STEP = process.env.HALFCUBE_TEST_CRASH_STEP;
const NAMED: Record<Lang, RegExp> = { en: /crashed while computing the step “([^”]+)”/, de: /beim Berechnen des Schritts „([^“]+)“/ };
const NEW_STEP: Record<Lang, RegExp> = { en: /crashed while computing the new step\..*The new step is not added/, de: /beim Berechnen des neuen Schritts abgestürzt\..*Der neue Schritt wird nicht angelegt/ };
const NEXT: Record<Lang, string> = { en: "restarts by itself", de: "startet von selbst neu" };

for (const lang of ["en", "de"] as const satisfies readonly Lang[]) {
  test.describe(`a step that crashes the engine (${lang})`, () => {
    test.skip(CRASH_STEP !== "f3", "HALFCUBE_TEST_CRASH_STEP=f3 and a testing engine are needed (see the head of this file)");

    test("a command that makes it is refused after the restart window says that the new step is not added; the document stays as it was", async ({ app }) => {
      const page = await openMain(app, lang);
      const first = await box(page, { w: 20, d: 20, h: 10 });
      await bodyShown(page, first.body);
      const before = (await snapshot(page)).timeline.length;
      const second = page.evaluate(() =>
        (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run("box.create", {
          plane: "xy",
          width: { value: 10, unit: "mm" },
          depth: { value: 10, unit: "mm" },
          height: { value: 10, unit: "mm" },
          centerX: 40,
          centerY: 0,
        }),
      );
      const panel = page.getByTestId("loading-panel");
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await expect(panel).toContainText(NEW_STEP[lang]);
      await expect(panel).toContainText(NEXT[lang]);
      await expect(panel).toHaveCount(0, { timeout: 60_000 });
      expect((await second).ok, "the command that made the crashing step is refused").toBe(false);
      await modelSettled(page);
      expect((await snapshot(page)).timeline).toHaveLength(before);
      expect((await bodies(page)).map((b) => b.id)).toEqual([first.body]);
      expect(app.errors.filter((e) => !/engine|Engine/.test(e))).toEqual([]);
    });

    test("a document that holds it opens with the step failed; “Recompute all” tries it again", async ({ app }) => {
      const page = await openWith(app, twoBodies(), `?screen=main&lang=${lang}`);
      // The first restart happened while the document came in; the step is red, the box of the first step is there.
      await expect(page.getByTestId("timeline-step-f3")).toHaveAttribute("data-state", "error", { timeout: 60_000 });
      await expect.poll(async () => (await bodies(page)).map((b) => b.id), { timeout: 30_000 }).toContain("b1");
      await page.getByTestId("timeline-step-f3").hover();
      await expect(page.getByTestId("step-failed-mark").first()).toHaveAttribute("aria-label", lang === "en" ? /did not compute|not computed|crashed/ : /nicht berechnet|abgestürzt/);

      // Recompute all: the list of crashed steps is cleared, the step is computed again, the engine ends again, the window names the step again.
      await openModify(page, "recompute");
      const panel = page.getByTestId("loading-panel");
      await expect(panel).toBeVisible({ timeout: 30_000 });
      await expect(panel).toContainText(NAMED[lang]);
      await expect(panel).toHaveCount(0, { timeout: 60_000 });
      await modelSettled(page);
      await expect(page.getByTestId("timeline-step-f3")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
      expect((await bodies(page)).map((b) => b.id)).toContain("b1");
    });
  });
}

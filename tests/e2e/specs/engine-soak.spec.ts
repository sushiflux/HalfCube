// Crash safety of the engine as a long test (roadmap 1.4). Opt-in: it runs only with HALFCUBE_SOAK=1 and an engine built with test commands (see
// the developer manual, "Soak test of the engine"). In HALFCUBE_SOAK_CYCLES cycles (default 30) the program does real work (a box, a fillet, now and then
// a sketch drawn and extruded with the real dialogs, undo and redo, Save, New and Open of a project file) and at a random point of each cycle the
// engine is hurt: ended from outside while idle, during a long command, during a model change, during Save or during Open; ended by itself
// (diagnostics.crash: abort, a call through a null pointer, a division by zero); frozen until the liveness check replaces it; hung and then
// cancelled with and without a restart; and the same work hung twice until the client refuses it. After every injection:
//   - the program is usable again: the session is "ready" and exactly one engine process of this program runs, a new one when the old one was ended;
//   - the document equals what it was before (or, for a change that was racing the injection, before plus exactly that step), the engine's
//     bodies are exactly the bodies the document lists and no step is shown as failed; the unsaved mark did not change;
//   - no engine process of an earlier cycle is left alive, and what the user saved can be opened again with the same document.
// At the end the memory samples of the main process (and the page) must not have grown unboundedly, and the program is closed without a left-over engine
// process (the fixture checks that). Every cycle is written to the report attached to the test (soak-report.json), with the seed that repeats the run:
//   HALFCUBE_SOAK=1 HALFCUBE_SOAK_CYCLES=30 HALFCUBE_SOAK_SEED=12345 HALFCUBE_E2E_ENGINE_EXE=<testing engine> node tests/e2e/run.mjs engine-soak
// Without HALFCUBE_SOAK_SEED a seed is drawn and printed. The seeded choices (work and injection) repeat; their timing against the engine does not.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { engineChildren, sandboxLaunchers } from "../support/electron-app.ts";
import { expect, test } from "../support/files.ts";
import { box, must, openMain, run } from "../support/block4.ts";
import { modelSettled } from "../support/block5.ts";
import { extrudeWithDialog, fileMenu, makeSketchWithRectangle, readDocument, saveAs } from "../support/files.ts";
import { between, documentState, engineImageAlive, pickWeighted, sampleMemory, seeded, unboundedGrowth, type DocumentState, type MemorySample } from "../support/soak.ts";

const SOAK = process.env.HALFCUBE_SOAK === "1";
const CYCLES = Math.max(1, Number(process.env.HALFCUBE_SOAK_CYCLES ?? 30));
const SEED = process.env.HALFCUBE_SOAK_SEED !== undefined && process.env.HALFCUBE_SOAK_SEED !== "" ? Number(process.env.HALFCUBE_SOAK_SEED) : Math.floor(Math.random() * 2 ** 31);

interface Session {
  client: { request(command: unknown, options?: unknown): { id: number; reply: Promise<unknown> }; hello: { engine: { testCommands: boolean } } | null };
  getStatus(): { phase: string; history: { code: string }[] };
}
interface Outcome {
  ok: boolean;
  name?: string;
  restarted?: boolean;
  message?: string;
}
type Hooks = { __halfcubeSession?: Session; __soak?: Record<string, Outcome> };

type Injection =
  | "kill-idle"
  | "kill-during-command"
  | "kill-during-change"
  | "kill-during-save"
  | "kill-during-open"
  | "crash-abort"
  | "crash-nullcall"
  | "crash-intdiv"
  | "hang-frozen"
  | "hang-cancel-clean"
  | "hang-cancel-restart"
  | "refusal";

const WEIGHTS: { item: Injection; weight: number }[] = [
  { item: "kill-idle", weight: 3 },
  { item: "kill-during-command", weight: 3 },
  { item: "kill-during-change", weight: 4 },
  { item: "kill-during-save", weight: 3 },
  { item: "kill-during-open", weight: 2 },
  { item: "crash-abort", weight: 1 },
  { item: "crash-nullcall", weight: 1 },
  { item: "crash-intdiv", weight: 1 },
  { item: "hang-frozen", weight: 2 },
  { item: "hang-cancel-clean", weight: 1 },
  { item: "hang-cancel-restart", weight: 1 },
  { item: "refusal", weight: 1 },
];

/** The same command that stopped the engine twice is refused (the hang guard counts per command content), so one crash command of one mode serves twice per program run. */
const CRASH_BUDGET = 2;

/** The session's own limit of automatic restarts (app/src/engine/session.ts: restartLimit { max: 3, windowMs: 60_000 }). */
const RESTARTS_PER_WINDOW = 3;
const RESTART_WINDOW_MS = 60_000;

const phase = (page: Page): Promise<string | undefined> => page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.getStatus().phase);

/** Sends a command to the engine through the page's session; its outcome lands in window.__soak[key]. */
function send(page: Page, key: string, command: Record<string, unknown>, options: Record<string, unknown> = {}): Promise<void> {
  return page.evaluate(
    ({ key, command, options }) => {
      const w = window as unknown as Hooks;
      w.__soak ??= {};
      const handle = w.__halfcubeSession!.client.request(command, options);
      handle.reply.then(
        () => {
          w.__soak![key] = { ok: true };
        },
        (e: { name?: string; restarted?: boolean; message?: string }) => {
          w.__soak![key] = { ok: false, name: e.name, restarted: e.restarted, message: e.message };
        },
      );
    },
    { key, command, options },
  );
}

const outcome = (page: Page, key: string): Promise<Outcome | null> => page.evaluate((k) => (window as unknown as Hooks).__soak?.[k] ?? null, key);

test.describe("engine soak: crashes and hangs at random points while real work goes on", () => {
  test.skip(!SOAK, "opt-in: set HALFCUBE_SOAK=1 (and a test-command engine, see the head of this file)");
  test.describe.configure({ mode: "serial" });

  test(`${CYCLES} cycles, seed ${SEED}`, async ({ app, files }, testInfo) => {
    test.setTimeout(CYCLES * 150_000 + 300_000);
    const { page, electron } = app;
    await openMain(app, "en");
    const testCommands = await page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.client.hello?.engine.testCommands ?? false);
    test.skip(!testCommands, "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");
    console.log(`[soak] ${CYCLES} cycles, seed ${SEED}`);

    const random = seeded(SEED);
    const mainPid = await electron.evaluate(() => process.pid);
    const seenEngines = new Set<number>();
    /** Old engines already seen ended (their pid may be reused by another program later, which is no leak). */
    const checkedDead = new Set<number>();
    /** When each engine after the first one was seen: the session restarts by itself at most RESTARTS_PER_WINDOW times in a window, then it gives up (engine_restart_limit). */
    const restartTimes: number[] = [];
    const report: Record<string, unknown>[] = [];
    const memory: MemorySample[] = [];
    const crashes = new Map<string, number>();
    const problems: string[] = [];

    // ---- the engine process --------------------------------------------------------------------------------------------------------

    /** The one engine process of the program; fails when there are none or several. */
    async function engineNow(): Promise<number> {
      let pids: number[] = [];
      await expect
        .poll(() => {
          pids = engineChildren(mainPid);
          return pids.length;
        }, { message: "exactly one engine process of the program", timeout: 30_000 })
        .toBe(1);
      if (!seenEngines.has(pids[0]!)) {
        if (seenEngines.size > 0) restartTimes.push(Date.now());
        seenEngines.add(pids[0]!);
      }
      return pids[0]!;
    }

    /**
     * Waits until the session may restart the engine `n` more times by itself: it stops after 3 automatic restarts within 60 s and then shows
     * "engine_restart_limit" until the user chooses "Retry" (session.ts, restartLimit). The soak paces itself to that budget, with a margin for the time
     * between the restart and the moment the test saw the new process.
     */
    async function restartBudget(n: number): Promise<void> {
      await expect
        .poll(() => restartTimes.filter((t) => Date.now() - t < RESTART_WINDOW_MS + 4000).length + n, { message: "the session may restart the engine by itself again", timeout: RESTART_WINDOW_MS + 30_000, intervals: [1000] })
        .toBeLessThanOrEqual(RESTARTS_PER_WINDOW);
    }

    /** The program is usable again: the session is ready and one engine runs. Returns its pid. */
    async function recovered(): Promise<number> {
      await expect.poll(() => phase(page), { message: "the engine session is ready again", timeout: 90_000 }).toBe("ready");
      return engineNow();
    }

    /** No engine process of an earlier life of the engine is left alive. */
    async function noLeftOvers(current: number): Promise<void> {
      for (const pid of seenEngines) {
        if (pid === current || checkedDead.has(pid)) continue;
        await expect.poll(() => engineImageAlive(pid), { message: `the old engine process ${pid} ended`, timeout: 15_000 }).toBe(false);
        checkedDead.add(pid);
      }
      // The launcher of the sandbox is one process per engine: none of an earlier life stays behind.
      await expect.poll(() => sandboxLaunchers(mainPid).length, { message: "at most one sandbox launcher runs", timeout: 15_000 }).toBeLessThanOrEqual(1);
    }

    // ---- the document ---------------------------------------------------------------------------------------------------------------

    /** The state of the document once the engine has built it: no preview, bodies as listed, no failed step. */
    async function settledState(): Promise<DocumentState> {
      await modelSettled(page);
      let state!: DocumentState;
      await expect
        .poll(
          async () => {
            state = await documentState(page);
            return state.failedSteps === 0 && JSON.stringify(state.bodies.map((b) => b.id)) === JSON.stringify(state.documentBodyIds);
          },
          { message: "the engine's bodies are the bodies of the document and no step failed", timeout: 90_000 },
        )
        .toBe(true);
      return state;
    }

    /** The document and the engine's bodies are as `before` says; `dirty: "any"` leaves the unsaved mark out (an undo and redo may return to the saved state). */
    async function expectSameState(before: DocumentState, what: string, dirty: boolean | "any" = before.dirty): Promise<void> {
      let after!: DocumentState;
      await expect
        .poll(
          async () => {
            await modelSettled(page);
            after = await documentState(page);
            return JSON.stringify({ timeline: after.timeline, components: after.components, bodies: after.bodies, failed: after.failedSteps, dirty: dirty === "any" ? "any" : after.dirty });
          },
          { message: `${what}: the document and the bodies are as before`, timeout: 90_000 },
        )
        .toBe(JSON.stringify({ timeline: before.timeline, components: before.components, bodies: before.bodies, failed: 0, dirty }));
      expect(after.bodies.map((b) => b.id), `${what}: the engine's bodies are the bodies of the document`).toEqual(after.documentBodyIds);
    }

    // ---- real work --------------------------------------------------------------------------------------------------------------------

    let boxes = 0;
    async function workBox(withFillet: boolean): Promise<void> {
      const w = between(random, 10, 40);
      const d = between(random, 10, 40);
      const h = between(random, 5, 30);
      const b = await box(page, { w, d, h, x: (boxes % 8) * 60, y: Math.floor(boxes / 8) * 60 });
      boxes++;
      if (withFillet) {
        const radius = Math.max(1, Math.floor(Math.min(w, d, h) / 4));
        await must(page, "fillet.create", { sets: [{ edges: [{ body: b.body, edge: `${b.feature}:edge:front-left` }], radius: { value: radius, unit: "mm" } }] });
      }
      await modelSettled(page);
    }

    async function workUndoRedo(): Promise<void> {
      const before = await settledState();
      const step = (await run(page, "edit.undo", {})).ok;
      if (!step) return;
      await modelSettled(page);
      const undone = await documentState(page);
      expect(JSON.parse(undone.timeline).length, "undo takes one step").toBeLessThan(JSON.parse(before.timeline).length);
      expect((await run(page, "edit.redo", {})).ok, "redo is possible after undo").toBe(true);
      await expectSameState(before, "undo then redo", "any");
    }

    async function workSketch(): Promise<void> {
      await makeSketchWithRectangle(page, between(random, 10, 40), between(random, 10, 40));
      await extrudeWithDialog(page, String(between(random, 3, 25)));
      await modelSettled(page);
    }

    const projectPath = files.path("soak.hcube");
    let named = false;
    /** Saves the document: Save as for the first time, Ctrl+S after. */
    async function save(): Promise<void> {
      if (!named) {
        await saveAs(page, files, projectPath);
        named = true;
      } else {
        await page.keyboard.press("Control+s");
      }
      await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false", { timeout: 60_000 });
    }

    /** Closes every failure the program shows (a file problem, a failure dialog, a notice) so the next step starts clean. */
    async function dismissMessages(): Promise<string[]> {
      const seen: string[] = [];
      for (let round = 0; round < 6; round++) {
        const problem = page.getByTestId("file-problem");
        const failure = page.getByTestId("failure-dialog");
        if ((await problem.count()) > 0) {
          seen.push(...(await problem.locator("[data-error-code]").evaluateAll((els) => els.map((e) => e.getAttribute("data-error-code") ?? ""))));
          await page.getByTestId("problem-close").click();
        } else if ((await failure.count()) > 0) {
          seen.push(...(await failure.locator("[data-error-code]").evaluateAll((els) => els.map((e) => e.getAttribute("data-error-code") ?? ""))));
          await page.getByRole("button", { name: "Close" }).click();
        } else if ((await page.getByTestId("file-notice").count()) > 0) {
          seen.push(...(await page.getByTestId("file-notice").locator("[data-error-code]").evaluateAll((els) => els.map((e) => e.getAttribute("data-error-code") ?? ""))));
          await page.getByTestId("file-notice-close").first().click();
        } else break;
      }
      return seen;
    }

    // ---- the injections ---------------------------------------------------------------------------------------------------------------

    /** Ends the engine from outside after `delay` ms, whatever it is doing. */
    const killAfter = async (delay: number): Promise<boolean> => {
      await new Promise((r) => setTimeout(r, delay));
      return app.crashEngine();
    };

    async function inject(kind: Injection, cycle: number, before: DocumentState): Promise<Record<string, unknown>> {
      const detail: Record<string, unknown> = {};
      const old = await engineNow();
      // Every injection but the clean cancel costs a restart, the refusal two.
      await restartBudget(kind === "hang-cancel-clean" ? 0 : kind === "refusal" ? 2 : 1);
      // A command of its own content every cycle: the hang guard counts strikes per content.
      const unique = 600_000 + cycle;

      switch (kind) {
        case "kill-idle": {
          expect(await app.crashEngine(), "an engine process was found and ended").toBe(true);
          await recovered();
          await expectSameState(before, kind);
          break;
        }
        case "kill-during-command": {
          await send(page, `c${cycle}`, { type: "diagnostics.hang", mode: "busy", ms: unique }, { busy: { kind: "other" } });
          const delay = between(random, 0, 800);
          detail.delay = delay;
          expect(await killAfter(delay)).toBe(true);
          await expect.poll(() => outcome(page, `c${cycle}`), { timeout: 30_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
          await recovered();
          await expectSameState(before, kind);
          break;
        }
        case "kill-during-change": {
          const delay = between(random, 0, 300);
          detail.delay = delay;
          const x = 1000 + cycle * 20;
          const change = run(page, "box.create", { plane: "xy", width: { value: 7, unit: "mm" }, depth: { value: 7, unit: "mm" }, height: { value: 7, unit: "mm" }, centerX: x, centerY: -100 });
          await killAfter(delay);
          const result = await change;
          detail.changeOk = result.ok;
          await recovered();
          const steps = JSON.parse(before.timeline).length as number;
          if (result.ok) {
            // The change was committed before the engine ended: it must be in the document and built after the restart.
            await modelSettled(page);
            const after = await documentState(page);
            expect(JSON.parse(after.timeline).length, "the committed change is in the document").toBe(steps + 1);
            expect(after.bodies.map((b) => b.id), "the engine's bodies are the bodies of the document").toEqual(after.documentBodyIds);
            expect(after.failedSteps).toBe(0);
          } else {
            // Refused with "nothing was changed": the document is exactly as before.
            expect(result.error?.message ?? "", "the refusal says nothing was changed").toMatch(/nothing was changed/i);
            await expectSameState(before, kind);
          }
          break;
        }
        case "kill-during-save": {
          // The project has a file and unsaved work (one more box), then Save races the end of the engine.
          if (!named) await save();
          await workBox(false);
          const dirty = await settledState();
          expect(dirty.dirty, "there is unsaved work to save").toBe(true);
          const delay = between(random, 0, 200);
          detail.delay = delay;
          await page.keyboard.press("Control+s");
          await killAfter(delay);
          await recovered();
          const messages = await dismissMessages();
          detail.messages = messages;
          const saved = (await page.getByTestId("document-tab").getAttribute("data-unsaved")) === "false";
          detail.saved = saved;
          if (!saved) {
            // The save did not happen: the work is still unsaved (nothing lost), and saving again works.
            expect((await documentState(page)).dirty, "a save that did not happen leaves the work marked unsaved").toBe(true);
            await save();
          }
          await expectSameState({ ...dirty, dirty: false }, kind);
          // Whatever the kill did to the write, the file on disk is a whole project that opens with this document (a write never leaves half a file).
          await fileMenu(page, "new");
          await expect(page.getByTestId("document-name")).toHaveText("Untitled");
          named = false;
          await files.answerOpen(projectPath);
          await page.keyboard.press("Control+o");
          await expect(page.getByTestId("document-name")).toHaveText("soak.hcube", { timeout: 60_000 });
          named = true;
          await expectSameState({ ...dirty, dirty: false }, `${kind}: the file written during the kill opens with the same document`);
          break;
        }
        case "kill-during-open": {
          await save();
          await fileMenu(page, "new");
          await expect(page.getByTestId("document-name")).toHaveText("Untitled");
          named = false;
          await files.answerOpen(projectPath);
          const delay = between(random, 0, 400);
          detail.delay = delay;
          await page.keyboard.press("Control+o");
          await killAfter(delay);
          await recovered();
          detail.messages = await dismissMessages();
          const opened = (await page.getByTestId("document-name").textContent()) === "soak.hcube";
          detail.opened = opened;
          if (!opened) {
            await files.answerOpen(projectPath);
            await page.keyboard.press("Control+o");
          }
          await expect(page.getByTestId("document-name")).toHaveText("soak.hcube", { timeout: 60_000 });
          named = true;
          await expectSameState({ ...before, dirty: false }, `${kind}: the saved project opens with the same document`);
          break;
        }
        case "crash-abort":
        case "crash-nullcall":
        case "crash-intdiv": {
          const mode = kind.slice("crash-".length);
          await send(page, `c${cycle}`, { type: "diagnostics.crash", mode });
          await expect.poll(() => outcome(page, `c${cycle}`), { timeout: 30_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
          await recovered();
          await expectSameState(before, kind);
          break;
        }
        case "hang-frozen": {
          const t0 = Date.now();
          await send(page, `c${cycle}`, { type: "diagnostics.hang", mode: "frozen", ms: unique });
          await expect.poll(() => outcome(page, `c${cycle}`), { timeout: 30_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
          detail.detectedAfterMs = Date.now() - t0;
          expect(detail.detectedAfterMs as number, "the liveness check replaces a frozen engine within the documented time").toBeLessThan(15_000);
          await recovered();
          await expectSameState(before, kind);
          break;
        }
        case "hang-cancel-clean": {
          await send(page, `c${cycle}`, { type: "diagnostics.hang", mode: "busy", ms: unique }, { busy: { kind: "other" } });
          await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 10_000 });
          await page.getByTestId("engine-busy-cancel").click();
          await expect.poll(() => outcome(page, `c${cycle}`), { timeout: 15_000 }).toMatchObject({ ok: false, name: "EngineUserCancelledError", restarted: false });
          await expect(page.getByTestId("engine-busy-notice")).toHaveCount(0);
          expect(await engineNow(), "an interruptible hang is stopped without a restart").toBe(old);
          await expectSameState(before, kind);
          break;
        }
        case "hang-cancel-restart": {
          await send(page, `c${cycle}`, { type: "diagnostics.hang", mode: "ignoreCancel", ms: unique }, { busy: { kind: "other" } });
          await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 10_000 });
          await page.getByTestId("engine-busy-cancel").click();
          await expect.poll(() => outcome(page, `c${cycle}`), { timeout: 20_000 }).toMatchObject({ ok: false, name: "EngineUserCancelledError", restarted: true });
          await recovered();
          await expectSameState(before, kind);
          break;
        }
        case "refusal": {
          // The same work hangs twice (the client's time limit stops the engine): the third time it is refused without a restart (HC-MAIN-026 / HC-FILE-007
          // are what the windows show for such a refusal); other work still goes out.
          const command = { type: "diagnostics.hang", mode: "busy", ms: unique + 500_000 };
          for (const round of [1, 2]) {
            await send(page, `c${cycle}r${round}`, command, { timeoutMs: 1500 });
            await expect.poll(() => outcome(page, `c${cycle}r${round}`), { timeout: 20_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
            await recovered();
          }
          const pid = await engineNow();
          await send(page, `c${cycle}r3`, command);
          await expect.poll(() => outcome(page, `c${cycle}r3`), { timeout: 5000 }).toMatchObject({ ok: false, name: "EngineRefusedError" });
          expect(await engineNow(), "a refused request does not restart the engine").toBe(pid);
          await send(page, `c${cycle}ok`, { type: "diagnostics.hang", mode: "busy", ms: 20 });
          await expect.poll(() => outcome(page, `c${cycle}ok`), { timeout: 5000 }).toEqual({ ok: true });
          await expectSameState(before, kind);
          break;
        }
      }

      const current = await recovered();
      detail.engine = { old, current, replaced: current !== old };
      await noLeftOvers(current);
      return detail;
    }

    // ---- the cycles -------------------------------------------------------------------------------------------------------------------

    const kindsSeen = new Map<Injection, number>();
    for (let cycle = 1; cycle <= CYCLES; cycle++) {
      const started = Date.now();
      // Work: a box (with a fillet most of the time), now and then a drawn sketch with an extrusion, undo and redo.
      await workBox(random() < 0.7);
      if (cycle % 5 === 0) await workSketch();
      if (cycle % 4 === 0) await workUndoRedo();
      // Every few cycles the work is saved and opened again (and started over once the document has grown), so the file path is part of the soak.
      if (cycle % 3 === 0) {
        const state = await settledState();
        await save();
        const saved = await settledState();
        expect(saved.timeline, "saving changes nothing in the document").toBe(state.timeline);
        await fileMenu(page, "new");
        await expect(page.getByTestId("document-name")).toHaveText("Untitled");
        named = false;
        await files.answerOpen(projectPath);
        await page.keyboard.press("Control+o");
        await expect(page.getByTestId("document-name")).toHaveText("soak.hcube", { timeout: 60_000 });
        named = true;
        await expectSameState({ ...state, dirty: false }, `cycle ${cycle}: Save, New, Open`);
      }
      if (JSON.parse((await documentState(page)).timeline).length > 30) {
        // A fresh document keeps each cycle's engine work small; the old project was saved above or is dropped here.
        if ((await documentState(page)).dirty) await save();
        await fileMenu(page, "new");
        await expect(page.getByTestId("document-name")).toHaveText("Untitled");
        named = false;
        boxes = 0;
        await modelSettled(page);
      }

      const before = await settledState();
      let kind = pickWeighted(random, WEIGHTS);
      if ((kind === "crash-abort" || kind === "crash-nullcall" || kind === "crash-intdiv") && (crashes.get(kind) ?? 0) >= CRASH_BUDGET) kind = "kill-during-command";
      if (kind.startsWith("crash-")) crashes.set(kind, (crashes.get(kind) ?? 0) + 1);
      // Saving or opening needs a document worth saving; a project that is not dirty and not named is saved first by the case itself.
      kindsSeen.set(kind, (kindsSeen.get(kind) ?? 0) + 1);
      const detail = await inject(kind, cycle, before);
      const sample = await sampleMemory(electron, page, cycle);
      memory.push(sample);
      report.push({ cycle, kind, ms: Date.now() - started, ...detail, steps: JSON.parse(before.timeline).length, bodies: before.bodies.length, memory: sample });
      console.log(`[soak] cycle ${cycle}/${CYCLES} ${kind} ${JSON.stringify(detail)} rss=${(sample.mainRss / 1048576).toFixed(0)}MB heap=${(sample.mainHeapUsed / 1048576).toFixed(0)}MB page=${(sample.rendererHeap / 1048576).toFixed(0)}MB`);
      // What the program logged in the page is only the engine's own restarts; anything else is a finding.
      const unexpected = app.errors.filter((e) => !/engine|Engine|terminated|crash|exit|did not answer|refused|cancel/i.test(e));
      if (unexpected.length > 0) problems.push(`cycle ${cycle}: unexpected page errors: ${unexpected.join(" | ")}`);
      app.errors.length = 0;
    }

    // ---- the end ------------------------------------------------------------------------------------------------------------------------

    // Everything the program saved can be opened and is unchanged; the last state is saved and opened once more.
    const finalState = await settledState();
    await save();
    await fileMenu(page, "new");
    named = false;
    await files.answerOpen(projectPath);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("soak.hcube", { timeout: 60_000 });
    await expectSameState({ ...finalState, dirty: false }, "the last project opens with the same document");
    expect((await readDocument(page)).dirty).toBe(false);

    const warmUp = Math.min(Math.max(3, Math.ceil(CYCLES * 0.2)), Math.max(0, CYCLES - 6));
    const growth = [
      unboundedGrowth("main process resident set", memory.map((m) => m.mainRss), warmUp, 60 * 1048576, 0.25),
      unboundedGrowth("main process V8 heap", memory.map((m) => m.mainHeapUsed), warmUp, 20 * 1048576, 0.5),
      // The page holds the documents: it may fill while a document grows, but the cycles start a fresh document now and then, so it must level off.
      unboundedGrowth("page JavaScript heap", memory.map((m) => m.rendererHeap), warmUp, 150 * 1048576, 1),
    ].filter((g): g is string => g !== null);
    problems.push(...growth);

    const summary = { seed: SEED, cycles: CYCLES, warmUp, injections: Object.fromEntries(kindsSeen), enginesSeen: seenEngines.size, problems, report };
    mkdirSync(testInfo.outputDir, { recursive: true });
    const reportFile = join(testInfo.outputDir, "soak-report.json");
    writeFileSync(reportFile, JSON.stringify(summary, null, 2));
    await testInfo.attach("soak-report", { path: reportFile, contentType: "application/json" });
    console.log(`[soak] injections: ${JSON.stringify(Object.fromEntries(kindsSeen))}; engines seen: ${seenEngines.size}; report: ${reportFile}`);

    expect(await recovered()).toBeGreaterThan(0);
    await noLeftOvers((await engineNow()));
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

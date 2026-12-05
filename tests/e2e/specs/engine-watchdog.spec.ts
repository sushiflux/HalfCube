// Watch over hanging engine work (roadmap 1.4), in the real program with the native engine built with test commands
// (diagnostics.hang): a frozen engine is replaced after the liveness timeout; the "still computing" notice comes after 2 s and its
// "Abbrechen" stops work the engine can interrupt without a restart; work it cannot interrupt (mode ignoreCancel, like one phase of
// the sketch solver) ends with a restart about 3 s after the cancel; the same work that hangs twice without a cancel is refused without a
// restart, while work the user cancelled twice is not (a cancel is no strike).
// Requests go through the dev channel's engine session (window.__halfcubeSession), the notice is the real one in the main window.
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { engineChildren } from "../support/electron-app.ts";

interface Outcome {
  ok: boolean;
  name?: string;
  restarted?: boolean;
  message?: string;
  diagnostics?: string;
}

interface Hooks {
  __halfcubeSession?: {
    client: {
      request(command: unknown, options?: unknown): { id: number; reply: Promise<unknown> };
      hello: { engine: { testCommands: boolean } } | null;
    };
    getStatus(): { phase: string; history: { code: string; details: string }[] };
  };
  __watch?: Record<string, Outcome>;
}

async function openMain(app: AppUnderTest): Promise<void> {
  const { page } = app;
  await app.open("?screen=main&lang=de");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  const testCommands = await page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.client.hello?.engine.testCommands ?? false);
  test.skip(!testCommands, "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");
}

async function enginePid(app: AppUnderTest): Promise<number> {
  const mainPid = await app.electron.evaluate(() => process.pid);
  let pids: number[] = [];
  await expect
    .poll(() => {
      pids = engineChildren(mainPid);
      return pids.length;
    }, { timeout: 15_000 })
    .toBe(1);
  return pids[0]!;
}

/** Sends a diagnostics.hang in the page; its outcome lands in window.__watch[key]. Resolves with the request id. */
function sendHang(app: AppUnderTest, key: string, command: Record<string, unknown>, busy = true, limit?: number): Promise<number> {
  return app.page.evaluate(
    ({ key, command, busy, limit }) => {
      const w = window as unknown as Hooks;
      w.__watch ??= {};
      const handle = w.__halfcubeSession!.client.request(command, { ...(busy ? { busy: { kind: "other" } } : {}), ...(limit ? { timeoutMs: limit } : {}) });
      handle.reply.then(
        () => {
          w.__watch![key] = { ok: true };
        },
        (e: { name?: string; restarted?: boolean; message?: string; info?: { diagnostics?: string } }) => {
          w.__watch![key] = { ok: false, name: e.name, restarted: e.restarted, message: e.message, diagnostics: e.info?.diagnostics };
        },
      );
      return handle.id;
    },
    { key, command, busy, limit },
  );
}

function outcome(app: AppUnderTest, key: string): Promise<Outcome | null> {
  return app.page.evaluate((k) => (window as unknown as Hooks).__watch?.[k] ?? null, key);
}

async function sessionPhase(app: AppUnderTest): Promise<string | undefined> {
  return app.page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.getStatus().phase);
}

test.describe.configure({ mode: "serial" });

test("a frozen engine is replaced after the liveness timeout and the program stays usable", async ({ app }) => {
  await openMain(app);
  const first = await enginePid(app);
  const t0 = Date.now();
  await sendHang(app, "frozen", { type: "diagnostics.hang", mode: "frozen" }, false);
  await expect.poll(() => outcome(app, "frozen"), { timeout: 20_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
  const waited = Date.now() - t0;
  expect(waited, "ping every 1 s, timeout 5 s").toBeGreaterThan(4500);
  expect(waited).toBeLessThan(12_000);
  expect((await outcome(app, "frozen"))?.message).toMatch(/did not answer a liveness check/);
  await expect.poll(() => sessionPhase(app), { timeout: 20_000 }).toBe("ready");
  expect(await enginePid(app)).not.toBe(first);
  const history = await app.page.evaluate(() => (window as unknown as Hooks).__halfcubeSession!.getStatus().history.map((p) => p.code));
  expect(history).toEqual(["engine_hung"]);
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled();
});

test("the notice comes after 2 s; Abbrechen stops work the engine can interrupt, without a restart", async ({ app }) => {
  await openMain(app);
  const pid = await enginePid(app);
  const { page } = app;
  const notice = page.getByTestId("engine-busy-notice");
  await sendHang(app, "busy", { type: "diagnostics.hang", mode: "busy" });
  await page.waitForTimeout(1200);
  await expect(notice, "not before 2 s").toHaveCount(0);
  await expect(notice).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId("engine-busy-title")).toHaveText(/^Die Engine rechnet … \d+ s$/);
  await page.getByTestId("engine-busy-cancel").click();
  await expect.poll(() => outcome(app, "busy"), { timeout: 5000 }).toMatchObject({ ok: false, name: "EngineUserCancelledError", restarted: false });
  await expect(notice).toHaveCount(0);
  expect(await enginePid(app)).toBe(pid);
  expect(await sessionPhase(app)).toBe("ready");
});

test("work the engine cannot interrupt ends with a restart about 3 s after Abbrechen, with the cancel in the report", async ({ app }) => {
  await openMain(app);
  const first = await enginePid(app);
  const { page } = app;
  await sendHang(app, "stuck", { type: "diagnostics.hang", mode: "ignoreCancel" });
  await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 5000 });
  const t0 = Date.now();
  await page.getByTestId("engine-busy-cancel").click();
  await expect(page.getByTestId("engine-busy-title")).toHaveText("Wird abgebrochen …");
  await expect(page.getByTestId("engine-busy-cancel")).toBeDisabled();
  await expect.poll(() => outcome(app, "stuck"), { timeout: 10_000 }).toMatchObject({ ok: false, name: "EngineUserCancelledError", restarted: true });
  const waited = Date.now() - t0;
  expect(waited, "grace of 3 s after the engine reported the request running").toBeGreaterThan(2500);
  expect(waited).toBeLessThan(7000);
  const diagnostics = (await outcome(app, "stuck"))?.diagnostics ?? "";
  expect(diagnostics).toContain('cancel requested for command "diagnostics.hang"');
  expect(diagnostics).not.toMatch(/ended .* after its cancel/);
  await expect(page.getByTestId("status-message")).toHaveText("Die Berechnung ließ sich nicht sofort anhalten; die Engine wurde neu gestartet.");
  await expect.poll(() => sessionPhase(app), { timeout: 20_000 }).toBe("ready");
  expect(await enginePid(app)).not.toBe(first);
  const report = await app.page.evaluate(() => (window as unknown as Hooks).__halfcubeSession!.getStatus().history.at(-1)?.details ?? "");
  expect(report).toMatch(/Cancelled request that did not stop: \d+/);
  expect(report).toContain("cancelled by the user");
});

test("work the user cancelled twice is not locked: it is sent again and can be cancelled again", async ({ app }) => {
  await openMain(app);
  const { page } = app;
  const command = { type: "diagnostics.hang", mode: "ignoreCancel", ms: 600_000 };
  for (const round of [1, 2]) {
    await sendHang(app, `round${round}`, command);
    await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 5000 });
    await page.getByTestId("engine-busy-cancel").click();
    await expect.poll(() => outcome(app, `round${round}`), { timeout: 10_000 }).toMatchObject({ restarted: true });
    await expect.poll(() => sessionPhase(app), { timeout: 20_000 }).toBe("ready");
  }
  // A cancel is no strike: the third request goes to the engine, the notice comes, and Abbrechen works as before.
  await sendHang(app, "round3", command);
  await expect(page.getByTestId("engine-busy-notice")).toBeVisible({ timeout: 5000 });
  expect(await outcome(app, "round3")).toBeNull();
  await page.getByTestId("engine-busy-cancel").click();
  await expect.poll(() => outcome(app, "round3"), { timeout: 10_000 }).toMatchObject({ ok: false, name: "EngineUserCancelledError", restarted: true });
  await expect.poll(() => sessionPhase(app), { timeout: 20_000 }).toBe("ready");
  const report = await app.page.evaluate(() => (window as unknown as Hooks).__halfcubeSession!.getStatus().history.at(-1)?.details ?? "");
  expect(report).toContain("no strike: the user had cancelled it");
});

test("the same work that hangs twice without a cancel is refused at once, without a restart", async ({ app }) => {
  await openMain(app);
  const { page } = app;
  const command = { type: "diagnostics.hang", mode: "busy", ms: 600_000 };
  for (const round of [1, 2]) {
    // The time limit of the client stops the engine: a hang nobody asked for, which counts as a strike.
    await sendHang(app, `round${round}`, command, false, 1500);
    await expect.poll(() => outcome(app, `round${round}`), { timeout: 10_000 }).toMatchObject({ ok: false, name: "EngineCrashedError" });
    await expect.poll(() => sessionPhase(app), { timeout: 20_000 }).toBe("ready");
  }
  const pid = await enginePid(app);
  await sendHang(app, "round3", command);
  await expect.poll(() => outcome(app, "round3"), { timeout: 2000 }).toMatchObject({ ok: false, name: "EngineRefusedError" });
  expect((await outcome(app, "round3"))?.message).toContain("stopped the engine 2 times in this program run");
  await expect(page.getByTestId("engine-busy-notice")).toHaveCount(0);
  expect(await enginePid(app)).toBe(pid);
  // Other work still goes out.
  await sendHang(app, "other", { type: "diagnostics.hang", mode: "busy", ms: 50 });
  await expect.poll(() => outcome(app, "other"), { timeout: 5000 }).toEqual({ ok: true });
});

// Large assemblies in the real program: time to open the file, memory of the processes, the time of one dimension change split into its stations,
// and the time of a frame while the view turns and while a part moves. Nothing of the product is changed; the program is watched through the hooks
// of the dev channel (window.__halfcube) by wrapping functions of the page at run time.
//
//   HALFCUBE_LOAD_CASE=a,b,c   which assemblies (default a and b, and c when a file is named; see scenes.ts)
//   HALFCUBE_LOAD_FILE=...     the project file of case c
//   HALFCUBE_LOAD_REPEAT=3     how often every value is taken
//   HALFCUBE_LOAD_FULL_BODIES=1  names and values of every body in every answer, as without model.sync.omitHeldBodies
//   HALFCUBE_LOAD_PROFILE=1    a CPU profile of one dimension change of the page (use HALFCUBE_E2E_NO_MINIFY=1 for names)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createEmptyDocument } from "../../app/src/document/index.ts";
import { serializeDocument } from "../../app/src/document/validate.ts";
import { engineChildren, launchElectron, resizeWindow, type LaunchedElectron } from "../e2e/support/electron-app.ts";
import { makeHarness } from "../e2e/support/files.ts";
import { SESSION_KEY } from "../e2e/support/manual-shots.ts";
import { repoRoot } from "../e2e/support/paths.ts";
import { dialogSettings, settingsFileOf, writeSettings } from "../e2e/support/settings.ts";
import { assembly, LARGE_FILE, withLongerExtrusion, type Assembly, type CaseName } from "./scenes.ts";
import { table } from "./stats.ts";

const CASES = (process.env.HALFCUBE_LOAD_CASE ?? (LARGE_FILE ? "a,b,c" : "a,b")).split(",") as CaseName[];
const REPEAT = Number(process.env.HALFCUBE_LOAD_REPEAT ?? 3);
const FULL_BODIES = process.env.HALFCUBE_LOAD_FULL_BODIES === "1";
const PROFILE = process.env.HALFCUBE_LOAD_PROFILE === "1";
const out = join(repoRoot, "_build", "perf", "assemblies");
const ORIGIN = "app://halfcube";
const WINDOW = { width: 1600, height: 1000 };

type Rows = Record<string, number[]>;
const add = (rows: Rows, name: string, value: number): void => void (rows[name] ??= []).push(value);

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The program on its main window with an empty document (or the given one), the engine ready. */
async function start(userData: string, document?: string): Promise<{ program: LaunchedElectron; page: Page; readyMs: number }> {
  const begin = performance.now();
  const program = await launchElectron({ userDataFolder: userData, language: "en", colorMode: "light" });
  const { page } = program;
  await resizeWindow(program.app, WINDOW.width, WINDOW.height);
  writeSettings(settingsFileOf(userData), dialogSettings({ updateCheck: "manual" }));
  await page.goto(`${ORIGIN}/licenses/halfcube-license.txt`);
  await page.evaluate(
    ([key, text]) => {
      localStorage.clear();
      sessionStorage.clear();
      sessionStorage.setItem(key!, text!);
    },
    [SESSION_KEY, document ?? serializeDocument(createEmptyDocument({ rootName: "Part" }))],
  );
  await page.goto(`${ORIGIN}/index.html?screen=main&lang=en`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 120_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 30_000 });
  await page.mouse.move(2, 2);
  return { program, page, readyMs: performance.now() - begin };
}

// ---- what the page is asked ----------------------------------------------------------------------------------------------------------------

interface ModelView {
  revision: number;
  pending: boolean;
  purpose: string | null;
  bodies: unknown[];
  timings: { rebuildMs: number; meshMs: number; encodeMs: number; totalMs: number } | null;
  steps: { cached: boolean; ms: number; state: string }[];
  outcome: string | null;
}
interface Hooks {
  __halfcube: {
    model: {
      getModelView(): ModelView;
      subscribeModel(listener: () => void): () => void;
      document: { getSnapshot(): unknown; commit(change: (doc: unknown) => unknown): void };
      sync: { link: { request(command: { type: string }, options?: unknown): { id: number; reply: Promise<unknown> } }; apply(result: unknown, document: unknown): void };
    };
    viewport: {
      getView(): View;
      perfFrames(path: View[]): Promise<{ cpuMs: number[]; wallMs: number[] }>;
      setCameraPose(pose: unknown, animate: boolean): void;
      getCameraPose(): { target: V3; eye: V3 };
      setLivePlacements(places: Map<string, unknown> | null): void;
      zoomToFit?(): void;
      whenIdle(): Promise<void>;
      bodyIds?(): unknown[];
      backend: { backend: string; adapter: string | null };
    };
    documentView: { showMoved(places: Map<string, unknown> | null): void };
  };
  __load: Load;
}
type V3 = [number, number, number];
type View = Record<string, unknown>;
interface Load {
  marks: Record<string, number>;
  json: { what: string; ms: number; chars: number; where: string }[];
  longest: number;
}

/**
 * Watches the page: the time of every large JSON.stringify and JSON.parse with where it was called from, long tasks, and (when a model is
 * there) the request to the engine, its answer and the taking over of the answer.
 */
const instrument = (page: Page): Promise<void> =>
  page.evaluate((fullBodies) => {
    const w = window as unknown as Hooks;
    const load: Load = (w.__load = { marks: {}, json: [], longest: 0 });
    const { model } = w.__halfcube;
    const stringify = JSON.stringify, parse = JSON.parse;
    const note = (what: string, ms: number, chars: number) => {
      if (chars < 300_000) return;
      const where = (new Error().stack ?? "")
        .split("\n")
        .slice(3, 8)
        .map((line) => line.trim().replace(/^at /, "").replace(/\(?app:\/\/[^/]+\/assets\//, "(").replace(/-[\w-]{8}\.js/, ".js"))
        .join(" < ");
      load.json.push({ what, ms, chars, where });
    };
    JSON.stringify = ((...args: Parameters<typeof stringify>) => {
      const t = performance.now();
      const text = stringify(...args);
      note("stringify", performance.now() - t, text?.length ?? 0);
      return text;
    }) as typeof stringify;
    JSON.parse = ((...args: Parameters<typeof parse>) => {
      const t = performance.now();
      const value = parse(...args);
      note("parse", performance.now() - t, args[0].length);
      return value as unknown;
    }) as typeof parse;
    const link = model.sync.link;
    const request = link.request.bind(link);
    link.request = (command, options) => {
      if (command.type !== "model.sync") return request(command, options);
      if (fullBodies) delete (command as { omitHeldBodies?: boolean }).omitHeldBodies;
      load.marks.send = performance.now();
      const handle = request(command, options);
      load.marks.sent = performance.now();
      void handle.reply.then(() => (load.marks.reply = performance.now()));
      return handle;
    };
    const apply = model.sync.apply.bind(model.sync);
    model.sync.apply = (result, document) => {
      load.marks.apply = performance.now();
      apply(result, document);
      load.marks.applied = performance.now();
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) load.longest = Math.max(load.longest, entry.duration);
    }).observe({ type: "longtask", buffered: false });
  }, FULL_BODIES);

/** Waits until the answer for the state is shown and drawn once (the frame waited for on the graphics card); the page's clock then. */
const drawn = (page: Page, after: number): Promise<number> =>
  page.evaluate(async (revision) => {
    const { model, viewport } = (window as unknown as Hooks).__halfcube;
    const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
    for (;;) {
      const view = model.getModelView();
      if (!view.pending && view.purpose === "commit" && view.revision > revision && view.bodies.length > 0) break;
      await new Promise((done) => setTimeout(done, 5));
    }
    await frame();
    await viewport.perfFrames([viewport.getView()]);
    return performance.now();
  }, after);

async function open(page: Page, program: LaunchedElectron, file: string, rows: Rows, label: string): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "halfcube-load-"));
  const files = await makeHarness(program.app, dir);
  await instrument(page);
  await files.answerOpen(file);
  await page.evaluate(() => {
    const load = (window as unknown as Hooks).__load;
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.ctrlKey && e.key === "o") load.marks.start = performance.now();
      },
      true,
    );
  });
  const before = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.getModelView().revision);
  await page.keyboard.press("Control+o");
  const done = await drawn(page, before);
  const got = await page.evaluate(() => {
    const w = window as unknown as Hooks;
    return { marks: w.__load.marks, timings: w.__halfcube.model.getModelView().timings!, json: w.__load.json };
  });
  const { marks, timings } = got;
  add(rows, `${label}: until first complete picture (s)`, (done - marks.start!) / 1000);
  add(rows, `${label}:   of it before the engine request (s)`, (marks.send! - marks.start!) / 1000);
  add(rows, `${label}:   of it engine rebuild (s)`, timings.rebuildMs / 1000);
  add(rows, `${label}:   of it tessellate (s)`, timings.meshMs / 1000);
  add(rows, `${label}:   of it request to answer, rest (s)`, (marks.reply! - marks.send! - timings.totalMs) / 1000);
  add(rows, `${label}:   of it answer to picture (s)`, (done - marks.reply!) / 1000);
  rmSync(dir, { recursive: true, force: true });
}

// ---- memory --------------------------------------------------------------------------------------------------------------------------------

function powershell(script: string): string {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true }).trim();
}

async function memory(program: LaunchedElectron, page: Page, rows: Rows): Promise<void> {
  const metrics = await program.app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, ws: m.memory.workingSetSize, peak: m.memory.peakWorkingSetSize, own: m.memory.privateBytes ?? 0 })));
  const of = (type: string) => metrics.filter((m) => m.type === type);
  const sum = (list: typeof metrics, key: "ws" | "peak" | "own") => list.reduce((a, m) => a + m[key], 0) / 1024;
  for (const [name, type] of [["main process", "Browser"], ["page process", "Tab"], ["GPU process", "GPU"]] as const) {
    add(rows, `memory ${name}: private (MB)`, sum(of(type), "own"));
    add(rows, `memory ${name}: working set, peak (MB)`, sum(of(type), "peak"));
  }
  const [engine] = engineChildren(program.pid);
  if (engine !== undefined) {
    const [own, peak] = powershell(`$p = Get-Process -Id ${engine}; "$($p.PrivateMemorySize64) $($p.PeakWorkingSet64)"`).split(" ").map((v) => Number(v) / 1048576);
    add(rows, "memory engine: private (MB)", own!);
    add(rows, "memory engine: working set, peak (MB)", peak!);
  }
  const gpu = of("GPU")[0];
  if (gpu) {
    const video = powershell(
      `(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Filter "Name LIKE 'pid[_]${gpu.pid}[_]%'" | Measure-Object DedicatedUsage -Sum).Sum`,
    );
    add(rows, "memory graphics card, dedicated (MB)", Number(video) / 1048576);
  }
  // What the page's memory is made of, after a garbage collection: what stays.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = (await cdp.send("Runtime.getHeapUsage")) as { usedSize: number; embedderHeapUsedSize?: number; backingStorageSize?: number };
  await cdp.detach();
  add(rows, "memory page: JavaScript heap kept (MB)", heap.usedSize / 1048576);
  add(rows, "memory page: array buffers (MB)", (heap.backingStorageSize ?? NaN) / 1048576);
  add(rows, "memory page: objects of the window's elements (MB)", (heap.embedderHeapUsedSize ?? NaN) / 1048576);
  add(rows, "page: elements in the window", await page.evaluate(() => document.getElementsByTagName("*").length));
}

// ---- one dimension change ----------------------------------------------------------------------------------------------------------------

async function change(page: Page, made: Assembly, by: number, rows: Rows, log: Load["json"]): Promise<void> {
  const before = await page.evaluate(() => {
    const w = window as unknown as Hooks;
    w.__load.json.length = 0;
    w.__load.longest = 0;
    w.__load.marks = {};
    return w.__halfcube.model.getModelView().revision;
  });
  const timeline = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot() as never);
  const next = withLongerExtrusion(timeline, made.changeStep, by).timeline;
  const step = next.find((f) => f.id === made.changeStep)!;
  await page.evaluate((changed) => {
    const w = window as unknown as Hooks;
    w.__load.marks.start = performance.now();
    w.__halfcube.model.document.commit((doc) => {
      const d = doc as { timeline: { id: string }[] };
      return { ...d, timeline: d.timeline.map((f) => (f.id === changed.id ? changed : f)) };
    });
    w.__load.marks.committed = performance.now();
  }, step as unknown as { id: string });
  const done = await drawn(page, before);
  const got = await page.evaluate(() => {
    const w = window as unknown as Hooks;
    const view = w.__halfcube.model.getModelView();
    return { load: w.__load, timings: view.timings!, steps: view.steps.filter((s) => !s.cached && s.state !== "suppressed").map((s) => s.ms), outcome: view.outcome };
  });
  expect(got.outcome).not.toBe("error");
  const m = got.load.marks;
  add(rows, "change: total until the new picture (ms)", done - m.start!);
  add(rows, "change:   commit of the document, request out (ms)", m.committed! - m.start!);
  add(rows, "change:     of it sending the request (ms)", m.sent! - m.send!);
  add(rows, "change:   request out to answer in the page (ms)", m.reply! - m.sent!);
  add(rows, "change:     engine computes the steps (ms)", got.steps.reduce((a, b) => a + b, 0));
  add(rows, "change:     engine rest of rebuild (ms)", got.timings.rebuildMs - got.steps.reduce((a, b) => a + b, 0));
  add(rows, "change:     tessellate (ms)", got.timings.meshMs);
  add(rows, "change:     engine encode (ms)", got.timings.encodeMs);
  add(rows, "change:     transfer and reading, both ways (ms)", m.reply! - m.sent! - got.timings.totalMs);
  add(rows, "change:   page takes the answer over (ms)", m.applied! - m.reply!);
  add(rows, "change:   redraw of window and view (ms)", done - m.applied!);
  add(rows, "change: steps built", got.steps.length);
  add(rows, "change: longest blocking task of the page (ms)", got.load.longest);
  add(rows, "change: large JSON.stringify in the page (ms)", got.load.json.filter((j) => j.what === "stringify").reduce((a, j) => a + j.ms, 0));
  add(rows, "change: large JSON.parse in the page (ms)", got.load.json.filter((j) => j.what === "parse").reduce((a, j) => a + j.ms, 0));
  add(rows, "change: text of the answer, when above 0.3 (MB)", Math.max(0, ...got.load.json.filter((j) => j.what === "parse").map((j) => j.chars)) / 1e6);
  log.splice(0, log.length, ...got.load.json);
}

/** A CPU profile of one dimension change and the functions with the most own time. */
async function profile(page: Page, made: Assembly, name: string): Promise<string> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
  await cdp.send("Profiler.start");
  await change(page, made, REPEAT + 1, {}, []);
  const { profile: taken } = await cdp.send("Profiler.stop");
  await cdp.detach();
  writeFileSync(join(out, `${name}.cpuprofile`), JSON.stringify(taken));
  const byId = new Map(taken.nodes.map((n) => [n.id, n]));
  const self = new Map<string, number>();
  (taken.samples ?? []).forEach((id, i) => {
    const f = byId.get(id)!.callFrame;
    const key = `${f.functionName || "(anonymous)"} ${f.url.split("/").pop() ?? ""}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (taken.timeDeltas?.[i] ?? 0) / 1000);
  });
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([n, ms]) => `${ms.toFixed(1).padStart(8)}  ${n}`)
    .join("\n");
}

// ---- frames ------------------------------------------------------------------------------------------------------------------------------

async function frames(page: Page, made: Assembly, rows: Rows): Promise<void> {
  const measured = await page.evaluate(
    async ([path, count]) => {
      const { viewport, documentView, model } = (window as unknown as Hooks).__halfcube;
      const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
      const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
      await viewport.whenIdle();
      const pose = viewport.getCameraPose();
      const offset = pose.eye.map((v, i) => v - pose.target[i]!);
      const turned = (angle: number) => {
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        return { ...pose, eye: [pose.target[0] + c * offset[0]! - s * offset[1]!, pose.target[1] + s * offset[0]! + c * offset[1]!, pose.target[2] + offset[2]!] };
      };
      const steps = count as number;
      const views: View[] = [];
      for (let i = 0; i < steps; i++) {
        viewport.setCameraPose(turned((i / steps) * 2 * Math.PI), false);
        views.push(viewport.getView());
      }
      viewport.setCameraPose(pose, false);
      const cost = await viewport.perfFrames(views);
      // The same turn through the frame loop of the program: what the screen really gets (capped by its refresh rate).
      const screen: number[] = [];
      let last = await frame();
      for (let i = 0; i < steps; i++) {
        viewport.setCameraPose(turned((i / steps) * 2 * Math.PI), false);
        const now = await frame();
        screen.push(now - last);
        last = now;
      }
      viewport.setCameraPose(pose, false);
      await viewport.whenIdle();
      // A part moves: its placement is set anew and the frame drawn, as while it is dragged (without the solving of connections).
      const moving: number[] = [];
      const placing: number[] = [];
      const bodies = (model.getModelView().bodies as { id: string }[]).slice(0, 5).map((b) => b.id);
      for (let i = 0; i < steps; i++) {
        const t = performance.now();
        const move: V3 = [10 + i, 0, 0];
        const to = { move, turn: [0, 0, 0, 1] };
        if (path) documentView.showMoved(new Map([[path, { ...to, move: [700 + i, 300, 0] }]]));
        else viewport.setLivePlacements(new Map(bodies.map((id) => [id, to])));
        placing.push(performance.now() - t);
        await viewport.perfFrames([viewport.getView()]);
        moving.push(performance.now() - t);
      }
      if (path) documentView.showMoved(null);
      else viewport.setLivePlacements(null);
      return {
        turn: median(cost.wallMs),
        turnMax: Math.max(...cost.wallMs),
        turnCpu: median(cost.cpuMs),
        screen: median(screen),
        screenMax: Math.max(...screen),
        move: median(moving),
        moveMax: Math.max(...moving),
        place: median(placing),
      };
    },
    [made.movedPath, 120] as const,
  );
  add(rows, "turning: one frame drawn and finished (ms)", measured.turn);
  add(rows, "turning:   slowest frame (ms)", measured.turnMax);
  add(rows, "turning:   of it processor (ms)", measured.turnCpu);
  add(rows, "turning: time between pictures on screen (ms)", measured.screen);
  add(rows, "turning:   longest gap (ms)", measured.screenMax);
  add(rows, "moving a part: place it, draw, finished (ms)", measured.move);
  add(rows, "moving a part:   slowest (ms)", measured.moveMax);
  add(rows, "moving a part:   of it placing (ms)", measured.place);
}

// ---- the measurement ----------------------------------------------------------------------------------------------------------------------

/** The file of a generated assembly: its document is put into a program and saved the way a user saves. */
async function saveAssembly(made: Assembly, file: string, rows: Rows): Promise<void> {
  const userData = mkdtempSync(join(tmpdir(), "halfcube-load-save-"));
  const { program, page } = await start(userData, serializeDocument(made.document));
  try {
    await page.waitForFunction(
      () => {
        const view = (window as unknown as Hooks).__halfcube.model.getModelView();
        return !view.pending && view.bodies.length > 0;
      },
      undefined,
      { timeout: 600_000 },
    );
    const outcome = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.getModelView().outcome);
    expect(outcome, "the generated assembly builds without errors").toBe("ok");
    const files = await makeHarness(program.app, userData);
    await files.answerSave(file);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toContainText(".hcube", { timeout: 60_000 });
    add(rows, "file size (MB)", statSync(file).size / 1048576);
  } finally {
    await program.close();
    rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

for (const kind of CASES) {
  test(`load of assembly ${kind}`, async () => {
    mkdirSync(out, { recursive: true });
    const made = assembly(kind);
    const rows: Rows = {};
    const work = mkdtempSync(join(tmpdir(), "halfcube-load-case-"));
    const file = kind === "c" ? LARGE_FILE! : join(work, `assembly-${kind}.hcube`);
    const facts: Record<string, unknown> = { case: kind, steps: made.document.timeline.length, bodies: made.bodies, places: made.places, changedStep: made.changeStep };
    const json: Load["json"] = [];
    try {
      if (kind !== "c") await saveAssembly(made, file, rows);
      for (let run = 0; run < REPEAT; run++) {
        // A program that has never seen the file (cold), then a new program on the same data folder, which finds the computed steps (warm).
        const userData = join(work, `data-${run}`);
        const cold = await start(userData);
        try {
          add(rows, "program start to empty main window (s)", cold.readyMs / 1000);
          await open(cold.page, cold.program, file, rows, "open cold");
          // The program keeps the computed steps once nothing has happened for a while.
          await wait(8000);
          await memory(cold.program, cold.page, rows);
        } finally {
          await cold.program.close();
        }
        const warm = await start(userData);
        try {
          await open(warm.page, warm.program, file, rows, "open warm");
          await wait(6000);
          if (run < REPEAT - 1) continue;
          facts.backend = await warm.page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.backend);
          for (let i = 1; i <= REPEAT; i++) {
            await change(warm.page, made, i, rows, json);
            await wait(6000);
          }
          if (PROFILE) writeFileSync(join(out, `${kind}-profile.txt`), await profile(warm.page, made, `${kind}-change`));
          await wait(6000);
          for (let i = 0; i < REPEAT; i++) await frames(warm.page, made, rows);
          await memory(warm.program, warm.page, {});
          await warm.page.screenshot({ path: join(out, `${kind}.png`) });
        } finally {
          await warm.program.close();
        }
      }
    } finally {
      rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      const text = `${JSON.stringify(facts)}\n${table(rows)}\n\nlarge JSON work of the last change:\n${json.map((j) => `${j.what} ${j.ms.toFixed(1)} ms ${(j.chars / 1e6).toFixed(2)} MB  ${j.where}`).join("\n")}\n`;
      console.log(`\n${text}`);
      writeFileSync(join(out, `app-${kind}.txt`), text);
      writeFileSync(join(out, `app-${kind}.json`), JSON.stringify({ facts, rows, json }, null, 1));
    }
  });
}

// Performance long test of the 3D view: the reference scenes of the demo page (?demo=viewport&bodies=reference and
// reference-heavy, app/src/dev/viewport-sample.ts referenceScene: 96 bodies in 12 coloured components with silhouettes, hidden edges,
// translucent bodies and sketches of every line kind; "heavy" adds two tori of 500 000 triangles) orbited on a fixed path, with WebGPU and
// with the WebGL2 fallback. Only with HALFCUBE_PERF=1, always in one worker (the GPU must not be shared with another test program):
//
//   HALFCUBE_PERF=1 node tests/e2e/run.mjs viewport-perf --workers=1
//
// HALFCUBE_PERF_FRAMES=<n> changes the length of the path (default 360), HALFCUBE_PERF_RUN=<name> the output folder, HALFCUBE_PERF_PROFILE=1
// adds a CPU profile of each orbit (with HALFCUBE_E2E_NO_MINIFY=1 for readable names).
//
// Measured per scene, backend and display style:
//   - cost per frame: every frame drawn on its own and waited for on the GPU (Viewport.perfFrames), so the numbers are not capped by the
//     screen's refresh: p50, p95, p99, max, and the frames over the budget of 60, 120 and 144 Hz (16.7, 8.3, 6.9 ms). Without pipelining
//     (CPU and GPU of one frame one after the other), so a little above what a real orbit costs;
//   - GPU time per frame from the timestamps of the render passes (renderer.resolveTimestampsAsync), where the device records them;
//   - the screen: the same path one step per animation frame, the intervals and how many of them missed a refresh;
//   - hand-over of the bodies as new arrays (a rebuild), the first frame after it, a colour change of every component, the first frame
//     after a change of the display style, picking at 200 points and a window selection in both directions.
//   - one part of many moved frame by frame (scenes "60 parts, 20 of them equal" and "40 screws"): work per frame, memory on the card and what is uploaded
//     to it, with live placements and, for comparison, with the part's points moved by the processor and handed over as a new mesh.
// Output: _build/perf/<run>/<scene>-<backend>.json per test (placed-<scene>-<backend>.json for the moved parts) and _build/perf/<run>/summary.md (and .json) for the run. Each file names the
// adapter: "NVIDIA" in it is the real graphics card, "SwiftShader" / "Basic Render Driver" / "llvmpipe" software rendering, whose numbers
// show the processor side only. Binding budget ("60 Hz, 120 als Ziel"), checked on scene "reference", styles "shadedEdges"
// and "shadedHidden", both backends, only on a real GPU (otherwise the numbers are recorded and the assertions skipped): work per frame p95 below
// 16.7 ms, no frame over 33 ms, first frame after a colour change below 100 ms. Only reported, never failing: the first
// frame after a change of the display style and after a hand-over of new body arrays against 100 ms, and 120 Hz (8.3 ms p95) as "Ziel erreicht / nicht erreicht" in summary.md.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DisplayStyle } from "../../../app/src/viewport/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { repoRoot } from "../support/paths.ts";
import { rasterOf, takeUploads, watchUploads } from "../support/placed-parts.ts";
import { demo } from "../support/viewport.ts";

const enabled = process.env.HALFCUBE_PERF === "1";
const profiling = process.env.HALFCUBE_PERF_PROFILE === "1";
const run = process.env.HALFCUBE_PERF_RUN ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = join(repoRoot, "_build", "perf", run);

type Renderer = "auto" | "webgl2";
type Scene = "reference" | "reference-heavy";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const scenes: readonly Scene[] = ["reference", "reference-heavy"];
const styles: readonly DisplayStyle[] = ["shadedEdges", "shadedHidden"];
/** Frames of the orbit path (one full turn); the warm-up runs a shorter path first. */
const FRAMES = Number(process.env.HALFCUBE_PERF_FRAMES ?? 360);
/** The graphics quality (graphics.ts): the program's default level "high" unless HALFCUBE_PERF_GRAPHICS names another. */
const GRAPHICS = process.env.HALFCUBE_PERF_GRAPHICS ?? "high";
/** Binding limits and the 120 Hz target. */
const LIMITS = { p95Ms: 1000 / 60, maxMs: 33, firstFrameMs: 100, targetP95Ms: 1000 / 120 } as const;
const BUDGETS = { "60 Hz": 1000 / 60, "120 Hz": 1000 / 120, "144 Hz": 1000 / 144 } as const;

interface PerfFrames {
  cpuMs: number[];
  wallMs: number[];
  gpuMs: (number | null)[];
}

interface Stats {
  n: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

function stats(values: readonly number[]): Stats {
  const v = [...values].sort((a, b) => a - b);
  const at = (p: number) => v[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0;
  return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: v[v.length - 1] ?? 0 };
}

const overBudget = (values: readonly number[]) => Object.fromEntries(Object.entries(BUDGETS).map(([k, b]) => [k, values.filter((x) => x > b).length]));

/**
 * The frame's work: its CPU time plus the GPU time of its passes where the timestamps have them (CPU and GPU one after the other, as in
 * the worst case; without the wait for the GPU's answer, which is a property of the measurement, not of the frame). Without timestamps the
 * time until the GPU was done stands in for it. The budget counts are taken on this.
 */
const workOf = (f: PerfFrames): number[] => f.cpuMs.map((c, i) => { const g = f.gpuMs[i]; return g === null || g === undefined ? f.wallMs[i]! : c + g; });

function summarizeFrames(f: PerfFrames) {
  const gpu = f.gpuMs.filter((x): x is number => x !== null);
  const work = workOf(f);
  return { work: stats(work), cost: stats(f.wallMs), cpu: stats(f.cpuMs), gpu: gpu.length > 0 ? stats(gpu) : null, overBudget: overBudget(work) };
}

interface FirstFrame {
  wallMs: number;
  cpuMs: number;
  gpuMs: number | null;
}

const firstOf = (f: PerfFrames): FirstFrame => ({ wallMs: f.wallMs[0] ?? 0, cpuMs: f.cpuMs[0] ?? 0, gpuMs: f.gpuMs[0] ?? null });

interface StyleResult {
  firstFrameAfterSwitch: FirstFrame;
  work: Stats;
  cost: Stats;
  cpu: Stats;
  gpu: Stats | null;
  overBudget: Record<string, number>;
  screen: { intervals: Stats; refreshMs: number; missed: number; cpu: Stats };
  raw?: { wallMs: number[]; gpuMs: (number | null)[] };
}

interface RunResult {
  run: string;
  scene: Scene;
  graphics: string;
  requested: Renderer;
  backend: { backend: string; adapter: string | null; webglRenderer: string | null; msaaSamples: number; gpuTiming?: boolean; reversedDepth: boolean };
  device: "gpu" | "software" | "unknown";
  canvas: { width: number; height: number; dpr: number };
  info: { bodies: number; triangles: number; components: number; candidates: number };
  frames: number;
  handOver: { setBodiesMs: number; firstFrame: FirstFrame; untilIdleMs: number }[];
  silhouetteMainThreadMs: number;
  styles: Record<string, StyleResult>;
  budget: { binding: boolean; note: string; target120: Record<string, boolean>; styleSwitchOver100: Record<string, boolean> };
  lookChange: { setLooksMs: number; firstFrame: FirstFrame }[];
  pick: Stats & { hits: number };
  region: { insideMs: number; inside: number; touchingMs: number; touching: number };
  profiles?: Record<string, ProfileEntry[]>;
  when: string;
}

/** One function of a CPU profile: its own time over the profiled orbit (ms) and where it is. */
interface ProfileEntry {
  selfMs: number;
  name: string;
}

/**
 * With HALFCUBE_PERF_PROFILE=1: a CPU profile (DevTools protocol) of `run` (one more orbit, a hand-over, a switch), saved as <name>.cpuprofile, and the 25
 * functions with the most own time. Readable names need a bundle without minification (HALFCUBE_E2E_NO_MINIFY=1, prepare.ts).
 */
async function profiled(app: AppUnderTest, name: string, run: () => Promise<unknown>): Promise<ProfileEntry[]> {
  const cdp = await app.page.context().newCDPSession(app.page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  await run();
  const { profile } = await cdp.send("Profiler.stop");
  await cdp.detach();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${name}.cpuprofile`), JSON.stringify(profile));
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map<string, number>();
  const deltas = profile.timeDeltas ?? [];
  (profile.samples ?? []).forEach((id, i) => {
    const f = byId.get(id)?.callFrame;
    if (!f) return;
    const key = `${f.functionName || "(anonymous)"} ${f.url.split("/").pop() ?? ""}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (deltas[i] ?? 0) / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([n, ms]) => ({ name: n, selfMs: +ms.toFixed(1) }));
}

async function openScene(app: AppUnderTest, scene: Scene, renderer: Renderer): Promise<Page> {
  const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", bodies: scene, gputime: "1", display: "shadedEdges", graphics: GRAPHICS });
  if (renderer === "webgl2") q.set("renderer", "webgl2");
  await app.open(`?${q.toString()}`);
  await app.page.waitForFunction(() => (window as unknown as { __viewportDemo?: { perf?: unknown } }).__viewportDemo?.perf !== undefined, undefined, { timeout: 120_000 });
  await demo<void>(app.page, "viewport.whenIdle");
  return app.page;
}

/** Where the numbers come from: the real graphics card or software rendering. */
function deviceKind(adapter: string | null, webgl: string | null): "gpu" | "software" | "unknown" {
  const text = `${adapter ?? ""} ${webgl ?? ""}`;
  if (/swiftshader|basic render|llvmpipe|software|warp/i.test(text)) return "software";
  if (/nvidia|amd|radeon|intel|apple|adreno|mali/i.test(text)) return "gpu";
  return "unknown";
}

test.describe.configure({ mode: "serial" });

for (const scene of scenes) {
  for (const renderer of renderers) {
    test(`orbit cost of the ${scene} scene (${renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"})`, async ({ app }) => {
      test.skip(!enabled, "only with HALFCUBE_PERF=1");
      test.setTimeout(900_000);
      const page = await openScene(app, scene, renderer);
      const backend = await demo<{ backend: string; adapter: string | null; webglRenderer: string | null; msaaSamples: number; gpuTiming?: boolean; reversedDepth: boolean }>(page, "viewport.backend");
      const canvas = await page.evaluate(() => {
        const c = document.querySelector("canvas[data-viewport-canvas]") as HTMLCanvasElement;
        return { width: c.width, height: c.height, dpr: window.devicePixelRatio };
      });
      const info = await demo<{ bodies: number; triangles: number; components: number; candidates: number }>(page, "perf.info");
      if (renderer === "webgl2") expect(backend.backend).toBe("WebGL2");

      // Hand-over twice: the first after the load (caches warm), the second the same again.
      const profiles: Record<string, ProfileEntry[]> = {};
      const handOver = [await demo<{ setBodiesMs: number; firstFrame: PerfFrames; silhouetteMs: number }>(page, "perf.handOver"), await demo<{ setBodiesMs: number; firstFrame: PerfFrames; silhouetteMs: number }>(page, "perf.handOver")];
      if (profiling) profiles.handOver = await profiled(app, `${scene}-${backend.backend}-handover`, () => demo(page, "perf.handOver"));
      const silhouetteMainThreadMs = await demo<number>(page, "perf.silhouetteMs");

      const byStyle: Record<string, StyleResult> = {};
      for (const style of styles) {
        const change = await demo<{ firstFrame: PerfFrames }>(page, "perf.displayChange", [style]);
        if (profiling && style !== "shadedEdges") {
          // The first switch is the one measured above; for the profile the style is left and taken again on a fresh page would be cleaner,
          // but a second switch after a short detour already shows what is not cached.
          await demo(page, "perf.displayChange", ["shadedEdges"]);
          profiles[`switch-${style}`] = await profiled(app, `${scene}-${backend.backend}-switch-${style}`, () => demo(page, "perf.displayChange", [style]));
        }
        await demo<PerfFrames>(page, "perf.orbitCost", [60]);
        const cost = await demo<PerfFrames>(page, "perf.orbitCost", [FRAMES]);
        if (profiling) profiles[style] = await profiled(app, `${scene}-${backend.backend}-${style}`, () => demo(page, "perf.orbitCost", [FRAMES]));
        const screen = await demo<{ intervals: number[]; cpuMs: number[] }>(page, "perf.orbitScreen", [FRAMES]);
        const refresh = stats(screen.intervals).p50;
        byStyle[style] = {
          firstFrameAfterSwitch: firstOf(change.firstFrame),
          ...summarizeFrames(cost),
          screen: { intervals: stats(screen.intervals), refreshMs: refresh, missed: screen.intervals.filter((x) => x > refresh * 1.5).length, cpu: stats(screen.cpuMs) },
          raw: { wallMs: cost.wallMs.map((x) => +x.toFixed(3)), gpuMs: cost.gpuMs.map((x) => (x === null ? null : +x.toFixed(3))) },
        };
        expect(cost.wallMs.length).toBe(FRAMES);
        // Sanity limit for every scene; the binding budget follows after the loop.
        expect(stats(workOf(cost)).p50, `${style}: usable while orbiting`).toBeLessThan(100);
      }
      const looks = [await demo<{ setLooksMs: number; firstFrame: PerfFrames }>(page, "perf.lookChange", [1]), await demo<{ setLooksMs: number; firstFrame: PerfFrames }>(page, "perf.lookChange", [2])];
      await demo<{ firstFrame: PerfFrames }>(page, "perf.displayChange", ["shadedEdges"]);
      const pick = await demo<{ ms: number[]; hits: number }>(page, "perf.pick", [200]);
      const region = await demo<{ insideMs: number; inside: number; touchingMs: number; touching: number }>(page, "perf.region");

      // Binding budget: scene "reference", real GPU only. 120 Hz and the style-switch first frame are reported, never failing.
      const device = deviceKind(backend.adapter, backend.webglRenderer);
      const binding = scene === "reference" && device === "gpu";
      const note = scene !== "reference" ? "Szene ohne verbindliches Budget (nur Messung)" : binding ? "verbindlich geprüft" : `nicht geprüft: kein echtes GPU-Gerät erkannt (${device})`;
      const target120: Record<string, boolean> = {};
      const styleSwitchOver100: Record<string, boolean> = {};
      for (const [style, s] of Object.entries(byStyle)) {
        target120[style] = s.work.p95 < LIMITS.targetP95Ms;
        styleSwitchOver100[style] = s.firstFrameAfterSwitch.wallMs >= LIMITS.firstFrameMs;
        if (!binding) continue;
        expect.soft(s.work.p95, `${style}: work p95 under 60 Hz`).toBeLessThan(LIMITS.p95Ms);
        expect.soft(s.work.max, `${style}: no frame over 33 ms`).toBeLessThan(LIMITS.maxMs);
      }
      if (binding) {
        looks.forEach((l, i) => expect.soft(firstOf(l.firstFrame).wallMs, `first frame after colour change ${i + 1} under 100 ms`).toBeLessThan(LIMITS.firstFrameMs));
      }

      const result: RunResult = {
        run,
        scene,
        graphics: GRAPHICS,
        requested: renderer,
        backend,
        device,
        canvas,
        info,
        frames: FRAMES,
        handOver: handOver.map((h) => ({ setBodiesMs: h.setBodiesMs, firstFrame: firstOf(h.firstFrame), untilIdleMs: h.silhouetteMs })),
        silhouetteMainThreadMs,
        styles: byStyle,
        budget: { binding, note, target120, styleSwitchOver100 },
        lookChange: looks.map((l) => ({ setLooksMs: l.setLooksMs, firstFrame: firstOf(l.firstFrame) })),
        pick: { ...stats(pick.ms), hits: pick.hits },
        region,
        ...(profiling ? { profiles } : {}),
        when: new Date().toISOString(),
      };
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, `${scene}-${backend.backend}.json`), JSON.stringify(result, null, 1));
      expect(app.errors, "no console errors").toEqual([]);
    });
  }
}

interface MoveCost {
  handOverMs: number[];
  cpuMs: number[];
  gpuMs: (number | null)[];
  wallMs: number[];
}

/** The scenes of the moved parts: how many, and which of them are the same part. */
const moveScenes = {
  "60 parts, 20 of them equal": rasterOf(60, (i) => (i % 3 === 0 ? "screw" : i % 3 === 1 ? `drum${i}` : `box${i}`), 48),
  "40 screws": rasterOf(40, () => "screw", 48),
} as const;

for (const [scene, parts] of Object.entries(moveScenes)) {
  for (const renderer of renderers) {
    test(`moving one part: ${scene} (${renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"})`, async ({ app }) => {
      test.skip(!enabled, "only with HALFCUBE_PERF=1");
      test.setTimeout(300_000);
      const page = await openScene(app, "reference", renderer);
      const backend = await demo<{ backend: string; adapter: string | null; webglRenderer: string | null }>(page, "viewport.backend");
      await demo<void>(page, "viewport.setSketches", [[]]);
      await demo<void>(page, "viewport.setBodies", [[]]);
      // The axes of the origin write two small buffers in every frame, whatever moves: they would count as uploads of the parts.
      await demo<void>(page, "viewport.setOriginVisible", [false]);
      await demo<void>(page, "viewport.setView", [{ target: [0, 20, 20], azimuth: 0.55, elevation: 0.6, distance: 760 }, false]);
      await demo<void>(page, "viewport.whenIdle");
      const bytes = async (): Promise<number> => (await demo<{ bufferBytes: number }>(page, "viewport.resourceStats")).bufferBytes;
      const empty = await bytes();
      const id = parts[Math.floor(parts.length / 2 / 3) * 3]!.id;
      await watchUploads(page);
      const result: Record<string, unknown> = {};
      for (const way of ["placed", "baked"] as const) {
        await demo<void>(page, "parts.set", [parts, way]);
        await demo<void>(page, "viewport.whenIdle");
        await demo<PerfFrames>(page, "viewport.perfFrames", [[await demo(page, "viewport.getView")]]);
        const memory = (await bytes()) - empty;
        // The first run takes the part out of its chunk and warms the shaders up; the second one is measured.
        await demo<MoveCost>(page, "parts.moveCost", [parts, id, 30, way]);
        await takeUploads(page);
        const cost = await demo<MoveCost>(page, "parts.moveCost", [parts, id, 120, way]);
        const uploads = await takeUploads(page);
        await demo<void>(page, "parts.live", [null]);
        const work = cost.cpuMs.map((c, i) => cost.handOverMs[i]! + c + (cost.gpuMs[i] ?? cost.wallMs[i]! - c));
        result[way] = { bytesOnCard: memory, frames: work.length, work: stats(work), handOver: stats(cost.handOverMs), cpu: stats(cost.cpuMs), gpu: stats(cost.gpuMs.filter((x): x is number => x !== null)), uploads: { ...uploads, perFrame: uploads.bytes / work.length } };
      }
      const device = deviceKind(backend.adapter, backend.webglRenderer);
      const report = { scene, backend: backend.backend, device, triangles: await demo<number>(page, "parts.triangles", [parts]), ...result };
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, `placed-${scene.replace(/\W+/g, "-")}-${backend.backend}.json`), JSON.stringify(report, null, 1));
      console.log(`[placed] ${JSON.stringify(report)}`);
      const placed = result.placed as { work: Stats; uploads: { count: number } };
      expect(app.errors, "no console errors").toEqual([]);
      expect(placed.uploads.count, "vertex and index buffers written while a part is moved").toBe(0);
      if (device === "gpu") expect.soft(placed.work.p95, "work p95 under 60 Hz while a part is moved").toBeLessThan(LIMITS.p95Ms);
    });
  }
}

test.afterAll(() => {
  if (!enabled) return;
  let files: string[];
  try {
    files = readdirSync(outDir).filter((f) => f.endsWith(".json") && f !== "summary.json" && !f.startsWith("placed-"));
  } catch {
    return;
  }
  const results = files.map((f) => JSON.parse(readFileSync(join(outDir, f), "utf8")) as RunResult);
  const ms = (x: number | null | undefined) => (x === null || x === undefined ? "–" : x.toFixed(2));
  const lines: string[] = [`# Leistungsmessung der 3D-Ansicht, Lauf ${run}`, ""];
  lines.push("Jedes Bild des festen Drehpfads einzeln gezeichnet und auf der GPU abgewartet (ohne Bildschirmtakt). „Arbeit“ = CPU-Zeit des Bildes + GPU-Zeit seiner Renderpässe (Zeitstempel), also ohne Überlappung von CPU und GPU; die Budget-Spalten zählen Bilder, deren Arbeit über 16,7 / 8,3 / 6,9 ms liegt. „mit Warten“ = bis die GPU fertig gemeldet hat (enthält die Rückmeldezeit des Treibers).", "");
  for (const r of results) {
    lines.push(`## ${r.scene}, ${r.backend.backend} (${r.device === "gpu" ? "echte GPU" : r.device === "software" ? "Software-Rendering" : "Gerät unklar"})`, "");
    lines.push(`Grafikstufe ${r.graphics}; Gerät: ${r.backend.adapter ?? r.backend.webglRenderer ?? "unbekannt"}; MSAA ${r.backend.msaaSamples}; GPU-Zeitstempel ${r.backend.gpuTiming ? "ja" : "nein"}; Zeichenfläche ${r.canvas.width} × ${r.canvas.height} px (DPR ${r.canvas.dpr}); ${r.info.bodies} Körper, ${r.info.components} Komponenten, ${r.info.triangles} Dreiecke, ${r.info.candidates} Silhouetten-Kandidaten.`, "");
    lines.push("| Darstellung | Arbeit p50 | p95 | p99 | max | CPU p50 | GPU p50 | GPU p95 | mit Warten p50 | > 16,7 ms | > 8,3 ms | > 6,9 ms | Bildschirm p50 | verpasste Takte | 1. Bild nach Wechsel |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
    for (const [style, s] of Object.entries(r.styles)) {
      lines.push(`| ${style} | ${ms(s.work.p50)} | ${ms(s.work.p95)} | ${ms(s.work.p99)} | ${ms(s.work.max)} | ${ms(s.cpu.p50)} | ${ms(s.gpu?.p50)} | ${ms(s.gpu?.p95)} | ${ms(s.cost.p50)} | ${s.overBudget["60 Hz"]} | ${s.overBudget["120 Hz"]} | ${s.overBudget["144 Hz"]} | ${ms(s.screen.intervals.p50)} | ${s.screen.missed} / ${s.screen.intervals.n} | ${ms(s.firstFrameAfterSwitch.wallMs)} |`);
    }
    lines.push("");
    const verdict = (b: boolean) => (b ? "Ziel erreicht" : "nicht erreicht");
    lines.push(`Verbindliches Budget (60 Hz, p95 < 16,7 ms, kein Bild > 33 ms, 1. Bild nach Farbwechsel < 100 ms): ${r.budget.note}. 120 Hz (p95 < 8,3 ms), nur Ziel: ${Object.entries(r.budget.target120).map(([k, v]) => `${k} ${verdict(v)}`).join(", ")}. 1. Bild nach Darstellungswechsel (nur berichtet, ${LIMITS.firstFrameMs} ms): ${Object.entries(r.styles).map(([k, s]) => `${k} ${ms(s.firstFrameAfterSwitch.wallMs)} ms${r.budget.styleSwitchOver100[k] ? " (über 100 ms)" : ""}`).join(", ")}; nach Übergabe neuer Körper-Arrays: ${r.handOver.map((h) => `${ms(h.firstFrame.wallMs)} ms`).join(", ")}.`, "");
    lines.push(`Übergabe der Körper (neue Arrays): ${r.handOver.map((h) => `${ms(h.setBodiesMs)} ms Hauptthread, 1. Bild ${ms(h.firstFrame.wallMs)} ms, bis Ruhe ${ms(h.untilIdleMs)} ms`).join("; ")}. Silhouetten-Kandidaten aller Körper als reine Funktion: ${ms(r.silhouetteMainThreadMs)} ms.`);
    lines.push(`Farbwechsel aller Komponenten: ${r.lookChange.map((l) => `${ms(l.setLooksMs)} ms, 1. Bild ${ms(l.firstFrame.wallMs)} ms`).join("; ")}.`);
    lines.push(`Auswahl: pick p50 ${ms(r.pick.p50)} ms, p95 ${ms(r.pick.p95)} ms, max ${ms(r.pick.max)} ms (${r.pick.hits}/${r.pick.n} Treffer); Fensterauswahl innen ${ms(r.region.insideMs)} ms (${r.region.inside}), berührend ${ms(r.region.touchingMs)} ms (${r.region.touching}).`, "");
  }
  writeFileSync(join(outDir, "summary.md"), lines.join("\n"));
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(results.map((r) => ({ ...r, styles: Object.fromEntries(Object.entries(r.styles).map(([k, v]) => [k, { ...v, raw: undefined }])) })), null, 1));
});

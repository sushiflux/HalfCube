// Dev-only demo page of the 3D view (?demo=viewport[&renderer=webgl2][&planes=0][&labels=xyz][&preset=touchpad][&theme=..&mode=..]
// [&display=<display style>][&heavy=1]):
// grid, origin, origin planes, two bodies with face and edge ids, sketch lines of every line kind, a preview line and the
// axis navigator. The Playwright suite drives it through window.__viewportDemo. &display= sets the start display style (types.ts,
// DisplayStyle; the control panel has no buttons for it, so its layout, which other tests rely on, stays as it is);
// &heavy=1 puts a torus of 500 000 triangles in place of the two bodies, for frame-time measurements.
// &bodies=coplanar puts two boxes with coplanar faces (and a sketch line on them) in place of the bodies (z-fighting checks).
// &offset=<mm>[,<mm>,<mm>] moves the whole scene that far from the origin (precision far out, e.g. 500000).
// &graphics=standard|high|maximum starts with the graphics options of that quality level (graphics.ts).
// &bodies=reference|reference-heavy puts the reference scene of the performance long test in place of the bodies (viewport-sample.ts,
// referenceScene: 96 bodies in 12 coloured components, line kinds, and with "heavy" two tori of 500 000 triangles); &gputime=1 has the
// renderer record GPU timestamps (ViewportOptions.gpuTiming). window.__viewportDemo.perf has the hooks of viewport-perf.spec.ts.
//
// Extrude mode (&extrude=1[&distance=15]): the two sample bodies, two pickable profiles on the top face of the box (setProfiles, the pick
// kind "profile" only), the drag arrow (setExtrudeHandle) and a translucent preview body that follows the distance, which the arrow
// changes through the extrudeHandle event, the way the main window wires it. window.__viewportDemo.extrude has the test hooks.
//
// Sketch mode (&sketch=1[&scene=gallery|states|stress][&plane=xy|xz|yz][&highlight=band|fill][&colour=green|blue]): the sketch rendering
// layer with a gallery of every state (fully constrained with a hole, under- and over-constrained, construction, circles,
// dimensions, constraints), a tool preview with hints and guides, hover and selection by the pointer, and plain HTML labels
// and glyphs placed at the layer's anchors the way the main window will do it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { i18n, useI18n } from "../i18n/runtime.ts";
import { themeStore, useTheme } from "../theme/runtime.ts";
import { themeKeys } from "../theme/themes.ts";
import { Button } from "../ui/Button.tsx";
import type { ViewGroup } from "../viewport/view-group.ts";
import { createViewport, displayStyles, navigationPresets, styleFromTheme, type AxisKey, type DisplayStyle, type EntityRef, type PlaneId, type NavigationPreset, type Viewport, type ViewportStyle } from "../viewport/index.ts";
import type { AxisLabelMode } from "../viewport/navigator-model.ts";
import type { ViewState } from "../viewport/camera.ts";
import type { RecordedFrame } from "../viewport/three-viewport.ts";
import { OriginHoverTip } from "../viewport/OriginHoverTip.tsx";
import { ViewportView } from "../viewport/ViewportView.tsx";
import { originPlaneFrame, planeToWorld } from "../viewport/geometry.ts";
import type { ScreenAnchor, SketchFullColour, SketchHighlight, SketchHit, SketchLayer, SketchLayerOptions } from "../viewport/index.ts";
import { boxBody, coplanarScene, demoScene, extrudeSample, freshBody, offsetScene, prismBody, referenceScene, torusBody, type DemoScene, type ReferenceScene } from "./viewport-sample.ts";
import { silhouetteCandidates } from "../viewport/silhouette.ts";
import type { Region } from "../viewport/region-select.ts";
import { getTheme } from "../theme/themes.ts";
import { graphicsForQuality, graphicsQualities, type GraphicsQuality } from "../viewport/graphics.ts";
import { makePartsHandle, type PartsHandle } from "./placed-parts.ts";
import { gallerySketch, statesSketch, stressSketch, type DemoPlane, type SketchDemo } from "./viewport-sketch-sample.ts";

export interface SketchHoverMeasurement {
  moves: number;
  curves: number;
  /** Mean and worst time of one layer.pick call, ms. */
  pickMeanMs: number;
  pickMaxMs: number;
  /** rAF-to-rAF time while the hover changes every frame. */
  frameMeanMs: number;
  frameP95Ms: number;
  frameMaxMs: number;
  /** Mean CPU time of one render call, ms. */
  cpuMeanMs: number;
  hits: number;
}

export interface FrameMeasurement {
  frames: number;
  /** rAF-to-rAF time while orbiting every frame, ms. */
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  /** Mean CPU time of one render call, ms. */
  meanCpuMs: number;
}

export interface WheelMeasurement {
  notches: number;
  /** Every animation frame of the whole run, also frames the page spent on other work: rAF-to-rAF time, ms. */
  rafFrames: number;
  rafMeanMs: number;
  rafP95Ms: number;
  rafMaxMs: number;
  /** Intervals over 25 ms (a frame missed at 60 Hz by more than half a frame). */
  rafOver25: number;
  /** Frames the viewport drew during the run, and the CPU time of one draw (grid update and render call), ms. */
  drawnFrames: number;
  cpuMeanMs: number;
  cpuMaxMs: number;
  /** View distance (mm) before and after the run. */
  distanceBefore: number;
  distanceAfter: number;
}

/** Test hooks of the extrude demo (&extrude=1). */
export interface ExtrudeDemoHandle {
  /** The distance the arrow and the preview show now. */
  distance(): number;
  /** The extrudeHandle events the viewport has sent since the last clearEvents(). */
  events(): { distance: number; phase: "start" | "move" | "end" }[];
  clearEvents(): void;
  /** Client coordinates of a point on the fill of the profile (the first triangle's centre) and of the arrow's tip and middle. */
  profilePoint(regionId: string): { x: number; y: number } | null;
  handleTip(): { x: number; y: number } | null;
  handleMiddle(): { x: number; y: number } | null;
  /** Sets the distance as the dialog would: arrow and preview follow. */
  setDistance(distance: number): void;
  /** Sets a list of distances one after another, `delayMs` apart (typing speed); resolves when the last one is in. */
  typeDistances(values: readonly number[], delayMs: number): Promise<void>;
  /** Sets the sample's profiles again `times` times in a row (a host that refreshes them often). */
  reapplyProfiles(times: number): void;
  /** The profile regions of the sample. */
  regionIds: string[];
}

/** One timed frame series of perfFrames (ms per frame). */
export interface PerfFrames {
  cpuMs: number[];
  wallMs: number[];
  gpuMs: (number | null)[];
}

/** The hooks of the performance long test (viewport-perf.spec.ts). */
export interface CoverageReport {
  /** WebGL2: instanced draws, of them with SAMPLE_ALPHA_TO_COVERAGE on, and the sample counts of the targets they drew into. */
  draws: number;
  drawsWithCoverage: number;
  drawSamples: number[];
  /** WebGPU: render pipelines with per-instance vertex buffers (the fat lines), of them with alphaToCoverageEnabled, and their sample counts. */
  pipelines: number;
  pipelinesWithCoverage: number;
  pipelineSamples: number[];
}

export interface PerfHandle {
  /** The reference scene: bodies, triangles, components. */
  info(): { bodies: number; triangles: number; components: number; candidates: number };
  /** The fixed orbit path (one full turn, the elevation swinging twice) drawn frame by frame, each finished on the GPU (Viewport.perfFrames). */
  orbitCost(frames: number): Promise<PerfFrames>;
  /** The same path, one step per animation frame (what the screen shows): rAF intervals and the CPU time of the drawn frames. */
  orbitScreen(frames: number): Promise<{ intervals: number[]; cpuMs: number[] }>;
  /** Hands the scene's bodies over again as new arrays (a rebuild): time on the main thread, then the cost of the first frame. */
  handOver(): Promise<{ setBodiesMs: number; firstFrame: PerfFrames; silhouetteMs: number }>;
  /** New colours for every component (setBodyLooks): time on the main thread and the first frame. */
  lookChange(round: number): Promise<{ setLooksMs: number; firstFrame: PerfFrames }>;
  /** Switches the display style: the first frame after it (shaders of styles not drawn before). */
  displayChange(style: DisplayStyle): Promise<{ firstFrame: PerfFrames }>;
  /** `count` picks spread over the view: time per pick. */
  pick(count: number): Promise<{ ms: number[]; hits: number }>;
  /** Window selection over the middle of the view, left to right (inside) and right to left (touching): time and number of refs. */
  region(): { insideMs: number; inside: number; touchingMs: number; touching: number };
  /**
   * Whether the lines are drawn with alpha to coverage into a multisampled target: switches to `style` and watches the first frame.
   * WebGL2: every instanced draw (the fat lines) with the state it ran in. WebGPU: every render pipeline made for it (the style's new
   * line passes) with its multisample state. Nothing of this is changed, only looked at.
   */
  coverage(style: DisplayStyle): Promise<CoverageReport>;
  /** The silhouette candidates of every body of the scene computed once on the main thread (the pure function), ms. */
  silhouetteMs(): number;
}

export interface ViewportDemoHandle {
  viewport: Viewport;
  /** Parts at places of their own, as one mesh or with moved points. */
  parts: PartsHandle;
  /** Reference scenes only (&bodies=reference...). */
  perf?: PerfHandle;
  /** Extrude mode only. */
  extrude?: ExtrudeDemoHandle;
  scene: DemoScene;
  /** Sketch mode only. */
  sketchLayer?: SketchLayer;
  sketch?: SketchDemo;
  /** Sketch mode: client coordinates of the sketch point (u, v). */
  sketchPoint?(u: number, v: number): { x: number; y: number };
  /** Sketch mode: moves the pointer over the sketch `moves` times (one move per frame) and measures picking and frames. */
  measureSketchHover?(moves: number): Promise<SketchHoverMeasurement>;
  /** Client coordinates of a point on something (face centre, edge middle, sketch entity middle, plane corner area). */
  clientPointOf(ref: EntityRef): { x: number; y: number } | null;
  /** Client coordinates of the point (u, v) on an origin plane. */
  planePoint(plane: PlaneId, u: number, v: number): { x: number; y: number } | null;
  /** Counts the "view" events a turn to an axis end causes until the view is idle again. */
  countViewEvents(axis: AxisKey, animate: boolean): Promise<number>;
  /** The eight corners of the content bounds in client coordinates. */
  contentCorners(): { x: number; y: number }[];
  /** Creates and disposes `count` extra viewports one after another; reports the canvases in the page before and after. */
  cycle(count: number): Promise<{ canvasesBefore: number; canvasesAfter: number; backend: string }>;
  /** Orbits by `dxPx` every animation frame for `frames` frames and reports the frame times. */
  measureOrbit(frames: number, dxPx: number): Promise<FrameMeasurement>;
  /**
   * Sends `notches` mouse-wheel notches (deltaY = 100 * direction, as a real wheel does) to the canvas, one every `intervalMs`,
   * with the pointer over the middle of the view, waits for the view to settle and reports the frame times of the whole run.
   * direction 1 = wheel down, -1 = wheel up.
   */
  measureWheel(notches: number, intervalMs: number, direction: 1 | -1): Promise<WheelMeasurement>;
  /** The zoom level circles and arcs of a finished sketch are tessellated for (null = none, the sketch has no arcs). */
  arcLevel(sketchId: string): number | null;
  /** Hands the scene's bodies to the viewport again and returns how long that took (silhouette candidates and upload), ms. */
  reloadBodiesMs(): number;
  /** What the graphics options did: depth buffer, ground placement, shadow maps rendered, the render origin and pixel ratio. */
  graphicsInfo(): { reversedDepth: boolean; ground: { center: number[]; half: number } | null; shadowRenders: number; renderOrigin: number[]; pixelRatio: number };
  /** The scene's offset from the origin (&offset=), mm. */
  offset: [number, number, number];
  /**
   * Replaces the bodies by boxes (sample boxBody: faces 0 bottom, 1 top, 2 front -Y, 3 back +Y, 4 left -X, 5 right +X; edge 4 is the
   * top front edge). Built here so a test can place them anywhere, also 5 000 000 mm out, without sending typed arrays.
   */
  /**
   * Draws frames back to back without waiting for the screen and returns the time per frame until the GPU is done (ms). "motion"
   * (default) orbits by dxPx per frame; "rest" draws rest-image samples at the standing camera (AA shift, effects, accumulation).
   */
  benchmarkFrames(frames: number, dxPx: number, mode?: "motion" | "rest"): Promise<{ frames: number; msPerFrame: number }>;
  /** The rest image: pipeline on, rest frames per image, samples drawn, last frame kind, passes of the last frame, more frames due. */
  restInfo(): { pipeline: boolean; frames: number; samplesDone: number; moving: boolean; lastFrame: string; passes: Record<string, boolean> | null; waiting: boolean };
  /** The current theme's style with some lighting values replaced (calibration of the lighting values in the theme). */
  setLighting(values: Partial<ViewportStyle["lighting"]>): void;
  setBoxes(boxes: readonly { id: string; min: [number, number, number]; max: [number, number, number]; color?: string; opacity?: number }[]): void;
  /**
   * Sets `view` (a camera change: moving frames, then the rest frames) and records every frame until the view settles. Pixels whose
   * colour differs by more than 6 levels between the first frame and the last are the "changed" ones; for them it reports the mean
   * change from the first frame to the last (`total`) and the mean change of each frame from the one before (`steps`), all in levels
   * of the largest channel. A pop is a single step that carries most of the total.
   */
  restTransition(view: ViewState, maxSide: number): Promise<{ kinds: string[]; samples: number[]; changed: number; total: number; steps: number[] }>;
  /** Switches the theme and the mode of the demo (the 3D view follows). */
  setTheme(theme: string, mode: "light" | "dark"): void;
  /** The canvas as drawn (its own pixels, no screenshot scaling), as a base64 PNG, with the canvas's place on the page in CSS pixels. */
  canvasPng(): Promise<{ png: string; width: number; height: number; rect: { left: number; top: number; width: number; height: number } }>;
}

declare global {
  interface Window {
    __viewportDemo?: ViewportDemoHandle;
  }
}

const refText = (ref: EntityRef | null): string => {
  if (!ref) return "none";
  switch (ref.kind) {
    case "plane": return `plane:${ref.plane}`;
    case "face": return `face:${ref.bodyId}:${ref.faceId}`;
    case "body": return `body:${ref.bodyId}`;
    case "component": return `component:${ref.componentId}`;
    case "edge": return `edge:${ref.bodyId}:${ref.edgeId}`;
    case "vertex": return `vertex:${ref.bodyId}:${ref.vertexId}`;
    case "construction": return `construction:${ref.stepId}`;
    case "sketch": return `sketch:${ref.sketchId}:${ref.entityId}`;
    case "sketchPoint": return `sketchPoint:${ref.sketchId}:${ref.pointId}`;
    case "profile": return `profile:${ref.sketchId}:${ref.regionId}`;
  }
};

/** The test hooks of the reference scene (PerfHandle). The orbit path is fixed by the scene's fitted start view, so every run draws the same frames. */
function makePerfHandle(viewport: Viewport, scene: ReferenceScene): PerfHandle {
  const hooks = viewport as unknown as { perfFrames(path: readonly ViewState[]): Promise<PerfFrames>; recentCpuTimes(count: number): number[] };
  const start = viewport.fittedView({ target: [0, 0, 0], azimuth: -Math.PI / 4, elevation: 0.55, distance: 500 });
  const path = (frames: number): ViewState[] =>
    Array.from({ length: frames }, (_, i) => {
      const t = i / frames;
      return { ...start, azimuth: start.azimuth + 2 * Math.PI * t, elevation: 0.5 + 0.3 * Math.sin(4 * Math.PI * t), distance: start.distance * 0.9 };
    });
  const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
  const looksOf = (round: number) =>
    new Map([...scene.looks].map(([id, look]) => {
      const shift = (n: string) => `#${((parseInt(n.slice(1), 16) + round * 0x101010) & 0xffffff).toString(16).padStart(6, "0")}`;
      return [id, { body: { ...look.body, color: shift(look.body.color) }, faces: new Map([...look.faces].map(([f, l]) => [f, { ...l, color: shift(l.color) }])) }];
    }));
  const one = () => hooks.perfFrames([viewport.getView()]);
  return {
    info: () => ({ bodies: scene.bodies.length, triangles: scene.triangles, components: scene.components, candidates: scene.bodies.reduce((n, b) => n + silhouetteCandidates(b).count, 0) }),
    orbitCost: async (frames) => {
      await viewport.whenIdle();
      const result = await hooks.perfFrames(path(frames));
      viewport.setView(start, false);
      return result;
    },
    orbitScreen: async (frames) => {
      await viewport.whenIdle();
      viewport.resetFrameStats();
      const views = path(frames);
      const intervals: number[] = [];
      let last = await nextFrame();
      for (const v of views) {
        viewport.setView(v, false);
        const now = await nextFrame();
        intervals.push(now - last);
        last = now;
      }
      await viewport.whenIdle();
      const cpu = hooks.recentCpuTimes(frames);
      viewport.setView(start, false);
      return { intervals, cpuMs: cpu };
    },
    handOver: async () => {
      await viewport.whenIdle();
      const fresh = scene.bodies.map(freshBody);
      const t0 = performance.now();
      viewport.setBodies(fresh);
      viewport.setBodyLooks(scene.looks);
      const setBodiesMs = performance.now() - t0;
      const firstFrame = await one();
      // The silhouette candidates may follow later (worker): wait until the view has nothing more to do.
      const t1 = performance.now();
      await viewport.whenIdle();
      return { setBodiesMs, firstFrame, silhouetteMs: performance.now() - t1 };
    },
    lookChange: async (round) => {
      await viewport.whenIdle();
      const looks = looksOf(round);
      const t0 = performance.now();
      viewport.setBodyLooks(looks);
      const setLooksMs = performance.now() - t0;
      return { setLooksMs, firstFrame: await one() };
    },
    displayChange: async (style) => {
      await viewport.whenIdle();
      viewport.setDisplayStyle(style);
      return { firstFrame: await one() };
    },
    pick: async (count) => {
      await viewport.whenIdle();
      const rect = viewport.canvas.getBoundingClientRect();
      const ms: number[] = [];
      let hits = 0;
      for (let i = 0; i < count; i++) {
        // A fixed scatter over the middle 80 % of the view (golden-ratio steps).
        const x = rect.left + rect.width * (0.1 + 0.8 * ((i * 0.6180339887) % 1));
        const y = rect.top + rect.height * (0.1 + 0.8 * ((i * 0.7548776662) % 1));
        const t0 = performance.now();
        if (viewport.pick(x, y)) hits++;
        ms.push(performance.now() - t0);
      }
      return { ms, hits };
    },
    region: () => {
      const rect = viewport.canvas.getBoundingClientRect();
      const box = (mode: "inside" | "touching"): Region => ({ kind: "rect", minX: rect.width * 0.2, minY: rect.height * 0.2, maxX: rect.width * 0.8, maxY: rect.height * 0.8, mode });
      let t0 = performance.now();
      const inside = viewport.selectRegion(box("inside")).length;
      const insideMs = performance.now() - t0;
      t0 = performance.now();
      const touching = viewport.selectRegion(box("touching")).length;
      return { insideMs, inside, touchingMs: performance.now() - t0, touching };
    },
    coverage: async (style) => {
      await viewport.whenIdle();
      const report: CoverageReport = { draws: 0, drawsWithCoverage: 0, drawSamples: [], pipelines: 0, pipelinesWithCoverage: 0, pipelineSamples: [] };
      const restore: (() => void)[] = [];
      type Method = (this: unknown, ...args: unknown[]) => unknown;
      const wrap = (proto: Record<string, Method> | undefined, name: string, look: (self: unknown, args: unknown[]) => void) => {
        const original = proto?.[name];
        if (!proto || !original) return;
        proto[name] = function (this: unknown, ...args: unknown[]) {
          look(this, args);
          return original.apply(this, args);
        };
        restore.push(() => { proto[name] = original; });
      };
      const globals = globalThis as unknown as { WebGL2RenderingContext?: { prototype: Record<string, Method> }; GPUDevice?: { prototype: Record<string, Method> } };
      for (const name of ["drawArraysInstanced", "drawElementsInstanced"]) {
        wrap(globals.WebGL2RenderingContext?.prototype, name, (self) => {
          const gl = self as WebGL2RenderingContext;
          report.draws++;
          if (gl.isEnabled(gl.SAMPLE_ALPHA_TO_COVERAGE)) report.drawsWithCoverage++;
          const samples = gl.getParameter(gl.SAMPLES) as number;
          if (!report.drawSamples.includes(samples)) report.drawSamples.push(samples);
        });
      }
      for (const name of ["createRenderPipeline", "createRenderPipelineAsync"]) {
        wrap(globals.GPUDevice?.prototype, name, (_self, args) => {
          const d = args[0] as { vertex?: { buffers?: ({ stepMode?: string } | null)[] }; multisample?: { count?: number; alphaToCoverageEnabled?: boolean } };
          if (!(d.vertex?.buffers ?? []).some((b) => b?.stepMode === "instance")) return;
          report.pipelines++;
          if (d.multisample?.alphaToCoverageEnabled === true) report.pipelinesWithCoverage++;
          const samples = d.multisample?.count ?? 1;
          if (!report.pipelineSamples.includes(samples)) report.pipelineSamples.push(samples);
        });
      }
      try {
        viewport.setDisplayStyle(style);
        await one();
      } finally {
        for (const r of restore) r();
      }
      return report;
    },
    silhouetteMs: () => {
      const t0 = performance.now();
      for (const b of scene.bodies) silhouetteCandidates(b);
      return performance.now() - t0;
    },
  };
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

export function DemoViewport() {
  const { theme, mode } = useTheme();
  const { language } = useI18n();
  const query = useMemo(() => new URLSearchParams(location.search), []);
  const renderer = query.get("renderer") === "webgl2" ? "webgl2" : "auto";
  const gpuTiming = query.get("gputime") === "1";
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [group, setGroup] = useState<ViewGroup | null>(null);
  const onGroup = useCallback((next: ViewGroup | null) => {
    setGroup(next);
    // This page has no document: the ids of its bodies are the names it gives them.
    setViewport(next as unknown as Viewport | null);
  }, []);
  const [preset, setPreset] = useState<NavigationPreset>(query.get("preset") === "touchpad" ? "touchpad" : "mouse");
  const [labels, setLabels] = useState<AxisLabelMode>(query.get("labels") === "xyz" ? "xyz" : "views");
  // The origin planes are drawn while the origin is shown; ?planes=0 hides them (the eyes of their tree rows), the "Planes" button toggles.
  const [planes, setPlanes] = useState(query.get("planes") !== "0");
  const [display, setDisplay] = useState<DisplayStyle>(() => {
    const d = query.get("display") as DisplayStyle | null;
    return d && displayStyles.includes(d) ? d : "shadedEdges";
  });
  const hidden = display === "shadedHidden";
  const [grid, setGrid] = useState(true);
  const [previewOn, setPreviewOn] = useState(true);
  /** What the projection and orbit-mode buttons show (the viewport holds the real state). */
  const [cameraModes, setCameraModes] = useState<{ projection: string; orbit: string }>({ projection: "perspective", orbit: "turntable" });
  const [hoverRef, setHoverRef] = useState<EntityRef | null>(null);
  const [selection, setSelection] = useState<readonly EntityRef[]>([]);
  const [measurement, setMeasurement] = useState<FrameMeasurement | null>(null);
  const offset = useMemo<[number, number, number]>(() => {
    const parts = (query.get("offset") ?? "").split(",").map(Number);
    return [Number.isFinite(parts[0]) ? parts[0]! : 0, Number.isFinite(parts[1]) ? parts[1]! : 0, Number.isFinite(parts[2]) ? parts[2]! : 0];
  }, [query]);
  const scene = useRef<DemoScene>(
    (() => {
      const base = demoScene();
      const accents = getTheme(themeStore.getState().theme).tokens[themeStore.getState().mode];
      const which = query.get("bodies");
      const bodies = query.get("heavy") === "1" ? { ...base, bodies: [torusBody("torus", [0, 0, 20], 40, 15, 500, 500)] } : which === "coplanar" ? coplanarScene(accents.accent1, accents.accent2) : which === "reference" || which === "reference-heavy" ? referenceScene(which === "reference-heavy") : base;
      return offset.some((v) => v !== 0) ? offsetScene(bodies, offset) : bodies;
    })(),
  );
  const graphicsQuery = query.get("graphics") as GraphicsQuality | null;
  const graphics = useMemo(() => (graphicsQuery && graphicsQualities.includes(graphicsQuery) ? graphicsForQuality(graphicsQuery) : undefined), [graphicsQuery]);
  const sketchMode = query.get("sketch") === "1";
  const extrudeMode = !sketchMode && query.get("extrude") === "1";
  const extrudeSampleRef = useRef(extrudeSample());
  const [distance, setDistance] = useState(Number(query.get("distance") ?? "15"));
  const distanceRef = useRef(distance);
  const handleEvents = useRef<{ distance: number; phase: "start" | "move" | "end" }[]>([]);
  /** &panel=0 hides the demo's own controls (for screenshots). */
  const showPanel = query.get("panel") !== "0";
  const [highlight, setHighlight] = useState<SketchHighlight>(query.get("highlight") === "fill" ? "fill" : "band");
  const [colour, setColour] = useState<SketchFullColour>(query.get("colour") === "blue" ? "blue" : "green");
  const [showDims, setShowDims] = useState(true);
  const [showCons, setShowCons] = useState(true);
  const [sketchPreview, setSketchPreview] = useState(true);
  const [skipped, setSkipped] = useState(false);
  const [sketchHover, setSketchHover] = useState<SketchHit | null>(null);
  const [sketchSelection, setSketchSelection] = useState<string[]>([]);
  const [anchors, setAnchors] = useState<{ dims: ScreenAnchor[]; cons: ScreenAnchor[] }>({ dims: [], cons: [] });
  const sketchSelectionRef = useRef<string[]>([]);
  const aligned = useRef(false);
  const sketchDemo = useMemo<SketchDemo>(() => {
    const plane = (["xy", "xz", "yz"] as const).includes(query.get("plane") as DemoPlane) ? (query.get("plane") as DemoPlane) : "xy";
    const scene = query.get("scene");
    return scene === "stress" ? stressSketch(plane) : scene === "states" ? statesSketch(plane) : gallerySketch(plane);
  }, [query]);
  const sketchOptions = useMemo<SketchLayerOptions>(() => ({ highlight, colour, showConstraints: showCons, showDimensions: showDims }), [highlight, colour, showCons, showDims]);
  const sketchView = useMemo(() => (skipped ? { ...sketchDemo.view, drag: { points: [], complete: true, profilesSkipped: true } } : sketchDemo.view), [sketchDemo, skipped]);

  useEffect(() => {
    if (!viewport) return;
    const s = scene.current;
    const reference = "looks" in s ? (s as ReferenceScene) : null;
    if (!sketchMode) {
      viewport.setBodies(s.bodies);
      if (reference) viewport.setBodyLooks(reference.looks);
      viewport.setSketches(extrudeMode ? [] : s.sketches);
    }
    const offHover = viewport.on("hover", (p) => setHoverRef(p?.ref ?? null));
    const offPick = viewport.on("pick", (p, mods) => {
      const next: EntityRef[] = p ? (mods.shift ? [...viewport.getSelection(), p.ref] : [p.ref]) : [];
      viewport.setSelection(next);
      setSelection(next);
    });
    const measureOrbit = async (frames: number, dxPx: number): Promise<FrameMeasurement> => {
      viewport.resetFrameStats();
      const times: number[] = [];
      let last = 0;
      await new Promise<void>((resolve) => {
        let n = 0;
        const tick = (now: number) => {
          if (last > 0) times.push(now - last);
          last = now;
          viewport.orbitBy(dxPx, 0);
          if (++n < frames) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      await viewport.whenIdle();
      const sorted = [...times].sort((a, b) => a - b);
      const stats = viewport.frameStats();
      return { frames: times.length, meanMs: times.reduce((a, b) => a + b, 0) / Math.max(1, times.length), p95Ms: percentile(sorted, 0.95), maxMs: sorted[sorted.length - 1] ?? 0, meanCpuMs: stats.meanCpuMs };
    };
    const clientPointOf = (ref: EntityRef): { x: number; y: number } | null => {
      let point: [number, number, number] | null = null;
      if (ref.kind === "face") {
        const body = s.bodies.find((b) => b.id === ref.bodyId);
        if (!body) return null;
        // The centre of a quad (two triangles), otherwise the centre of the middle triangle: always on the face.
        const tris: number[] = [];
        body.faceIds.forEach((f, t) => { if (f === ref.faceId) tris.push(t); });
        const use = tris.length <= 2 ? tris : [tris[Math.floor(tris.length / 2)]!];
        const sum: [number, number, number] = [0, 0, 0];
        for (const t of use) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) sum[c] = sum[c]! + body.positions[body.indices[t * 3 + k]! * 3 + c]! / (use.length * 3);
        point = sum;
      } else if (ref.kind === "edge") {
        const body = s.bodies.find((b) => b.id === ref.bodyId);
        const e = body?.edges;
        if (!e) return null;
        const i = e.ids.indexOf(ref.edgeId);
        const from = e.offsets[i]!, to = e.offsets[i + 1]!;
        const mid = Math.floor((from + to - 1) / 2);
        point = [e.positions[mid * 3]!, e.positions[mid * 3 + 1]!, e.positions[mid * 3 + 2]!];
        if ((to - from) % 2 === 0) {
          for (let c = 0; c < 3; c++) point[c] = (e.positions[mid * 3 + c]! + e.positions[(mid + 1) * 3 + c]!) / 2;
        }
      } else if (ref.kind === "vertex") {
        const v = s.bodies.find((b) => b.id === ref.bodyId)?.vertices;
        if (!v || ref.vertexId * 3 + 2 >= v.length) return null;
        point = [v[ref.vertexId * 3]!, v[ref.vertexId * 3 + 1]!, v[ref.vertexId * 3 + 2]!];
      } else if (ref.kind === "sketch") {
        const sk = s.sketches.find((x) => x.id === ref.sketchId);
        const ent = sk?.entities.find((x) => x.id === ref.entityId);
        if (!sk || !ent) return null;
        const g = ent.geometry;
        let uv: readonly [number, number] | null = null;
        if (g.type === "line") uv = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
        else if (g.type === "circle") uv = [g.center[0] + g.radius, g.center[1]];
        if (!uv) return null;
        const p = sk.plane;
        point = [p.origin[0] + p.xAxis[0] * uv[0] + p.yAxis[0] * uv[1], p.origin[1] + p.xAxis[1] * uv[0] + p.yAxis[1] * uv[1], p.origin[2] + p.xAxis[2] * uv[0] + p.yAxis[2] * uv[1]];
      } else if (ref.kind === "profile" || ref.kind === "body" || ref.kind === "component" || ref.kind === "construction" || ref.kind === "sketchPoint") {
        return null;
      } else {
        // A point near the plane's corner on the side the start view looks from, so no other plane and nothing solid is in front.
        const far = 110;
        point = ref.plane === "xy" ? [far, -far, 0] : ref.plane === "xz" ? [far, 0, far] : [0, -far, far];
      }
      const c = viewport.worldToClient(point);
      return c ? { x: c.x, y: c.y } : null;
    };
    const cycle = async (count: number) => {
      const canvasesBefore = document.querySelectorAll("canvas").length;
      let backend = "";
      for (let i = 0; i < count; i++) {
        const host = document.createElement("div");
        host.style.width = "320px";
        host.style.height = "200px";
        document.body.appendChild(host);
        const extra = await createViewport(host, { style: styleFromTheme(themeStore.getState().theme, themeStore.getState().mode), renderer });
        extra.setBodies(s.bodies);
        extra.setSketches(s.sketches);
        backend = extra.backend.backend;
        await extra.whenIdle();
        extra.dispose();
        host.remove();
      }
      return { canvasesBefore, canvasesAfter: document.querySelectorAll("canvas").length, backend };
    };
    const countViewEvents = async (axis: AxisKey, animate: boolean): Promise<number> => {
      let n = 0;
      const off = viewport.on("view", () => { n++; });
      viewport.alignToAxis(axis, animate);
      await viewport.whenIdle();
      off();
      return n;
    };
    const contentCorners = (): { x: number; y: number }[] => {
      const b = viewport.contentBounds();
      const out: { x: number; y: number }[] = [];
      for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
        const c = viewport.worldToClient([x, y, z]);
        if (c) out.push({ x: c.x, y: c.y });
      }
      return out;
    };
    const planePoint = (plane: PlaneId, u: number, v: number): { x: number; y: number } | null => {
      const c = viewport.worldToClient(planeToWorld(originPlaneFrame(plane), [u, v]));
      return c ? { x: c.x, y: c.y } : null;
    };
    const layer = viewport.sketchLayer();
    const sketchPoint = (u: number, v: number): { x: number; y: number } => {
      const rect = viewport.canvas.getBoundingClientRect();
      const p = layer.toScreen(u, v);
      return { x: rect.left + p.x, y: rect.top + p.y };
    };
    const measureSketchHover = async (moves: number): Promise<SketchHoverMeasurement> => {
      const rect = viewport.canvas.getBoundingClientRect();
      viewport.resetFrameStats();
      const picks: number[] = [];
      const frames: number[] = [];
      let hits = 0;
      let last = 0;
      for (let i = 0; i < moves; i++) {
        const x = 60 + ((i * 37) % Math.max(1, rect.width - 120));
        const y = 60 + ((i * 53) % Math.max(1, rect.height - 120));
        const t0 = performance.now();
        const hit = layer.pick(x, y);
        picks.push(performance.now() - t0);
        if (hit) hits++;
        layer.setHover(hit);
        await new Promise<void>((resolve) => {
          requestAnimationFrame((now) => {
            if (last > 0) frames.push(now - last);
            last = now;
            resolve();
          });
        });
      }
      await viewport.whenIdle();
      layer.setHover(null);
      const sorted = [...frames].sort((a, b) => a - b);
      const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
      return {
        moves,
        curves: sketchDemo.view.lines.length + sketchDemo.view.circles.length,
        pickMeanMs: mean(picks),
        pickMaxMs: Math.max(...picks),
        frameMeanMs: mean(frames),
        frameP95Ms: percentile(sorted, 0.95),
        frameMaxMs: sorted[sorted.length - 1] ?? 0,
        cpuMeanMs: viewport.frameStats().meanCpuMs,
        hits,
      };
    };
    const measureWheel = async (notches: number, intervalMs: number, direction: 1 | -1): Promise<WheelMeasurement> => {
      const rect = viewport.canvas.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height * 0.62;
      await viewport.whenIdle();
      viewport.resetFrameStats();
      const distanceBefore = viewport.getView().distance;
      const times: number[] = [];
      let last = 0;
      let running = true;
      const tick = (now: number) => {
        if (last > 0) times.push(now - last);
        last = now;
        if (running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const renders0 = viewport.renderCount;
      for (let i = 0; i < notches; i++) {
        viewport.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 * direction, deltaMode: 0, clientX, clientY, bubbles: true, cancelable: true }));
        await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
      }
      await viewport.whenIdle();
      await new Promise<void>((resolve) => setTimeout(resolve, 150));
      running = false;
      const sorted = [...times].sort((a, b) => a - b);
      const stats = viewport.frameStats();
      return {
        notches,
        rafFrames: times.length,
        rafMeanMs: times.reduce((a, b) => a + b, 0) / Math.max(1, times.length),
        rafP95Ms: percentile(sorted, 0.95),
        rafMaxMs: sorted[sorted.length - 1] ?? 0,
        rafOver25: times.filter((t) => t > 25).length,
        drawnFrames: viewport.renderCount - renders0,
        cpuMeanMs: stats.meanCpuMs,
        cpuMaxMs: stats.maxCpuMs,
        distanceBefore,
        distanceAfter: viewport.getView().distance,
      };
    };
    const arcLevel = (sketchId: string): number | null => (viewport as unknown as { sketchArcLevel(id: string): number | null }).sketchArcLevel(sketchId);
    const reloadBodiesMs = (): number => {
      const t0 = performance.now();
      viewport.setBodies(s.bodies);
      return performance.now() - t0;
    };
    const setLighting: ViewportDemoHandle["setLighting"] = (values) => {
      const base = styleFromTheme(themeStore.getState().theme, themeStore.getState().mode);
      viewport.setStyle({ ...base, lighting: { ...base.lighting, ...values } });
    };
    const setBoxes: ViewportDemoHandle["setBoxes"] = (boxes) => {
      viewport.setBodies(boxes.map((b) => ({ ...boxBody(b.id, b.min, b.max), ...(b.color ? { color: b.color } : {}), ...(b.opacity !== undefined ? { opacity: b.opacity } : {}) })));
    };
    const benchmarkFrames: ViewportDemoHandle["benchmarkFrames"] = (frames, dxPx, mode) => (viewport as unknown as { benchmarkFrames: ViewportDemoHandle["benchmarkFrames"] }).benchmarkFrames(frames, dxPx, mode);
    const restInfo = () => (viewport as unknown as { restInfo(): ReturnType<ViewportDemoHandle["restInfo"]> }).restInfo();
    const graphicsInfo = () => (viewport as unknown as { graphicsInfo(): ReturnType<ViewportDemoHandle["graphicsInfo"]> }).graphicsInfo();
    const restTransition: ViewportDemoHandle["restTransition"] = async (view, maxSide) => {
      await viewport.whenIdle();
      const recording = (viewport as unknown as { recordFrames(count: number, maxSide: number): Promise<RecordedFrame[]> }).recordFrames(400, maxSide);
      viewport.setView(view, false);
      const frames = await recording;
      const first = frames[0], final = frames[frames.length - 1];
      if (!first || !final) return { kinds: [], samples: [], changed: 0, total: 0, steps: [] };
      const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray, o: number) => Math.max(Math.abs(a[o]! - b[o]!), Math.abs(a[o + 1]! - b[o + 1]!), Math.abs(a[o + 2]! - b[o + 2]!));
      const changedAt: number[] = [];
      for (let o = 0; o < first.pixels.length; o += 4) if (diff(first.pixels, final.pixels, o) > 6) changedAt.push(o);
      const meanOver = (a: Uint8ClampedArray, b: Uint8ClampedArray) => changedAt.reduce((s, o) => s + diff(a, b, o), 0) / Math.max(1, changedAt.length);
      return {
        kinds: frames.map((f) => f.kind),
        samples: frames.map((f) => f.sample),
        changed: changedAt.length,
        total: meanOver(first.pixels, final.pixels),
        steps: frames.slice(1).map((f, i) => meanOver(frames[i]!.pixels, f.pixels)),
      };
    };
    const setTheme: ViewportDemoHandle["setTheme"] = (theme, mode) => {
      themeStore.setTheme(theme as (typeof themeKeys)[number]);
      themeStore.setMode(mode);
    };
    const canvasPng: ViewportDemoHandle["canvasPng"] = async () => {
      const bytes = (await viewport.capture(1 << 15)) ?? new Uint8Array();
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = viewport.canvas.getBoundingClientRect();
      return { png: btoa(binary), width: viewport.canvas.width, height: viewport.canvas.height, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
    };
    const perf: PerfHandle | undefined = reference ? makePerfHandle(viewport, reference) : undefined;
    window.__viewportDemo = {
      ...(perf ? { perf } : {}),
      viewport, parts: makePartsHandle(viewport), scene: s, clientPointOf, measureOrbit, measureWheel, cycle, countViewEvents, contentCorners, planePoint, arcLevel, reloadBodiesMs, graphicsInfo, offset, setBoxes, setLighting, benchmarkFrames, restInfo, restTransition, setTheme, canvasPng,
      ...(sketchMode ? { sketchLayer: layer, sketch: sketchDemo, sketchPoint, measureSketchHover } : {}),
    };
    return () => {
      offHover();
      offPick();
      delete window.__viewportDemo;
    };
  }, [viewport, renderer, sketchMode, sketchDemo, extrudeMode, offset]);

  // Extrude mode: the profiles, the arrow and the preview.
  useEffect(() => {
    if (!viewport || !extrudeMode) return;
    const sample = extrudeSampleRef.current;
    viewport.setProfiles(sample.profiles);
    viewport.setPickKinds(["profile"]);
    const off = viewport.on("extrudeHandle", (d, phase) => {
      handleEvents.current.push({ distance: d, phase });
      distanceRef.current = d;
      setDistance(d);
    });
    const client = (p: readonly [number, number, number]) => {
      const c = viewport.worldToClient(p);
      return c ? { x: c.x, y: c.y } : null;
    };
    const apply = (d: number) => {
      distanceRef.current = d;
      setDistance(d);
    };
    const extrude: ExtrudeDemoHandle = {
      distance: () => distanceRef.current,
      events: () => [...handleEvents.current],
      clearEvents: () => { handleEvents.current = []; },
      profilePoint: (regionId) => {
        const p = sample.profiles.find((x) => x.regionId === regionId);
        if (!p) return null;
        const t = p.triangles;
        const u = (t[0]! + t[2]! + t[4]!) / 3, v = (t[1]! + t[3]! + t[5]!) / 3;
        return client(planeToWorld(p.plane, [u, v]));
      },
      handleTip: () => client([sample.origin[0], sample.origin[1], sample.origin[2] + distanceRef.current]),
      handleMiddle: () => client([sample.origin[0], sample.origin[1], sample.origin[2] + distanceRef.current / 2]),
      setDistance: apply,
      typeDistances: async (values, delayMs) => {
        for (const v of values) {
          apply(v);
          await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        }
      },
      reapplyProfiles: (times) => { for (let i = 0; i < times; i++) viewport.setProfiles(sample.profiles); },
      regionIds: sample.profiles.map((p) => p.regionId),
    };
    if (window.__viewportDemo) window.__viewportDemo.extrude = extrude;
    return () => {
      off();
      viewport.setProfiles(null);
      viewport.setPickKinds(null);
      viewport.setExtrudeHandle(null);
      viewport.setPreview(null);
      if (window.__viewportDemo) delete window.__viewportDemo.extrude;
    };
  }, [viewport, extrudeMode]);
  useEffect(() => {
    if (!viewport || !extrudeMode) return;
    const sample = extrudeSampleRef.current;
    viewport.setExtrudeHandle({ origin: sample.origin, direction: [0, 0, 1], distance });
    // The preview is the first profile pulled by the distance (the second profile stays a plain target).
    viewport.setPreview(Math.abs(distance) > 1e-6 ? { bodies: [prismBody("preview", sample.plane, sample.profiles[0]!.triangles, 0, distance)] } : null);
  }, [viewport, extrudeMode, distance]);

  // Sketch mode: the sketch with its options, and the pointer.
  useEffect(() => {
    if (!viewport || !sketchMode) return;
    const layer = viewport.sketchLayer();
    layer.setSketch(sketchView, sketchOptions);
    if (!aligned.current) {
      aligned.current = true;
      layer.alignToSketch(false);
    }
  }, [viewport, sketchMode, sketchView, sketchOptions]);
  useEffect(() => {
    if (!viewport || !sketchMode) return;
    viewport.sketchLayer().setPreview(sketchPreview ? sketchDemo.preview : null);
  }, [viewport, sketchMode, sketchPreview, sketchDemo]);
  useEffect(() => {
    if (!viewport || !sketchMode) return;
    const layer = viewport.sketchLayer();
    const update = () => setAnchors({ dims: layer.dimensionAnchors(), cons: layer.constraintAnchors() });
    update();
    const off = layer.subscribe(update);
    const canvas = viewport.canvas;
    const local = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    let down: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      const hit = layer.pick(p.x, p.y);
      layer.setHover(hit);
      setSketchHover(hit);
    };
    const onDown = (e: PointerEvent) => { if (e.button === 0) down = local(e); };
    const onUp = (e: PointerEvent) => {
      const p = local(e);
      if (e.button !== 0 || !down || Math.hypot(p.x - down.x, p.y - down.y) > 4) return;
      down = null;
      const hit = layer.pick(p.x, p.y);
      const id = hit === null ? null : hit.kind === "region" ? hit.key : hit.kind === "origin" || hit.kind === "axis" ? null : hit.id;
      const next = id === null ? [] : e.shiftKey ? [...sketchSelectionRef.current, id] : [id];
      sketchSelectionRef.current = next;
      layer.setSelection(next);
      setSketchSelection(next);
    };
    const onLeave = () => { layer.setHover(null); setSketchHover(null); };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    return () => {
      off();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [viewport, sketchMode]);

  useEffect(() => { viewport?.setOriginParts({ planes: { xy: planes, xz: planes, yz: planes } }); }, [viewport, planes]);
  useEffect(() => { viewport?.setDisplayStyle(display); }, [viewport, display]);
  useEffect(() => { viewport?.setGridVisible(grid); }, [viewport, grid]);
  useEffect(() => { if (!sketchMode && !extrudeMode) viewport?.setPreview(previewOn ? scene.current.preview : null); }, [viewport, previewOn, sketchMode, extrudeMode]);

  const reloadWith = useCallback((next: Record<string, string>) => {
    const q = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(next)) q.set(k, v);
    location.search = q.toString();
  }, []);

  return (
    <div className="relative h-full w-full bg-bg text-fg">
      <div className="absolute inset-0">
        <ViewportView className="h-full w-full" navigationPreset={preset} axisLabels={labels} renderer={renderer} gpuTiming={gpuTiming} onViewport={onGroup} {...(graphics ? { graphics } : {})} {...(query.get("display") ? { displayStyle: display } : {})} />
        {group ? <OriginHoverTip viewport={group} /> : null}
      </div>
      <div className={`absolute top-3 left-3 flex max-w-[60%] flex-wrap items-center gap-1.5 rounded-card border border-line bg-surface/90 p-2${showPanel ? "" : " hidden"}`} data-testid="viewport-controls">
        {themeKeys.map((key) => (
          <Button key={key} variant={key === theme ? "primary" : "neutral"} onClick={() => themeStore.setTheme(key)}>{key}</Button>
        ))}
        <Button data-testid="vp-mode" onClick={() => themeStore.setMode(mode === "light" ? "dark" : "light")}>{mode}</Button>
        <Button onClick={() => i18n.setLanguage(language === "de" ? "en" : "de")}>{language}</Button>
        <span className="mx-1 h-5 w-px bg-line" />
        <Button data-testid="vp-fit" onClick={() => viewport?.fitAll()}>Fit all</Button>
        <Button data-testid="vp-zoom-selection" onClick={() => viewport?.zoomToSelection()}>Zoom to selection</Button>
        <Button data-testid="vp-planes" variant={planes ? "primary" : "neutral"} onClick={() => setPlanes(!planes)}>Planes</Button>
        <Button data-testid="vp-hidden" variant={hidden ? "primary" : "neutral"} onClick={() => setDisplay(hidden ? "shadedEdges" : "shadedHidden")}>Hidden edges</Button>
        <Button data-testid="vp-grid" variant={grid ? "primary" : "neutral"} onClick={() => setGrid(!grid)}>Grid</Button>
        <Button data-testid="vp-preview" variant={previewOn ? "primary" : "neutral"} onClick={() => setPreviewOn(!previewOn)}>Preview</Button>
        <Button data-testid="vp-preset" onClick={() => setPreset(navigationPresets[(navigationPresets.indexOf(preset) + 1) % navigationPresets.length]!)}>{preset}</Button>
        <Button data-testid="vp-labels" onClick={() => setLabels(labels === "views" ? "xyz" : "views")}>{labels}</Button>
        <Button
          data-testid="vp-projection"
          onClick={() => {
            if (!viewport) return;
            viewport.setProjection(viewport.getProjection() === "perspective" ? "orthographic" : "perspective");
            setCameraModes({ projection: viewport.getProjection(), orbit: viewport.getOrbitMode() });
          }}
        >
          {cameraModes.projection}
        </Button>
        <Button
          data-testid="vp-orbit-mode"
          onClick={() => {
            if (!viewport) return;
            viewport.setOrbitMode(viewport.getOrbitMode() === "turntable" ? "free" : "turntable");
            setCameraModes({ projection: viewport.getProjection(), orbit: viewport.getOrbitMode() });
          }}
        >
          {cameraModes.orbit}
        </Button>
        <Button data-testid="vp-renderer" onClick={() => reloadWith({ renderer: renderer === "webgl2" ? "auto" : "webgl2" })}>{renderer}</Button>
        {sketchMode ? (
          <>
            <span className="mx-1 h-5 w-px bg-line" />
            <Button data-testid="sk-highlight" variant={highlight === "fill" ? "primary" : "neutral"} onClick={() => setHighlight(highlight === "band" ? "fill" : "band")}>{highlight}</Button>
            <Button data-testid="sk-colour" variant={colour === "blue" ? "primary" : "neutral"} onClick={() => setColour(colour === "green" ? "blue" : "green")}>{colour}</Button>
            <Button data-testid="sk-dims" variant={showDims ? "primary" : "neutral"} onClick={() => setShowDims(!showDims)}>Dimensions</Button>
            <Button data-testid="sk-cons" variant={showCons ? "primary" : "neutral"} onClick={() => setShowCons(!showCons)}>Constraints</Button>
            <Button data-testid="sk-preview" variant={sketchPreview ? "primary" : "neutral"} onClick={() => setSketchPreview(!sketchPreview)}>Tool preview</Button>
            <Button data-testid="sk-skipped" variant={skipped ? "primary" : "neutral"} onClick={() => setSkipped(!skipped)}>Drag skips regions</Button>
            <Button data-testid="sk-align" onClick={() => viewport?.sketchLayer().alignToSketch()}>Align</Button>
          </>
        ) : null}
        <Button data-testid="vp-measure" onClick={() => { void window.__viewportDemo?.measureOrbit(120, 3).then(setMeasurement); }}>Measure orbit</Button>
      </div>
      {sketchMode ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="sketch-overlay">
          {anchors.dims.map((a) => {
            const d = sketchDemo.view.dimensions.find((x) => x.id === a.id);
            if (!d) return null;
            const text = d.kind === "angle" ? `${(d.measured ?? d.value.value).toFixed(1)}°` : `${d.kind === "diameter" ? "Ø " : d.kind === "radius" ? "R " : ""}${d.value.value.toFixed(2)}`;
            return (
              <div
                key={a.id}
                data-testid={`sk-dim-${a.id}`}
                className="mono absolute rounded-[3px] border px-1.5 text-[12px] leading-[20px]"
                style={{ left: a.x, top: a.y, transform: "translate(-50%, -50%)", background: "var(--c-surface)", borderColor: d.state !== "ok" ? "var(--c-sketch-over)" : "var(--c-dim-line)", color: "var(--c-dim-text)", minWidth: 56, textAlign: "center" }}
              >
                {d.driving ? text : `(${text})`}
              </div>
            );
          })}
          {anchors.cons.map((a) => {
            const id = a.id.replace(/#2$/, "");
            const c = sketchDemo.view.constraints.find((x) => x.id === id);
            if (!c) return null;
            const letter = { horizontal: "H", vertical: "V", parallel: "∥", perpendicular: "⊥", equal: "=", coincident: "●", pointOnCurve: "◎", fix: "F", tangent: "T", midpoint: "M", concentric: "C", collinear: "L", symmetric: "S", curvature: "K", polygon: "P" }[c.kind];
            return (
              <div
                key={a.id}
                data-testid={`sk-con-${a.id}`}
                className="mono absolute grid h-[18px] w-[18px] place-items-center rounded-[3px] border text-[11px] leading-none"
                style={{ left: a.x, top: a.y, transform: "translate(-50%, -50%)", background: "var(--c-surface)", borderColor: c.state === "ok" ? "var(--c-constraint)" : "var(--c-sketch-over)", color: "var(--c-constraint)" }}
              >
                {letter}
              </div>
            );
          })}
        </div>
      ) : null}
      <div className="mono pointer-events-none absolute bottom-3 left-3 rounded-card border border-line bg-surface/90 px-2.5 py-1.5 text-[12px] leading-5 text-muted" data-testid="viewport-info">
        <div data-testid="viewport-backend" data-backend={viewport?.backend.backend ?? ""}>
          {viewport ? `${viewport.backend.backend} · MSAA ${viewport.backend.msaaSamples}x · init ${viewport.backend.initMs.toFixed(0)} ms · ${viewport.backend.adapter ?? viewport.backend.webglRenderer ?? ""}` : "starting"}
        </div>
        {sketchMode ? (
          <>
            <div data-testid="sketch-hover">sketch hover: {sketchHover === null ? "none" : `${sketchHover.kind}:${"id" in sketchHover ? sketchHover.id : "key" in sketchHover ? sketchHover.key : "axis" in sketchHover ? sketchHover.axis : ""}`}</div>
            <div data-testid="sketch-selection">sketch selection: {sketchSelection.length === 0 ? "none" : sketchSelection.join(", ")}</div>
          </>
        ) : (
          <>
            {extrudeMode ? <div data-testid="extrude-state">extrude distance: {distance.toFixed(2)} mm</div> : null}
            <div data-testid="viewport-hover">hover: {refText(hoverRef)}</div>
            <div data-testid="viewport-selection">selection: {selection.length === 0 ? "none" : selection.map(refText).join(", ")}</div>
          </>
        )}
        {measurement ? (
          <div data-testid="viewport-measurement">
            orbit {measurement.frames} frames: mean {measurement.meanMs.toFixed(1)} ms, p95 {measurement.p95Ms.toFixed(1)} ms, max {measurement.maxMs.toFixed(1)} ms, CPU {measurement.meanCpuMs.toFixed(2)} ms
          </div>
        ) : null}
      </div>
    </div>
  );
}

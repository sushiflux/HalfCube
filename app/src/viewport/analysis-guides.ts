// The guides of the analysis displays: an arrow along a direction (the pull direction of a draft analysis) and a ring round a point (the place of the smallest
// radius). Both keep their size on the screen at every zoom, are drawn over everything like a manipulator, and have a narrow rim in the colour of the view so a
// red, green or blue line keeps apart from the body it lies over. The arrow has the look of the handles of the move command: a shaft and an open head of two
// arms, in the colour of the world axis it runs along and in the handle colour of the theme along any other direction. The shapes are plain functions of the
// camera (tested in Node); the part below only turns them into line layers when the camera or the content changed.
import * as THREE from "three/webgpu";
import { placeHidden, type AnalysisFrame, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { isOrthographic, worldPerPixelAt } from "./camera.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { LineLayer } from "./three-lines.ts";
import { xyzFrom } from "./render-origin.ts";
import type { AnalysisGuide, GuideVec } from "./types.ts";

/** Sizes in CSS pixels. */
export const GUIDE_PX = {
  arrowLength: 96,
  /** The head and the shaft of an arrow follow the handles of the theme (ViewportStyle.handle); these are used without a style. */
  headLength: 12,
  headRadius: 6,
  arrowWidth: 2.2,
  ringRadius: 9,
  dotRadius: 2.4,
  ringWidth: 1.8,
  /** The narrow rim in the colour of the view on each side of a line. */
  rim: 1.5,
} as const;

const RING_SEGMENTS = 28;
const DOT_SEGMENTS = 10;
/** A direction counts as along a world axis when it is within this of it (the sine of the angle). */
const ALONG_AXIS = 1e-6;

const AXIS_COLOURS = ["axisX", "axisY", "axisZ"] as const;

/** A guide's point or direction as the viewport's triple. */
export const vecOf = (v: GuideVec): Vec3 => (Array.isArray(v) ? (v as Vec3) : [(v as { x: number }).x, (v as { y: number }).y, (v as { z: number }).z]);

/** The world axis (0 x, 1 y, 2 z) a direction runs along, either way, or null for any other direction. */
export function axisOfDirection(direction: Vec3): 0 | 1 | 2 | null {
  if (!(length(direction) > 0)) return null;
  const unit = normalize(direction);
  for (const axis of [0, 1, 2] as const) {
    const others = [0, 1, 2].filter((i) => i !== axis).map((i) => unit[i]!);
    if (Math.hypot(others[0]!, others[1]!) < ALONG_AXIS) return axis;
  }
  return null;
}

/** The size of a pixel (mm) at a point; null while the point is behind the camera. */
export function pixelSizeAt(frame: AnalysisFrame, point: Vec3): number | null {
  const depth = dot(sub(point, frame.eye), frame.forward);
  return depth > 1e-9 ? worldPerPixelAt(frame.view, frame.lens, depth) : null;
}

const segmentsOf = (points: readonly Vec3[], closed: boolean): number[] => {
  const out: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(...points[i]!, ...points[i + 1]!);
  if (closed && points.length > 2) out.push(...points[points.length - 1]!, ...points[0]!);
  return out;
};

/**
 * The arrow from `from` along `direction` as line segments (x0 y0 z0 x1 y1 z1 each): the shaft and the two arms of the open head, which lie in the plane that
 * faces the eye. An arrow that points at the eye has no sideways direction on the screen: its head is a dot then. Empty for a point behind the camera.
 */
export function arrowSegments(frame: AnalysisFrame, from: Vec3, direction: Vec3, head: { lengthPx: number; radiusPx: number } = { lengthPx: GUIDE_PX.headLength, radiusPx: GUIDE_PX.headRadius }): number[] {
  const wpp = pixelSizeAt(frame, from);
  if (wpp === null || !(length(direction) > 0)) return [];
  const d = normalize(direction);
  const tip = add(from, scale(d, GUIDE_PX.arrowLength * wpp));
  const sight = isOrthographic(frame.view) ? frame.forward : normalize(sub(tip, frame.eye));
  const across = cross(d, sight);
  const side: Vec3 = length(across) < 1e-6 ? [0, 0, 0] : normalize(across);
  // The arms run back from the tip: head.lengthPx along the shaft and head.radiusPx to each side.
  const base = sub(tip, scale(d, head.lengthPx * wpp));
  const armA = add(base, scale(side, head.radiusPx * wpp));
  const armB = sub(base, scale(side, head.radiusPx * wpp));
  return [...from, ...tip, ...tip, ...armA, ...tip, ...armB];
}

/** The ring (with a dot in its middle) round `at`, in the plane that faces the eye, as line segments. Empty for a point behind the camera. */
export function ringSegments(frame: AnalysisFrame, at: Vec3): number[] {
  const wpp = pixelSizeAt(frame, at);
  if (wpp === null) return [];
  const circle = (radiusPx: number, count: number): Vec3[] =>
    Array.from({ length: count }, (_, i) => {
      const a = (2 * Math.PI * i) / count;
      return add(at, add(scale(frame.right, radiusPx * wpp * Math.cos(a)), scale(frame.up, radiusPx * wpp * Math.sin(a))));
    });
  return [...segmentsOf(circle(GUIDE_PX.ringRadius, RING_SEGMENTS), true), ...segmentsOf(circle(GUIDE_PX.dotRadius, DOT_SEGMENTS), true)];
}

/** Which colour layer a guide uses: the colour of the axis an arrow runs along, else the handle colour. */
export function guideColourKind(guide: AnalysisGuide): "axisX" | "axisY" | "axisZ" | "handle" {
  if (guide.look === "ring") return "handle";
  const axis = axisOfDirection(vecOf(guide.direction));
  return axis === null ? "handle" : AXIS_COLOURS[axis];
}

/** The segments of every guide, grouped by the colour layer they are drawn in. */
export function guideSegments(frame: AnalysisFrame, guides: readonly AnalysisGuide[], head?: { lengthPx: number; radiusPx: number }): Record<"axisX" | "axisY" | "axisZ" | "handle", number[]> {
  const out: Record<"axisX" | "axisY" | "axisZ" | "handle", number[]> = { axisX: [], axisY: [], axisZ: [], handle: [] };
  for (const guide of guides) out[guideColourKind(guide)].push(...(guide.look === "arrow" ? arrowSegments(frame, vecOf(guide.point), vecOf(guide.direction), head) : ringSegments(frame, vecOf(guide.point))));
  return out;
}

const KINDS = ["axisX", "axisY", "axisZ", "handle"] as const;
const RIM_ORDER = 41;
const LINE_ORDER = 42;
const onTop = (renderOrder: number) => ({ renderOrder, onTop: true });

export function createGuidesPart(host: AnalysisHost): AnalysisPart<AnalysisGuide> {
  const group = new THREE.Group();
  const rim = LineLayer.empty(onTop(RIM_ORDER));
  const layers = Object.fromEntries(KINDS.map((k) => [k, LineLayer.empty(onTop(LINE_ORDER))])) as Record<(typeof KINDS)[number], LineLayer>;
  group.add(rim.group, ...KINDS.map((k) => layers[k].group));
  group.visible = false;
  let content: readonly AnalysisGuide[] = [];
  // What is drawn of it: a ring whose place a section hides is left out. An arrow is no place on a body, it stays.
  let guides: readonly AnalysisGuide[] = [];
  // What was uploaded last: the camera and the guides it was made for, so a still camera uploads nothing.
  let drawnFor = "";
  let styled: ViewportStyle | null = null;
  let frame: AnalysisFrame | null = null;

  const restyle = (): void => {
    const style = host.style();
    styled = style;
    for (const kind of KINDS) {
      const colour = kind === "handle" ? style.handle.color : style.lines[kind].color;
      layers[kind].applyStyle({ color: colour, width: kind === "handle" ? GUIDE_PX.ringWidth : style.handle.width, dash: [] });
    }
    rim.applyStyle({ color: style.background, width: style.handle.width + 2 * GUIDE_PX.rim, dash: [] });
    drawnFor = "";
  };

  const choose = (): void => {
    guides = content.filter((g) => !(g.look === "ring" && g.bodyId !== undefined && placeHidden(host, vecOf(g.point), [g.bodyId])));
    drawnFor = "";
  };

  const upload = (): void => {
    if (!frame || guides.length === 0) {
      group.visible = false;
      return;
    }
    const f = frame;
    const key = [f.view.target.join(","), f.view.azimuth, f.view.elevation, f.view.roll ?? 0, f.view.distance, f.view.projection ?? "", f.lens.width, f.lens.height, f.lens.fovY].join("|");
    if (key === drawnFor) return;
    drawnFor = key;
    const handle = host.style().handle;
    const parts = guideSegments(f, guides, { lengthPx: handle.headLengthPx, radiusPx: handle.headRadiusPx });
    const all: number[] = [];
    for (const kind of KINDS) {
      layers[kind].replaceGeometry({ positions: xyzFrom(parts[kind]) });
      all.push(...parts[kind]);
    }
    rim.replaceGeometry({ positions: xyzFrom(all) });
    group.visible = all.length > 0;
  };

  return {
    group,
    set(next) {
      content = next;
      choose();
      if (!styled) restyle();
      upload();
    },
    restyle,
    bodiesChanged: () => undefined,
    shownChanged() {
      if (content.length === 0) return;
      choose();
      upload();
    },
    updateFrame(next) {
      frame = next;
      upload();
    },
    info: (): Readonly<Record<string, number>> => (content.length === 0 ? {} : { guides: guides.length, arrows: guides.filter((g) => g.look === "arrow").length, rings: guides.filter((g) => g.look === "ring").length }),
    dispose() {
      rim.dispose();
      for (const kind of KINDS) layers[kind].dispose();
      group.removeFromParent();
    },
  };
}

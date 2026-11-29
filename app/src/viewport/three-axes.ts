// The origin axes as lines of a fixed pixel width: the positive half solid out to the edge of the
// origin planes, then dashed and fading out; the negative half only dashed and paler (axis-style.ts has the shape and the opacities).
//
// Everything is built once in plane edges ("units": 1 = the edge of an origin plane) and the group is scaled by the edge in mm before
// every frame, so a zoom rebuilds nothing. Per axis there are two layers: the solid part (one segment, one opacity) and the dashed part
// (many short segments of one dash pattern, each with its own opacity: the fade, drawn in one call). Dash phases are in units too and the
// dash scale is pixels per unit. The axes lie behind every body (depth.ts): a face or an edge of a body on an axis covers it.
import * as THREE from "three/webgpu";
import { AXIS_DEPTH_SLOT } from "./depth.ts";
import { axisDashedBands, axisLook, axisPartOpacity, AXIS_SOLID_UNITS, type AxisIndex } from "./axis-style.ts";
import { LineLayer } from "./three-lines.ts";
import type { ViewportStyle } from "./style.ts";

const KINDS = ["axisX", "axisY", "axisZ"] as const;
const DIRECTIONS: readonly (readonly [number, number, number])[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const RENDER_ORDER = 12;
const BANDS = axisDashedBands();

/** Segments, dash phases and per-segment opacities of the dashed part of axis `k`, in plane edges. */
function dashedGeometry(k: number, opacityOf: (middle: number) => number): { positions: Float32Array; distanceStart: Float32Array; distanceEnd: Float32Array; opacities: Float32Array } {
  const n = BANDS.length;
  const positions = new Float32Array(n * 6);
  const distanceStart = new Float32Array(n);
  const distanceEnd = new Float32Array(n);
  const opacities = new Float32Array(n);
  const d = DIRECTIONS[k]!;
  BANDS.forEach((band, i) => {
    for (let c = 0; c < 3; c++) {
      positions[i * 6 + c] = d[c]! * band.from;
      positions[i * 6 + 3 + c] = d[c]! * band.to;
    }
    distanceStart[i] = band.phaseFrom;
    distanceEnd[i] = band.phaseTo;
    opacities[i] = opacityOf(band.middle);
  });
  return { positions, distanceStart, distanceEnd, opacities };
}

interface AxisLayers {
  solid: LineLayer;
  dashed: LineLayer;
  /** What the layers were last styled with (the style object and the hover); they are styled again when it changes. */
  style: ViewportStyle | null;
  hovered: boolean;
}

export class OriginAxes {
  readonly group = new THREE.Group();
  private readonly axes: AxisLayers[];
  private shown: readonly [boolean, boolean, boolean] = [true, true, true];
  private hover: AxisIndex | null = null;

  constructor(reversedDepth: boolean) {
    this.axes = DIRECTIONS.map((d, k) => {
      const solid = new LineLayer({ positions: new Float32Array([0, 0, 0, d[0] * AXIS_SOLID_UNITS, d[1] * AXIS_SOLID_UNITS, d[2] * AXIS_SOLID_UNITS]) }, { renderOrder: RENDER_ORDER, depthSlot: AXIS_DEPTH_SLOT });
      const dashed = new LineLayer(dashedGeometry(k, () => 1), { renderOrder: RENDER_ORDER, depthSlot: AXIS_DEPTH_SLOT });
      solid.setReversedDepth(reversedDepth);
      dashed.setReversedDepth(reversedDepth);
      this.group.add(solid.group, dashed.group);
      return { solid, dashed, style: null, hovered: false };
    });
    this.group.renderOrder = RENDER_ORDER;
  }

  setReversedDepth(reversed: boolean): void {
    for (const a of this.axes) {
      a.solid.setReversedDepth(reversed);
      a.dashed.setReversedDepth(reversed);
    }
  }

  /** Which axes are drawn (their own eye, the origin's eye, the grid and no open sketch decide; see ThreeViewport.axesDrawn). */
  setShown(shown: readonly [boolean, boolean, boolean]): void {
    this.shown = shown;
    this.axes.forEach((a, k) => {
      a.solid.visible = shown[k]!;
      a.dashed.visible = shown[k]!;
    });
  }

  /** The axis under the pointer is drawn thicker and in full colour. Returns true when that changed. */
  setHover(axis: AxisIndex | null): boolean {
    if (this.hover === axis) return false;
    this.hover = axis;
    return true;
  }

  get hovered(): AxisIndex | null {
    return this.hover;
  }

  /**
   * Scales the axes to this plane edge (mm) and brings the style up to date. `pxPerMm` is the scale of the screen at the origin: it
   * gives the dashes their length in pixels. Cheap: a scale, and styling only when the style or the hover changed.
   */
  update(style: ViewportStyle, edgeMm: number, pxPerMm: number): void {
    this.group.scale.setScalar(edgeMm);
    this.axes.forEach((axis, k) => {
      if (!this.shown[k]) return;
      const hovered = this.hover === k;
      // A style object is immutable (a new one comes with every theme or line change), so its identity says whether anything changed.
      if (axis.style !== style || axis.hovered !== hovered) {
        axis.style = style;
        axis.hovered = hovered;
        const line = style.lines[KINDS[k]!];
        const look = axisLook(line, hovered, style.axis);
        const dashed = style.axisDashed;
        axis.solid.applyStyle({ color: line.color, width: look.width, dash: [] });
        axis.solid.setOpacity(look.opacity);
        axis.dashed.applyStyle({ color: line.color, width: look.width * dashed.widthFactor, dash: dashed.dash });
        const opacities = dashedGeometry(k, (middle) => axisPartOpacity(middle, look, hovered, { rest: dashed.negativeOpacity, hover: dashed.negativeHoverOpacity })).opacities;
        axis.dashed.setSegmentOpacities(opacities);
      }
      axis.dashed.updateDashScale(pxPerMm * edgeMm);
    });
  }

  /** Forces the style to be applied again at the next update (after a style change). */
  invalidate(): void {
    for (const a of this.axes) a.style = null;
  }

  dispose(): void {
    for (const a of this.axes) {
      a.solid.group.removeFromParent();
      a.dashed.group.removeFromParent();
      a.solid.dispose();
      a.dashed.dispose();
    }
  }
}

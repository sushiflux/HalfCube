// The cosmetic thread on the screen: the three.js side of thread-cosmetic.ts. One line layer for the lines (over the body edges) and one dashed
// layer that shows the part of them inside a body faintly dotted, like the construction geometry does. What is drawn is decided by
// thread-cosmetic.ts; this file only uploads it. Nothing is created before the first thread appears.
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { distance } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { dependsOnCamera, threadDrawing, type CosmeticThread } from "./thread-cosmetic.ts";
import { LineLayer } from "./three-lines.ts";

const LINE_ORDER = 19;
const HIDDEN_ORDER = 1;

/** Segments with dash phases for the faint inside part: each segment starts its own pattern, the distances are the segment lengths in mm. */
function withDistances(positions: readonly number[]): { positions: Float32Array; distanceStart: Float32Array; distanceEnd: Float32Array } {
  const n = Math.floor(positions.length / 6);
  const distanceStart = new Float32Array(n);
  const distanceEnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    distanceEnd[i] = Math.hypot(positions[o + 3]! - positions[o]!, positions[o + 4]! - positions[o + 1]!, positions[o + 5]! - positions[o + 2]!);
  }
  return { positions: Float32Array.from(positions.slice(0, n * 6)), distanceStart, distanceEnd };
}

/** What one drawing of the cosmetic threads needs from the view. */
export interface ThreadInput {
  items: readonly CosmeticThread[];
  style: ViewportStyle;
  view: ViewState;
  lens: Lens;
}

export class ThreadView {
  readonly group = new THREE.Group();
  private layers: { lines: LineLayer; inside: LineLayer } | null = null;
  private items: readonly CosmeticThread[] | null = null;
  private style: ViewportStyle | null = null;
  private cameraKey = "";
  private reversedDepth = true;

  constructor() {
    this.group.visible = false;
  }

  private ensure(): { lines: LineLayer; inside: LineLayer } {
    if (this.layers) return this.layers;
    const lines = LineLayer.empty({ renderOrder: LINE_ORDER, polygonOffset: true });
    const inside = LineLayer.empty({ renderOrder: HIDDEN_ORDER, behindSolids: true }, true);
    lines.setReversedDepth(this.reversedDepth);
    inside.setReversedDepth(this.reversedDepth);
    this.group.add(lines.group, inside.group);
    this.layers = { lines, inside };
    return this.layers;
  }

  setReversedDepth(reversed: boolean): void {
    this.reversedDepth = reversed;
    this.layers?.lines.setReversedDepth(reversed);
    this.layers?.inside.setReversedDepth(reversed);
  }

  /** Forces everything to be built again at the next update (after a style change). */
  invalidate(): void {
    this.style = null;
  }

  /**
   * Brings the drawing up to date: cheap when nothing changed, built again when the items or the style changed, and also when the camera moved
   * if an outer thread is among them (its outline follows the camera). Returns true when something was uploaded.
   */
  update(input: ThreadInput): boolean {
    const { items, style, view, lens } = input;
    if (items.length === 0) {
      if (this.items !== null && this.items.length > 0) this.clear();
      this.items = items;
      return false;
    }
    const cameraKey = dependsOnCamera(items) ? `${view.target.join(",")}|${view.azimuth}|${view.elevation}|${view.roll ?? 0}|${view.distance}|${view.projection ?? ""}` : "";
    const structural = items !== this.items || style !== this.style;
    if (!structural && cameraKey === this.cameraKey) {
      this.updateDashScale(view, lens);
      return false;
    }
    const layers = this.ensure();
    const drawing = threadDrawing(items, view, style.thread.gapDegrees);
    layers.lines.replaceGeometry({ positions: Float32Array.from(drawing.lines) });
    layers.inside.replaceGeometry(withDistances(drawing.lines));
    if (structural) {
      layers.lines.applyStyle({ color: style.thread.color, width: style.thread.width, dash: [] });
      layers.inside.applyStyle({ color: style.thread.color, width: style.thread.width, dash: style.datum.hiddenDash });
      layers.inside.setOpacity(style.datum.hiddenOpacity);
    }
    this.items = items;
    this.style = style;
    this.cameraKey = cameraKey;
    this.group.visible = true;
    this.updateDashScale(view, lens);
    return true;
  }

  /** The faint dots keep their length in pixels at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    if (!this.layers) return;
    const layer = this.layers.inside;
    const center = layer.center;
    const depth = distance(cameraBasis(view).eye, [center.x, center.y, center.z]);
    layer.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, depth)));
  }

  private clear(): void {
    if (!this.layers) return;
    for (const layer of [this.layers.lines, this.layers.inside]) layer.replaceGeometry({ positions: new Float32Array(0) });
    this.group.visible = false;
    this.cameraKey = "";
  }

  dispose(): void {
    if (!this.layers) return;
    this.layers.lines.dispose();
    this.layers.inside.dispose();
    this.group.clear();
    this.layers = null;
  }
}

// The cosmetic thread on the screen: the three.js side of thread-cosmetic.ts. One line layer for the lines (over the body edges) and one dashed
// layer that shows the part of them behind a solid faintly dotted. That second layer belongs to the hidden lines and is drawn in the display styles that
// show them (display-style.ts) and nowhere else: in the others a wall hides the threads behind it, like it hides their holes and bolts. What is drawn is
// decided by thread-cosmetic.ts; this file only uploads it. Nothing is created before the first thread appears.
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import type { DisplayLook } from "./display-style.ts";
import { distance } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { dependsOnCamera, threadDrawing, type CorePlace, type CosmeticThread } from "./thread-cosmetic.ts";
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
  /** The look that is drawn: whether hidden lines are shown, and whether faces hide anything at all. */
  look: Pick<DisplayLook, "faces" | "hiddenEdges">;
  /** These threads are on bodies that a section cuts. */
  cut: boolean;
}

/** Where the core lines of a bolt are drawn: without faces nothing hides them; a cut bolt shows them in the cut as well as on what is left of its surface. */
const corePlaceOf = (input: ThreadInput): CorePlace => (input.look.faces === "none" ? "axis" : input.cut ? "both" : "surface");

export class ThreadView {
  readonly group = new THREE.Group();
  private layers: { lines: LineLayer; inside: LineLayer } | null = null;
  private items: readonly CosmeticThread[] | null = null;
  private style: ViewportStyle | null = null;
  private cameraKey = "";
  private core: CorePlace | null = null;
  /** Whether the dashed layer is drawn; its geometry is only kept up to date while it is. */
  private hidden = false;
  private reversedDepth = true;

  constructor() {
    this.group.visible = false;
  }

  private ensure(): { lines: LineLayer; inside: LineLayer } {
    if (this.layers) return this.layers;
    // Like the edges of a body, without a pull towards the camera: the faces are pushed back (depth.ts), which is enough for a line that lies on one, and
    // a pull grows with the slope of a line, so the parts of a ring that run along the line of sight would come through a thin wall.
    const lines = LineLayer.empty({ renderOrder: LINE_ORDER });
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
    const core = corePlaceOf(input);
    const hidden = input.look.hiddenEdges;
    const structural = items !== this.items || style !== this.style || core !== this.core || hidden !== this.hidden;
    if (!structural && cameraKey === this.cameraKey) {
      this.updateDashScale(view, lens);
      return false;
    }
    const layers = this.ensure();
    layers.inside.visible = hidden;
    const drawing = threadDrawing(items, view, style.thread.gapDegrees, core);
    layers.lines.replaceGeometry({ positions: Float32Array.from(drawing.lines) });
    if (hidden) layers.inside.replaceGeometry(withDistances(drawing.lines));
    if (structural) {
      layers.lines.applyStyle({ color: style.thread.color, width: style.thread.width, dash: [] });
      layers.inside.applyStyle({ color: style.thread.color, width: style.thread.width, dash: style.datum.hiddenDash });
      layers.inside.setOpacity(style.datum.hiddenOpacity);
    }
    this.items = items;
    this.style = style;
    this.cameraKey = cameraKey;
    this.core = core;
    this.hidden = hidden;
    this.group.visible = true;
    this.updateDashScale(view, lens);
    return true;
  }

  /** The faint dots keep their length in pixels at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    if (!this.layers || !this.hidden) return;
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

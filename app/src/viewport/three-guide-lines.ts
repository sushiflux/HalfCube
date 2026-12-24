// Straight dashed lines in space that the host names (setGuideLines): where the parts of an exploded view belong. They are drawn in the colour of the body edges, as
// thin lines whose dashes keep their length on the screen, and bodies in front hide them. All of them are one layer, so new positions are one upload.
import type * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { distance } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import { LineLayer } from "./three-lines.ts";

const ORDER = 24;
const WIDTH = 1.5;
const DASH = [6, 4];

export class GuideLinesView {
  private readonly layer = LineLayer.empty({ renderOrder: ORDER }, true);
  readonly group: THREE.Group = this.layer.group;

  setStyle(style: ViewportStyle): void {
    this.layer.applyStyle({ color: style.lines.bodyEdge.color, width: WIDTH, dash: DASH });
  }

  /** The lines as pairs of points, six numbers each; empty or null: none. */
  setLines(segments: Float64Array | null): void {
    const positions = segments ?? new Float64Array(0);
    const n = Math.floor(positions.length / 6);
    const distanceEnd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      distanceEnd[i] = Math.hypot(positions[o + 3]! - positions[o]!, positions[o + 4]! - positions[o + 1]!, positions[o + 5]! - positions[o + 2]!);
    }
    this.layer.replaceGeometry({ positions, distanceStart: new Float32Array(n), distanceEnd });
  }

  /** The dashes keep their length on the screen at every zoom. */
  update(view: ViewState, lens: Lens): void {
    if (!this.layer.dashed) return;
    const { x, y, z } = this.layer.center;
    this.layer.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, distance(cameraBasis(view).eye, [x, y, z]))));
  }

  dispose(): void {
    this.group.removeFromParent();
    this.layer.dispose();
  }
}

// The arrows and rings of the move command on three.js: the three.js side of move-handles.ts, which decides what is drawn and where. Everything is lines of a
// constant weight in pixels, drawn over everything (depth test off, transparent pass) like a manipulator, each with a narrow rim in the colour of the view behind
// it (a wider line of the same shape drawn first), so a red, green or blue line stays apart from the body it lies over. The ghost of the start and the
// dimension line are plain lines of the theme. The geometry is built again only when the camera, the data or the look changed.
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { distance } from "./math.ts";
import { drawMoveHandles, MOVE_HANDLE_PX, type MoveHandleDrawing, type MoveHandleLook, type MoveHandlesData } from "./move-handles.ts";
import type { ViewportStyle } from "./style.ts";
import { LineLayer } from "./three-lines.ts";

const GHOST_ORDER = 38;
const DIM_ORDER = 39;
const RIM_ORDER = 42;
const LINE_ORDER = 43;
const SWEEP_ORDER = 44;
const PIVOT_ORDER = 45;

const AXIS_KINDS = ["axisX", "axisY", "axisZ"] as const;

const onTop = (renderOrder: number) => ({ renderOrder, onTop: true });

/** Segments with the dash phase of each: every segment starts its own pattern, the distances are in mm (the layer scales them to pixels). */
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

const numbers = (v: readonly number[]): string => v.map((n) => n.toPrecision(9)).join(",");

export class MoveHandlesView {
  readonly group = new THREE.Group();
  private readonly arrows = AXIS_KINDS.map(() => LineLayer.empty(onTop(LINE_ORDER)));
  private readonly arrowRims = AXIS_KINDS.map(() => LineLayer.empty(onTop(RIM_ORDER)));
  private readonly rings = AXIS_KINDS.map(() => LineLayer.empty(onTop(LINE_ORDER)));
  private readonly ringRims = AXIS_KINDS.map(() => LineLayer.empty(onTop(RIM_ORDER)));
  private readonly sweep = LineLayer.empty(onTop(SWEEP_ORDER));
  private readonly sweepRim = LineLayer.empty(onTop(SWEEP_ORDER - 1));
  private readonly pivot = LineLayer.empty(onTop(PIVOT_ORDER));
  private readonly pivotRim = LineLayer.empty(onTop(PIVOT_ORDER - 1));
  private readonly dimension = LineLayer.empty(onTop(DIM_ORDER));
  private readonly ghost = LineLayer.empty(onTop(GHOST_ORDER), true);
  private style: ViewportStyle | null = null;
  private key = "";
  private styleKey = "";

  constructor() {
    this.group.add(
      ...this.arrowRims.map((l) => l.group),
      ...this.ringRims.map((l) => l.group),
      this.sweepRim.group,
      this.pivotRim.group,
      this.ghost.group,
      this.dimension.group,
      ...this.arrows.map((l) => l.group),
      ...this.rings.map((l) => l.group),
      this.sweep.group,
      this.pivot.group,
    );
    this.group.visible = false;
  }

  /** The theme changed: everything is built again at the next update. */
  setStyle(style: ViewportStyle): void {
    this.style = style;
    this.key = "";
    this.styleKey = "";
  }

  /** Brings the drawing up to date for this frame; hides everything when there is no data. Returns true when the geometry was uploaded. */
  update(view: ViewState, lens: Lens, data: MoveHandlesData | null, look: MoveHandleLook): boolean {
    const style = this.style;
    if (!data || !style) {
      this.group.visible = false;
      this.key = "";
      return false;
    }
    const key = [
      view.target.join(","), view.azimuth, view.elevation, view.roll ?? 0, view.distance, view.projection ?? "", lens.width, lens.height, lens.fovY,
      numbers(data.start), numbers(data.offset), data.bounds ? numbers([...data.bounds.min, ...data.bounds.max]) : "-", data.turned, data.dimension ?? "-",
      look.hover ? `${look.hover.kind}${"axis" in look.hover ? look.hover.axis : ""}` : "-", look.drag ? `${look.drag.kind}${look.drag.axis}` : "-", look.ringsOpen,
      look.sweep ? `${look.sweep.axis}:${look.sweep.from}:${look.sweep.angle}` : "-",
    ].join("|");
    if (key === this.key) {
      this.updateDashScale(view, lens);
      return false;
    }
    const drawing = drawMoveHandles(view, lens, data, look);
    if (!drawing) {
      this.group.visible = false;
      this.key = key;
      return false;
    }
    this.upload(drawing, style);
    this.group.visible = true;
    this.key = key;
    this.updateDashScale(view, lens);
    return true;
  }

  private upload(d: MoveHandleDrawing, style: ViewportStyle): void {
    const rim = MOVE_HANDLE_PX.rim * 2;
    const rimColour = style.background;
    // Colours and weights change rarely (a theme, a hover): the layers' styles are applied again only then.
    const styleKey = [style.background, ...AXIS_KINDS.map((k) => style.lines[k].color), style.lines.bodyEdge.color, style.handle.color, style.lines.dimLine.color, style.lines.hiddenEdge.color, ...d.arrowWidth, ...d.ringWidth, d.pivotWidth, d.pivotHovered].join("|");
    const restyle = styleKey !== this.styleKey;
    this.styleKey = styleKey;
    AXIS_KINDS.forEach((kind, axis) => {
      const colour = style.lines[kind].color;
      this.set(this.arrows[axis]!, d.arrows[axis]!, { color: colour, width: d.arrowWidth[axis]!, dash: [] }, restyle);
      this.set(this.arrowRims[axis]!, d.arrows[axis]!, { color: rimColour, width: d.arrowWidth[axis]! + rim, dash: [] }, restyle);
      this.set(this.rings[axis]!, d.rings[axis]!, { color: colour, width: d.ringWidth[axis]!, dash: [] }, restyle);
      this.set(this.ringRims[axis]!, d.rings[axis]!, { color: rimColour, width: d.ringWidth[axis]! + rim, dash: [] }, restyle);
    });
    const sweepColour = d.sweepAxis === null ? style.handle.color : style.lines[AXIS_KINDS[d.sweepAxis]].color;
    this.set(this.sweep, d.sweep, { color: sweepColour, width: MOVE_HANDLE_PX.sweepWidth, dash: [] }, true);
    this.set(this.sweepRim, d.sweep, { color: rimColour, width: MOVE_HANDLE_PX.sweepWidth + rim, dash: [] }, true);
    const pivotColour = d.pivotHovered ? style.handle.color : style.lines.bodyEdge.color;
    this.set(this.pivot, d.pivot, { color: pivotColour, width: d.pivotWidth, dash: [] }, restyle);
    this.set(this.pivotRim, d.pivot, { color: rimColour, width: d.pivotWidth + rim, dash: [] }, restyle);
    this.set(this.dimension, d.dimension, { color: style.lines.dimLine.color, width: MOVE_HANDLE_PX.dimWidth, dash: [] }, restyle);
    const ghostStyle = style.lines.hiddenEdge;
    if (d.ghost.length >= 6) this.ghost.replaceGeometry(withDistances(d.ghost));
    else this.ghost.replaceGeometry({ positions: new Float32Array(0) });
    this.ghost.applyStyle({ color: ghostStyle.color, width: ghostStyle.width, dash: ghostStyle.dash });
  }

  private set(layer: LineLayer, segments: readonly number[], style: { color: string; width: number; dash: readonly number[] }, restyle: boolean): void {
    layer.replaceGeometry({ positions: Float32Array.from(segments) });
    if (restyle) layer.applyStyle(style);
  }

  /** The dashes of the ghost keep their length on the screen at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    if (!this.ghost.dashed) return;
    const c = this.ghost.center;
    const depth = distance(cameraBasis(view).eye, [c.x, c.y, c.z]);
    this.ghost.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, depth)));
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const layer of [...this.arrows, ...this.arrowRims, ...this.rings, ...this.ringRims, this.sweep, this.sweepRim, this.pivot, this.pivotRim, this.dimension, this.ghost]) layer.dispose();
    this.group.clear();
  }
}

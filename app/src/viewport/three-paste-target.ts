// The marking of a pasted copy on three.js: the three.js side of paste-target.ts, which decides what is drawn and where. The tinted base and the larger plane
// of free space are flat translucent fills in the theme's primary colour (the colour of command previews), their outlines are pixel-width lines (the plane's
// dashed), and the cross at the anchor is drawn over everything in the colour of body edges. The geometry is built again only when the camera or the data
// changed; nothing here owns a value (the host gives the data and takes it away).
import * as THREE from "three/webgpu";
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { distance } from "./math.ts";
import { drawPasteTarget, type PasteTargetData } from "./paste-target.ts";
import { linearAlpha } from "./sketch/band-colour.ts";
import type { ViewportStyle } from "./style.ts";
import { LineLayer } from "./three-lines.ts";

const FILL_ORDER = 5;
const OUTLINE_ORDER = 24;
const ANCHOR_ORDER = 46;

/** A flat translucent fill that is rebuilt in place (positions relative to its own origin, so far from the world origin it stays exact on the GPU). */
class Fill {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private geometry = new THREE.BufferGeometry();

  constructor() {
    this.material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setScalar(1),
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      // The base lies on a body face (or the plane on nothing): pulled a little towards the camera so it does not fight the face.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = FILL_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set(triangles: readonly number[], colour: string, opacity: number): void {
    if (triangles.length < 9) {
      this.mesh.visible = false;
      return;
    }
    const ox = triangles[0]!, oy = triangles[1]!, oz = triangles[2]!;
    const relative = new Float32Array(triangles.length);
    for (let i = 0; i < triangles.length; i += 3) {
      relative[i] = triangles[i]! - ox;
      relative[i + 1] = triangles[i + 1]! - oy;
      relative[i + 2] = triangles[i + 2]! - oz;
    }
    const next = new THREE.BufferGeometry();
    next.setAttribute("position", new THREE.BufferAttribute(relative, 3));
    this.mesh.geometry = next;
    this.geometry.dispose();
    this.geometry = next;
    this.mesh.position.set(ox, oy, oz);
    this.material.color.set(colour);
    this.material.opacity = opacity;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A dashed outline is drawn a little heavier, so its dashes read as a line on a face. */
const DASHED_WIDTH = 1.35;

/** Segments with the length each one starts and ends at, which the dashes need. */
function outlineGeometry(p: readonly number[]): { positions: Float32Array; distanceStart: Float32Array; distanceEnd: Float32Array } {
  const n = Math.floor(p.length / 6);
  const distanceEnd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    distanceEnd[i] = Math.hypot(p[o + 3]! - p[o]!, p[o + 4]! - p[o + 1]!, p[o + 5]! - p[o + 2]!);
  }
  return { positions: Float32Array.from(p), distanceStart: new Float32Array(n), distanceEnd };
}

const numbers = (v: readonly number[]): string => v.map((n) => n.toPrecision(9)).join(",");

export class PasteTargetView {
  readonly group = new THREE.Group();
  private readonly footprint = new Fill();
  private readonly plane = new Fill();
  private readonly footprintOutline = LineLayer.empty({ renderOrder: OUTLINE_ORDER, polygonOffset: true }, true);
  private readonly planeOutline = LineLayer.empty({ renderOrder: OUTLINE_ORDER, polygonOffset: true }, true);
  private readonly anchor = LineLayer.empty({ renderOrder: ANCHOR_ORDER, onTop: true });
  private style: ViewportStyle | null = null;
  private key = "";

  constructor() {
    this.group.add(this.plane.mesh, this.footprint.mesh, this.planeOutline.group, this.footprintOutline.group, this.anchor.group);
    this.group.visible = false;
  }

  /** The theme changed: everything is built again at the next update. */
  setStyle(style: ViewportStyle): void {
    this.style = style;
    this.key = "";
  }

  /** Brings the drawing up to date for this frame; hides everything without data. Returns true when the geometry was uploaded. */
  update(view: ViewState, lens: Lens, data: PasteTargetData | null): boolean {
    const style = this.style;
    if (!data || !style) {
      this.group.visible = false;
      this.key = "";
      return false;
    }
    const key = [view.target.join(","), view.azimuth, view.elevation, view.roll ?? 0, view.distance, view.projection ?? "", lens.width, lens.height, lens.fovY, data.kind, numbers([...data.at, ...data.normal, ...data.axisU, ...data.axisV, data.halfU, data.halfV]), data.dashed === true].join("|");
    if (key === this.key) {
      this.updateDashScale(view, lens);
      return false;
    }
    this.key = key;
    const drawing = drawPasteTarget(view, lens, data);
    const fill = style.preview.fill;
    this.footprint.set(drawing.footprint, fill, linearAlpha(fill, style.background, style.opacity.profileHover));
    if (drawing.plane.length > 0) this.plane.set(drawing.plane, fill, linearAlpha(fill, style.background, style.opacity.plane));
    else this.plane.hide();
    const edge = style.preview.edge;
    this.footprintOutline.replaceGeometry(outlineGeometry(drawing.footprintOutline));
    this.footprintOutline.applyStyle(data.dashed ? { ...edge, width: edge.width * DASHED_WIDTH } : { color: edge.color, width: edge.width, dash: [] });
    if (drawing.planeOutline.length >= 6) {
      this.planeOutline.replaceGeometry(outlineGeometry(drawing.planeOutline));
      this.planeOutline.applyStyle(edge);
    } else {
      this.planeOutline.replaceGeometry({ positions: new Float32Array(0) });
    }
    this.anchor.replaceGeometry({ positions: Float32Array.from(drawing.anchor) });
    this.anchor.applyStyle({ color: style.lines.bodyEdge.color, width: 1.2, dash: [] });
    this.group.visible = true;
    this.updateDashScale(view, lens);
    return true;
  }

  /** The dashes keep their length on the screen at every zoom. */
  private updateDashScale(view: ViewState, lens: Lens): void {
    for (const layer of [this.planeOutline, this.footprintOutline]) {
      if (!layer.dashed) continue;
      const c = layer.center;
      const depth = distance(cameraBasis(view).eye, [c.x, c.y, c.z]);
      layer.updateDashScale(pixelsPerWorldAt(view, lens, Math.max(1e-6, depth)));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.footprint.dispose();
    this.plane.dispose();
    for (const layer of [this.footprintOutline, this.planeOutline, this.anchor]) layer.dispose();
    this.group.clear();
  }
}

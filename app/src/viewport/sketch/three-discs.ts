// Discs and rings of a fixed size in pixels that lie in the sketch plane: the points of a sketch, the halos of selected
// points, the points of a tool preview. One instanced mesh per set; the size of every instance is recomputed from the camera
// before each frame, so a point is 9 px across at any zoom and from any distance.
import * as THREE from "three/webgpu";
import { cameraBasis, type Lens, type ViewState } from "../camera.ts";
import type { Vec3 } from "../math.ts";
import { type Frame3, mmPerPixelAt, sketchToWorld } from "./frame.ts";

export interface DiscItem {
  u: number;
  v: number;
  /** Radius in CSS pixels (the outer radius for a ring). */
  radiusPx: number;
  /** "#rrggbb". */
  color: string;
}

export interface DiscOptions {
  renderOrder: number;
  /** Draws rings instead of filled discs; their inner radius (a fraction of the outer one) is set with setRingInner, from the style. */
  ring?: boolean;
  /** Blended: the opacity is set with setOpacity (from the style). */
  translucent?: boolean;
  /** Drawn over everything (no depth test); changeable with setOnTop. */
  onTop?: boolean;
}

const SEGMENTS = 28;

export class DiscSet {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private capacity = 0;
  private items: DiscItem[] = [];
  private geometry: THREE.BufferGeometry;
  private ringInner = -1;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly matrix = new THREE.Matrix4();
  private readonly colour = new THREE.Color();

  private readonly options: DiscOptions;

  constructor(options: DiscOptions) {
    this.options = options;
    this.geometry = options.ring === true ? new THREE.RingGeometry(0.5, 1, SEGMENTS) : new THREE.CircleGeometry(1, SEGMENTS);
    this.material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setScalar(1),
      side: THREE.DoubleSide,
      transparent: options.translucent === true,
      depthWrite: false,
      depthTest: options.onTop !== true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.group.visible = false;
  }

  /** The inner radius of the rings as a fraction of the outer one (a ring set only); the geometry is rebuilt when it changes. */
  setRingInner(fraction: number): void {
    if (this.options.ring !== true || fraction === this.ringInner) return;
    this.ringInner = fraction;
    const next = new THREE.RingGeometry(Math.min(0.999, Math.max(0, fraction)), 1, SEGMENTS);
    if (this.mesh) this.mesh.geometry = next;
    this.geometry.dispose();
    this.geometry = next;
  }

  /** Draws over everything (true) or lets bodies in front hide the discs (false). */
  setOnTop(on: boolean): void {
    if (this.material.depthTest === !on) return;
    this.material.depthTest = !on;
    this.material.needsUpdate = true;
  }

  setOpacity(opacity: number): void {
    this.material.opacity = opacity;
    const transparent = opacity < 1;
    if (this.material.transparent !== transparent) {
      this.material.transparent = transparent;
      this.material.needsUpdate = true;
    }
  }

  get count(): number {
    return this.items.length;
  }

  /** The items are sketch points with their size and colour. Matrices follow with update(). */
  set(items: readonly DiscItem[]): void {
    this.items = [...items];
    if (items.length === 0) {
      this.group.visible = false;
      return;
    }
    if (!this.mesh || items.length > this.capacity) {
      if (this.mesh) {
        this.group.remove(this.mesh);
        this.mesh.dispose();
      }
      this.capacity = Math.max(16, 2 ** Math.ceil(Math.log2(items.length)));
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
      mesh.frustumCulled = false;
      mesh.renderOrder = this.options.renderOrder;
      this.group.add(mesh);
      this.mesh = mesh;
    }
    const mesh = this.mesh;
    mesh.count = items.length;
    items.forEach((it, i) => mesh.setColorAt(i, this.colour.set(it.color)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.visible = true;
  }

  /** Places every instance for the current camera. */
  update(frame: Frame3, view: ViewState, lens: Lens): void {
    const mesh = this.mesh;
    if (!mesh || this.items.length === 0) return;
    const basis = cameraBasis(view);
    const m = this.matrix;
    // The instances are placed relative to the sketch plane's origin, which is the mesh's position: far from the world origin the
    // float32 instance matrices then hold small numbers (camera-relative rendering, render-origin.ts).
    const o = frame.origin;
    mesh.position.set(o[0], o[1], o[2]);
    this.items.forEach((it, i) => {
      const p = sketchToWorld(frame, it.u, it.v);
      const s = it.radiusPx * mmPerPixelAt(view, lens, p, basis);
      m.set(
        frame.u[0] * s, frame.v[0] * s, frame.normal[0] * s, p[0] - o[0],
        frame.u[1] * s, frame.v[1] * s, frame.normal[1] * s, p[1] - o[1],
        frame.u[2] * s, frame.v[2] * s, frame.normal[2] * s, p[2] - o[2],
        0, 0, 0, 1,
      );
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Places the discs at world points (one per item, in the order of the items), each a flat disc that faces the camera and is lifted
   * `liftPx` pixels towards it, so a point on a surface is not cut by the surface it lies on. Items past the end of `points` are not shown.
   */
  placeFacing(points: readonly Vec3[], view: ViewState, lens: Lens, liftPx: number): void {
    const mesh = this.mesh;
    if (!mesh || this.items.length === 0 || points.length === 0) return;
    const basis = cameraBasis(view);
    const m = this.matrix;
    const o = points[0]!;
    mesh.position.set(o[0], o[1], o[2]);
    const n = Math.min(points.length, this.items.length);
    mesh.count = n;
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const mm = mmPerPixelAt(view, lens, p, basis);
      const s = this.items[i]!.radiusPx * mm;
      const lift = liftPx * mm;
      const r = basis.right, u = basis.up, f = basis.forward;
      m.set(
        r[0] * s, u[0] * s, -f[0] * s, p[0] - o[0] - f[0] * lift,
        r[1] * s, u[1] * s, -f[1] * s, p[1] - o[1] - f[1] * lift,
        r[2] * s, u[2] * s, -f[2] * s, p[2] - o[2] - f[2] * lift,
        0, 0, 0, 1,
      );
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = null;
    }
    this.geometry.dispose();
    this.material.dispose();
  }
}

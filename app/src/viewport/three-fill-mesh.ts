// A flat fill in the 3D view: triangles in one colour and opacity, drawn with the translucent origin planes (below the translucent bodies). Shared by the
// display of construction planes and points (three-construction.ts) and that of coordinate systems (three-coordinate-system.ts).
import * as THREE from "three/webgpu";
import { rebase, xyzFrom } from "./render-origin.ts";

/** Render order of the fills: they lie with the origin planes, below the translucent bodies. */
export const FILL_ORDER = 1.2;

/** A flat fill: triangles in one colour and opacity. */
export class FillMesh {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private geometry = new THREE.BufferGeometry();

  constructor() {
    this.material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = FILL_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Replaces the triangles (xyz per corner, world mm); an empty list hides the mesh. */
  set(triangles: readonly number[]): void {
    this.geometry.dispose();
    this.geometry = new THREE.BufferGeometry();
    this.mesh.visible = triangles.length >= 9;
    this.mesh.geometry = this.geometry;
    if (triangles.length < 9) return;
    // Stored relative to an anchor near the triangles, so the view can draw them camera-relative without jitter far from the origin.
    // The corners stay float64 until they are made relative to the anchor: a fill far from the origin would lose its position in a float32 first.
    const r = rebase(xyzFrom(triangles));
    this.mesh.position.set(r.anchor[0], r.anchor[1], r.anchor[2]);
    this.geometry.setAttribute("position", new THREE.BufferAttribute(r.positions, 3));
  }

  style(color: string, opacity: number): void {
    this.material.color.set(color);
    this.material.opacity = opacity;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// The mesh of a part that is shown at several places, once on the graphics card. Bodies that come with the very same arrays draw the same vertex buffers, each
// with a geometry object of its own (the faces with a look of their own are groups of that object) and a placement of its own. The last body that lets go of a
// mesh frees its buffers; what the others still draw is never touched.
import * as THREE from "three/webgpu";
import { edgeSharesOf } from "./glass.ts";
import { bodyBounds, bodyEdgeSegments, buildFaceIndex, sameBodyMesh, type SegmentBuffers } from "./geometry.ts";
import type { Bounds, Vec3 } from "./math.ts";
import { rebase, type XyzArray } from "./render-origin.ts";
import { EDGE_ATTRIBUTE } from "./three-glass.ts";
import type { BodyData } from "./types.ts";

export class SharedMesh<T> {
  readonly data: BodyData;
  /** The box around the mesh in its own coordinates. */
  readonly bounds: Bounds;
  /** Where the buffers have their origin in the coordinates of the mesh (render-origin.ts). */
  readonly anchor: Vec3;
  readonly faceIndex: Map<number, Uint32Array>;
  readonly edges: SegmentBuffers | null;
  /** The bodies that draw it. */
  readonly users = new Set<T>();
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  private readonly box: THREE.Box3;
  private readonly sphere: THREE.Sphere;
  private glassEdges: THREE.BufferAttribute | null = null;

  constructor(data: BodyData) {
    this.data = data;
    this.bounds = bodyBounds(data);
    const local = rebase(data.positions, this.bounds);
    this.anchor = local.anchor;
    this.position = new THREE.BufferAttribute(local.positions, 3);
    this.normal = new THREE.BufferAttribute(data.normals, 3);
    this.index = new THREE.BufferAttribute(data.indices, 1);
    const { min, max } = this.bounds, [x, y, z] = local.anchor;
    this.box = new THREE.Box3(new THREE.Vector3(min[0] - x, min[1] - y, min[2] - z), new THREE.Vector3(max[0] - x, max[1] - y, max[2] - z));
    this.sphere = this.box.getBoundingSphere(new THREE.Sphere());
    this.faceIndex = buildFaceIndex(data.faceIds);
    this.edges = data.edges && data.edges.ids.length > 0 ? bodyEdgeSegments(data.edges) : null;
  }

  /** A geometry that draws the buffers of the mesh; `index`: other triangles than all of them. */
  geometry(index: THREE.BufferAttribute = this.index): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.position);
    g.setAttribute("normal", this.normal);
    g.setIndex(index);
    g.boundingBox = this.box;
    g.boundingSphere = this.sphere;
    if (this.glassEdges) g.setAttribute(EDGE_ATTRIBUTE, this.glassEdges);
    return g;
  }

  /** Frees a geometry made by `geometry`, but not the buffers of the mesh: another place of the part may draw them, or this one again. */
  letGo(g: THREE.BufferGeometry): void {
    if (g.index === this.index) g.setIndex(null);
    for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
    g.dispose();
  }

  /** Frees the buffers on the graphics card. They are uploaded again when they are next drawn. */
  free(): void {
    for (const a of [this.position, this.normal, this.index, this.glassEdges]) a?.dispose();
  }

  /** The cut edges of a body that is drawn as glass (glass.ts, edgeShares), worked out once per mesh. */
  markGlassEdges(g: THREE.BufferGeometry): void {
    if (g.hasAttribute(EDGE_ATTRIBUTE)) return;
    this.glassEdges ??= new THREE.BufferAttribute(edgeSharesOf(this.data), 1);
    g.setAttribute(EDGE_ATTRIBUTE, this.glassEdges);
  }
}

/** The meshes of one view, found by their arrays. */
export class SharedMeshes<T> {
  private readonly known = new Map<XyzArray, SharedMesh<T>[]>();

  /** The mesh of a body: one that is there already, or a new one. The caller puts the body into its `users`. */
  take(data: BodyData): SharedMesh<T> {
    const list = this.known.get(data.positions) ?? [];
    const known = list.find((m) => sameBodyMesh(m.data, data));
    if (known) return known;
    const mesh = new SharedMesh<T>(data);
    this.known.set(data.positions, [...list, mesh]);
    return mesh;
  }

  /** A body is done with its mesh and its geometries; the buffers go with the last one. */
  give(mesh: SharedMesh<T>, user: T, geometries: readonly (THREE.BufferGeometry | undefined)[]): void {
    for (const g of geometries) if (g) mesh.letGo(g);
    mesh.users.delete(user);
    if (mesh.users.size > 0) return;
    mesh.free();
    const left = (this.known.get(mesh.data.positions) ?? []).filter((m) => m !== mesh);
    if (left.length > 0) this.known.set(mesh.data.positions, left);
    else this.known.delete(mesh.data.positions);
  }

  /** How many meshes there are (tests). */
  get count(): number {
    return [...this.known.values()].reduce((n, l) => n + l.length, 0);
  }
}

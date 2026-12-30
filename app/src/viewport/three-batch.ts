// The chunks of batch.ts on the GPU: many solid bodies as one mesh, many edge lines as one layer. A chunk is drawn with the very shader of a single body; only
// where that shader reads a value of the material (colour, roughness, metalness, depth slot, whether the inside is seen, how strongly it reflects), a chunk reads it
// from a table: a small float texture with one row per material, found by a number at every vertex. A new colour is a new row and uploads nothing else.
//
// BodyBatches is told which bodies may be drawn in chunks (want) and says which ones are (inMesh, inEdges, inOutlines). Leaving a chunk takes effect at once, so the
// picture is always right; joining one waits until the caller has time for it (build), and until then the body is drawn alone.
import * as THREE from "three/webgpu";
import { attribute, cross, int, ivec2, modelViewProjection, normalGeometry, textureLoad, varying, vec4 } from "three/tsl";
import { cellOf, joined, joined32, mergeMeshes, planChunks, unionOf, type BatchItem } from "./batch.ts";
import type { Bounds, Vec3 } from "./math.ts";
import { placedNormals, placedXyz, writePlaced } from "./placed-content.ts";
import type { At } from "./placed-frame.ts";
import type { XyzArray } from "./render-origin.ts";
import { IDENTITY_QUAT } from "./rotation.ts";
import type { SilhouetteCandidates } from "./silhouette.ts";
import type { LineStyle } from "./style.ts";
import { DEPTH_SLOT_ADD, DEPTH_SLOT_SCALE } from "./three-depth-bias.ts";
import { BodyMaterial, type ToneUniforms } from "./three-body-material.ts";
import type { RoomUniforms } from "./three-glass.ts";
import { SurfaceNodes, type SurfaceValues } from "./three-surface.ts";
import { LineLayer, placeBox, type LayerGeometry } from "./three-lines.ts";
import { PREPASS_LAYER, REFLECT_NODE, REFLECT_PROPERTY } from "./three-quality.ts";

type Vec4Node = THREE.Node<"vec4">;
type FloatNode = THREE.Node<"float">;
type Vec3Node = THREE.Node<"vec3">;

const ROW_ATTRIBUTE = "hcRow";
/** The point of a vertex in the coordinates of its body: only in chunks of surfaces with pictures. */
const BODY_POINT = "hcBodyPoint";
/** Texels per row (the last three are for pictures: the turn of the body, how the pictures lie, their relief and strength) and rows per line of the texture. */
const TEXELS = 6;
const ROWS_PER_LINE = 64;

/** The values of the materials, one row each. */
class MaterialTable {
  private lines = 4;
  private data = new Float32Array(this.lines * ROWS_PER_LINE * TEXELS * 4);
  private texture = this.makeTexture();
  private next = 0;
  private readonly free: number[] = [];
  /** The texels of the row of a vertex, the same over the whole triangle. */
  readonly texels: readonly [Vec4Node, Vec4Node, Vec4Node];
  private readonly nodes: THREE.TextureNode[];
  /** How the body is turned (a unit quaternion), how its pictures lie (SurfaceValues.hcTiling), and their relief and strength. Nodes of their own: a chunk without pictures carries nothing for them. */
  readonly turn: Vec4Node;
  readonly tiling: Vec4Node;
  readonly depth: Vec4Node;

  constructor() {
    const row = int(attribute<"float">(ROW_ATTRIBUTE, "float"));
    const at = (k: number) => textureLoad(this.texture, ivec2(row.mod(ROWS_PER_LINE).mul(TEXELS).add(k), row.div(ROWS_PER_LINE)));
    this.nodes = [at(0), at(1), at(2), at(3), at(4), at(5)];
    // The corners of a triangle have the same row, so plain interpolation gives its values. Flat interpolation must not be used: under WebGL2 on Windows a section then
    // no longer cuts the chunk (measured; the clip distances get lost).
    const carried = (node: THREE.TextureNode): Vec4Node => varying(node as unknown as Vec4Node);
    this.texels = [carried(this.nodes[0]!), carried(this.nodes[1]!), carried(this.nodes[2]!)];
    this.turn = carried(this.nodes[3]!);
    this.tiling = carried(this.nodes[4]!);
    this.depth = carried(this.nodes[5]!);
  }

  private makeTexture(): THREE.DataTexture {
    const t = new THREE.DataTexture(this.data, ROWS_PER_LINE * TEXELS, this.lines, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  }

  take(): number {
    const row = this.free.pop() ?? this.next++;
    if (row >= this.lines * ROWS_PER_LINE) {
      const old = this.data;
      this.lines *= 2;
      this.data = new Float32Array(old.length * 2);
      this.data.set(old);
      this.texture.dispose();
      this.texture = this.makeTexture();
      for (const n of this.nodes) n.value = this.texture;
    }
    return row;
  }

  give(row: number): void {
    this.free.push(row);
  }

  /** Writes what the shader needs of a body's own material, and how the body is turned, into a row. */
  write(row: number, m: BodyMaterial, place: At): void {
    const v = m as unknown as Record<string, number>, { hcTiling: lies, hcRelief, hcStrength } = m as unknown as SurfaceValues;
    const values = [m.color.r, m.color.g, m.color.b, m.roughness, m.metalness, v[REFLECT_PROPERTY] ?? 0, v[DEPTH_SLOT_SCALE] ?? 1, v[DEPTH_SLOT_ADD] ?? 0, m.insideVisible, 0, 0, 0, ...(place?.turn ?? IDENTITY_QUAT), lies.x, lies.y, lies.z, lies.w, hcRelief, hcStrength];
    const at = row * TEXELS * 4;
    let changed = false;
    values.forEach((value, i) => {
      const f = Math.fround(value);
      if (this.data[at + i] === f) return;
      this.data[at + i] = f;
      changed = true;
    });
    if (changed) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** The material of a chunk: the one of a body, with its values from the table. */
class BatchMaterial extends BodyMaterial {
  private readonly inside: FloatNode;
  private readonly colour: Vec4Node;
  private readonly rough: FloatNode;
  private readonly pictures: () => SurfaceNodes;

  constructor(tone: ToneUniforms, room: RoomUniforms, lightsNode: THREE.LightsNode, parameters: THREE.MeshStandardNodeMaterialParameters, table: MaterialTable, vertex: Vec4Node, colour: Vec4Node, pictures: () => SurfaceNodes) {
    super(tone, room, lightsNode, parameters);
    const [surface, depth, more] = table.texels;
    this.colour = colour;
    this.rough = surface.w;
    this.pictures = pictures;
    this.colorNode = colour;
    this.roughnessNode = this.rough;
    this.metalnessNode = depth.x as unknown as FloatNode;
    this.vertexNode = vertex;
    this.inside = more.x;
    (this as unknown as Record<string, unknown>)[REFLECT_NODE] = depth.y;
  }

  protected override insideNode(): FloatNode {
    return this.inside;
  }
  protected override surfaceNodes(): SurfaceNodes {
    return this.pictures();
  }
  protected override plainColour(): Vec4Node {
    return this.colour;
  }
  protected override plainRoughness(): FloatNode {
    return this.rough;
  }
}

/** A body as the chunks see it. `T` is the caller's own record of it. */
export interface BatchWish<T> {
  body: T;
  bounds: Bounds;
  /** Where the coordinates of the arrays below lie in the world; absent: they are those of the world. Another object means another place. */
  at?: At;
  /** The faces, when they may be drawn in a chunk. */
  mesh: {
    positions: XyzArray;
    normals: Float32Array;
    indices: Uint32Array;
    materials: readonly BodyMaterial[];
    /** The place in `materials` of every triangle; null: all the first one. */
    slotOf: ((triangle: number) => number) | null;
    /** Changes whenever the triangles or their places in `materials` do (compared by identity). */
    shape: readonly unknown[];
    /** Hangs under the clipping group of the section. */
    cut: boolean;
  } | null;
  edges: { positions: XyzArray; cut: boolean; dash?: DashSource } | null;
  outlines: { candidates: SilhouetteCandidates; cut: boolean; dash?: DashSource } | null;
}

/** What the dashes of a body's hidden lines need. Without it the body draws its hidden lines itself. */
export interface DashSource {
  /** The point the length of the dashes is taken at: the middle of the body's lines, as for a layer of its own. */
  center: { x: number; y: number; z: number };
  /** Where the dashes are along each segment, in mm; null: the caller brings them in pixels for every camera (setOutlineDashes). */
  phase: (() => { distanceStart: Float32Array; distanceEnd: Float32Array }) | null;
}

/** The faces of one body in the buffers of its chunk. */
export interface FaceRange {
  geometry: THREE.BufferGeometry;
  position: THREE.Vector3;
  /** The first index and how many. */
  start: number;
  count: number;
}

/** The two passes of the see-through look that only concern the depth: they are the same for every body (three-viewport.ts). */
export interface GhostPasses {
  depth: THREE.Material;
  reset: THREE.Material;
  depthOrder: number;
  resetOrder: number;
}

/** What is drawn of the chunks: the solid faces, the visible lines, the hidden ones, and the depth passes of the see-through look. */
export interface ChunksShown {
  mesh: boolean;
  edges: boolean;
  outlines: boolean;
  hiddenEdges?: boolean;
  hiddenOutlines?: boolean;
  ghost?: GhostPasses | null;
}

type Part = "mesh" | "edges" | "outlines";
const PARTS: readonly Part[] = ["mesh", "edges", "outlines"];

interface Member<T> {
  wish: BatchWish<T>;
  /** What the member was merged from: another value means it must leave. */
  shape: readonly unknown[];
  /** Where it lies in the buffers of the chunk. */
  at: At;
  size: number;
  rows: number[];
}

interface Chunk<T> {
  part: Part;
  key: string;
  members: Map<T, Member<T>>;
  object: THREE.Mesh | LineLayer | null;
  cut: boolean;
  /** Where each body begins: the first index of its faces, or its first line segment. */
  starts: Map<T, number>;
  /** The depth passes of the see-through look (they draw the buffers of `object`), made when they are first shown. */
  ghost: THREE.Mesh[];
  /** The hidden lines, made when they are first shown. */
  hidden: LineLayer | null;
  /** The bodies whose dashes in `hidden` wait for setOutlineDashes. */
  unphased: Set<T>;
}

/** What a body asks for of one part: the key of its chunk, what it is made from, and its size. */
interface Claim {
  key: string;
  shape: readonly unknown[];
  size: number;
  cut: boolean;
}

/**
 * What the materials of a chunk must have in common because the table does not hold it. Three.js keeps one studio texture per view; the materials that use it
 * differ in how strongly they do. Pictures, a coat and a glow are the same all over a chunk.
 */
const environmentKey = (m: BodyMaterial): string => `${m.envMap ? `${m.envMap.uuid}@${m.envMapIntensity}` : ""}${m._surfaceKey}`;

/** A direction turned by a unit quaternion. */
const turnedBy = (q: Vec4Node, d: Vec3Node): Vec3Node => {
  const axis = q.xyz as unknown as Vec3Node, twice = cross(axis, d).mul(2) as unknown as Vec3Node;
  return d.add(twice.mul(q.w)).add(cross(axis, twice));
};

function claimOf<T>(wish: BatchWish<T>, part: Part): Claim | null {
  const cell = cellOf(wish.bounds);
  if (part === "mesh") {
    const m = wish.mesh;
    if (!m || m.indices.length === 0) return null;
    // A body with a metal face on a plastic body, or with a picture on one face, needs two programs: it stays alone.
    const environment = environmentKey(m.materials[0]!);
    if (m.materials.some((x) => environmentKey(x) !== environment)) return null;
    return { key: `${m.cut}|${environment}|${cell}`, shape: m.shape, size: m.indices.length / 3, cut: m.cut };
  }
  const line = part === "edges" ? wish.edges : wish.outlines;
  if (!line) return null;
  const positions = "positions" in line ? line.positions : line.candidates.positions;
  return positions.length < 6 ? null : { key: `${line.cut}|${cell}`, shape: [positions], size: positions.length / 6, cut: line.cut };
}

const sameShape = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

export interface BatchHost {
  tone: ToneUniforms;
  room: RoomUniforms;
  lights: THREE.LightsNode;
  /** The fixed values of a body's material (side, polygon offset). */
  parameters: THREE.MeshStandardNodeMaterialParameters;
  lineOrder: number;
  hiddenLineOrder: number;
  /**
   * A body that is moved stays in its chunk, which writes it at its new place (else it leaves the chunk). For a view that draws every picture many times: writing the
   * vertices once is then far less work than a draw call per body in every pass.
   */
  follow?: boolean;
}

export class BodyBatches<T extends object> {
  /** The chunks of bodies that are not cut, and of those the section cuts (the caller hangs it under the clipping group). */
  readonly group = new THREE.Group();
  readonly cutGroup = new THREE.Group();
  private readonly table = new MaterialTable();
  private readonly vertex: Vec4Node;
  private readonly colour: Vec4Node;
  /** Made when a chunk first has a picture. */
  private pictures: SurfaceNodes | null = null;
  private readonly materials = new Map<string, BatchMaterial>();
  private readonly chunks = new Set<Chunk<T>>();
  private readonly where: Record<Part, Map<T, Chunk<T>>> = { mesh: new Map(), edges: new Map(), outlines: new Map() };
  private waiting: Record<Part, Map<T, BatchWish<T>>> = { mesh: new Map(), edges: new Map(), outlines: new Map() };
  private shown: ChunksShown = { mesh: true, edges: true, outlines: true };
  private styles: { edges: LineStyle; outlines: LineStyle; hidden: LineStyle | null } | null = null;
  private castShadow = false;

  private readonly host: BatchHost;

  constructor(host: BatchHost) {
    this.host = host;
    const [surface, depth] = this.table.texels;
    const clip = modelViewProjection as unknown as Vec4Node;
    this.vertex = vec4(clip.x, clip.y, clip.z.mul(depth.z).add(clip.w.mul(depth.w)), clip.w);
    this.colour = vec4(surface.xyz, 1);
    // The pass for ambient occlusion and reflections looks at its own layer only.
    this.cutGroup.layers.enable(PREPASS_LAYER);
  }

  inMesh(body: T): boolean {
    return this.where.mesh.has(body);
  }

  inEdges(body: T): boolean {
    return this.where.edges.has(body);
  }

  inOutlines(body: T): boolean {
    return this.where.outlines.has(body);
  }

  /** Where the faces of a body are in its chunk; null: it is in none. They stay there until the next want() or build(). */
  facesOf(body: T): FaceRange | null {
    const chunk = this.where.mesh.get(body), mesh = chunk?.object;
    if (!chunk || !(mesh instanceof THREE.Mesh)) return null;
    return { geometry: mesh.geometry, position: mesh.position, start: chunk.starts.get(body)!, count: chunk.members.get(body)!.size * 3 };
  }

  /** Whether a chunk draws the hidden lines of the body now. */
  drawsHidden(body: T, part: "edges" | "outlines"): boolean {
    return this.hiddenShown(part) && (this.where[part].get(body)?.hidden ?? null) !== null;
  }

  /** Whether the hidden outline of the body has no dashes for a camera yet. */
  wantsDashes(body: T): boolean {
    return this.where.outlines.get(body)?.unphased.has(body) === true;
  }

  /** The dashes of the body's hidden outline, in pixels for the camera of the coming frame. */
  setOutlineDashes(body: T, distanceStart: Float32Array, distanceEnd: Float32Array): void {
    const chunk = this.where.outlines.get(body);
    if (!chunk?.hidden) return;
    chunk.hidden.setDashDistances(distanceStart, distanceEnd, chunk.starts.get(body));
    chunk.unphased.delete(body);
  }

  /** Pixels per mm 1 mm from the eye (perspective) or everywhere (orthographic), for the dashes. */
  updateDashScale(pxPerMm: number): void {
    for (const c of this.chunks) c.hidden?.updateDashScale(pxPerMm);
  }

  /** Whether the body waits to be taken into a chunk of this part. */
  waits(body: T, part: Part): boolean {
    return this.waiting[part].has(body);
  }

  /** Whether bodies wait to be taken into a chunk (build). */
  get pending(): boolean {
    return PARTS.some((p) => this.waiting[p].size > 0);
  }

  /** The number of chunks (tests). */
  get count(): number {
    return this.chunks.size;
  }

  /**
   * What may be drawn in chunks now. A body that is in a chunk and no longer fits leaves it at once (its chunk is made again without it); one that could join waits for
   * build(). The values of the bodies that stay are brought up to date.
   */
  want(wishes: readonly BatchWish<T>[]): void {
    const stale = new Set<Chunk<T>>(), moved = new Map<Chunk<T>, Set<Member<T>>>();
    for (const part of PARTS) {
      const waiting = new Map<T, BatchWish<T>>();
      const left = new Set(this.where[part].keys());
      for (const wish of wishes) {
        const claim = claimOf(wish, part);
        const chunk = this.where[part].get(wish.body);
        const member = chunk?.members.get(wish.body);
        const stays = member !== undefined && (member.at === (wish.at ?? null) || this.host.follow === true);
        if (claim && chunk && member && stays && chunk.key === claim.key && sameShape(member.shape, claim.shape)) {
          left.delete(wish.body);
          member.wish = wish;
          if (member.at !== (wish.at ?? null)) {
            member.at = wish.at ?? null;
            const list = moved.get(chunk);
            if (list) list.add(member);
            else moved.set(chunk, new Set([member]));
          }
          // After the place: the table holds how the body is turned.
          if (part === "mesh") this.writeRows(member);
        } else if (claim) waiting.set(wish.body, wish);
      }
      for (const body of left) {
        const chunk = this.where[part].get(body)!;
        this.release(chunk.members.get(body)!);
        chunk.members.delete(body);
        this.where[part].delete(body);
        stale.add(chunk);
      }
      this.waiting[part] = waiting;
    }
    for (const chunk of stale) this.make(chunk);
    for (const [chunk, members] of moved) if (!stale.has(chunk)) this.moveIn(chunk, members);
    this.freeMaterials();
  }

  /** Lets go of the materials of surfaces no chunk shows any more: trying out pictures must not add one after the other. */
  private freeMaterials(): void {
    const used = new Set([...this.chunks].map((c) => (c.object instanceof THREE.Mesh ? c.object.material : null)));
    for (const [key, m] of this.materials) {
      if (m._surfaceKey === "" || used.has(m)) continue;
      m.dispose();
      this.materials.delete(key);
    }
  }

  /** Writes members at the place they have now into the buffers of their chunk. */
  private moveIn(chunk: Chunk<T>, moved: ReadonlySet<Member<T>>): void {
    // They are made from where the bodies were.
    this.dropExtras(chunk);
    const members = [...chunk.members.values()], bounds = unionOf(members.map((m) => m.wish.bounds)), object = chunk.object;
    if (object instanceof LineLayer) {
      for (const m of moved) {
        const line = chunk.part === "edges" ? m.wish.edges! : m.wish.outlines!.candidates;
        object.moveSegments(chunk.starts.get(m.wish.body)!, m.at, line, bounds);
      }
      return;
    }
    if (!object) return;
    const { geometry, position } = object, anchor: Vec3 = [position.x, position.y, position.z];
    const positions = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
    let first = 0;
    for (const m of members) {
      const mesh = m.wish.mesh!;
      if (moved.has(m)) {
        const [x, y, z] = m.at?.move ?? [0, 0, 0], slots = { first, stride: 3 };
        writePlaced(m.at, mesh.positions, [x - anchor[0], y - anchor[1], z - anchor[2]], positions.array as Float32Array, slots);
        writePlaced(m.at, mesh.normals, [0, 0, 0], normals.array as Float32Array, slots);
      }
      first += mesh.positions.length;
    }
    positions.needsUpdate = normals.needsUpdate = true;
    placeBox(geometry, bounds, anchor);
  }

  /**
   * Takes waiting bodies into chunks, for as long as `until` (performance.now) allows, at least one chunk. Returns the bodies whose drawing changed. A body that would be
   * alone in a chunk stays as it is.
   */
  build(until: number): T[] {
    const changed: T[] = [];
    for (const part of PARTS) {
      const items: BatchItem<BatchWish<T>>[] = [];
      for (const wish of this.waiting[part].values()) {
        const claim = claimOf(wish, part)!;
        items.push({ item: wish, key: claim.key, size: claim.size });
      }
      const rooms = [...this.chunks].filter((c) => c.part === part).map((c) => ({ chunk: c, key: c.key, size: [...c.members.values()].reduce((n, m) => n + m.size, 0) }));
      const plans = planChunks(items, rooms);
      const planned = new Set(plans.flatMap((p) => p.items.map((w) => w.body)));
      for (const body of [...this.waiting[part].keys()]) if (!planned.has(body)) this.waiting[part].delete(body);
      for (const plan of plans) {
        if (changed.length > 0 && performance.now() > until) return changed;
        const chunk: Chunk<T> = plan.chunk ?? { part, key: plan.key, members: new Map(), object: null, cut: claimOf(plan.items[0]!, part)!.cut, starts: new Map(), ghost: [], hidden: null, unphased: new Set() };
        this.chunks.add(chunk);
        for (const wish of plan.items) {
          const claim = claimOf(wish, part)!;
          const member: Member<T> = { wish, shape: claim.shape, at: wish.at ?? null, size: claim.size, rows: part === "mesh" ? wish.mesh!.materials.map(() => this.table.take()) : [] };
          if (part === "mesh") this.writeRows(member);
          chunk.members.set(wish.body, member);
          this.where[part].set(wish.body, chunk);
          this.waiting[part].delete(wish.body);
          changed.push(wish.body);
        }
        this.make(chunk);
      }
    }
    return changed;
  }

  private writeRows(member: Member<T>): void {
    member.wish.mesh!.materials.forEach((m, i) => this.table.write(member.rows[i]!, m, member.at));
  }

  private release(member: Member<T>): void {
    for (const row of member.rows) this.table.give(row);
  }

  /** Frees what the chunk has for the see-through look and for hidden lines; it is made again when it is next shown. */
  private dropExtras(chunk: Chunk<T>): void {
    for (const pass of chunk.ghost) {
      pass.removeFromParent();
      pass.dispatchEvent({ type: "dispose" } as unknown as { type: "added" });
    }
    chunk.ghost = [];
    chunk.hidden?.group.removeFromParent();
    chunk.hidden?.dispose();
    chunk.hidden = null;
    chunk.unphased.clear();
  }

  private hiddenShown(part: Part): boolean {
    return part === "edges" ? this.shown.hiddenEdges === true : part === "outlines" && this.shown.hiddenOutlines === true;
  }

  /** Makes or hides what the look that is shown needs beside the object of the chunk. */
  private showExtras(chunk: Chunk<T>): void {
    const parent = chunk.cut ? this.cutGroup : this.group;
    const passes = this.shown.ghost;
    if (chunk.part === "mesh") {
      if (passes && chunk.ghost.length === 0 && chunk.object instanceof THREE.Mesh) {
        const { geometry, position } = chunk.object;
        chunk.ghost = ([[passes.depth, passes.depthOrder], [passes.reset, passes.resetOrder]] as const).map(([material, order]) => {
          const pass = new THREE.Mesh(geometry, material);
          pass.position.copy(position);
          pass.renderOrder = order;
          parent.add(pass);
          return pass;
        });
      }
      for (const pass of chunk.ghost) pass.visible = Boolean(passes);
      return;
    }
    const on = this.hiddenShown(chunk.part);
    if (on && !chunk.hidden) chunk.hidden = this.makeHidden(chunk, parent);
    if (chunk.hidden) chunk.hidden.visible = on;
  }

  /** The hidden lines of a chunk: its lines once more, with what their dashes need. Null when a body of it has none of that. */
  private makeHidden(chunk: Chunk<T>, parent: THREE.Group): LineLayer | null {
    const outline = chunk.part === "outlines", members = [...chunk.members.values()];
    const dashes = members.map((m) => (outline ? m.wish.outlines : m.wish.edges)?.dash);
    const style = this.styles?.hidden;
    if (!style || dashes.some((d) => !d)) return null;
    const segments = members.reduce((n, m) => n + m.size, 0);
    const distanceStart = new Float32Array(segments), distanceEnd = new Float32Array(segments), inPixels = new Float32Array(segments), points = new Float64Array(segments * 3);
    let at = 0;
    members.forEach((m, i) => {
      const { center, phase } = dashes[i]!;
      const known = phase?.();
      if (known) {
        distanceStart.set(known.distanceStart, at);
        distanceEnd.set(known.distanceEnd, at);
      } else {
        inPixels.fill(1, at, at + m.size);
        chunk.unphased.add(m.wish.body);
      }
      for (let k = at; k < at + m.size; k++) points.set([center.x, center.y, center.z], k * 3);
      at += m.size;
    });
    const layer = new LineLayer({ ...this.lineGeometry(members, outline), distanceStart, distanceEnd, dashFrom: { points, inPixels } }, { renderOrder: this.host.hiddenLineOrder, behindSolids: true, silhouette: outline });
    layer.applyStyle(style);
    parent.add(layer.group);
    return layer;
  }

  private lineGeometry(members: readonly Member<T>[], outline: boolean): LayerGeometry {
    const there = (m: Member<T>, xyz: XyzArray): XyzArray => (m.wish.at ? placedXyz(m.wish.at, xyz) : xyz);
    if (!outline) return { positions: joined(members.map((m) => there(m, m.wish.edges!.positions))) };
    const all = members.map(({ wish }) => {
      const c = wish.outlines!.candidates, { at } = wish;
      return at ? { ...c, positions: placedXyz(at, c.positions), normalsA: placedNormals(at, c.normalsA), normalsB: placedNormals(at, c.normalsB) } : c;
    });
    const pick = (f: (c: SilhouetteCandidates) => Float32Array): Float32Array => joined32(all.map(f));
    return { positions: joined(all.map((c) => c.positions)), normalsA: pick((c) => c.normalsA), normalsB: pick((c) => c.normalsB), heights: pick((c) => c.heights), radii: pick((c) => c.radii), reaches: pick((c) => c.reaches) };
  }

  /** Frees what no look shows now. */
  freeHidden(): void {
    for (const c of this.chunks) {
      if (c.part === "mesh" ? this.shown.ghost : this.hiddenShown(c.part)) continue;
      this.dropExtras(c);
    }
  }

  private drop(chunk: Chunk<T>): void {
    this.dropExtras(chunk);
    const object = chunk.object;
    chunk.object = null;
    if (!object) return;
    if (object instanceof LineLayer) {
      object.group.removeFromParent();
      object.dispose();
    } else {
      object.removeFromParent();
      object.geometry.dispose();
    }
  }

  /** Makes the object of a chunk again from its members. */
  private make(chunk: Chunk<T>): void {
    this.drop(chunk);
    const members = [...chunk.members.values()];
    if (members.length === 0) {
      this.chunks.delete(chunk);
      return;
    }
    let at = 0;
    chunk.starts = new Map(members.map((m) => {
      const start = at;
      at += chunk.part === "mesh" ? m.size * 3 : m.size;
      return [m.wish.body, start];
    }));
    const parent = chunk.cut ? this.cutGroup : this.group;
    if (chunk.part === "mesh") {
      const mesh = this.makeMesh(members);
      mesh.visible = this.shown.mesh;
      mesh.castShadow = this.castShadow;
      parent.add(mesh);
      chunk.object = mesh;
      this.showExtras(chunk);
      return;
    }
    const outline = chunk.part === "outlines";
    const layer = new LineLayer(this.lineGeometry(members, outline), { renderOrder: this.host.lineOrder, silhouette: outline });
    if (this.styles) layer.applyStyle(this.styles[outline ? "outlines" : "edges"]);
    layer.visible = this.shown[chunk.part];
    parent.add(layer.group);
    chunk.object = layer;
    this.showExtras(chunk);
  }

  private makeMesh(members: readonly Member<T>[]): THREE.Mesh {
    const merged = mergeMeshes(
      members.map(({ wish, rows }) => {
        const m = wish.mesh!, slotOf = m.slotOf;
        const { at } = wish;
        return { positions: at ? placedXyz(at, m.positions) : m.positions, normals: at ? placedNormals(at, m.normals) : m.normals, indices: m.indices, bounds: wish.bounds, rows: slotOf === null ? rows[0]! : (t: number) => rows[slotOf(t)]! };
      }),
    );
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(merged.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(merged.normals, 3));
    geometry.setAttribute(ROW_ATTRIBUTE, new THREE.BufferAttribute(merged.rows, 1));
    geometry.setIndex(new THREE.BufferAttribute(merged.indices, 1));
    const { anchor, bounds } = merged;
    placeBox(geometry, bounds, anchor);
    const like = members[0]!.wish.mesh!.materials[0]!;
    if (like.hasPictures) geometry.setAttribute(BODY_POINT, new THREE.BufferAttribute(Float32Array.from(joined(members.map((m) => m.wish.mesh!.positions))), 3));
    const mesh = new THREE.Mesh(geometry, this.materialLike(like));
    mesh.position.set(...anchor);
    mesh.layers.enable(PREPASS_LAYER);
    return mesh;
  }

  private pictureNodes(): SurfaceNodes {
    const turn = this.table.turn, back = vec4(turn.xyz.negate(), turn.w) as unknown as Vec4Node;
    return (this.pictures ??= new SurfaceNodes({
      point: attribute<"vec3">(BODY_POINT, "vec3"),
      normal: turnedBy(back, normalGeometry),
      toMesh: (d) => turnedBy(turn, d),
      tiling: this.table.tiling,
      relief: this.table.depth.x,
      strength: this.table.depth.y,
      plainColor: this.colour,
      plainRoughness: this.table.texels[0].w,
    }));
  }

  /** The chunk material with the environment, the pictures, the coat and the glow of a body's material: one for each such set. */
  private materialLike(like: BodyMaterial): BatchMaterial {
    const key = environmentKey(like);
    let m = this.materials.get(key);
    if (!m) {
      m = new BatchMaterial(this.host.tone, this.host.room, this.host.lights, this.host.parameters, this.table, this.vertex, this.colour, () => this.pictureNodes());
      m.envMap = like.envMap;
      m.envMapIntensity = like.envMapIntensity;
      m.envMapRotation.copy(like.envMapRotation);
      m.copySurface(like);
      this.materials.set(key, m);
    }
    return m;
  }

  /** What the display style shows of the chunks. */
  show(shown: ChunksShown): void {
    this.shown = shown;
    for (const c of this.chunks) {
      if (c.object) c.object.visible = shown[c.part];
      this.showExtras(c);
    }
  }

  setCastShadow(on: boolean): void {
    this.castShadow = on;
    for (const c of this.chunks) if (c.object && !(c.object instanceof LineLayer)) c.object.castShadow = on;
  }

  setLineStyles(edges: LineStyle, outlines: LineStyle, hidden: LineStyle | null = null): void {
    if (this.styles?.edges === edges && this.styles.outlines === outlines && this.styles.hidden === hidden) return;
    this.styles = { edges, outlines, hidden };
    for (const c of this.chunks) {
      if (c.object instanceof LineLayer) c.object.applyStyle(c.part === "outlines" ? outlines : edges);
      if (hidden) c.hidden?.applyStyle(hidden);
    }
  }

  dispose(): void {
    for (const c of this.chunks) this.drop(c);
    this.chunks.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.table.dispose();
  }
}

// Pixel-width lines with dash patterns on three.js's fat-line approach (Line2NodeMaterial, instanced screen-space quads),
// which runs on the WebGPU backend and on the WebGL2 fallback alike. One LineLayer is one set of segments drawn in one
// style; a dash pattern with several dashes is drawn as several passes of the same segments (see dashPasses).
//
// Dash lengths are in screen pixels: the dash phase is the length along the line (mm) times the pixels per mm at the
// layer's distance from the camera, which the viewport updates before every frame (updateDashScale).
//
// A silhouette layer carries, per segment, the normals of the two triangles beside it (silhouette.ts) and decides in the vertex
// shader whether the segment is on the outline from where the camera is now: segments that are not collapse to a point and
// draw nothing. So the outline follows the camera without any upload. The vertex shader also gives the line's ribbon the depth of
// the triangle that faces the eye, so the body's own faces beside the outline do not hide half of it (silhouetteClip).
import * as THREE from "three/webgpu";
import { attribute, cameraProjectionMatrix, cameraProjectionMatrixInverse, float, materialLineScale, max, min, modelViewMatrix, modelViewProjection, normalize, positionGeometry, positionLocal, select, step, vec3, vec4 } from "three/tsl";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineSegments2 } from "three/addons/lines/webgpu/LineSegments2.js";
import type { Bounds, Vec3 } from "./math.ts";
import { writePlaced } from "./placed-content.ts";
import { pointOut, type At } from "./placed-frame.ts";
import { rebase, type XyzArray } from "./render-origin.ts";
import { OUTLINE_PULL_FACET, OUTLINE_PULL_SHARE, OUTLINE_PUSH_SHARE } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { dashPasses, type LineStyle } from "./style.ts";

export interface LayerGeometry {
  /** x0 y0 z0 x1 y1 z1 per segment, world mm (float64 far from the origin, render-origin.ts XyzArray; the layer rebases them for the GPU). */
  positions: XyzArray;
  /** Dash phase at the start and end of each segment, mm. Without it, dashes cannot be drawn. */
  distanceStart?: Float32Array;
  distanceEnd?: Float32Array;
  /** r g b r g b per segment (linear colour at both ends); the material colour is then white. */
  colors?: Float32Array;
  /** Silhouette candidates: the unit normals of the two triangles beside each segment, xyz per segment each, the height of the triangles over it, the radius of curvature across it and how far the surface runs on from it. */
  normalsA?: Float32Array;
  normalsB?: Float32Array;
  heights?: Float32Array;
  radii?: Float32Array;
  reaches?: Float32Array;
  /**
   * The opacity (0..1) of each segment, multiplied with the layer's opacity: a line that fades out along its length is one layer
   * of short segments, each with its own opacity, drawn in one call. Such a layer is always blended.
   */
  opacities?: Float32Array;
  /**
   * For a layer with the lines of many bodies whose dashes must look as if each body had a layer of its own: per segment the point the dash scale is taken at
   * (x y z, world mm), and 1 where the distances are pixels on the screen already. The caller then gives updateDashScale the pixels per mm at 1 mm from the eye.
   */
  dashFrom?: { points: XyzArray; inPixels: Float32Array };
}

export interface LayerOptions {
  renderOrder: number;
  /** Draws only where something solid is in front (the hidden edges of a body). */
  behindSolids?: boolean;
  /** Pixels added to the width (a highlight is thicker than the line it marks). */
  extraWidth?: number;
  /** Lines of a sketch lie in a plane that bodies may share: they are pulled towards the camera a little. */
  polygonOffset?: boolean;
  /** Drawn over everything, whatever is in front (a manipulator: the extrude arrow). Goes into the transparent pass so it also lies over translucent bodies. */
  onTop?: boolean;
  /**
   * The segments are silhouette candidates (LayerGeometry.normalsA/B, heights, radii, reaches): only those on the outline for the current camera
   * are drawn. Such a layer sets the depth of its vertices itself (silhouetteClip), so it takes no depthSlot.
   */
  silhouette?: boolean;
  /** Drawn in this depth slot (depth.ts), behind the bodies: a face or an edge of a body lying on these lines covers them. */
  depthSlot?: number;
}

/**
 * What the vertex shader knows about a silhouette candidate, in view space (the eye is the origin there in perspective, the view looks
 * along -z in orthographic): its first point, where the segment is on the outline from this viewpoint (the test of isSilhouetteEdge in
 * silhouette.ts: one of its two triangles faces the eye and the other faces away), and the normal of the triangle that faces the eye.
 */
function silhouetteTest(): { start: THREE.Node<"vec3">; startView: THREE.Node<"vec3">; outline: THREE.Node<"bool">; front: THREE.Node<"vec3"> } {
  const start = attribute<"vec3">("instanceStart", "vec3");
  const startView = modelViewMatrix.mul(vec4(start, 1)).xyz;
  // The projection is perspective when its third column has -1 in the w row (the check three.js's own line material makes).
  const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(j: number): THREE.Node<"float"> } };
  const perspective = projection.element(2).element(3).equal(-1);
  const toEye = select(perspective, startView.negate(), vec3(0, 0, 1));
  const normalA = modelViewMatrix.mul(vec4(attribute<"vec3">("instanceNormalA", "vec3"), 0)).xyz;
  const normalB = modelViewMatrix.mul(vec4(attribute<"vec3">("instanceNormalB", "vec3"), 0)).xyz;
  const facingA = step(float(0), normalA.dot(toEye));
  const facingB = step(float(0), normalB.dot(toEye));
  return { start, startView, outline: facingA.notEqual(facingB), front: select(facingA.greaterThan(0.5), normalA, normalB) };
}

/**
 * The vertex position of a silhouette candidate: where the fat-line material put it when the segment is on the outline, otherwise its
 * start point (every vertex of the segment's quad lands there, so it covers no pixel).
 */
function silhouettePosition(): THREE.Node<"vec3"> {
  const { start, outline } = silhouetteTest();
  return select(outline, positionLocal, start);
}

/**
 * The clip position of a vertex of a silhouette candidate, with the depth of the plane of the triangle that faces the eye (see
 * outlineRibbonDepth in silhouette.ts for the reasoning and the limits). The line is a flat ribbon of constant depth, but the surface it
 * outlines comes towards the eye on its inner side, so the body's own faces, seen at a slant, would hide the inner half of the line.
 * The ribbon's depth follows that triangle's plane instead (a plane is linear in screen space, so the corners' depths are enough):
 * nearer on the inner side, farther on the outer side, by the limits of depth.ts; where that triangle is seen nearly edge-on, the whole
 * ribbon comes nearer by the limit.
 * Everything is in view space; the pixel of the vertex is unprojected at two depths to get the ray through it.
 */
function silhouetteClip(): THREE.Node<"vec4"> {
  const clip = modelViewProjection as unknown as THREE.Node<"vec4">;
  const { startView, front } = silhouetteTest();
  const endView = modelViewMatrix.mul(vec4(attribute<"vec3">("instanceEnd", "vec3"), 1)).xyz;
  // The end point this vertex belongs to (the quad's two ends are told apart by the y of the vertex, as in the fat-line material).
  const limb = positionGeometry.y.lessThan(0.5).select(startView, endView);
  const ndc = clip.xy.div(clip.w);
  const unproject = (z: number) => {
    const h = cameraProjectionMatrixInverse.mul(vec4(ndc, z, 1));
    return h.xyz.div(h.w);
  };
  const p0 = unproject(0.25);
  // Away from the eye, whichever of the two depths is the farther one: with a reversed depth buffer it is the smaller. In view space the view looks along -z.
  const between = unproject(0.75).sub(p0);
  const ray = normalize(select(between.z.greaterThan(0), between.negate(), between));
  // The ray runs away from the eye and the triangle faces the eye, so their dot product is negative; the limit keeps a plane seen
  // exactly edge-on from dividing by zero (the limit below then decides how far the depth moves).
  const slope = min(front.dot(ray), float(-1e-6));
  const hit = p0.add(ray.mul(front.dot(limb.sub(p0)).div(slope)));
  const distance = limb.z.negate();
  // How far the corner lies from the segment across the view (not along it), at the segment's depth: over that the surface gains
  // about sqrt(2 r x), which limits the pull.
  const away = p0.add(ray.mul(limb.z.sub(p0.z).div(ray.z))).xy.sub(limb.xy);
  const direction = endView.xy.sub(startView.xy);
  const length = direction.length();
  const across = select(length.greaterThan(1e-9), away.x.mul(direction.y).sub(away.y.mul(direction.x)).abs().div(length), away.length());
  const radius = attribute<"float">("instanceRadius", "float"), height = attribute<"float">("instanceHeight", "float");
  // The surface gains no more than the way to its next sharp edge; that is measured square to the segment and longer along the view.
  const line = endView.sub(startView);
  const alongShare = line.dot(ray).div(max(line.length(), 1e-9));
  const reach = attribute<"float">("instanceReach", "float").div(max(float(1).sub(alongShare.mul(alongShare)), 1e-6).sqrt());
  const pull = min(min(radius.mul(across).mul(2).sqrt().add(height.mul(OUTLINE_PULL_FACET)), reach), distance.mul(OUTLINE_PULL_SHARE));
  // Beyond the limit the triangle is seen nearly edge-on, and the whole width takes the limit (outlineRibbonDepth says why).
  const shift = hit.z.sub(limb.z);
  const z = limb.z.add(select(shift.abs().greaterThan(pull), pull, max(shift, distance.mul(-OUTLINE_PUSH_SHARE))));
  const along = z.sub(p0.z).div(ray.z);
  const moved = cameraProjectionMatrix.mul(vec4(p0.add(ray.mul(along)), 1));
  const valid = clip.w.greaterThan(1e-6).and(limb.z.lessThan(-1e-6)).and(moved.w.abs().greaterThan(1e-9));
  return select(valid, vec4(clip.x, clip.y, moved.z.div(moved.w).mul(clip.w), clip.w), clip);
}

/** The dash scale of a segment with a point of its own (LayerGeometry.dashFrom): what updateDashScale would give a layer whose centre is that point. */
function dashScaleOfSegment(): THREE.Node<"float"> {
  const from = attribute<"vec4">("instanceDashFrom", "vec4");
  const depth = max(modelViewMatrix.mul(vec4(from.xyz, 1)).xyz.length(), 1e-3);
  const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(j: number): THREE.Node<"float"> } };
  const perspective = projection.element(2).element(3).equal(-1);
  const scale = materialLineScale as unknown as THREE.Node<"float">;
  return select(from.w.greaterThan(0.5), float(1), select(perspective, scale.div(depth), scale));
}

/**
 * The node graphs a line material gets beyond the fat-line material's own: made once and shared by every layer, because three.js tells
 * node programs apart by the ids of their nodes (Node.customCacheKey) and builds one per distinct graph on the main thread.
 */
interface LineNodes {
  position: THREE.Node<"vec3">;
  clip: THREE.Node<"vec4">;
  opacity: THREE.Node<"float">;
  dashScale: THREE.Node<"float">;
}
let sharedNodes: LineNodes | null = null;

function lineNodes(): LineNodes {
  sharedNodes ??= { position: silhouettePosition(), clip: silhouetteClip(), opacity: attribute<"float">("instanceOpacity", "float"), dashScale: dashScaleOfSegment() };
  return sharedNodes;
}

/** Builds the segment geometry of a layer from `positions`, the segments relative to the layer's anchor (g gives everything else). */
export function buildLineGeometry(g: LayerGeometry, positions: Float32Array, anchor: readonly [number, number, number] = [0, 0, 0]): LineSegmentsGeometry {
  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(positions);
  if (g.colors) geometry.setColors(g.colors);
  if (g.distanceStart && g.distanceEnd) {
    const n = g.positions.length / 6;
    const interleaved = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      interleaved[i * 2] = g.distanceStart[i]!;
      interleaved[i * 2 + 1] = g.distanceEnd[i]!;
    }
    const buffer = new THREE.InstancedInterleavedBuffer(interleaved, 2, 1);
    geometry.setAttribute("instanceDistanceStart", new THREE.InterleavedBufferAttribute(buffer, 1, 0));
    geometry.setAttribute("instanceDistanceEnd", new THREE.InterleavedBufferAttribute(buffer, 1, 1));
  }
  if (g.dashFrom) {
    const { points, inPixels } = g.dashFrom;
    const from = new Float32Array(inPixels.length * 4);
    inPixels.forEach((flag, i) => {
      for (let k = 0; k < 3; k++) from[i * 4 + k] = points[i * 3 + k]! - anchor[k]!;
      from[i * 4 + 3] = flag;
    });
    geometry.setAttribute("instanceDashFrom", new THREE.InstancedBufferAttribute(from, 4));
  }
  if (g.opacities) {
    // One value per segment, the same at both ends (the fragment shader reads it as a flat varying).
    geometry.setAttribute("instanceOpacity", new THREE.InstancedBufferAttribute(g.opacities, 1));
  }
  if (g.normalsA && g.normalsB && g.radii && g.heights && g.reaches) {
    const n = g.positions.length / 6;
    const interleaved = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      interleaved.set(g.normalsA.subarray(i * 3, i * 3 + 3), i * 9);
      interleaved.set(g.normalsB.subarray(i * 3, i * 3 + 3), i * 9 + 3);
      interleaved[i * 9 + 6] = g.radii[i]!;
      interleaved[i * 9 + 7] = g.heights[i]!;
      interleaved[i * 9 + 8] = g.reaches[i]!;
    }
    const buffer = new THREE.InstancedInterleavedBuffer(interleaved, 9, 1);
    geometry.setAttribute("instanceNormalA", new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute("instanceNormalB", new THREE.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute("instanceRadius", new THREE.InterleavedBufferAttribute(buffer, 1, 6));
    geometry.setAttribute("instanceHeight", new THREE.InterleavedBufferAttribute(buffer, 1, 7));
    geometry.setAttribute("instanceReach", new THREE.InterleavedBufferAttribute(buffer, 1, 8));
  }
  return geometry;
}

/** The box and the sphere the renderer leaves a geometry out by, from its box in the world. */
export function placeBox(geometry: THREE.BufferGeometry, { min, max }: Bounds, [x, y, z]: Vec3): void {
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(min[0] - x, min[1] - y, min[2] - z), new THREE.Vector3(max[0] - x, max[1] - y, max[2] - z));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
}

const EMPTY_POSITIONS = new Float32Array(6);

const DASH_ATTRIBUTES: readonly string[] = ["instanceDistanceStart", "instanceDistanceEnd"];

/** The buffers of some segments and how many layers draw them: the last one that lets go frees them. */
interface LineBuffers {
  readonly geometry: LineSegmentsGeometry;
  users: number;
  /** The buffers these share everything with but the phases of the dashes (LineLayer.ownDashes). */
  readonly base: LineBuffers | null;
}

function letGo(buffers: LineBuffers): void {
  if (--buffers.users > 0) return;
  const { geometry, base } = buffers;
  // What belongs to others stays on the graphics card.
  if (base) {
    for (const name of Object.keys(geometry.attributes)) if (!DASH_ATTRIBUTES.includes(name)) geometry.deleteAttribute(name);
    geometry.setIndex(null);
  }
  geometry.dispose();
  if (base) letGo(base);
}

/**
 * One set of segments in one style. The segments are given in world mm; far from the origin they are stored relative to an anchor
 * near them that becomes the group's position (render-origin.ts), so the 3D view can draw them camera-relative without jitter.
 */
export class LineLayer {
  readonly group = new THREE.Group();
  /** Where the layer is in the world (the middle of its segments), for the dash scale (distance from the camera). */
  readonly center = new THREE.Vector3();
  private buffers: LineBuffers;
  /** True for a layer that draws the segments of another one (sharing): it must not replace them. */
  private borrowed = false;
  /** The origin and the middle of the segments in their own coordinates, and where those coordinates lie in the world (place). */
  private anchor: Vec3 = [0, 0, 0];
  private middle: Vec3 = [0, 0, 0];
  private at: At = null;
  private hasColors: boolean;
  private hasDistances: boolean;
  /** True when every segment carries its own opacity (LayerGeometry.opacities). */
  private hasOpacities: boolean;
  /** The depth buffer is reversed (setReversedDepth); only read by a layer that has a depth slot. */
  private reversedDepth = true;
  /** False while the layer has no segments: it is then hidden (a fat line cannot be empty). */
  private hasContent: boolean;
  private shown = true;
  private materials: { material: THREE.Line2NodeMaterial; dashed: boolean }[] = [];
  private meshes: LineSegments2[] = [];
  private style: LineStyle | null = null;
  /** True when the lines write depth (the edges of a translucent body: its faces, drawn later, must not tint them). */
  private writesDepthOn = false;
  /** 1 = opaque. Below 1 the layer is blended (a faded axis); the hair-thin edges stay smooth by alpha-to-coverage only while it is opaque. */
  private opacity = 1;
  segmentCount: number;

  private readonly options: LayerOptions;

  constructor(geometry: LayerGeometry, options: LayerOptions) {
    this.options = options;
    this.hasContent = geometry.positions.length >= 6;
    this.buffers = { geometry: this.hasContent ? this.buildAnchored(geometry) : buildLineGeometry({ positions: EMPTY_POSITIONS }, EMPTY_POSITIONS), users: 1, base: null };
    this.hasColors = geometry.colors !== undefined;
    this.hasDistances = geometry.distanceStart !== undefined;
    this.hasOpacities = geometry.opacities !== undefined;
    this.segmentCount = geometry.positions.length / 6;
    this.group.visible = this.hasContent;
  }

  /** A layer without segments yet; fill it with replaceGeometry. Dashes need the distances, so say so up front. */
  static empty(options: LayerOptions, withDistances = false): LineLayer {
    return new LineLayer(withDistances ? { positions: new Float32Array(0), distanceStart: new Float32Array(0), distanceEnd: new Float32Array(0) } : { positions: new Float32Array(0) }, options);
  }

  /**
   * A layer that draws the segments of `source` in a style of its own (the hidden edges of the same edges, a second pass of the same
   * outline, the same part at another place): one set of buffers on the GPU for all of them, freed with the last layer that draws it. The
   * source must not replace its segments while this layer lives.
   */
  static sharing(source: LineLayer, options: LayerOptions): LineLayer {
    const layer = new LineLayer({ positions: new Float32Array(0) }, options);
    letGo(layer.buffers);
    layer.buffers = source.buffers;
    layer.buffers.users++;
    layer.borrowed = true;
    layer.hasContent = source.hasContent;
    layer.hasColors = source.hasColors;
    layer.hasDistances = source.hasDistances;
    layer.hasOpacities = source.hasOpacities;
    layer.segmentCount = source.segmentCount;
    layer.anchor = source.anchor;
    layer.middle = source.middle;
    layer.place(source.at);
    layer.group.visible = layer.hasContent;
    return layer;
  }

  /** Puts the coordinates of the segments somewhere in the world (null: they are those of the world). Uploads nothing. */
  place(at: At): void {
    this.at = at;
    this.group.position.set(...pointOut(at, this.anchor));
    if (at) this.group.quaternion.set(...at.turn);
    else this.group.quaternion.identity();
    this.center.set(...pointOut(at, this.middle));
  }

  /** The segment geometry relative to the anchor of the segments; sets the group's position to the anchor and the world centre. */
  private buildAnchored(g: LayerGeometry): LineSegmentsGeometry {
    const r = rebase(g.positions);
    this.anchor = r.anchor;
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const p = r.positions;
    for (let i = 0; i + 2 < p.length; i += 3) box.expandByPoint(v.set(p[i]!, p[i + 1]!, p[i + 2]));
    box.getCenter(v);
    this.middle = [v.x + r.anchor[0], v.y + r.anchor[1], v.z + r.anchor[2]];
    this.place(this.at);
    return buildLineGeometry(g, p, r.anchor);
  }

  /**
   * Replaces the segments in place: the materials stay, so nothing is recompiled. For content that changes often (a sketch
   * that is dragged, a highlight that follows the pointer). The layer keeps its kind of data (colours, distances).
   */
  replaceGeometry(geometry: LayerGeometry): void {
    if (this.borrowed) throw new Error("A line layer that shares the segments of another one cannot replace them.");
    const had = this.hasContent;
    this.hasContent = geometry.positions.length >= 6;
    this.segmentCount = geometry.positions.length / 6;
    this.group.visible = this.hasContent && this.shown;
    if (!this.hasContent) return;
    this.hasDistances = geometry.distanceStart !== undefined;
    this.hasOpacities = geometry.opacities !== undefined;
    const next = this.buildAnchored(geometry);
    for (const mesh of this.meshes) mesh.geometry = next;
    // A layer that has never had content has no meshes' real geometry yet: the old geometry is the placeholder.
    letGo(this.buffers);
    this.buffers = { geometry: next, users: 1, base: null };
    if (!had && this.style) this.applyStyle(this.style);
  }

  /** Applies a style: colour, width and dashes. Builds the line objects on first use and when the dash pattern changes. */
  applyStyle(style: LineStyle): void {
    const passes = this.hasDistances ? dashPasses(style.dash) : [];
    const wanted = passes.length === 0 ? 1 : passes.length;
    const dashedNow = passes.length > 0;
    const rebuild = this.materials.length !== wanted || (this.materials[0]?.dashed ?? false) !== dashedNow;
    if (rebuild) this.disposeMeshes();
    const width = style.width + (this.options.extraWidth ?? 0);
    for (let i = 0; i < wanted; i++) {
      let entry = this.materials[i];
      if (!entry) {
        const material = new THREE.Line2NodeMaterial({
          color: this.hasColors ? new THREE.Color().setScalar(1) : style.color,
          linewidth: width,
          worldUnits: false,
          vertexColors: this.hasColors,
          dashed: dashedNow,
        });
        material.alphaToCoverage = true;
        material.depthWrite = this.writesDepthOn;
        if (this.options.polygonOffset) {
          material.polygonOffset = true;
          material.polygonOffsetFactor = -2;
          material.polygonOffsetUnits = -2;
        }
        if (this.options.behindSolids) material.depthFunc = THREE.GreaterDepth;
        if (this.options.onTop) {
          material.depthTest = false;
          material.transparent = true;
        }
        if (this.options.silhouette) {
          material.positionNode = lineNodes().position;
          material.vertexNode = lineNodes().clip;
        }
        if (this.hasOpacities) material.opacityNode = lineNodes().opacity;
        if (this.buffers.geometry.hasAttribute("instanceDashFrom")) material.dashScaleNode = lineNodes().dashScale;
        if (this.options.depthSlot !== undefined) setDepthSlot(material, this.options.depthSlot, this.reversedDepth);
        entry = { material, dashed: dashedNow };
        this.materials.push(entry);
        const mesh = new LineSegments2(this.buffers.geometry, material);
        mesh.renderOrder = this.options.renderOrder;
        this.meshes.push(mesh);
        this.group.add(mesh);
      }
      const m = entry.material;
      if (!this.hasColors) m.color.set(style.color);
      m.linewidth = width;
      this.applyOpacity(m);
      const pass = passes[i];
      if (pass) {
        m.dashSize = pass.dash;
        m.gapSize = pass.gap;
        m.dashOffset = pass.offset;
      }
    }
    this.style = style;
  }

  /**
   * A fat-line material is opaque (it uses no blending) and, when it is marked transparent, mixes itself with a copy of what is behind
   * it and writes a partial alpha into the canvas, which the page behind then shines through. A faded line is therefore blended the way
   * the grid is: kept in the opaque pass, colour factors only, the alpha channel left alone.
   */
  private applyOpacity(m: THREE.Line2NodeMaterial): void {
    const faded = this.opacity < 1 || this.hasOpacities;
    m.opacity = this.opacity;
    m.alphaToCoverage = !faded;
    const blending = faded ? THREE.CustomBlending : THREE.NoBlending;
    if (m.blending !== blending) {
      m.blending = blending;
      m.needsUpdate = true;
    }
    if (faded) {
      m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneMinusSrcAlphaFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
    }
  }

  /** Which depth buffer the renderer has; a layer in a depth slot is pushed back the way that buffer needs (depth.ts). */
  setReversedDepth(reversed: boolean): void {
    this.reversedDepth = reversed;
    const slot = this.options.depthSlot;
    if (slot === undefined) return;
    for (const e of this.materials) setDepthSlot(e.material, slot, reversed);
  }

  /**
   * Puts some of the segments at another place: `positions` and the normals of an outline are in the coordinates `at` places (null: those of the world), `first` is
   * the segment they begin at. The buffers stay, and so does the anchor. `bounds`: the box around all segments of the layer afterwards.
   */
  moveSegments(first: number, at: At, part: { positions: XyzArray; normalsA?: Float32Array; normalsB?: Float32Array }, bounds: Bounds): void {
    const { geometry } = this.buffers, [x, y, z] = this.anchor, [mx, my, mz] = at?.move ?? [0, 0, 0];
    const write = (name: string, xyz: ArrayLike<number> | undefined, move: Vec3): void => {
      if (!xyz) return;
      const { data, offset } = geometry.getAttribute(name) as THREE.InterleavedBufferAttribute;
      // The two ends of a segment follow each other in `positions` and in the buffer.
      const stride = name === "instanceStart" ? 3 : data.stride;
      writePlaced(at, xyz, move, data.array as Float32Array, { first: first * data.stride + offset, stride });
      data.needsUpdate = true;
    };
    write("instanceStart", part.positions, [mx - x, my - y, mz - z]);
    write("instanceNormalA", part.normalsA, [0, 0, 0]);
    write("instanceNormalB", part.normalsB, [0, 0, 0]);
    placeBox(geometry, bounds, this.anchor);
  }

  /**
   * New opacities for the segments the layer has (the same count; the segments stay where they are). For a layer made with
   * LayerGeometry.opacities.
   */
  setSegmentOpacities(opacities: Float32Array): void {
    const attribute = this.buffers.geometry.getAttribute("instanceOpacity");
    if (!attribute || attribute.array.length !== opacities.length) throw new Error("setSegmentOpacities: the layer has no per-segment opacities, or another count.");
    (attribute.array as Float32Array).set(opacities);
    attribute.needsUpdate = true;
  }

  /** How opaque the layer is, 0..1 (see `opacity`). */
  setOpacity(opacity: number): void {
    if (opacity === this.opacity) return;
    this.opacity = opacity;
    for (const e of this.materials) this.applyOpacity(e.material);
  }

  /**
   * Gives this layer and those that draw its segments with it phases of their own, when the same segments are drawn at other places too: the phases of an
   * outline depend on where it is seen from. Everything else stays shared.
   */
  ownDashes(together: readonly (LineLayer | null)[]): void {
    const old = this.buffers;
    const layers = [this, ...together].filter((l): l is LineLayer => l !== null && l.buffers === old);
    const data = (old.geometry.getAttribute(DASH_ATTRIBUTES[0]!) as THREE.InterleavedBufferAttribute | undefined)?.data;
    if (!data || old.users <= layers.length) return;
    const geometry = new LineSegmentsGeometry();
    geometry.setIndex(old.geometry.index);
    for (const [name, attribute] of Object.entries(old.geometry.attributes)) geometry.setAttribute(name, attribute);
    const own = new THREE.InstancedInterleavedBuffer((data.array as Float32Array).slice(), 2, 1);
    DASH_ATTRIBUTES.forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(own, 1, i)));
    geometry.instanceCount = old.geometry.instanceCount;
    geometry.boundingBox = old.geometry.boundingBox;
    geometry.boundingSphere = old.geometry.boundingSphere;
    const base = old.base ?? old;
    base.users++;
    const buffers: LineBuffers = { geometry, users: layers.length, base };
    for (const l of layers) {
      letGo(old);
      l.buffers = buffers;
      for (const mesh of l.meshes) mesh.geometry = geometry;
    }
  }

  /**
   * New dash phases for the segments the layer has (the same count; the segments stay where they are): for an outline whose phase
   * depends on the view (SilhouetteDashPhases). A layer that shares these segments draws them with the new phases too. Does nothing
   * for a layer made without phases. `first`: the segment the new phases begin at.
   */
  setDashDistances(distanceStart: Float32Array, distanceEnd: Float32Array, first = 0): void {
    const attribute = this.buffers.geometry.getAttribute("instanceDistanceStart") as THREE.InterleavedBufferAttribute | undefined;
    if (!attribute || !this.hasDistances) return;
    const data = attribute.data;
    const target = data.array as Float32Array;
    const n = Math.min(distanceStart.length, distanceEnd.length, target.length / 2 - first);
    for (let i = 0; i < n; i++) {
      target[(first + i) * 2] = distanceStart[i]!;
      target[(first + i) * 2 + 1] = distanceEnd[i]!;
    }
    data.needsUpdate = true;
  }

  /** Whether the lines write depth (see writesDepthOn); the visible edges of a translucent body do. */
  setWritesDepth(on: boolean): void {
    if (on === this.writesDepthOn) return;
    this.writesDepthOn = on;
    for (const e of this.materials) {
      e.material.depthWrite = on;
      e.material.needsUpdate = true;
    }
  }

  get dashed(): boolean {
    return (this.style?.dash.length ?? 0) >= 2 && this.hasDistances;
  }

  /** Pixels per mm at the layer's distance from the camera; keeps dashes the same length on the screen at any zoom. */
  updateDashScale(pxPerMm: number): void {
    for (const e of this.materials) if (e.dashed) e.material.scale = pxPerMm;
  }

  set visible(v: boolean) {
    this.shown = v;
    this.group.visible = v && this.hasContent;
  }

  /**
   * Frees what the layer has on the graphics card, for a layer that is not drawn for a while. It is uploaded again when it is next drawn. The buffers may be
   * shared: the caller sees to it that no other layer draws them now.
   */
  free(): void {
    for (const mesh of this.meshes) mesh.dispatchEvent({ type: "dispose" } as unknown as { type: "added" });
    this.buffers.geometry.dispose();
  }

  private disposeMeshes(): void {
    for (const mesh of this.meshes) this.group.remove(mesh);
    for (const e of this.materials) e.material.dispose();
    this.meshes = [];
    this.materials = [];
  }

  dispose(): void {
    this.disposeMeshes();
    letGo(this.buffers);
  }
}

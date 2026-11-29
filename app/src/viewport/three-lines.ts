// Pixel-width lines with dash patterns on three.js's fat-line approach (Line2NodeMaterial, instanced screen-space quads),
// which runs on the WebGPU backend and on the WebGL2 fallback alike. One LineLayer is one set of segments drawn in one
// style; a dash pattern with several dashes is drawn as several passes of the same segments (see dashPasses).
//
// Dash lengths are in screen pixels: the dash phase is the length along the line (mm) times the pixels per mm at the
// layer's distance from the camera, which the viewport updates before every frame (updateDashScale).
//
// A silhouette layer carries, per segment, the normals of the two triangles beside it (silhouette.ts) and decides in the vertex
// shader whether the segment is on the outline from where the camera is now: segments that are not collapse to a point and
// draw nothing. So the outline follows the camera without any upload.
import * as THREE from "three/webgpu";
import { attribute, cameraProjectionMatrix, float, modelViewMatrix, positionLocal, select, step, vec3, vec4 } from "three/tsl";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineSegments2 } from "three/addons/lines/webgpu/LineSegments2.js";
import { rebase } from "./render-origin.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { dashPasses, type LineStyle } from "./style.ts";

export interface LayerGeometry {
  /** x0 y0 z0 x1 y1 z1 per segment. */
  positions: Float32Array;
  /** Dash phase at the start and end of each segment, mm. Without it, dashes cannot be drawn. */
  distanceStart?: Float32Array;
  distanceEnd?: Float32Array;
  /** r g b r g b per segment (linear colour at both ends); the material colour is then white. */
  colors?: Float32Array;
  /** Silhouette candidates: the unit normals of the two triangles beside each segment, xyz per segment each. */
  normalsA?: Float32Array;
  normalsB?: Float32Array;
  /**
   * The opacity (0..1) of each segment, multiplied with the layer's opacity: a line that fades out along its length is one layer
   * of short segments, each with its own opacity, drawn in one call. Such a layer is always blended.
   */
  opacities?: Float32Array;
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
  /** The segments are silhouette candidates (LayerGeometry.normalsA/B): only those on the outline for the current camera are drawn. */
  silhouette?: boolean;
  /** Drawn in this depth slot (depth.ts), behind the bodies: a face or an edge of a body lying on these lines covers them. */
  depthSlot?: number;
}

/**
 * The vertex position of a silhouette candidate: where the fat-line material put it when the segment is on the outline, otherwise its
 * start point (every vertex of the segment's quad lands there, so it covers no pixel). The test is the one of isSilhouetteEdge in
 * silhouette.ts, in view space: the eye is the origin there (perspective) or the view looks along -z (orthographic).
 */
function silhouettePosition(): THREE.Node<"vec3"> {
  const start = attribute<"vec3">("instanceStart", "vec3");
  const startView = modelViewMatrix.mul(vec4(start, 1)).xyz;
  // The projection is perspective when its third column has -1 in the w row (the check three.js's own line material makes).
  const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(j: number): THREE.Node<"float"> } };
  const perspective = projection.element(2).element(3).equal(-1);
  const toEye = select(perspective, startView.negate(), vec3(0, 0, 1));
  const facing = (name: string) => step(float(0), modelViewMatrix.mul(vec4(attribute<"vec3">(name, "vec3"), 0)).xyz.dot(toEye));
  const outline = facing("instanceNormalA").notEqual(facing("instanceNormalB"));
  return select(outline, positionLocal, start);
}

/** Builds the segment geometry of a layer; `positions` replaces g.positions (the segments relative to the layer's anchor). */
export function buildLineGeometry(g: LayerGeometry, positions: Float32Array = g.positions): LineSegmentsGeometry {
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
  if (g.opacities) {
    // One value per segment, the same at both ends (the fragment shader reads it as a flat varying).
    geometry.setAttribute("instanceOpacity", new THREE.InstancedBufferAttribute(g.opacities, 1));
  }
  if (g.normalsA && g.normalsB) {
    const n = g.positions.length / 6;
    const interleaved = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      interleaved.set(g.normalsA.subarray(i * 3, i * 3 + 3), i * 6);
      interleaved.set(g.normalsB.subarray(i * 3, i * 3 + 3), i * 6 + 3);
    }
    const buffer = new THREE.InstancedInterleavedBuffer(interleaved, 6, 1);
    geometry.setAttribute("instanceNormalA", new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute("instanceNormalB", new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  }
  return geometry;
}

const EMPTY_POSITIONS = new Float32Array(6);

/**
 * One set of segments in one style. The segments are given in world mm; far from the origin they are stored relative to an anchor
 * near them that becomes the group's position (render-origin.ts), so the 3D view can draw them camera-relative without jitter.
 */
export class LineLayer {
  readonly group = new THREE.Group();
  /** Where the layer is in the world (the middle of its segments), for the dash scale (distance from the camera). */
  readonly center = new THREE.Vector3();
  private geometry: LineSegmentsGeometry;
  /** False for a layer that draws the geometry of another one (sharing): it must not free it. */
  private ownsGeometry = true;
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
    this.geometry = this.hasContent ? this.buildAnchored(geometry) : buildLineGeometry({ positions: EMPTY_POSITIONS });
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
   * outline): one set of buffers on the GPU for both. The source owns the segments; this layer never changes or frees them, and the
   * source must not replace them while this layer lives.
   */
  static sharing(source: LineLayer, options: LayerOptions): LineLayer {
    const layer = new LineLayer({ positions: new Float32Array(0) }, options);
    layer.geometry.dispose();
    layer.geometry = source.geometry;
    layer.ownsGeometry = false;
    layer.hasContent = source.hasContent;
    layer.hasColors = source.hasColors;
    layer.hasDistances = source.hasDistances;
    layer.hasOpacities = source.hasOpacities;
    layer.segmentCount = source.segmentCount;
    layer.center.copy(source.center);
    layer.group.position.copy(source.group.position);
    layer.group.visible = layer.hasContent;
    return layer;
  }

  /** The segment geometry relative to the anchor of the segments; sets the group's position to the anchor and the world centre. */
  private buildAnchored(g: LayerGeometry): LineSegmentsGeometry {
    const r = rebase(g.positions);
    this.group.position.set(r.anchor[0], r.anchor[1], r.anchor[2]);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const p = r.positions;
    for (let i = 0; i + 2 < p.length; i += 3) box.expandByPoint(v.set(p[i]!, p[i + 1]!, p[i + 2]));
    box.getCenter(this.center).add(this.group.position);
    return buildLineGeometry(g, p);
  }

  /**
   * Replaces the segments in place: the materials stay, so nothing is recompiled. For content that changes often (a sketch
   * that is dragged, a highlight that follows the pointer). The layer keeps its kind of data (colours, distances).
   */
  replaceGeometry(geometry: LayerGeometry): void {
    if (!this.ownsGeometry) throw new Error("A line layer that shares the segments of another one cannot replace them.");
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
    this.geometry.dispose();
    this.geometry = next;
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
        if (this.options.silhouette) material.positionNode = silhouettePosition();
        if (this.hasOpacities) material.opacityNode = attribute<"float">("instanceOpacity", "float");
        if (this.options.depthSlot !== undefined) setDepthSlot(material, this.options.depthSlot, this.reversedDepth);
        entry = { material, dashed: dashedNow };
        this.materials.push(entry);
        const mesh = new LineSegments2(this.geometry, material);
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
   * New opacities for the segments the layer has (the same count; the segments stay where they are). For a layer made with
   * LayerGeometry.opacities.
   */
  setSegmentOpacities(opacities: Float32Array): void {
    const attribute = this.geometry.getAttribute("instanceOpacity");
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
   * New dash phases for the segments the layer has (the same count; the segments stay where they are): for an outline whose phase
   * depends on the view (SilhouetteDashPhases). A layer that shares these segments draws them with the new phases too. Does nothing
   * for a layer made without phases.
   */
  setDashDistances(distanceStart: Float32Array, distanceEnd: Float32Array): void {
    const attribute = this.geometry.getAttribute("instanceDistanceStart") as THREE.InterleavedBufferAttribute | undefined;
    if (!attribute || !this.hasDistances) return;
    const data = attribute.data;
    const target = data.array as Float32Array;
    const n = Math.min(distanceStart.length, distanceEnd.length, target.length / 2);
    for (let i = 0; i < n; i++) {
      target[i * 2] = distanceStart[i]!;
      target[i * 2 + 1] = distanceEnd[i]!;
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

  private disposeMeshes(): void {
    for (const mesh of this.meshes) this.group.remove(mesh);
    for (const e of this.materials) e.material.dispose();
    this.meshes = [];
    this.materials = [];
  }

  dispose(): void {
    this.disposeMeshes();
    if (this.ownsGeometry) this.geometry.dispose();
  }
}

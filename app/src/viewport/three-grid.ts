// The ground grid. The grid is one large quad in the grid plane (the XY plane, or the sketch plane while a
// sketch is shown) whose fragment shader draws the lines analytically: anti-aliased lines of a fixed width in pixels, a fine
// up to five nested levels of lines (every line of a coarser level is also a line of the finer ones). There is no lattice of line geometry, so the grid has no edge and nothing is rebuilt while the zoom changes: the spacing,
// opacity and look of each level are uniforms that follow the zoom continuously (see gridLevels), so zooming in subdivides the cells
// without a switch. Lines of a level also fade out where they would be closer than a few pixels (far away, at grazing angles) and the
// whole grid fades out at the quad's far end, so no moire and no edge show.
// The lines are anti-aliased from their distance in device pixels (per axis, from the camera, not from screen derivatives) and are
// blended with the colour factors only: the canvas alpha must stay 1 (see the blend setup below), or thin lines break into dots.
// In the rest image (accumulation.ts) every frame is shifted by a fraction of a pixel; the shader undoes the shift for its lines
// (setJitter, planeShift in grid-math.ts), so they look the same at rest as while moving.
// Depth: the ground grid lies behind every body face; the grid of a sketch plane lies in front of the faces that lie in that plane (a
// sketch on a body face) and still behind anything in front of the plane (depth.ts, gridDepthState).
// The origin axes are not drawn here any more (three-axes.ts). The grid is display only: it never snaps or catches anything.
import * as THREE from "three/webgpu";
import { abs, clamp, dot, float, floor, length, max, mix, positionLocal, positionWorld, select, smoothstep, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { Lens, ViewState } from "./camera.ts";
import { gridDepthState } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { DENSE_FULL_PX, DENSE_NONE_PX, gridCamera, gridLayout, MAX_GRID_LEVELS, REACH_FADE_START, type GridLayout } from "./grid-math.ts";
import type { Vec3 } from "./math.ts";
import type { Frame3 } from "./sketch/frame.ts";
import type { ViewportStyle } from "./style.ts";

/** Smallest pixel footprint the shader divides by (a plane seen exactly edge-on has none). */
const EPS = 1e-9;

type Num = THREE.Node<"float">;
type Color3 = THREE.Node<"vec3">;

const scratch = new THREE.Color();
/** A CSS colour as linear RGB in a vector (the working colour space; the renderer converts on output). */
function setRgb(target: THREE.Vector3, css: string): void {
  scratch.set(css);
  target.set(scratch.r, scratch.g, scratch.b);
}

export class GridView {
  readonly group = new THREE.Group();
  /** Holds the grid quad: it lies in the XY plane, or in the sketch plane while a sketch is shown (setFrame). */
  private readonly gridGroup = new THREE.Group();
  private readonly quad: THREE.Mesh;
  /**
   * The grid's material in its two depth places (applyDepth): `behind` for the ground grid, `front` for the grid of a sketch plane.
   * Two materials share one shader graph because the polygon offset is part of the pipeline; switching needs no rebuild.
   */
  private readonly behind = new THREE.NodeMaterial();
  private readonly front = new THREE.NodeMaterial();
  private reversed = true;
  private styled: ViewportStyle | null = null;
  private frame: Frame3 | null = null;
  /** The layout of the frame being drawn (layoutFor), so the depth range and the uniforms use the same one. */
  private layout: GridLayout | null = null;
  /** Distance from the eye (in orthographic: from the middle of the view) out to which the grid is drawn, for the depth range. */
  reach = 0;
  /** The quad's middle in the world (for the depth range of the orthographic camera). */
  centerWorld: readonly [number, number, number] = [0, 0, 0];
  gridVisible = true;

  private readonly u = {
    half: uniform(1),
    center: uniform(new THREE.Vector2(0, 0)),
    reach: uniform(1),
    eye: uniform(new THREE.Vector3()),
    forward: uniform(new THREE.Vector3(0, 0, -1)),
    stepX: uniform(new THREE.Vector3(1, 0, 0)),
    stepY: uniform(new THREE.Vector3(0, 1, 0)),
    /** 1 in the orthographic projection: the footprint of a pixel is then orthoPerPixel everywhere. */
    ortho: uniform(0),
    orthoPerPixel: uniform(new THREE.Vector2(1, 1)),
    /** Orthographic: the move of the hit on the plane (mm) for one device pixel to the right and one upward (GridCamera.orthoMove). */
    orthoMoveX: uniform(new THREE.Vector2(0, 0)),
    orthoMoveY: uniform(new THREE.Vector2(0, 0)),
    /** The sub-pixel shift of the current rest frame (device pixels, x right, y up; 0 otherwise), undone for the lines (planeShift). */
    jitter: uniform(new THREE.Vector2(0, 0)),
    /** The world point the far fade is measured from (the eye; in orthographic the middle of the view on the plane). */
    fadeFrom: uniform(new THREE.Vector3()),
    /** The levels of lines: spacing (mm), opacity and look (0 = fine line, 1 = coarse line), finest first. */
    levels: Array.from({ length: MAX_GRID_LEVELS }, () => ({ spacing: uniform(1), opacity: uniform(0), major: uniform(0), coarser: uniform(0) })),
    gridOn: uniform(1),
    minorColor: uniform(new THREE.Vector3()),
    majorColor: uniform(new THREE.Vector3()),
    minorWidth: uniform(1),
    majorWidth: uniform(1),
  };

  constructor() {
    const u = this.u;
    // Plane coordinates relative to the quad's middle (mm) and what one pixel is worth along each of them (mm per device
    // pixel). The footprint is worked out from the camera, not from screen-space derivatives: those are one value per
    // 2 x 2 pixels and make thin lines break up near the horizon. The same formula is pixelFootprint in grid-math.ts.
    const fragment = positionLocal.xy.mul(u.half);
    const q = vec3(fragment.x.sub(u.eye.x), fragment.y.sub(u.eye.y), u.eye.z.negate());
    const qn = select(q.z.lessThan(0), float(-1), float(1)).mul(max(abs(q.z), 1e-6));
    const depth = dot(q, u.forward);
    const along = (step: Color3) => step.sub(q.mul(step.z.div(qn))).mul(depth);
    const moveX = along(u.stepX);
    const moveY = along(u.stepY);
    const perspectivePerPixel = vec2(max(length(vec2(moveX.x, moveY.x)), EPS), max(length(vec2(moveX.y, moveY.y)), EPS));
    // Orthographic: parallel rays, so one pixel covers the same on the whole plane (gridCamera works it out on the CPU).
    const perPixel = select(u.ortho.greaterThan(0.5), max(u.orthoPerPixel, vec2(EPS, EPS)), perspectivePerPixel);
    // During a rest frame the picture is shifted by a fraction of a pixel; the lines are drawn where the unshifted picture has them
    // (planeShift in grid-math.ts), so the rest image keeps their analytic anti-aliasing instead of blurring it. Only bodies in front
    // of the grid still cut it with their shifted, smoothed edges.
    const shiftOrtho = u.orthoMoveX.mul(u.jitter.x).add(u.orthoMoveY.mul(u.jitter.y));
    const shiftPerspective = moveX.xy.mul(u.jitter.x).add(moveY.xy.mul(u.jitter.y));
    const local = fragment.add(select(u.ortho.greaterThan(0.5), shiftOrtho, shiftPerspective));

    // Share of a pixel that a line of `width` px covers when its centre is `distancePx` away (lineCoverage in grid-math.ts). A line
    // thinner than one pixel is drawn one pixel wide and paler by the same ratio: that keeps it unbroken instead of dashed.
    const coverage = (distancePx: Num, width: Num) => {
      const drawn = max(width, 1);
      return clamp(drawn.mul(0.5).add(0.5).sub(distancePx), 0, 1).mul(width.div(drawn));
    };
    // 1 for lines that are far apart on the screen, 0 for lines that would only flicker.
    const dense = (spacingPx: Num) => smoothstep(DENSE_NONE_PX, DENSE_FULL_PX, spacingPx);
    // One level of the lattice: lines at every multiple of `spacing`. The centre is a multiple of the coarsest spacing, so the
    // pattern relative to it is the pattern in the plane.
    // Every `coarser`-th line (when it is not 0) belongs to the next coarser level, which draws it: this level leaves it out.
    const level = (spacing: Num, width: Num, coarser: Num) => {
      const across = (v: Num, pp: Num) => {
        const cells = v.div(spacing);
        const nearest = floor(cells.add(0.5));
        const offset = abs(cells.sub(nearest)).mul(spacing);
        const ratio = max(coarser, 1);
        const every = nearest.div(ratio);
        const isCoarserLine = select(coarser.greaterThan(0.5), select(abs(every.sub(floor(every.add(0.5)))).lessThan(0.01), float(1), float(0)), float(0));
        return coverage(offset.div(pp), width).mul(dense(spacing.div(pp))).mul(float(1).sub(isCoarserLine));
      };
      return max(across(local.x, perPixel.x), across(local.y, perPixel.y));
    };
    // positionWorld is relative to the render origin (the eye, camera-relative rendering), and so is fadeFrom.
    const eyeDistance = length(positionWorld.sub(u.fadeFrom));
    const farFade = float(1).sub(smoothstep(u.reach.mul(REACH_FADE_START), u.reach, eyeDistance));

    // Finest level first, so the coarser lines lie over the finer ones. Each level looks like a fine line, a coarse line or
    // something in between, by its place on the way from one to the other.
    const layers: { color: Color3; alpha: Num }[] = [
      ...u.levels.map((lv) => ({
        color: mix(u.minorColor, u.majorColor, lv.major) as Color3,
        alpha: level(lv.spacing, mix(u.minorWidth, u.majorWidth, lv.major), lv.coarser).mul(lv.opacity).mul(u.gridOn),
      })),
    ];
    // Lay the levels over each other, then take the fade towards the far end.
    let colour: Color3 = vec3(0, 0, 0);
    let alpha: Num = float(0);
    for (const layer of layers) {
      colour = layer.color.mul(layer.alpha).add(colour.mul(float(1).sub(layer.alpha)));
      alpha = layer.alpha.add(alpha.mul(float(1).sub(layer.alpha)));
    }
    const fragmentNode = vec4(colour.div(max(alpha, 1e-5)), alpha.mul(farFade));
    for (const m of [this.behind, this.front]) {
      m.fragmentNode = fragmentNode;
      this.configure(m);
    }
    this.applyDepth();

    const geometry = new THREE.PlaneGeometry(2, 2);
    this.quad = new THREE.Mesh(geometry, this.behind);
    this.quad.renderOrder = 10;
    this.quad.frustumCulled = false;
    this.gridGroup.matrixAutoUpdate = false;
    this.gridGroup.add(this.quad);
    this.group.add(this.gridGroup);
  }

  /** The blending state both materials share. */
  private configure(m: THREE.NodeMaterial): void {
    m.side = THREE.DoubleSide;
    m.depthWrite = false;
    // Blended over what is drawn already, but kept in the opaque pass: that way it is drawn in order with the line layers (the
    // sketch lines, which come later, must lie over it) and not after all of them.
    m.transparent = false;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    // The alpha channel is left as it is. Without this the colour factors are used for it too, the frame's alpha drops to
    // 1 - a + a * a under every line pixel, and the browser composites the canvas over the page behind it: the lines come out
    // much paler than their coverage (about coverage cubed) and the soft edge of a thin line all but vanishes, so it breaks into dots.
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
  }

  /**
   * The depth place of both materials (depth.ts, gridDepthState). The ground grid lies behind every body face: a face lying in the XY
   * plane covers it instead of mixing with it. The grid of a sketch plane lies in front of the faces that lie in that plane (a sketch
   * on a body face), in the slot of the sketch lines; bodies in front of the plane still cover it, as before.
   */
  private applyDepth(): void {
    for (const [m, inSketchPlane] of [[this.behind, false], [this.front, true]] as const) {
      const d = gridDepthState(inSketchPlane);
      m.polygonOffset = true;
      m.polygonOffsetFactor = d.offsetFactor;
      m.polygonOffsetUnits = d.offsetUnits;
      setDepthSlot(m, d.slot, this.reversed);
    }
  }

  /** Which depth buffer the renderer has (the grid's depth slots are pushed the way that buffer needs, depth.ts). */
  setReversedDepth(reversed: boolean): void {
    this.reversed = reversed;
    this.applyDepth();
  }

  /** Puts the grid into a plane (the sketch plane); null puts it back into the XY plane. The world axes are then left to the sketch layer. */
  setFrame(frame: Frame3 | null): void {
    this.frame = frame;
    // A sketch plane may hold a body face (sketch on a face): its grid is drawn in front of the faces lying in the plane.
    this.quad.material = frame ? this.front : this.behind;
    const m = this.gridGroup.matrix;
    if (frame) {
      m.set(
        frame.u[0], frame.v[0], frame.normal[0], frame.origin[0],
        frame.u[1], frame.v[1], frame.normal[1], frame.origin[1],
        frame.u[2], frame.v[2], frame.normal[2], frame.origin[2],
        0, 0, 0, 1,
      );
    } else {
      m.identity();
    }
    this.gridGroup.matrixWorldNeedsUpdate = true;
  }

  /** The unit normal of the grid plane (+Z, or the sketch plane's normal). */
  get normal(): readonly [number, number, number] {
    return this.frame ? this.frame.normal : [0, 0, 1];
  }

  /** True while a sketch plane is shown: the grid lies in the sketch plane then, and the origin's own planes and axes are not drawn. */
  get inSketchPlane(): boolean {
    return this.frame !== null;
  }

  /** Works out the layout for this view (spacing, place, reach); the reach and the centre are read for the depth range before update. */
  layoutFor(view: ViewState, lens: Lens): void {
    this.layout = gridLayout(view, lens, this.frame);
    this.reach = this.layout.reach;
    this.centerWorld = this.layout.centerWorld;
  }

  /**
   * Sets what depends on the view: spacing, the quad's place and size, the axes. Cheap: only uniforms and a transform change.
   * `origin` is the render origin (the eye) the world is drawn relative to.
   */
  update(view: ViewState, lens: Lens, style: ViewportStyle, pixelRatio: number, origin: Vec3 = [0, 0, 0]): void {
    const shown = this.gridVisible;
    this.group.visible = shown;
    // The reach also sets the far plane of the camera: it is kept while the grid is hidden, so that switching the grid on and off does
    // not change the depth range (and with it the depth precision of everything else that is drawn).
    const layout = this.layout ?? gridLayout(view, lens, this.frame);
    this.layout = null;
    this.reach = layout.reach;
    this.centerWorld = layout.centerWorld;
    if (!shown) return;

    const u = this.u;
    u.half.value = layout.half;
    u.center.value.set(layout.centerU, layout.centerV);
    // Levels the zoom does not need are switched off (opacity 0); their spacing stays a valid number.
    u.levels.forEach((lv, i) => {
      const level = layout.levels[i];
      lv.spacing.value = level ? level.spacing : layout.snap;
      lv.opacity.value = level ? level.opacity : 0;
      lv.major.value = level ? level.major : 1;
      lv.coarser.value = level ? level.coarser : 0;
    });
    u.reach.value = layout.reach;
    const camera = gridCamera(view, lens, this.frame, layout, pixelRatio);
    u.eye.value.set(...camera.eye);
    u.forward.value.set(...camera.forward);
    u.stepX.value.set(...camera.stepX);
    u.stepY.value.set(...camera.stepY);
    u.ortho.value = camera.orthoFootprint ? 1 : 0;
    if (camera.orthoFootprint) u.orthoPerPixel.value.set(camera.orthoFootprint[0], camera.orthoFootprint[1]);
    if (camera.orthoMove) {
      u.orthoMoveX.value.set(camera.orthoMove[0][0], camera.orthoMove[0][1]);
      u.orthoMoveY.value.set(camera.orthoMove[1][0], camera.orthoMove[1][1]);
    }
    u.fadeFrom.value.set(layout.fadeFrom[0] - origin[0], layout.fadeFrom[1] - origin[1], layout.fadeFrom[2] - origin[2]);
    u.gridOn.value = this.gridVisible ? 1 : 0;
    this.quad.position.set(layout.centerU, layout.centerV, 0);
    this.quad.scale.set(layout.half, layout.half, 1);
    // The geometry is a square of side 2: the vertex positions the shader reads are -1..1 and it scales them by `half`.
    if (style !== this.styled) {
      this.styled = style;
      this.applyStyle(style);
    }
  }

  /** The sub-pixel shift of the frame about to be drawn (device pixels, x right, y up; [0, 0] outside the rest image). */
  setJitter(jitterPx: readonly [number, number]): void {
    this.u.jitter.value.set(jitterPx[0], jitterPx[1]);
  }

  /** Colours and widths into the uniforms. */
  private applyStyle(style: ViewportStyle): void {
    const l = style.lines;
    const u = this.u;
    setRgb(u.minorColor.value, l.gridMinor.color);
    setRgb(u.majorColor.value, l.gridMajor.color);
    u.minorWidth.value = l.gridMinor.width;
    u.majorWidth.value = l.gridMajor.width;
  }

  /** Forces the style to be applied again at the next update (after a style change). */
  invalidate(): void {
    this.styled = null;
  }

  dispose(): void {
    this.quad.geometry.dispose();
    this.behind.dispose();
    this.front.dispose();
  }
}

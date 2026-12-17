// Depth precision of the 3D view and the rules that keep coplanar things from flickering (z-fighting). Pure, tested in Node.
//
// The view uses a reversed depth buffer (three.js `reversedDepthBuffer`, Renderer.js:136): far is 0, near is 1, stored as a
// 32-bit float. The float's exponent then follows the perspective's 1/z, so the precision is about the same share of the distance
// everywhere between near and far, instead of almost all of it being spent just behind the near plane as with a 24-bit integer
// buffer. A logarithmic depth buffer is not used: it writes the depth in the fragment shader, which turns off the early depth test
// and replaces the polygon offset of the rasteriser, and the offset is what keeps edges in front of their faces (see below).
//
// What lies exactly in one plane cannot be told apart by depth at all, whatever the buffer. That is settled by fixed rules:
// - Faces of bodies are pushed back by a slope-scaled polygon offset, so edge, outline and sketch lines lying on them win.
// - Each body gets its own depth slot (bodyDepthSlot), one per body in the order of the list, and is pushed back by its slot in the
//   vertex shader (depthBias), so of two bodies with coplanar faces always the same one is in front on every pixel and from every
//   angle: no pattern that changes while the camera moves. This is not done with the constant part of the polygon offset: with a
//   float depth buffer its unit is the last bit of the largest depth of each triangle (WebGPU spec, depth bias; OpenGL 4.6 § 14.6.5),
//   so two coplanar triangles of different size get different offsets and split a shared face along a diagonal (seen in the
//   coplanar e2e test). Scaling the clip depth by 1 - slot * DEPTH_SLOT_STEP moves every depth by the same share of itself, and a
//   float holds that share to the same few bits at every distance.
// - The grid and the ground lie in the slot behind every body, so a face lying in the grid plane covers the grid instead of mixing
//   with it.
// - Sketch lines, profile fills and a command preview are pulled forward (their own polygon offsets) and keep slot 0.

/** Slope factor of the face offset: scales with how steeply the face is seen, so grazing faces get pushed back as much as needed. */
export const FACE_OFFSET_FACTOR = 1;
/** Constant part of the face offset (depth-buffer steps), the same for every body: edges lying on a face stay in front of it. */
export const FACE_OFFSET_UNITS = 1;
/** Bodies beyond this many reuse the slots from the start (two of them coplanar could then flicker; never seen in practice). */
export const BODY_DEPTH_SLOTS = 32;
/** The slot of the grid and the ground: behind every body. */
export const GRID_DEPTH_SLOT = BODY_DEPTH_SLOTS + 2;
/**
 * The grid of a sketch plane lies in the slot in front of every body (slot 0, the slot of the sketch lines), with a small slope
 * and constant offset towards the eye: a body face lying in the sketch plane (a sketch on a face) then never covers it, and the
 * margin to that face is the face's own slot (at least one DEPTH_SLOT_STEP, 32 bits of a float32; the same on every pixel, so
 * nothing flickers while the camera moves or in the rest image). It is half the pull of the sketch lines (-2) on purpose: a face
 * in front of the plane by more than the slot margin still hides the grid, and the slope part stays small there.
 */
export const SKETCH_GRID_DEPTH_SLOT = 0;
export const SKETCH_GRID_OFFSET_FACTOR = -1;
export const SKETCH_GRID_OFFSET_UNITS = -1;

/** How the grid is placed in depth. */
export interface GridDepthState {
  slot: number;
  offsetFactor: number;
  offsetUnits: number;
}

/**
 * The depth placement of the grid: in a sketch plane in front of the bodies (see above), otherwise (the ground grid in the XY plane)
 * behind every body, so a face lying in the ground plane covers the grid instead of mixing with it.
 */
export function gridDepthState(inSketchPlane: boolean): GridDepthState {
  return inSketchPlane
    ? { slot: SKETCH_GRID_DEPTH_SLOT, offsetFactor: SKETCH_GRID_OFFSET_FACTOR, offsetUnits: SKETCH_GRID_OFFSET_UNITS }
    : { slot: GRID_DEPTH_SLOT, offsetFactor: FACE_OFFSET_FACTOR, offsetUnits: FACE_OFFSET_UNITS };
}

/**
 * The share of its depth by which a face of the body in `slot` must lie in front of the sketch grid to hide it: what the slot pushes
 * the face back. Smaller gaps leave the grid in front (0.012 mm at 100 mm for the last of the 32 slots).
 */
export function gridHiddenGapShare(slot: number): number {
  return Math.max(0, Math.floor(slot)) * DEPTH_SLOT_STEP;
}

/**
 * The slot of the origin axes (three-axes.ts): far behind every body, so that a face or an edge of a body lying on an axis covers it
 * (content is in front). A fat line is a quad that faces the screen, and its sides lie off the plane it is drawn in; where that plane is
 * seen at a slant they are behind or in front of a coplanar face by up to half the line width times the tangent of the viewing angle
 * (worked out, not measured: 0.35 mm for a 2.4 px line at 260 mm distance and 60 degrees, a third of a percent of the depth; a percent at
 * 80 degrees), far more than
 * the few slots that keep two bodies apart. 2600 slots push the lines back by 2600 * DEPTH_SLOT_STEP = 1 % of their depth with a reversed
 * float buffer. A body in front of an axis by less than that also hides it, which is what "content is in front" means.
 */
export const AXIS_DEPTH_SLOT = 2600;
/**
 * The slot of the 3D curves (three-curves.ts): the mirror of the axes, pulled TOWARDS the eye by the same 1 % of their depth. A 3D curve
 * lies on the faces it was made from (an intersection, a projection, an edge chain), often in the corner where one face rises from another,
 * and a fat line's quad reaches off its curve by up to that share (see AXIS_DEPTH_SLOT): without the pull the face rising from the curve
 * covers half the line's width. The price is the same as for the axes, the other way round: a face in front of a curve by less than 1 % of
 * the depth does not hide it. A negative slot pulls; every other slot is zero or more.
 */
export const CURVE_DEPTH_SLOT = -2600;
/**
 * Share of its own depth by which each slot pushes a reversed float depth back: 2^-18, 32 times the last bit of a float32 (2^-23).
 * Measured 2026-11-28 in the program (coplanar e2e test, WebGPU and WebGL 2 on an NVIDIA GPU): two triangulations of one plane,
 * seen at a slant, differed by more than 8 and less than 16 of those bits (rasteriser interpolation and the slope part of the
 * face offset); 2^-18 keeps twice that margin. The last slot moves a depth by 34 * 2^-18 = 1.3e-4 of the distance: 0.013 mm at
 * 100 mm, 1.3 mm at 10 m; only things that much apart can be drawn in the wrong order.
 */
export const DEPTH_SLOT_STEP = 2 ** -18;
/**
 * The same for a 24-bit integer buffer (WebGL 2 without clip control), as a shift of the clip depth in units of w: 2^-21 is four
 * steps of the buffer (window depth = (ndc + 1) / 2, one step 2^-24), the same at every distance because the buffer is linear in ndc.
 */
export const DEPTH_SLOT_STEP_INTEGER = 2 ** -21;

/**
 * How far the depth of an outline ribbon (silhouette.ts, outlineRibbonDepth) may move on its inner side towards the eye and on its
 * outer side away from it. Inside the outline a curved surface comes towards the eye, so its own faces beside the line would hide the
 * inner half of it where they are seen at a slant; the ribbon is therefore tilted to follow the triangle that faces the eye. The pull is
 * limited to what the surface gains over the half line width: sqrt(2 r x) for a surface of radius r over the distance x, plus a share of
 * one triangle's height h, because the triangles seen almost edge-on gain up to h within a fraction of a pixel (worked out for a
 * polygon inscribed in a circle, every position of the outline on it: the largest gain is sqrt(2 r x) + h / 2, and a triangle height
 * of h = r * delta for the angle delta between two triangles). It is also limited to OUTLINE_PULL_SHARE of the distance, and the push to
 * OUTLINE_PUSH_SHARE of it, so that a body just behind the outline hardly hides the outer half. A body that covers the outline by less
 * than the pull lets the inner edge of the line show through (half its width, or all of it where the triangle is seen nearly edge-on).
 */
export const OUTLINE_PULL_FACET = 0.75;
export const OUTLINE_PULL_SHARE = 2 ** -3;
export const OUTLINE_PUSH_SHARE = 2 ** -9;

/** The depth slot of the body at this place in the list (0 = first): 1 .. BODY_DEPTH_SLOTS. */
export function bodyDepthSlot(index: number): number {
  return (((Math.floor(index) % BODY_DEPTH_SLOTS) + BODY_DEPTH_SLOTS) % BODY_DEPTH_SLOTS) + 1;
}

/** The clip depth is drawn as z * scale + w * add. */
export interface DepthBias {
  scale: number;
  add: number;
}

/**
 * How far a slot pushes back what is drawn in it. Reversed float buffer (near 1, far 0): the depth is scaled down by its slot's
 * share, the same relative step at every distance. Integer buffer (near -1, far 1 in ndc): the depth is shifted towards far by a
 * fixed number of steps. Both scales are exact float32 numbers. A negative slot (CURVE_DEPTH_SLOT) pulls towards the eye the same way.
 */
export function depthBias(slot: number, reversed: boolean): DepthBias {
  const n = Math.floor(slot);
  return reversed ? { scale: 1 - n * DEPTH_SLOT_STEP, add: 0 } : { scale: 1, add: n * DEPTH_SLOT_STEP_INTEGER };
}

/** The window depth (reversed: 1 near, 0 far; otherwise 0 near, 1 far) of a clip-space point drawn in a slot, in float32 like a GPU. */
export function biasedDepth(clipZ: number, clipW: number, slot: number, reversed: boolean): number {
  const b = depthBias(slot, reversed);
  const f = Math.fround;
  const z = f(f(f(clipZ) * f(b.scale)) + f(f(clipW) * f(b.add)));
  return reversed ? f(z / f(clipW)) : f((f(z / f(clipW)) + 1) / 2);
}

export interface DepthRangeInput {
  /** The camera's distance to its target, mm. */
  viewDistance: number;
  /** Distance from the eye to the farthest point that is drawn (content and ground plane), mm; 0 when there is none. */
  contentFar: number;
  /** Distance out to which the grid is drawn, mm (0 = no grid). */
  gridReach: number;
  /** True when the depth buffer is reversed float (WebGPU, and WebGL 2 with EXT_clip_control). */
  reversed: boolean;
}

/**
 * Near and far plane of the perspective camera. The far plane lies just beyond everything that is drawn. The near plane is a share
 * of the zoom distance: with a reversed float buffer the share can be small (a close look into a bore does not cut it open) because
 * the precision no longer depends on far / near; with a 24-bit buffer (a WebGL 2 fallback without clip control) far / near is kept at
 * most NEAR_RATIO_INTEGER as before.
 */
export function perspectiveDepthRange(i: DepthRangeInput): { near: number; far: number } {
  const far = Math.max(i.viewDistance * 4, i.contentFar * 1.2, i.gridReach * 1.05);
  if (i.reversed) return { near: Math.max(i.viewDistance * NEAR_SHARE_REVERSED, 1e-4), far };
  return { near: Math.min(i.viewDistance * 0.05, Math.max(far / NEAR_RATIO_INTEGER, 1e-3)), far };
}

/** Near plane as a share of the zoom distance with a reversed float buffer. */
export const NEAR_SHARE_REVERSED = 1e-3;
/** Largest far / near of a 24-bit integer buffer (the value the view used before the reversed buffer). */
export const NEAR_RATIO_INTEGER = 40_000;

/**
 * The smallest depth difference (mm) the buffer can tell apart at view depth z: for a reversed float32 buffer about z * 2^-23
 * (relative, the float's mantissa), for a 24-bit integer buffer z^2 / (near * 2^24). Used to explain the choice; the renderer does
 * not need it.
 */
export function depthResolution(z: number, near: number, reversed: boolean): number {
  return reversed ? z * 2 ** -23 : (z * z) / (near * 2 ** 24);
}

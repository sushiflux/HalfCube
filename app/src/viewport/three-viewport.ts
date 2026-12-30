// The Viewport on three.js's WebGPURenderer: WebGPU when the renderer offers it, otherwise its WebGL2 backend, MSAA 4x.
// Renders on demand: a frame is drawn only when something changed or moves, never in
// an idle loop. All colours, weights, dashes, opacities and light strengths come from the ViewportStyle.
//
// Camera-relative rendering (render-origin.ts): everything in the world hangs under one group that is shifted by minus the eye
// before every frame, so the camera always sits at the origin and float32 on the GPU only ever sees coordinates relative to the
// eye. Buffers far from the world origin are stored relative to an anchor near their geometry. Picking stays in world coordinates.
// Depth: a reversed float depth buffer and fixed offset rules against z-fighting (depth.ts).
// Rest image, ambient occlusion and reflections (graphics options): while one of them is on, frames go through the rest pipeline
// (three-quality.ts) and, at rest, sub-pixel shifted frames are averaged with equal weights (accumulation.ts); after the last sample
// the view draws nothing until something changes.
import * as THREE from "three/webgpu";
import { lights, modelViewProjection, uniform, vec4 } from "three/tsl";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  cameraBasis, DEFAULT_FOV_Y, defaultView, coveredSides, easeInOutCubic, fitBounds, fitBoundsBeside, focalPlanePoint, homeView, interpolateView, isOrthographic, levelView,
  orbitInMode, orthographicDepthRange, panByPixels, pixelsPerWorldAt, poseOfView, screenRay, startDirectionView, tanHalfFov, viewAfterAxisClick, viewAfterTip, viewAfterTurn, viewFromAxis, viewOfPose,
  screenProjector, viewFromOppositeSide, viewsAreEqual, withProjection, withRoll, worldToScreen, zoomAbout,
  axisOfViewName, type AxisKey, type Lens, type PageRect, type Ray, type StandardViewName, type StartDirection, type TipDirection, type TurnDirection, type ViewState,
} from "./camera.ts";
import {
  arcScaleOfLevel, buildFaceIndex, copyTriangles, largestPixelScale, nextArcLevel, originPlaneFrame, planeNormal, planeToWorld, segmentBounds,
  segmentsOfOwner, sketchArcBounds, sketchHasArcs, sketchSegments, trianglesBounds, keptBodies, validateBody, type SegmentBuffers,
} from "./geometry.ts";
import { DEFAULT_DISPLAY_STYLE, displayLook, drawnLook, seeThroughOpacity, type DisplayLook } from "./display-style.ts";
import { MAX_CHAINED_CANDIDATES, SilhouetteDashPhases, silhouetteDashPhase, viewerOf, type ScreenProjector, type SilhouetteCandidates, type SilhouetteViewer } from "./silhouette.ts";
import { silhouetteJobs } from "./silhouette-jobs.ts";
import { boundsCenter, boundsOfPositions, boundsRadius, boundsSize, distance, dot, emptyBounds, expandBounds, isEmptyBounds, unionBounds, type Bounds, type Vec3 } from "./math.ts";
import { CLICK_SLOP_PX, mousePressOf, stepsHeldNow, swallowNextMenu } from "../keys/mouse-input.ts";
import { OrbitDrag, STRAIGHTEN_MS } from "./orbit-drag.ts";
import { centreInSight, sameOrbitMark, type OrbitMark } from "./orbit-state.ts";
import { ViewHistory } from "./view-history.ts";
import { classifyWheel, wheelDeltaInPixels, wheelZoomFactor, zoomEaseStep, type Modifiers, type NavigationPreset, type WheelZoomDirection } from "./navigation.ts";
import { byPointer, choosePick, nearestSegment, nearOwners, nearPoints, rayHitsBounds, rayPlane, VERTEX_PICK_PX, type PickCandidate, type PointHit } from "./picking.ts";
import { basisIn, boundsOut, directionIn, directionOut, outlineOut, planeIn, pointIn, pointOut, rayIn, samePlace, tightBoundsOut, viewerIn, type At } from "./placed-frame.ts";
import { bakedBody, placedXyz } from "./placed-content.ts";
import { IDENTITY_QUAT, quatAxisAngle, quatMultiply, quatRotate, type Quat } from "./rotation.ts";
import { startDirectionIn, viewIn } from "./view-frame.ts";
import { SharedMeshes, type SharedMesh } from "./three-mesh-share.ts";
import { applyPlacement, type Placement } from "../assembly/placement.ts";
import { constructionCandidates, constructionHits, type ConstructionPickable } from "./construction-pick.ts";
import { datumCamera, isOriginPointStepId, ORIGIN_POINT_STEP_ID, originAxisOfStepId, originAxisStepId } from "./construction.ts";
import { fieldAsksForPlanes, fieldTakesPlanes, nextReveal, pickableItems, splitCoordinateSystems, systemOfRef, systemsUnderRay, type RevealInput } from "./coordinate-system-view.ts";
import { crossingScreenMarks, sameCrossingMarks, type CrossingMarks } from "./crossing-marks.ts";
import { ConstructionView } from "./three-construction.ts";
import { ThreadView } from "./three-thread.ts";
import { threadsOnBodies, type CosmeticThread } from "./thread-cosmetic.ts";
import { sketchPointBuffer, sketchPointCandidate, sketchPointWorld, type SketchPointBuffer } from "./sketch-point.ts";
import { selectInScene, type SelectScene } from "./region-targets.ts";
import type { Region } from "./region-select.ts";
import { ALL_SELECT_FILTERS, cycleIndex, filteredRef, hitSignature, orderHits, surfaceRef, wantsSurfaces, type HitEntry, type SelectFilter } from "./select-model.ts";
import { axisParameterAtPointer, hitHandle } from "./extrude-handle.ts";
import { CAP_FACE, cutBody, cutPoints, cutSegments, cutTolerance, outlineOf, planeAxes, pointHidden, sectionCuts, type CutPlane } from "./section-clip.ts";
import { sectionArrowAt, type SectionHandle, type SectionSide } from "./section-handle.ts";
import { CapView, clipPlaneFor, SectionHandleView } from "./three-section.ts";
import { onOriginPlane, originPlaneCorners, originPlaneEdge } from "./origin-planes.ts";
import { axisDirections, axisHoverable, nearestAxis, type AxisIndex } from "./axis-style.ts";
import { axisDrawn, planeDrawn, pointDrawn, type OriginState } from "./origin-visibility.ts";
import { OriginAxes } from "./three-axes.ts";
import { DiscSet } from "./sketch/three-discs.ts";
import { mmPerPixelAt } from "./sketch/frame.ts";
import { linearAlpha } from "./sketch/band-colour.ts";
import { bodyDepthSlot, FACE_OFFSET_FACTOR, FACE_OFFSET_UNITS, GRID_DEPTH_SLOT, perspectiveDepthRange } from "./depth.ts";
import { setDepthSlot } from "./three-depth-bias.ts";
import { GraphicsLostError } from "./graphics-lost.ts";
import { aoRadiusMm, BASE_GRAPHICS, bodyOpacity, graphicsEqual, groundPlacement, needsRestPipeline, normalizeGraphics, reflectionReachMm, reflectionShare, shadowFrustum, SKY_DIRECTION, translucentOrder, type GraphicsOptions, type GroundPlacement } from "./graphics.ts";
import { accumulationWeight, jitterNdc, REST_DELAY_MS, RestAccumulator, restJitter, type FramePlan } from "./accumulation.ts";
import { NOTHING_PALE, paleLine, paleOpacity, samePale, type PaleContent } from "./pale.ts";
import { PREPASS_LAYER, REFLECT_PROPERTY, RestPipeline } from "./three-quality.ts";
import { rebase, xyzFrom, type XyzArray } from "./render-origin.ts";
import { ViewLightsNode } from "./three-view-lights.ts";
import type { ViewLight } from "./view-lights.ts";
import { PhotoSurroundings, photoTurn } from "./three-surroundings.ts";
import { BodyMaterial, makeToneUniforms, type ToneUniforms } from "./three-body-material.ts";
import { SurfaceTextures } from "./three-surface.ts";
import { groupsFor, lookSlots, LookEnvironment, paintMaterial, setGroups, type LookDefaults, type LookSlots } from "./three-appearance.ts";
import { chooseRims, type Rim } from "./selection-rim.ts";
import { blendOver, chooseTint, TINT_RULES } from "./selection-tint.ts";
import { triangleOutline } from "./highlight-lines.ts";
import { hasAppearance, hasPicture, sameViewLook, type AppearanceLook, type BodyViewLook } from "../materials/appearance.ts";
import type { SurfacePixelSource } from "../materials/surface-pixels.ts";
import { CLEAR_OPACITY, type GlassKind } from "../materials/glass.ts";
import { GLASS, glassShadow, roomOf, type GlassShadow } from "./glass.ts";
import { disposeGlassShadowLight, makeGlassShadowLight, setGlassCaster } from "./three-glass-shadow.ts";
import { BATCH_FROM_BODIES } from "./batch.ts";
import { BodyBatches, type BatchWish, type FaceRange } from "./three-batch.ts";
import { makeRoomUniforms, placeRoom, setGlassBlending } from "./three-glass.ts";
import { allHits, nearestHit, type SolidHit, type SolidTarget } from "./pick-solid.ts";
import { meshTrees } from "./mesh-tree.ts";
import { VEIL_SHARE } from "./analysis-interference.ts";
import { AnalysisView, type AnalysisInfo } from "./three-analysis.ts";
import { ExtrudeHandleView } from "./three-extrude-handle.ts";
import { MoveHandleSession, cursorOf, type MoveHandleEvent } from "./move-handles.ts";
import { MoveHandlesView } from "./three-move-handles.ts";
import { PasteTargetView } from "./three-paste-target.ts";
import { surfaceNormalAt, type PasteTargetData } from "./paste-target.ts";
import { ProfileLayer, profileKey } from "./three-profiles.ts";
import type { LineKind, ViewportStyle } from "./style.ts";
import { GridView } from "./three-grid.ts";
import { GuideLinesView } from "./three-guide-lines.ts";
import { LineLayer } from "./three-lines.ts";
import { ThreeSketchLayer } from "./sketch/three-sketch-layer.ts";
import type { SketchLayer } from "./sketch/types.ts";
import {
  planeIds, refKey, refsEqual, type BackendInfo, type BodyData, type CameraPose, type DirectionLock, type DisplayStyle, type EntityRef, type FitTarget, type FrameStats, type GraphicsEvent, type OrbitMode, type OrbitPivotMode, type OriginHover, type OriginInfo, type OriginParts, type PickKind, type PickResult, type Projection,
  type AnalysisContent, type AnalysisSection, type AnalysisSurface, type ExtrudeHandle, type HitStackInfo, type MoveHandlesData, type OverlayMarks, type RegionDragEvent, type PlaneFrame, type PlaneId, type PlanePoint, type PreviewData, type SurfaceHit, type ProfileData, type ProfileOptions, type RendererRequest, type ScreenBox, type SketchData, type PaneViewport, type PictureLook, type PictureSize, type PictureViewport, type ViewportEvents, type ViewportOptions,
} from "./types.ts";

const TRANSITION_MS = 240;
/** A gap between two frames of a running turn that is longer than this counts as a stall, ms. */
const STALL_MS = 50;
/** No coordinate system is revealed. */
const NO_SYSTEMS: ReadonlySet<string> = new Set();
const AXIS_NAMES = ["x", "y", "z"] as const;
const axisIndexOf = (axis: "x" | "y" | "z"): AxisIndex => AXIS_NAMES.indexOf(axis) as AxisIndex;
/** A selected origin axis is drawn this many plane edges to each side of the origin (the axes fade out at four). */
const ORIGIN_AXIS_DRAW_EDGES = 2;
const EDGE_PICK_PX = 5;
/** A body with more triangles than this is hovered only once its tree is there (mesh-tree.ts); below it looking through all of them takes a fraction of a frame. */
const HOVER_WAITS_FROM = 150_000;
const SKETCH_PICK_PX = 6;
/** Frame intervals longer than this are idle gaps, not frame times. */
const IDLE_GAP_MS = 250;
const MAX_FRAME_SAMPLES = 1200;
/** Wheel events (a two-finger swipe) closer together than this belong to one gesture: the orbit pivot is chosen once for it. */
const WHEEL_GESTURE_GAP_MS = 250;
/** Wheel zooms within this distance of each other are one entry of the view history. */
const ZOOM_PLACE_PX = 24;
/** A device that is lost again this soon after it was restored is not restored a second time: the view shows HC-VIEW-003. */
const RECOVERY_WINDOW_MS = 30_000;
/** The device pixel ratio the view draws at is capped here (more costs fill rate and gains little). */
const MAX_PIXEL_RATIO = 2;

/** Bodies are merged into chunks (batch.ts) when their content has stood still this long, in slices that stay below the second number. */
const BATCH_DELAY_MS = 200;
const BATCH_SLICE_MS = 8;
/**
 * How long a body must have been drawn by chunks before its own buffers on the graphics card are freed. Every buffer takes at least 64 KB there, however small it is, so
 * the buffers of a thousand small bodies take far more than their data. The time lets someone switch the see-through look on and off without uploading all of it again.
 */
const FREE_DELAY_MS = 4000;

/** How many samples of a single picture go to the graphics card before it is waited for (drawPicture). */
const PICTURE_SAMPLES_AT_ONCE = 8;

/** A task of its own, also while the window is minimized. */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

const pixelRatioNow = (): number => Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, MAX_PIXEL_RATIO);

/** Exactly the same camera (any difference, however small, is a move: the rest image would no longer fit). */
function sameView(a: ViewState, b: ViewState): boolean {
  return a.target[0] === b.target[0] && a.target[1] === b.target[1] && a.target[2] === b.target[2] && a.azimuth === b.azimuth && a.elevation === b.elevation && a.distance === b.distance && (a.roll ?? 0) === (b.roll ?? 0) && (a.projection ?? "perspective") === (b.projection ?? "perspective");
}

/** The twelve edges of a box as segments, x0 y0 z0 x1 y1 z1 each. */
function boxSegments(b: Bounds): XyzArray {
  const [x0, y0, z0] = b.min;
  const [x1, y1, z1] = b.max;
  const c: Vec3[] = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  return xyzFrom(pairs.flatMap(([a, d]) => [...c[a]!, ...c[d]!]));
}

/** The blending of a face that is solid, translucent in the transparent pass (`glass`: as glass), or a ghost in the opaque one (applyBodyOpacity). */
function setFaceMode(m: THREE.Material, mode: FaceMode, glass = false): void {
  m.transparent = mode === "translucent";
  m.depthWrite = mode === "opaque";
  m.depthTest = mode !== "ghost";
  if (mode === "ghost") {
    // Colour factors only: the alpha channel of the canvas stays as it is (the lines of a faded layer do the same, three-lines.ts).
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneFactor;
  } else if (glass) {
    setGlassBlending(m);
  } else {
    m.blending = THREE.NormalBlending;
  }
  m.needsUpdate = true;
}

/**
 * How strongly a material reflects (three-quality.ts reads it per material in its depth and normal pass). Never 0: three.js makes the program of a material
 * again when one of its numbers becomes zero.
 */
function setReflect(material: THREE.Material, value: number): void {
  (material as unknown as Record<string, number>)[REFLECT_PROPERTY] = Math.max(value, 1e-6);
}

/** What the device-lost callback of three.js hands over. */
interface LossInfo {
  api: string;
  message: string;
  reason: string | null;
}

// Render order of the layers: solids first, then the lines drawn over them, then the highlights. Translucent bodies are drawn in
// the transparent pass between the origin planes (1) and the face highlights (3), back to front (see translucentOrder).
const ORDER = { hiddenEdges: 1, bodyEdges: 2, sketch: 20, preview: 21, highlight: 30 } as const;
/**
 * The lines of the chunks in a view that draws single pictures come after those of the bodies drawn alone. The lines of a translucent body write depth, and the
 * renderer draws lines from the front to the back; a chunk has one distance for all its bodies, so among them its place would change with the camera.
 */
const PICTURE_CHUNK_LINES = ORDER.bodyEdges + 0.1;
const TRANSLUCENT_ORDER_BASE = 1.5;
const TRANSLUCENT_ORDER_STEP = 1e-3;
// The see-through look draws in the opaque pass, in this order: the faces' depth only (what the hidden edges are told from the visible
// ones by), the hidden edges (ORDER.hiddenEdges), the translucent faces (TRANSLUCENT_ORDER_BASE and up), the visible edges
// (ORDER.bodyEdges, so no face tints them), and last the pass that gives the depth back, so nothing else in the view is hidden by a body.
const GHOST_DEPTH_ORDER = 0;
const GHOST_RESET_ORDER = 2.5;

/** How the faces of a body are drawn: solid, translucent through its own opacity (the transparent pass), or as a ghost (see-through look). */
type FaceMode = "opaque" | "translucent" | "ghost";

/** What the dash phases of the outlines need of the camera of one frame (updateDashScales). */
interface DashCamera {
  /** Everything the phases depend on (in pixels: the whole camera and the size of the view). */
  key: string;
  viewer: SilhouetteViewer;
  look: DisplayLook;
  /** Made when the first body needs new phases in this frame. */
  project: ScreenProjector | null;
}

interface BodyView {
  /** What the host gave. Its arrays are in the coordinates of the body, which lie in the world where `at` says. */
  data: BodyData;
  /** The mesh on the graphics card and what was worked out of it, shared by all bodies with the same arrays. Everything in it is in the coordinates of the body. */
  share: SharedMesh<BodyView>;
  /** Where the body is drawn; null: its coordinates are those of the world. The same object as long as the body stays where it is. */
  at: At;
  /** Where it belongs, and the box around it there. */
  rest: At;
  restBounds: Bounds;
  /** It is being moved (setLivePlacements): `at` is not `rest`, and only the chunks of a view for single pictures draw it. */
  live: boolean;
  /** The body with the arrays of the world, for what needs those; made when it is first asked for. */
  baked: BodyData | null;
  geometry: THREE.BufferGeometry;
  mesh: THREE.Mesh;
  /** Every body has a material of its own: its colour, its opacity and its depth offset (depth.ts) are its own. */
  material: BodyMaterial;
  /** True when the body brings its own colour (BodyData.color); otherwise it follows the theme's body colour. */
  ownColour: boolean;
  /** The appearance the host gave the body (setBodyLooks): its own look and the looks of single faces; null = the theme's colour on every face. */
  look: BodyViewLook | null;
  /** The materials of the faces with a look of their own, after `material` in the material list of the mesh (empty: the mesh has one material). */
  extraMaterials: BodyMaterial[];
  /** `material` and then `extraMaterials`: the material list of the mesh while faces have looks of their own (the same array until the faces change). */
  materialList: BodyMaterial[];
  /** The material slots the faces were given (null while no face has a look of its own). */
  slots: LookSlots | null;
  /** 1 = opaque; below 1 the body is drawn translucent (setBodyOpacity). */
  opacity: number;
  /** How much of it is there for the moment (setLiveFades): 1 all of it, 0 it is gone. */
  fade: number;
  faceIndex: Map<number, Uint32Array>;
  /** The box around it in the world. */
  bounds: Bounds;
  edges: SegmentBuffers | null;
  edgeLayer: LineLayer | null;
  /** The same edges where a face is in front of them (it shares the edge layer's buffers). */
  hiddenLayer: LineLayer | null;
  /** The outline of the curved faces (silhouette.ts), tested on the GPU every frame; and its part behind faces (shared buffers). */
  silhouetteLayer: LineLayer | null;
  silhouetteHiddenLayer: LineLayer | null;
  silhouetteCandidates: SilhouetteCandidates | null;
  /** No analysis surface that covers the body asks for its lines to be left out. */
  linesWanted: boolean;
  /**
   * Where the dashes of the outline run on along it for the current view (silhouette.ts, SilhouetteDashPhases): the candidates are kept
   * for it, and the phases are made the first time a dashed outline is drawn, in pixels on the screen (`inPixels`; the layers then draw
   * them with a scale of 1). `seenFrom` names the camera they were made for. Null for a body whose outline has too many candidates for it
   * (its dashes then keep the static phase of the candidates, in mm).
   */
  silhouetteDash: { candidates: SilhouetteCandidates; phases: SilhouetteDashPhases | null; seenFrom: string | null; inPixels: boolean } | null;
  preview: boolean;
  /** The display mesh without the faces an analysis surface replaces (it shares the attributes of `geometry`); null while none is needed. */
  holes: { key: string; geometry: THREE.BufferGeometry; faceIds: Uint32Array } | null;
  /** How the material is set up now (applyBodyOpacity). */
  faceMode: FaceMode;
  /** The light shadow the body throws while it is drawn as glass; null: it throws the full one. */
  glassShadow: GlassShadow | null;
  /** The two further passes of the see-through look, made when a body first needs them; they share the geometry of `mesh`. */
  ghost: { depth: THREE.Mesh; reset: THREE.Mesh } | null;
  /** In the see-through look a body that is in a chunk draws its faces from the buffers of the chunk: this mesh has them instead of `mesh`. Null until then. */
  part: THREE.Mesh | null;
  /** The closed cut while a section cuts the body (three-section.ts); made the first time and kept. */
  cap: CapView | null;
  /** The section the closed cut was worked out for; null while there is none. The same section and the same body give the same cut. */
  cutFor: AnalysisSection | null;
  /** What picking works on: the whole body, or what the section leaves of it. Null: to be made at the next pick. */
  shape: PickShape | null;
}

/** A body as picking sees it: what a ray can meet of it, and the edges and corners a section leaves. */
interface PickShape {
  body: BodyView;
  solid: SolidTarget;
  edges: SegmentBuffers | null;
  vertices: XyzArray | undefined;
  /** The triangles as the region selection sees them, cut at the section; null: to be made when a region is selected. */
  region: { positions: XyzArray; indices: Uint32Array; faces: ReadonlyMap<number, Uint32Array> } | null;
}

/** An arrow the user drags along an axis: where it stands, and how its value is told to the host. */
interface DragArrow {
  /** The axis it runs along and its value on it (mm from the origin); null while there is none. */
  axis(): { origin: Vec3; direction: Vec3; value: number } | null;
  hit(x: number, y: number): boolean;
  /** The arrow follows the pointer at once; the host may replace the value afterwards. */
  move(value: number): void;
  isHovered(): boolean;
  setHovered(on: boolean): void;
  emit(value: number, phase: "start" | "move" | "end" | "cancel"): void;
  /** Esc and the right button put the value back (the host hears "cancel"). */
  readonly cancellable: boolean;
}

interface SketchView {
  data: SketchData;
  layers: { kind: LineKind; buffers: SegmentBuffers; layer: LineLayer }[];
  bounds: Bounds;
  /** Circles and arcs are tessellated for this zoom level (see nextArcLevel), taken over the box around them; null for a sketch without them. */
  arcLevel: number | null;
  arcBounds: Bounds;
  /** The pickable points of the sketch in the world (sketch-point.ts); null for a sketch without any. */
  points: SketchPointBuffer | null;
}

interface PlaneView {
  id: PlaneId;
  frame: PlaneFrame;
  fill: THREE.Mesh;
  fillMaterial: THREE.MeshBasicMaterial;
  outline: LineLayer;
}

/** Whether boxes on the screen are where they were (a tenth of a pixel is no move). */
const sameBoxes = (a: readonly ScreenBox[], b: readonly ScreenBox[]): boolean =>
  a.length === b.length && a.every((x, i) => [x.left - b[i]!.left, x.top - b[i]!.top, x.right - b[i]!.right, x.bottom - b[i]!.bottom].every((d) => Math.abs(d) < 0.1));

async function describeAdapter(): Promise<string | null> {
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const i = adapter.info;
    return [i.vendor, i.architecture, i.description].filter((s) => s !== "").join(" ") || "unknown adapter";
  } catch {
    return null;
  }
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("data-viewport-canvas", "");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.touchAction = "none";
  return canvas;
}

/** Frees what the renderer keeps for drawing an object (its values on the graphics card); it is made again when the object is next drawn. */
const freeDrawing = (object: THREE.Object3D): void => object.dispatchEvent({ type: "dispose" } as unknown as { type: "added" });

/** A renderer on the canvas, initialised, and what it runs on. Throws when neither WebGPU nor WebGL2 starts. */
async function createRenderer(canvas: HTMLCanvasElement, requested: RendererRequest, gpuTiming = false): Promise<{ renderer: THREE.WebGPURenderer; info: BackendInfo }> {
  const t0 = performance.now();
  const adapterPromise = requested === "auto" ? describeAdapter() : Promise.resolve(null);
  // A reversed float depth buffer on both backends (depth.ts); the WebGL 2 backend falls back to the normal one without
  // EXT_clip_control (WebGLBackend.js), which BackendInfo.reversedDepth reports. GPU timestamps only for the performance tests.
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: requested === "webgl2", reversedDepthBuffer: true, trackTimestamp: gpuTiming });
  renderer.setPixelRatio(pixelRatioNow());
  await renderer.init();
  // The ground shadow (graphics option) uses soft shadow maps; nothing casts a shadow until it is switched on.
  renderer.shadowMap.enabled = true;
  // PCF with a radius from the theme (WebGPURenderer has no PCFSoftShadowMap any more and would warn: Renderer.js 1031).
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const backendObject = renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext };
  const backend = backendObject.isWebGPUBackend ? "WebGPU" : "WebGL2";
  let webglRenderer: string | null = null;
  if (backend === "WebGL2" && backendObject.gl) {
    const gl = backendObject.gl;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    webglRenderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
  const info: BackendInfo = {
    backend,
    requested,
    forcedWebGL2: requested === "webgl2",
    msaaSamples: renderer.samples,
    adapter: backend === "WebGPU" ? await adapterPromise : null,
    webglRenderer,
    reversedDepth: renderer.reversedDepthBuffer === true,
    initMs: performance.now() - t0,
    // The WebGL 2 backend keeps the flag without the timer extension and then records nothing (WebGLBackend.js, `disjoint`).
    gpuTiming: (renderer.backend as unknown as { trackTimestamp?: boolean }).trackTimestamp === true && (backend === "WebGPU" || (renderer.backend as unknown as { disjoint?: unknown }).disjoint !== null && (renderer.backend as unknown as { disjoint?: unknown }).disjoint !== undefined),
  };
  return { renderer, info };
}

/** Edge of one square behind a picture without a background, in CSS pixels. */
const SQUARE_PX = 10;

/** Squares in the colour of the view and one a little further from it, as large on the screen in every size of the view. */
function makeSquares(background: string, { width, height }: Lens): THREE.DataTexture {
  const base = new THREE.Color(background).convertLinearToSRGB();
  const by = base.r + base.g + base.b > 1.5 ? -0.08 : 0.08;
  const other = [base.r + by, base.g + by, base.b + by];
  const pixel = (c: readonly number[]): number[] => [...c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 255];
  const a = pixel([base.r, base.g, base.b]), b = pixel(other);
  const texture = new THREE.DataTexture(new Uint8Array([...a, ...b, ...b, ...a]), 2, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(width / (2 * SQUARE_PX), height / (2 * SQUARE_PX));
  texture.needsUpdate = true;
  return texture;
}

export async function createThreeViewport(host: HTMLElement, options: ViewportOptions): Promise<PaneViewport> {
  const requested = options.renderer ?? "auto";
  const canvas = makeCanvas();
  host.appendChild(canvas);
  try {
    const { renderer, info } = await createRenderer(canvas, requested, options.gpuTiming === true);
    return new ThreeViewport(host, canvas, renderer, info, options);
  } catch (error) {
    canvas.remove();
    throw error;
  }
}

export async function createThreePictureViewport(options: ViewportOptions & { picture: PictureSize }): Promise<PictureViewport> {
  const canvas = makeCanvas();
  const { renderer, info } = await createRenderer(canvas, options.renderer ?? "auto");
  return new ThreeViewport(document.createElement("div"), canvas, renderer, info, options);
}

/** A frame copied by ThreeViewport.recordFrames (tests). */
export interface RecordedFrame {
  /** "motion", "rest", "present" or "direct" (no pipeline). */
  kind: string;
  /** Rest sample index (0 for other frames). */
  sample: number;
  width: number;
  height: number;
  /** RGBA, row by row from the top. */
  pixels: Uint8ClampedArray;
}

class ThreeViewport implements PictureViewport {
  renderCount = 0;
  private readonly scene = new THREE.Scene();
  private readonly perspectiveCamera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
  private readonly orthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1000);
  /** Follows the active camera; carries the key light, so the lamp travels with the view in both projections. */
  private readonly cameraRig = new THREE.Group();
  /** Everything that has a place in the world; shifted by minus the eye before every frame (camera-relative rendering). */
  private readonly world = new THREE.Group();
  /** The eye the last frame was drawn from (world mm, 64-bit): the render origin. */
  private renderOrigin: Vec3 = [0, 0, 0];
  private readonly grid = new GridView();
  /** The origin axes (three-axes.ts) and the origin point: a ring in the view colour and a disc in the body-edge colour over it. */
  private readonly axes = new OriginAxes(true);
  /** Construction planes, axes and points (three-construction.ts), drawn from what the host registered with setConstructionPickables. */
  private readonly construction = new ConstructionView();
  /** The cosmetic threads (three-thread.ts), drawn from what the host registered with setCosmeticThreads. */
  private readonly threads = new ThreadView();
  private readonly cutThreads = new ThreadView();
  private cosmeticThreads: readonly CosmeticThread[] = [];
  /** The threads by whether the section cuts their body (shareThreads). */
  private sharedThreads: { whole: readonly CosmeticThread[]; cut: readonly CosmeticThread[] } = { whole: [], cut: [] };
  /** The items of the last frame when an origin axis is selected: the host's items plus a line along that axis (drawn only while it is selected). */
  private originDatum: { key: string; base: readonly ConstructionPickable[]; items: readonly ConstructionPickable[] } | null = null;
  private readonly originPointRing = new DiscSet({ renderOrder: 13, translucent: true, ring: true });
  private readonly originPointDisc = new DiscSet({ renderOrder: 14 });
  /**
   * The corners that are hovered or selected: a translucent halo and a disc in the hover or selection colour (the look of a hovered or selected
   * sketch point), turned to the camera at a fixed size on the screen. Nothing is drawn for a corner at rest.
   */
  private readonly vertexHalo = new DiscSet({ renderOrder: 15, translucent: true });
  private readonly vertexDisc = new DiscSet({ renderOrder: 16 });
  /** The places of the corners the two sets show, in the order of their items. */
  private vertexMarkPoints: Vec3[] = [];
  /** What the host registered as pickable construction geometry (setConstructionPickables). */
  private constructionItems: readonly ConstructionPickable[] = [];
  /**
   * The coordinate systems whose planes the pointer reveals (coordinate-system-view.ts, nextReveal): a system is revealed while the pointer is on one of its parts,
   * and stays so while it travels over one of its planes. The planes of a system that is not revealed are neither drawn nor picked, unless a command asks for planes.
   */
  private systemReveal: ReadonlySet<string> = new Set();
  /** The hover comes from the pointer, not from the host (setHover): only the pointer reveals planes. */
  private hoverByPointer = false;
  /** The crossings the host named (setCrossingMarks), and what the labels over the view get of them and of the coordinate systems. */
  private crossingMarks: CrossingMarks | null = null;
  private overlay: OverlayMarks = { systems: [], crossings: [], cards: [] };
  /** Counts the changes of the bodies and previews, and the shown/hidden state of the bodies at the last frame: the labels over the view keep off the bodies, so they place themselves again when one comes, goes or changes. */
  private contentEpoch = 0;
  /**
   * The meshes of the bodies on the graphics card. A part that is shown at several places comes as several bodies with the same arrays, each with a placement:
   * they draw one mesh, and to place a body is to set the transforms of its objects.
   */
  private readonly meshes = new SharedMeshes<BodyView>();
  /** What the host lets be taken (setPickScope); null: everything. */
  private pickScope: ((ref: EntityRef) => boolean) | null = null;
  /** Puts the marks of the selection and the hover where their bodies are now, without making them again. */
  private highlightPlaces: (() => void)[] = [];
  private contentSignature = "";
  private readonly overlayListeners = new Set<() => void>();
  private readonly bodyGroup = new THREE.Group();
  /** The bodies of a large model merged into chunks (three-batch.ts); null until a model is large enough. What a chunk draws hangs in `restingGroup`, which is never drawn. */
  private batches: BodyBatches<BodyView> | null = null;
  private readonly restingGroup = new THREE.Group();
  /** Something changed that decides which bodies a chunk may draw, or how (syncBatches before the next frame). */
  private batchesStale = false;
  private batchFrom = BATCH_FROM_BODIES;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private freeTimer: ReturnType<typeof setTimeout> | null = null;
  /** What may have been drawn alone since it was last freed, so it has buffers of its own on the graphics card. */
  private readonly onCard = new WeakSet<THREE.Object3D>();
  /** So many outlines are new that they are not drawn alone until they are in chunks. */
  private outlinesWait = false;
  private readonly previewGroup = new THREE.Group();
  private readonly sketchGroup = new THREE.Group();
  private readonly planeGroup = new THREE.Group();
  private readonly highlightGroup = new THREE.Group();
  /** The sketch rendering layer (U2a) draws into this group. */
  private readonly sketchLayerGroup = new THREE.Group();
  private readonly sketchLayerImpl: ThreeSketchLayer;
  /** The pickable profiles of the extrude command (flat fills) and the drag arrow. */
  private readonly profileLayer = new ProfileLayer();
  /** The coloured analysis surfaces and comb lines (three-analysis.ts). */
  private readonly analysis: AnalysisView;
  private readonly handleView = new ExtrudeHandleView();
  /**
   * The section: everything that belongs to a body it cuts hangs under this group, whose clipping plane hides the side the normal points to. Sketches,
   * construction geometry, the origin, the grid and the handles are never cut.
   */
  private readonly cutGroup = new THREE.ClippingGroup();
  private readonly clipPlane = new THREE.Plane();
  private readonly cutBodyGroup = new THREE.Group();
  private readonly previewBodyGroup = new THREE.Group();
  private readonly cutPreviewGroup = new THREE.Group();
  private readonly cutHighlightGroup = new THREE.Group();
  /** The closed cuts; not under the clipping group, they lie exactly on its plane. */
  private readonly capGroup = new THREE.Group();
  /** The section of the analysis content, and whether this view shows it (the switch in the view's header). */
  private section: AnalysisSection | null = null;
  private sectionOn = true;
  /** The bodies whose faces an analysis fades (the ones that share space with another). */
  private fadedBodies: ReadonlySet<string> = new Set();
  /** The bodies that were cut when the marks of the selection were made (null: no section). */
  private markedCut: string | null = null;
  private readonly sectionView = new SectionHandleView();
  private sectionHandle: SectionHandle | null = null;
  /** The arrows that are dragged along an axis, the first one under the pointer wins: the extrude arrow and the one of a section. */
  private readonly arrows: readonly DragArrow[] = [
    {
      axis: () => {
        const h = this.handleView.current;
        return h && { origin: h.origin, direction: h.direction, value: h.distance };
      },
      hit: (x, y) => this.handleView.current !== null && hitHandle(this.view, this.lens, this.handleView.current, this.style.handle.headLengthPx, this.style.handle.headRadiusPx, x, y) !== null,
      move: (distance) => this.handleView.setHandle(this.handleView.current && { ...this.handleView.current, distance }),
      isHovered: () => this.handleView.isHovered,
      setHovered: (on) => this.handleView.setHovered(on),
      emit: (distance, phase) => {
        if (phase !== "cancel") for (const l of this.listeners.extrudeHandle) l(distance, phase);
      },
      cancellable: false,
    },
    ...((["hidden", "shown"] as const).map((side) => this.sectionArrowOf(side))),
  ];
  /** One of the two arrows of a section's plane: both run along the same axis, the one under the pointer is the one in use. */
  private sectionArrowOf(side: SectionSide): DragArrow {
    return {
      axis: () => {
        const h = this.sectionView.current;
        return h && { origin: h.point, direction: h.normal, value: h.offset };
      },
      hit: (x, y) => this.sectionView.current !== null && sectionArrowAt(this.view, this.lens, this.sectionView.current, x, y) === side,
      move: (offset) => this.sectionView.setHandle(this.sectionView.current && { ...this.sectionView.current, offset }),
      isHovered: () => this.sectionView.isHovered(side),
      setHovered: (on) => {
        const before = this.sectionView.hoveredSide;
        if (on) this.sectionView.setHovered(side);
        else if (before === side) this.sectionView.setHovered(null);
        const now = this.sectionView.hoveredSide;
        if (now !== before) for (const l of this.listeners.sectionArrow) l(now);
      },
      emit: (offset, phase) => {
        for (const l of this.listeners.sectionHandle) l(offset, phase, side);
      },
      cancellable: true,
    };
  }
  /** The arrows and rings of the move command (move-handles.ts): what is drawn, and the hover and drag state of the pointer on them. */
  private readonly moveView = new MoveHandlesView();
  /** The marking of a pasted copy (paste-target.ts); null = none. */
  private readonly pasteView = new PasteTargetView();
  private readonly guideView = new GuideLinesView();
  private pasteTarget: PasteTargetData | null = null;
  private readonly moveHandles = new MoveHandleSession();
  private moveDrag: { pointerId: number; pending: { x: number; y: number } | null; raf: number; off: AbortController } | null = null;
  private readonly previewMaterial: BodyMaterial;
  /** The faces of the hidden-line styles: they write depth only, so they hide what is behind them and show nothing themselves. */
  private readonly depthMaterial: THREE.MeshBasicMaterial;
  /** The far end of the depth buffer as the clip depth over w the reset pass writes (0 reversed, 1 otherwise; applyDepthSlots). */
  private readonly farDepth = uniform(0);
  /** The faces of the see-through look's last pass: no colour, every pixel of a body goes back to the far plane (see GHOST_RESET_ORDER). */
  private readonly resetMaterial: THREE.MeshBasicNodeMaterial;
  private readonly hemisphere: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  /** Light, background and lens of a picture instead of the theme's (setPictureLook); null: the theme's. */
  private pictureLook: PictureLook | null = null;
  /** The squares behind the bodies while a picture has no background. */
  private squares: THREE.DataTexture | null = null;
  /** The lights of bodies and previews: sky and key light only (the ground-shadow light never lights a body). */
  private readonly bodyLights: THREE.LightsNode;
  /** The lamps of the user among the lights of the bodies; null: there are none. */
  private viewLights: ViewLightsNode | null = null;
  private readonly tone: ToneUniforms = makeToneUniforms();
  /** The room every body of glass mirrors: its place in the world (updateGround) and, per frame, relative to the eye. */
  private readonly glassRoom = makeRoomUniforms();
  private roomPlace = roomOf(emptyBounds());
  /** The environment the metallic looks reflect (three-appearance.ts); made the first time one is needed. */
  private readonly lookEnvironment = new LookEnvironment();
  /** The pictures on surfaces. One that was not there yet is put on when it comes. */
  private readonly surfaceTextures = new SurfaceTextures(() => this.repaintPictures());
  /** The looks the host gave the bodies by body id (setBodyLooks), kept so a body that is made later starts with its look. */
  private bodyLooks: ReadonlyMap<string, BodyViewLook> = new Map();

  private graphics: GraphicsOptions = BASE_GRAPHICS;
  /** The light straight above that casts the bodies' shadows onto the ground; fixed in the world, never a sun position. */
  private readonly shadowLight = new THREE.DirectionalLight(new THREE.Color().setScalar(1), 1);
  /** The same light for the light shadow of glass; it exists while a body throws one. */
  private glassShadowLight: THREE.DirectionalLight | null = null;
  /** A body became glass or stopped being it, or its glass changed: the ground is made again with the next frame. */
  private shadowStale = false;
  private readonly ground: THREE.Mesh;
  private readonly groundMaterial: THREE.ShadowNodeMaterial;
  private groundPlace: GroundPlacement | null = null;
  /** Shadow maps rendered so far (tests: the map is rendered when the bodies change, not while the camera moves). */
  private shadowRenders = 0;
  private environmentTarget: THREE.RenderTarget | null = null;
  /** The picture that gives the light instead (PictureLook.photo), and the pixels it was made of. */
  private photo: { readonly data: object; readonly surroundings: PhotoSurroundings } | null = null;
  /** The ground as the reflections see it: depth and an upward normal in the prepass layer only (it draws nothing on the screen). */
  private readonly groundProxy: THREE.Mesh;
  private readonly groundProxyMaterial: THREE.MeshBasicNodeMaterial;
  /** Half the diagonal of the visible bodies' box (the reach of reflections is a share of it). */
  private bodiesRadius = 0;
  /** The rest pipeline while an option needs it (graphics.ts, needsRestPipeline); null = the view draws straight to the screen. */
  private pipeline: RestPipeline | null = null;
  private readonly rest = new RestAccumulator();
  /** What the last frame was drawn from: another camera or render size makes the next frame a moving one. */
  private lastDrawn: { view: ViewState; width: number; height: number } | null = null;
  /** Starts the rest frames once the camera has stood still for REST_DELAY_MS. */
  private restTimer: ReturnType<typeof setTimeout> | null = null;
  /** A host-run orbit drag (beginOrbit .. endOrbit) is in progress. */
  private hostOrbit = false;
  /** Tests: what the last frame was. */
  private lastFrameKind: FramePlan["kind"] | "direct" = "direct";
  private readonly jitterMatrix = new THREE.Matrix4();
  private readonly bufferSize = new THREE.Vector2();

  private style: ViewportStyle;
  private preset: NavigationPreset;
  private wheelZoomDirection: WheelZoomDirection;
  private reducedMotion: boolean | "auto";
  private view: ViewState = defaultView();
  private lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1, height: 1 };
  /** A fixed pivot set by the host (setOrbitPivot); wins over the point under the pointer. */
  private orbitPivot: Vec3 | null = null;
  private orbitPivotMode: OrbitPivotMode;
  /** Where the running orbit was pressed (client px; null: no point), whoever runs it: this view's own drag, the host or a swipe. Null between orbits. */
  private orbitPress: { at: { x: number; y: number } | null } | null = null;
  /** The running orbit from its first move on (orbit-drag.ts). */
  private orbit: OrbitDrag | null = null;
  /** Ends a two-finger swipe (orbit by wheel events) when no event has come for a while. */
  private wheelOrbit: ReturnType<typeof setTimeout> | null = null;
  private mark: OrbitMark | null = null;
  private readonly markListeners = new Set<() => void>();
  /** The views before this one ("Vorherige Ansicht"). */
  private readonly history = new ViewHistory();
  private zoomPlace = { x: 0, y: 0, n: 0 };
  private animation: { from: ViewState; to: ViewState; start: number; duration: number; ease?: (t: number) => number; lastAt?: number; stallForgiven?: boolean } | null = null;
  /** Wheel zoom that is still to be applied: the logarithm of the distance factor left, about the world point under the pointer. */
  private zoomEase: { anchor: Vec3; pendingLn: number; lastAt: number } | null = null;

  private bodies: BodyView[] = [];
  /** The surfaces of the analysis view (the faces they replace are left out of the bodies' display meshes). */
  private analysisCovers: readonly AnalysisSurface[] = [];
  private sketches: SketchView[] = [];
  private previewBodies: BodyView[] = [];
  private previewSketches: SketchView[] = [];
  /** The host lets the bodies of the preview be hovered and picked like the others (setPreviewPickable). */
  private previewPickable = false;
  /** The ids of the preview bodies that are drawn as an outline only (setPreviewOutline). */
  private outlineIds: ReadonlySet<string> = new Set();
  /** How the host widens what a hover marks (setHoverExpander). */
  private hoverExpander: ((ref: EntityRef) => readonly EntityRef[]) | null = null;
  private planes: PlaneView[] = [];
  private highlightDisposables: { dispose(): void }[] = [];
  /** The outline of a face's triangles by the list of those triangles (a face's list lives as long as its body's buffers). */
  private readonly outlineCache = new WeakMap<Uint32Array, XyzArray>();
  /** The eye of the node "Ursprung" (point, planes, axes) and of each plane and axis below it; all on at the start. */
  private originVisible = true;
  private partsShown: { planes: Record<PlaneId, boolean>; axes: [boolean, boolean, boolean] } = { planes: { xy: true, xz: true, yz: true }, axes: [true, true, true] };
  /** A sketch plane is being chosen: the planes are drawn stronger and also while the origin or a plane is hidden. */
  private planeChoice = false;
  /** The plane or axis the pointer is on (events: originHover). */
  private originHover: OriginHover | null = null;
  private displayStyle: DisplayStyle = DEFAULT_DISPLAY_STYLE;
  /** The right Alt key is held (setSeeThrough): bodies are drawn by SEE_THROUGH_LOOK. Display only; picking never reads it. */
  private seeThrough = false;
  /** The bodies and sketches of the components that are not being worked in (pale.ts). */
  private pale: PaleContent = NOTHING_PALE;
  private projection: Projection;
  private orbitMode: OrbitMode;
  private pickKinds: ReadonlySet<PickKind> | null = null;

  private selection: EntityRef[] = [];
  private hover: EntityRef | null = null;
  /** The selection filters (setSelectFilter) and "Durch auswählen" (setSelectThrough). */
  private selectFilter: SelectFilter = ALL_SELECT_FILTERS;
  private selectThrough = false;
  /** Whether hovered and selected faces and bodies are filled as well (setMarkFill). */
  private markFill = true;
  /** The hits under the pointer while "Durch auswählen" is on, the one that is shown, and where the pointer is (CSS px inside the canvas). */
  private hitList: HitEntry[] = [];
  private hitIndex = 0;
  private hitSig = "";
  private hitAt: { x: number; y: number } = { x: 0, y: 0 };
  private hitWheel = 0;
  /** A left-button drag selects a region (setRegionInput), and the drag that is running. */
  private regionInput = false;
  private regionDrag: { pointerId: number; start: { x: number; y: number } } | null = null;
  private highlightDirty = false;

  private rafId = 0;
  private disposed = false;
  private fitted = false;
  /** True until the user or the host moves the camera: new content then fits the view by itself (opening a document). */
  private autoFit = true;
  /** A held viewing direction (a coupled view of the multi-view): orbiting does nothing and every camera move keeps it, orthographic. */
  private directionLock: DirectionLock | null = null;
  /** The document's own start direction (Home returns to it); null = the standard isometric one. */
  private startDirection: StartDirection | null = null;
  /** How the document lies in the coordinates of the view (setSky). */
  private sky: Quat = IDENTITY_QUAT;
  private readonly listeners: { [E in keyof ViewportEvents]: Set<ViewportEvents[E]> } = { hover: new Set(), pick: new Set(), contextMenu: new Set(), view: new Set(), extrudeHandle: new Set(), sectionHandle: new Set(), sectionArrow: new Set(), moveHandles: new Set(), graphics: new Set(), originHover: new Set(), regionDrag: new Set(), hits: new Set() };
  private idleWaiters: (() => void)[] = [];
  /** Bodies whose outline candidates are still being found (silhouette-jobs.ts); the view is not idle before they are there. */
  private pendingSilhouettes = 0;
  /** Who waits for the outlines, or for the end of the view (whenComplete). */
  private completeWaiters: (() => void)[] = [];
  private captures: { maxSide: number; resolve: (png: Uint8Array | null) => void }[] = [];
  /** Tests: copies of the frames drawn from now on (recordFrames). */
  private recorder: { left: number; maxSide: number; frames: RecordedFrame[]; resolve: (frames: RecordedFrame[]) => void } | null = null;
  private frameTimes: number[] = [];
  private cpuTimes: number[] = [];
  /** Tests: perfFrames draws its own frames; the frame loop waits meanwhile. */
  private perfRunning = false;
  private lastFrameAt = 0;

  private drag: { pointerId: number; button: number; action: "orbit" | "pan"; x: number; y: number; moved: boolean } | null = null;
  /** A press that navigates once the pointer moves, and is a click until then (mouse-binding.ts). */
  private navPress: { pointerId: number; button: number; action: "orbit" | "pan"; x: number; y: number } | null = null;
  /** An arrow is being dragged (arrows): its value and the axis position at the grab, the last value sent and the newest pointer position. */
  private handleDrag: { arrow: DragArrow; pointerId: number; startValue: number; grab: number; last: number; pending: { x: number; y: number } | null; raf: number; off: AbortController } | null = null;
  private press: { pointerId: number; x: number; y: number; moved: boolean } | null = null;
  private hoverPending: { x: number; y: number } | null = null;
  private hoverRaf = 0;
  private readonly resizeObserver: ResizeObserver;
  /** Ends every listener of the viewport; the canvas listeners also end with canvasAbort (a new canvas after a device loss). */
  private readonly abort = new AbortController();
  private canvasAbort = new AbortController();

  private readonly host: HTMLElement;
  private canvasElement: HTMLCanvasElement;
  private renderer: THREE.WebGPURenderer;
  private backendInfo: BackendInfo;
  private readonly requested: RendererRequest;
  private readonly testHooks: boolean;
  /** Set for a view that is never shown and only draws the pictures it is asked for (ViewportOptions.picture). */
  private readonly picture: PictureSize | null;
  /** Why no picture of this view can be right any more. */
  private pictureFailure: Error | null = null;
  /** "lost" while a new renderer is being made (nothing is drawn), "failed" when that did not work (HC-VIEW-003). */
  private graphicsState: "ok" | "lost" | "failed" = "ok";
  private lastRecoveryAt = 0;
  /** Test hook: the next recovery fails on purpose. */
  private failNextRecovery = false;
  private graphicsWaiters: ((outcome: "restored" | "failed") => void)[] = [];

  constructor(host: HTMLElement, canvas: HTMLCanvasElement, renderer: THREE.WebGPURenderer, backend: BackendInfo, options: ViewportOptions) {
    this.host = host;
    this.canvasElement = canvas;
    this.renderer = renderer;
    this.backendInfo = backend;
    this.requested = options.renderer ?? "auto";
    this.testHooks = options.testHooks === true;
    this.picture = options.picture ?? null;
    this.style = options.style;
    this.preset = options.navigationPreset ?? "mouse";
    this.wheelZoomDirection = options.wheelZoomDirection ?? "down-out";
    this.reducedMotion = options.reducedMotion ?? "auto";
    this.projection = options.projection ?? "perspective";
    this.orbitMode = options.orbitMode ?? "turntable";
    this.orbitPivotMode = options.orbitPivotMode ?? "auto";
    this.displayStyle = options.displayStyle ?? DEFAULT_DISPLAY_STYLE;
    this.view = withProjection(this.view, this.projection);

    // Neutral lights: the colours of the surfaces come from the style, the strengths from its lighting (applyStyle).
    this.hemisphere = new THREE.HemisphereLight(new THREE.Color().setScalar(1), new THREE.Color().setScalar(1), 1);
    this.hemisphere.position.set(...SKY_DIRECTION);
    this.keyLight = new THREE.DirectionalLight(new THREE.Color().setScalar(1), 1);
    this.placeKeyLight();
    this.bodyLights = lights([this.hemisphere, this.keyLight]);
    this.scene.add(this.hemisphere, this.cameraRig, this.world);
    this.analysis = new AnalysisView({
      combStyles: () => ({ tooth: this.style.analysis.combTooth, envelope: this.style.analysis.combEnvelope }),
      reversedDepth: () => this.backendInfo.reversedDepth,
      bodyIndex: (id) => this.bodies.findIndex((b) => b.data.id === id),
      style: () => this.style,
      bodies: () => this.bodies.map((b) => this.bakedOf(b)),
      cut: () => this.cutPlane(),
      isCut: (id) => this.cutsBody(id),
      faceOpacity: (id) => (this.look().faces === "shaded" ? (this.bodies.find((b) => b.data.id === id)?.opacity ?? 0) : 0),
      pixelRatio: () => this.renderer.getPixelRatio(),
    });
    this.cutGroup.clippingPlanes = [this.clipPlane];
    this.cutGroup.clipShadows = true;
    // The pass for ambient occlusion and reflections looks at its own layer only: a group outside it would leave its bodies uncut there.
    this.cutGroup.layers.enable(PREPASS_LAYER);
    this.cutGroup.enabled = false;
    this.cutGroup.add(this.analysis.cutGroup, this.cutBodyGroup, this.cutPreviewGroup, this.cutThreads.group, this.cutHighlightGroup);
    this.world.add(this.cutGroup, this.capGroup, this.sectionView.group, this.analysis.group, this.bodyGroup, this.previewBodyGroup, this.threads.group, this.previewGroup, this.sketchGroup, this.planeGroup, this.highlightGroup, this.grid.group, this.axes.group, this.construction.group, this.originPointRing.group, this.originPointDisc.group, this.vertexHalo.group, this.vertexDisc.group, this.sketchLayerGroup, this.profileLayer.group, this.handleView.group, this.moveView.group, this.pasteView.group, this.guideView.group);

    // The ground shadow: a square that shows nothing but the shadow, and its light. Both are added when the option is on.
    this.groundMaterial = new THREE.ShadowNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: FACE_OFFSET_FACTOR, polygonOffsetUnits: FACE_OFFSET_UNITS });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.groundMaterial);
    this.ground.receiveShadow = true;
    this.ground.frustumCulled = false;
    // Drawn before the other translucent things (planes, highlights, translucent bodies) so they lie over the shadow.
    this.ground.renderOrder = 0.5;
    this.groundProxyMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    this.groundProxy = new THREE.Mesh(this.ground.geometry, this.groundProxyMaterial);
    this.groundProxy.frustumCulled = false;
    this.groundProxy.layers.set(PREPASS_LAYER);
    this.applyDepthSlots();
    this.shadowLight.castShadow = true;
    this.shadowLight.shadow.autoUpdate = false;
    this.shadowLight.shadow.bias = 0;
    this.shadowLight.shadow.normalBias = 0;
    this.sketchLayerImpl = new ThreeSketchLayer({
      group: this.sketchLayerGroup,
      getView: () => this.view,
      getLens: () => this.lens,
      getStyle: () => this.style,
      requestRender: () => this.requestRender(),
      moveTo: (view, animate) => this.moveTo(view, animate),
      setGridFrame: (frame) => {
        this.grid.setFrame(frame);
        this.applyOriginVisibility();
      },
    });

    this.previewMaterial = this.makeBodyMaterial(this.style.preview.fill, true, 0);
    // Pushed back like the shaded faces, so the edges on them still win.
    this.depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    // The depth test stays on with the function "always": WebGL does not write depth at all while the test is off (WebGPU does).
    this.resetMaterial = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, side: THREE.DoubleSide });
    const clip = modelViewProjection as unknown as THREE.Node<"vec4">;
    this.resetMaterial.vertexNode = vec4(clip.x, clip.y, clip.w.mul(this.farDepth), clip.w);
    this.farDepth.value = this.backendInfo.reversedDepth ? 0 : 1;

    this.bindCanvas(canvas);
    this.watchRenderer(renderer);
    this.watchPixelRatio();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.applyStyle();
    if (options.graphics) this.applyGraphics(normalizeGraphics(options.graphics));
    this.resize();
  }

  get canvas(): HTMLCanvasElement {
    return this.canvasElement;
  }

  get backend(): BackendInfo {
    return this.backendInfo;
  }

  /** The pointer and wheel listeners of a canvas; they end with canvasAbort (or with the viewport). */
  private bindCanvas(canvas: HTMLCanvasElement): void {
    this.canvasAbort = new AbortController();
    const signal = AbortSignal.any([this.abort.signal, this.canvasAbort.signal]);
    const opts = { signal };
    canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e), opts);
    canvas.addEventListener("pointermove", (e) => this.onPointerMove(e), opts);
    canvas.addEventListener("pointerup", (e) => this.onPointerUp(e), opts);
    canvas.addEventListener("pointercancel", (e) => this.endPointer(e), opts);
    canvas.addEventListener("pointerleave", (e) => this.onPointerLeave(e), opts);
    canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false, signal });
    // Without this the middle button starts the browser's auto-scroll.
    canvas.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }, opts);
    canvas.addEventListener("contextmenu", (e) => this.onContextMenu(e), opts);
  }

  // --- style ----------------------------------------------------------------------------------------------------

  /** What every body material has in common. */
  private bodyParameters(preview: boolean): THREE.MeshStandardNodeMaterialParameters {
    return {
      metalness: 0,
      side: THREE.DoubleSide,
      transparent: preview,
      // A preview's opacity comes from the style (applyStyle sets it before the first frame).
      opacity: 1,
      depthWrite: !preview,
      // A body is pushed back a little so the edge lines lying on it are not eaten by it. A preview does not write depth and its
      // edges are lines that are not hidden by it, but its cap often lies exactly on a face of a body (extruding from a face):
      // it is pulled forward so that it wins over that face on every pixel instead of flickering with it.
      polygonOffset: true,
      polygonOffsetFactor: preview ? -2 : FACE_OFFSET_FACTOR,
      polygonOffsetUnits: preview ? -2 : FACE_OFFSET_UNITS,
    };
  }

  /** `index` is the body's place in the list: it picks its own depth offset, so coplanar faces of two bodies never flicker (depth.ts). */
  private makeBodyMaterial(color: string, preview: boolean, index: number): BodyMaterial {
    const material = new BodyMaterial(this.tone, this.glassRoom, this.bodyLights, { ...this.bodyParameters(preview), color, roughness: this.style.lighting.roughness });
    // Each body in its own depth slot, pushed back by it in the vertex shader; the preview stays in slot 0 (depth.ts).
    if (!preview) setDepthSlot(material, bodyDepthSlot(index), this.backendInfo.reversedDepth);
    setReflect(material, this.style.lighting.reflectionBody);
    return material;
  }

  /** The depth slots of the grid, the ground and every body for the renderer's depth buffer (again after a recovery may change it). */
  private applyDepthSlots(): void {
    const reversed = this.backendInfo.reversedDepth;
    this.grid.setReversedDepth(reversed);
    this.axes.setReversedDepth(reversed);
    this.construction.setReversedDepth(reversed);
    for (const threads of [this.threads, this.cutThreads]) threads.setReversedDepth(reversed);
    this.farDepth.value = reversed ? 0 : 1;
    setDepthSlot(this.groundMaterial, GRID_DEPTH_SLOT, reversed);
    setDepthSlot(this.groundProxyMaterial, GRID_DEPTH_SLOT, reversed);
    this.bodies.forEach((b, i) => {
      if (!b.preview) for (const m of this.materialsOf(b)) setDepthSlot(m, bodyDepthSlot(i), reversed);
      this.styleCap(b, i);
    });
    this.batchesStale = true;
  }

  /** The look that is drawn now: the display style's, or the see-through look while the key is held. Picking never asks this one. */
  private look(): DisplayLook {
    return drawnLook(this.displayStyle, this.seeThrough);
  }

  /**
   * The opacity of a body without the see-through look: its own (setBodyOpacity), or at most the pale one. A body of glass from the library is clear by
   * itself (materials/glass.ts) and only gets clearer with its own.
   */
  private restOpacity(b: BodyView): number {
    const own = (b.look?.body?.clear === undefined ? b.opacity : b.opacity * CLEAR_OPACITY) * b.fade;
    return !b.preview && this.pale.bodies.has(b.data.id) ? paleOpacity(own) : own;
  }

  /**
   * What a material of a translucent body is as glass; undefined: it is drawn plain. A pale body is only a hint of what is around and stays plain. A face
   * with a look of its own on a body of clear glass is glass only when it is so itself: a print on a pane is not.
   */
  private slotGlass(b: BodyView, slot: number): GlassKind | undefined {
    if (this.pale.bodies.has(b.data.id)) return undefined;
    const look = slot > 0 ? b.slots?.extras[slot - 1] : b.look?.body;
    return look?.clear !== undefined || b.opacity < 1 ? look?.glass : undefined;
  }

  /** The opacity a material of a body is drawn with: the one of the body; what is not clear itself on a body of clear glass keeps the one the user gave the body. */
  private slotOpacity(b: BodyView, slot: number): number {
    const shown = this.shownOpacity(b);
    if (slot === 0 || b.look?.body?.clear === undefined) return shown;
    if (b.slots?.extras[slot - 1]?.clear !== undefined || this.seeThrough || this.pale.bodies.has(b.data.id)) return shown;
    return b.opacity * b.fade;
  }

  /** The cut edges of a body that is drawn as glass (glass.ts, edgeShares), worked out once per mesh. */
  private markGlassEdges(b: BodyView): void {
    for (const g of b.holes ? [b.geometry, b.holes.geometry] : [b.geometry]) b.share.markGlassEdges(g);
  }

  /** The opacity a body is drawn with: the one at rest, or at most the see-through opacity while that look holds. */
  private shownOpacity(b: BodyView): number {
    return b.preview || !this.seeThrough ? this.restOpacity(b) : seeThroughOpacity(this.restOpacity(b));
  }

  /**
   * Opaque, translucent or ghost. A translucent body writes no depth and is drawn back faces first, then front faces (three.js does both
   * passes). A ghost (the see-through look) is drawn in the opaque pass between the hidden and the visible edges, blended over everything
   * (no depth test, no depth write), so every layer of every body shows through the ones in front and no face tints a visible edge; the
   * depth it needs for telling visible from hidden edges comes from the extra passes of applyDisplayTo (ghostPasses).
   */
  private applyBodyOpacity(b: BodyView): void {
    if (b.preview) return;
    this.batchesStale = true;
    const mode: FaceMode = this.seeThrough ? "ghost" : this.restOpacity(b) < 1 ? "translucent" : "opaque";
    const materials = this.materialsOf(b);
    if (b.faceMode !== mode) {
      b.faceMode = mode;
      for (const m of materials) setFaceMode(m, mode, m.glass !== "");
    }
    // Every material is as opaque as the body, whatever its own colour: the translucent blend works on the colour the face has.
    materials.forEach((m, i) => {
      const glass = mode === "translucent" ? this.slotGlass(b, i) : undefined;
      const shading = glass === undefined ? "" : this.graphics.environment ? "full" : "simple";
      if (m.glass !== shading) {
        if ((m.glass === "") !== (shading === "")) setFaceMode(m, mode, shading !== "");
        m.glass = shading;
        m.needsUpdate = true;
      }
      if (glass === undefined) {
        m.opacity = mode === "opaque" ? 1 : linearAlpha(this.slotColour(b, i), this.style.background, this.slotOpacity(b, i));
        return;
      }
      // The glass shader works out what it covers from the opacity itself.
      m.opacity = 1;
      m.setGlassValues(glass, this.slotOpacity(b, i));
      this.markGlassEdges(b);
    });
    if (mode === "opaque") b.mesh.renderOrder = 0;
    const kind = mode === "translucent" ? this.slotGlass(b, 0) : undefined;
    const { r, g, b: blue } = b.material.color;
    const shadow = kind === undefined ? null : glassShadow({ color: [r, g, blue], kind, roughness: b.material.roughness, opacity: this.slotOpacity(b, 0) });
    if (shadow?.face !== b.glassShadow?.face || shadow?.edge !== b.glassShadow?.edge) {
      b.glassShadow = shadow;
      this.shadowStale = true;
    }
    this.applyCapOpacity(b);
    // The visible edges of a translucent body write depth, so its faces (drawn after them) do not tint them; the edges at its back
    // lie behind its front faces and are seen through them, tinted. A ghost needs none of that: the visible edges come after its faces.
    b.edgeLayer?.setWritesDepth(mode === "translucent");
    b.silhouetteLayer?.setWritesDepth(mode === "translucent");
    this.updatePrepassLayer(b);
    this.updateInside(b);
  }

  /**
   * Whether the inside of a body can be seen: through its faces, where the section cuts it, or through a hole in the surface of a mesh file. The bodies of
   * the engine are closed solids. See BodyMaterial.insideVisible.
   */
  private updateInside(b: BodyView): void {
    if (b.preview) return;
    this.batchesStale = true;
    const inside = b.faceMode !== "opaque" || b.data.mesh === true || this.isCut(b) ? 1 : 0;
    for (const m of this.materialsOf(b)) m.insideVisible = inside;
  }

  /** The closed cut of a body is as opaque as the body, in its own colour. */
  private applyCapOpacity(b: BodyView): void {
    const cap = b.cap;
    if (!cap) return;
    const m = cap.material;
    if (cap.mode !== b.faceMode) {
      cap.mode = b.faceMode;
      setFaceMode(m, b.faceMode);
    }
    // The cut through glass shows massive matter, so it covers more than the faces of the pane.
    const opacity = b.material.glass === "" ? this.shownOpacity(b) : Math.max(this.shownOpacity(b), GLASS.cut);
    m.opacity = b.faceMode === "opaque" ? 1 : linearAlpha(`#${m.color.getHexString()}`, this.style.background, opacity);
    if (b.faceMode === "opaque") cap.mesh.renderOrder = 0;
    cap.setWritesDepth(b.faceMode === "translucent");
  }

  /** Opaque shaded bodies take part in the depth and normal pass of ambient occlusion and reflections. */
  private updatePrepassLayer(b: BodyView): void {
    const on = !b.preview && this.shownOpacity(b) >= 1 && this.look().faces === "shaded";
    for (const mesh of b.cap ? [b.mesh, b.cap.mesh] : [b.mesh]) {
      if (on) mesh.layers.enable(PREPASS_LAYER);
      else mesh.layers.disable(PREPASS_LAYER);
    }
  }

  setSeeThrough(on: boolean): void {
    if (on === this.seeThrough) return;
    this.seeThrough = on;
    for (const b of this.bodies) {
      this.applyBodyOpacity(b);
      this.applyDisplayTo(b);
    }
    this.facesChanged();
    // The ground shadow rests while the look holds and is made again (once) when it ends.
    this.updateGround();
    this.configureRest();
    this.requestRender();
  }

  /** Which faces are shown, or how opaque, changed: the colours on them, the veils over them and the closed cuts under the veils follow. */
  private facesChanged(): void {
    this.analysis.setSurfacesVisible(this.look().faces === "shaded");
    this.analysis.shownChanged();
    this.bodies.forEach((b, i) => this.styleCap(b, i));
  }

  getSeeThrough(): boolean {
    return this.seeThrough;
  }

  setBodyOpacity(bodyId: string, opacity: number): void {
    const b = this.bodies.find((x) => x.data.id === bodyId);
    if (!b) return;
    const next = bodyOpacity(opacity);
    if (next === b.opacity) return;
    b.opacity = next;
    this.applyBodyOpacity(b);
    this.analysis.shownChanged();
    this.requestRender();
  }

  setLiveFades(fades: ReadonlyMap<string, number> | null): void {
    let changed = false, cameOrWent = false;
    for (const b of this.bodies) {
      const to = bodyOpacity(fades?.get(b.data.id));
      if (to === b.fade) continue;
      const crossed = (b.fade === 0) !== (to === 0);
      // Only a body that starts or ends to fade is one the chunks have to know about; on the way they do not draw it.
      const stale = this.batchesStale || (b.fade === 1) !== (to === 1);
      b.fade = to;
      this.applyBodyOpacity(b);
      this.fadeLines(b);
      this.batchesStale = stale;
      if (crossed) this.applyDisplayTo(b);
      changed = true;
      cameOrWent ||= crossed;
    }
    if (!changed) return;
    if (cameOrWent) {
      this.shareThreads();
      this.updateGround();
      this.clearHits();
    }
    this.analysis.shownChanged();
    this.requestRender();
  }

  /** The lines of a body are as faint as it is for the moment; its own opacity leaves them as they are. */
  private fadeLines(b: BodyView): void {
    for (const l of [b.edgeLayer, b.hiddenLayer, b.silhouetteLayer, b.silhouetteHiddenLayer]) l?.setOpacity(b.fade);
  }

  setPale(pale: PaleContent): void {
    if (samePale(pale, this.pale)) return;
    const before = this.pale;
    this.pale = pale;
    for (const b of this.bodies) {
      if (before.bodies.has(b.data.id) === pale.bodies.has(b.data.id)) continue;
      this.applyBodyOpacity(b);
      this.styleBodyLines(b);
    }
    for (const sk of this.sketches) if (before.sketches.has(sk.data.id) !== pale.sketches.has(sk.data.id)) this.styleSketchLines(sk);
    this.facesChanged();
    this.updateGround();
    this.requestRender();
  }

  getBodyOpacity(bodyId: string): number | null {
    return this.bodies.find((x) => x.data.id === bodyId)?.opacity ?? null;
  }

  // --- appearance -----------------------------------------------------------------------------------------------

  /**
   * The appearance of the bodies by body id: a body in the map is drawn with its look (its own on every face, other looks on single faces), one
   * that is not in the map follows the theme's colour. The map replaces the one before; nothing is uploaded again and no shader is made per colour.
   * What lies over a look keeps lying over it: a command's preview, the colour of an analysis, the tint of hovering and selecting, the see-through
   * look, the translucency of the body, and the paleness of inactive components all work on the material this sets up.
   */
  setBodyLooks(looks: ReadonlyMap<string, BodyViewLook>): void {
    // Which pictures are shown only changes with a look that has one, before or after.
    const pictures = this.bodies.some((b) => hasPicture(b.look));
    this.bodyLooks = looks;
    let changed = false;
    this.bodies.forEach((b, i) => {
      const next = looks.get(b.data.id) ?? null;
      if (sameViewLook(b.look, next)) return;
      this.applyLook(b, next, i);
      changed = true;
    });
    if (!changed) return;
    if (pictures) this.repaintPictures();
    this.highlightDirty = true;
    this.requestRender();
  }

  setSurfacePictures(source: SurfacePixelSource | null): void {
    this.surfaceTextures.setSource(source);
  }

  /** Puts the pictures that are there now on every body that shows one. */
  private repaintPictures(): void {
    if (this.disposed) return;
    this.surfaceTextures.begin();
    for (const b of this.bodies) if (hasPicture(b.look)) this.paintBody(b);
    this.surfaceTextures.end();
    this.requestRender();
  }

  /** The look the body is drawn with now (null: the theme's colour). */
  getBodyLook(bodyId: string): BodyViewLook | null {
    return this.bodies.find((x) => x.data.id === bodyId)?.look ?? null;
  }

  /** Every material of a body, its own first. A preview body has the shared preview material only. */
  private materialsOf(b: BodyView): BodyMaterial[] {
    return b.materialList;
  }

  /** What the mesh of a body is drawn with: one material, or the list while faces have looks of their own (the groups of its geometry name the places). */
  private faceMaterialOf(b: BodyView): BodyMaterial | BodyMaterial[] {
    return b.extraMaterials.length > 0 ? b.materialList : b.material;
  }

  /** The colour a material of a body shows: slot 0 the body's own look, else the colour the data brings, else the theme's; a further slot the look of its faces. */
  private slotColour(b: BodyView, slot: number): string {
    if (slot > 0) return b.slots?.extras[slot - 1]?.color ?? this.plainColour();
    return b.look?.body?.color ?? b.data.color ?? this.plainColour();
  }

  /** The colour the marks of a body's edges are told apart from: the look of the face when it has one of its own, else the body's. */
  private markedColour(b: BodyView, faceId?: number): string {
    const own = faceId === undefined ? undefined : b.look?.faces.get(faceId);
    return own?.color ?? this.slotColour(b, 0);
  }

  /** The metalness of what the tint of a marked face lies on (0 for a body without a look): a metal is seen brighter than its colour (selection-tint.ts). */
  private markedMetalness(b: BodyView, faceId?: number): number {
    const own = faceId === undefined ? undefined : b.look?.faces.get(faceId);
    return own?.metalness ?? b.look?.body?.metalness ?? 0;
  }

  /** A body without a colour of its own. */
  private plainColour(): string {
    return this.pictureLook?.body.color ?? this.style.body.left;
  }

  private lookDefaults(): LookDefaults {
    const l = this.style.lighting;
    return { color: this.plainColour(), roughness: this.pictureLook?.body.roughness ?? l.roughness, environment: this.pictureLook?.surroundings ?? l.environment };
  }

  /** Gives every material of the body the values of its look, or the theme's where it has none. Only values change (see paintMaterial). */
  private paintBody(b: BodyView): void {
    if (b.preview) return;
    this.batchesStale = true;
    const defaults = this.lookDefaults();
    const renderer = this.graphicsState === "ok" ? this.renderer : null;
    const own: AppearanceLook | null = b.look?.body ?? (b.data.color === undefined ? null : { color: b.data.color, metalness: 0, roughness: defaults.roughness });
    // The theme's reflection strength is made for its own body surface; an appearance says itself how smooth it is.
    const reflect = this.style.lighting.reflectionBody;
    const paint = (m: BodyMaterial, look: AppearanceLook | null, share: number): void => {
      // Without a renderer it gets no surroundings of its own, so what mirrors has the picture like everything else.
      paintMaterial(m, look, defaults, this.lookEnvironment, this.photo ? null : renderer, this.surfaceTextures);
      m.setAnchor(b.share.anchor);
      setReflect(m, reflect * share);
    };
    paint(b.material, own, b.look?.body ? reflectionShare(b.look.body.roughness) : 1);
    b.extraMaterials.forEach((m, i) => {
      const look = b.slots?.extras[i] ?? null;
      paint(m, look, look ? reflectionShare(look.roughness) : 1);
    });
  }

  /**
   * Makes the body draw with a look: one material per different look of its faces (made here, freed when no face needs it), the groups of the
   * geometry that tell which triangles use which, and the values of every material. The engine meshes every face on its own, so a face is a
   * run of triangles that shares no corner with another face and can take a material alone.
   */
  private applyLook(b: BodyView, look: BodyViewLook | null, index: number): void {
    if (b.preview) return;
    b.look = look !== null && hasAppearance(look) ? look : null;
    const slots = b.look && b.look.faces.size > 0 ? lookSlots(b.look) : null;
    const want = slots?.extras.length ?? 0;
    const grew = b.extraMaterials.length < want;
    while (b.extraMaterials.length < want) {
      const m = this.makeBodyMaterial(this.style.body.left, false, index);
      // A new material starts like the body is drawn now (solid, translucent or ghost).
      if (b.faceMode !== "opaque") setFaceMode(m, b.faceMode);
      b.extraMaterials.push(m);
    }
    const shrank = b.extraMaterials.length > want;
    while (b.extraMaterials.length > want) b.extraMaterials.pop()!.dispose();
    b.slots = want > 0 ? slots : null;
    if (grew || shrank || b.materialList.length !== b.extraMaterials.length + 1) b.materialList = [b.material, ...b.extraMaterials];
    this.paintBody(b);
    this.applyGroups(b);
    this.applyBodyOpacity(b);
    this.applyDisplayTo(b);
  }

  /** The groups of the body's geometries (the whole one and the one without the faces an analysis replaces) by its material slots. */
  private applyGroups(b: BodyView): void {
    setGroups(b.geometry, b.slots ? groupsFor(b.data.faceIds, b.slots) : undefined);
    if (b.holes) setGroups(b.holes.geometry, b.slots ? groupsFor(b.holes.faceIds, b.slots) : undefined);
  }

  // --- graphics options -----------------------------------------------------------------------------------------

  setGraphics(options: Partial<GraphicsOptions>): void {
    const next = normalizeGraphics(options, this.graphics);
    if (graphicsEqual(next, this.graphics)) return;
    this.applyGraphics(next);
    this.requestRender();
  }

  getGraphics(): GraphicsOptions {
    return { ...this.graphics };
  }

  private applyGraphics(next: GraphicsOptions): void {
    const before = this.graphics;
    this.graphics = next;
    if (next.environment !== before.environment || (next.environment && !this.environmentTarget)) this.updateEnvironment();
    if (next.resolutionScale !== before.resolutionScale) {
      this.syncPixelRatio();
      this.sketchLayerImpl?.cameraChanged();
    }
    if (next.shadowMapSize !== before.shadowMapSize) {
      const shadow = this.shadowLight.shadow;
      shadow.mapSize.set(next.shadowMapSize, next.shadowMapSize);
      // three.js makes a new map at the new size on the next shadow render.
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.applyLighting();
    // Glass mirrors a simpler room on the lowest level.
    if (next.environment !== before.environment) for (const b of this.bodies) this.applyBodyOpacity(b);
    this.updateGround();
    this.configureRest();
    this.updatePipeline();
  }

  /** Rest frames for the options; ambient occlusion and reflections count only where faces are shaded (draw switches them off otherwise). */
  private configureRest(): void {
    const g = this.graphics;
    const shaded = this.look().faces === "shaded";
    this.rest.configure(g.restSamples, (g.ambientOcclusion || g.reflections) && shaded);
  }

  /** Creates or frees the rest pipeline as the options need it; any change starts the rest image again. */
  private updatePipeline(): void {
    const want = needsRestPipeline(this.graphics) && this.graphicsState === "ok";
    if (want && !this.pipeline) this.pipeline = new RestPipeline(this.renderer, this.scene);
    else if (!want && this.pipeline) {
      this.pipeline.dispose();
      this.pipeline = null;
    }
    if (!this.pipeline) this.clearRestTimer();
    this.rest.invalidate();
  }

  private clearRestTimer(): void {
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.restTimer = null;
  }

  /** Light strengths, roughness and the tone curve from the style's lighting and the graphics options. */
  private applyLighting(): void {
    const l = this.style.lighting;
    const env = this.graphics.environment && this.environmentTarget !== null;
    const look = this.pictureLook;
    if (look) {
      this.hemisphere.intensity = 1;
      this.hemisphere.color.setRGB(...look.sky);
      this.hemisphere.groundColor.setRGB(...look.skyGround);
      this.keyLight.intensity = 1;
      this.keyLight.color.setRGB(...look.lamp.light);
    } else {
      this.hemisphere.intensity = env ? l.environmentSky : l.sky;
      this.hemisphere.color.setScalar(1);
      this.hemisphere.groundColor.setScalar(l.skyGround);
      this.keyLight.intensity = env ? l.environmentKey : l.key;
      this.keyLight.color.setScalar(1);
    }
    this.placeKeyLight();
    // The light of the room would come on top of that of the picture.
    this.scene.environmentIntensity = look ? (look.photo?.strength ?? 0) : l.environment;
    this.applyPhoto();
    this.tone.enabled.value = look || this.graphics.toneMapping ? 1 : 0;
    this.tone.exposure.value = look?.exposure ?? l.exposure;
    this.applyBackground();
    // The theme's roughness is the default of a body without an appearance; a look keeps its own.
    for (const b of this.bodies) this.paintBody(b);
    setReflect(this.groundProxyMaterial, l.reflectionGround);
    this.previewMaterial.roughness = l.roughness;
    for (const light of this.shadowLights()) light.shadow.radius = l.shadowRadius;
    // The shadow's colour is the view colour darkened (its hue stays the theme's), its strength the theme's.
    this.groundMaterial.color.set(this.background()).multiplyScalar(l.shadowTint);
    this.groundMaterial.opacity = l.shadowOpacity;
  }

  private background(): string {
    return this.pictureLook?.background ?? this.style.background;
  }

  private applyBackground(): void {
    const seeThrough = this.pictureLook !== null && this.pictureLook.background === null;
    this.squares?.dispose();
    this.squares = seeThrough ? makeSquares(this.style.background, this.lens) : null;
    this.scene.background = this.squares ?? new THREE.Color(this.background());
    this.scene.backgroundNode = this.photo && this.pictureLook?.photo?.shown ? this.photo.surroundings.background : null;
  }

  private lookAtPhoto({ x, y, z, w }: THREE.Quaternion): void {
    const half = tanHalfFov(this.lens);
    this.photo?.surroundings.look([x, y, z, w], (half * this.lens.width) / this.lens.height, half);
  }

  /** Makes the picture that gives the light when there is one, and takes it away when there is none. */
  private applyPhoto(): void {
    const wanted = this.pictureLook?.photo;
    if (this.photo && this.photo.data !== wanted?.data) {
      this.scene.backgroundNode = null;
      this.photo.surroundings.dispose();
      this.photo = null;
    }
    if (wanted) {
      this.photo ??= { data: wanted.data, surroundings: new PhotoSurroundings(wanted) };
      this.photo.surroundings.set(wanted.strength, photoTurn(wanted.rotation, this.sky));
    }
    const light = this.photo ? (this.graphicsState === "ok" ? this.photo.surroundings.environment(this.renderer) : null) : (this.environmentTarget?.texture ?? null);
    if (this.scene.environment !== light) this.scene.environment = light;
    this.turnSky();
  }

  /** The lamp of the view travels with the camera; that of a picture stands in the room, so its direction shows while the camera turns. */
  private placeKeyLight(): void {
    const look = this.pictureLook;
    const parent = look ? this.scene : this.cameraRig;
    if (this.keyLight.parent !== parent) parent.add(this.keyLight, this.keyLight.target);
    if (look) {
      this.keyLight.position.set(...look.lamp.direction);
      this.keyLight.target.position.set(0, 0, 0);
    } else {
      this.keyLight.position.set(-0.5, 0.35, 1); // in camera space: from the upper left
      this.keyLight.target.position.set(0, 0, -1);
    }
  }

  setLights(given: readonly ViewLight[]): void {
    const had = this.viewLights !== null;
    if (!had && given.length === 0) return;
    if (given.length > 0) (this.viewLights ??= new ViewLightsNode(() => ({ x: -this.world.position.x, y: -this.world.position.y, z: -this.world.position.z }))).set(given);
    else this.viewLights = null;
    if (had !== (this.viewLights !== null)) {
      // The materials get another shader, or the one back they had without lamps.
      this.bodyLights.setLights([this.hemisphere, this.keyLight, ...(this.viewLights ? [this.viewLights as unknown as THREE.Light] : [])]);
      this.bodyLights.needsUpdate = true;
      this.scene.traverse((o) => {
        const { material } = o as THREE.Mesh;
        for (const m of Array.isArray(material) ? material : material ? [material] : []) if (m instanceof BodyMaterial) m.needsUpdate = true;
      });
    }
    this.rest.invalidate();
    this.requestRender();
  }

  setPictureLook(look: PictureLook | null): void {
    this.pictureLook = look;
    this.changeLens(look?.fovY ?? DEFAULT_FOV_Y);
    this.applyLighting();
    this.requestRender();
  }

  /** Another lens: the eye goes nearer or farther, so that what is looked at keeps its size. */
  private changeLens(fovY: number): void {
    if (fovY === this.lens.fovY) return;
    const before = tanHalfFov(this.lens);
    this.lens = { ...this.lens, fovY };
    const by = before / tanHalfFov(this.lens);
    const moved = (view: ViewState): ViewState => ({ ...view, distance: view.distance * by });
    if (this.animation) this.animation = { ...this.animation, from: moved(this.animation.from), to: moved(this.animation.to) };
    this.applyView(moved(this.view));
  }

  /** The environment light: a generated room (RoomEnvironment, no image file) filtered once into an environment map, Z up. */
  private updateEnvironment(): void {
    this.environmentTarget?.dispose();
    this.environmentTarget = null;
    if (!this.photo) this.scene.environment = null;
    if (!this.graphics.environment || this.graphicsState !== "ok") return;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    try {
      this.environmentTarget = pmrem.fromScene(room, 0.04);
      if (!this.photo) this.scene.environment = this.environmentTarget.texture;
      this.turnSky();
    } catch (error) {
      console.warn(`3D view: the environment light could not be made (${error instanceof Error ? error.message : String(error)}); the view stays without it.`);
    } finally {
      room.dispose();
      pmrem.dispose();
    }
  }

  setSky(turn: Quat): void {
    this.sky = turn;
    this.applyPhoto();
    this.requestRender();
  }

  /** The light of the sky and of the room comes from above in the document, whatever coordinates the view works in. */
  private turnSky(): void {
    this.hemisphere.position.set(...quatRotate(this.sky, SKY_DIRECTION));
    // The room is built Y-up, the document is Z-up: its ceiling lights come from above.
    const [x, y, z, w] = this.photo && this.pictureLook?.photo ? photoTurn(this.pictureLook.photo.rotation, this.sky) : quatMultiply(this.sky, quatAxisAngle([1, 0, 0], Math.PI / 2));
    this.scene.environmentRotation.setFromQuaternion(new THREE.Quaternion(x, y, z, w));
  }

  /**
   * The ground under the lowest point of the visible bodies (graphics.ts, groundPlacement) and the box of the shadow light around
   * them. Shown while the option is on, there are bodies and the display style shades faces. The shadow map is rendered again only
   * when this changes (new bodies, another style, the option): never because the camera moves.
   */
  private updateGround(): void {
    this.shadowStale = false;
    const look = this.look();
    let bounds = emptyBounds();
    for (const b of this.bodies) bounds = unionBounds(bounds, b.bounds);
    this.bodiesRadius = isEmptyBounds(bounds) ? 0 : boundsRadius(bounds);
    this.roomPlace = roomOf(bounds);
    // In the coordinates of a turned part the ground is under that part alone: the pale parts around it stand askew there, and the lowest of them says nothing.
    if (this.sky.some((c, i) => c !== IDENTITY_QUAT[i])) {
      const own = this.bodies.filter((b) => !this.pale.bodies.has(b.data.id)).reduce((box, b) => unionBounds(box, b.bounds), emptyBounds());
      if (!isEmptyBounds(own)) bounds = own;
    }
    const shaded = look.faces === "shaded" && !isEmptyBounds(bounds);
    const shadow = this.graphics.groundShadow && shaded;
    // The reflections need the ground too (it mirrors the bodies), as a stand-in that only the depth and normal pass sees.
    const mirror = this.graphics.reflections && shaded;
    const place = shadow || mirror ? groundPlacement(bounds) : null;
    this.groundPlace = place;
    let withGlass = false;
    for (const b of this.bodies) {
      // A pale body is only a hint of what is around: it throws no shadow.
      const casts = place !== null && shadow && !this.pale.bodies.has(b.data.id);
      const glass = casts ? b.glassShadow : null;
      b.mesh.castShadow = casts && glass === null;
      setGlassCaster(b.mesh, glass);
      if (glass) withGlass = true;
      if (b.cap) b.cap.mesh.castShadow = b.mesh.castShadow;
    }
    // Only solid bodies are in chunks, and those throw the full shadow.
    this.batches?.setCastShadow(place !== null && shadow);
    if (!withGlass) this.dropGlassShadow();
    if (!place || !mirror) this.groundProxy.removeFromParent();
    if (!place || !shadow) {
      this.ground.removeFromParent();
      this.shadowLight.removeFromParent();
      this.shadowLight.target.removeFromParent();
    }
    if (!place) return;
    if (mirror) {
      if (!this.groundProxy.parent) this.world.add(this.groundProxy);
      this.groundProxy.position.set(...place.center);
      this.groundProxy.scale.set(place.half, place.half, 1);
    }
    if (!shadow) return;
    if (!this.ground.parent) this.world.add(this.ground);
    if (withGlass) this.glassShadowLight ??= makeGlassShadowLight();
    this.ground.position.set(...place.center);
    this.ground.scale.set(place.half, place.half, 1);
    const f = shadowFrustum(bounds, place);
    for (const light of this.shadowLights()) {
      if (!light.parent) this.world.add(light, light.target);
      light.position.set(...f.position);
      light.target.position.set(...f.target);
      const cam = light.shadow.camera;
      cam.up.set(...f.up);
      cam.left = f.left;
      cam.right = f.right;
      cam.top = f.top;
      cam.bottom = f.bottom;
      cam.near = f.near;
      cam.far = f.far;
      cam.updateProjectionMatrix();
      light.shadow.needsUpdate = true;
    }
    if (this.glassShadowLight) {
      this.glassShadowLight.shadow.mapSize.copy(this.shadowLight.shadow.mapSize);
      this.glassShadowLight.shadow.radius = this.style.lighting.shadowRadius;
    }
  }

  /** The lights of the ground shadow: the one of the solid bodies and, while there is glass, the one of the glass. */
  private shadowLights(): THREE.DirectionalLight[] {
    return this.glassShadowLight ? [this.shadowLight, this.glassShadowLight] : [this.shadowLight];
  }

  private dropGlassShadow(): void {
    const light = this.glassShadowLight;
    if (!light) return;
    light.removeFromParent();
    light.target.removeFromParent();
    disposeGlassShadowLight(light);
    this.glassShadowLight = null;
  }

  setStyle(style: ViewportStyle): void {
    this.style = style;
    this.applyStyle();
    this.requestRender();
  }

  private applyStyle(): void {
    const s = this.style;
    this.applyBackground();
    this.previewMaterial.color.set(s.preview.fill);
    this.previewMaterial.opacity = linearAlpha(s.preview.fill, s.background, s.preview.fillOpacity);
    for (const b of this.bodies) {
      // A body without an appearance of its own follows the theme's colour; one with a look keeps it in every theme.
      this.paintBody(b);
      this.applyBodyOpacity(b);
    }
    for (const b of [...this.bodies, ...this.previewBodies]) this.styleBodyLines(b);
    this.bodies.forEach((b, i) => this.styleCap(b, i));
    this.applyLighting();
    this.profileLayer.setStyle(s);
    this.handleView.setStyle(s);
    this.sectionView.setStyle(s);
    this.moveView.setStyle(s);
    this.pasteView.setStyle(s);
    this.guideView.setStyle(s);
    this.analysis.restyle();
    for (const sk of [...this.sketches, ...this.previewSketches]) this.styleSketchLines(sk);
    this.grid.invalidate();
    this.axes.invalidate();
    this.construction.invalidate();
    for (const threads of [this.threads, this.cutThreads]) threads.invalidate();
    this.styleOriginPoint();
    this.rebuildPlanes();
    this.highlightDirty = true;
    this.sketchLayerImpl?.styleChanged();
  }

  setNavigationPreset(preset: NavigationPreset): void {
    this.preset = preset;
  }

  setWheelZoomDirection(direction: WheelZoomDirection): void {
    this.wheelZoomDirection = direction;
  }

  setReducedMotion(mode: boolean | "auto"): void {
    this.reducedMotion = mode;
  }

  private motionReduced(): boolean {
    if (this.reducedMotion !== "auto") return this.reducedMotion;
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // --- content --------------------------------------------------------------------------------------------------

  /** Puts a body somewhere: everything that is drawn of it, and everything that was worked out for where it was. Uploads nothing. */
  private placeBody(b: BodyView, at: At): void {
    b.at = at;
    b.bounds = at === b.rest ? b.restBounds : boundsOut(at, b.share.bounds);
    b.baked = null;
    b.shape = null;
    b.cutFor = null;
    if (b.silhouetteDash) b.silhouetteDash.seenFrom = null;
    const position = pointOut(at, b.share.anchor), turn = at?.turn ?? IDENTITY_QUAT;
    for (const o of [b.mesh, b.ghost?.depth, b.ghost?.reset]) {
      o?.position.set(...position);
      o?.quaternion.set(...turn);
    }
    for (const l of [b.edgeLayer, b.hiddenLayer, b.silhouetteLayer, b.silhouetteHiddenLayer]) l?.place(at);
  }

  /** Where a body belongs, with the tight box around it there. False when that is where it was. */
  private restAt(b: BodyView, at: At): boolean {
    if (samePlace(b.rest, at)) return false;
    b.rest = at;
    b.restBounds = tightBoundsOut(at, b.data.positions, b.share.bounds);
    return true;
  }

  private bakedOf(b: BodyView): BodyData {
    return b.at ? (b.baked ??= bakedBody({ ...b.data, at: b.at })) : b.data;
  }

  setLivePlacements(placements: ReadonlyMap<string, Placement> | null): void {
    let moved = false;
    for (const b of this.bodies) {
      const to = placements?.get(b.data.id);
      if (to === undefined ? !b.live : b.live && samePlace(b.at, to)) continue;
      // A body that starts to move leaves its chunk, one that comes to rest may join one again. In between the chunks have nothing to do with it, except in a view
      // that draws single pictures: there they follow it.
      if (this.picture || b.live !== (to !== undefined)) this.batchesStale = true;
      b.live = to !== undefined;
      this.placeBody(b, to ?? b.rest);
      moved = true;
    }
    if (!moved) return;
    if (this.cutPlane()) this.applySection();
    this.shareThreads();
    this.updateGround();
    for (const place of this.highlightPlaces) place();
    this.clearHits();
    this.requestRender();
  }

  setBodies(bodies: readonly BodyData[]): void {
    this.contentEpoch++;
    // A body that comes with the arrays it had keeps its buffers: a change of one body beside a large mesh does not touch the mesh.
    const kept = keptBodies(this.bodies, bodies);
    const stays = new Set(kept);
    const gone = this.bodies.filter((b) => !stays.has(b));
    this.disposeBodies(gone);
    this.bodies = this.bodies.filter((b) => stays.has(b));
    this.bodies = bodies.map((data, i) => {
      const known = kept[i];
      return known ? this.keepBody(known, data, i) : this.makeBody(data, this.bodyGroup, false, i);
    });
    // The pictures nobody shows any more are freed.
    if (gone.some((b) => hasPicture(b.look))) this.repaintPictures();
    this.batchesStale = true;
    this.askForTrees(this.bodies.filter((b) => !stays.has(b)));
    this.analysis.refreshDepthSlots();
    this.applySection();
    this.updateGround();
    this.afterContentChange();
  }

  setSketches(sketches: readonly SketchData[]): void {
    this.disposeSketches(this.sketches);
    this.sketches = sketches.map((s) => this.makeSketch(s, this.sketchGroup, ORDER.sketch));
    this.afterContentChange();
  }

  setAnalysis(content: AnalysisContent | null): void {
    this.analysis.set(content);
    const covers = content?.surfaces ?? [];
    // While only the plane of a section moves the colours are the same: the faces they replace need no second look.
    const sameCovers = covers.length === this.analysisCovers.length && covers.every((c, i) => c === this.analysisCovers[i]);
    this.analysisCovers = covers;
    if (!sameCovers) for (const b of this.bodies) this.applyDisplayTo(b);
    this.analysis.setSurfacesVisible(this.look().faces === "shaded");
    // The closed cuts of the bodies whose faces are faded are faded with them.
    const faded = new Set((content?.volumes ?? []).flatMap((v) => v.bodies));
    if (faded.size !== this.fadedBodies.size || [...faded].some((id) => !this.fadedBodies.has(id))) {
      this.fadedBodies = faded;
      this.bodies.forEach((b, i) => this.styleCap(b, i));
    }
    const section = content?.sections?.[0] ?? null;
    if (section !== this.section) {
      this.section = section;
      this.applySection();
      // What "Durch auswählen" found may be hidden now, or lie behind something else.
      this.clearHits();
    }
    this.requestRender();
  }

  // --- the section ----------------------------------------------------------------------------------------------

  /** The plane this view is cut at now; null without a section and while the view has switched it off. */
  private cutPlane(): CutPlane | null {
    return this.sectionOn ? this.section : null;
  }

  /** Whether the section cuts the body with this id: one of the model, one a dialog shows a preview of, or one it is about to add. */
  private cutsBody(id: string): boolean {
    return this.cutPlane() !== null && this.section !== null && sectionCuts(this.section, id);
  }

  private isCut(b: BodyView): boolean {
    return this.cutsBody(b.data.id);
  }

  /** Brings everything that depends on the section up to date: which bodies hang under the clipping group, the closed cuts, the shadow, and what picking sees. */
  private applySection(): void {
    const plane = this.cutPlane();
    this.cutGroup.enabled = plane !== null;
    this.bodies.forEach((b, i) => {
      b.shape = null;
      const cut = this.isCut(b);
      this.updateInside(b);
      this.hangBody(b);
      if (!cut || !plane) {
        b.cap?.set(null);
        b.cutFor = null;
        return;
      }
      if (b.cutFor === this.section) return;
      b.cutFor = this.section;
      const isNew = b.cap === null;
      b.cap ??= new CapView({ edge: ORDER.bodyEdges, hidden: ORDER.hiddenEdges });
      const filled = b.cap.filled;
      // Cut in the coordinates of the body, but written in the directions the plane has in the world, so the hatching of all bodies is one pattern.
      const { u, v } = planeAxes(plane.normal);
      const outline = outlineOf(b.data, b.share.bounds, planeIn(b.at, plane), this.section!.showCap, { u: directionIn(b.at, u), v: directionIn(b.at, v) });
      b.cap.set(outline && outlineOut(b.at, outline));
      if (isNew) {
        this.capGroup.add(b.cap.group);
        b.cap.mesh.castShadow = b.mesh.castShadow;
        this.styleCap(b, i);
      }
      if (isNew || filled !== b.cap.filled) this.showCap(b);
    });
    this.placePreviews();
    this.shareThreads();
    this.analysis.shownChanged();
    if (this.groundPlace) for (const light of this.shadowLights()) light.shadow.needsUpdate = true;
    // The marks of faces and edges are cut by the same plane: only which bodies are cut, and the corners, need them made again. Dragging the plane does not.
    const key = plane ? this.pickBodies().filter((b) => this.isCut(b)).map((b) => b.data.id).join("|") : null;
    if (key !== this.markedCut || [...this.selection, this.hover].some((r) => r?.kind === "vertex")) this.highlightDirty = true;
    this.markedCut = key;
  }

  /** The group a body of the model hangs in when it is drawn alone. */
  private groupOf(b: BodyView): THREE.Group {
    return this.isCut(b) ? this.cutBodyGroup : this.bodyGroup;
  }

  /**
   * Hangs everything a body is drawn with where it belongs: under the clipping group while the section cuts it, aside what a chunk draws for it, and aside the layers
   * of hidden lines while the display style shows none (every object in the scene costs time in every frame, also an invisible one).
   */
  private hangBody(b: BodyView): void {
    const group = this.groupOf(b), look = this.look(), batches = this.batches;
    const hang = (object: THREE.Object3D | undefined, away: boolean): void => {
      const parent = away ? this.restingGroup : group;
      if (object && object.parent !== parent) parent.add(object);
    };
    const inChunk = batches?.inMesh(b) === true;
    hang(b.mesh, inChunk && (look.faces === "shaded" || look.faces === "ghost"));
    this.placePart(b, look.faces === "ghost" ? batches?.facesOf(b) ?? null : null);
    this.syncGhostPasses(b, look.faces === "ghost" && !inChunk);
    hang(b.ghost?.depth, false);
    hang(b.ghost?.reset, false);
    hang(b.edgeLayer?.group, batches?.inEdges(b) === true);
    hang(b.silhouetteLayer?.group, batches?.inOutlines(b) === true || (this.outlinesWait && batches?.waits(b, "outlines") === true));
    const aside = batches !== null && !look.hiddenEdges;
    hang(b.hiddenLayer?.group, aside || batches?.drawsHidden(b, "edges") === true);
    hang(b.silhouetteHiddenLayer?.group, aside || batches?.drawsHidden(b, "outlines") === true);
  }

  /**
   * The faces of a body out of the buffers of its chunk (null: not now). The see-through look draws the bodies one after the other, from the back to the front, so
   * a chunk cannot be drawn at once; but nothing has to be uploaded for it.
   */
  private placePart(b: BodyView, range: FaceRange | null): void {
    if (!range) {
      // Kept for the next time as long as there are chunks (freeResting drops it later).
      if (this.batches) b.part?.removeFromParent();
      else this.dropPart(b);
      return;
    }
    const { geometry, position, start, count } = range;
    if (b.part && b.part.geometry.index !== geometry.index) this.dropPart(b);
    if (!b.part) {
      const part = new THREE.BufferGeometry();
      for (const name of ["position", "normal"]) part.setAttribute(name, geometry.getAttribute(name));
      part.setIndex(geometry.index);
      const { min, max } = b.bounds, { x, y, z } = position;
      part.boundingBox = new THREE.Box3(new THREE.Vector3(min[0] - x, min[1] - y, min[2] - z), new THREE.Vector3(max[0] - x, max[1] - y, max[2] - z));
      part.boundingSphere = part.boundingBox.getBoundingSphere(new THREE.Sphere());
      b.part = new THREE.Mesh(part);
      b.part.position.copy(position);
    }
    b.part.geometry.setDrawRange(start, count);
    b.part.geometry.clearGroups();
    for (const g of b.geometry.groups) b.part.geometry.addGroup(start + g.start, g.count, g.materialIndex);
    b.part.material = this.faceMaterialOf(b);
    b.part.renderOrder = b.mesh.renderOrder;
    const group = this.groupOf(b);
    if (b.part.parent !== group) group.add(b.part);
  }

  private dropPart(b: BodyView): void {
    if (!b.part) return;
    b.part.removeFromParent();
    freeDrawing(b.part);
    // The buffers belong to the chunk: the geometry lets go of them before it is freed.
    const geometry = b.part.geometry;
    geometry.setIndex(null);
    for (const name of ["position", "normal"]) geometry.deleteAttribute(name);
    geometry.dispose();
    b.part = null;
  }

  /** What a chunk may draw of a body: its faces while they are solid and whole, its lines while they are the plain ones of the theme. A chunk draws no dashes. */
  private batchWish(b: BodyView, look: DisplayLook): BatchWish<BodyView> {
    // The see-through look and hidden lines need more of a chunk than its buffers, and that is made for one place.
    if (b.live && (!this.picture || look.faces === "ghost" || look.hiddenEdges)) return { body: b, bounds: b.bounds, mesh: null, edges: null, outlines: null };
    const solid = this.restOpacity(b) >= 1, cut = this.isCut(b);
    const whole = look.faces !== "shaded" || (b.mesh.visible && b.mesh.geometry === b.geometry);
    const lines = solid && b.linesWanted && !this.pale.bodies.has(b.data.id);
    const slots = b.slots;
    // The see-through look draws a body out of the buffers of its chunk with the body's own material, which reads the place of a picture from the body's own points.
    const pictures = look.faces === "ghost" && this.materialsOf(b).some((m) => m.hasPictures);
    return {
      body: b,
      bounds: b.bounds,
      at: b.at,
      mesh: solid && whole && !pictures ? { positions: b.data.positions, normals: b.data.normals, indices: b.data.indices, materials: this.materialsOf(b), slotOf: slots && ((t) => slots.slotOfFace.get(b.data.faceIds[t]!) ?? 0), shape: slots ? [b.geometry, slots, b.data.faceIds] : [b.geometry], cut } : null,
      edges: lines && b.edges && b.edgeLayer && !b.edgeLayer.dashed ? { positions: b.edges.positions, cut, dash: { center: b.edgeLayer.center, phase: () => b.edges! } } : null,
      outlines: lines && b.silhouetteCandidates && b.silhouetteLayer && !b.silhouetteLayer.dashed ? { candidates: b.silhouetteCandidates, cut, dash: { center: b.silhouetteLayer.center, phase: b.silhouetteDash ? null : () => silhouetteDashPhase(b.silhouetteCandidates!.positions) } } : null,
    };
  }

  /**
   * Brings the chunks of a large model up to date before a frame: a body that no longer fits its chunk is drawn alone from this frame on. New bodies join later
   * (buildBatches), so nothing waits for the merging.
   */
  private syncBatches(): void {
    this.batchesStale = false;
    if (this.bodies.length < this.batchFrom) {
      if (!this.batches) {
        this.noteDrawn();
        return;
      }
      const old = this.batches;
      this.batches = null;
      this.clearBatchTimer();
      old.group.removeFromParent();
      old.cutGroup.removeFromParent();
      old.dispose();
      for (const b of this.bodies) this.hangBody(b);
      this.noteDrawn();
      return;
    }
    if (!this.batches) {
      this.batches = new BodyBatches<BodyView>({ tone: this.tone, room: this.glassRoom, lights: this.bodyLights, parameters: this.bodyParameters(false), lineOrder: this.picture ? PICTURE_CHUNK_LINES : ORDER.bodyEdges, hiddenLineOrder: ORDER.hiddenEdges, follow: this.picture !== null });
      this.batches.setCastShadow(this.graphics.groundShadow && this.groundPlace !== null);
      this.bodyGroup.add(this.batches.group);
      this.cutBodyGroup.add(this.batches.cutGroup);
    }
    const look = this.look();
    const batches = this.batches;
    const ghost = look.faces === "ghost" ? { depth: this.depthMaterial, reset: this.resetMaterial, depthOrder: GHOST_DEPTH_ORDER, resetOrder: GHOST_RESET_ORDER } : null;
    batches.setLineStyles(this.style.lines.bodyEdge, this.style.lines.silhouette, this.style.lines.hiddenEdge);
    batches.show({ mesh: look.faces === "shaded", edges: look.edges, outlines: look.silhouettes, hiddenEdges: look.hiddenEdges, hiddenOutlines: look.silhouettes && look.hiddenEdges, ghost });
    batches.want(this.bodies.map((b) => this.batchWish(b, look)));
    // Many new bodies at once (a file was opened, a view was added) are merged before they are first drawn: giving each of them buffers of its own would take longer.
    const many = (isNew: (b: BodyView) => boolean): boolean => this.bodies.filter(isNew).length >= BATCH_FROM_BODIES;
    if (many((b) => batches.waits(b, "mesh") && !this.onCard.has(b.mesh))) batches.build(Infinity);
    // Outlines come in by and by: merging after each would be wasted, so they wait for the pause that the chunks wait for as well.
    this.outlinesWait = many((b) => b.silhouetteLayer !== null && batches.waits(b, "outlines") && !this.onCard.has(b.silhouetteLayer.group));
    for (const b of this.bodies) this.hangBody(b);
    this.noteDrawn();
    this.clearBatchTimer();
    if (this.batches.pending) this.batchTimer = setTimeout(() => this.buildBatches(), BATCH_DELAY_MS);
    this.freeLater();
  }

  /** Remembers what the coming frame may draw alone, before a frame is drawn. */
  private noteDrawn(): void {
    for (const b of this.bodies) {
      for (const o of [b.mesh, b.edgeLayer?.group, b.hiddenLayer?.group, b.silhouetteLayer?.group, b.silhouetteHiddenLayer?.group]) if (o && o.parent !== this.restingGroup) this.onCard.add(o);
    }
  }

  private clearBatchTimer(): void {
    if (this.batchTimer !== null) clearTimeout(this.batchTimer);
    this.batchTimer = null;
    if (this.freeTimer !== null) clearTimeout(this.freeTimer);
    this.freeTimer = null;
  }

  private freeLater(delay = FREE_DELAY_MS): void {
    if (this.freeTimer !== null) clearTimeout(this.freeTimer);
    this.freeTimer = setTimeout(() => this.freeResting(), delay);
  }

  /** Frees on the graphics card what chunks draw for the bodies, in slices between the frames. The picture does not change. */
  private freeResting(): void {
    this.freeTimer = null;
    if (this.disposed || !this.batches) return;
    if (this.batchesStale || this.batchTimer !== null || this.gestureActive() || this.animation || this.zoomEase) {
      this.freeLater();
      return;
    }
    const resting = (o: THREE.Object3D | undefined): boolean => !o || o.parent === this.restingGroup;
    // Another place of the part may draw what would be freed: it stays until that one rests as well.
    const inUse = (b: BodyView, objects: (u: BodyView) => (THREE.Object3D | undefined)[]): boolean => b.share.users.size > 1 && [...b.share.users].some((u) => u !== b && !objects(u).every(resting));
    const until = performance.now() + BATCH_SLICE_MS;
    this.batches.freeHidden();
    for (const b of this.bodies) {
      if (b.part && !b.part.parent) this.dropPart(b);
      if (resting(b.mesh) && !inUse(b, (u) => [u.mesh]) && this.onCard.delete(b.mesh)) {
        b.holes?.geometry.dispose();
        b.geometry.dispose();
        freeDrawing(b.mesh);
        this.dropGhost(b);
      }
      // The hidden lines draw the buffers of the visible ones.
      for (const layersOf of [(u: BodyView) => [u.edgeLayer, u.hiddenLayer], (u: BodyView) => [u.silhouetteLayer, u.silhouetteHiddenLayer]]) {
        const layers = layersOf(b);
        if (!layers.every((l) => resting(l?.group)) || inUse(b, (u) => layersOf(u).map((l) => l?.group))) continue;
        const drawn = layers.filter((l) => l && this.onCard.delete(l.group));
        if (drawn.length > 0) for (const l of layers) l?.free();
      }
      if (performance.now() > until) {
        this.freeLater(0);
        return;
      }
    }
  }

  private dropGhost(b: BodyView): void {
    for (const pass of b.ghost ? [b.ghost.depth, b.ghost.reset] : []) {
      pass.removeFromParent();
      freeDrawing(pass);
    }
    b.ghost = null;
  }

  /** Merges waiting bodies in slices between the frames, never while the view is being turned. The picture stays the same; the last slice draws it once, so the chunks are on the GPU before the next turn. */
  private buildBatches(): void {
    this.batchTimer = null;
    const batches = this.batches;
    if (this.disposed || !batches) return;
    if (this.gestureActive() || this.animation || this.zoomEase || this.batchesStale) {
      this.batchTimer = setTimeout(() => this.buildBatches(), BATCH_DELAY_MS);
      return;
    }
    const changed = batches.build(performance.now() + BATCH_SLICE_MS), look = this.look();
    // A chunk that took new bodies has new buffers: what its other bodies draw from them, or leave to it, has to follow.
    for (const b of look.faces === "ghost" || look.hiddenEdges ? this.bodies : changed) this.hangBody(b);
    if (batches.pending) {
      this.batchTimer = setTimeout(() => this.buildBatches(), 0);
      return;
    }
    if (this.outlinesWait) {
      // What found no company in a chunk is drawn alone from now on.
      this.outlinesWait = false;
      for (const b of this.bodies) this.hangBody(b);
      this.noteDrawn();
    }
    this.requestRender();
  }

  /** The bodies a dialog previews hang where the section cuts them or not, like the bodies of the model. */
  private placePreviews(): void {
    for (const b of this.previewBodies) {
      b.shape = null;
      const group = this.isCut(b) ? this.cutPreviewGroup : this.previewBodyGroup;
      if (b.mesh.parent === group) continue;
      for (const o of [b.mesh, b.edgeLayer?.group, b.silhouetteLayer?.group]) if (o) group.add(o);
    }
  }

  /** The cosmetic threads by whether the section cuts their body. */
  private shareThreads(): void {
    const items = threadsOnBodies(this.cosmeticThreads, new Map(this.bodies.filter((b) => b.live || b.fade === 0).map((b) => [b.data.id, b])));
    const cut = items.filter((t) => t.bodyId !== undefined && this.cutsBody(t.bodyId));
    this.sharedThreads = cut.length === 0 ? { whole: items, cut } : { whole: items.filter((t) => !cut.includes(t)), cut };
  }

  private styleCap(b: BodyView, index: number): void {
    const faded = this.fadedBodies.has(b.data.id) && this.look().faces === "shaded";
    b.cap?.applyStyle(this.style, index, this.backendInfo.reversedDepth, bodyDepthSlot(index), faded ? VEIL_SHARE : 0);
    this.applyCapOpacity(b);
  }

  /** What the display style shows of the closed cut: the same as of the faces of the body, and the line around it always. */
  private showCap(b: BodyView): void {
    const cap = b.cap;
    if (!cap) return;
    const look = this.look();
    cap.group.visible = b.fade > 0;
    cap.mesh.visible = cap.filled && look.faces !== "none";
    cap.mesh.material = look.faces === "depth" ? this.depthMaterial : cap.material;
    cap.showGhost(look.faces === "ghost", (geometry) => this.makeGhostPasses(geometry));
    cap.showHiddenEdge(look.hiddenEdges);
    this.updatePrepassLayer(b);
  }

  setSectionShown(on: boolean): void {
    if (on === this.sectionOn) return;
    this.sectionOn = on;
    this.showSectionHandle();
    this.applySection();
    this.clearHits();
    this.requestRender();
  }

  getSectionShown(): boolean {
    return this.sectionOn;
  }

  sectionBox(): DOMRect | null {
    return this.sectionOn ? this.canvas.getBoundingClientRect() : null;
  }

  setSectionHandle(handle: SectionHandle | null): void {
    this.sectionHandle = handle;
    this.showSectionHandle();
    this.requestRender();
  }

  private showSectionHandle(): void {
    this.sectionView.setHandle(this.sectionOn ? this.sectionHandle : null);
    // An arrow that is gone (or not valid) ends a drag without an event: the host asked for it.
    if (this.handleDrag?.arrow.cancellable && !this.sectionView.current) this.cancelHandleDrag(false);
    if (!this.sectionView.current && this.sectionView.hoveredSide !== null) this.setHandleHover(null);
  }

  /** For the tests: what the analysis view draws right now. */
  analysisInfo(): AnalysisInfo & { hiddenBodies: string[]; section: { triangles: number; segments: number } | null } {
    const caps = this.bodies.flatMap((b) => (b.cap && this.isCut(b) ? [b.cap] : []));
    const section = this.cutPlane() && { triangles: caps.reduce((n, c) => n + c.triangles, 0), segments: caps.reduce((n, c) => n + c.segments, 0) };
    return { ...this.analysis.info(), section, hiddenBodies: this.bodies.filter((b) => !b.mesh.visible).map((b) => b.data.id) };
  }

  setProfiles(profiles: readonly ProfileData[] | null, options?: ProfileOptions): void {
    this.profileLayer.set(profiles ?? [], options?.quiet === true);
    // The profiles lie on sketches that are already part of the content: the camera stays where it is.
    this.afterContentChange(false);
  }

  setExtrudeHandle(handle: ExtrudeHandle | null): void {
    this.handleView.setHandle(handle);
    // An arrow that is gone (or not valid) ends a drag without an event: the host asked for it.
    if (this.handleDrag && !this.handleDrag.arrow.cancellable && !this.handleView.current) this.cancelHandleDrag(false);
    if (!this.handleView.current) this.canvas.style.cursor = "";
    this.requestRender();
  }

  setMoveHandles(data: MoveHandlesData | null): void {
    this.moveHandles.setData(data);
    // Handles that are gone end a drag without an event: the host asked for it.
    if (this.moveDrag && !this.moveHandles.dragging) this.endMoveDragState();
    if (!this.moveHandles.data && !this.handleView.current) this.canvas.style.cursor = "";
    this.requestRender();
  }

  setGuideLines(segments: Float64Array | null): void {
    this.guideView.setLines(segments);
    this.requestRender();
  }

  setPasteTarget(data: PasteTargetData | null): void {
    this.pasteTarget = data;
    this.requestRender();
  }

  resourceStats(): { geometries: number; textures: number; buffers: number; bufferBytes: number } {
    const m = this.renderer.info.memory as { geometries: number; textures: number; attributes?: number; indexAttributes?: number; attributesSize?: number; indexAttributesSize?: number };
    return { geometries: m.geometries, textures: m.textures, buffers: (m.attributes ?? 0) + (m.indexAttributes ?? 0), bufferBytes: (m.attributesSize ?? 0) + (m.indexAttributesSize ?? 0) };
  }

  setPreview(preview: PreviewData | null): void {
    this.contentEpoch++;
    this.disposeBodies(this.previewBodies);
    this.disposeSketches(this.previewSketches);
    this.previewBodies = (preview?.bodies ?? []).map((b, i) => this.makeBody(b, this.previewBodyGroup, true, i));
    this.placePreviews();
    this.previewSketches = (preview?.sketches ?? []).map((s) => this.makeSketch(s, this.previewGroup, ORDER.preview));
    // Where the preview can be picked, what was picked or hovered in the old one may be gone, or be another thing now.
    if (this.previewPickable) {
      this.selection = this.selection.filter((r) => this.refExists(r));
      this.clearHits();
      this.highlightDirty = true;
    }
    this.requestRender();
  }

  /** The bodies picking and highlighting work on: the committed ones, and while the host allows it the preview bodies (a preview body replaces the committed one of its id). */
  private pickBodies(): BodyView[] {
    if (!this.previewPickable || this.previewBodies.length === 0) return this.bodies;
    const shown = new Set(this.previewBodies.map((b) => b.data.id));
    return [...this.bodies.filter((b) => !shown.has(b.data.id)), ...this.previewBodies];
  }

  setPreviewPickable(on: boolean): void {
    if (on === this.previewPickable) return;
    this.previewPickable = on;
    this.selection = this.selection.filter((r) => this.refExists(r));
    if (this.hover && !this.refExists(this.hover)) {
      this.hover = null;
      for (const l of this.listeners.hover) l(null);
    }
    this.clearHits();
    this.highlightDirty = true;
    this.requestRender();
  }

  setPreviewOutline(ids: readonly string[]): void {
    this.outlineIds = new Set(ids);
    for (const b of this.previewBodies) this.styleOutline(b);
    this.requestRender();
  }

  setHoverExpander(expand: ((ref: EntityRef) => readonly EntityRef[]) | null): void {
    this.hoverExpander = expand;
    this.highlightDirty = true;
    this.requestRender();
  }

  /** An outlined preview body shows no faces and its edges in the finer dash; the display styles leave a preview alone. */
  private styleOutline(b: BodyView): void {
    if (!b.preview) return;
    b.mesh.visible = !this.outlineIds.has(b.data.id);
    this.styleBodyLines(b);
  }

  private makeBody(data: BodyData, group: THREE.Group, preview: boolean, index: number): BodyView {
    const problem = validateBody(data);
    if (problem) throw new Error(problem);
    const share = this.meshes.take(data), geometry = share.geometry();
    // Another place of the same part that is there already: its lines are on the graphics card too.
    const twin = [...share.users].find((u) => u.edgeLayer !== null)?.edgeLayer;
    // A preview is drawn in the preview style whatever colour the body has: that is what tells it from the real bodies.
    const ownColour = !preview && data.color !== undefined;
    const look = preview ? null : (this.bodyLooks.get(data.id) ?? null);
    const material = preview ? this.previewMaterial : this.makeBodyMaterial(look?.body?.color ?? data.color ?? this.plainColour(), false, index);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    const { edges } = share;
    let edgeLayer: LineLayer | null = null;
    let hiddenLayer: LineLayer | null = null;
    if (edges && edges.segmentCount > 0) {
      const layerGeometry = { positions: edges.positions, distanceStart: edges.distanceStart, distanceEnd: edges.distanceEnd };
      edgeLayer = twin ? LineLayer.sharing(twin, { renderOrder: ORDER.bodyEdges }) : new LineLayer(layerGeometry, { renderOrder: ORDER.bodyEdges });
      group.add(edgeLayer.group);
      // A translucent preview shows its hidden edges through itself anyway; only real bodies get a layer for them.
      if (!preview) {
        hiddenLayer = LineLayer.sharing(edgeLayer, { renderOrder: ORDER.hiddenEdges, behindSolids: true });
        group.add(hiddenLayer.group);
      }
    }
    const view: BodyView = { data, share, at: null, rest: null, restBounds: share.bounds, live: false, baked: null, geometry, mesh, material, ownColour, look: null, extraMaterials: [], materialList: [material], slots: null, opacity: preview ? 1 : bodyOpacity(data.opacity), fade: 1, faceIndex: share.faceIndex, bounds: share.bounds, edges, edgeLayer, hiddenLayer, silhouetteLayer: null, silhouetteHiddenLayer: null, silhouetteCandidates: null, linesWanted: true, silhouetteDash: null, preview, holes: null, faceMode: "opaque", glassShadow: null, ghost: null, part: null, cap: null, cutFor: null, shape: null };
    share.users.add(view);
    this.restAt(view, data.at ?? null);
    this.placeBody(view, view.rest);
    // The outline of curved faces: the candidates are found once (a large body's in a worker, silhouette-jobs.ts; until they are there it
    // is drawn without its outline), the test runs on the GPU in every frame.
    const candidates = silhouetteJobs.get(data, (found) => {
      if (this.disposed) return;
      this.pendingSilhouettes = Math.max(0, this.pendingSilhouettes - 1);
      if (this.bodies.includes(view) || this.previewBodies.includes(view)) this.attachSilhouette(view, found);
      if (this.pendingSilhouettes === 0) this.tellComplete();
      // Also when the body has gone meanwhile: whoever waits for the view to be idle is told.
      this.requestRender();
    });
    if (candidates) this.addSilhouetteLayers(view, candidates, group);
    else this.pendingSilhouettes++;
    this.styleBodyLines(view);
    if (look) this.applyLook(view, look, index);
    else this.paintBody(view);
    this.applyBodyOpacity(view);
    this.applyDisplayTo(view);
    this.styleOutline(view);
    return view;
  }

  /** The outline layers of a body from its candidates (none when it has no curved faces). */
  private addSilhouetteLayers(b: BodyView, candidates: SilhouetteCandidates, group: THREE.Object3D): LineLayer | null {
    if (candidates.count === 0) return null;
    b.silhouetteCandidates = candidates;
    const options = { renderOrder: ORDER.bodyEdges, silhouette: true };
    const twin = [...b.share.users].find((u) => u !== b && u.silhouetteLayer !== null)?.silhouetteLayer;
    b.silhouetteLayer = twin
      ? LineLayer.sharing(twin, options)
      : new LineLayer({ positions: candidates.positions, normalsA: candidates.normalsA, normalsB: candidates.normalsB, heights: candidates.heights, radii: candidates.radii, reaches: candidates.reaches, ...silhouetteDashPhase(candidates.positions) }, options);
    b.silhouetteLayer.place(b.at);
    group.add(b.silhouetteLayer.group);
    if (!b.preview) {
      b.silhouetteHiddenLayer = LineLayer.sharing(b.silhouetteLayer, { renderOrder: ORDER.hiddenEdges, behindSolids: true, silhouette: true });
      group.add(b.silhouetteHiddenLayer.group);
    }
    b.silhouetteDash = candidates.count <= MAX_CHAINED_CANDIDATES ? { candidates, phases: null, seenFrom: null, inPixels: false } : null;
    return b.silhouetteLayer;
  }

  /**
   * The outline of a body whose candidates came later than the body (silhouette-jobs.ts): its layers join the body where it hangs now
   * and take on everything the body's other lines already have (style, display style, translucency).
   */
  private attachSilhouette(b: BodyView, candidates: SilhouetteCandidates): void {
    const group = b.preview ? b.mesh.parent : this.groupOf(b);
    if (!group || b.silhouetteLayer) return;
    const layer = this.addSilhouetteLayers(b, candidates, group);
    if (!layer) return;
    this.styleBodyLines(b);
    this.fadeLines(b);
    layer.setWritesDepth(b.faceMode === "translucent");
    this.applyDisplayTo(b);
    this.styleOutline(b);
    // A mark that is made of lines alone goes along the outline too.
    if (!this.markFill) this.highlightDirty = true;
  }

  /** The body as another record of it says: only what can differ while its buffers are the same (geometry.ts, sameBodyShape). */
  private keepBody(b: BodyView, data: BodyData, index: number): BodyView {
    b.data = data;
    b.baked = null;
    if (this.restAt(b, data.at ?? null) || b.live) {
      b.live = false;
      this.placeBody(b, b.rest);
    }
    b.opacity = bodyOpacity(data.opacity);
    b.fade = 1;
    this.fadeLines(b);
    for (const m of this.materialsOf(b)) setDepthSlot(m, bodyDepthSlot(index), this.backendInfo.reversedDepth);
    // The faces may have been named again by the new rebuild (the same buffers, other faces): the host sends the looks again after it.
    this.styleCap(b, index);
    this.applyBodyOpacity(b);
    this.applyDisplayTo(b);
    return b;
  }

  /** The line styles of a body's edges and outline: a preview draws both in its own dashed style, a body in the theme's line kinds. */
  private styleBodyLines(b: BodyView): void {
    this.batchesStale = true;
    const s = this.style;
    const previewEdge = this.outlineIds.has(b.data.id) ? s.preview.outlineEdge : s.preview.edge;
    const pale = !b.preview && this.pale.bodies.has(b.data.id);
    const line = (kind: "bodyEdge" | "hiddenEdge" | "silhouette") => (pale ? paleLine(s.lines[kind], s.background) : s.lines[kind]);
    b.edgeLayer?.applyStyle(b.preview ? previewEdge : line("bodyEdge"));
    b.hiddenLayer?.applyStyle(line("hiddenEdge"));
    b.silhouetteLayer?.applyStyle(b.preview ? previewEdge : line("silhouette"));
    b.silhouetteHiddenLayer?.applyStyle(line("hiddenEdge"));
  }

  /** The line styles of a sketch, pale when it belongs to a component that is not being worked in. */
  private styleSketchLines(sk: SketchView): void {
    for (const l of sk.layers) l.layer.applyStyle(this.sketchLineStyle(sk.data.id, l.kind));
  }

  private sketchLineStyle(sketchId: string, kind: LineKind): ViewportStyle["lines"][LineKind] {
    const style = this.style.lines[kind];
    return this.pale.sketches.has(sketchId) ? paleLine(style, this.style.background) : style;
  }

  /**
   * What the display style shows of a body (display-style.ts): the faces shaded, as depth only or not at all, and which of its line
   * layers. Only visibility and the face material change: nothing is uploaded again. A preview keeps its own look in every style.
   */
  private applyDisplayTo(b: BodyView): void {
    if (b.preview) {
      if (b.edgeLayer) b.edgeLayer.visible = true;
      if (b.silhouetteLayer) b.silhouetteLayer.visible = true;
      return;
    }
    const look = this.look();
    // An analysis surface colours the faces it covers (only where faces are shaded): the body's own faces there are not drawn.
    const covers = look.faces === "shaded" ? this.analysisCovers.filter((c) => c.bodyId === b.data.id) : [];
    const whole = covers.some((c) => c.replacesFaces === null);
    const replaced = whole ? null : [...new Set(covers.flatMap((c) => c.replacesFaces ?? []))];
    const gone = b.fade === 0;
    const lines = !gone && !covers.some((c) => !c.showEdges);
    b.linesWanted = lines;
    this.batchesStale = true;
    this.useFacesWithout(b, replaced);
    const nothingLeft = replaced !== null && replaced.length > 0 && b.mesh.geometry.index?.count === 0;
    b.mesh.visible = look.faces !== "none" && !whole && !nothingLeft && !gone;
    const material = look.faces === "depth" ? this.depthMaterial : this.faceMaterialOf(b);
    if (b.mesh.material !== material) b.mesh.material = material;
    this.syncGhostPasses(b, look.faces === "ghost" && this.batches?.inMesh(b) !== true);
    if (b.edgeLayer) b.edgeLayer.visible = look.edges && lines;
    if (b.hiddenLayer) b.hiddenLayer.visible = look.hiddenEdges && lines;
    if (b.silhouetteLayer) b.silhouetteLayer.visible = look.silhouettes && lines;
    if (b.silhouetteHiddenLayer) b.silhouetteHiddenLayer.visible = look.silhouettes && look.hiddenEdges && lines;
    this.updatePrepassLayer(b);
    this.showCap(b);
  }

  /**
   * The two extra passes of the see-through look: the faces' depth alone (so the hidden edges can be told from the visible ones) before the
   * faces and the edges, and the pass that gives the depth back after them. They are made when a body first needs them, share its geometry
   * (also the one without the faces an analysis surface replaces) and are visible only while the look holds.
   */
  private syncGhostPasses(b: BodyView, on: boolean): void {
    if (!on) {
      if (b.ghost) {
        b.ghost.depth.visible = false;
        b.ghost.reset.visible = false;
      }
      return;
    }
    if (!b.ghost) {
      const ghost = this.makeGhostPasses(b.mesh.geometry);
      for (const pass of [ghost.depth, ghost.reset]) {
        pass.position.copy(b.mesh.position);
        pass.quaternion.copy(b.mesh.quaternion);
        this.groupOf(b).add(pass);
      }
      b.ghost = ghost;
    }
    for (const pass of [b.ghost.depth, b.ghost.reset]) {
      pass.geometry = b.mesh.geometry;
      pass.visible = b.mesh.visible;
    }
  }

  private makeGhostPasses(geometry: THREE.BufferGeometry): { depth: THREE.Mesh; reset: THREE.Mesh } {
    const depth = new THREE.Mesh(geometry, this.depthMaterial);
    const reset = new THREE.Mesh(geometry, this.resetMaterial);
    depth.renderOrder = GHOST_DEPTH_ORDER;
    reset.renderOrder = GHOST_RESET_ORDER;
    return { depth, reset };
  }

  /**
   * Draws the body's display mesh without the given faces (the ones an analysis surface replaces), or whole again (null). The mesh without
   * them shares the vertex attributes of the whole one, only its index is its own; it is made once per set of faces.
   */
  private useFacesWithout(b: BodyView, faces: readonly number[] | null): void {
    if (b.preview || faces === null || faces.length === 0) {
      if (b.mesh.geometry !== b.geometry) b.mesh.geometry = b.geometry;
      return;
    }
    const key = faces.join(",");
    if (!b.holes || b.holes.key !== key) {
      if (b.holes) b.share.letGo(b.holes.geometry);
      const skip = new Set(faces);
      const source = b.data.indices;
      const ids = b.data.faceIds;
      const kept = new Uint32Array(source.length);
      const keptIds = new Uint32Array(ids.length);
      let n = 0;
      for (let t = 0; t < ids.length; t++) {
        if (skip.has(ids[t]!)) continue;
        keptIds[n / 3] = ids[t]!;
        kept[n++] = source[t * 3]!;
        kept[n++] = source[t * 3 + 1]!;
        kept[n++] = source[t * 3 + 2]!;
      }
      const geometry = b.share.geometry(new THREE.BufferAttribute(kept.slice(0, n), 1));
      b.holes = { key, geometry, faceIds: keptIds.slice(0, n / 3) };
      this.applyGroups(b);
    }
    b.mesh.geometry = b.holes.geometry;
  }

  private makeSketch(data: SketchData, group: THREE.Group, order: number): SketchView {
    const layers: SketchView["layers"] = [];
    // Circles and arcs are drawn for the zoom they are seen at (the box around them only).
    const arcBounds = sketchArcBounds(data);
    const arcLevel = sketchHasArcs(data) ? nextArcLevel(null, largestPixelScale(this.view, this.lens, arcBounds)) : null;
    const segments = sketchSegments(data, arcLevel === null ? undefined : arcScaleOfLevel(arcLevel));
    let bounds = emptyBounds();
    for (const [kind, buffers] of segments) {
      if (buffers.segmentCount === 0) continue;
      const layer = new LineLayer({ positions: buffers.positions, distanceStart: buffers.distanceStart, distanceEnd: buffers.distanceEnd }, { renderOrder: order });
      layer.applyStyle(this.sketchLineStyle(data.id, kind));
      group.add(layer.group);
      layers.push({ kind, buffers, layer });
      bounds = unionBounds(bounds, segmentBounds(buffers));
    }
    return { data, layers, bounds, arcBounds, arcLevel, points: sketchPointBuffer(data) };
  }

  /**
   * Keeps circles and arcs of finished sketches below ARC_TOLERANCE_PX of chord error on screen. Runs before every frame but only
   * re-tessellates when the zoom has moved a sketch to another level (nextArcLevel, with hysteresis), so orbiting at a constant
   * distance uploads nothing. Returns true when a sketch changed.
   */
  private updateSketchTessellation(): boolean {
    let changed = false;
    for (const sk of [...this.sketches, ...this.previewSketches]) {
      if (sk.arcLevel === null) continue;
      const level = nextArcLevel(sk.arcLevel, largestPixelScale(this.view, this.lens, sk.arcBounds));
      if (level === sk.arcLevel) continue;
      sk.arcLevel = level;
      const segments = sketchSegments(sk.data, arcScaleOfLevel(level));
      for (const l of sk.layers) {
        const buffers = segments.get(l.kind);
        if (!buffers || buffers.segmentCount === 0) continue;
        l.buffers = buffers;
        l.layer.replaceGeometry({ positions: buffers.positions, distanceStart: buffers.distanceStart, distanceEnd: buffers.distanceEnd });
      }
      changed = true;
    }
    return changed;
  }

  /**
   * For the tests: draws `frames` orbit steps back to back, without waiting for the screen, and waits until the GPU has finished
   * them. The time per frame is what the GPU and the CPU need for one frame, also where it lies far below the screen's refresh
   * interval (the orbit measured through animation frames stops at that interval).
   */
  async benchmarkFrames(frames: number, dxPx: number, mode: "motion" | "rest" = "motion"): Promise<{ frames: number; msPerFrame: number }> {
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext; device?: GPUDevice };
    const finish = async (): Promise<void> => {
      if (backend.isWebGPUBackend && backend.device) await backend.device.queue.onSubmittedWorkDone();
      else if (backend.gl) backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, new Uint8Array(4));
    };
    // "rest": one rest sample after the other at a standing camera (shift, effects, accumulation); "motion": orbit steps.
    const count = Math.max(1, this.rest.frameCount);
    const restPlan = (k: number): FramePlan => ({ kind: "rest", sample: k, jitter: restJitter(k, this.graphics.restSamples), weight: accumulationWeight(k), last: false });
    const step = (i: number): void => {
      if (mode === "rest" && this.pipeline) {
        this.draw(restPlan(i % count));
        return;
      }
      this.orbitStep(dxPx, 0);
      this.draw(this.pipeline ? { kind: "motion", moved: true } : null);
    };
    step(0);
    await finish();
    const t0 = performance.now();
    for (let i = 1; i <= frames; i++) step(i);
    await finish();
    return { frames, msPerFrame: (performance.now() - t0) / Math.max(1, frames) };
  }

  /**
   * For the performance tests (viewport-perf.spec.ts): draws one moving frame for each view of `path`, back to back without waiting for the
   * screen, and waits after each one until the GPU has finished it, so every frame is timed on its own. Per frame: the CPU time of its work
   * (what frame() does before and in draw), its cost until the GPU was done, and the GPU time of its render passes from the timestamps
   * (null without ViewportOptions.gpuTiming, or when the device recorded none). The frame loop draws nothing meanwhile.
   */
  async perfFrames(path: readonly ViewState[]): Promise<{ cpuMs: number[]; wallMs: number[]; gpuMs: (number | null)[] }> {
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext; device?: GPUDevice; timestampQueryPool?: Record<string, { timestamps?: Map<string, number>; queryOffsets?: Map<string, number> } | undefined> };
    const finish = async (): Promise<void> => {
      if (backend.isWebGPUBackend && backend.device) await backend.device.queue.onSubmittedWorkDone();
      else if (backend.gl) backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, new Uint8Array(4));
    };
    const timed = this.backendInfo.gpuTiming === true;
    // The sum of the render passes recorded since the last call (three.js keeps them per pass id until the next resolve).
    const readGpu = async (): Promise<number | null> => {
      const pool = backend.timestampQueryPool?.render;
      if (!timed || !pool || (pool.queryOffsets?.size ?? 0) === 0) return null;
      await this.renderer.resolveTimestampsAsync("render");
      let sum = 0;
      for (const v of pool.timestamps?.values() ?? []) sum += v;
      return sum;
    };
    const cpuMs: number[] = [], wallMs: number[] = [], gpuMs: (number | null)[] = [];
    this.perfRunning = true;
    try {
      await finish();
      await readGpu();
      for (const view of path) {
        const t0 = performance.now();
        this.view = this.held(withProjection(view, this.projection));
        this.sketchLayerImpl.cameraChanged();
        this.updateSketchTessellation();
        if (this.highlightDirty) this.rebuildHighlights();
        this.sketchLayerImpl.beforeRender();
        this.draw(this.pipeline ? { kind: "motion", moved: true } : null);
        const size = this.renderer.getDrawingBufferSize(this.bufferSize);
        this.lastDrawn = { view: this.getView(), width: size.x, height: size.y };
        cpuMs.push(performance.now() - t0);
        await finish();
        wallMs.push(performance.now() - t0);
        gpuMs.push(await readGpu());
      }
    } finally {
      this.perfRunning = false;
      this.requestRender();
    }
    return { cpuMs, wallMs, gpuMs };
  }

  /** For the performance tests: the CPU time of the last `count` frames the frame loop drew (as frameStats keeps them), ms. */
  recentCpuTimes(count: number): number[] {
    return this.cpuTimes.slice(-Math.max(0, count));
  }

  /**
   * For the tests: copies each frame drawn from now on right after it is drawn (scaled to at most `maxSide` pixels on the longer
   * side), with what kind of frame it was, until `count` frames are copied or nothing more will be drawn without a new change.
   */
  recordFrames(count: number, maxSide: number): Promise<RecordedFrame[]> {
    this.recorder?.resolve(this.recorder.frames);
    return new Promise((resolve) => {
      this.recorder = { left: Math.max(1, count), maxSide, frames: [], resolve };
    });
  }

  /** Copies the frame just drawn for recordFrames (the drawing buffer is cleared once the frame is handed to the screen). */
  private recordFrame(kind: string, sample: number): void {
    const rec = this.recorder;
    if (!rec) return;
    const source = this.canvas;
    const scale = Math.min(1, rec.maxSide / Math.max(1, source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale)), height = Math.max(1, Math.round(source.height * scale));
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const context = out.getContext("2d", { willReadFrequently: true });
    if (context) {
      context.drawImage(source, 0, 0, width, height);
      rec.frames.push({ kind, sample, width, height, pixels: context.getImageData(0, 0, width, height).data });
    }
    rec.left--;
  }

  /** Ends recordFrames once enough frames are copied or the view has settled. */
  private finishRecording(): void {
    const rec = this.recorder;
    if (!rec || (rec.left > 0 && !this.settled())) return;
    this.recorder = null;
    rec.resolve(rec.frames);
  }

  /** For the tests: how many bodies the chunks draw, and how many are drawn alone. */
  batchInfo(): { chunks: number; bodies: number; faces: number; edges: number; outlines: number } {
    const count = (of: (b: BodyView) => boolean | undefined): number => this.bodies.filter((b) => of(b) === true).length;
    const c = this.batches;
    return { chunks: c?.count ?? 0, bodies: this.bodies.length, faces: count((b) => c?.inMesh(b)), edges: count((b) => c?.inEdges(b)), outlines: count((b) => c?.inOutlines(b)) };
  }

  /** For the tests: the number of bodies from which chunks are made (Infinity: none). */
  setBatchFrom(bodies: number): void {
    this.batchFrom = bodies;
    this.batchesStale = true;
    this.requestRender();
  }

  /** For the tests: the state of the rest image and which passes the last frame drew. */
  restInfo(): { pipeline: boolean; frames: number; samplesDone: number; moving: boolean; lastFrame: string; passes: Record<string, boolean> | null; waiting: boolean } {
    return {
      pipeline: this.pipeline !== null,
      frames: this.rest.frameCount,
      samplesDone: this.rest.samplesDone,
      moving: this.rest.moving,
      lastFrame: this.lastFrameKind,
      passes: this.pipeline ? { ...this.pipeline.stats.last } : null,
      waiting: this.restTimer !== null || this.rest.wantsMore || this.batchTimer !== null,
    };
  }

  /** For the tests: the depth buffer, where the ground is, how often its shadow map was rendered, the render origin and pixel ratio. */
  graphicsInfo(): { reversedDepth: boolean; ground: { center: number[]; half: number } | null; shadowRenders: number; renderOrigin: number[]; pixelRatio: number } {
    const g = this.groundPlace;
    return { reversedDepth: this.backendInfo.reversedDepth, ground: g ? { center: [...g.center], half: g.half } : null, shadowRenders: this.shadowRenders, renderOrigin: [...this.renderOrigin], pixelRatio: this.renderer.getPixelRatio() };
  }

  /** Circles and arcs of a finished sketch are drawn for this zoom level (tests); null without arcs or for an unknown sketch. */
  sketchArcLevel(sketchId: string): number | null {
    return this.sketches.find((s) => s.data.id === sketchId)?.arcLevel ?? null;
  }

  private disposeBodies(list: BodyView[]): void {
    for (const b of list) {
      b.mesh.parent?.remove(b.mesh);
      // The passes of the see-through look share the body's geometry and the viewport's own materials: only the objects go.
      if (b.ghost) {
        b.ghost.depth.parent?.remove(b.ghost.depth);
        b.ghost.reset.parent?.remove(b.ghost.reset);
      }
      this.dropPart(b);
      b.cap?.dispose();
      this.meshes.give(b.share, b, [b.geometry, b.holes?.geometry]);
      if (!b.preview) for (const m of this.materialsOf(b)) m.dispose();
      // The sharing layers first: they only draw the buffers their source owns.
      for (const layer of [b.hiddenLayer, b.silhouetteHiddenLayer, b.edgeLayer, b.silhouetteLayer]) {
        if (!layer) continue;
        layer.group.parent?.remove(layer.group);
        layer.dispose();
      }
    }
    list.length = 0;
  }

  private disposeSketches(list: SketchView[]): void {
    for (const s of list) {
      for (const l of s.layers) {
        l.layer.group.parent?.remove(l.layer.group);
        l.layer.dispose();
      }
    }
    list.length = 0;
  }

  private afterContentChange(refit = true): void {
    // Selected things may have gone; the planes follow the size of the content.
    this.selection = this.selection.filter((r) => this.refExists(r));
    if (this.hover && !this.refExists(this.hover)) this.hover = null;
    this.rebuildPlanes();
    this.highlightDirty = true;
    if (refit && this.autoFit && this.fitted) {
      this.view = this.fittedView(this.view);
      for (const l of this.listeners.view) l(this.getView());
    }
    this.requestRender();
  }

  private refExists(ref: EntityRef): boolean {
    switch (ref.kind) {
      case "plane": return true;
      case "face": return this.pickBodies().some((b) => b.data.id === ref.bodyId && b.faceIndex.has(ref.faceId));
      case "body": return this.pickBodies().some((b) => b.data.id === ref.bodyId);
      case "component": return this.pickBodies().some((b) => b.data.component === ref.componentId);
      case "edge": return this.pickBodies().some((b) => b.data.id === ref.bodyId && b.edges?.owners.includes(ref.edgeId));
      case "vertex": return this.vertexPoint(ref.bodyId, ref.vertexId) !== null;
      case "construction": {
        // An origin axis is a pick target of its own (no step): it exists while it is drawn.
        const origin = originAxisOfStepId(ref.stepId);
        if (isOriginPointStepId(ref.stepId)) return pointDrawn(this.originState());
        return origin !== null ? this.axisDrawn(axisIndexOf(origin)) : this.constructionItems.some((i) => i.stepId === ref.stepId || i.stepId.startsWith(`${ref.stepId}:`));
      }
      case "sketchPoint": return this.sketchPointAt(ref.sketchId, ref.pointId) !== null;
      case "sketch": return this.sketches.some((s) => s.data.id === ref.sketchId && s.data.entities.some((e) => e.id === ref.entityId));
      case "profile": return this.profileLayer.has(ref.sketchId, ref.regionId);
    }
  }

  setGridVisible(visible: boolean): void {
    this.grid.gridVisible = visible;
    this.applyOriginVisibility();
  }

  setOriginVisible(visible: boolean): void {
    this.originVisible = visible;
    this.applyOriginVisibility();
  }

  setOriginParts(parts: OriginParts): void {
    this.partsShown = {
      planes: { xy: parts.planes?.xy ?? true, xz: parts.planes?.xz ?? true, yz: parts.planes?.yz ?? true },
      axes: [parts.axes?.x ?? true, parts.axes?.y ?? true, parts.axes?.z ?? true],
    };
    this.applyOriginVisibility();
  }

  setPlaneChoice(on: boolean): void {
    this.planeChoice = on;
    this.applyOriginVisibility();
  }

  /** The eyes, the grid, the plane choice and the open sketch in one value (origin-visibility.ts decides from it). */
  private originState(): OriginState {
    return { originVisible: this.originVisible, planes: this.partsShown.planes, axes: this.partsShown.axes, gridVisible: this.grid.gridVisible, planeChoice: this.planeChoice, inSketchPlane: this.grid.inSketchPlane };
  }

  /** True while the origin plane is drawn (and so can be hovered and picked). */
  private planeDrawn(id: PlaneId): boolean {
    return planeDrawn(this.originState(), id);
  }

  /** True while the origin axis is drawn. */
  private axisDrawn(axis: AxisIndex): boolean {
    return axisDrawn(this.originState(), axis);
  }

  private anyAxisDrawn(): boolean {
    return this.axisDrawn(0) || this.axisDrawn(1) || this.axisDrawn(2);
  }

  /** Brings everything that depends on the eyes of the origin, the grid, the plane choice and the open sketch up to date. */
  private applyOriginVisibility(): void {
    for (const p of this.planes) {
      const drawn = this.planeDrawn(p.id);
      p.fill.visible = drawn;
      p.outline.visible = drawn;
    }
    this.axes.setShown([this.axisDrawn(0), this.axisDrawn(1), this.axisDrawn(2)]);
    const point = pointDrawn(this.originState());
    this.originPointRing.group.visible = point && this.originPointRing.count > 0;
    this.originPointDisc.group.visible = point && this.originPointDisc.count > 0;
    if (!this.anyAxisDrawn()) this.axes.setHover(null);
    const dropPlane = (r: EntityRef | null) => r?.kind === "plane" && !this.planeDrawn(r.plane);
    this.selection = this.selection.filter((r) => !dropPlane(r));
    if (dropPlane(this.hover)) this.hover = null;
    if (this.originHover && (this.originHover.kind === "plane" ? !this.planeDrawn(this.originHover.plane) : !this.axisDrawn(axisIndexOf(this.originHover.axis)))) this.setOriginHover(null);
    this.highlightDirty = true;
    this.requestRender();
  }

  originInfo(): OriginInfo {
    const state = this.originState();
    return {
      edge: this.planeEdge(),
      planes: { xy: planeDrawn(state, "xy"), xz: planeDrawn(state, "xz"), yz: planeDrawn(state, "yz") },
      axes: [axisDrawn(state, 0), axisDrawn(state, 1), axisDrawn(state, 2)],
      point: pointDrawn(state),
      choice: this.planeChoice,
      hover: this.originHover,
    };
  }

  /** Tells the host which plane or axis the pointer is on (only when that changed). */
  private setOriginHover(next: OriginHover | null): void {
    const same = (a: OriginHover | null, b: OriginHover | null) => (a === null || b === null ? a === b : a.kind === b.kind && (a.kind === "plane" ? a.plane === (b as { plane: PlaneId }).plane : a.axis === (b as { axis: string }).axis));
    if (same(this.originHover, next)) return;
    this.originHover = next;
    for (const l of this.listeners.originHover) l(next);
  }

  /** The disc and the ring of the origin point, in the colours of the style. Sizes are px; the place and the scale follow the camera in draw(). */
  private styleOriginPoint(): void {
    const o = this.style.originPoint;
    this.originPointRing.set([{ u: 0, v: 0, radiusPx: o.haloRadiusPx, color: o.haloColor }]);
    this.originPointRing.setRingInner(o.radiusPx / o.haloRadiusPx);
    this.originPointRing.setOpacity(o.haloOpacity);
    this.originPointDisc.set([{ u: 0, v: 0, radiusPx: o.radiusPx, color: o.color }]);
    this.applyOriginVisibility();
  }

  setDisplayStyle(style: DisplayStyle): void {
    if (style === this.displayStyle) return;
    this.displayStyle = style;
    for (const b of this.bodies) this.applyDisplayTo(b);
    this.facesChanged();
    this.updateGround();
    this.configureRest();
    this.requestRender();
  }

  getDisplayStyle(): DisplayStyle {
    return this.displayStyle;
  }

  setConstructionPickables(items: readonly ConstructionPickable[] | null): void {
    this.constructionItems = items ? [...items] : [];
    this.systemReveal = new Set();
    // Picked things that are not registered any more drop out, and what is under the pointer may be another thing now.
    this.selection = this.selection.filter((r) => this.refExists(r));
    if (this.hover && !this.refExists(this.hover)) {
      this.hover = null;
      for (const l of this.listeners.hover) l(null);
    }
    this.clearHits();
    this.highlightDirty = true;
    this.requestRender();
  }

  setCosmeticThreads(items: readonly CosmeticThread[] | null): void {
    this.cosmeticThreads = items ? [...items] : [];
    this.shareThreads();
    this.requestRender();
  }

  setPickKinds(kinds: readonly PickKind[] | null): void {
    this.pickKinds = kinds ? new Set(kinds) : null;
    // A command that accepts construction geometry asks for planes: the planes of the coordinate systems show then.
    this.requestRender();
  }

  setPickScope(takes: ((ref: EntityRef) => boolean) | null): void {
    if (takes === this.pickScope) return;
    this.pickScope = takes;
    this.clearHits();
    if (this.hover && !this.inScope(this.hover)) {
      this.hover = null;
      this.highlightDirty = true;
      for (const l of this.listeners.hover) l(null);
    }
    this.requestRender();
  }

  offerPick(ref: EntityRef): boolean {
    if (this.pickKinds === null || !this.pickKinds.has(ref.kind)) return false;
    const result: PickResult = { ref, point: [0, 0, 0], depth: 0, distancePx: 0 };
    for (const l of this.listeners.pick) l(result, { shift: false, ctrl: false, alt: false });
    return true;
  }

  /**
   * Whether the active field can take a plane: nothing restricts the picks, a sketch plane is being chosen, or the host's kinds name planes. A field for an
   * axis or a point lists construction geometry and corners or edges but no plane, so the planes of a coordinate system are not shown and not hit for it.
   */
  private planesTakeable(): boolean {
    return fieldTakesPlanes(this.pickKinds, this.planeChoice);
  }

  /** A command asks for a plane: a sketch plane is being chosen, or the active field of a dialog takes planes and construction geometry. */
  private askingForPlanes(): boolean {
    return fieldAsksForPlanes(this.pickKinds, this.planeChoice);
  }

  /** The systems whose planes show because of the pointer: none while the active field cannot take a plane. */
  private revealedSystems(): ReadonlySet<string> {
    return this.planesTakeable() ? this.systemReveal : NO_SYSTEMS;
  }

  /** The systems the hover by the pointer touches (a hover set by the host reveals nothing). */
  private pointerTouched(): ReadonlySet<string> {
    const step = this.hoverByPointer ? systemOfRef(this.hover) : null;
    return step === null ? NO_SYSTEMS : new Set([step]);
  }

  /** What decides which planes of the coordinate systems a pick may hit: with a ray, also the systems the pointer travels over (no flicker from an axis onto a plane). */
  private revealInput(ray?: Ray, basis?: ReturnType<typeof cameraBasis>): RevealInput {
    let revealed = this.revealedSystems();
    if (ray && basis && this.planesTakeable()) {
      const systems = splitCoordinateSystems(this.constructionItems).systems;
      if (systems.length > 0) revealed = nextReveal(this.systemReveal, this.pointerTouched(), systemsUnderRay(systems, ray, basis));
    }
    return { hover: this.hover, selection: this.selection, revealed, asking: this.askingForPlanes(), takesPlanes: this.planesTakeable() };
  }

  /** Brings the revealed systems up to date after the hover changed at the pointer position (x, y), or drops them (no position: the pointer left). */
  private refreshReveal(at: { x: number; y: number } | null): void {
    let next: ReadonlySet<string> = NO_SYSTEMS;
    const systems = splitCoordinateSystems(this.constructionItems).systems;
    if (at && systems.length > 0 && this.planesTakeable()) {
      const basis = cameraBasis(this.view);
      next = nextReveal(this.systemReveal, this.pointerTouched(), systemsUnderRay(systems, screenRay(this.view, this.lens, at.x, at.y, basis), basis));
    }
    if (next.size === this.systemReveal.size && [...next].every((step) => this.systemReveal.has(step))) return;
    this.systemReveal = next;
    this.requestRender();
  }

  setCrossingMarks(marks: CrossingMarks | null): void {
    this.crossingMarks = marks;
    this.requestRender();
  }

  overlayMarks(): OverlayMarks {
    return this.overlay;
  }

  onOverlayMarks(listener: () => void): () => void {
    this.overlayListeners.add(listener);
    return () => {
      this.overlayListeners.delete(listener);
    };
  }

  /** What picking may return: the host's restriction (setPickKinds) when there is one, otherwise what the selection filters let through. */
  private allowed(kind: PickKind): boolean {
    if (this.pickKinds !== null) return this.pickKinds.has(kind);
    if (kind === "face") return wantsSurfaces(this.selectFilter);
    if (kind === "edge") return this.selectFilter.edge;
    if (kind === "vertex") return this.selectFilter.vertex;
    if (kind === "sketch") return this.selectFilter.sketch;
    // Construction planes, axes and points belong to the filter "Skizze, Konstruktion".
    if (kind === "construction") return this.selectFilter.sketch;
    // A closed area belongs to its sketch: the filter "Skizze" lets it through (off, the face under it is what a click takes).
    if (kind === "profile") return this.selectFilter.sketch;
    // The points of finished sketches are offered only to a host that asks for them (setPickKinds); at rest the sketch lines are what a click takes.
    if (kind === "sketchPoint") return false;
    return true;
  }

  setSelectFilter(filter: SelectFilter): void {
    this.selectFilter = { ...filter };
    // What is under the pointer may be another thing now.
    this.clearHits();
    if (this.hover) {
      this.hover = null;
      for (const l of this.listeners.hover) l(null);
    }
    this.highlightDirty = true;
    this.requestRender();
  }

  getSelectFilter(): SelectFilter {
    return this.selectFilter;
  }

  setSelectThrough(on: boolean): void {
    if (this.selectThrough === on) return;
    this.selectThrough = on;
    this.clearHits();
    // Hidden things are drawn through the others while the option is on (rebuildHighlights).
    this.highlightDirty = true;
    this.requestRender();
  }

  getSelectThrough(): boolean {
    return this.selectThrough;
  }

  setMarkFill(on: boolean): void {
    if (this.markFill === on) return;
    this.markFill = on;
    this.highlightDirty = true;
    this.requestRender();
  }

  private componentOf(bodyId: string): string | null {
    return this.pickBodies().find((b) => b.data.id === bodyId)?.data.component ?? null;
  }

  /**
   * What the selection works on: the committed bodies and finished sketches. Every body hides what is behind it, whatever its opacity: the
   * transparency of a body never decides what can be selected.
   */
  private selectScene(): SelectScene {
    return {
      view: this.view,
      lens: this.lens,
      bodies: this.pickShapes().map((s) => ({ id: s.body.data.id, component: s.body.data.component ?? null, at: s.body.at, ...this.regionOf(s), edges: s.edges })),
      sketches: this.sketches.map((s) => ({ id: s.data.id, buffers: s.layers.map((l) => l.buffers) })),
      linesSeeThrough: displayLook(this.displayStyle).linesSeeThrough,
    };
  }

  selectRegion(region: Region, options?: { through?: boolean; filter?: SelectFilter }): EntityRef[] {
    return selectInScene(this.selectScene(), { region, filter: options?.filter ?? this.selectFilter, through: options?.through ?? this.selectThrough }).filter((r) => this.inScope(r));
  }

  hitStack(clientX: number, clientY: number): HitEntry[] {
    const rect = this.canvas.getBoundingClientRect();
    return this.hitStackLocal(clientX - rect.left, clientY - rect.top);
  }

  /**
   * Everything under the pointer, nearest first: every surface the line of sight passes through (a face, or its body or component when
   * faces are not wanted), the edges and sketch lines within a few pixels. A thing behind a solid is marked hidden. The order is the
   * distance from the camera along the line of sight and nothing else: no transparency value decides what is chosen.
   */
  private hitStackLocal(x: number, y: number): HitEntry[] {
    const basis = cameraBasis(this.view);
    const ray = screenRay(this.view, this.lens, x, y, basis);
    const forward = (t: number) => t * dot(ray.dir, basis.forward);
    const at = (t: number): Vec3 => [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, ray.origin[2] + ray.dir[2] * t];
    const filter = this.selectFilter;
    const epsilon = Math.max(this.view.distance * 2e-3, 1e-4);
    const seeThrough = displayLook(this.displayStyle).linesSeeThrough;
    const shapes = this.pickShapes();
    const surfaces: { bodyId: string; faceId: number; component: string | null; point: Vec3; depth: number }[] = [];
    for (const s of shapes) {
      for (const hit of allHits(rayIn(s.body.at, ray), s.solid)) {
        surfaces.push({ bodyId: s.body.data.id, faceId: hit.faceId, component: s.body.data.component ?? null, point: at(hit.t), depth: forward(hit.t) });
      }
    }
    // Every solid surface hides what is behind it, also when the filters do not let it be picked itself.
    let solidDepth = Infinity;
    for (const h of surfaces) solidDepth = Math.min(solidDepth, h.depth);
    const entries: HitEntry[] = [];
    for (const h of surfaces) {
      const ref = surfaceRef(h.faceId === CAP_FACE ? { ...filter, face: false } : filter, h.bodyId, h.faceId, h.component);
      if (ref) entries.push({ ref, point: h.point, depth: h.depth, distancePx: 0, hidden: h.depth > solidDepth + epsilon });
    }
    if (filter.edge) {
      for (const { body, edges } of shapes) {
        if (!edges) continue;
        for (const hit of nearOwners(this.view, this.lens, edges, x, y, EDGE_PICK_PX, basisIn(body.at, basis))) {
          entries.push({ ref: { kind: "edge", bodyId: body.data.id, edgeId: hit.owner }, point: pointOut(body.at, hit.point), depth: hit.depth, distancePx: hit.distancePx, hidden: !seeThrough && hit.depth > solidDepth + epsilon });
        }
      }
    }
    if (filter.vertex) {
      for (const { body, vertices } of shapes) {
        if (!vertices) continue;
        for (const hit of nearPoints(this.view, this.lens, vertices, x, y, VERTEX_PICK_PX, basisIn(body.at, basis))) {
          entries.push({ ref: { kind: "vertex", bodyId: body.data.id, vertexId: hit.index }, point: pointOut(body.at, hit.point), depth: hit.depth, distancePx: hit.distancePx, hidden: !seeThrough && this.vertexHidden(hit, epsilon, basis) });
        }
      }
    }
    if (filter.sketch) {
      if (this.constructionItems.length > 0) {
        const found = constructionHits(pickableItems(this.constructionInScope(), this.revealInput(ray, basis)), { view: this.view, lens: this.lens, ray, x, y, basis });
        for (const hit of [...found.point, ...found.axis, ...found.plane, ...found.systemPlane]) {
          entries.push({ ref: hit.ref, point: hit.point, depth: hit.depth, distancePx: hit.distancePx, hidden: !seeThrough && hit.depth > solidDepth + epsilon });
        }
      }
      for (const sketch of this.sketches) {
        for (const l of sketch.layers) {
          for (const hit of nearOwners(this.view, this.lens, l.buffers, x, y, SKETCH_PICK_PX, basis)) {
            entries.push({ ref: { kind: "sketch", sketchId: sketch.data.id, entityId: hit.owner }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx, hidden: !seeThrough && hit.depth > solidDepth + epsilon });
          }
        }
      }
    }
    return orderHits(entries.filter((e) => this.inScope(e.ref)), epsilon);
  }

  private clearHits(): void {
    const had = this.hitList.length > 0;
    this.hitList = [];
    this.hitIndex = 0;
    this.hitSig = "";
    this.hitWheel = 0;
    if (had) for (const l of this.listeners.hits) l(null);
  }

  private emitHits(): void {
    const entry = this.hitList[this.hitIndex];
    const info: HitStackInfo | null = entry ? { index: this.hitIndex, count: this.hitList.length, entry, x: this.hitAt.x, y: this.hitAt.y } : null;
    for (const l of this.listeners.hits) l(info);
  }

  /** The hover while "Durch auswählen" is on: the shown hit of the stack under the pointer (the nearest one when the stack is new). */
  private updateThroughHover(x: number, y: number): void {
    const stack = this.hitStackLocal(x, y);
    if (stack.length === 0) {
      this.clearHits();
      this.updateHover(this.pickLocal(x, y));
      return;
    }
    const sig = hitSignature(stack);
    if (sig !== this.hitSig) {
      this.hitSig = sig;
      this.hitIndex = 0;
    }
    this.hitList = stack;
    this.hitAt = { x, y };
    const entry = stack[this.hitIndex]!;
    this.updateHover({ ref: entry.ref, point: entry.point, depth: entry.depth, distancePx: entry.distancePx });
    this.emitHits();
  }

  cycleHit(delta: number): void {
    if (this.hitList.length === 0) return;
    this.hitIndex = cycleIndex(this.hitIndex, this.hitList.length, delta);
    const entry = this.hitList[this.hitIndex]!;
    this.updateHover({ ref: entry.ref, point: entry.point, depth: entry.depth, distancePx: entry.distancePx });
    this.emitHits();
    this.requestRender();
  }

  setRegionInput(on: boolean): void {
    this.regionInput = on;
    if (!on) this.cancelRegionDrag();
  }

  cancelRegionDrag(): void {
    const d = this.regionDrag;
    if (!d) return;
    if (this.canvas.hasPointerCapture(d.pointerId)) this.canvas.releasePointerCapture(d.pointerId);
    this.regionDrag = null;
    this.press = null;
    this.emitRegion("cancel", d.start, d.start, { shift: false, ctrl: false, alt: false }, "mouse");
  }

  private emitRegion(phase: RegionDragEvent["phase"], start: { x: number; y: number }, point: { x: number; y: number }, modifiers: Modifiers, pointerType: string): void {
    const event: RegionDragEvent = { phase, start: [start.x, start.y], point: [point.x, point.y], modifiers, pointerType };
    for (const l of this.listeners.regionDrag) l(event);
  }

  contentBounds(): Bounds {
    let b = emptyBounds();
    for (const x of [...this.bodies, ...this.sketches, ...this.previewBodies, ...this.previewSketches]) b = unionBounds(b, x.bounds);
    return unionBounds(unionBounds(b, this.profileLayer.bounds()), this.sketchLayerImpl.bounds());
  }

  // --- origin planes --------------------------------------------------------------------------------------------

  /**
   * Edge of the origin planes in mm: a small marker in the corner of the positive octant whose size on the screen is constant, a sixth
   * of the view's shorter side (origin-planes.ts). It follows the zoom and the window, never the content or the grid, so the planes
   * cannot cover the model. The axes are measured in the same edge (three-axes.ts).
   */
  private planeEdge(): number {
    return originPlaneEdge(this.view, this.lens);
  }

  /** The planes are built with edges of 1 unit and scaled to their size now, before every frame: no geometry is rebuilt by a zoom. */
  private scalePlanes(): void {
    if (this.planes.length === 0) return;
    const edge = this.planeEdge();
    for (const p of this.planes) {
      p.fill.scale.setScalar(edge);
      p.outline.group.scale.setScalar(edge);
    }
  }

  private rebuildPlanes(): void {
    for (const p of this.planes) {
      this.planeGroup.remove(p.fill);
      p.fill.geometry.dispose();
      p.fillMaterial.dispose();
      this.planeGroup.remove(p.outline.group);
      p.outline.dispose();
    }
    this.planes = [];
    for (const id of planeIds) {
      const frame = originPlaneFrame(id);
      // The square from the origin out to one edge in the plane's own axes (the edge is 1 here; scalePlanes sets the real size).
      const corners = originPlaneCorners(1).map((c) => planeToWorld(frame, [c[0], c[1]]));
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(corners.flat()), 3));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const fillMaterial = new THREE.MeshBasicMaterial({ color: this.style.lines.plane.color, transparent: true, opacity: this.style.plane.rest.fillOpacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const fill = new THREE.Mesh(geometry, fillMaterial);
      // Below everything else that is drawn translucent (face highlights, profiles, sketch lines): content lies over the planes.
      fill.renderOrder = 1;
      fill.frustumCulled = false;
      const loop = [...corners, corners[0]!];
      const positions = new Float32Array(4 * 6);
      for (let i = 0; i < 4; i++) { positions.set(loop[i]!, i * 6); positions.set(loop[i + 1]!, i * 6 + 3); }
      const outline = new LineLayer({ positions }, { renderOrder: 2 });
      const view: PlaneView = { id, frame, fill, fillMaterial, outline };
      this.planes.push(view);
      this.planeGroup.add(fill, outline.group);
      this.applyPlaneState(view);
    }
    this.scalePlanes();
    this.applyOriginVisibility();
  }

  /**
   * A plane is quiet at rest, stronger while a sketch plane is chosen, strongest under the pointer; a selected plane takes the selection
   * look. All in the theme's plane colour (the look of the three states comes from the style, see ViewportStyle.plane).
   */
  private applyPlaneState(p: PlaneView): void {
    const selected = this.selection.some((r) => r.kind === "plane" && r.plane === p.id);
    const hovered = this.hover?.kind === "plane" && this.hover.plane === p.id;
    if (selected) {
      p.fillMaterial.color.set(this.style.lines.selection.color);
      p.fillMaterial.opacity = this.style.opacity.selection;
      p.outline.applyStyle(this.style.lines.selection);
      p.outline.setOpacity(1);
      return;
    }
    const look = this.style.plane[hovered ? "hover" : this.planeChoice ? "choose" : "rest"];
    const line = this.style.lines.plane;
    p.fillMaterial.color.set(line.color);
    p.fillMaterial.opacity = look.fillOpacity;
    p.outline.applyStyle({ ...line, width: look.lineWidth });
    p.outline.setOpacity(look.lineOpacity);
  }

  // --- camera ---------------------------------------------------------------------------------------------------

  getView(): ViewState {
    return { ...this.view, target: [...this.view.target] };
  }

  setView(view: ViewState, animate = true): void {
    this.moveTo(view, animate);
  }

  /** Moves the camera to a view, eased or at once. The view is taken in the viewport's projection (a caller's view may not carry one). */
  private moveTo(target: ViewState, animate: boolean): void {
    // A move that is animated is one somebody asked for; a view that is set at once is the program's own (a document, a layout of views).
    if (animate) this.history.remember(this.getTargetView());
    this.goTo(target, animate);
  }

  private goTo(target: ViewState, animate: boolean): void {
    this.autoFit = false;
    this.zoomEase = null;
    const goal = this.held(withProjection(target, this.projection));
    const from = withProjection(this.view, this.projection);
    // A projection that changed with this move (a recalled pose) applies from the first frame on; the zoom value carries over.
    if (from.projection !== this.view.projection) {
      this.view = from;
      this.sketchLayerImpl.cameraChanged();
    }
    if (!animate || this.motionReduced() || viewsAreEqual(from, goal)) {
      this.animation = null;
      this.applyView(goal);
      return;
    }
    this.animation = { from, to: goal, start: performance.now(), duration: TRANSITION_MS };
    this.requestRender();
  }

  private applyView(view: ViewState): void {
    this.view = this.held(view);
    this.sketchLayerImpl.cameraChanged();
    for (const l of this.listeners.view) l(this.getView());
    this.requestRender();
  }

  previousView(animate = true): boolean {
    return this.goThrough(this.history.back(this.getTargetView()), animate);
  }

  nextView(animate = true): boolean {
    return this.goThrough(this.history.forward(this.getTargetView()), animate);
  }

  private goThrough(view: ViewState | null, animate: boolean): boolean {
    if (view) this.goTo(view, animate);
    return view !== null;
  }

  alignToAxis(key: AxisKey, animate = true): void {
    this.moveTo(viewAfterAxisClick(this.animation?.to ?? this.view, key), animate);
  }

  flipView(animate = true): void {
    // A held direction (a coupled view) does not turn, like every orbit.
    if (this.directionLock) return;
    this.moveTo(viewFromOppositeSide(this.animation?.to ?? this.view), animate);
  }

  getTargetView(): ViewState {
    const v = this.animation?.to ?? this.view;
    return { ...v, target: [...v.target] };
  }

  turnView(direction: TurnDirection, animate = true): void {
    const next = viewAfterTurn(this.animation?.to ?? this.view, direction);
    if (next) this.moveTo(next, animate);
  }

  tipView(direction: TipDirection, animate = true): void {
    const next = viewAfterTip(this.animation?.to ?? this.view, direction);
    if (next) this.moveTo(next, animate);
  }

  showStandardView(name: StandardViewName, animate = true): void {
    this.moveTo(viewFromAxis(this.animation?.to ?? this.view, axisOfViewName[name]), animate);
  }

  goHome(animate = true): void {
    this.moveTo(this.fittedView(startDirectionView(this.animation?.to ?? this.view, this.startDirection)), animate);
  }

  goIsometric(animate = true): void {
    this.moveTo(this.fittedView(homeView(this.animation?.to ?? this.view)), animate);
  }

  setStartDirection(start: StartDirection | null): void {
    this.startDirection = start ? { direction: [...start.direction], up: [...start.up] } : null;
  }

  showStartView(): void {
    this.goHome(false);
    // goHome counts as a move; a document that was just opened has not been moved by the user, so the content that arrives still fits.
    this.followContent();
    this.history.clear();
  }

  fitAll(animate = true): void {
    this.moveTo(this.fittedView(this.animation?.to ?? this.view), animate);
  }

  /** Into the strip a window over the view leaves free; false (and no move) when there is none worth using. */
  fitBeside(window: PageRect, animate = true): boolean {
    const covered = coveredSides(this.canvas.getBoundingClientRect(), window);
    if (!covered) return false;
    this.moveTo(fitBoundsBeside(this.animation?.to ?? this.view, this.lens, this.shownBounds(), covered), animate);
    return true;
  }

  /** The given view moved and zoomed so that the whole content is shown (an empty scene shows 200 mm around the origin). */
  fittedView(view: ViewState): ViewState {
    const { frame } = this.pictureLook ?? {};
    const { width, height } = this.lens;
    const lens = frame ? { fovY: 2 * Math.atan(tanHalfFov(this.lens) * frame.height), width: width * frame.width, height: height * frame.height } : this.lens;
    return fitBounds(view, lens, this.shownBounds());
  }

  private shownBounds(): Bounds {
    const bounds = this.contentBounds();
    return isEmptyBounds(bounds) ? { min: [-100, -100, -100], max: [100, 100, 100] } : bounds;
  }

  zoomToSelection(animate = true): boolean {
    let bounds = emptyBounds();
    for (const ref of this.selection) bounds = unionBounds(bounds, this.boundsOfRef(ref));
    return this.frameBounds(bounds, animate);
  }

  zoomToTarget(target: FitTarget | readonly FitTarget[], animate = true): boolean {
    const targets = (Array.isArray(target) ? target : [target]) as readonly FitTarget[];
    return this.frameBounds(targets.reduce((b, t) => unionBounds(b, this.boundsOfTarget(t)), emptyBounds()), animate);
  }

  /** The one framing routine of "Zoom auf Auswahl": the box with a 25 % margin; false (and no move) when the box is empty. */
  private frameBounds(bounds: Bounds, animate: boolean): boolean {
    if (isEmptyBounds(bounds)) return false;
    this.moveTo(fitBounds(this.animation?.to ?? this.view, this.lens, bounds, 1.25), animate);
    return true;
  }

  private boundsOfTarget(target: FitTarget): Bounds {
    if (target.kind === "sketch") return this.sketches.find((x) => x.data.id === target.sketchId)?.bounds ?? emptyBounds();
    return this.boundsOfRef(target);
  }

  private boundsOfRef(ref: EntityRef): Bounds {
    switch (ref.kind) {
      case "plane": {
        const edge = this.planeEdge();
        const frame = originPlaneFrame(ref.plane);
        let b = emptyBounds();
        for (const c of [[0, 0], [edge, edge]] as const) b = expandBounds(b, planeToWorld(frame, c));
        return b;
      }
      case "face": {
        const body = this.pickBodies().find((x) => x.data.id === ref.bodyId);
        const tris = body?.faceIndex.get(ref.faceId);
        if (!body || !tris) return emptyBounds();
        return body.at ? boundsOfPositions(placedXyz(body.at, copyTriangles(body.data, tris).positions)) : trianglesBounds(body.data, tris);
      }
      case "body": return this.pickBodies().find((x) => x.data.id === ref.bodyId)?.bounds ?? emptyBounds();
      case "component": {
        let b = emptyBounds();
        for (const x of this.pickBodies()) if (x.data.component === ref.componentId) b = unionBounds(b, x.bounds);
        return b;
      }
      case "edge": {
        const body = this.pickBodies().find((x) => x.data.id === ref.bodyId);
        if (!body?.edges) return emptyBounds();
        return body.at ? boundsOfPositions(placedXyz(body.at, segmentsOfOwner(body.edges, ref.edgeId))) : this.ownerBounds(body.edges, ref.edgeId);
      }
      case "vertex": {
        const point = this.vertexPoint(ref.bodyId, ref.vertexId);
        return point ? expandBounds(emptyBounds(), point) : emptyBounds();
      }
      case "construction": return this.boundsOfConstruction(ref.stepId);
      case "sketchPoint": {
        const point = this.sketchPointAt(ref.sketchId, ref.pointId);
        return point ? expandBounds(emptyBounds(), point) : emptyBounds();
      }
      case "sketch": {
        const sketch = this.sketches.find((x) => x.data.id === ref.sketchId);
        let b = emptyBounds();
        for (const l of sketch?.layers ?? []) b = unionBounds(b, this.ownerBounds(l.buffers, ref.entityId));
        return b;
      }
      case "profile": return this.profileLayer.boundsOf(ref.sketchId, ref.regionId);
    }
  }

  private boundsOfConstruction(stepId: string): Bounds {
    let b = emptyBounds();
    if (isOriginPointStepId(stepId)) return expandBounds(b, [0, 0, 0]);
    const origin = originAxisOfStepId(stepId);
    if (origin !== null) {
      const d = axisDirections[axisIndexOf(origin)]!;
      const reach = this.planeEdge() * ORIGIN_AXIS_DRAW_EDGES;
      return expandBounds(expandBounds(b, [-d[0] * reach, -d[1] * reach, -d[2] * reach]), [d[0] * reach, d[1] * reach, d[2] * reach]);
    }
    // The bare id of a coordinate system names all seven of its parts.
    for (const item of this.constructionItems) {
      if (item.stepId !== stepId && !item.stepId.startsWith(`${stepId}:`)) continue;
      if (item.type === "point") b = expandBounds(b, item.point);
      else if (item.type === "axis") b = expandBounds(expandBounds(b, item.from), item.to);
      else if (item.type === "curve") {
        for (const line of item.polylines) for (const p of line) b = expandBounds(b, p);
      } else {
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const f = item.frame;
          b = expandBounds(b, [0, 1, 2].map((k) => f.origin[k]! + f.xAxis[k]! * su * item.halfWidth + f.yAxis[k]! * sv * item.halfHeight) as unknown as Vec3);
        }
      }
    }
    return b;
  }

  private ownerBounds(buffers: SegmentBuffers, owner: number): Bounds {
    let b = emptyBounds();
    const p = segmentsOfOwner(buffers, owner);
    for (let i = 0; i + 2 < p.length; i += 3) b = expandBounds(b, [p[i]!, p[i + 1]!, p[i + 2]!]);
    return b;
  }

  setOrbitPivot(point: Vec3 | null): void {
    this.orbitPivot = point;
  }

  setOrbitPivotMode(mode: OrbitPivotMode): void {
    this.orbitPivotMode = mode;
  }

  getOrbitPivotMode(): OrbitPivotMode {
    return this.orbitPivotMode;
  }

  /**
   * The point an orbit that was pressed here (client px, null: no point) turns around: the host's fixed pivot; else by the pivot mode the middle
   * of the content while all of it is in sight, or the surface point of the body face under the pointer (the same CPU picking as hover);
   * else none (the view target). The view itself never moves to bring the point anywhere.
   */
  private pivotAt(at: { x: number; y: number } | null): Vec3 | null {
    if (this.orbitPivot) return this.orbitPivot;
    if (this.orbitPivotMode === "target") return null;
    const centre = this.orbitPivotMode === "auto" ? centreInSight(this.contentBounds(), this.view, this.lens) : null;
    if (centre || !at) return centre;
    const { x: clientX, y: clientY } = at;
    const rect = this.canvas.getBoundingClientRect();
    const ray = screenRay(this.view, this.lens, clientX - rect.left, clientY - rect.top);
    const hit = this.nearestSolid(ray);
    return hit ? [ray.origin[0] + ray.dir[0] * hit.t, ray.origin[1] + ray.dir[1] * hit.t, ray.origin[2] + ray.dir[2] * hit.t] : null;
  }

  beginOrbit(clientX?: number, clientY?: number): void {
    this.pressOrbit(clientX === undefined || clientY === undefined ? null : { x: clientX, y: clientY });
    this.hostOrbit = true;
  }

  endOrbit(): void {
    if (!this.hostOrbit) return;
    this.hostOrbit = false;
    this.releaseOrbit(true);
  }

  orbitMark(): OrbitMark | null {
    return this.mark;
  }

  onOrbitMark(listener: () => void): () => void {
    this.markListeners.add(listener);
    return () => { this.markListeners.delete(listener); };
  }

  private setMark(mark: OrbitMark | null): void {
    if (sameOrbitMark(mark, this.mark)) return;
    this.mark = mark;
    for (const listener of [...this.markListeners]) listener();
  }

  /** An orbit is pressed: nothing turns before its first move. One that still runs (a swipe) ends where it is. */
  private pressOrbit(at: { x: number; y: number } | null): void {
    this.releaseOrbit(false);
    this.orbitPress = { at };
  }

  /** One move of the running orbit. Everything else that moved the view since the last one (a wheel zoom) is taken in: the orbit goes on from there. */
  private moveOrbit(dxPx: number, dyPx: number, steps: boolean): void {
    // A held direction does not turn (pan and zoom still work).
    if (this.directionLock || !this.orbitPress) return;
    if (!this.orbit) this.history.remember(this.getTargetView());
    this.autoFit = false;
    this.animation = null;
    if (this.orbit?.view !== this.view) {
      const pivot = this.orbit ? this.orbit.pivot : this.pivotAt(this.orbitPress.at);
      this.orbit = new OrbitDrag(this.view, { mode: this.orbitMode, pivot, sketch: this.sketchLayerImpl.straightDirection() });
    }
    const orbit = this.orbit;
    if (!orbit) return;
    this.applyView(orbit.move(dxPx, dyPx, steps));
    const at = worldToScreen(this.view, this.lens, orbit.pivot ?? this.view.target);
    this.setMark({ at: at ? { x: Math.round(at.x), y: Math.round(at.y) } : null, goal: orbit.goalName() });
  }

  /** The orbit ends; `straighten`: an almost straight view turns the last bit by itself. */
  private releaseOrbit(straighten: boolean): void {
    if (this.wheelOrbit !== null) clearTimeout(this.wheelOrbit);
    this.wheelOrbit = null;
    const orbit = this.orbit;
    this.orbit = null;
    this.orbitPress = null;
    this.setMark(null);
    const goal = straighten && orbit && orbit.view === this.view ? orbit.goal() : null;
    if (!goal) return;
    if (this.motionReduced()) this.applyView(goal);
    else {
      this.animation = { from: this.view, to: goal, start: performance.now(), duration: STRAIGHTEN_MS, ease: (t) => 1 - Math.pow(1 - t, 3) };
      this.requestRender();
    }
  }

  setProjection(projection: Projection, _animate = true): void {
    // A held direction is a standard view: it stays orthographic.
    if (projection === this.projection || this.directionLock) return;
    this.projection = projection;
    // The zoom value stays as it is, so the target keeps its size on the screen: the orthographic height is derived from the
    // camera's own distance once, here, and from then on only zooming changes it.
    if (this.animation) {
      this.animation.from = withProjection(this.animation.from, projection);
      this.animation.to = withProjection(this.animation.to, projection);
    }
    this.applyView(withProjection(this.view, projection));
  }

  getProjection(): Projection {
    return this.projection;
  }

  setOrbitMode(mode: OrbitMode, animate = true): void {
    this.orbitMode = mode;
    if (mode !== "turntable") return;
    // A turntable keeps Z vertical: a view the free orbit rolled is levelled (the eye stays, the picture turns upright).
    const goal = this.animation?.to ?? this.view;
    if (goal.roll) this.moveTo(levelView(goal), animate);
  }

  getOrbitMode(): OrbitMode {
    return this.orbitMode;
  }

  setDirectionLock(lock: DirectionLock | null): void {
    this.directionLock = lock ? { azimuth: lock.azimuth, elevation: lock.elevation } : null;
    if (!lock) return;
    // Held at once: a running transition ends, the view turns to the direction and goes orthographic (the zoom value stays).
    this.projection = "orthographic";
    this.animation = null;
    this.zoomEase = null;
    this.applyView(this.view);
  }

  changeFrame(at: Placement, sky: Quat): void {
    const turn = (view: ViewState): ViewState => viewIn(at, view);
    // A running orbit goes on from the new numbers, about another point; one that ends here ends where it is.
    this.releaseOrbit(false);
    this.history.convert(turn);
    if (this.orbitPivot) this.orbitPivot = applyPlacement(at, this.orbitPivot);
    if (this.startDirection) this.startDirection = startDirectionIn(at, this.startDirection);
    if (this.zoomEase) this.zoomEase = { ...this.zoomEase, anchor: applyPlacement(at, this.zoomEase.anchor) };
    const running = this.animation;
    if (running) {
      // The rest of a transition goes from where the camera is now: between two views the way differs in other coordinates, its two ends do not.
      const now = performance.now();
      this.animation = { from: turn(this.view), to: this.held(turn(running.to)), start: now, duration: Math.max(1, running.duration - (now - running.start)) };
    }
    // The content comes again in the new coordinates, and that is no new content to fit.
    if (this.fitted) this.autoFit = false;
    this.setSky(sky);
    this.applyView(turn(this.view));
  }

  getDirectionLock(): DirectionLock | null {
    return this.directionLock ? { ...this.directionLock } : null;
  }

  /** The view with the held direction (upright, orthographic), or unchanged without a lock. */
  private held(view: ViewState): ViewState {
    const lock = this.directionLock;
    if (!lock) return view;
    return withProjection(withRoll({ ...view, azimuth: lock.azimuth, elevation: lock.elevation }, 0), "orthographic");
  }

  followContent(): void {
    this.autoFit = true;
  }

  followsContent(): boolean {
    return this.autoFit;
  }

  getCameraPose(): CameraPose {
    // A pose is always one of the lens the view has by itself: a saved view shows the same size whatever lens it was saved with.
    const view = this.animation?.to ?? this.view;
    return poseOfView({ ...view, distance: view.distance * this.lensShare() }, { ...this.lens, fovY: DEFAULT_FOV_Y });
  }

  /** The distance the view's own lens needs for the same size, as a part of the present one. */
  private lensShare(): number {
    return tanHalfFov(this.lens) / Math.tan(DEFAULT_FOV_Y / 2);
  }

  setCameraPose(pose: CameraPose, animate = true): void {
    const found = viewOfPose(pose, { ...this.lens, fovY: DEFAULT_FOV_Y });
    const view = found && { ...found, distance: found.distance / this.lensShare() };
    // A pose without usable numbers (a damaged document) leaves the camera where it is.
    if (!view) return;
    if (!this.directionLock) this.projection = view.projection ?? "perspective";
    this.moveTo(view, animate);
  }

  orbitBy(dxPx: number, dyPx: number): void {
    if (this.hostOrbit) this.moveOrbit(dxPx, dyPx, stepsHeldNow());
    else this.orbitStep(dxPx, dyPx);
  }

  /** One turn on its own in the current mode, around the host's fixed pivot or the view target. */
  private orbitStep(dxPx: number, dyPx: number): void {
    // A held direction does not turn (pan and zoom still work).
    if (this.directionLock) return;
    this.autoFit = false;
    this.animation = null;
    this.applyView(orbitInMode(this.orbitMode, this.view, dxPx, dyPx, this.orbitPivot ?? undefined));
  }

  panBy(dxPx: number, dyPx: number): void {
    // Moves in a row are one entry; a drag of this view starts its own (startDrag).
    this.history.rememberRun("pan", this.getTargetView());
    this.panStep(dxPx, dyPx);
  }

  private panStep(dxPx: number, dyPx: number): void {
    this.autoFit = false;
    this.animation = null;
    this.applyView(panByPixels(this.view, this.lens, dxPx, dyPx));
  }

  zoomBy(factor: number, clientX?: number, clientY?: number): void {
    this.rememberZoom(clientX, clientY);
    this.autoFit = false;
    this.animation = null;
    this.zoomEase = null;
    this.applyView(zoomAbout(this.view, this.zoomAnchor(clientX, clientY), factor));
  }

  /** Zooming several times at one place is one entry of the view history. */
  private rememberZoom(clientX = 0, clientY = 0): void {
    const p = this.zoomPlace;
    if (Math.hypot(clientX - p.x, clientY - p.y) > ZOOM_PLACE_PX) this.zoomPlace = { x: clientX, y: clientY, n: p.n + 1 };
    this.history.rememberRun(`zoom ${this.zoomPlace.n}`, this.getTargetView());
  }

  /** The world point a zoom goes towards: the surface under the pointer; where there is none, the point at the target's depth. */
  private zoomAnchor(clientX?: number, clientY?: number): Vec3 {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX === undefined ? this.lens.width / 2 : clientX - rect.left;
    const y = clientY === undefined ? this.lens.height / 2 : clientY - rect.top;
    const basis = cameraBasis(this.view);
    const ray = screenRay(this.view, this.lens, x, y, basis);
    const hit = this.nearestSolid(ray);
    return hit ? [ray.origin[0] + ray.dir[0] * hit.t, ray.origin[1] + ray.dir[1] * hit.t, ray.origin[2] + ray.dir[2] * hit.t] : focalPlanePoint(this.view, ray, basis);
  }

  /**
   * A zoom that is eased in over the next frames (a mouse-wheel notch): the factor is added to what is still pending, so notches
   * in quick succession accumulate, and the frames apply it bit by bit (see zoomEaseStep). The point under the pointer is looked
   * up once per notch, not per frame.
   */
  private zoomEaseBy(factor: number, clientX: number, clientY: number): void {
    this.rememberZoom(clientX, clientY);
    this.autoFit = false;
    this.animation = null;
    const anchor = this.zoomAnchor(clientX, clientY);
    const ease = this.zoomEase ?? { anchor, pendingLn: 0, lastAt: 0 };
    ease.anchor = anchor;
    ease.pendingLn += Math.log(factor);
    this.zoomEase = ease;
    this.requestRender();
  }

  private stepZoomEase(now: number): void {
    const ease = this.zoomEase;
    if (!ease) return;
    const first = ease.lastAt === 0;
    const sinceLast = now - ease.lastAt;
    ease.lastAt = now;
    // The first frame of an easing has no earlier frame to measure from: it takes a nominal frame of 8 ms (a 120 Hz screen).
    const step = zoomEaseStep(ease.pendingLn, first || sinceLast <= 0 ? 8 : sinceLast);
    ease.pendingLn = step.remaining;
    if (step.remaining === 0) this.zoomEase = null;
    if (step.apply === 0) return;
    this.view = zoomAbout(this.view, ease.anchor, Math.exp(step.apply));
    this.sketchLayerImpl.cameraChanged();
    for (const l of this.listeners.view) l(this.getView());
  }

  // --- frame loop -----------------------------------------------------------------------------------------------

  sketchLayer(): SketchLayer {
    return this.sketchLayerImpl;
  }

  /** Something visible changed: draw a frame (the rest image starts again). */
  requestRender(): void {
    this.rest.invalidate();
    this.scheduleFrame();
  }

  /** A frame without a change of its own (a wait for idle, a capture, the next rest sample). */
  private scheduleFrame(): void {
    if (this.disposed || this.rafId !== 0 || this.picture) return;
    this.rafId = requestAnimationFrame((now) => this.frame(now));
  }

  /** A drag that orbits or pans is held: the camera may move any moment, so the view stays at moving frames. */
  private gestureActive(): boolean {
    return this.drag !== null || this.hostOrbit;
  }

  /** The rest frames start when the camera has stood still for REST_DELAY_MS (checked again while a drag is held). */
  private armRestTimer(): void {
    this.clearRestTimer();
    const wait = this.gestureActive() ? REST_DELAY_MS : Math.max(0, this.rest.restAt - performance.now()) + 1;
    this.restTimer = setTimeout(() => {
      this.restTimer = null;
      if (this.disposed || !this.pipeline) return;
      if (this.gestureActive()) {
        this.armRestTimer();
        return;
      }
      this.scheduleFrame();
    }, wait);
  }

  /** Nothing more will be drawn without a new change: no rest frame is due (or a held drag keeps the view at moving frames). */
  private settled(): boolean {
    // An outline still being found will change the picture when it comes (silhouette-jobs.ts).
    if (this.pendingSilhouettes > 0) return false;
    // So will the pictures of a surface that are still being made ready (three-surface.ts).
    if (this.surfaceTextures.busy) return false;
    if (this.gestureActive()) return true;
    if (this.batchTimer !== null) return false;
    if (!this.pipeline) return true;
    return this.restTimer === null && !this.rest.wantsMore;
  }

  whenIdle(): Promise<void> {
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
      this.scheduleFrame();
    });
  }

  async capture(maxSide: number): Promise<Uint8Array | null> {
    if (!this.surfaceTextures.complete) await this.surfaceTextures.settled();
    return new Promise((resolve) => {
      if (this.disposed) {
        resolve(null);
        return;
      }
      this.captures.push({ maxSide, resolve });
      this.scheduleFrame();
    });
  }

  // --- single pictures ------------------------------------------------------------------------------------------

  private tellComplete(): void {
    for (const w of this.completeWaiters.splice(0)) w();
  }

  async whenComplete(): Promise<void> {
    await this.surfaceTextures.settled();
    while (this.pendingSilhouettes > 0 && !this.disposed && !this.pictureFailure) await new Promise<void>((resolve) => this.completeWaiters.push(resolve));
    this.checkPicture();
  }

  private checkPicture(): void {
    if (this.pictureFailure) throw this.pictureFailure;
    if (this.disposed) throw new Error("The view that draws the pictures is gone.");
  }

  async drawPicture(read: (canvas: HTMLCanvasElement) => void): Promise<void> {
    this.checkPicture();
    this.updateSketchTessellation();
    this.sketchLayerImpl.beforeRender();
    if (this.shadowStale) this.updateGround();
    if (this.batchesStale) this.syncBatches();
    this.finishBatches();
    const samples = this.pipeline ? this.rest.frameCount : 0;
    // The samples differ in the shift of the picture alone: everything else is made ready once.
    const camera = this.prepareFrame();
    if (samples === 0) this.drawPrepared(camera, null);
    for (let k = 0; k < samples; k++) {
      // Not everything at once: other programs get their turn on the graphics card, and one long piece of work would look like a hang to the system.
      if (k > 0 && k % PICTURE_SAMPLES_AT_ONCE === 0) await this.pictureDrawn();
      this.drawPrepared(camera, { kind: "rest", sample: k, jitter: restJitter(k, this.graphics.restSamples), weight: accumulationWeight(k), last: k === samples - 1 });
    }
    read(this.canvas);
    await this.pictureDrawn();
  }

  /** Bodies wait for a pause in which they are merged; a picture has them merged at once, because it draws them many times. */
  private finishBatches(): void {
    if (!this.outlinesWait && !this.batches?.pending) return;
    this.batches?.build(Infinity);
    this.outlinesWait = false;
    if (this.batchTimer !== null) clearTimeout(this.batchTimer);
    this.batchTimer = null;
    for (const b of this.bodies) this.hangBody(b);
    this.noteDrawn();
  }

  /** Waits until the graphics card has done what it was given, and makes sure that it could. */
  private async pictureDrawn(): Promise<void> {
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext; device?: GPUDevice };
    if (backend.isWebGPUBackend && backend.device) await backend.device.queue.onSubmittedWorkDone();
    else if (backend.gl) {
      backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, new Uint8Array(4));
      if (backend.gl.isContextLost()) this.pictureFailure ??= new GraphicsLostError("WebGL", "The context was lost.", null);
    }
    // The loss of the device is told in a task of its own. A message and not a timer: timers go once a second while the window is minimized.
    await nextTask();
    this.checkPicture();
  }

  /** Reads the canvas right after it was drawn (the drawing buffer is cleared after the frame is handed to the screen). */
  private flushCaptures(): void {
    const jobs = this.captures.splice(0);
    const source = this.canvas;
    for (const job of jobs) {
      try {
        const longest = Math.max(source.width, source.height);
        if (longest === 0) {
          job.resolve(null);
          continue;
        }
        const scale = Math.min(1, job.maxSide / longest);
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(source.width * scale));
        out.height = Math.max(1, Math.round(source.height * scale));
        const context = out.getContext("2d");
        if (!context) {
          job.resolve(null);
          continue;
        }
        context.drawImage(source, 0, 0, out.width, out.height);
        out.toBlob((blob) => {
          if (!blob) job.resolve(null);
          else blob.arrayBuffer().then((buffer) => job.resolve(new Uint8Array(buffer)), () => job.resolve(null));
        }, "image/png");
      } catch {
        job.resolve(null);
      }
    }
  }

  private frame(now: number): void {
    this.rafId = 0;
    if (this.disposed || this.perfRunning) return;
    // Without a device nothing can be drawn; the recovery asks for a frame when the new renderer runs.
    if (this.graphicsState !== "ok") return;
    // A window moved to a monitor of another scale changes the ratio without a resize of the view.
    if (this.syncPixelRatio()) this.sketchLayerImpl.cameraChanged();
    this.stepZoomEase(now);
    if (this.animation) {
      const a = this.animation;
      const at = performance.now(), gap = at - (a.lastAt ?? a.start);
      // The first turn after loading meets a slow frame (the graphics card prepares its programs): the turn goes on from there instead of
      // jumping to its end. Only once per turn, so a slow computer does not get a longer one.
      if (gap > STALL_MS && !a.stallForgiven) {
        a.start += gap - STALL_MS;
        a.stallForgiven = true;
      }
      a.lastAt = at;
      const t = Math.min(1, (at - a.start) / a.duration);
      this.view = interpolateView(a.from, a.to, (a.ease ?? easeInOutCubic)(t));
      this.sketchLayerImpl.cameraChanged();
      for (const l of this.listeners.view) l(this.getView());
      if (t >= 1) {
        this.view = a.to;
        this.animation = null;
      }
    }
    this.runHoverPick();
    // Highlights of sketch entities copy their segments, so they follow a new tessellation.
    if (this.updateSketchTessellation() && [...this.selection, ...(this.hover ? [this.hover] : [])].some((r) => r.kind === "sketch")) this.highlightDirty = true;
    if (this.highlightDirty) this.rebuildHighlights();
    this.sketchLayerImpl.beforeRender();

    const t0 = performance.now();
    const plan = this.planFrame(now);
    this.draw(plan);
    if (plan) this.rest.commit(plan, now);
    this.lastFrameKind = plan ? plan.kind : "direct";
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    this.lastDrawn = { view: this.getView(), width: size.x, height: size.y };
    const cpu = performance.now() - t0;
    if (this.lastFrameAt > 0 && now - this.lastFrameAt < IDLE_GAP_MS) {
      this.frameTimes.push(now - this.lastFrameAt);
      this.cpuTimes.push(cpu);
      if (this.frameTimes.length > MAX_FRAME_SAMPLES) {
        this.frameTimes.shift();
        this.cpuTimes.shift();
      }
    }
    this.lastFrameAt = now;
    if (this.captures.length > 0) this.flushCaptures();
    if (this.recorder) this.recordFrame(this.lastFrameKind, plan?.kind === "rest" ? plan.sample : 0);

    if (this.animation || this.zoomEase) {
      this.requestRender();
      this.finishRecording();
      return;
    }
    if (plan?.kind === "motion") this.armRestTimer();
    else if (this.rest.wantsMore && this.pipeline) this.scheduleFrame();
    if (this.idleWaiters.length > 0 && this.settled()) {
      const waiters = this.idleWaiters.splice(0);
      // One more animation frame, so the frame just drawn has been handed to the screen.
      requestAnimationFrame(() => { for (const w of waiters) w(); });
    }
    this.finishRecording();
  }

  /** The plan of this frame for the rest pipeline (null = no pipeline, draw straight to the screen). */
  private planFrame(now: number): FramePlan | null {
    // Without rest frames (effects only, on a style without shaded faces) every frame is a plain one, drawn straight to the screen.
    if (!this.pipeline || this.rest.frameCount === 0) return null;
    const d = this.lastDrawn;
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    const cameraMoved = !d || !sameView(d.view, this.view) || d.width !== size.x || d.height !== size.y;
    return this.rest.plan({ cameraMoved, gesture: this.gestureActive(), now });
  }

  private draw(plan: FramePlan | null = null): void {
    this.drawPrepared(this.prepareFrame(), plan);
  }

  /** Brings everything that depends on the camera up to date and returns the camera of the frame. */
  private prepareFrame(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    if (this.shadowStale) this.updateGround();
    if (this.batchesStale) this.syncBatches();
    const view = this.view;
    const basis = cameraBasis(view);
    const orientation = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(new THREE.Vector3(...basis.right), new THREE.Vector3(...basis.up), new THREE.Vector3(-basis.forward[0], -basis.forward[1], -basis.forward[2])),
    );
    // The grid's layout first: its reach sets the depth range. Its uniforms relative to the render origin follow below.
    this.grid.layoutFor(view, this.lens);
    // The ground lies under the content and reaches beyond it: the depth range must take it in, the fit of the view must not.
    const content = this.contentBounds();
    const bounds = this.groundPlace ? unionBounds(content, this.groundPlace.bounds) : content;
    let cam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    let eye: Vec3;
    if (isOrthographic(view)) {
      const o = this.orthographicCamera;
      const range = orthographicDepthRange(view, bounds, this.grid.reach > 0 ? { center: this.grid.centerWorld, normal: this.grid.normal, reach: this.grid.reach } : null);
      eye = range.eye;
      const half = view.distance * tanHalfFov(this.lens);
      const aspect = this.lens.width / Math.max(1, this.lens.height);
      o.left = -half * aspect;
      o.right = half * aspect;
      o.top = half;
      o.bottom = -half;
      o.near = range.near;
      o.far = range.far;
      cam = o;
    } else {
      const p = this.perspectiveCamera;
      p.fov = (this.lens.fovY * 180) / Math.PI;
      p.aspect = this.lens.width / this.lens.height;
      eye = basis.eye;
      // Depth range: from just in front of the target distance out to everything that is drawn; the grid fades out completely at
      // its reach from the eye, so the far plane only has to lie just beyond that (depth.ts).
      const contentFar = isEmptyBounds(bounds) ? 0 : distance(basis.eye, boundsCenter(bounds)) + boundsRadius(bounds);
      const range = perspectiveDepthRange({ viewDistance: view.distance, contentFar, gridReach: this.grid.reach, reversed: this.backendInfo.reversedDepth });
      p.far = range.far;
      p.near = range.near;
      cam = p;
    }
    // Camera-relative: the camera stays at the origin and the world moves by minus the eye (64-bit arithmetic on the CPU).
    this.renderOrigin = eye;
    cam.position.set(0, 0, 0);
    this.world.position.set(-eye[0], -eye[1], -eye[2]);
    cam.quaternion.copy(orientation);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    // The key light travels with whichever camera draws.
    this.cameraRig.position.set(0, 0, 0);
    this.cameraRig.quaternion.copy(orientation);
    this.cameraRig.updateMatrixWorld(true);
    this.lookAtPhoto(orientation);

    placeRoom(this.glassRoom, this.roomPlace, eye);
    this.updateSection(eye, content);
    this.analysis.updateFrame({ right: basis.right, up: basis.up, forward: basis.forward, eye: basis.eye, view: this.view, lens: this.lens });
    this.grid.update(view, this.lens, this.style, this.renderer.getPixelRatio(), eye);
    this.updateDashScales(basis.eye);
    this.updateOrigin(basis);
    this.updateConstruction();
    this.threads.update({ items: this.sharedThreads.whole, style: this.style, view: this.view, lens: this.lens, look: this.look(), cut: false });
    this.cutThreads.update({ items: this.sharedThreads.cut, style: this.style, view: this.view, lens: this.lens, look: this.look(), cut: true });
    this.updateVertexMarks();
    this.handleView.update(view, this.lens);
    this.sectionView.update(view, this.lens);
    this.moveView.update(view, this.lens, this.moveHandles.data, this.moveHandles.look());
    this.pasteView.update(view, this.lens, this.pasteTarget);
    this.guideView.update(this.view, this.lens);
    this.scalePlanes();
    this.orderTranslucentBodies(eye);
    this.updateShadowMatrix();
    return cam;
  }

  /** Draws one frame of what prepareFrame made ready. */
  private drawPrepared(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera, plan: FramePlan | null): void {
    const view = this.view;
    cam.updateProjectionMatrix();
    // A rest sample: the whole picture moves by a fraction of a pixel (a translation after the projection, accumulation.ts).
    if (plan?.kind === "rest" && (plan.jitter[0] !== 0 || plan.jitter[1] !== 0)) {
      const size = this.renderer.getDrawingBufferSize(this.bufferSize);
      const [dx, dy] = jitterNdc(plan.jitter, size.x, size.y);
      cam.projectionMatrix.premultiply(this.jitterMatrix.makeTranslation(dx, dy, 0));
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    this.grid.setJitter(plan?.kind === "rest" ? plan.jitter : [0, 0]);
    if (plan && this.pipeline) {
      const l = this.style.lighting;
      const shaded = this.look().faces === "shaded";
      const rest = plan.kind === "rest" ? plan : null;
      this.pipeline.render({
        camera: cam,
        kind: plan.kind,
        weight: rest ? rest.weight : 1,
        sample: rest ? rest.sample : 0,
        // Of a single picture nobody sees the samples on the way.
        unseen: this.picture !== null && rest !== null && !rest.last,
        ambientOcclusion: this.graphics.ambientOcclusion && shaded,
        reflections: this.graphics.reflections && shaded,
        aoStrength: l.aoStrength,
        aoRadiusMm: aoRadiusMm(l.aoRadius, view.distance),
        reflectionReachMm: reflectionReachMm(l.reflectionReach, this.bodiesRadius),
      });
    } else {
      this.renderer.render(this.scene, cam);
    }
    this.renderCount++;
  }

  /**
   * The shadow map is rendered only when the ground changes (updateGround), but the world moves with the eye every frame: the
   * light's matrix is brought up to date here so the old map still lies where it was rendered (light and bodies moved together).
   */
  private updateShadowMatrix(): void {
    if (!this.groundPlace) return;
    if (this.shadowLight.shadow.needsUpdate) this.shadowRenders++;
    for (const light of this.shadowLights()) {
      light.updateWorldMatrix(true, false);
      light.target.updateWorldMatrix(true, false);
      light.shadow.updateMatrices(light);
    }
  }

  /** The clipping plane relative to the eye of this frame, and the hatching for this zoom (one spacing for all closed cuts). */
  private updateSection(eye: Vec3, content: Bounds): void {
    const plane = this.cutPlane();
    if (!plane) return;
    clipPlaneFor(this.clipPlane, plane, eye, this.view.distance, cutTolerance(content));
    const pxPerMm = pixelsPerWorldAt(this.view, this.lens, this.view.distance);
    for (const b of this.bodies) b.cap?.updateFrame(pxPerMm);
  }

  /** Translucent bodies are drawn back to front from where the eye is (translucentOrder); opaque ones keep their order. */
  private orderTranslucentBodies(eye: Vec3): void {
    const translucent = this.bodies.filter((b) => this.shownOpacity(b) < 1 && b.mesh.visible);
    if (translucent.length === 0) return;
    const order = translucentOrder(translucent.map((b) => ({ bounds: b.bounds })), eye);
    // The closed cut comes after the faces of its body where the eye is on the hidden side, before them where it is the far wall.
    const s = this.section;
    const capInFront = s !== null && dot([eye[0] - s.point[0], eye[1] - s.point[1], eye[2] - s.point[2]], s.normal) > 0;
    order.forEach((index, k) => {
      const b = translucent[index]!;
      b.mesh.renderOrder = TRANSLUCENT_ORDER_BASE + k * TRANSLUCENT_ORDER_STEP;
      if (b.part) b.part.renderOrder = b.mesh.renderOrder;
      if (b.cap) b.cap.mesh.renderOrder = b.mesh.renderOrder + (capInFront ? 0.4 : -0.4) * TRANSLUCENT_ORDER_STEP;
    });
  }

  /** The origin axes (scaled to the plane edge, dashes in pixels) and the origin point (a fixed size on the screen, turned to the camera). */
  private updateOrigin(basis: ReturnType<typeof cameraBasis>): void {
    const edge = this.planeEdge();
    const originDepth = Math.max(1e-3, distance(basis.eye, [0, 0, 0]));
    this.axes.update(this.style, edge, pixelsPerWorldAt(this.view, this.lens, originDepth));
    if (!this.originPointDisc.group.visible && !this.originPointRing.group.visible) return;
    // The point is a flat disc facing the camera, a little in front of the origin: a face that passes through the origin (the bottom of a
    // body on the XY plane) would otherwise cut it, as tilted as it may be seen. A body well in front of the origin still covers it.
    const o: Vec3 = [0, 0, 0];
    const ring = this.style.originPoint.haloRadiusPx;
    const lift = 2.5 * ring * mmPerPixelAt(this.view, this.lens, o, basis);
    const frame = { origin: [-basis.forward[0] * lift, -basis.forward[1] * lift, -basis.forward[2] * lift] as Vec3, u: basis.right, v: basis.up, normal: [-basis.forward[0], -basis.forward[1], -basis.forward[2]] as Vec3 };
    this.originPointRing.update(frame, this.view, this.lens);
    this.originPointDisc.update(frame, this.view, this.lens);
  }

  /**
   * A dashed outline (the hidden part of it in the hidden-line styles, or the whole of it when its line style has dashes) gets dash phases
   * that run on along the outline as it is seen now, measured in pixels on the screen. They depend on the camera and the size of the view,
   * so nothing is done while those stand still (the frames of the rest image included), and nothing at all while the outline is solid.
   */
  private updateSilhouetteDashes(b: BodyView, seen: DashCamera): void {
    const dash = b.silhouetteDash;
    if (!dash || !b.silhouetteLayer) return;
    // A preview keeps its own dashed outline in every style (applyDisplayTo); a body shows it only where the style does.
    const dashed = b.preview ? b.silhouetteLayer.dashed : seen.look.silhouettes && (b.silhouetteLayer.dashed || (seen.look.hiddenEdges && b.silhouetteHiddenLayer?.dashed === true));
    if (!dashed) return;
    const known = dash.seenFrom === seen.key;
    if (known && this.batches?.wantsDashes(b) !== true) return;
    dash.phases ??= new SilhouetteDashPhases(dash.candidates);
    if (!known) {
      seen.project ??= screenProjector(this.view, this.lens);
      // The outline of a placed body is the one of its mesh for a viewer who stands where the eye is in its coordinates.
      dash.phases.update(viewerIn(b.at, seen.viewer), b.at ? screenProjector(this.view, this.lens, basisIn(b.at, cameraBasis(this.view))) : seen.project);
      b.silhouetteLayer.ownDashes([b.silhouetteHiddenLayer]);
      b.silhouetteLayer.setDashDistances(dash.phases.distanceStart, dash.phases.distanceEnd);
      dash.seenFrom = seen.key;
      dash.inPixels = true;
    }
    this.batches?.setOutlineDashes(b, dash.phases.distanceStart, dash.phases.distanceEnd);
  }

  private updateDashScales(eye: Vec3): void {
    const scaleFor = (layer: LineLayer, inPixels = false) => {
      if (!layer.dashed) return;
      // Phases that are already in pixels (an outline with its dashes worked out for this camera) need no scale.
      if (inPixels) {
        layer.updateDashScale(1);
        return;
      }
      const depth = Math.max(1e-3, distance(eye, [layer.center.x, layer.center.y, layer.center.z]));
      layer.updateDashScale(pixelsPerWorldAt(this.view, this.lens, depth));
    };
    // The phases are in pixels, so they depend on the whole camera and the size of the view, not on the viewer alone. Worked out once
    // per frame for all bodies; the projector only when a body needs new phases.
    const v = this.view, l = this.lens;
    const seen: DashCamera = {
      key: `${v.target.join(",")}|${v.azimuth}|${v.elevation}|${v.roll ?? 0}|${v.distance}|${v.projection ?? ""}|${l.width}|${l.height}|${l.fovY}`,
      viewer: viewerOf(v),
      look: this.look(),
      project: null,
    };
    for (const b of [...this.bodies, ...this.previewBodies]) {
      this.updateSilhouetteDashes(b, seen);
      if (b.edgeLayer) scaleFor(b.edgeLayer);
      if (b.hiddenLayer) scaleFor(b.hiddenLayer);
      if (b.silhouetteLayer) scaleFor(b.silhouetteLayer, b.silhouetteDash?.inPixels === true);
      if (b.silhouetteHiddenLayer) scaleFor(b.silhouetteHiddenLayer, b.silhouetteDash?.inPixels === true);
    }
    this.batches?.updateDashScale(pixelsPerWorldAt(v, l, 1));
    for (const s of [...this.sketches, ...this.previewSketches]) for (const l of s.layers) scaleFor(l.layer);
  }

  /**
   * Draws at the device pixel ratio of the monitor the window is on now. Line widths (CSS pixels on the renderer's ratio) and the
   * grid (device pixels from the ratio) follow by themselves; the camera is not touched. Returns true when the ratio changed.
   */
  /** The monitor's pixel ratio (capped at MAX_PIXEL_RATIO) times the render resolution of the graphics options (supersampling). */
  private targetPixelRatio(): number {
    return this.picture ? this.picture.pixelRatio : pixelRatioNow() * this.graphics.resolutionScale;
  }

  private syncPixelRatio(): boolean {
    const ratio = this.targetPixelRatio();
    if (ratio === this.renderer.getPixelRatio()) return false;
    this.renderer.setPixelRatio(ratio);
    const { width, height } = this.hostSize();
    this.renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    this.grid.invalidate();
    return true;
  }

  /** Listens for the next change of the device pixel ratio (the window moved to another monitor, or the system scale changed). */
  private watchPixelRatio(): void {
    if (typeof matchMedia !== "function" || this.disposed || this.picture) return;
    const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", () => {
      if (this.disposed) return;
      if (this.syncPixelRatio()) {
        this.sketchLayerImpl.cameraChanged();
        this.requestRender();
      }
      // A media query matches one ratio: the next change needs a query of its own.
      this.watchPixelRatio();
    }, { once: true, signal: this.abort.signal });
  }

  /** The room of the view in CSS pixels. */
  private hostSize(): { width: number; height: number } {
    return this.picture ?? { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  private resize(): void {
    const { width, height } = this.hostSize();
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    if (this.targetPixelRatio() !== this.renderer.getPixelRatio()) {
      this.renderer.setPixelRatio(this.targetPixelRatio());
      this.grid.invalidate();
    }
    this.renderer.setSize(w, h, false);
    this.lens = { fovY: this.lens.fovY, width: w, height: h };
    if (this.squares) this.applyBackground();
    // The first real size decides the start view; later resizes keep the camera.
    if (!this.fitted && width > 0 && height > 0) {
      this.fitted = true;
      this.view = this.fittedView(this.view);
      for (const l of this.listeners.view) l(this.getView());
    }
    this.sketchLayerImpl.cameraChanged();
    this.requestRender();
  }

  // --- picking --------------------------------------------------------------------------------------------------

  private nearestSolid(ray: ReturnType<typeof screenRay>): (SolidHit & { body: BodyView }) | null {
    let best: (SolidHit & { body: BodyView }) | null = null;
    for (const { body, solid } of this.pickShapes()) {
      const hit = nearestHit(rayIn(body.at, ray), solid);
      if (hit && (!best || hit.t < best.t)) best = { ...hit, body };
    }
    return best;
  }

  /**
   * The bodies as picking sees them: what the section hides is not there, and the closed cut is a surface of the body (none of its faces). Made when something
   * is picked for the first time after the body or the section changed, never while the plane is dragged. The triangles stay the whole mesh (pick-solid.ts).
   * Everything is in the coordinates of the body: the ray and the camera are taken there (placed-frame.ts), so all places of a part share one tree.
   */
  private pickShapes(): PickShape[] {
    return this.pickBodies().filter((b) => b.fade > 0).map((b) => (b.shape ??= this.shapeOf(b)));
  }

  private shapeOf(body: BodyView): PickShape {
    const { data, edges, at } = body, { bounds } = body.share;
    const world = this.isCut(body) ? this.cutPlane() : null, plane = world && planeIn(at, world);
    const cap = body.cap?.shape ?? null;
    const outline = cap && at ? { ...cap, anchor: pointIn(at, cap.anchor), u: directionIn(at, cap.u), v: directionIn(at, cap.v) } : cap;
    const solid: SolidTarget = { mesh: data, bounds, tree: meshTrees.find(data.positions, data.indices), cut: plane && { plane, outline } };
    if (!plane) return { body, solid, edges, vertices: data.vertices, region: { positions: data.positions, indices: data.indices, faces: body.faceIndex } };
    const tolerance = cutTolerance(bounds);
    return { body, solid, edges: edges && cutSegments(edges, plane, tolerance), vertices: data.vertices && cutPoints(data.vertices, plane, tolerance), region: null };
  }

  /** The triangles for the region selection: it looks at all of them anyway, so a body under a section is cut for it then. */
  private regionOf(shape: PickShape): NonNullable<PickShape["region"]> {
    const { mesh, bounds, cut } = shape.solid;
    if (shape.region || !cut) return (shape.region ??= { positions: mesh.positions, indices: mesh.indices, faces: shape.body.faceIndex });
    const left = cutBody(mesh, bounds, cut.plane, cut.outline);
    return (shape.region = { positions: left.positions, indices: left.indices, faces: buildFaceIndex(left.faceIds) });
  }

  /** Has the trees of the large bodies built that make picking on them cheap; a body that changed or went lets go of its wish. */
  private askForTrees(bodies: readonly BodyView[]): void {
    // Nothing is picked in a view that is not shown.
    if (this.picture) return;
    for (const b of bodies) {
      meshTrees.ask(b.data.positions, b.data.indices, () => !this.disposed && this.bodies.includes(b), () => {
        b.shape = null;
        // The pointer has waited for this one (mustWait).
        if (this.hoverPending) this.scheduleHoverPick();
      });
    }
  }

  /**
   * Whether the hover at this place has to wait for the tree of a very large body: without it every move of the pointer would hold the window up. A click does
   * not wait: it looks through all triangles once.
   */
  private mustWait(x: number, y: number): boolean {
    const waiting = this.pickBodies().filter((b) => !b.preview && b.data.indices.length / 3 > HOVER_WAITS_FROM && !meshTrees.find(b.data.positions, b.data.indices));
    if (waiting.length === 0) return false;
    const ray = screenRay(this.view, this.lens, x, y);
    return waiting.some((b) => rayHitsBounds(ray, b.bounds));
  }

  /** The place of a corner in the world, or null for a body or corner that is not there. */
  /** Where a registered point of a finished sketch lies in the world; null when the sketch or the point is not there (any more). */
  private sketchPointAt(sketchId: string, pointId: string): Vec3 | null {
    const sketch = this.sketches.find((x) => x.data.id === sketchId);
    const point = sketch?.data.points?.find((q) => q.id === pointId);
    return sketch && point ? sketchPointWorld(sketch.data, point.at) : null;
  }

  private vertexPoint(bodyId: string, vertexId: number): Vec3 | null {
    const body = this.pickBodies().find((b) => b.data.id === bodyId), v = body?.data.vertices;
    return body && v && vertexId >= 0 && vertexId * 3 + 2 < v.length ? pointOut(body.at, [v[vertexId * 3]!, v[vertexId * 3 + 1]!, v[vertexId * 3 + 2]!]) : null;
  }

  /**
   * True when a solid is in front of the corner on the corner's own line of sight. A corner lies on the surface of its body, so it is the nearest
   * thing on that line unless another part (of the body or of another) covers it. The pointer's line is not used: the pointer is up to
   * VERTEX_PICK_PX away and a face that tilts towards the camera would hide a corner that is plainly seen.
   */
  private vertexHidden(hit: PointHit, epsilon: number, basis: ReturnType<typeof cameraBasis>): boolean {
    const ray = screenRay(this.view, this.lens, hit.screen.x, hit.screen.y, basis);
    const solid = this.nearestSolid(ray);
    return solid !== null && solid.t * dot(ray.dir, basis.forward) < hit.depth - epsilon;
  }

  pick(clientX: number, clientY: number, withProfiles = true): PickResult | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.pickLocal(clientX - rect.left, clientY - rect.top, withProfiles);
  }

  pickAny(clientX: number, clientY: number): PickResult | null {
    const scope = this.pickScope;
    this.pickScope = null;
    try {
      return this.pick(clientX, clientY);
    } finally {
      this.pickScope = scope;
    }
  }

  /** Whether the host lets this thing be taken now (setPickScope). What it keeps out is still there and hides what is behind it. */
  private inScope(ref: EntityRef): boolean {
    return this.pickScope === null || this.pickScope(ref);
  }

  private bodyInScope(b: BodyView): boolean {
    return this.pickScope === null || this.pickScope({ kind: "body", bodyId: b.data.id });
  }

  private sketchInScope(s: SketchView): boolean {
    return this.pickScope === null || this.pickScope({ kind: "sketch", sketchId: s.data.id, entityId: 0 });
  }

  private constructionInScope(): readonly ConstructionPickable[] {
    return this.pickScope === null ? this.constructionItems : this.constructionItems.filter((i) => this.inScope({ kind: "construction", stepId: i.stepId }));
  }

  /** What a surface under the pointer stands for. The closed cut is no face of the body: a click on it means the body itself, for whoever takes bodies. */
  private surfaceCandidate(data: BodyData, faceId: number): EntityRef | null {
    if (faceId !== CAP_FACE) return this.allowed("face") ? { kind: "face", bodyId: data.id, faceId } : null;
    if (this.pickKinds !== null) return this.allowed("body") ? { kind: "body", bodyId: data.id } : null;
    return surfaceRef({ ...this.selectFilter, face: false }, data.id, faceId, data.component ?? null);
  }

  /** withProfiles false: the closed areas are left out (the right-click, whose menu is about the body under an area). */
  private pickLocal(x: number, y: number, withProfiles = true): PickResult | null {
    const basis = cameraBasis(this.view);
    const ray = screenRay(this.view, this.lens, x, y, basis);
    const forward = (t: number) => t * dot(ray.dir, basis.forward);
    const at = (t: number): Vec3 => [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, ray.origin[2] + ray.dir[2] * t];

    const solid = this.nearestSolid(ray);
    const solidDepth = solid ? forward(solid.t) : Infinity;
    const cand: { vertex: PickCandidate | null; sketchPoint: PickCandidate | null; constructionPoint: PickCandidate | null; constructionAxis: PickCandidate | null; constructionPlane: PickCandidate | null; systemPlane: PickCandidate | null; sketch: PickCandidate | null; edge: PickCandidate | null; profile: PickCandidate | null; face: PickCandidate | null; plane: PickCandidate | null } =
      { vertex: null, sketchPoint: null, constructionPoint: null, constructionAxis: null, constructionPlane: null, systemPlane: null, sketch: null, edge: null, profile: null, face: null, plane: null };

    if (solid && this.bodyInScope(solid.body)) {
      const ref = this.surfaceCandidate(solid.body.data, solid.faceId);
      if (ref) cand.face = { ref, point: at(solid.t), depth: solidDepth, distancePx: 0 };
    }
    if (this.allowed("vertex")) {
      // The pixel distance is fixed (VERTEX_PICK_PX); the nearest corner that is not hidden wins, whatever the zoom.
      const seeThrough = displayLook(this.displayStyle).linesSeeThrough;
      const found: { bodyId: string; hit: PointHit }[] = [];
      for (const { body, vertices } of this.pickShapes()) {
        if (!vertices || !this.bodyInScope(body)) continue;
        for (const hit of nearPoints(this.view, this.lens, vertices, x, y, VERTEX_PICK_PX, basisIn(body.at, basis))) found.push({ bodyId: body.data.id, hit: { ...hit, point: pointOut(body.at, hit.point) } });
      }
      found.sort((a, b) => byPointer(a.hit, b.hit));
      const epsilonVertex = Math.max(this.view.distance * 2e-3, 1e-4);
      for (const { bodyId, hit } of found) {
        if (!seeThrough && this.vertexHidden(hit, epsilonVertex, basis)) continue;
        cand.vertex = { ref: { kind: "vertex", bodyId, vertexId: hit.index }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx };
        break;
      }
    }
    if (this.allowed("construction") && this.constructionItems.length > 0) {
      // The planes of a coordinate system that is not shown are no candidates (at rest only the parts the pointer can find are there).
      const found = constructionCandidates(pickableItems(this.constructionInScope(), this.revealInput(ray, basis)), { view: this.view, lens: this.lens, ray, x, y, basis });
      cand.constructionPoint = found.point;
      cand.constructionAxis = found.axis;
      cand.constructionPlane = found.plane;
      cand.systemPlane = found.systemPlane;
    }
    // A host that restricts what can be picked (a dialog asking for an axis, a plane or a point) can take the origin axes and the origin point too.
    if (this.pickKinds !== null && this.allowed("construction")) {
      const origin = this.originAxisCandidate(x, y);
      if (origin && this.inScope(origin.ref) && (!cand.constructionAxis || origin.distancePx < cand.constructionAxis.distancePx)) cand.constructionAxis = origin;
      const originPoint = this.originPointCandidate(x, y, basis);
      if (originPoint && this.inScope(originPoint.ref) && (!cand.constructionPoint || originPoint.distancePx < cand.constructionPoint.distancePx)) cand.constructionPoint = originPoint;
    }
    if (this.pickKinds !== null && this.allowed("sketchPoint")) {
      cand.sketchPoint = sketchPointCandidate(this.sketches.flatMap((sk) => (sk.points && this.sketchInScope(sk) ? [sk.points] : [])), this.view, this.lens, x, y, basis);
    }
    if (this.allowed("edge")) {
      for (const { body, edges } of this.pickShapes()) {
        if (!edges || !this.bodyInScope(body)) continue;
        const hit = nearestSegment(this.view, this.lens, edges, x, y, EDGE_PICK_PX, basisIn(body.at, basis));
        if (hit && (!cand.edge || byPointer(hit, cand.edge) < 0)) cand.edge = { ref: { kind: "edge", bodyId: body.data.id, edgeId: hit.owner }, point: pointOut(body.at, hit.point), depth: hit.depth, distancePx: hit.distancePx };
      }
    }
    if (this.allowed("sketch")) {
      for (const sketch of this.sketches) {
        if (!this.sketchInScope(sketch)) continue;
        for (const l of sketch.layers) {
          const hit = nearestSegment(this.view, this.lens, l.buffers, x, y, SKETCH_PICK_PX, basis);
          if (hit && (!cand.sketch || byPointer(hit, cand.sketch) < 0)) cand.sketch = { ref: { kind: "sketch", sketchId: sketch.data.id, entityId: hit.owner }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx };
        }
      }
    }
    if (this.allowed("plane")) {
      const edge = this.planeEdge();
      for (const p of this.planes) {
        if (!this.planeDrawn(p.id) || !this.inScope({ kind: "plane", plane: p.id })) continue;
        const hit = rayPlane(ray, p.frame.origin, planeNormal(p.frame));
        if (!hit) continue;
        const rel: Vec3 = [hit.point[0] - p.frame.origin[0], hit.point[1] - p.frame.origin[1], hit.point[2] - p.frame.origin[2]];
        if (!onOriginPlane(dot(rel, p.frame.xAxis), dot(rel, p.frame.yAxis), edge)) continue;
        const depth = forward(hit.t);
        if (!cand.plane || depth < cand.plane.depth) cand.plane = { ref: { kind: "plane", plane: p.id }, point: hit.point, depth, distancePx: 0 };
      }
    }
    const epsilon = Math.max(this.view.distance * 2e-3, 1e-4);
    // Without a pickable surface (filters) a plane behind a body must not be what a click on the body hits.
    if (this.pickKinds === null && cand.plane && !cand.face && cand.plane.depth > solidDepth + epsilon) cand.plane = null;
    if (this.pickKinds === null && cand.constructionPlane && !cand.face && cand.constructionPlane.depth > solidDepth + epsilon) cand.constructionPlane = null;
    if (withProfiles && this.profileLayer.count > 0 && this.allowed("profile")) {
      const hit = this.profileLayer.pick(ray, epsilon, (sketchId, regionId) => this.inScope({ kind: "profile", sketchId, regionId }));
      if (hit) cand.profile = { ref: { kind: "profile", sketchId: hit.sketchId, regionId: hit.regionId }, point: hit.point, depth: forward(hit.t), distancePx: 0 };
    }
    // An origin axis lies along the edges of two planes: where the pointer is on one, the axis is what it is on, not the plane beside it.
    if (cand.plane) {
      const lineWins = (cand.sketch !== null && cand.sketch.depth <= solidDepth + epsilon) || (cand.edge !== null && cand.edge.depth <= solidDepth + epsilon);
      if (!lineWins && this.axisAt(x, y, solidDepth, epsilon) !== null) cand.plane = null;
    }
    // See-through (wireframe): nothing hides a line, so edges and sketch lines behind a body count too; the face stays a candidate.
    const chosen = choosePick(cand, epsilon, displayLook(this.displayStyle).linesSeeThrough ? Infinity : solidDepth);
    if (!chosen) return null;
    // At rest the filters decide what a surface hit is (face, body or component); a host that restricts the kinds gets the plain refs.
    const ref = this.pickKinds === null ? filteredRef(this.selectFilter, chosen.ref, (id) => this.componentOf(id)) : chosen.ref;
    return ref ? { ref, point: chosen.point, depth: chosen.depth, distancePx: chosen.distancePx } : null;
  }

  surfaceAt(clientX: number, clientY: number): SurfaceHit | null {
    const rect = this.canvas.getBoundingClientRect();
    const basis = cameraBasis(this.view);
    const ray = screenRay(this.view, this.lens, clientX - rect.left, clientY - rect.top, basis);
    // The nearest body surface on the pointer's line, whatever the selection filters say (they decide what a click selects, not what is there).
    const solid = this.nearestSolid(ray);
    if (!solid) return null;
    const point: Vec3 = [ray.origin[0] + ray.dir[0] * solid.t, ray.origin[1] + ray.dir[1] * solid.t, ray.origin[2] + ray.dir[2] * solid.t];
    const { faceId } = solid, { data, at } = solid.body;
    if (faceId === CAP_FACE && this.section) {
      const n = this.section.normal;
      return { point, normal: dot(n, ray.dir) < 0 ? n : [-n[0], -n[1], -n[2]], bodyId: data.id, faceId };
    }
    const normal = directionOut(at, surfaceNormalAt(data.positions, data.normals, data.indices, solid.triangle, pointIn(at, point), pointIn(at, basis.eye)));
    return { point, normal, bodyId: data.id, faceId };
  }

  pointOnPlane(clientX: number, clientY: number, plane: PlaneId | PlaneFrame): PlanePoint | null {
    const rect = this.canvas.getBoundingClientRect();
    const frame = typeof plane === "string" ? originPlaneFrame(plane) : plane;
    const ray = screenRay(this.view, this.lens, clientX - rect.left, clientY - rect.top);
    const hit = rayPlane(ray, frame.origin, planeNormal(frame));
    if (!hit) return null;
    const rel: Vec3 = [hit.point[0] - frame.origin[0], hit.point[1] - frame.origin[1], hit.point[2] - frame.origin[2]];
    return { point: hit.point, u: dot(rel, frame.xAxis), v: dot(rel, frame.yAxis) };
  }

  worldToClient(p: Vec3): { x: number; y: number; depth: number } | null {
    const s = worldToScreen(this.view, this.lens, p);
    if (!s) return null;
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + s.x, y: rect.top + s.y, depth: s.depth };
  }

  // --- selection and highlight ----------------------------------------------------------------------------------

  setSelection(refs: readonly EntityRef[]): void {
    this.selection = [...refs];
    this.highlightDirty = true;
    this.requestRender();
  }

  getSelection(): readonly EntityRef[] {
    return this.selection;
  }

  setHover(ref: EntityRef | null): void {
    this.hoverByPointer = false;
    if (refsEqual(this.hover, ref)) return;
    this.hover = ref;
    this.highlightDirty = true;
    this.requestRender();
  }

  getHover(): EntityRef | null {
    return this.hover;
  }

  private updateHover(result: PickResult | null): void {
    this.hoverByPointer = true;
    const ref = result?.ref ?? null;
    if (refsEqual(this.hover, ref)) return;
    this.hover = ref;
    this.highlightDirty = true;
    for (const l of this.listeners.hover) l(result);
  }

  private rebuildHighlights(): void {
    this.highlightDirty = false;
    for (const d of this.highlightDisposables) d.dispose();
    this.highlightDisposables = [];
    this.highlightPlaces = [];
    this.highlightGroup.clear();
    this.cutHighlightGroup.clear();
    // The mark of a face or an edge is cut like the body it lies on.
    const groupOf = (b: BodyView | undefined): THREE.Group => (b && this.isCut(b) ? this.cutHighlightGroup : this.highlightGroup);
    const plane = this.cutPlane();
    const cornerHidden = (bodyId: string, p: Vec3): boolean => plane !== null && this.pickBodies().some((b) => b.data.id === bodyId && this.isCut(b) && pointHidden(p, plane, cutTolerance(b.bounds)));
    for (const p of this.planes) this.applyPlaneState(p);
    const selectedProfiles = new Set<string>();
    for (const r of this.selection) if (r.kind === "profile") selectedProfiles.add(profileKey(r.sketchId, r.regionId));
    this.profileLayer.setStates(selectedProfiles, this.hover?.kind === "profile" ? profileKey(this.hover.sketchId, this.hover.regionId) : null);

    const items: { ref: EntityRef; kind: "selection" | "hover" }[] = this.selection.map((ref) => ({ ref, kind: "selection" as const }));
    if (this.hover && !this.selection.some((r) => refKey(r) === refKey(this.hover!))) {
      items.push({ ref: this.hover, kind: "hover" });
      // The host may mark more with the hovered thing (every face of the copy a face belongs to).
      const marked = new Set([refKey(this.hover)]);
      for (const extra of this.hoverExpander?.(this.hover) ?? []) {
        if (marked.has(refKey(extra)) || !this.refExists(extra)) continue;
        marked.add(refKey(extra));
        items.push({ ref: extra, kind: "hover" });
      }
    }
    const marks: { point: Vec3; color: string }[] = [];
    for (const { ref, kind } of items) {
      const style = this.style.lines[kind];
      const onTop = this.selectThrough;
      if (ref.kind === "vertex") {
        const point = this.vertexPoint(ref.bodyId, ref.vertexId);
        if (!point || cornerHidden(ref.bodyId, point)) continue;
        const index = marks.push({ point, color: style.color }) - 1;
        this.highlightPlaces.push(() => {
          this.vertexMarkPoints[index] = this.vertexPoint(ref.bodyId, ref.vertexId) ?? point;
        });
        continue;
      }
      // A point of a sketch and the origin point are marked like a corner: a disc in the hover or selection colour.
      if (ref.kind === "sketchPoint") {
        const point = this.sketchPointAt(ref.sketchId, ref.pointId);
        if (point) marks.push({ point, color: style.color });
        continue;
      }
      if (ref.kind === "construction" && isOriginPointStepId(ref.stepId)) {
        marks.push({ point: [0, 0, 0], color: style.color });
        continue;
      }
      if (ref.kind === "face" || ref.kind === "body" || ref.kind === "component") {
        for (const [body, tris] of this.trianglesOfRef(ref)) {
          // The fill is strengthened (or darkened) where the plain tint would hardly show on this body's colour (selection-tint.ts).
          const faceId = ref.kind === "face" ? ref.faceId : undefined;
          if (!this.markFill && !body.preview && this.markOutline(body, faceId === undefined ? null : tris, kind, this.markedColour(body, faceId), onTop)) continue;
          // A preview is seen as its translucent fill over the view colour, not as a lit body; a place left out of a pattern has no fill, the view colour shows.
          const tint = body.preview
            ? chooseTint(style.color, this.style.opacity[kind], (this.outlineIds.has(body.data.id) ? this.style.background : blendOver(this.style.background, this.style.preview.fill, this.style.preview.fillOpacity)), 0, TINT_RULES[kind], true)
            : chooseTint(style.color, this.style.opacity[kind], this.markedColour(body, faceId), this.markedMetalness(body, faceId), TINT_RULES[kind]);
          const material = new THREE.MeshBasicMaterial({ color: tint.color, transparent: true, opacity: tint.opacity, depthWrite: false, depthTest: !onTop, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
          let geometry = body.geometry;
          let anchor = body.share.anchor;
          // The mark of some faces has triangles of its own; the one of a whole body draws the body's.
          if (tris && tris.length * 3 < body.data.indices.length) {
            const copy = rebase(copyTriangles(body.data, tris).positions);
            geometry = new THREE.BufferGeometry();
            geometry.setAttribute("position", new THREE.BufferAttribute(copy.positions, 3));
            anchor = copy.anchor;
            this.highlightDisposables.push(geometry);
          }
          const mesh = new THREE.Mesh(geometry, material);
          this.follow(() => {
            mesh.position.set(...pointOut(body.at, anchor));
            mesh.quaternion.copy(body.mesh.quaternion);
          });
          mesh.renderOrder = 3;
          groupOf(body).add(mesh);
          this.highlightDisposables.push(material);
          // The closed cut belongs to the body as a whole, so the mark of a body goes on over it.
          if (ref.kind !== "face" && body.cap) this.highlightDisposables.push(body.cap.mark(material, mesh.renderOrder));
          // Along the edges of the marked faces or of the body: the line of the hover or selection colour with the rim that keeps it readable on the body's colour.
          if ((ref.kind === "face" || ref.kind === "body") && !body.preview) {
            const outline = ref.kind === "face" ? this.faceOutline(body, tris) : (body.edges?.positions ?? null);
            if (outline) this.markLines(outline, kind, this.markedColour(body, ref.kind === "face" ? ref.faceId : undefined), body, groupOf(body), onTop);
          }
        }
        // A component also shows the box around its bodies, in the selection or hover line style.
        if (ref.kind === "component") {
          const box = this.boundsOfRef(ref);
          if (!isEmptyBounds(box)) {
            // A box of size 1 stretched over the bodies: it follows them without new lines.
            const layer = new LineLayer({ positions: boxSegments({ min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }) }, { renderOrder: ORDER.highlight, onTop });
            layer.applyStyle(style);
            this.follow(() => {
              const now = this.boundsOfRef(ref);
              layer.group.position.set(...boundsCenter(now));
              layer.group.scale.set(...boundsSize(now));
            });
            this.highlightGroup.add(layer.group);
            this.highlightDisposables.push(layer);
          }
        }
      } else if (ref.kind === "edge" || ref.kind === "sketch") {
        const positions = this.segmentsOfRef(ref);
        if (!positions || positions.length === 0) continue;
        if (ref.kind === "edge") {
          const body = this.pickBodies().find((b) => b.data.id === ref.bodyId);
          this.markLines(positions, kind, body ? this.markedColour(body) : this.style.body.left, body, groupOf(body), onTop);
          continue;
        }
        const layer = new LineLayer({ positions }, { renderOrder: ORDER.highlight, onTop });
        layer.applyStyle(style);
        this.highlightGroup.add(layer.group);
        this.highlightDisposables.push(layer);
      }
    }
    this.showVertexMarks(marks);
  }

  /** Puts a mark where its body is, now and whenever the body moves (setLivePlacements). */
  private follow(place: () => void): void {
    place();
    this.highlightPlaces.push(place);
  }

  /** The outline of the triangles of a face (highlight-lines.ts) in the coordinates of the body, worked out once per face of a mesh; null for a mark of the whole body. */
  private faceOutline(body: BodyView, tris: Uint32Array | null): XyzArray | null {
    if (!tris) return null;
    let outline = this.outlineCache.get(tris);
    if (!outline) {
      outline = triangleOutline(body.data.positions, body.data.indices, tris);
      this.outlineCache.set(tris, outline);
    }
    return outline;
  }

  /**
   * Marks a body (or the face of these triangles) with lines alone: its edges, and the outline of its curved faces as it is seen from here. A face that is closed in
   * itself (a sphere) has no edge of its own, so it gets the outline. False when there is nothing to draw.
   */
  private markOutline(body: BodyView, face: Uint32Array | null, kind: "selection" | "hover", colour: string, onTop: boolean): boolean {
    const group = this.isCut(body) ? this.cutHighlightGroup : this.highlightGroup;
    const edges = face ? this.faceOutline(body, face) : (body.edges?.positions ?? null);
    const drawn = edges !== null && edges.length > 0;
    if (drawn) this.markLines(edges, kind, colour, body, group, onTop);
    if (!body.silhouetteLayer || (face && drawn)) return drawn;
    this.markLines(body.silhouetteLayer, kind, colour, body, group, onTop);
    return true;
  }

  /**
   * Draws the segments in the hover or selection line style over a body, each with its rim: the rings (one, or two where one cannot keep the line
   * readable, see chooseRims) first and widest, the line on top. They lie where the edges of the body lie, so they take the same depth rules as the line.
   */
  private markLines(segments: XyzArray | LineLayer, kind: "selection" | "hover", bodyColour: string, body: BodyView | undefined, group: THREE.Group, onTop: boolean): void {
    const style = this.style.lines[kind];
    const rims: readonly Rim[] = chooseRims(style.color, bodyColour).rims;
    const draw = (lineStyle: { color: string; width: number; dash: readonly number[] }, renderOrder: number): void => {
      const layer = segments instanceof LineLayer ? LineLayer.sharing(segments, { renderOrder, onTop, silhouette: true }) : new LineLayer({ positions: segments }, { renderOrder, onTop });
      layer.applyStyle(lineStyle);
      this.follow(() => layer.place(body?.at ?? null));
      group.add(layer.group);
      this.highlightDisposables.push(layer);
    };
    rims.forEach((rim, i) => draw({ color: rim.color, width: style.width + rim.extraWidth, dash: [] }, ORDER.highlight - rims.length + i));
    draw(style, ORDER.highlight);
  }

  /** The corners that are hovered or selected: a halo and a disc each, in the hover or selection colour of the style (see updateVertexMarks for where they sit). */
  private showVertexMarks(marks: readonly { point: Vec3; color: string }[]): void {
    const sk = this.style.sketch;
    this.vertexMarkPoints = marks.map((m) => m.point);
    this.vertexHalo.set(marks.map((m) => ({ u: 0, v: 0, radiusPx: sk.pointHaloRadiusPx, color: m.color })));
    this.vertexDisc.set(marks.map((m) => ({ u: 0, v: 0, radiusPx: sk.pointRadiusPx, color: m.color })));
    this.vertexHalo.setOpacity(linearAlpha(this.style.lines.selection.color, this.style.background, sk.haloOpacity));
    // While "Durch auswählen" is on a corner behind a body is drawn through it, like the lines.
    this.vertexHalo.setOnTop(this.selectThrough);
    this.vertexDisc.setOnTop(this.selectThrough);
  }

  /** Puts the marks of the hovered and selected corners at their places for the camera of this frame (facing it, a fixed size on the screen). */
  private updateVertexMarks(): void {
    if (this.vertexMarkPoints.length === 0) return;
    const lift = this.style.sketch.pointHaloRadiusPx * 2.5;
    this.vertexHalo.placeFacing(this.vertexMarkPoints, this.view, this.lens, lift);
    this.vertexDisc.placeFacing(this.vertexMarkPoints, this.view, this.lens, lift);
  }

  /** The triangles a face, body or component ref stands for, per body; null for all of them. */
  private trianglesOfRef(ref: EntityRef): [BodyView, Uint32Array | null][] {
    const whole = (b: BodyView): [BodyView, null] => [b, null];
    if (ref.kind === "face") {
      const body = this.pickBodies().find((b) => b.data.id === ref.bodyId);
      const tris = body?.faceIndex.get(ref.faceId);
      return body && tris ? [[body, tris]] : [];
    }
    if (ref.kind === "body") {
      const body = this.pickBodies().find((b) => b.data.id === ref.bodyId);
      return body ? [whole(body)] : [];
    }
    if (ref.kind === "component") return this.pickBodies().filter((b) => b.data.component === ref.componentId).map(whole);
    return [];
  }

  private segmentsOfRef(ref: EntityRef): XyzArray | null {
    if (ref.kind === "edge") {
      const body = this.pickBodies().find((b) => b.data.id === ref.bodyId);
      return body?.edges ? segmentsOfOwner(body.edges, ref.edgeId) : null;
    }
    if (ref.kind === "sketch") {
      const sketch = this.sketches.find((s) => s.data.id === ref.sketchId);
      const found = sketch?.layers.find((l) => l.buffers.owners.includes(ref.entityId));
      return found ? segmentsOfOwner(found.buffers, ref.entityId) : null;
    }
    return null;
  }

  // --- input ----------------------------------------------------------------------------------------------------

  private modifiers(e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean }): Modifiers {
    return { shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey };
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.drag || this.press || this.handleDrag || this.moveDrag) return;
    // The extrude arrow and the one of a section are on top of everything: a press on one drags it and never starts an orbit or a click.
    if (e.button === 0 && this.beginHandleDrag(e)) return;
    // So are the arrows and rings of the move command.
    if (e.button === 0 && this.beginMoveDrag(e)) return;
    const press = mousePressOf(e);
    const nav = press && press.action !== "ring" ? { pointerId: e.pointerId, button: e.button, action: press.action, x: e.clientX, y: e.clientY } : null;
    if (nav && !press!.deferred) {
      e.preventDefault();
      this.startDrag(nav, e);
      return;
    }
    this.navPress = nav;
    if (e.button === 0) this.press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  }

  /** The view follows the pointer from here on. The pointer is captured, so the drag goes on outside the canvas; it is never moved back into the view. */
  private startDrag(from: NonNullable<ThreeViewport["navPress"]>, e: PointerEvent): void {
    this.navPress = null;
    this.press = null;
    // The drag counts from where the button went down, so what was grabbed there stays under the pointer.
    if (from.action === "orbit") this.pressOrbit({ x: from.x, y: from.y });
    this.drag = { pointerId: from.pointerId, button: from.button, action: from.action, x: from.x, y: from.y, moved: false };
    this.canvas.setPointerCapture(from.pointerId);
    this.onPointerMove(e);
  }

  /** The right button: no menu of the browser; the host is told what lies under the pointer and where. */
  private onContextMenu(e: MouseEvent): void {
    e.preventDefault();
    // The right button during a drag of an arrow or a ring cancels the drag; it opens no menu.
    if (this.moveDrag) {
      this.cancelMoveDrag(true);
      return;
    }
    if (this.handleDrag?.arrow.cancellable) {
      this.cancelHandleDrag(true);
      return;
    }
    if (this.disposed || this.drag || this.regionDrag || this.handleDrag) return;
    // At rest the menu is about the body under the pointer: a closed area of a sketch lying on a face is no target of it.
    const at = this.localPoint(e);
    const result = this.pickKinds === null && !this.selectThrough ? this.pickLocal(at.x, at.y, false) : this.clickPick(e.clientX, e.clientY);
    for (const l of this.listeners.contextMenu) l(result, { x: e.clientX, y: e.clientY });
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.moveDrag) {
      if (e.pointerId === this.moveDrag.pointerId) {
        const rect = this.canvas.getBoundingClientRect();
        this.moveDrag.pending = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        if (this.moveDrag.raf === 0) this.moveDrag.raf = requestAnimationFrame(() => this.flushMoveDrag());
      }
      return;
    }
    if (this.handleDrag) {
      if (e.pointerId === this.handleDrag.pointerId) {
        const rect = this.canvas.getBoundingClientRect();
        this.handleDrag.pending = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        if (this.handleDrag.raf === 0) this.handleDrag.raf = requestAnimationFrame(() => this.flushHandleDrag());
      }
      return;
    }
    if (this.drag && e.pointerId === this.drag.pointerId) {
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      if (dx === 0 && dy === 0) return;
      if (this.drag.action === "orbit") this.moveOrbit(dx, dy, stepsHeldNow());
      else {
        if (!this.drag.moved) this.history.remember(this.getTargetView());
        this.panStep(dx, dy);
      }
      this.drag.moved = true;
      return;
    }
    // A release that was never seen (outside the window): the press is over.
    if (this.navPress && e.buttons === 0) this.navPress = null;
    if (this.navPress && e.pointerId === this.navPress.pointerId && Math.hypot(e.clientX - this.navPress.x, e.clientY - this.navPress.y) > CLICK_SLOP_PX) {
      this.startDrag(this.navPress, e);
      return;
    }
    if (this.regionDrag) {
      if (e.pointerId === this.regionDrag.pointerId) this.emitRegion("move", this.regionDrag.start, this.localPoint(e), this.modifiers(e), e.pointerType);
      return;
    }
    if (this.press && e.pointerId === this.press.pointerId && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > CLICK_SLOP_PX) this.press.moved = true;
    // A left press that moved on is a region when the host selects regions (a plain left drag never navigates).
    if (this.regionInput && this.press?.moved && e.pointerId === this.press.pointerId) {
      this.beginRegionDrag(e, this.press);
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    this.hoverPending = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.scheduleHoverPick();
  }

  /**
   * Picks under the pointer once per animation frame, and draws only when the hover changed: a pointer that moves along the
   * same thing costs a pick and no frame (a sketch of hundreds of curves must stay smooth under the pointer).
   */
  private scheduleHoverPick(): void {
    if (this.hoverRaf !== 0 || this.disposed) return;
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = 0;
      this.runHoverPick();
      if (this.highlightDirty) this.requestRender();
    });
  }

  private runHoverPick(): void {
    if (!this.hoverPending || this.disposed) return;
    const { x, y } = this.hoverPending;
    this.hoverPending = null;
    // The arrow is on top: while the pointer is on it nothing under it is hovered.
    // The arrows and rings of the move command are on top as well; the pivot only opens the rings and takes nothing from what lies under it.
    const onMoveHandle = this.updateMoveHover(x, y);
    const arrow = this.arrowAt(x, y);
    const onHandle = arrow !== null || onMoveHandle;
    this.setHandleHover(arrow);
    if (!onHandle && this.mustWait(x, y)) {
      this.hoverPending = { x, y };
      this.clearHits();
      this.updateHover(null);
      return;
    }
    // The pending position is already local to the canvas.
    if (this.selectThrough && this.pickKinds === null && !onHandle) {
      this.updateThroughHover(x, y);
    } else {
      this.clearHits();
      this.updateHover(onHandle ? null : this.pickLocal(x, y));
    }
    this.refreshReveal({ x, y });
    this.updateAxisHover(x, y, onHandle);
  }

  /**
   * The origin axis under the pointer as a construction pick ("origin:x", construction.ts): within a few pixels of it and still solid there
   * (not faded out). Whether something solid hides it is decided by choosePick with the other candidates.
   */
  private originAxisCandidate(x: number, y: number): PickCandidate | null {
    if (!this.anyAxisDrawn()) return null;
    const hit = nearestAxis(this.view, this.lens, x, y, undefined, [this.axisDrawn(0), this.axisDrawn(1), this.axisDrawn(2)]);
    if (!hit || !axisHoverable(dot(hit.point, axisDirections[hit.axis]!) / this.planeEdge())) return null;
    return { ref: { kind: "construction", stepId: originAxisStepId(AXIS_NAMES[hit.axis]) }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx };
  }

  /** The origin point under the pointer as a construction pick ("origin:point"): within the pixel distance of a corner, while the origin point is shown. */
  private originPointCandidate(x: number, y: number, basis: ReturnType<typeof cameraBasis>): PickCandidate | null {
    if (!pointDrawn(this.originState())) return null;
    const hit = nearPoints(this.view, this.lens, new Float32Array(3), x, y, VERTEX_PICK_PX, basis)[0];
    return hit ? { ref: { kind: "construction", stepId: ORIGIN_POINT_STEP_ID }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx } : null;
  }

  /**
   * The items of construction geometry to draw: what the host registered, plus a line along each selected origin axis (the origin axes draw
   * themselves; a selected one gets the selection look on top, like a selected construction axis).
   */
  private datumItems(): readonly ConstructionPickable[] {
    const selected = this.selection.flatMap((r) => (r.kind === "construction" && originAxisOfStepId(r.stepId) !== null ? [r.stepId] : []));
    if (selected.length === 0) return this.constructionItems;
    const reach = this.planeEdge() * ORIGIN_AXIS_DRAW_EDGES;
    const key = `${reach}|${selected.join(",")}`;
    if (this.originDatum && this.originDatum.key === key && this.originDatum.base === this.constructionItems) return this.originDatum.items;
    const extra = selected.flatMap((stepId): ConstructionPickable[] => {
      const axis = originAxisOfStepId(stepId);
      if (axis === null) return [];
      const d = axisDirections[axisIndexOf(axis)]!;
      return [{ type: "axis", stepId, from: [-d[0] * reach, -d[1] * reach, -d[2] * reach], to: [d[0] * reach, d[1] * reach, d[2] * reach] }];
    });
    const items = [...this.constructionItems, ...extra];
    this.originDatum = { key, base: this.constructionItems, items };
    return items;
  }

  /** Brings the construction geometry up to date for this frame (three-construction.ts compares its inputs, so a still view does no work). */
  private updateConstruction(): void {
    this.construction.update({ items: this.datumItems(), hover: this.hover, selection: this.selection, style: this.style, view: this.view, lens: this.lens, revealed: this.revealedSystems(), asking: this.askingForPlanes(), takesPlanes: this.planesTakeable() });
    // What the labels over the view need: the coordinate systems (from the display above) and the crossings of the dialog.
    const crossings = this.crossingMarks === null && this.overlay.crossings.length === 0 ? this.overlay.crossings : crossingScreenMarks(this.crossingMarks, datumCamera(this.view, this.lens));
    const crossingsChanged = !sameCrossingMarks(this.overlay.crossings, crossings);
    const cards = this.analysis.cards();
    const cardsChanged = !sameBoxes(cards, this.overlay.cards);
    const signature = `${this.contentEpoch}|${this.bodies.map((b) => (b.mesh.visible ? 1 : 0)).join("")}`;
    const contentChanged = signature !== this.contentSignature;
    this.contentSignature = signature;
    if (!this.construction.marksChanged && !crossingsChanged && !cardsChanged && !contentChanged) return;
    this.overlay = { systems: this.construction.marks, crossings: crossingsChanged ? crossings : this.overlay.crossings, cards: cardsChanged ? [...cards] : this.overlay.cards };
    for (const listener of [...this.overlayListeners]) listener();
  }

  /**
   * The origin axis the pointer is on: within a few pixels of it, still solid there (not faded out), nothing solid in front of it
   * (`solidDepth`, mm in front of the camera, with the depth tolerance `epsilon`). The caller has left out the cases where a line wins.
   */
  private axisAt(x: number, y: number, solidDepth: number, epsilon: number): AxisIndex | null {
    if (!this.anyAxisDrawn()) return null;
    const hit = nearestAxis(this.view, this.lens, x, y, undefined, [this.axisDrawn(0), this.axisDrawn(1), this.axisDrawn(2)]);
    if (!hit) return null;
    if (!axisHoverable(dot(hit.point, axisDirections[hit.axis]!) / this.planeEdge())) return null;
    return hit.depth <= solidDepth + epsilon ? hit.axis : null;
  }

  /**
   * The origin axis under the pointer is drawn thicker and in full colour. It counts when the pointer is within a few pixels of it, it is
   * still solid there (not faded out), nothing solid is in front of it, and no sketch line or body edge is under the pointer (those win).
   */
  private updateAxisHover(x: number, y: number, onHandle: boolean): void {
    let axis: AxisIndex | null = null;
    if (!onHandle && this.hover?.kind !== "sketch" && this.hover?.kind !== "edge" && this.anyAxisDrawn()) {
      const basis = cameraBasis(this.view);
      const ray = screenRay(this.view, this.lens, x, y, basis);
      const solid = displayLook(this.displayStyle).linesSeeThrough ? null : this.nearestSolid(ray);
      const solidDepth = solid ? solid.t * dot(ray.dir, basis.forward) : Infinity;
      axis = this.axisAt(x, y, solidDepth, Math.max(this.view.distance * 2e-3, 1e-4));
    }
    if (this.axes.setHover(axis)) this.requestRender();
    this.setOriginHover(this.hover?.kind === "plane" ? { kind: "plane", plane: this.hover.plane } : axis !== null ? { kind: "axis", axis: AXIS_NAMES[axis] } : null);
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.moveDrag && e.pointerId === this.moveDrag.pointerId) {
      this.endMoveDrag(e);
      return;
    }
    if (this.handleDrag && e.pointerId === this.handleDrag.pointerId) {
      this.endHandleDrag(e);
      return;
    }
    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.endPointer(e);
      return;
    }
    if (this.regionDrag && e.pointerId === this.regionDrag.pointerId) {
      this.finishRegionDrag(e, "end");
      return;
    }
    const press = this.press;
    this.press = null;
    this.navPress = null;
    // A release the open sketch has taken as its own click is no pick (SketchMode.tsx).
    if (press && e.pointerId === press.pointerId && !press.moved && e.button === 0 && !e.defaultPrevented) {
      const result = this.clickPick(e.clientX, e.clientY);
      for (const l of this.listeners.pick) l(result, this.modifiers(e));
    }
  }

  private localPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  /** The pick of a click: with "Durch auswählen" the hit that is shown (the nearest one when the pointer has not hovered here yet). */
  private clickPick(clientX: number, clientY: number): PickResult | null {
    if (!this.selectThrough || this.pickKinds !== null) return this.pick(clientX, clientY);
    const { x, y } = this.localPoint({ clientX, clientY });
    const stack = this.hitStackLocal(x, y);
    if (stack.length === 0) return this.pickLocal(x, y);
    const shown = hitSignature(stack) === this.hitSig ? Math.min(this.hitIndex, stack.length - 1) : 0;
    const entry = stack[shown]!;
    return { ref: entry.ref, point: entry.point, depth: entry.depth, distancePx: entry.distancePx };
  }

  private beginRegionDrag(e: PointerEvent, press: { x: number; y: number }): void {
    const rect = this.canvas.getBoundingClientRect();
    const start = { x: press.x - rect.left, y: press.y - rect.top };
    this.regionDrag = { pointerId: e.pointerId, start };
    this.canvas.setPointerCapture(e.pointerId);
    // Nothing is hovered while a frame is drawn.
    this.clearHits();
    this.updateHover(null);
    this.emitRegion("start", start, start, this.modifiers(e), e.pointerType);
    this.emitRegion("move", start, this.localPoint(e), this.modifiers(e), e.pointerType);
  }

  private finishRegionDrag(e: PointerEvent, phase: "end" | "cancel"): void {
    const d = this.regionDrag;
    if (!d) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.regionDrag = null;
    this.press = null;
    this.emitRegion(phase, d.start, this.localPoint(e), this.modifiers(e), e.pointerType);
  }

  private endPointer(e: PointerEvent): void {
    // The system took the pointer away (pointercancel): the drag of an arrow or a ring ends like Esc.
    if (this.moveDrag?.pointerId === e.pointerId) this.cancelMoveDrag(true);
    if (this.regionDrag?.pointerId === e.pointerId) this.finishRegionDrag(e, "cancel");
    if (this.handleDrag?.pointerId === e.pointerId) {
      if (this.handleDrag.arrow.cancellable) this.cancelHandleDrag(true);
      else this.endHandleDrag(e);
    }
    if (this.drag?.pointerId === e.pointerId) {
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      const drag = this.drag;
      this.drag = null;
      // Taken away by the system (pointercancel): the view stays as it is.
      if (drag.action === "orbit") this.releaseOrbit(e.type === "pointerup");
      if (drag.button === 2 && drag.moved) swallowNextMenu();
    }
    if (this.navPress?.pointerId === e.pointerId) this.navPress = null;
    if (this.press?.pointerId === e.pointerId) this.press = null;
  }

  private onPointerLeave(e?: PointerEvent): void {
    this.hoverPending = null;
    // The badge of "Durch auswählen" lies over the view: moving onto it keeps the hit that is shown (its arrows change it).
    const onto = e?.relatedTarget;
    if (this.hitList.length > 0 && onto instanceof Element && onto.closest("[data-hit-badge]")) return;
    this.clearHits();
    if (!this.handleDrag) this.setHandleHover(null);
    if (!this.moveDrag && this.moveHandles.leave()) {
      this.canvas.style.cursor = "";
      this.emitMoveHandles({ phase: "hover", part: null, at: { x: 0, y: 0 } });
      this.requestRender();
    }
    if (this.axes.setHover(null)) this.requestRender();
    this.setOriginHover(null);
    this.refreshReveal(null);
    if (!this.drag && this.hover) {
      this.hover = null;
      this.highlightDirty = true;
      for (const l of this.listeners.hover) l(null);
      this.requestRender();
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    // Alt + wheel shows the next or the previous hit under the pointer ("Durch auswählen"); Ctrl + wheel stays the zoom.
    if (e.altKey && !e.ctrlKey && this.selectThrough && this.hitList.length > 1 && this.pickKinds === null) {
      const delta = wheelDeltaInPixels(Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX, e.deltaMode, this.lens.height);
      this.hitWheel = Math.sign(this.hitWheel) === Math.sign(delta) ? this.hitWheel + delta : delta;
      if (Math.abs(this.hitWheel) >= 40) {
        this.cycleHit(this.hitWheel > 0 ? 1 : -1);
        this.hitWheel = 0;
      }
      return;
    }
    const mods = this.modifiers(e);
    const action = classifyWheel(this.preset, mods);
    const dx = wheelDeltaInPixels(e.deltaX, e.deltaMode, this.lens.height);
    const dy = wheelDeltaInPixels(e.deltaY, e.deltaMode, this.lens.height);
    if (action !== "orbit" && this.wheelOrbit !== null) this.releaseOrbit(false);
    if (action === "zoom") {
      // Shift turns the wheel into a horizontal scroll in some browsers: take whichever axis moved.
      const delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
      const factor = wheelZoomFactor(delta, e.ctrlKey, this.wheelZoomDirection);
      // A pinch sends a stream of small events and is applied at once; a wheel notch is one big step, so it is eased in.
      if (e.ctrlKey || this.motionReduced()) this.zoomBy(factor, e.clientX, e.clientY);
      else this.zoomEaseBy(factor, e.clientX, e.clientY);
    } else if (action === "orbit") {
      // A two-finger swipe is a stream of wheel events: its pivot is chosen at the first one, like at the press of a drag, and it ends when none comes any more.
      if (this.drag || this.hostOrbit) return;
      if (this.wheelOrbit === null) this.pressOrbit({ x: e.clientX, y: e.clientY });
      else clearTimeout(this.wheelOrbit);
      this.wheelOrbit = setTimeout(() => this.releaseOrbit(true), WHEEL_GESTURE_GAP_MS);
      this.moveOrbit(-dx, -dy, false);
    } else {
      this.panBy(-dx, -dy);
    }
  }

  // --- the arrows along an axis: extrude and section --------------------------------------------------------------

  private arrowAt(x: number, y: number): DragArrow | null {
    return this.arrows.find((a) => a.hit(x, y)) ?? null;
  }

  /** The arrow under the pointer is marked (null: none). */
  private setHandleHover(arrow: DragArrow | null): void {
    if (this.arrows.every((a) => a.isHovered() === (a === arrow))) return;
    for (const a of this.arrows) a.setHovered(a === arrow);
    this.canvas.style.cursor = arrow ? "grab" : "";
    this.requestRender();
  }

  private beginHandleDrag(e: PointerEvent): boolean {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const arrow = this.arrowAt(x, y);
    const axis = arrow?.axis();
    if (!arrow || !axis) return false;
    // Without a reading of the axis under the pointer (the arrow points at the eye) there is nothing to drag by.
    const grab = axisParameterAtPointer(this.view, this.lens, axis.origin, axis.direction, x, y);
    if (grab === null) return false;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    const off = new AbortController();
    if (arrow.cancellable) {
      // Esc ends the drag and nothing else: the key is taken before anything behind the view hears it.
      window.addEventListener(
        "keydown",
        (key) => {
          if (key.key !== "Escape") return;
          key.preventDefault();
          key.stopPropagation();
          this.cancelHandleDrag(true);
        },
        { capture: true, signal: off.signal },
      );
    }
    this.handleDrag = { arrow, pointerId: e.pointerId, startValue: axis.value, grab, last: axis.value, pending: null, raf: 0, off };
    this.setHandleHover(arrow);
    this.canvas.style.cursor = "grabbing";
    arrow.emit(axis.value, "start");
    return true;
  }

  /** Applies the newest pointer position of a drag: at most once per frame, and only when the value changed. */
  private flushHandleDrag(): void {
    const d = this.handleDrag;
    if (!d) return;
    d.raf = 0;
    const axis = d.arrow.axis();
    if (!d.pending || !axis) return;
    const { x, y } = d.pending;
    d.pending = null;
    const now = axisParameterAtPointer(this.view, this.lens, axis.origin, axis.direction, x, y);
    // The way the pointer has travelled along the axis since the grab: the arrow does not jump to the pointer.
    const next = now === null ? null : d.startValue + (now - d.grab);
    if (next === null || next === d.last) return;
    d.last = next;
    d.arrow.move(next);
    this.requestRender();
    d.arrow.emit(next, "move");
  }

  private endHandleDrag(e: PointerEvent): void {
    const d = this.handleDrag;
    if (!d) return;
    if (d.raf !== 0) cancelAnimationFrame(d.raf);
    d.raf = 0;
    // The last pointer position counts even when its frame has not come yet.
    const rect = this.canvas.getBoundingClientRect();
    if (e.type === "pointerup") d.pending = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    this.flushHandleDrag();
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    d.off.abort();
    this.handleDrag = null;
    this.canvas.style.cursor = "";
    this.setHandleHover(this.arrowAt(e.clientX - rect.left, e.clientY - rect.top));
    d.arrow.emit(d.last, "end");
  }

  /** Stops a drag. `tell`: the user took it back (Esc, the right button) and the host hears it; without it the host itself took the arrow away or the view is going. */
  private cancelHandleDrag(tell: boolean): void {
    const d = this.handleDrag;
    if (!d) return;
    if (d.raf !== 0) cancelAnimationFrame(d.raf);
    if (this.canvas.hasPointerCapture(d.pointerId)) this.canvas.releasePointerCapture(d.pointerId);
    d.off.abort();
    this.handleDrag = null;
    this.setHandleHover(null);
    if (!tell) return;
    d.arrow.move(d.startValue);
    this.requestRender();
    d.arrow.emit(d.startValue, "cancel");
  }

  // --- the arrows and rings of the move command ---------------------------------------------------------------------------

  private emitMoveHandles(event: MoveHandleEvent): void {
    for (const l of this.listeners.moveHandles) l(event);
  }

  /** The hover over the handles follows the pointer. True when the pointer is on an arrow or a ring, which take the pointer; the pivot only opens the rings. */
  private updateMoveHover(x: number, y: number): boolean {
    if (!this.moveHandles.data) return false;
    const changed = this.moveHandles.hoverAt(this.view, this.lens, x, y);
    const part = this.moveHandles.hover;
    if (changed) {
      this.canvas.style.cursor = cursorOf(this.moveHandles.state);
      const rect = this.canvas.getBoundingClientRect();
      this.emitMoveHandles({ phase: "hover", part, at: { x: rect.left + x, y: rect.top + y } });
      this.requestRender();
    }
    return part !== null && part.kind !== "pivot";
  }

  private beginMoveDrag(e: PointerEvent): boolean {
    // A mouse or a pen drags; touch gestures are no part of the handles.
    if (!this.moveHandles.data || e.pointerType === "touch") return false;
    const { x, y } = this.localPoint(e);
    const grip = this.moveHandles.press(this.view, this.lens, x, y);
    if (!grip) return false;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    // Esc ends the drag and nothing else: the key is taken before the dialog behind the view hears it, which would close the whole step.
    const off = new AbortController();
    window.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        this.cancelMoveDrag(true);
      },
      { capture: true, signal: off.signal },
    );
    this.moveDrag = { pointerId: e.pointerId, pending: null, raf: 0, off };
    this.canvas.style.cursor = cursorOf(this.moveHandles.state);
    this.emitMoveHandles({ phase: "start", part: grip });
    this.requestRender();
    return true;
  }

  /** Applies the newest pointer position of a drag: at most once per frame, and only when the value changed. */
  private flushMoveDrag(): void {
    const d = this.moveDrag;
    if (!d) return;
    d.raf = 0;
    if (!d.pending) return;
    const { x, y } = d.pending;
    d.pending = null;
    const change = this.moveHandles.dragTo(this.view, this.lens, x, y);
    if (!change) return;
    // The handles follow the pointer at once; the host may replace the value afterwards.
    this.requestRender();
    this.emitMoveHandles({ phase: "move", change });
  }

  private endMoveDrag(e: PointerEvent): void {
    const d = this.moveDrag;
    if (!d) return;
    if (d.raf !== 0) cancelAnimationFrame(d.raf);
    d.raf = 0;
    // The last pointer position counts even when its frame has not come yet.
    const at = this.localPoint(e);
    if (e.type === "pointerup") d.pending = at;
    this.flushMoveDrag();
    const change = this.moveHandles.release();
    this.endMoveDragState();
    this.moveHandles.hoverAt(this.view, this.lens, at.x, at.y);
    this.canvas.style.cursor = cursorOf(this.moveHandles.state);
    this.requestRender();
    if (change) this.emitMoveHandles({ phase: "end", change });
  }

  /** Stops a drag and tells the host to put the value back (Esc, the right button, the system took the pointer). `tell` false: the view is going away. */
  private cancelMoveDrag(tell: boolean): void {
    if (!this.moveDrag) return;
    this.moveHandles.cancel();
    this.endMoveDragState();
    this.canvas.style.cursor = cursorOf(this.moveHandles.state);
    this.requestRender();
    if (tell) this.emitMoveHandles({ phase: "cancel" });
  }

  /** Drops the drag's own state: the frame that is waiting, the key listener and the pointer capture. */
  private endMoveDragState(): void {
    const d = this.moveDrag;
    if (!d) return;
    if (d.raf !== 0) cancelAnimationFrame(d.raf);
    d.off.abort();
    if (this.canvas.hasPointerCapture(d.pointerId)) this.canvas.releasePointerCapture(d.pointerId);
    this.moveDrag = null;
  }

  // --- device loss ----------------------------------------------------------------------------------------------------

  /** Hears the loss of this renderer's GPU device (WebGPU) or context (WebGL 2), instead of three.js's default (an error log). */
  private watchRenderer(renderer: THREE.WebGPURenderer): void {
    renderer.onDeviceLost = (info: LossInfo) => {
      if (renderer === this.renderer) this.onGraphicsLost({ api: info.api, message: info.message, reason: info.reason ?? null });
    };
    if (!this.picture) return;
    // An error of the graphics card (no memory for the targets) would otherwise only show as a picture that is black or incomplete.
    renderer.onError = (error: unknown) => {
      const { type, message } = error as { type?: string; message?: string };
      this.pictureFailure ??= new Error([type, message ?? (typeof error === "string" ? error : "Unknown graphics error")].filter(Boolean).join(": "));
    };
  }

  private emitGraphics(event: GraphicsEvent): void {
    for (const l of this.listeners.graphics) l(event);
  }

  /**
   * The device is gone (driver reset or update, GPU removed, too much memory, the system took it): stop drawing and recreate the
   * renderer once. A device that is lost again shortly after it was restored is not restored again: the view reports the failure.
   */
  private onGraphicsLost(info: LossInfo): void {
    if (this.disposed || this.graphicsState !== "ok") return;
    this.graphicsState = "lost";
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    if (this.handleDrag) this.cancelHandleDrag(this.handleDrag.arrow.cancellable);
    this.cancelMoveDrag(true);
    this.cancelRegionDrag();
    this.clearHits();
    this.drag = null;
    this.press = null;
    this.navPress = null;
    this.releaseOrbit(false);
    if (this.picture) {
      // Whoever wants the pictures begins anew: half of them from another device would not be one row.
      this.pictureFailure ??= new GraphicsLostError(info.api, info.message, info.reason);
      this.failGraphics(this.pictureFailure, info);
      this.tellComplete();
      return;
    }
    console.warn(`3D view: the ${info.api} device was lost (${info.message}${info.reason ? `, reason ${info.reason}` : ""}); recreating the renderer.`);
    this.emitGraphics({ state: "lost", ...info });
    const again = this.lastRecoveryAt > 0 && performance.now() - this.lastRecoveryAt < RECOVERY_WINDOW_MS;
    if (again) {
      this.failGraphics(new Error(`The graphics device was lost again ${Math.round((performance.now() - this.lastRecoveryAt) / 1000)} s after it had been restored.`), info);
      return;
    }
    void this.recover(info);
  }

  /**
   * A new canvas and a new renderer for the scene as it is. The scene graph keeps everything on the CPU side (the typed arrays of
   * bodies, sketches, profiles, the preview, the arrow, the grid's uniforms), so the new renderer uploads it again by itself; the
   * camera, the selection, the hover, the display style and the sketch layer's state are fields of the viewport and stay as they are.
   */
  private async recover(info: LossInfo): Promise<void> {
    const oldRenderer = this.renderer;
    const oldCanvas = this.canvasElement;
    this.canvasAbort.abort();
    this.clearRestTimer();
    try {
      this.pipeline?.dispose();
    } catch {
      // Its targets lived on the lost device.
    }
    this.pipeline = null;
    // The old renderer lets go of the scene's objects (it drops its listeners on them); its GPU objects are gone with the device.
    try {
      await oldRenderer.dispose();
    } catch {
      // A lost device may fail to free what it no longer has; there is nothing left to free.
    }
    if (this.disposed) return;
    // A canvas keeps the context it had (a lost WebGL context, a WebGPU context of the old device): the new renderer gets a new one.
    const canvas = makeCanvas();
    oldCanvas.replaceWith(canvas);
    try {
      if (this.failNextRecovery) {
        this.failNextRecovery = false;
        throw new Error("Test hook: the recovery of the renderer was made to fail on purpose.");
      }
      const { renderer, info: backend } = await createRenderer(canvas, this.requested, this.backendInfo.gpuTiming === true);
      if (this.disposed) {
        void renderer.dispose();
        return;
      }
      this.renderer = renderer;
      this.canvasElement = canvas;
      this.backendInfo = backend;
      this.watchRenderer(renderer);
      this.bindCanvas(canvas);
      this.graphicsState = "ok";
      this.lastRecoveryAt = performance.now();
      this.grid.invalidate();
      this.applyDepthSlots();
      this.analysis.refreshDepthSlots();
      // The new renderer may have another depth buffer: the lines and the veils of the analyses take it from the host again.
      this.analysis.restyle();
      // GPU-side results of the old device: the environment map and the shadow map are made again on the new one.
      this.environmentTarget = null;
      this.lookEnvironment.reset(false);
      this.photo?.surroundings.forgetDevice();
      if (this.graphics.environment) this.updateEnvironment();
      this.applyLighting();
      this.shadowLight.shadow.map = null;
      this.shadowLight.shadow.needsUpdate = true;
      this.dropGlassShadow();
      this.shadowStale = true;
      this.updatePipeline();
      this.highlightDirty = true;
      this.resize();
      this.sketchLayerImpl.styleChanged();
      this.emitGraphics({ state: "restored", backend });
      for (const w of this.graphicsWaiters.splice(0)) w("restored");
      this.requestRender();
    } catch (error) {
      this.canvasElement = canvas;
      this.failGraphics(error instanceof Error ? error : new Error(String(error)), info);
    }
  }

  /** The view stays empty: everyone waiting for a frame is let go, and the host is told (it shows HC-VIEW-003). */
  private failGraphics(error: Error, info: LossInfo): void {
    this.graphicsState = "failed";
    for (const job of this.captures.splice(0)) job.resolve(null);
    for (const w of this.idleWaiters.splice(0)) w();
    this.emitGraphics({ state: "failed", error, ...info });
    for (const w of this.graphicsWaiters.splice(0)) w("failed");
  }

  /**
   * Test hook, dev channel only (ViewportOptions.testHooks): loses the graphics device on purpose and resolves with the outcome of
   * the recovery. WebGL 2: the context is lost through WEBGL_lose_context, so the browser's own context-lost event takes the real
   * path. WebGPU: the device is destroyed (the browser reports that as "destroyed", which three.js does not pass on), then the
   * device-lost callback is called the way three.js calls it for a real loss. `failRecovery` makes the recovery fail.
   */
  debugLoseGraphics(options: { failRecovery?: boolean } = {}): Promise<"restored" | "failed"> {
    if (!this.testHooks) return Promise.reject(new Error("debugLoseGraphics is a test hook of the dev channel."));
    if (this.graphicsState !== "ok") return Promise.reject(new Error(`The graphics device is ${this.graphicsState} already.`));
    this.failNextRecovery = options.failRecovery === true;
    const outcome = new Promise<"restored" | "failed">((resolve) => this.graphicsWaiters.push(resolve));
    const backend = this.renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext; device?: GPUDevice };
    if (backend.isWebGPUBackend && backend.device) {
      backend.device.destroy();
      this.onGraphicsLost({ api: "WebGPU", message: "Test hook: the device was destroyed on purpose.", reason: "unknown" });
    } else {
      const lose = backend.gl?.getExtension("WEBGL_lose_context");
      if (!lose) return Promise.reject(new Error("WEBGL_lose_context is not available."));
      lose.loseContext();
    }
    return outcome;
  }

  // --- events, statistics, lifetime -----------------------------------------------------------------------------

  on<E extends keyof ViewportEvents>(event: E, listener: ViewportEvents[E]): () => void {
    const set = this.listeners[event] as Set<ViewportEvents[E]>;
    set.add(listener);
    return () => { set.delete(listener); };
  }

  frameStats(): FrameStats {
    const n = this.frameTimes.length;
    if (n === 0) return { frames: 0, meanMs: 0, p95Ms: 0, maxMs: 0, meanCpuMs: 0, maxCpuMs: 0 };
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    return { frames: n, meanMs: sum(this.frameTimes) / n, p95Ms: sorted[Math.min(n - 1, Math.floor(n * 0.95))]!, maxMs: sorted[n - 1]!, meanCpuMs: sum(this.cpuTimes) / n, maxCpuMs: Math.max(...this.cpuTimes) };
  }

  resetFrameStats(): void {
    this.frameTimes = [];
    this.cpuTimes = [];
    this.lastFrameAt = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseOrbit(false);
    for (const job of this.captures.splice(0)) job.resolve(null);
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    if (this.hoverRaf !== 0) cancelAnimationFrame(this.hoverRaf);
    this.clearRestTimer();
    this.squares?.dispose();
    this.pipeline?.dispose();
    this.pipeline = null;
    this.abort.abort();
    this.clearBatchTimer();
    this.batches?.dispose();
    this.batches = null;
    this.resizeObserver.disconnect();
    for (const d of this.highlightDisposables) d.dispose();
    this.highlightGroup.clear();
    this.cutHighlightGroup.clear();
    this.disposeBodies(this.bodies);
    this.disposeBodies(this.previewBodies);
    this.disposeSketches(this.sketches);
    this.disposeSketches(this.previewSketches);
    this.sketchLayerImpl.dispose();
    this.cancelHandleDrag(false);
    this.cancelMoveDrag(false);
    this.profileLayer.dispose();
    this.analysis.dispose();
    this.handleView.dispose();
    this.sectionView.dispose();
    this.moveView.dispose();
    this.pasteView.dispose();
    this.guideView.dispose();
    for (const p of this.planes) {
      p.fill.geometry.dispose();
      p.fillMaterial.dispose();
      p.outline.dispose();
    }
    this.planes = [];
    this.grid.dispose();
    this.axes.dispose();
    this.construction.dispose();
    this.overlayListeners.clear();
    for (const threads of [this.threads, this.cutThreads]) threads.dispose();
    this.originPointRing.dispose();
    this.originPointDisc.dispose();
    this.vertexHalo.dispose();
    this.vertexDisc.dispose();
    this.environmentTarget?.dispose();
    this.environmentTarget = null;
    this.lookEnvironment.dispose();
    this.photo?.surroundings.dispose();
    this.surfaceTextures.dispose();
    this.shadowLight.shadow.dispose();
    this.dropGlassShadow();
    this.ground.geometry.dispose();
    this.groundMaterial.dispose();
    this.groundProxyMaterial.dispose();
    this.previewMaterial.dispose();
    this.depthMaterial.dispose();
    void Promise.resolve(this.renderer.dispose())
      .catch(() => undefined)
      .then(() => {
        // The browser keeps only a few WebGL contexts and ends the oldest one, the visible view, when there are too many. One that is only left behind counts until
        // memory is collected, so the view of a video gives its own back at once (a WebGPU device was destroyed above).
        if (this.picture && this.backend.backend === "WebGL2") this.canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      });
    this.canvas.remove();
    for (const w of this.idleWaiters.splice(0)) w();
    for (const w of this.graphicsWaiters.splice(0)) w("failed");
    this.tellComplete();
  }
}

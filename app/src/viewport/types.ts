// Public types of the 3D view: the scene content the document side hands in, what picking returns, and the Viewport
// interface the rest of the app talks to. The implementation (three.js) stays behind it.
import type { ViewLight } from "./view-lights.ts";
import type { SectionHandle, SectionSide } from "./section-handle.ts";
import type { Bounds, Vec3 } from "./math.ts";
import type { Placement, Quat } from "../assembly/placement.ts";
import type { XyzArray } from "./render-origin.ts";
import type { OrbitMark } from "./orbit-state.ts";
import type { AxisKey, OrbitMode, PageRect, Projection, StandardViewName, StartDirection, TipDirection, TurnDirection, ViewState } from "./camera.ts";
import type { Modifiers, NavigationPreset, WheelZoomDirection } from "./navigation.ts";
import type { LineKind, ViewportStyle } from "./style.ts";
import type { SketchLayer } from "./sketch/types.ts";
import type { GraphicsOptions } from "./graphics.ts";
import type { HitEntry, SelectFilter } from "./select-model.ts";
import type { Region } from "./region-select.ts";
import type { ConstructionPickable } from "./construction-pick.ts";
import type { PaleContent } from "./pale.ts";
import type { CrossingMarks, CrossingScreenMark } from "./crossing-marks.ts";
import type { SystemMark } from "./coordinate-system-view.ts";
import type { CosmeticThread } from "./thread-cosmetic.ts";
import type { MoveHandleEvent, MoveHandlesData } from "./move-handles.ts";
import type { PasteTargetData } from "./paste-target.ts";
import type { BodyViewLook } from "../materials/appearance.ts";
import type { SurfacePixelSource } from "../materials/surface-pixels.ts";

export type { AxisIndex, MoveHandleChange, MoveHandleEvent, MoveHandleGrip, MoveHandlePart, MoveHandlesData } from "./move-handles.ts";
export type { PasteTargetData } from "./paste-target.ts";

export type Vec2 = readonly [number, number];

// --- scene content ----------------------------------------------------------------------------------------------

/** The three origin planes: XY (top), XZ (front) and YZ (right). Their normals are +Z, -Y and +X. */
export type PlaneId = "xy" | "xz" | "yz";
export const planeIds: readonly PlaneId[] = ["xy", "xz", "yz"];

/**
 * Something the user can hover or pick. `Id` is what names the bodies, sketches, steps and components: the ids of the document, or those of the scene
 * (scene-id.ts), which also say at which of its places a thing is shown. The compiler keeps the two apart: a step, the engine and the document only take the first.
 */
export type EntityRef<Id = string> =
  | { kind: "plane"; plane: PlaneId }
  | { kind: "face"; bodyId: Id; faceId: number }
  /** A whole body (the filter "Körper"): selecting it marks every face of it. */
  | { kind: "body"; bodyId: Id }
  /** A component (the filter "Komponente"): selecting it marks every body that belongs to it. */
  | { kind: "component"; componentId: Id }
  | { kind: "edge"; bodyId: Id; edgeId: number }
  /** A corner of a body (the filter "Ecke"); `vertexId` is the index in the vertex list of the body (BodyData.vertices). */
  | { kind: "vertex"; bodyId: Id; vertexId: number }
  /**
   * A construction plane, axis or point that the host registered with setConstructionPickables, named by the id of the timeline step that makes
   * it (the protocol's ConstructionGeomRef). Only what the host registered can be picked.
   */
  | { kind: "construction"; stepId: Id }
  | { kind: "sketch"; sketchId: Id; entityId: number }
  /**
   * A point of a finished sketch (a line end, an arc or circle centre, any point of the sketch): `pointId` is the id of the point in the sketch of
   * the document ("p12"). Only points the host registered (SketchData.points) can be picked, and only while
   * a host restricts the pick kinds and allows "sketchPoint" (a dialog asking for a point); sketchPointOfRef in sketch-point.ts is the reader.
   */
  | { kind: "sketchPoint"; sketchId: Id; pointId: string }
  /** A closed region of a finished sketch, shown as a flat fill while a command (extrude) asks for a profile (see setProfiles). */
  | { kind: "profile"; sketchId: Id; regionId: string };

/** Something zoomToTarget can frame as a whole: a body, a component (its bodies) or a finished sketch. */
export type FitTarget<Id = string> =
  | { kind: "body"; bodyId: Id }
  | { kind: "component"; componentId: Id }
  | { kind: "sketch"; sketchId: Id };

export type PickKind = EntityRef["kind"];
/** Every kind, in the order picking prefers them: corners first, then lines, then profiles (flat fills), then faces, then planes (origin planes and construction). */
export const allPickKinds: readonly PickKind[] = ["vertex", "sketchPoint", "sketch", "edge", "profile", "face", "body", "component", "construction", "plane"];

export function refKey<Id>(ref: EntityRef<Id>): string {
  switch (ref.kind) {
    case "plane": return `plane:${ref.plane}`;
    case "face": return `face:${String(ref.bodyId)}:${ref.faceId}`;
    case "body": return `body:${String(ref.bodyId)}`;
    case "component": return `component:${String(ref.componentId)}`;
    case "edge": return `edge:${String(ref.bodyId)}:${ref.edgeId}`;
    case "vertex": return `vertex:${String(ref.bodyId)}:${ref.vertexId}`;
    case "construction": return `construction:${String(ref.stepId)}`;
    case "sketch": return `sketch:${String(ref.sketchId)}:${ref.entityId}`;
    case "sketchPoint": return `sketchPoint:${String(ref.sketchId)}:${ref.pointId}`;
    case "profile": return `profile:${String(ref.sketchId)}:${ref.regionId}`;
  }
}

export const refsEqual = <Id>(a: EntityRef<Id> | null, b: EntityRef<Id> | null): boolean => (a === null || b === null ? a === b : refKey(a) === refKey(b));

/** The B-rep edges of a body as polylines. `offsets` has one entry more than `ids`: edge i uses vertices offsets[i] .. offsets[i + 1] - 1. */
export interface BodyEdges {
  /** xyz of all polyline vertices, mm, model coordinates (float64 far from the origin, render-origin.ts XyzArray). */
  positions: XyzArray;
  offsets: Uint32Array;
  /** Engine edge id of each polyline. */
  ids: Uint32Array;
}

/**
 * The corners of a body as the view picks them: xyz of every vertex, mm. The id of a vertex (EntityRef.vertexId) is its index here, which is
 * its index in the engine's BodyResult.vertices (the host maps it back to the persistent name, model/geom-ref.ts).
 */
export type BodyVertices = XyzArray;

/** A body as the engine delivers it: typed arrays that are used as they are (no copy on the way to the GPU). */
export interface BodyData<Id = string> {
  id: Id;
  /** xyz per vertex, mm, model coordinates: float32 near the origin, float64 far from it (render-origin.ts XyzArray). */
  positions: XyzArray;
  /** Unit normal per vertex. */
  normals: Float32Array;
  /** Three vertex indices per triangle. */
  indices: Uint32Array;
  /** Engine face id of each triangle (one entry per triangle). */
  faceIds: Uint32Array;
  edges?: BodyEdges;
  /** The corners that can be picked (see BodyVertices); none when absent. They are not drawn at rest, only hovered and selected ones are. */
  vertices?: BodyVertices;
  /** Overrides the theme's body colour, "#rrggbb" (component colours later). */
  color?: string;
  /** 0..1, default 1 (opaque). Below 1 the body is drawn translucent; setBodyOpacity changes it without uploading the body again. */
  opacity?: number;
  /** The component the body belongs to (the filter "Komponente" selects by it); a body without one cannot be picked as a component. */
  component?: Id;
  /**
   * Where the body lies: a point p of its arrays is drawn, picked and cut at move + turn * p. Absent: where its arrays say. Bodies with the same `positions`,
   * `normals` and `indices` share one mesh on the GPU, whatever their placements are, so a part that is there twenty times is uploaded once; a body that
   * only comes with another placement uploads nothing.
   */
  at?: Placement;
  /** The body is made of the triangles of a mesh file: they are drawn with fine lines (analysis-mesh-lines.ts), and a large one has no outline. */
  mesh?: true;
}

/** A plane in 3D: a point and two unit axes; the normal is xAxis x yAxis. */
export interface PlaneFrame {
  origin: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
}

export type SketchGeometry =
  | { type: "line"; a: Vec2; b: Vec2 }
  | { type: "circle"; center: Vec2; radius: number }
  /** Counter-clockwise from `start` to `end` (radians, in the sketch plane). */
  | { type: "arc"; center: Vec2; radius: number; start: number; end: number }
  | { type: "polyline"; points: readonly Vec2[]; closed?: boolean };

export interface SketchEntity {
  /** Engine id of the entity, unique within the sketch. */
  id: number;
  /** How it is drawn: the colour, weight and dashes of this line kind (sketchFull, construction, dimLine, error ...). */
  kind: LineKind;
  geometry: SketchGeometry;
}

/** A point of a sketch that can be picked: its id in the sketch and where it lies in sketch coordinates (mm). */
export interface SketchPoint {
  id: string;
  at: Vec2;
}

export interface SketchData<Id = string> {
  id: Id;
  plane: PlaneFrame;
  entities: readonly SketchEntity[];
  /** The points of the sketch that can be picked (sketchPoint); none when absent. They are not drawn at rest, only hovered and selected ones are. */
  points?: readonly SketchPoint[];
}

/**
 * One closed region of a finished sketch that can be picked as the profile of a command. The engine has already cut the holes
 * out of the triangles; the viewport draws them as a flat fill on `plane` and never changes them (no topology work here).
 */
export interface ProfileData<Id = string> {
  sketchId: Id;
  /** The engine's key of the region (the same string `EntityRef.regionId` carries). */
  regionId: string;
  /** The sketch plane: sketch coordinates (u, v) map to origin + u * xAxis + v * yAxis. */
  plane: PlaneFrame;
  /** u v pairs in sketch millimetres, three vertices (six numbers) per triangle; no index buffer. */
  triangles: Float32Array;
  /** The boundary loops (outer and holes) for the hover and selection outline; derived from `triangles` when absent. */
  outline?: readonly Vec2[][];
}

/** How the profiles of setProfiles are drawn. */
export interface ProfileOptions {
  /**
   * No fill at rest: only the hovered and the selected profiles are drawn (the areas of the finished sketches while nothing else uses
   * the mouse). Without it every profile shows its flat fill (a command that asks for a profile).
   */
  quiet?: boolean;
}

/** The drag arrow of the extrude command: it starts at `origin`, runs along `direction` and ends `distance` mm from the start. */
export interface ExtrudeHandle {
  /** Where the arrow starts (on the profile), world mm. */
  origin: Vec3;
  /** The axis the arrow runs along (the profile's normal); any length but zero, it is normalised. */
  direction: Vec3;
  /**
   * Signed length in mm: the tip is at origin + direction * distance and the head points away from the origin (so a negative
   * distance draws the arrow on the other side). What the viewport shows is exactly this number; it keeps no value of its own.
   */
  distance: number;
}

/** Temporary content that is not part of the document yet: a rubber-band line, an extrusion preview. */
export interface PreviewData<Id = string> {
  sketches?: readonly SketchData<Id>[];
  bodies?: readonly BodyData<Id>[];
}

// --- analysis displays -------------------------------------------------------------------------------------------

/** How a surface analysis colours the faces it covers: zebra stripes (analysis-math.ts) or a curvature colour scale. */
export type AnalysisLook =
  | { kind: "zebra"; direction: "horizontal" | "vertical" | "diagonal"; /** Degrees between two stripes. */ spacingDeg: number; fixedTo: "environment" | "view" }
  | {
      kind: "curvature";
      /** One value per vertex in the unit of the colour bar (1/mm or 1/mm^2). */
      values: Float32Array;
      /** The two ends of the colour bar: values outside show the colour of the end. */
      range: { lo: number; hi: number };
      /** A sequential scale (the maximum curvature) instead of the diverging one (Gaussian and mean). */
      sequential: boolean;
    }
  | {
      /** Any value per vertex on a colour scale of its own (an angle, a radius, free or covered, the number of a group); analysis-scalar.ts. */
      kind: "scalar";
      values: Float32Array;
      /** The two ends of the scale: values outside show the colour of the end. */
      range: { lo: number; hi: number };
      scale: AnalysisScale;
    }
  | { /** The faces mirror a surrounding (analysis-envmap.ts). */ kind: "environment"; environment: "room" }
  | { /** The place in the series of group colours of the theme (analysis-groups.ts) per vertex, a whole number from 0. */ kind: "groups"; values: Float32Array };

/**
 * The colours of a scalar look. smooth: stops from 0 (the low end) to 1 (the high end), blended between them. bands: equal bands without a blend, from the
 * low end up; n bands with the range -0.5 to n - 0.5 give every whole value 0 to n - 1 its own colour. Keep one object per scale (a constant): its
 * colours are uploaded once per object.
 */
export type AnalysisScale = { kind: "smooth"; stops: readonly { at: number; colour: string }[] } | { kind: "bands"; colours: readonly string[] };

/**
 * The faces of one body that an analysis colours: the engine's analysis mesh (finer than the display mesh), drawn with the colours of
 * the analysis instead of the lit surface. The faces of the body it replaces are not drawn meanwhile (the whole body when replacesFaces is
 * null). Never lit: neither the soft light, nor ambient occlusion, nor reflections, nor the tone curve change what it shows.
 */
export interface AnalysisSurface<Id = string> {
  /** Unique among the surfaces (the entry and the body). */
  key: string;
  bodyId: Id;
  /** Engine face ids of the display mesh (BodyData.faceIds) that this surface replaces; null = every face of the body. */
  replacesFaces: readonly number[] | null;
  /** World mm (float64 far from the origin, render-origin.ts XyzArray). */
  positions: XyzArray;
  normals: Float32Array;
  indices: Uint32Array;
  look: AnalysisLook;
  /** Draw the body's edges over the colours (false: the body shows no edge lines while this surface covers it). */
  showEdges: boolean;
}

/** The lines of one curvature comb: the teeth and (when asked for) the line through their tips, x0 y0 z0 x1 y1 z1 per segment, world mm. */
export interface AnalysisComb<Id = string> {
  key: string;
  /** The body whose edges the comb stands on: a section cuts it with that body. Absent for a comb on a sketch, which no section cuts. */
  bodyId?: Id;
  /** The sketch whose curves the comb stands on: it lies where the sketch does. */
  sketchId?: string;
  teeth: XyzArray;
  envelope: XyzArray | null;
}

/** Lines on the faces of a body in one of the looks of their kind (analysis-lines.ts), x0 y0 z0 x1 y1 z1 per segment, world mm. */
export interface AnalysisLines<Id = string> {
  key: string;
  bodyId: Id;
  /** The two families of isocurves have a colour each. */
  look: "isocurveU" | "isocurveV";
  segments: XyzArray;
}

/** A mark at a point that keeps its size on the screen (analysis-marker.ts). */
export interface AnalysisMarker<Id = string> {
  key: string;
  /** centerOfMass: of one body; centerOfMassTotal: of all bodies of the entry together; touching: a place where two bodies touch. */
  look: "centerOfMass" | "centerOfMassTotal" | "touching";
  point: Vec3;
  /** The bodies the mark lies on: it goes with them where a section hides its place. Absent: a section leaves the mark alone (a centre of mass is no place on a body). */
  bodies?: readonly Id[];
  /** The lines of text beside the mark, in the language of the window; empty: none. */
  text: readonly string[];
  /** Drawn larger and over the others: the mark the text belongs to when it is the only one (the centre of one body) or the one that stands out. Absent: no. */
  prominent?: boolean;
}

/** A number on a face, in a disc of the colour of its group (analysis-groups.ts). It keeps its size on the screen and is hidden while the face looks away. */
export interface AnalysisNumber<Id = string> {
  key: string;
  number: number;
  /** The place in the series of group colours of the theme. */
  colour: number;
  point: Vec3;
  /** Unit vector out of the face. */
  normal: Vec3;
  /** The body the face belongs to: the number goes with it where a section hides its place. */
  bodyId?: Id;
  /** Other places on the same group of faces, for a camera that does not see the first one (a ball has a side for every camera). */
  others?: readonly NumberPlace[];
  /**
   * Triangles of the group: where a section hides every place, the number stands on what the plane leaves of them. Asked for only then, in every frame, so the
   * answer is to be kept.
   */
  triangles?: () => readonly Triangle[];
}

/** The corners of a triangle (world mm). */
export type Triangle = readonly [Vec3, Vec3, Vec3];

/** A place on a face a number can stand at. */
export interface NumberPlace {
  readonly point: Vec3;
  /** Unit vector out of the face. */
  readonly normal: Vec3;
}

/** The space two bodies share, drawn as a body of its own that shows through them (analysis-interference.ts). */
export interface AnalysisVolume<Id = string> {
  key: string;
  /** The ids of the two bodies. */
  bodies: readonly [Id, Id];
  /** World mm (float64 far from the origin, render-origin.ts XyzArray). */
  positions: XyzArray;
  normals: Float32Array;
  indices: Uint32Array;
  /** The pair that is chosen in the list stands out. */
  emphasized: boolean;
}

export type { SectionHandle, SectionSide } from "./section-handle.ts";

/** The plane the view is cut at (section-clip.ts) and the closed cut (section-cap.ts). The side the normal points to is hidden. */
export interface AnalysisSection<Id = string> {
  key: string;
  /** The ids of the bodies that are cut, the ones a dialog shows a preview of included. */
  bodies: readonly Id[];
  /** Given when a body the document does not have yet (a dialog is about to add it) is cut too: the ids of the bodies of the document that are left alone. */
  leaves?: readonly Id[];
  point: Vec3;
  /** Unit vector. */
  normal: Vec3;
  showCap: boolean;
}

/**
 * A guide that keeps its size on the screen and is drawn over everything (analysis-guides.ts): an arrow along a direction (the pull direction of a draft
 * analysis), or a ring round a point (the place of the smallest radius).
 */
export type AnalysisGuide<Id = string> = { key: string; look: "arrow"; point: GuideVec; direction: GuideVec; /** A body in whose coordinates the arrow is given; it is shown at every place of it. */ bodyId?: Id } | { key: string; look: "ring"; point: GuideVec; /** The body the ring marks a place on: it goes with it where a section hides that place. */ bodyId?: Id };

/** A point or direction of a guide, as the viewport's triple or as the x, y, z of the document and model (both are read). */
export type GuideVec = Vec3 | { readonly x: number; readonly y: number; readonly z: number };

/** What the analysis entries draw. A list that is absent is empty. */
export interface AnalysisContent<Id = string> {
  surfaces: readonly AnalysisSurface<Id>[];
  combs: readonly AnalysisComb<Id>[];
  lines?: readonly AnalysisLines<Id>[];
  markers?: readonly AnalysisMarker<Id>[];
  volumes?: readonly AnalysisVolume<Id>[];
  /** At most one: the document shows one cut at a time. */
  sections?: readonly AnalysisSection<Id>[];
  guides?: readonly AnalysisGuide<Id>[];
  /** The ones named first are kept where several would cover each other. */
  numbers?: readonly AnalysisNumber<Id>[];
}

// --- picking ----------------------------------------------------------------------------------------------------

export interface PickResult<Id = string> {
  ref: EntityRef<Id>;
  /** The picked point in the world (mm): on the surface, on the edge or line, on the plane. */
  point: Vec3;
  /** Distance of the point in front of the camera, mm. */
  depth: number;
  /** For lines: how many CSS pixels the pointer is away from the line (0 for faces and planes). */
  distancePx: number;
}

/** The body surface under a pointer, whatever the selection filters are: where it is, which way it faces the viewer, and which body and face it is. */
export interface SurfaceHit<Id = string> {
  point: Vec3;
  /** Unit normal at the point, turned to the side the viewer looks at (the smooth normal of a curved face). */
  normal: Vec3;
  bodyId: Id;
  faceId: number;
}

/** A point on a plane: in the world and in the plane's own 2D coordinates. */
export interface PlanePoint {
  point: Vec3;
  u: number;
  v: number;
}

// --- the viewport -----------------------------------------------------------------------------------------------

/**
 * How bodies are drawn: the six display styles of the quick options. "Visible" edges are the
 * ones no face of a body hides; "hidden" edges are drawn dashed in the hiddenEdge line style.
 */
export type DisplayStyle =
  /** Faces only, no edges. */
  | "shaded"
  /** Faces, visible edges and hidden edges. */
  | "shadedHidden"
  /** Faces and visible edges (the start value). */
  | "shadedEdges"
  /** No faces; every edge drawn solid, the bodies are see-through. */
  | "wireframe"
  /** No faces; visible edges solid, hidden edges in the hiddenEdge style. */
  | "wireframeHidden"
  /** No faces; only the visible edges (hidden lines removed). */
  | "wireframeVisible";
/** In the order the display-style menu lists them. */
export const displayStyles: readonly DisplayStyle[] = ["shaded", "shadedHidden", "shadedEdges", "wireframe", "wireframeHidden", "wireframeVisible"];

/** Perspective or orthographic, and the two orbit modes (declared with the camera math in camera.ts). */
export type { OrbitMode, Projection };

export const orbitPivotModes = ["auto", "pointer", "target"] as const;
/** What an orbit turns around: "auto": the middle of the content while all of it is in sight, else the spot under the pointer; "pointer": always that spot; "target": the view centre. */
export type OrbitPivotMode = (typeof orbitPivotModes)[number];

/**
 * A camera as plain world data, independent of how the viewport parametrises it internally: what a saved view (camera slot,
 * named view) stores in the document.
 */
export interface CameraPose {
  target: Vec3;
  /**
   * Where the eye is. In perspective the real eye; in orthographic the point at the camera's zoom distance on the viewing axis
   * (only its direction from the target matters there: the rays are parallel).
   */
  eye: Vec3;
  /** Unit vector pointing up on the screen; perpendicular to eye - target. Tilted when the view was rolled (free orbit). */
  up: Vec3;
  projection: Projection;
  /**
   * Visible height of the orthographic view in mm: a state value of the camera that only zooming (and fitting) changes; orbit
   * and pan never recompute it. When the projection switches from perspective it is taken once from the camera's own eye-target
   * distance (2 * distance * tan(fovY / 2)), never from a distance measured to the scene's geometry (no ray, no depth buffer, no bounds distance). Kept for a perspective pose too, so recalling it and switching gives the same
   * size.
   */
  orthoHeight: number;
}

/** What happened to the graphics device (WebGPU) or context (WebGL 2) of the view. */
export type GraphicsEvent =
  /** The device or context is gone; the view is recreating its renderer (nothing is drawn meanwhile). */
  | { state: "lost"; api: string; message: string; reason: string | null }
  /** A new renderer runs and has everything again: content, camera, selection and display state. */
  | { state: "restored"; backend: BackendInfo }
  /** The view could not be brought back (HC-VIEW-003). `error` is what failed; the loss itself is in `api`, `message`, `reason`. */
  | { state: "failed"; error: Error; api: string; message: string; reason: string | null };

export type RendererRequest = "auto" | "webgl2";

/** The size of a view that draws single pictures: the lens and the widths of lines go by width and height, the picture has pixelRatio times as many pixels. */
export interface PictureSize {
  width: number;
  height: number;
  pixelRatio: number;
}

export interface BackendInfo {
  /** The backend that really draws. */
  backend: "WebGPU" | "WebGL2";
  requested: RendererRequest;
  /** True when WebGPU was possible but the view is on WebGL2 because it was asked for. */
  forcedWebGL2: boolean;
  /** MSAA samples of the output (4 in the product). */
  msaaSamples: number;
  /** Adapter of the WebGPU backend, when it is the active one. */
  adapter: string | null;
  /** WebGL renderer string, when WebGL2 is the active backend. */
  webglRenderer: string | null;
  /** True when the depth buffer is reversed float (WebGPU always; WebGL 2 with EXT_clip_control), see depth.ts. */
  reversedDepth: boolean;
  initMs: number;
  /** True when GPU timestamps are recorded (ViewportOptions.gpuTiming asked for them and the device can). */
  gpuTiming?: boolean;
}

export interface ViewportOptions {
  style: ViewportStyle;
  renderer?: RendererRequest;
  navigationPreset?: NavigationPreset;
  wheelZoomDirection?: WheelZoomDirection;
  /** "auto" follows the operating system's reduced-motion setting; true = view changes are instant. */
  reducedMotion?: boolean | "auto";
  /** Start projection (later the settings dialog's start value); default "perspective". */
  projection?: Projection;
  /** Start orbit mode; default "turntable". */
  orbitMode?: OrbitMode;
  /** Start display style (later the settings dialog's start value); default "shadedEdges". */
  displayStyle?: DisplayStyle;
  /** What an orbit turns around; default "auto". Where its point cannot be told (nothing under the pointer) it is the view target. */
  orbitPivotMode?: OrbitPivotMode;
  /** Start graphics options (graphics.ts); missing values are those of BASE_GRAPHICS (everything off, the look before the graphics options existed). */
  graphics?: Partial<GraphicsOptions>;
  /**
   * Dev channel only: offers `debugLoseGraphics` on the viewport object for the end-to-end tests (it destroys the GPU device or
   * loses the WebGL context on purpose). ViewportView sets it from the build channel; never in a public build.
   */
  testHooks?: boolean;
  /**
   * The view is never shown: it draws single pictures of this size when it is asked for one (PictureViewport), in CSS pixels times the pixel ratio. Nothing of it
   * follows the window, the monitor, or the rhythm of the screen (which stops while the window is minimized), and a graphics device that is lost is not brought back.
   */
  picture?: PictureSize;
  /**
   * Performance tests only (the long test of the view, `viewport-perf.spec.ts`): the renderer records GPU timestamps of every render pass
   * (three.js `trackTimestamp`; WebGPU feature "timestamp-query", WebGL 2 extension EXT_disjoint_timer_query_webgl2). Costs a little GPU
   * time per pass, so the program never sets it. BackendInfo.gpuTiming says whether the device really records them.
   */
  gpuTiming?: boolean;
}

/** The part of the origin the pointer is on: one of the planes, or one of the axes. */
export type OriginHover = { kind: "plane"; plane: PlaneId } | { kind: "axis"; axis: "x" | "y" | "z" };

/** What the view draws of the origin right now (Viewport.originInfo). */
export interface OriginInfo {
  /** The edge of an origin plane in mm at this zoom. */
  edge: number;
  planes: Record<PlaneId, boolean>;
  axes: [boolean, boolean, boolean];
  point: boolean;
  /** A sketch plane is being chosen. */
  choice: boolean;
  hover: OriginHover | null;
}

/** Which origin planes and axes are shown (the eyes of the browser tree); a missing entry means shown. */
export interface OriginParts {
  planes?: Partial<Record<PlaneId, boolean>>;
  axes?: Partial<Record<"x" | "y" | "z", boolean>>;
}

/**
 * One step of a drag with the left button that selects a region (Viewport.setRegionInput): the press, the moves, the release (or the end
 * by Esc or a lost pointer: "cancel"). Positions are CSS pixels inside the canvas. The host draws the frame and makes the region.
 */
export interface RegionDragEvent {
  phase: "start" | "move" | "end" | "cancel";
  start: Vec2;
  point: Vec2;
  modifiers: Modifiers;
  /** "touch", "pen" or "mouse": a finger paints as thick as a mouse brush, the host may widen it. */
  pointerType: string;
}

/** The hits under the pointer while "Durch auswählen" is on: which one is shown, how many there are, and where (CSS px inside the canvas). */
export interface HitStackInfo<Id = string> {
  index: number;
  count: number;
  entry: HitEntry<Id>;
  x: number;
  y: number;
}

export interface ViewportEvents<Id = string> {
  /** The thing under the pointer changed (null = nothing). */
  hover: (pick: PickResult<Id> | null) => void;
  /** A left click without dragging; the pick is null when it hit nothing. */
  pick: (pick: PickResult<Id> | null, modifiers: Modifiers) => void;
  /**
   * The context menu was asked for in the view (right button): the thing a click would pick at that place (null = nothing) and the place in
   * window coordinates (clientX, clientY). The view itself shows no menu; the host decides what it offers.
   */
  contextMenu: (pick: PickResult<Id> | null, at: { x: number; y: number }) => void;
  /** The camera changed (also during a transition). */
  view: (view: ViewState) => void;
  /**
   * The origin plane or axis the pointer is on changed (null = none). A plane counts where it would be picked (a body, a profile or a
   * sketch line in front wins), an axis where it is drawn thicker; the host names it in its own tooltip.
   */
  originHover: (hover: OriginHover | null) => void;
  /**
   * The user drags the extrude arrow. `distance` is the new signed length in mm (the value the handle had when the drag started
   * plus the pointer's travel along the arrow's axis). "start" and "end" carry the value at that moment; "move" fires at most once
   * per frame and only when the value changed. While the drag runs the arrow already shows the new value; the host stays
   * the truth: whatever it passes to setExtrudeHandle afterwards replaces it. The camera never orbits during such a drag.
   */
  extrudeHandle: (distance: number, phase: "start" | "move" | "end") => void;
  /**
   * The user drags one of the two arrows of the section (setSectionHandle): `offset` is the new distance from the plane's own place along its normal, mm, and `side`
   * the arrow that is dragged (the solid one towards the shown side or the hollow one towards the hidden side). The phases are those of `extrudeHandle`; "cancel" (Esc or
   * the right button during the drag) means the host puts the value back, it carries the value from before.
   */
  sectionHandle: (offset: number, phase: "start" | "move" | "end" | "cancel", side: SectionSide) => void;
  /** The pointer is on an arrow of the section's plane (or leaves it: null). It stays on it while that arrow is dragged. */
  sectionArrow: (side: SectionSide | null) => void;
  /**
   * The arrows and rings of the move command (setMoveHandles): what the pointer is on ("hover"), and a drag of an arrow or a ring ("start", "move" at most
   * once per frame and only when the value changed, "end"). A change carries total values (the offset of the pivot, the angle since the drag started). While
   * the drag runs the handles already show it; the host stays the truth: whatever it passes to setMoveHandles afterwards replaces it. "cancel" (Esc or the
   * right button during a drag) means the host puts the value back to what it was at "start". The camera never orbits during such a drag.
   */
  moveHandles: (event: MoveHandleEvent) => void;
  /** The graphics device was lost, and then either restored or not (see GraphicsEvent). */
  graphics: (event: GraphicsEvent) => void;
  /** A drag that selects a region (only while setRegionInput is on); a drag never ends in a pick. */
  regionDrag: (event: RegionDragEvent) => void;
  /** The hit shown under the pointer while "Durch auswählen" is on (null = none: the pointer is on nothing, left the view, or the option is off). */
  hits: (info: HitStackInfo<Id> | null) => void;
}

export interface FrameStats {
  /** Number of frames measured. */
  frames: number;
  /** Frame-to-frame time in ms while frames were requested back to back. */
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  /** Mean CPU time of one render call (recording and submitting), ms. */
  meanCpuMs: number;
  /** Worst CPU time of one frame's draw (grid update and render call), ms. */
  maxCpuMs: number;
}

export interface Viewport<Id = string> {
  readonly backend: BackendInfo;
  readonly canvas: HTMLCanvasElement;
  /** Number of frames drawn since creation (stays constant while nothing changes: rendering is on demand). */
  readonly renderCount: number;

  setStyle(style: ViewportStyle): void;
  setNavigationPreset(preset: NavigationPreset): void;
  /** Which way the mouse wheel zooms (a pinch is not affected). */
  setWheelZoomDirection(direction: WheelZoomDirection): void;
  setReducedMotion(mode: boolean | "auto"): void;

  // content
  setBodies(bodies: readonly BodyData<Id>[]): void;
  /**
   * Bodies drawn somewhere else for the moment, by body id: where a part is while it is dragged. Nothing is uploaded and nothing of the content changes; picking, the
   * section, outlines, the selection and the shadow follow. A body that is not in the map lies where its BodyData says. Null puts everything back; setBodies
   * does so too, so a host that stores the new place and gives the bodies again needs no call of its own. Cheap enough to be called for every frame.
   */
  setLivePlacements(placements: ReadonlyMap<Id, Placement> | null): void;
  /**
   * Bodies drawn fainter for the moment, by body id: 1 is as it is, 0 is gone. A body that is not in the map is drawn as it is, null brings all of them back, and
   * setBodies does so too. The share multiplies the opacity the body has itself and holds for its lines as well; a body that is gone draws nothing, throws no
   * shadow and is not picked. Nothing is uploaded and nothing of the content changes. Cheap enough to be called for every frame, with every body in the map.
   */
  setLiveFades(fades: ReadonlyMap<Id, number> | null): void;
  setSketches(sketches: readonly SketchData<Id>[]): void;
  /**
   * The preview of a command: bodies drawn translucent in the preview style (never pickable, never hiding what is picked
   * behind them), sketches as rubber bands. Replacing it frees the previous preview's GPU memory; it can be called at typing speed.
   */
  setPreview(preview: PreviewData<Id> | null): void;
  /**
   * Off by default (see setPreview: a preview is never pickable). On: the bodies of the preview can be hovered and picked, and highlighted, like the
   * committed ones (a preview body stands in the place of the committed body with its id), for a dialog whose preview holds what the user clicks (the copies of a
   * pattern, or the rest of the body further edges and faces are chosen on). The host that turns it on turns it off again when its command ends.
   */
  setPreviewPickable(on: boolean): void;
  /**
   * The preview bodies with these ids are drawn as an outline only: no faces, the edges in the finer dash of the preview colour (style.preview.outlineEdge).
   * What the command shows as "not there, but could be" (a copy left out of a pattern). An empty list draws every preview body as usual.
   */
  setPreviewOutline(ids: readonly Id[]): void;
  /**
   * The host widens what a hover marks: it is asked for the other things that go with the hovered one (the other faces of the copy a face belongs to) and
   * they are marked in the hover look with it. The hover event and the picks are unchanged. Null = no widening.
   */
  setHoverExpander(expand: ((ref: EntityRef<Id>) => readonly EntityRef<Id>[]) | null): void;
  /**
   * The closed regions that can be picked as a profile (null or empty = none). Drawn as flat fills on their sketch planes
   * and pickable while "profile" is an allowed pick kind (setPickKinds). Hover and selection use the existing hover and selection
   * API with `{ kind: "profile", sketchId, regionId }`; a profile that is not in the list any more drops out of the selection.
   * Without a restriction of the pick kinds (selecting at rest) they are pickable while the selection filter takes sketches; a
   * right-click never names a profile (its menu is about the body under it).
   */
  setProfiles(profiles: readonly ProfileData<Id>[] | null, options?: ProfileOptions): void;
  /**
   * The analysis displays: coloured surfaces (zebra, curvature map) and comb lines. Replaces the previous content (null or empty = none).
   * A surface is drawn only while the display style shades the faces (a wireframe has no faces to colour); comb lines are always drawn.
   */
  setAnalysis(content: AnalysisContent<Id> | null): void;
  /** The drag arrow of the extrude command (null = none). Emits the `extrudeHandle` event while the user drags it. */
  setExtrudeHandle(handle: ExtrudeHandle | null): void;
  /** The frame of the section's plane and the arrow that moves it (null = none). Emits the `sectionHandle` event while the user drags it. */
  setSectionHandle(handle: SectionHandle | null): void;
  /** Where the view with the frame and the arrow lies on the page (client px; of several views the active one). Null: the section is turned off in it. */
  sectionBox(): DOMRect | null;
  /**
   * The arrows and rings of the move command (null = none): three arrows with open heads along the world axes at the pivot `start + offset`, the three rings
   * once the pivot is touched, a ghost of the start and a dimension line while the bodies are moved (see move-handles.ts). Emits the `moveHandles` event.
   */
  setMoveHandles(data: MoveHandlesData | null): void;
  /**
   * The marking of a copy that was just pasted (null = none): the target surface tinted in the size of the copy's base, a dashed plane in free space and a
   * small cross at the anchor (paste-target.ts). Drawn only; nothing is picked or dragged.
   */
  setPasteTarget(data: PasteTargetData | null): void;
  /**
   * Straight dashed guide lines in space (null or empty = none): six numbers for each, its two ends. Bodies in front hide them; nothing is picked. Cheap enough
   * to be called for every frame.
   */
  setGuideLines(segments: Float64Array | null): void;
  setGridVisible(visible: boolean): void;
  /** Light, background and lens of a picture instead of the theme's (null: the theme's). The camera keeps what it looks at in its size. */
  setPictureLook(look: PictureLook | null): void;
  /** The lamps of the user that light the bodies (view-lights.ts, litView), in the coordinates of the view; at most MAX_VIEW_LIGHTS. Cheap enough to be called for every frame. */
  setLights(lights: readonly ViewLight[]): void;
  /**
   * The eye of the node "Ursprung": its point, its planes and its axes are drawn or not (the grid stays). Planes and axes show only while
   * their own eye (setOriginParts) is on as well. No sketch plane is shown while a sketch is open: the origin is not drawn there.
   */
  setOriginVisible(visible: boolean): void;
  /** The eyes of the single planes and axes (a missing one is on). They matter only while the origin itself is shown. */
  setOriginParts(parts: OriginParts): void;
  /**
   * A sketch plane is being chosen: the three planes are drawn stronger and also while the origin or a plane is hidden (hidden parts
   * come back for the choice and go again after it). Picking stays with setPickKinds; the planes can be hovered and picked while shown.
   */
  setPlaneChoice(on: boolean): void;
  /** What of the origin is drawn right now and how big the planes are (mm): for the host's tests and checks, not for drawing. */
  originInfo(): OriginInfo;
  /**
   * The opacity of one body, 0..1 (1 = opaque); nothing is uploaded again. Translucent bodies are drawn back to front from the eye
   * (graphics.ts, translucentOrder), their own visible edges stay crisp in front of their faces, and what lies behind them is seen
   * through them, tinted. Unknown ids are ignored. setBodies starts every body with its BodyData.opacity.
   */
  setBodyOpacity(bodyId: Id, opacity: number): void;
  /** The opacity of a body (null for an unknown id). */
  getBodyOpacity(bodyId: Id): number | null;
  /**
   * The bodies and finished sketches that are drawn pale (pale.ts): those of the components that are not being worked in. Drawing only: picking, the
   * section and every stored value stay as they are, nothing is uploaded again. Unknown ids are kept for content that comes later.
   */
  setPale(pale: PaleContent<Id>): void;
  /**
   * The appearance of the bodies by body id: a body in the map is drawn with its look (colour, metalness, roughness; its own on every face and other
   * looks on single faces), a body that is not in the map follows the theme's colour. The map replaces the one before and is kept, so a body that is
   * made later starts with its look. Display only: nothing is uploaded again, and what lies over a look (a preview, an analysis colour, hovering and
   * selecting, translucency) keeps lying over it.
   */
  setBodyLooks(looks: ReadonlyMap<Id, BodyViewLook>): void;
  /** Where the pictures the looks name come from. Without it, and until a picture is there, a surface shows its plain values. */
  setSurfacePictures(source: SurfacePixelSource | null): void;
  /** The look a body is drawn with now (null: the theme's colour, or an unknown id). */
  getBodyLook(bodyId: Id): BodyViewLook | null;
  /**
   * Graphics options: tone curve of lit bodies, environment light, ground shadow, shadow map size, render resolution. Missing
   * values keep their current setting. Meant for the "Grafik" tab of the settings dialog only, never for controls in the view.
   */
  setGraphics(options: Partial<GraphicsOptions>): void;
  getGraphics(): GraphicsOptions;
  /** How bodies are drawn (faces, visible and hidden edges); the start value is "shadedEdges". */
  setDisplayStyle(style: DisplayStyle): void;
  getDisplayStyle(): DisplayStyle;
  /**
   * The see-through look (display-style.ts, SEE_THROUGH_LOOK) while the right Alt key is held: every body strongly translucent (75 %, or
   * its own transparency when that is higher), visible edges solid, hidden edges dashed, outlines shown. Display only: it changes no
   * document, no setting, no body opacity and nothing picking sees; switching it uploads nothing. Ground shadow, ambient occlusion and
   * reflections rest while it holds. The look of the display style comes back exactly when it ends.
   */
  setSeeThrough(on: boolean): void;
  getSeeThrough(): boolean;
  /**
   * The construction planes, axes and points that can be picked (null or empty = none). The host registers what its construction steps made, each
   * named by its step id; a hit is `{ kind: "construction", stepId }`. The filter "Skizze, Konstruktion" lets them through. The view makes them
   * pickable and draws them (construction.ts, three-construction.ts): `frame.origin` and the half sizes of a plane are the drawn rectangle, `from` and `to` of an axis its drawn ends. While a host restricts the pick kinds (a dialog) and allows "construction", the origin axes can be picked too, as `{ kind: "construction", stepId: "origin:x" }` (originAxisOfRef turns it into the document's reference). An item that is not registered any more drops out of the selection.
   */
  setConstructionPickables(items: readonly ConstructionPickable<Id>[] | null): void;
  /**
   * The crossings of the construction dialog "Schnittpunkt k von n" (null = none): the chosen one is highlighted in the selection colour with its number, the
   * others lie quietly beside it (crossing-marks.ts). The engine reports only how many crossings there are, so a host can name the chosen one (the point of the
   * preview step) and leaves `others` empty until the positions exist. Display only: nothing here can be picked.
   */
  setCrossingMarks(marks: CrossingMarks | null): void;
  /**
   * The cosmetic threads to draw (null or empty = none), each where the engine reported it (StepStatus.threads, with the id of the step): in
   * fine lines in the theme's muted colour, by the drawing standard (thread-cosmetic.ts). They are drawn only; they cannot be picked.
   */
  setCosmeticThreads(items: readonly CosmeticThread<Id>[] | null): void;
  /** Which kinds of things picking may return (null = all). */
  setPickKinds(kinds: readonly PickKind[] | null): void;
  /**
   * Narrows what can be hovered and picked to the things the host takes (null = everything the kinds and filters allow): while a step is made, only what lies in
   * the same space as the step. What is left out is drawn as before and still hides what is behind it.
   */
  setPickScope(takes: ((ref: EntityRef<Id>) => boolean) | null): void;
  /**
   * The host names a thing itself that a click in the view could have named too (a row of the browser tree for a plane): while a command restricts the
   * picks and takes this kind, the listeners of "pick" get it like a click on it, whether it is drawn or not. False (nothing happens) at rest and for any
   * other kind.
   */
  offerPick(ref: EntityRef<Id>): boolean;
  /**
   * The selection filters (Körper, Fläche, Kante, Ecke, Komponente, Skizze): what a click, the hover and a region may return while no
   * setPickKinds restriction is set. A surface hit turns into the most specific enabled kind (face, body, component). Origin planes
   * are no part of the filters. Default: everything on.
   */
  setSelectFilter(filter: SelectFilter): void;
  getSelectFilter(): SelectFilter;
  /**
   * "Durch auswählen": the hover and the click go through the hits under the pointer in the order of their distance from the camera, the
   * nearest first (never a transparency threshold); Alt + wheel or cycleHit show the next one; a region also takes what is hidden.
   */
  setSelectThrough(on: boolean): void;
  getSelectThrough(): boolean;
  /**
   * Whether bodies and faces that are hovered or selected are filled with a tint as well as outlined. Without it only the lines are drawn, so what is chosen
   * keeps its colour and its pattern; what has no line to draw keeps the fill. Previews of steps are always filled. Default: true.
   */
  setMarkFill(on: boolean): void;
  /** Shows the next (delta 1) or the previous (-1) hit of the stack under the pointer; wraps round. Does nothing without a stack. */
  cycleHit(delta: number): void;
  /** The hits under a client point, nearest first, filtered like a click; hidden ones are marked. Independent of setSelectThrough. */
  hitStack(clientX: number, clientY: number): HitEntry<Id>[];
  /** True: a drag with the left button (not Alt) starts a region and emits "regionDrag" instead of doing nothing; a click still picks. */
  setRegionInput(on: boolean): void;
  /** Ends a running region drag without a result (emits "cancel"). */
  cancelRegionDrag(): void;
  /**
   * What the region selects (region-select.ts rules; coordinates CSS px inside the canvas): the refs of the enabled filter kinds in the
   * order components, bodies, faces, edges, sketch lines. Only what is visible, unless `through` (default: setSelectThrough).
   */
  selectRegion(region: Region, options?: { through?: boolean; filter?: SelectFilter }): EntityRef<Id>[];
  /** Bounds of the content: bodies, sketches and preview. */
  contentBounds(): Bounds;

  // camera
  getView(): ViewState;
  setView(view: ViewState, animate?: boolean): void;
  /** The standard view looking from this axis end; a second call from there shows the opposite side. */
  alignToAxis(key: AxisKey, animate?: boolean): void;
  /**
   * Looks at the target from exactly the opposite side (the button "Gegenseite", camera.ts viewFromOppositeSide): the direction is negated
   * about the target, distance, projection and up stay. Chained from the end of a running transition, so a second click returns. Does
   * nothing in a view whose direction is held.
   */
  flipView(animate?: boolean): void;
  /** Where the camera is heading: the end of a running transition, otherwise the current view. */
  getTargetView(): ViewState;
  /** A quarter turn about the vertical axis, chained from the end of a running transition. Does nothing in a free view. */
  turnView(direction: TurnDirection, animate?: boolean): void;
  /** Tips to the neighbouring standard view in that screen direction, chained like turnView. Does nothing in a free view. */
  tipView(direction: TipDirection, animate?: boolean): void;
  showStandardView(name: StandardViewName, animate?: boolean): void;
  /** The start view fitted to everything: the document's own start direction (setStartDirection), else the isometric one (front, right, above). */
  goHome(animate?: boolean): void;
  /** The standard isometric view (front, right, above) fitted to everything, whatever the start view of the document is. */
  goIsometric(animate?: boolean): void;
  /** The start view of the document that goHome returns to (null = the standard isometric one). Moves nothing. */
  setStartDirection(start: StartDirection | null): void;
  /**
   * A document was opened (or a new one started): every free view turns to the start view at once (the document's own direction, else
   * the isometric one) and, as a view the user has not moved yet, keeps fitting the content that arrives. A coupled view keeps its
   * fixed direction and is only fitted again. Call it after setStartDirection of that document.
   */
  showStartView(): void;
  fitAll(animate?: boolean): void;
  /**
   * Shows the whole content in the part of the view a window over it leaves free (the wider strip beside it; `window` in CSS pixels of the page). Nothing
   * moves when the window does not lie over the view or leaves no strip worth using, and a coupled view stays as it is. Returns whether the view moved.
   */
  fitBeside(window: PageRect, animate?: boolean): boolean;
  /** The given view moved and zoomed so that the whole content is shown (an empty scene shows 200 mm around the origin). Moves nothing. */
  fittedView(view: ViewState): ViewState;
  /** Frames the selection; with an empty selection it does nothing and returns false. */
  zoomToSelection(animate?: boolean): boolean;
  /** Frames a whole body, component or sketch of the content (the item selected in the browser tree), like zoomToSelection; false when it has no extent. */
  zoomToTarget(target: FitTarget<Id> | readonly FitTarget<Id>[], animate?: boolean): boolean;
  /** Same effect as a drag of the mouse by these CSS pixels (between beginOrbit and endOrbit: one drag, in steps of 15 degrees while their key is held). */
  orbitBy(dxPx: number, dyPx: number): void;
  panBy(dxPx: number, dyPx: number): void;
  /** factor < 1 zooms in towards the given client point (or the view centre). */
  zoomBy(factor: number, clientX?: number, clientY?: number): void;
  /**
   * A fixed point every orbit turns around (null = none: the orbit pivot mode decides).
   */
  setOrbitPivot(point: Vec3 | null): void;
  setOrbitPivotMode(mode: OrbitPivotMode): void;
  getOrbitPivotMode(): OrbitPivotMode;
  /**
   * For a host that runs its own orbit drag (the orbit mode of the navigation bar): call at the press with its client point, then
   * orbitBy for the moves, then endOrbit. The pivot is chosen once, at the press (without a point: the middle of the content in sight, else the view target), as for the viewport's own drags, and endOrbit makes a view
   * that is almost straight exactly straight like their release.
   */
  beginOrbit(clientX?: number, clientY?: number): void;
  endOrbit(): void;
  /** The view before the last drag, jump or zoom, and the way forward again. False: there is none. */
  previousView(animate?: boolean): boolean;
  nextView(animate?: boolean): boolean;
  /** Perspective or orthographic; the target keeps its size on the screen when it changes (the switch itself is instant). */
  setProjection(projection: Projection, animate?: boolean): void;
  getProjection(): Projection;
  /** Switching to "turntable" levels a rolled view (animated unless reduced motion or animate = false). */
  setOrbitMode(mode: OrbitMode, animate?: boolean): void;
  getOrbitMode(): OrbitMode;
  /** The current camera (or, during a transition, where it is heading) as plain world data. */
  getCameraPose(): CameraPose;
  /** Moves the camera to a saved pose, including its projection; a pose with a tilted up vector is kept as it is in either orbit mode. */
  setCameraPose(pose: CameraPose, animate?: boolean): void;
  /** Resolves when the camera has stopped moving and the frame after the last change has been drawn. */
  whenIdle(): Promise<void>;
  /**
   * The next drawn frame as a PNG whose longer side is at most maxSide pixels (never enlarged), for the thumbnail in a project file.
   * Read inside the frame that draws it, because the drawing buffer is not kept. Null when the canvas cannot be read. It resolves
   * only when a frame is drawn, so a caller that must not wait forever limits the wait itself.
   */
  capture(maxSide: number): Promise<Uint8Array | null>;

  // picking and selection
  /** What a click at the point would pick. `withProfiles` false leaves the closed areas of sketches out (the question of the right button: which body lies there). */
  pick(clientX: number, clientY: number, withProfiles?: boolean): PickResult<Id> | null;
  /** The same without what the host lets be taken (setPickScope): for what only looks at the thing, like a copy of its shape. */
  pickAny(clientX: number, clientY: number): PickResult<Id> | null;
  /** Where the pointer's ray meets a plane (an origin plane or any frame); null when it points away or is parallel. */
  pointOnPlane(clientX: number, clientY: number, plane: PlaneId | PlaneFrame): PlanePoint | null;
  /** The nearest body surface under the pointer (in the pane under it), or null over nothing; independent of the selection filters and the pick kinds. */
  surfaceAt(clientX: number, clientY: number): SurfaceHit<Id> | null;
  worldToClient(p: Vec3): { x: number; y: number; depth: number } | null;
  setSelection(refs: readonly EntityRef<Id>[]): void;
  getSelection(): readonly EntityRef<Id>[];
  setHover(ref: EntityRef<Id> | null): void;
  getHover(): EntityRef<Id> | null;

  on<E extends keyof ViewportEvents<Id>>(event: E, listener: ViewportEvents<Id>[E]): () => void;

  /** The sketch rendering layer: the sketch in edit mode with highlights, dimensions, hover and tool previews. */
  sketchLayer(): SketchLayer;

  requestRender(): void;
  /** What the renderer holds right now: geometries, textures and the bytes of vertex and index buffers (for tests that watch for leaks). */
  resourceStats(): { geometries: number; textures: number; buffers: number; bufferBytes: number };
  frameStats(): FrameStats;
  resetFrameStats(): void;
  /** Takes the canvas off the page and frees every GPU resource, listener and observer. */
  dispose(): void;
}

/** A viewing direction that a view keeps (a coupled standard view of the multi-view): radians, as in ViewState. */
export interface DirectionLock {
  azimuth: number;
  elevation: number;
}

/**
 * One view of the multi-view as view-group.ts drives it: a Viewport on a canvas of its own, plus what the group needs beyond the
 * Viewport interface. The test hooks (restInfo, benchmarkFrames ...) are on the object too, untyped.
 */
/** How the view shows the model for a rendered picture: plain linear colours, so nothing here depends on how a picture is made. */
export interface PictureLook {
  /** Light on a face that looks up, and on one that looks down (irradiance, linear r g b). */
  readonly sky: Rgb;
  readonly skyGround: Rgb;
  /** The strongest lamp: where it stands, seen from the bodies, and its light on a face that looks at it. */
  readonly lamp: { readonly direction: Vec3; readonly light: Rgb };
  /** What a polished surface sees around it, 1 = white. */
  readonly surroundings: number;
  readonly exposure: number;
  /** A body without an appearance of its own: in the picture it does not have the colours of the theme. */
  readonly body: { readonly color: string; readonly roughness: number };
  /** "#rrggbb"; null: the picture has none, the view shows squares in the colours of the theme. */
  readonly background: string | null;
  /** The part of the view the picture takes, in its middle: "show all" brings the bodies into it. */
  readonly frame: { readonly width: number; readonly height: number };
  /** The vertical angle of the view in radians; null: the one it always has. */
  readonly fovY: number | null;
  /** A picture of the surroundings, which then gives all the light instead of sky, lamp and surroundings. */
  readonly photo?: PicturePhoto | undefined;
}

/** A picture all around: twice as wide as high, its middle towards +Y and its right half towards +X of the document. */
export interface PicturePhoto {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and 1 as half numbers, the lowest row first. The same object is the same picture. */
  readonly data: Uint16Array<ArrayBuffer>;
  /** Turned about the vertical, counter-clockwise seen from above (radians). */
  readonly rotation: number;
  readonly strength: number;
  /** Whether it is seen behind the bodies; otherwise it only gives light and `background` says what is seen. */
  readonly shown: boolean;
}
export type Rgb = readonly [number, number, number];

export interface PaneViewport<Id = string> extends Viewport<Id> {
  /**
   * Holds the viewing direction (null releases it): orbiting does nothing (drag, touchpad, orbitBy), every other camera move keeps
   * the direction and the view stays orthographic; pan and zoom work as before. Setting it turns the view at once.
   */
  setDirectionLock(lock: DirectionLock | null): void;
  /**
   * The view works in other coordinates from now on: those it had lie at `at` in the new ones. The camera gets its numbers in them (also the end of a running
   * transition, the views before and the start view), so the picture stays; a held direction stays that of the axes and turns with them. The host gives the
   * content in the new coordinates at once. `sky` is how the document lies in them: the light of the sky keeps coming from where it came.
   */
  changeFrame(at: Placement, sky: Quat): void;
  /** Where the light of the sky comes from: the turn of the document in the coordinates of the view. */
  setSky(turn: Quat): void;
  getDirectionLock(): DirectionLock | null;
  /** Whether this view is cut by the section of the analysis content (at the start it is). Without it the view shows and picks whole bodies. */
  setSectionShown(on: boolean): void;
  getSectionShown(): boolean;
  /** New content fits the view again by itself until the user or the host moves the camera (as at the start). */
  followContent(): void;
  /** The mark and the hint of a running orbit, or null; the same object while nothing about them changes. */
  orbitMark(): OrbitMark | null;
  onOrbitMark(listener: () => void): () => void;
  followsContent(): boolean;
  /**
   * What the labels over this view need (CoordinateSystemLabels, CrossingLabels): where the parts of the coordinate systems and the crossings are on the
   * screen (CSS px inside the view) and in which state. The same object while it looks the same.
   */
  overlayMarks(): OverlayMarks;
  /** Called after a draw in which the marks changed (the camera moved, a hover or selection changed, a system or crossing came or went). Returns the way off. */
  onOverlayMarks(listener: () => void): () => void;
}

/** A view that is never shown and draws single pictures (ViewportOptions.picture). */
export interface PictureViewport<Id = string> extends PaneViewport<Id> {
  /** Resolves when everything the view was given can be drawn (the outlines of large bodies are found aside); rejects when the graphics device is lost before. */
  whenComplete(): Promise<void>;
  /**
   * Draws what the view was given as it looks at rest, with every option of the graphics, and hands over the canvas, which has the picture only during the call of
   * `read`. Resolves when the graphics card has finished it; rejects with a GraphicsLostError when the device was lost, so a picture that is not right never counts.
   */
  drawPicture(read: (canvas: HTMLCanvasElement) => void): Promise<void>;
}

/** The marks of one view that are text or discs over its canvas (see PaneViewport.overlayMarks). */
export interface OverlayMarks {
  systems: readonly SystemMark[];
  crossings: readonly CrossingScreenMark[];
  /** The text cards the view itself draws beside marks at points: tags over the canvas keep off them. */
  cards: readonly ScreenBox[];
}

/** A box on the canvas, CSS px from its top left. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

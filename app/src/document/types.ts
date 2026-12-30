// Types of the stored HalfCube document. They are generated from the protocol source (documentTypes in
// protocol/engine-protocol.json), so the document the UI holds and the one the engine reads are the same type.
export type {
  AccessibilityAnalysis,
  Analysis,
  Appearance,
  SurfaceGlow,
  SurfacePicture,
  SurfaceTexture,
  BodiesTarget,
  Body,
  BodyEdgeRef,
  BodyFacePlaneRef,
  BodyFaceRef,
  BodyVertexRef,
  BoxFeature,
  BodyListTarget,
  CenterOfMassAnalysis,
  CoilFeature,
  CombTarget,
  Component,
  ConstructionAxisFeature,
  ConstructionPlaneFeature,
  ConstructionPlaneRef,
  ConstructionPointFeature,
  CoordinateSystemFeature,
  CoordinateSystemGeomRef,
  CoordinateSystemPlaneRef,
  Curve3dDefinition,
  Curve3dFeature,
  Curve3dGeomRef,
  Curve3dSurfaceRef,
  CurvatureCombAnalysis,
  CurvatureMapAnalysis,
  CurvatureRange,
  CylinderFeature,
  SurfaceTarget,
  ZebraAnalysis,
  Dimension,
  DocumentSettings,
  DraftAnalysis,
  Drawing,
  DrawingAnchor,
  DrawingBalloon,
  DrawingBend,
  DrawingBodyRef,
  DrawingBrokenOut,
  DrawingCallout,
  DrawingCentre,
  DrawingCircle,
  DrawingCoordinates,
  DrawingCut,
  DrawingCutLeg,
  DrawingDimension,
  DrawingDimensionPlace,
  DrawingEdgeLine,
  DrawingExplode,
  DrawingFacing,
  DrawingGeneral,
  DrawingHalf,
  DrawingHold,
  DrawingHoleNumbers,
  DrawingHoleRow,
  DrawingHoleTable,
  DrawingLines,
  DrawingPart,
  DrawingPartSize,
  DrawingPaperSize,
  DrawingPoint,
  DrawingRevision,
  DrawingRevisionMark,
  DrawingScale,
  DrawingSheet,
  DrawingSheetPicture,
  DrawingSheetShape,
  DrawingSheetSketch,
  DrawingShorten,
  DrawingSketchAnchor,
  DrawingSketchPlace,
  DrawingSketchRef,
  DrawingSymbol,
  DrawingTarget,
  DrawingTitle,
  DrawingTolerance,
  DrawingView,
  DrawingViewPoint,
  EmbossFeature,
  EnvironmentMapAnalysis,
  ExtrudeFeature,
  FaceAppearance,
  Feature,
  FreeSectionPlane,
  FileLink,
  GeomRef,
  GeometricConstraint,
  HoleFeature,
  InterferenceAnalysis,
  InterferenceTarget,
  IsocurvesAnalysis,
  LoftFeature,
  MeshFaceGroupsAnalysis,
  MeshImportFeature,
  MeshPlacement,
  Animation,
  AnimationMove,
  MinRadiusAnalysis,
  MirrorFeature,
  OriginPlaneRef,
  Parameter,
  PatternFeature,
  PhysicalMaterial,
  PipeFeature,
  HalfCubeDocument,
  NamedView,
  Joint,
  JointLimit,
  JointLink,
  JointSide,
  Occurrence,
  OccurrencePlace,
  OriginHidden,
  PlaneRef,
  ProfileRef,
  RenderSetup,
  Surroundings,
  Lamp,
  LampEdge,
  LampMark,
  LampSeat,
  LampTarget,
  LightGradient,
  LightGroup,
  LightGroupMember,
  ProjectedArc,
  ProjectedCircle,
  ProjectedGeometry,
  ProjectedLine,
  ProjectedPoint,
  ProjectionSource,
  Quantity,
  RevolveFeature,
  RibFeature,
  Scalar,
  SectionAnalysis,
  SectionPlane,
  SectionTarget,
  SelectionSet,
  SelectionSetMember,
  SketchArc,
  SketchCircle,
  SketchConic,
  SketchConstraint,
  SketchData,
  SketchEllipse,
  SketchEllipseArc,
  SketchForm,
  SketchFeature,
  SketchLine,
  SketchPattern,
  SketchPatternInstance,
  SketchPoint,
  SketchProjection,
  SketchSpline,
  SketchStep,
  SketchText,
  SphereFeature,
  SplineFitPoint,
  SweepFeature,
  TextContour,
  ThickenFeature,
  TimelineGroup,
  ThreadFeature,
  TorusFeature,
  StartView,
  Vec2,
  Vec3,
  ViewPose,
  WebFeature,
} from "../engine/generated/protocol.ts";
// The step types.
export type {
  AlignFeature,
  CadImportFeature,
  ChamferFeature,
  ChamferSet,
  CombineFeature,
  DraftFeature,
  DraftTwoSided,
  FilletFeature,
  FilletSet,
  FilletVariableRadius,
  MoveFeature,
  MoveTransform,
  MoveVector,
  OffsetFaceFeature,
  RemoveFeature,
  ReplaceFaceFeature,
  ScaleFactors,
  ScaleFeature,
  ShellFeature,
  SplitBodyFeature,
  SplitFaceFeature,
  SplitSilhouetteFeature,
  SplitTool,
} from "../engine/generated/protocol.ts";
export { DOCUMENT_FORMAT, DOCUMENT_FORMAT_ANIMATIONS, DOCUMENT_FORMAT_EXPLODE, DOCUMENT_FORMAT_JOINTS, DOCUMENT_FORMAT_LINKS,
  DOCUMENT_FORMAT_RENDER, DOCUMENT_FORMAT_SURFACES, DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_PLAIN } from "../engine/generated/protocol.ts";

import type { Dimension, DocumentSettings, GeometricConstraint, OriginPlaneRef, SketchConstraint } from "../engine/generated/protocol.ts";

export type OriginPlane = OriginPlaneRef["plane"];
export type ConstraintKind = GeometricConstraint["kind"];
/** Unit lengths are shown and typed in (DocumentSettings.lengthUnit); stored lengths stay in mm. */
export type LengthUnit = DocumentSettings["lengthUnit"];
export type DimensionKind = Dimension["kind"];

/** Fixed references of every sketch; they are not stored in the document. */
export const SKETCH_ORIGIN = "@origin";
export const SKETCH_AXIS_U = "@axisU";
export const SKETCH_AXIS_V = "@axisV";
export const isReservedId = (id: string): boolean => id.startsWith("@");

/**
 * Ids of the projected geometry of a sketch on a body face (the edges of the face as fixed geometry, worked out by the engine at
 * every rebuild and never stored): @edge:<edge name> for a line, circle or arc, @vertex:<vertex name> for an end point,
 * @center:<edge name> for the centre of a circle or arc.
 */
export const PROJECTED_EDGE = "@edge:";
export const PROJECTED_VERTEX = "@vertex:";
export const PROJECTED_CENTER = "@center:";
export const isProjectedId = (id: string): boolean => id.startsWith(PROJECTED_EDGE) || id.startsWith(PROJECTED_VERTEX) || id.startsWith(PROJECTED_CENTER);
/** A projected point (an end point or a centre), as opposed to a projected curve. */
export const isProjectedPointId = (id: string): boolean => id.startsWith(PROJECTED_VERTEX) || id.startsWith(PROJECTED_CENTER);

const DIMENSION_KINDS: readonly string[] = ["distance", "distanceX", "distanceY", "angle", "diameter", "radius", "arcLength", "majorRadius", "minorRadius", "offset"] satisfies DimensionKind[];

/**
 * The dimension kinds whose value must be greater than 0: the one place that says so. The sketch editor (typed value), the command path
 * and the formula graph (a parameter or formula that drives such a dimension) all read it. The engine itself refuses an offset <= 0 as a
 * bad document (model/document.cpp readOffset); for the others a value <= 0 has no meaning (a negative radius, a zero-length arc).
 */
export const POSITIVE_DIMENSION_KINDS: readonly DimensionKind[] = ["distance", "diameter", "radius", "arcLength", "majorRadius", "minorRadius", "offset"];
export const isPositiveDimension = (kind: DimensionKind): boolean => POSITIVE_DIMENSION_KINDS.includes(kind);

/** A sketch constraint with a value (dimension) rather than a geometric constraint. */
export const isDimension = (c: SketchConstraint): c is Dimension => DIMENSION_KINDS.includes(c.kind);

/**
 * Kind letters of document ids (one counter nextId for all of them; s = sketch step, q = parameter, v = saved view, a = analysis, g = group of timeline steps, w = selection set, h = component, i = occurrence, j = joint, z = animation, move of an animation, lamp, light group, and drawing with its sheets, views, dimensions, numbers, notes and parts, x = physical material, y = appearance).
 * What came in with an inserted project has a mark of letters between the two (id-number.ts): read the number with idNumber, never by cutting the letter off.
 * Sketch elements: p point, l line, c circle, r arc, e ellipse, u elliptical arc, n spline, o conic, t text, m pattern (Anordnung), k constraint, d dimension.
 */
export type IdKind = "p" | "l" | "c" | "k" | "d" | "f" | "b" | "s" | "q" | "v" | "a" | "r" | "e" | "u" | "n" | "o" | "t" | "m" | "x" | "y" | "g" | "w" | "h" | "i" | "j" | "z";

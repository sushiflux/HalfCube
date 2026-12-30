// What passes between the parts of a drawing: what a sheet is made from (SheetInput), and the finished sheet as a list of marks on paper (SheetScene). The screen and
// the PDF read the same scene, so they never show different things; neither measures, places or words anything itself.
//
// A scene is in mm of paper, x to the right and y down, from the upper left corner. It holds exact curves, not points along them.
import type { Drawing, DrawingBodyRef, DrawingDimension, DrawingScale, DrawingSheet, DrawingSketchRef, DrawingTitle, DrawingView, Feature, SketchData, SurfacePicture, Vec3 } from "../document/types.ts";
import type { ProjectionMethod } from "../document/drawings.ts";
import type { DrawingAnchorResult, DrawingFactsResult, DrawingShape, DrawingSpot, OccurrencePlace } from "../engine/generated/protocol.ts";
import type { BalloonState, Unnumbered } from "./balloons.ts";
import type { CentreRefusal, CentreState } from "./by-hand/centre-lines.ts";
import type { PlacedSymbol } from "./symbols/sheet.ts";
import type { CalloutState } from "./callouts.ts";
import type { ChamferFace, ChamferLoss } from "./chamfer.ts";
import type { FlatCurve, FlatPoint, SectionLines, ViewLines } from "./curves.ts";
import type { ListWords } from "./cut-list.ts";
import type { GuidePiece, GuideWay } from "./exploded.ts";
import type { HoleHint, HoleWords } from "./hole-text.ts";
import type { SheetMass } from "./mass.ts";
import type { ListRow } from "./parts.ts";
import type { HoldState } from "./section.ts";
import type { SheetThread, ThreadProblem } from "./threads.ts";
import type { StampWords } from "./title.ts";
import type { DimensionFormat, ToleranceHint } from "./tolerance.ts";
import type { ViewBasis, ViewPoint } from "./viewspace.ts";

export type { FlatCurve, FlatPoint, LineClass, SplineCurve, ViewLine, ViewLines } from "./curves.ts";

// ------------------------------------------------------------------------------------------------ what a sheet is made from

/**
 * A body as the drawing shows it: `entry` of every answer is the index in this list. `path`: the way to it from the space of the drawing (DrawingBodyRef.path), empty for
 * one that lies in that space itself.
 */
export interface ShownBody {
  readonly body: string;
  readonly path: readonly string[];
  /** The name the user sees. */
  readonly name: string;
}

/** The names of the lines of a view that show a reference. Any of `own` does; one of `beside`, of the faces next to it, only where it runs through its place. */
export interface AnchorLines {
  readonly own: ReadonlySet<string>;
  readonly beside?: ReadonlySet<string>;
}

/** What the engine said to the anchor of a dimension: `a`, `b`, or one of `more`. */
export interface AnchorAnswers {
  readonly a: DrawingAnchorResult;
  readonly b?: DrawingAnchorResult;
  readonly more?: readonly DrawingAnchorResult[];
  /** Where in the view the line of a thickness, or of a radius or diameter seen from the side, ends on its face (face-spot.ts). Absent: at the point of the shape. */
  readonly spot?: ViewPoint;
  /** Of a chamfer: the faces of its body, where they lie in the drawing. */
  readonly faces?: readonly ChamferFace[];
  /** Of a chamfer: the faces of the other ones of its step that are the same size (chamfer-count.ts). */
  readonly alike?: readonly string[];
  /** In a view that is cut open: the lines that show `a` and `b`, in this order (seen-anchors.ts). Absent: elsewhere. */
  readonly lines?: readonly (AnchorLines | undefined)[];
}

/** How the face an auxiliary view looks at was found: `shape` is where it lies. The view itself already looks where that face looks (followFacing). */
export interface FacingAnswer {
  readonly state: HoldState;
  readonly shape?: DrawingShape;
}

/** The parts of an exploded view. `moved`: at least one of them is drawn away from its place. */
export interface ExplodedAnswer {
  readonly moved: boolean;
  readonly ways: readonly GuideWay[];
  /** What is seen of the ways; empty while the view shows none. */
  readonly pieces: readonly GuidePiece[];
}

/** What the engine said to the anchors of a table of holes, in the order of anchorsOfHoleTable. */
export interface HoleTableAnswers {
  readonly originX: DrawingAnchorResult;
  readonly originY?: DrawingAnchorResult;
  readonly holes: readonly DrawingAnchorResult[];
  /** In a view that is cut open: the lines that show each of them, in the same order (seen-anchors.ts). */
  readonly lines?: readonly (AnchorLines | undefined)[];
}

/**
 * How the two parts of a section with a bend lie beside each other. The lines and faces of both are in the picture of the first one already; what is measured behind the
 * bend (DrawingDimension.arm) is measured in `second` and moved along `axis` by `move`.
 */
export interface BentJoin {
  /** How the part behind the bend is seen: the first one turned about the sight of the view the line lies on. */
  readonly second: ViewBasis;
  /** The direction of the picture both parts run along; the bend is the straight line across it at `border`, in mm of the model. */
  readonly axis: "x" | "y";
  readonly border: number;
  /** On which side of the border the first part lies. */
  readonly first: "below" | "above";
  readonly move: number;
}

// ---- a filled view

/** The triangles of a body, as the 3D view and render.mesh have them: points counted from `origin`, normals out of the material. */
export interface ShadeMesh {
  readonly origin: Vec3;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
  /** By triangle, the place of its face in the list of faces. */
  readonly triangleFace: Uint32Array;
}

export interface ShadeBody {
  readonly mesh: ShadeMesh;
  /** Where it is drawn, moved apart too. Absent: where it was built. */
  readonly place?: OccurrencePlace;
  /** #rrggbb */
  readonly color: string;
  /** Those of faces with a colour of their own, by the place of the face. */
  readonly faceColors?: ReadonlyMap<number, string>;
}

/** What a filling is calculated from: the same bodies, places and direction as the lines of the view. The same request gives the same bytes. */
export interface ShadeRequest {
  readonly key: string;
  readonly basis: ViewBasis;
  /** The outline of the view, in mm of the model. */
  readonly box: { readonly minU: number; readonly maxU: number; readonly minV: number; readonly maxV: number };
  readonly columns: number;
  readonly rows: number;
  /** In the order of the shown bodies: of two at the same depth the first one wins. */
  readonly bodies: readonly ShadeBody[];
}

export interface ShadePicture {
  readonly key: string;
  readonly columns: number;
  readonly rows: number;
  /** Red, green and blue of every point, from the upper left. White (255, 255, 255) is where nothing lies; no face is ever quite white. */
  readonly rgb: Uint8Array;
}

/** `none`: the view has its lines alone, and a warning says why. */
export type ShadeAnswer =
  | { readonly state: "pending" }
  | { readonly state: "ok"; readonly key: string; readonly columns: number; readonly rows: number }
  | { readonly state: "none"; readonly reason: "tooMany" | "tooLong" | "failed" };

/** Why a view cannot carry a sketch: lengths in it are not those of the part, or not everywhere. */
export type NoSketchReason = "pictorial" | "exploded" | "shortened" | "bent";

/**
 * A sketch on a view, on the part as it is. ok: it was solved with its edges and corners where they are, and holds. lost: one of them is gone, was cut into pieces or is of another form.
 * unknown: the body of one was not built. unsolved: all are there, and the sketch cannot hold on to them where they are now.
 */
export interface SketchAnswer {
  readonly state: "ok" | "lost" | "unknown" | "unsolved";
  /** ok: solved for where the edges are now, and the stored one itself when that moves nothing. Else as it is stored. */
  readonly sketch: SketchData;
  /** Each where it is now; one in `gone` where it was last. */
  readonly refs: readonly DrawingSketchRef[];
  /** The ids of those that have no place now. */
  readonly gone: ReadonlySet<string>;
}

/** The answers a sheet is drawn from. What is missing is still being calculated. */
export interface SheetAnswers {
  readonly bodies: readonly ShownBody[];
  /** By the id of the view. A detail has none of its own but those in `ownDetails`: it shows those of the view it is taken from. */
  readonly views: ReadonlyMap<string, ViewLines | SectionLines>;
  /** Details that leave out a body their view shows: they have lines of their own. */
  readonly ownDetails?: ReadonlySet<string>;
  /**
   * What the engine said to the references of a view, by its id, in the order of anchorsOfView: what a cutting line, the circle of a detail and broken-out places hang on, and
   * what the depths of those go to.
   */
  readonly holds?: ReadonlyMap<string, readonly (DrawingAnchorResult | undefined)[]>;
  /** What drawing.spots said, by the id of the view and by the place of the body in `bodies`. */
  readonly spots?: ReadonlyMap<string, ReadonlyMap<number, DrawingSpot>>;
  /** By the id of the dimension. */
  readonly anchors: ReadonlyMap<string, AnchorAnswers>;
  /** Only for a drawing of one body; the automatic dimensions and the table of openings come from it. */
  readonly facts?: DrawingFactsResult;
  /** How far all shown bodies reach, for the views that need it. */
  readonly extent?: { readonly low: Vec3; readonly high: Vec3 };
  /** Where auxiliary views look, by their ids. */
  readonly facings?: ReadonlyMap<string, FacingAnswer>;
  /** By the id of the view. */
  readonly exploded?: ReadonlyMap<string, ExplodedAnswer>;
  /** The threads of the shown bodies that show no groove. Absent: none, or the sheet shows none. */
  readonly threads?: readonly SheetThread[];
  /** What the references of the centre lines the user set are now, by their ids. */
  readonly centres?: ReadonlyMap<string, Pick<AnchorAnswers, "a" | "b" | "more">>;
  /** The same of the tables of holes. */
  readonly holeTables?: ReadonlyMap<string, HoleTableAnswers>;
  /** Of the sections with a bend, by the id of the view; `views` has the lines of both parts together. */
  readonly bends?: ReadonlyMap<string, BentJoin>;
  /** What the sketches on views are now, by their ids. One without an answer is still being calculated, and lies where it was last. */
  readonly sketches?: ReadonlyMap<string, SketchAnswer>;
  /** Of the filled views, by their ids. One without an answer is drawn with its lines alone, as while those are old. */
  readonly shades?: ReadonlyMap<string, ShadeAnswer>;
}

/** The width of a text in mm when its capitals are `height` mm high, from the glyphs of the font that is used on the screen and in the PDF alike. */
export type MeasureText = (text: string, height: number, bold: boolean) => number;

/** The words on a sheet, in the language of the program. */
export interface SheetWords {
  readonly views: Readonly<Record<DrawingView["kind"], string>>;
  /** Of a pictorial view whose parts are drawn apart. */
  readonly exploded: string;
  /** Of a section that goes only as far as an axis. */
  readonly halfSection: string;
  /** Of the title block. */
  readonly title: Readonly<Record<"title" | "material" | "edges" | "tolerance" | "name" | "date" | "scale" | "units" | "unitsAre" | "format" | "sheet" | "landscape" | "portrait", string>>;
  /** Heads of the table of openings. `size`: of the column with width and height as seen from above ("840 × 480"), `depth`: how deep it is cut. */
  readonly table: Readonly<Record<"number" | "opening" | "fromLeft" | "fromFront" | "size" | "depth" | "corners" | "square", string>>;
  /** Behind a hole or at a pocket that does not go through: how deep, "5 deep". */
  readonly deep?: (value: string) => string;
  /** The same for one that goes through, where others on the sheet do not. */
  readonly through?: string;
  /** The same where the model has no depth that could be stated: said so that nobody takes it for through. */
  readonly depthOpen?: string;
  /** Heads of a table of holes; `size`: of the column with what the text of a hole says. */
  readonly holeTable?: Readonly<Record<"number" | "x" | "y" | "size", string>>;
  readonly openingsThrough: string;
  readonly sightEdge: string;
  readonly grain: string;
  /** The word at the arrow for the grain itself; written where there is room for it. Absent: the arrow alone. */
  readonly grainArrow?: string;
  /** For the sheet itself, when a view is not exact: said on paper, so nobody works from it unknowingly. */
  readonly doubtful: string;
  readonly noLines: string;
  /** Said on the screen when a view was too full for all dimensions and keeps the outer sizes and the table. */
  readonly tooFine?: string;
  /** Said on the screen when the part has faces the automatic dimensions do not cover, such as chamfers and slopes. */
  readonly unexplained?: string;
  /** Written on the sheet, on paper too, when steps of the model failed; `names`: their names, listed. */
  readonly stepFailed?: (names: string) => string;
  /** On the sheet of one part: its number and how often it is needed. */
  readonly partCount?: (number: number, count: number) => string;
  /** What the title block says about the edges, from the marked ones (DrawingView.sight); without it the field stays empty until the user writes it. */
  readonly sightSides?: (sides: readonly ("front" | "left" | "right" | "back")[]) => string;
  /** A length as it is written on the sheet: rounded, with the decimal mark of the language, without a unit. */
  readonly number: (mm: number) => string;
  /** What a hole says beyond its depth: its thread, counterbore or countersink. Absent: a diameter says no more than its depth. */
  readonly hole?: Pick<HoleWords, "long" | "core" | "bore" | "cone">;
  /** Of the fields for the number of the drawing, its mass and its state, and of the table of changes. */
  readonly stamp?: StampWords;
  /** Under a rendered picture, which does not follow the model; `day` as 2026-12-31. */
  readonly pictureMade?: (day: string) => string;
}

/** What the title block shows where the drawing says nothing. */
export interface TitleDefaults {
  readonly title: string;
  readonly material: string;
}

/** The parts of the drawing as they stand now (parts.ts, listRows). */
export interface SheetParts {
  readonly rows: readonly ListRow[];
  /** Names of bodies the engine could not read and that no row has: nobody can say which part they are. */
  readonly unread: readonly string[];
  /** The engine has not answered for the model as it is now. */
  readonly pending: boolean;
  readonly words: ListWords;
}

/** Everything a scene follows from. The same input always gives the same scene. */
export interface SheetInput {
  readonly drawing: Drawing;
  readonly sheet: DrawingSheet;
  readonly projection: ProjectionMethod;
  readonly answers: SheetAnswers;
  readonly defaults: TitleDefaults;
  readonly words: SheetWords;
  /** The unit, the decimals and the decimal mark of the sheet. */
  readonly format: DimensionFormat;
  readonly measure: MeasureText;
  /** The steps of the model, for what only they say about a hole. Absent: a hole says what its form says. */
  readonly timeline?: readonly Feature[];
  /** What the shown bodies weigh, for a sheet that asks for it. */
  readonly mass?: SheetMass;
  /**
   * The name to write at an opening, given by the face it lies in and its edges (names.ts, openingNamer). It is written in the middle of the opening where it fits
   * without touching anything, and in the table. Absent: no names.
   */
  readonly openingName?: (opening: { readonly face: string; readonly edges: readonly string[] }) => string | undefined;
  /** The failed steps that concern the shown bodies (failed-steps.ts). Absent or empty: none. */
  readonly failedSteps?: readonly FailedStep[];
  /** Absent: the drawing has no parts list. */
  readonly parts?: SheetParts;
  /** The number of the first page of this sheet, and all pages of the drawing: a parts list can take several. Absent: every sheet is one page. */
  readonly pages?: { readonly first: number; readonly count: number };
}

// ------------------------------------------------------------------------------------------------ the state of a dimension

/**
 * pending: the answer is older than the model; unknown: a body is not built, so nobody can say; ok; changed: another value than the one last accepted; lost: something
 * it is attached to is gone or was cut into pieces. Always worked out, never stored.
 */
export type DimensionState = "pending" | "unknown" | "ok" | "changed" | "lost";

export interface DimensionFinding {
  readonly state: DimensionState;
  /** What it measures now; the last accepted value while nothing can be measured. */
  readonly value: number;
  /** Lost because it would reach over the bend of a section, where the picture shows another place of the part than the one that is measured. */
  readonly overBend?: true;
  /** Lost because its view, which is cut open, does not show the place any more; what it measures all the same. */
  readonly notShown?: number;
}

/** From this difference on, in mm, a value counts as changed. */
export const CHANGED_FROM_MM = 0.005;

// ------------------------------------------------------------------------------------------------ the finished sheet

/** A sign that is chosen on its own: the mark of one seen edge (by its place in the shown bodies and its name), or the arrow for the grain with its word. */
export type SceneSign = { readonly kind: "sight"; readonly entry: number; readonly name: string } | { readonly kind: "grain" };

/** What a mark belongs to, so that the screen knows what is clicked. The id is that of the drawing's own thing; for the title block it is the name of the field. */
export type SceneOwner =
  | { readonly kind: "view" | "dimension" | "note"; readonly id: string; readonly sign?: SceneSign }
  /**
   * `cut`: the line lies on a cut face, and `name` is that of the face that was cut there. `broken`: the line where a face breaks off at a broken-out place, which is no edge
   * of the part and nothing can be attached to.
   */
  | { readonly kind: "line"; readonly view: string; readonly entry: number; readonly name: string; readonly outline: boolean; readonly cut?: true; readonly broken?: true }
  /** The hatching of a body in a section or detail, by its place in the shown bodies. */
  | { readonly kind: "hatch"; readonly view: string; readonly entry: number }
  /** The cutting line of a section, the circle of a detail and the arrow of an auxiliary view (its id), on the view (`view`) they are taken from. */
  | { readonly kind: "cutLine" | "detailCircle" | "facing"; readonly id: string; readonly view: string }
  /** The centre line between the two halves of a half section. */
  | { readonly kind: "seam"; readonly id: string }
  /** A tolerance frame, datum letter or surface sign with its leader. */
  | { readonly kind: "symbol"; readonly id: string }
  /** The line along the way of parts in an exploded view; `bodies`: those that came along it. */
  | { readonly kind: "guide"; readonly view: string; readonly bodies: readonly DrawingBodyRef[] }
  /** What the user drew or put on the sheet: a centre line, a shape, a picture. */
  | { readonly kind: "centre" | "shape" | "picture"; readonly id: string }
  /**
   * A sketch on the sheet. `dimension`: the mark is of one of its dimensions, with its id within the sketch. `lost`: what it is tied to cannot be trusted any more, so it is
   * seen on the screen where it lay last, and never on paper.
   */
  | { readonly kind: "sheetSketch"; readonly id: string; readonly dimension?: string; readonly lost?: true }
  /** A table of holes; `number`: of one row, or the number at its hole. */
  | { readonly kind: "holeTable"; readonly id: string; readonly number?: number }
  /** A sign at a place that was changed. */
  | { readonly kind: "revisionMark"; readonly id: string }
  /** The two break lines of a shortened view. */
  | { readonly kind: "break"; readonly id: string }
  | { readonly kind: "title"; readonly id: string }
  | { readonly kind: "table"; readonly id: string }
  | { readonly kind: "frame" };

interface Mark {
  readonly owner: SceneOwner;
  /** Only on the screen: a lost dimension, a hint. Absent: on paper as well. */
  readonly screenOnly?: true;
}

/** The widths of lines in mm: the frame, visible edges, and everything thin (hidden and smooth edges, dimensions, tables). */
export const LINE_WIDTHS = { frame: 0.7, edge: 0.5, thin: 0.25 } as const;

/** A drawn line: one curve or several that belong together, in the order they are drawn. */
export interface SceneStroke extends Mark {
  readonly kind: "stroke";
  readonly curves: readonly FlatCurve[];
  readonly width: number;
  /** Lengths of strokes and gaps in mm, by turns. Absent: a full line. */
  readonly dash?: readonly number[];
}

/** A filled shape with straight sides: an arrowhead. */
export interface SceneFill extends Mark {
  readonly kind: "fill";
  readonly points: readonly FlatPoint[];
}

/**
 * One line of text. `at` is on its base line, at the start, the middle or the end of it; `height` is that of its capitals. The signs for a diameter and a square are not in
 * the font: they stay in the text, and whoever draws it draws them as lines.
 */
export interface SceneText extends Mark {
  readonly kind: "text";
  readonly text: string;
  readonly at: FlatPoint;
  readonly height: number;
  readonly anchor: "start" | "middle" | "end";
  readonly bold: boolean;
  /** Reads from below, turned about `at`. */
  readonly upright?: true;
}

export interface SceneImage extends Mark {
  readonly kind: "image";
  readonly picture: SurfacePicture;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The filling of a view under its lines. The bytes come from whoever holds the pictures, by `key` (ShadePicture). */
export interface SceneRaster extends Mark {
  readonly kind: "raster";
  readonly key: string;
  readonly columns: number;
  readonly rows: number;
  /** The points of the picture that are shown, on a page that holds only a piece of the sheet. Absent: all of them. */
  readonly part?: { readonly left: number; readonly top: number; readonly columns: number; readonly rows: number };
  /** Where the shown points lie on the paper. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type SceneMark = SceneStroke | SceneFill | SceneText | SceneImage | SceneRaster;

export interface SceneBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Why a sheet may not be handed on without a word. The screen shows it and the PDF asks first; one that has to do with lines is written on the sheet too. */
export type SheetWarning =
  | HoleTableWarning
  | ShadeWarning
  | BendWarning
  | { readonly kind: "viewDoubtful" | "viewEmpty"; readonly view: string; readonly doubts: ViewLines["doubts"]; readonly leftOut: readonly { readonly body: string; readonly name: string; readonly reason: ViewLines["leftOut"][number]["reason"] }[] }
  /** `reason`: of a lost chamfer whose face is still there. `notShown`: nothing is gone, a view that is cut open does not show the place any more, or only beyond its bend. */
  | { readonly kind: "dimensionLost" | "dimensionUnknown" | "dimensionChanged"; readonly dimension: string; readonly reason?: ChamferLoss; readonly notShown?: true }
  /** A fit whose deviations are not known: only its class stands on the sheet. */
  | { readonly kind: "toleranceOpen"; readonly dimension: string; readonly reason: "unknownClass" | "tooLarge" | "notForSize"; readonly code: string }
  /** The number is rounded so far that the size of the model lies outside of what the tolerance allows. */
  | ({ readonly kind: "toleranceRounded"; readonly dimension: string } & ToleranceHint)
  /** What the text of a hole leaves open. */
  | { readonly kind: "holeOpen"; readonly dimension: string; readonly hint: HoleHint }
  /** A thread without lines. slanted: this view sees it at a slant. */
  | { readonly kind: "threadOpen"; readonly step: string; readonly name: string; readonly problem: ThreadProblem | "slanted"; readonly view?: string }
  /** The sheet is to say the mass, and bodies have no material or no volume. */
  | { readonly kind: "massOpen"; readonly withoutMaterial: readonly string[]; readonly withoutVolume: readonly string[] }
  /** A half section: one half is larger than the other, or its axis does not cross the part any more and it cuts nothing or everything. */
  | { readonly kind: "halfOff"; readonly view: string; readonly letter: string; readonly problem: "uneven" | "nothing" | "everything" }
  /** A broken-out place, by its place in the list of its view. overlap, noDepth: it is not opened; empty: it opens nothing; lost, unknown: it lies where it was last. */
  | { readonly kind: "brokenOutOff"; readonly view: string; readonly index: number; readonly problem: "overlap" | "noDepth" | "empty" | "lost" | "unknown" }
  /** The pieces that a shortened view is to keep lie over each other, or leaving something out would not make it any shorter, so it is shown whole. */
  | { readonly kind: "breakOverlap" | "breakNothing"; readonly view: string }
  /** The face an auxiliary view looks at is gone or not flat any more, or its body is not built: the view looks where it last did. */
  | { readonly kind: "facingLost" | "facingUnknown"; readonly view: string; readonly letter: string }
  /** Nothing of an exploded view can be moved apart. */
  | { readonly kind: "notExploded"; readonly view: string }
  /** What a centre line belongs to is gone, or it has no centre line in this view any more (`refusal`), or its body is not built. */
  | { readonly kind: "centreLost" | "centreUnknown"; readonly centre: string; readonly refusal?: CentreRefusal }
  /**
   * A sketch on a view that is not on paper: something it is tied to is gone, was cut into pieces or has another form (sketchLost), its body is not built (sketchUnknown),
   * or the sketch cannot be solved with the edges where they are now (sketchUnsolved). It is seen on the screen where it lay last.
   */
  | { readonly kind: "sketchLost" | "sketchUnknown" | "sketchUnsolved"; readonly sketch: string; readonly view: string }
  /** The view was changed so that it cannot carry its sketch any more, which is not drawn at all. */
  | { readonly kind: "sketchNoView"; readonly sketch: string; readonly view: string; readonly reason: NoSketchReason }
  /** Openings of the body that no dimension is attached to; with `missing`, one that is dimensioned but whose depth is said nowhere on the sheet. */
  | { readonly kind: "openingWithoutDimension"; readonly face: string; readonly edges: readonly string[]; readonly missing?: "depth" }
  /** Texts or lines of dimensions that lie on each other. One alone: the number of an ordinate dimension and the 0 of its set, which belongs to it. */
  | { readonly kind: "overlap"; readonly dimensions: readonly [string, string] | readonly [string] }
  /** Nothing usual fits, or not at the scale the user chose. */
  | { readonly kind: "doesNotFit" }
  /** A view was too full for all automatic dimensions: it keeps the outer sizes, the openings are listed. */
  | { readonly kind: "tooFine" }
  /** The part has faces no automatic dimension covers: chamfers, slopes, curved faces. */
  | { readonly kind: "unexplained"; readonly faces: number }
  /** A step of the model failed: what the sheet shows of the part is without it. */
  | { readonly kind: "stepFailed"; readonly step: string; readonly name: string }
  /** The letter of a section or detail found no free place on the view it is taken from. */
  | { readonly kind: "letterCrowded"; readonly view: string; readonly letter: string }
  /** What a cutting line or a circle hangs on is gone, or its body is not built: it lies where it was last. */
  | { readonly kind: "holdLost" | "holdUnknown"; readonly view: string; readonly letter: string }
  /** Cut faces that could not be hatched, or bodies whose cover is not taken out of the hatching. */
  | { readonly kind: "notHatched"; readonly view: string; readonly names: readonly string[] }
  /** The view a section or detail is taken from is off the sheet, and with it the line or circle that says where it is. */
  | { readonly kind: "motherOff"; readonly view: string; readonly of: "section" | "detail" | "auxiliary"; readonly letter: string }
  /** Something of the part lies in the piece a shortened view leaves out. */
  | { readonly kind: "breakHides"; readonly view: string }
  /** A row of the parts list that is not as it was accepted, or whose name is cut off. */
  | { readonly kind: "partLost" | "partChanged" | "partNew" | "partUnknown" | "nameCut"; readonly key: string; readonly number?: number; readonly name: string }
  /** Rows of the parts list that no sheet shows, in a drawing that has sheets for its parts. */
  | { readonly kind: "partsWithoutSheet"; readonly parts: readonly { readonly part: string; readonly number: number; readonly name: string }[] }
  /** Bodies that were not built and are in no row. */
  | { readonly kind: "partsUnread"; readonly names: readonly string[] }
  /** Parts of the list whose number is not on this sheet. */
  | { readonly kind: "notNumbered"; readonly parts: readonly Unnumbered[] }
  /** Numbers of parts that lie on each other or beside the sheet. */
  | { readonly kind: "balloonsCrowded"; readonly balloons: readonly string[] }
  /** The line a note points at is gone. */
  | { readonly kind: "calloutLost"; readonly callout: string }
  /**
   * A tolerance frame, datum letter or surface sign: its line is gone, its body was left out, its line reaches another way than before, or it is about an axis and no
   * dimension stands where it would sit.
   */
  | { readonly kind: "symbolLost" | "symbolUnknown" | "symbolChanged" | "symbolNoSize"; readonly symbol: string };

/** What a table of holes has to say: a row that is not as it was accepted, whose hole is gone or whose body is not built, or the same of what it is counted from. */
export type HoleTableWarning =
  /** holeRowOpen: only the diameter could be read, so whatever else belongs to the size is missing. */
  | { readonly kind: "holeRowLost" | "holeRowUnknown" | "holeRowChanged" | "holeRowOpen"; readonly table: string; readonly number: number }
  | { readonly kind: "holeOriginLost" | "holeOriginUnknown"; readonly table: string };
/** A view that is to be filled has its lines alone. */
export type ShadeWarning = { readonly kind: "notShaded"; readonly view: string; readonly reason: Extract<ShadeAnswer, { state: "none" }>["reason"] };
/** The line of a section lies so on the part as it is now that it turns off by next to nothing or straight back: the section cannot be calculated. */
export type BendWarning = { readonly kind: "bendFlat"; readonly view: string; readonly letter: string };

/** A step of the model that failed although the sheet shows what it should have made or changed. */
export interface FailedStep {
  readonly step: string;
  readonly name: string;
}

export interface SheetScene {
  /** The paper in mm. */
  readonly width: number;
  readonly height: number;
  /** The scale that is used, whether the sheet names one or not. */
  readonly scale: DrawingScale;
  /** From the back to the front. */
  readonly marks: readonly SceneMark[];
  /** Where things lie, for clicking and for the keyboard. */
  readonly views: ReadonlyMap<string, SceneBox>;
  /** `was`: what a changed one said before. */
  readonly dimensions: ReadonlyMap<string, DimensionFinding & { readonly box: SceneBox; readonly text: string; readonly was?: string }>;
  readonly fields: ReadonlyMap<string, SceneBox>;
  readonly warnings: readonly SheetWarning[];
  /** Something is still being calculated: the sheet can be looked at and not handed on. */
  readonly pending: boolean;
  /** The cutting lines and circles on the views they are taken from, by the id of the section or detail. Absent, like the fields below: the sheet has none. */
  readonly cuts?: ReadonlyMap<string, SceneCut>;
  /** The numbers of the parts by their ids, with where their circles lie. */
  readonly balloons?: ReadonlyMap<string, { readonly centre: FlatPoint; readonly radius: number; readonly state: BalloonState }>;
  /** The notes with a line by their ids: where the words stand and where the line ends. */
  readonly callouts?: ReadonlyMap<string, { readonly box?: SceneBox; readonly touch?: FlatPoint; readonly state: CalloutState }>;
  /** The tolerance frames, datum letters and surface signs by their ids. */
  readonly symbols?: ReadonlyMap<string, PlacedSymbol>;
  /** The rows of this page of the parts list by their keys. */
  readonly rows?: ReadonlyMap<string, SceneBox>;
  /** The dimensions that are measured, for a file that keeps them as dimensions; the marks of each have its id in their owner. */
  readonly measures?: readonly SceneMeasure[];
  /** The centre lines the user set. */
  readonly centres?: ReadonlyMap<string, CentreState>;
  /** The tables of holes; `origin` is absent while nobody knows where it lies, `values` are what stands in the columns X and Y. */
  readonly holeTables?: ReadonlyMap<
    string,
    {
      readonly box: SceneBox;
      readonly origin?: FlatPoint;
      readonly rows: readonly { readonly number: number; readonly state: DimensionState; readonly box: SceneBox; readonly values?: { readonly x: number; readonly y: number }; readonly size?: string }[];
    }
  >;
  /** The signs at changed places. */
  readonly revisionMarks?: ReadonlyMap<string, { readonly box: SceneBox }>;
  /** The outlines of the broken-out places as they lie on the paper now, by the id of the view, in the order of its list. */
  readonly brokenOuts?: ReadonlyMap<string, readonly (readonly FlatPoint[])[]>;
  /** The words and numbers the hatching keeps clear of. */
  readonly clear?: readonly SceneBox[];
  /** No writer adds the line that shows whether a print is in true size: the page has one of its own, or it is not in true size. */
  readonly noCheckLine?: true;
}

/** What the text of a dimension says. */
export interface DimensionWords {
  /** The line of the number with everything before it; without `stack` and `tail` the whole text. */
  readonly text: string;
  /** Two lines on top of each other behind `text`, such as the two deviations. */
  readonly stack?: { readonly upper: string; readonly lower: string };
  /** What stands behind `stack`. */
  readonly tail?: string;
  /** The number stands in a frame. */
  readonly framed?: true;
}

/** Where a dimension measures, in mm of paper. */
export type MeasureGeometry =
  /** Between two points along `direction` (of length 1); `line`: a point the dimension line passes through. */
  | { readonly kind: "linear"; readonly a: FlatPoint; readonly b: FlatPoint; readonly direction: FlatPoint; readonly line: FlatPoint }
  /** A diameter or radius; `touch`: the point of the circle the line goes to. */
  | { readonly kind: "round"; readonly of: "diameter" | "radius"; readonly centre: FlatPoint; readonly radius: number; readonly touch: FlatPoint }
  /** Between two legs from `apex`, each given by a point on it; `arc`: a point the arc passes through. */
  | { readonly kind: "angle"; readonly apex: FlatPoint; readonly a: FlatPoint; readonly b: FlatPoint; readonly arc: FlatPoint };

/** A dimension as something that measures. Those that only point with a line (a thickness, a chamfer) are not among them. */
export interface SceneMeasure {
  /** Its id in the drawing, and that of its view. */
  readonly dimension: string;
  readonly view: string;
  readonly geometry: MeasureGeometry;
  /** In mm of the model, of an angle in degrees. */
  readonly value: number;
  /** How many mm of paper one mm of the model takes in its view. */
  readonly factor: number;
  /** The view leaves out a piece between the two points: on the paper they lie nearer than `value` says. */
  readonly shortened?: true;
  /** The deviations that hold for it, those of a fit worked out. */
  readonly tolerance?: { readonly upper: number; readonly lower: number; readonly show: NonNullable<DrawingDimension["tolerance"]>["kind"] };
  readonly words: DimensionWords;
  readonly textAt: FlatPoint;
}

/** A cutting line, the circle of a detail or the arrow of an auxiliary view as it lies on the sheet. */
export interface SceneCut {
  /** The view it lies on. */
  readonly view: string;
  /** The corners of a cutting line; the centre of a circle; where an arrow points. */
  readonly points: readonly FlatPoint[];
  readonly box: SceneBox;
  /** Of each piece of the line, and of its axis; of a circle and of an arrow one. */
  readonly states: readonly HoldState[];
}

/** Makes the sheet. Pure and fast enough to be called on every movement of the mouse. */
export type BuildScene = (input: SheetInput) => SheetScene;

// ------------------------------------------------------------------------------------------------ a new sheet, and the file

/** What new sheets begin with, as the user kept it: values alone, nothing of a part. */
export interface SheetTemplate extends Pick<DrawingSheet, "paper" | "size" | "landscape" | "zones" | "notes"> {
  readonly way: Drawing["way"];
  readonly title: Pick<DrawingTitle, "edges" | "tolerance" | "general" | "mass">;
}

/** What the first sheet of a new drawing follows from. */
export interface NewSheetInput {
  readonly way: Drawing["way"];
  readonly bodies: readonly ShownBody[];
  /** How far all bodies reach together, from drawing.facts or three extents of drawing.anchors. */
  readonly low: Vec3;
  readonly high: Vec3;
  /** Only for a drawing of one body: without it the sheet gets the outer dimensions alone. */
  readonly facts?: DrawingFactsResult;
  /** Its paper counts even when the part needs a smaller scale then. Absent: the program chooses the paper. */
  readonly template?: SheetTemplate;
  /** Ids for the sheet, its views and dimensions (DocumentStore.newId("z")). */
  readonly newId: () => string;
}

/** Makes the views and the automatic dimensions of a new sheet, complete and in one go; the same input gives the same sheet. */
export type MakeSheet = (input: NewSheetInput) => DrawingSheet;

export interface PdfInput {
  readonly scene: SheetScene;
  /** For the properties of the file; nothing else goes there but the name of the program. */
  readonly title: string;
  readonly author?: string;
  /** The font files of the two weights the scene uses. */
  readonly fonts: { readonly regular: Uint8Array; readonly bold: Uint8Array };
  /** The bytes of a logo by its checksum; undefined when the file is not there, then the sheet is written without it. */
  readonly picture: (checksum: string) => Uint8Array | undefined;
  /** The filling of a view by its key; only for a scene that has one. A file is never written without a filling its scene has. */
  readonly shade?: (key: string) => ShadePicture | undefined;
}

/** Writes a scene as a file in true size, without its marks that are only for the screen. The same input gives the same bytes. */
export type WritePdf = (input: PdfInput) => Uint8Array | Promise<Uint8Array>;

// Between the document, the engine and the calculation of the sheet. For the one sheet that is shown it asks the engine for what needs.ts lists: the lines of its views
// and sections, the places its dimensions and cutting lines hang on, the facts of a single body, which bodies are the same part and where bodies can be seen. It keeps the
// answers and builds the sheet from them and the document (scene.ts). Nothing of it is stored in the document, and the other sheets cost nothing until they are shown.
//
// Rules it follows:
// - Nothing is asked while the model is not up to date, and what is being asked is cancelled as soon as a rebuild starts: the model goes first.
// - Lines depend on the shown bodies and the direction only. Scale, paper, dimensions and texts never make them be calculated again.
// - While something newer is calculated the sheet keeps showing what was there, and says which views are old (DrawingState.stale).
// - What the engine cannot answer ends as a problem with its cause (DrawingState.problem), never as a sheet that waits for ever. Failed requests are not repeated by
//   themselves (an engine that ends on them would end again and again); retry() asks again, and so does a change of what is asked.
//
// The commands use the measure... functions and sheetAhead to read what they need before they change the document; sheetAhead also makes the sheets for a PDF.
import type { JointFrames } from "../assembly/joint-frames.ts";
import { anchorsOfHoleTable, anchorsOfView, drawingById, isPlainView, projectionOf, targetOfSheet, type PlainViewKind } from "../document/drawings.ts";
import type { DocumentStore } from "../document/store.ts";
import type { Drawing, DrawingAnchor, DrawingBodyRef, DrawingDimension, DrawingExplode, DrawingSheet, DrawingSheetSketch, DrawingSketchRef, DrawingTarget, HalfCubeDocument, SketchData, Vec3 } from "../document/types.ts";
import type { CommandInput, Reply } from "../engine/client.ts";
import { EngineCommandError, EngineCrashedError, EngineRefusedError, isCancelled, isUserCancelled } from "../engine/errors.ts";
import { MAX_DRAWING_ANCHORS, MAX_DRAWING_BALLOONS, type DrawingAnchorRequest, type DrawingAnchorResult, type DrawingBox, type DrawingFactsResult, type DrawingRangeShape, type DrawingShape, type DrawingSpot } from "../engine/generated/protocol.ts";
import { catalogues, catalogueOf, formatMessage, loadCatalogue, lookup, type Translate } from "../i18n/core.ts";
import { offeredLanguages, type Language } from "../i18n/registry.ts";
import { partTexts } from "../model/drawing-edit.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import { MODEL_STALL_TIMEOUT_MS, SKETCH_SOLVE_TIMEOUT_MS, type EngineLink } from "../model/engine-link.ts";
import { sameModelInput, type ModelSync } from "../model/model-sync.ts";
import type { ModelView } from "../model/editors.ts";
import { applySolved } from "../model/sketch-view.ts";
import { projectedOfRefs } from "../document/drawing-sketch.ts";
import { boxOf } from "./auto.ts";
import { isInArm, joinBent, linesOfArm } from "./bend.ts";
import { cutFacesOf, linesAmong, readSection, readViews, type SectionLines, type ViewLines } from "./curves.ts";
import { listPageCount } from "./cut-list.ts";
import { failedSteps } from "./failed-steps.ts";
import { openingNamer } from "./names.ts";
import { alikeChamfers } from "./chamfer-count.ts";
import { commonFaces, isCutOpen, linesOfAnchor, onHatching } from "./seen-anchors.ts";
import { chamferFaces, type ChamferFace } from "./chamfer.ts";
import { explodedEntries, guidePieces, type GuidePiece } from "./exploded.ts";
import { sheetMass } from "./mass.ts";
import type { HoleSource } from "./full-hole.ts";
import { anchorKey, builtKey, describeBodies, extentFrom, factsKey, groupKey, holdAnswers, needsOf, partsAsk, shownIn, spotKey, targetNow, threadsShown, type ExplodedParts, type LineAsk, type PartsAsk, type SheetNeeds, type SpotAsk } from "./needs.ts";
import { axisSpot, thicknessSpot } from "./face-spot.ts";
import { frameOf, pictureOf } from "./frames.ts";
import { namedRefs, offeredRefs, solveKey, unlessMoved } from "./by-hand/sketch-refs.ts";
import { isLeftOut, piecesOf } from "./shorten.ts";
import { threadsOnSheet, type SheetThread } from "./threads.ts";
import { equalBodies, listRows, type EqualBody, type PartBody } from "./parts.ts";
import { VIEW_DIRECTIONS, anchorRequestOf, entryOf, viewRequestOf } from "./requests.ts";
import { factorOf } from "./paper.ts";
import { buildPages, omittedEntries, sheetScale } from "./scene.ts";
import type { SectionRequest } from "./section.ts";
import { planShades, type ShadePlanned, type ShadeViewInput } from "./shade/plan.ts";
import { ShadeStore } from "./shade/store.ts";
import { engineBodies, entriesAmong, leftOutRefs, placesAmong, shownEntries, singleBody, type ShownEntry } from "./shown.ts";
import type { AnchorAnswers, BentJoin, HoleTableAnswers, MeasureText, ShadeAnswer, ShadePicture, SheetAnswers, SheetInput, SheetParts, SheetScene, SheetWords, SketchAnswer } from "./types.ts";
import { basisOfView } from "./view-basis.ts";
import { basisOf, toView, type MeasuredView, type ThicknessRefusal, type ViewBasis, type ViewKind, type ViewPoint } from "./viewspace.ts";
import { listWords, sheetWords } from "./words.ts";

/** Above this many edges in the shown bodies the views are asked for one at a time, else three at a time: a view of 70 000 edges takes about 1 GB. */
export const MANY_EDGES = 100_000;
const VIEWS_AT_ONCE = 3;

/** How much of the answers of drawing.views is kept, counted roughly in bytes. */
export const LINE_CACHE_BYTES = 200 * 1024 * 1024;
/** So many answers of drawing.anchors are kept, and as many of drawing.spots; above it the oldest go, but never those of a sheet that is being calculated. */
export const MOST_ANCHORS = 50_000;
/** So many go at once, so that a full cache is not searched for every new answer. */
const DROP_AT_ONCE = MOST_ANCHORS / 10;
/** So many states of the shown bodies are told apart, so that an undo finds the answers of before. */
const MOST_BODY_STATES = 50;
/** Answers of drawing.parts kept: one belongs to a whole drawing in one state. */
const MOST_PARTS = 10;
/** Facts of so many states of bodies are kept; an answer is as large as the body has openings and edges. */
export const MOST_FACTS = 100;
/** The fillings of one output together take no more than this in memory, in bytes; views above it go out with their lines alone, and a warning says so. */
export const MOST_HELD_SHADES = 512 * 1024 * 1024;
/** Above this, failures of states that are not shown any more are forgotten. Those of the shown one stay, else they would be asked again and again. */
const MOST_FAILURES = 1000;
/** Solved sketches are kept, so many of them; a sheet has far fewer. */
const MOST_SOLVED = 1000;
/** A sketch on a view can hold on to so many edges and corners at most; in a view with more none are offered. */
export const MOST_OFFERED_REFS = 2000;
type SpottedDimension = Pick<DrawingDimension, "kind" | "view" | "a" | "b" | "arm">;
/** So many places on faces are kept; above it they are looked for again. */
const MOST_FACE_SPOTS = 1000;

export type DrawingProblemCode =
  | "nothing_shown"
  | "not_built"
  | "model_failed"
  | "model_cancelled"
  | "model_busy"
  | "engine_down"
  | "engine_crashed"
  | "engine_refused"
  | "cancelled"
  | "too_large"
  | "unsupported"
  | "broken_answer"
  | "engine_error"
  | "font"
  | "internal";

export interface DrawingProblem {
  readonly code: DrawingProblemCode;
  /** The concrete cause in English, for logs and for the detail of a message; the words for `code` are the UI's. */
  readonly cause: string;
  /** The bodies it is about, where they are known: not_built. */
  readonly names?: readonly string[];
}

/** A command could not measure what it needs. */
export class DrawingUnavailable extends Error {
  readonly problem: DrawingProblem;
  constructor(problem: DrawingProblem) {
    super(problem.cause);
    this.name = "DrawingUnavailable";
    this.problem = problem;
  }
}

/**
 * closed: no drawing is open, or the open one is gone (deleted or undone; a redo brings it back). waiting: the model is being rebuilt. calculating: the engine is asked.
 * failed: see problem; retry() asks again. ready: the sheet is complete and belongs to the model as it is.
 */
export type DrawingPhase = "closed" | "waiting" | "calculating" | "ready" | "failed";

/**
 * A sheet made without showing it; it has no pages exactly when there is a `problem`. What the engine said is not in it: the lines of all sheets of a large drawing together
 * would take gigabytes.
 */
export interface SheetAhead {
  readonly sheet: DrawingSheet;
  readonly pages: readonly SheetScene[];
  /** The filled pictures of its pages. Whoever writes them keeps these: the service may let go of its own. */
  readonly shades?: ShadePictures;
  readonly problem?: DrawingProblem;
}

/** Filled pictures by their keys. */
export type ShadePictures = ReadonlyMap<string, ShadePicture>;

export interface DrawingState {
  readonly drawing: string | null;
  /** The id of the sheet that is shown. Absent while there is none. */
  readonly sheet?: string;
  readonly phase: DrawingPhase;
  /** All pages of the parts list; `scene` is the first of them. Absent on every other sheet. */
  readonly pages?: readonly SheetScene[];
  /** A drawing or a PDF is being made (making): how far it is. cancel() ends it. */
  readonly making?: { readonly done: number; readonly total: number };
  /** The sheet to show, or null before the first one can be built. Its `pending` is true while something of it is not there yet. */
  readonly scene: SheetScene | null;
  /** What `scene` was built from: the answers, the words, the sheet (for dragging and for the PDF). */
  readonly input: SheetInput | null;
  /** The views whose lines are from before and are about to be replaced; show them pale. */
  readonly stale: ReadonlySet<string>;
  /** How far the engine is with the lines it is making. */
  readonly progress: { readonly done: number; readonly total: number } | null;
  readonly problem: DrawingProblem | null;
}

/** A view as a sketch on it is opened. */
export interface SketchGround {
  /** The edges and corners of the view the sketch can hold on to, besides those it is tied to. */
  readonly edges: readonly DrawingSketchRef[];
  /** There are this many, too many to offer any. */
  readonly edgesLeftOut?: number;
  /** The sketch as it lies on the part now; absent for a new one. */
  readonly now?: SketchAnswer;
}

export interface DrawingTexts {
  getState(): { readonly t: Translate; readonly language: Language; readonly decimalComma: boolean };
  subscribe(listener: () => void): () => void;
}

export interface DrawingServiceOptions {
  readonly link: Pick<EngineLink, "isReady" | "onReady" | "request" | "cancel">;
  readonly document: DocumentStore;
  readonly model: Pick<ModelSync, "getView" | "subscribe" | "shownDocument">;
  /** Gives the meshes the filled views are made of; without it they have their lines alone. */
  readonly analysis?: Pick<AnalysisService, "request"> | undefined;
  /** The language of the words on the sheet; without it English with a decimal point. */
  readonly texts?: DrawingTexts | undefined;
  /** Loads the measure of the sheet font; without it no sheet can be built (commands work all the same). */
  readonly measure?: (() => Promise<MeasureText>) | undefined;
}

/** What a new set of automatic dimensions is made from. */
export interface MeasuredTarget {
  readonly entries: readonly ShownEntry[];
  readonly low: Vec3;
  readonly high: Vec3;
  readonly facts?: DrawingFactsResult;
  /** Of a single body: what the texts of its holes say about their threads. */
  readonly threads?: readonly SheetThread[];
}

const CLOSED: DrawingState = { drawing: null, phase: "closed", scene: null, input: null, stale: new Set(), progress: null, problem: null };

const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const DEFAULT_TEXTS: DrawingTexts = { getState: () => ({ t: english, language: "en", decimalComma: false }), subscribe: () => () => undefined };

/** The state of the model an answer has to be of. */
interface ModelStamp {
  readonly bodiesKey: string;
  readonly revision: number;
}

const CHANGED_MEANWHILE: DrawingProblem = { code: "model_busy", cause: "The model changed while the drawing was being measured." };

/** The parts list of a drawing as the state of things named in `of` makes it. `pages`: how many pages of paper it takes, once it was counted. */
interface Listed extends Pick<SheetParts, "rows" | "unread" | "words"> {
  readonly of: readonly unknown[];
  pages?: number;
}

interface Job {
  readonly bodiesKey: string;
  cancelled: boolean;
  requestId: number | null;
}

type PlainAsk = readonly [string, Exclude<LineAsk, { kind: "section" | "bent" }>];

/** What a view shows when the engine gave no lines for it: said on the sheet, and never that there is nothing to see. */
const NO_LINES: SectionLines = { trust: "none", doubts: [{ reason: "failed", count: 1, entries: [] }], leftOut: [], box: undefined, lines: [], areas: [], covers: [] };

const NOTHING_SHOWN: DrawingProblem = { code: "nothing_shown", cause: "The drawing shows no body: what it was made of is gone or hidden." };

/** Whether a sheet shows no body at all. The sheet of the parts list never does; which body the sheet of a part shows can still be open. */
const showsNothing = (sheet: DrawingSheet, needs: SheetNeeds): boolean => needs.entries.length === 0 && !needs.targetOpen && !sheet.list;

const NOTHING: ViewLines = { trust: "exact", doubts: [], leftOut: [], box: undefined, lines: [] };

const NO_EQUAL: ReadonlyMap<string, EqualBody> = new Map();

const NO_FRAMES: ReadonlyMap<string, JointFrames> = new Map();

/** So many states of exploded views are kept, with what is seen of their ways: both take a while for a large assembly. */
const MOST_EXPLODED = 12;

const allKeys = (needs: SheetNeeds): string[] => [
  ...needs.anchors.keys(),
  ...needs.solves.keys(),
  ...needs.built.keys(),
  ...(needs.facts ? [factsKey(needs.facts.meshKey)] : []),
  ...(needs.parts?.ids.length ? [needs.parts.key] : []),
  ...needs.views.keys(),
  ...needs.spots.keys(),
];

/** Some of these bodies have no shape in the model, so that nothing can be measured on all of them. */
function notBuilt(entries: readonly ShownEntry[], view: ModelView): DrawingProblem {
  const built = new Set(view.bodies.map((b) => b.id));
  const names = [...new Map(entries.filter((e) => !built.has(e.body)).map((e) => [e.body, e.name])).values()];
  return { code: "not_built", cause: "A body of the drawing was not built, so its size is not known.", ...(names.length > 0 ? { names } : {}) };
}

const CANCELLED: DrawingProblem = { code: "cancelled", cause: "Cancelled by the user." };

function stopWhenAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DrawingUnavailable(CANCELLED);
}

function problemOf(error: unknown): DrawingProblem {
  const cause = error instanceof Error ? error.message : String(error);
  if (error instanceof EngineCrashedError) return { code: "engine_crashed", cause };
  if (error instanceof EngineRefusedError) return { code: "engine_refused", cause };
  if (isUserCancelled(error) || isCancelled(error)) return { code: "cancelled", cause };
  if (error instanceof EngineCommandError) {
    if (error.code === "answer_too_large" || error.code === "limit_exceeded") return { code: "too_large", cause };
    if (error.code === "unsupported_command") return { code: "unsupported", cause };
    return { code: "engine_error", cause: `${error.code}: ${cause}` };
  }
  return { code: "engine_error", cause };
}

export class DrawingService {
  private readonly options: DrawingServiceOptions;
  private readonly texts: DrawingTexts;
  private readonly shades: ShadeStore | null;
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: (() => void)[] = [];
  private shown: string | null = null;
  /** The sheet the user chose, and the place it had: when it is gone the one that took its place is shown, and an undo shows it again. */
  private chosen: { readonly sheet: string; index: number } | null = null;
  private maker: { readonly control: AbortController; done: number; total: number } | null = null;
  private state: DrawingState = CLOSED;
  private job: Job | null = null;
  private progress: DrawingState["progress"] = null;
  /** Lines of views by lineKey, oldest first. */
  private readonly lines = new Map<string, { lines: ViewLines | SectionLines; bytes: number }>();
  private lineBytes = 0;
  /** The shown bodies as they are now, and those of a sheet that is made besides; their lines are never dropped from the cache, however large they are. */
  private currentBodies = "";
  private aheadBodies = "";
  /** The names of the states of the shown bodies (bodiesKey), the one used last at the end. */
  private readonly bodyStates = new Map<string, string>();
  private bodyStateCount = 0;
  private readonly anchors = new Map<string, DrawingAnchorResult>();
  /** null: the engine says there are no facts for it. */
  private readonly facts = new Map<string, DrawingFactsResult | null>();
  private readonly parts = new Map<string, ReadonlyMap<string, EqualBody>>();
  private readonly spots = new Map<string, DrawingSpot>();
  /** Sketches on views solved for where their edges are now, by solveKey. null: it cannot be. */
  private readonly solved = new Map<string, SketchData | null>();
  /** The size at which a full cache is searched for old answers again (makeRoom). */
  private readonly faceSpots = new Map<string, ViewPoint | null>();
  /** The same for a thickness in a view that is cut open, whose place keeps off the cut faces: kept with these. */
  private readonly spotsBesideCuts = new WeakMap<object, Map<string, ViewPoint | null>>();
  private jointFrames: ReadonlyMap<string, JointFrames> = NO_FRAMES;
  /** Exploded views by their bodies, their way of showing them and the frames of the joints. */
  private readonly explodedParts = new Map<string, { readonly of: readonly unknown[]; readonly parts: ExplodedParts; pieces?: readonly GuidePiece[] }>();
  private readonly roomAt = new Map<Map<string, unknown>, number>([[this.anchors, 0], [this.spots, 0]]);
  private readonly failures = new Map<string, DrawingProblem>();
  /**
   * What the sheet showed last, for as long as the newer answer is not there: lines by the id of the view, anchors by the anchor as it is stored. Only of the sheet and the
   * body named in `lastOf`: on another sheet they would be the lines and sizes of another part.
   */
  private lastOf = "";
  private readonly lastLines = new Map<string, { readonly lines: ViewLines | SectionLines; readonly join: BentJoin | undefined }>();
  private readonly lastAnchors = new Map<string, DrawingAnchorResult>();
  /** By the id of the sketch; `of`: the sketch as it was stored then. */
  private readonly lastSketches = new Map<string, { readonly of: SketchData; readonly answer: SketchAnswer }>();
  private lastFacts: { body: string; facts: DrawingFactsResult } | null = null;
  private lastParts: ReadonlyMap<string, EqualBody> | null = null;
  private lastListed: Listed | null = null;
  private measure: MeasureText | null = null;
  private measuring: Promise<void> | null = null;
  private fontProblem: DrawingProblem | null = null;
  private documentId: string;
  private disposed = false;

  constructor(options: DrawingServiceOptions) {
    this.options = options;
    this.texts = options.texts ?? DEFAULT_TEXTS;
    this.shades = options.analysis ? new ShadeStore({ analysis: options.analysis, changed: () => this.update() }) : null;
    this.documentId = options.document.getSnapshot().documentId;
    this.unsubscribe.push(
      options.document.subscribe(() => this.documentChanged()),
      options.model.subscribe(() => this.update()),
      options.link.onReady(() => this.update()),
      this.texts.subscribe(() => this.update()),
    );
  }

  getState = (): DrawingState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Shows a drawing (its id), or none, with this sheet or its first one. Opening the one that is shown changes nothing. */
  open(id: string | null, sheet?: string): void {
    if (id === this.shown) {
      if (sheet !== undefined) this.showSheet(sheet);
      return;
    }
    this.abort();
    this.shown = id;
    this.chosen = null;
    this.forgetLast();
    this.failures.clear();
    this.shades?.retry();
    if (id !== null) {
      this.loadFont();
      // Names of steps are recognised as automatic in whatever language the document was made in.
      void Promise.all(offeredLanguages.map(loadCatalogue)).then(
        () => this.update(),
        () => undefined,
      );
      if (sheet !== undefined) this.choose(sheet);
    }
    this.update();
  }

  /** Shows another sheet of the open drawing. Only now it is calculated; what was being calculated for the one before is cancelled. */
  showSheet(sheet: string): void {
    const drawing = this.drawing();
    if (!drawing || this.sheetNow(drawing).id === sheet || !this.choose(sheet)) return;
    this.abort();
    this.forgetLast();
    this.update();
  }

  private choose(sheet: string): boolean {
    const index = this.drawing()?.sheets.findIndex((s) => s.id === sheet) ?? -1;
    if (index >= 0) this.chosen = { sheet, index };
    return index >= 0;
  }

  private sheetNow(drawing: Drawing): DrawingSheet {
    const { chosen } = this;
    const index = chosen ? drawing.sheets.findIndex((s) => s.id === chosen.sheet) : 0;
    if (chosen && index >= 0) chosen.index = index;
    return drawing.sheets[index >= 0 ? index : Math.min(chosen!.index, drawing.sheets.length - 1)]!;
  }

  /** Stops what is being made (making), else what is being calculated. The sheet keeps what it has; retry() asks again. */
  cancel(): void {
    if (this.maker) return this.maker.control.abort();
    if (this.job) {
      const needs = this.needs();
      this.abort();
      if (needs) for (const key of this.missing(needs)) this.failures.set(key, CANCELLED);
      this.update();
    }
    this.shades?.cancel();
  }

  /** Where the joints hold the parts, which an exploded view follows; until it is told the parts move apart without them. The same map again changes nothing. */
  setJointFrames(frames: ReadonlyMap<string, JointFrames>): void {
    if (frames === this.jointFrames) return;
    this.jointFrames = frames;
    this.update();
  }

  /** Asks again for what failed. */
  retry(): void {
    this.failures.clear();
    this.shades?.retry();
    this.fontProblem = null;
    if (this.shown !== null) this.loadFont();
    this.update();
  }

  /** The words and numbers of the sheet in the language of the program. */
  words(settings: HalfCubeDocument["settings"]): SheetWords {
    const { t, decimalComma, language } = this.texts.getState();
    return sheetWords(t, settings, decimalComma, language);
  }

  /** The bytes of a filling of the shown sheet by its key, for the screen. An output takes them from shadesOf. */
  readonly shade = (key: string): ShadePicture | undefined => this.shades?.picture(key);

  /** The filled pictures of these pages, to be kept by whoever writes them. What the service has let go of is missing. */
  shadesOf(pages: readonly SheetScene[]): ShadePictures {
    const keys = new Set(pages.flatMap((p) => p.marks.flatMap((m) => (m.kind === "raster" ? [m.key] : []))));
    return new Map([...keys].flatMap((key) => {
      const picture = this.shade(key);
      return picture ? [[key, picture] as const] : [];
    }));
  }

  dispose(): void {
    this.disposed = true;
    this.shades?.dispose();
    this.maker?.control.abort();
    this.abort();
    for (const off of this.unsubscribe.splice(0)) off();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------------------------------------- for the commands

  /**
   * Runs something long: a drawing of an assembly, the sheets for a PDF. `work` tells how far it is; cancel() aborts its signal, which every request it hands the signal
   * to ends on. One at a time.
   */
  async making<T>(work: (signal: AbortSignal, progress: (done: number, total: number) => void) => Promise<T>): Promise<T> {
    if (this.maker) throw new DrawingUnavailable({ code: "model_busy", cause: "Another drawing or PDF is being made." });
    const maker = { control: new AbortController(), done: 0, total: 0 };
    this.maker = maker;
    const say = (): void => {
      const { making: _making, ...state } = this.state;
      this.set(state);
    };
    try {
      say();
      return await work(maker.control.signal, (done, total) => {
        [maker.done, maker.total] = [done, total];
        say();
      });
    } finally {
      this.maker = null;
      this.aheadBodies = "";
      say();
    }
  }

  /**
   * What making automatic dimensions needs: the shown bodies, how far they reach and, for a single body, its facts. Waits for the model.
   * Throws DrawingUnavailable when it cannot be measured. With no shown body `entries` is empty and `low` and `high` are zero.
   * `leftOut`: the bodies the drawing leaves out (leftOutRefs of its sheet).
   */
  async measureTarget(target: DrawingTarget, leftOut: readonly DrawingBodyRef[] = [], signal?: AbortSignal): Promise<MeasuredTarget> {
    const { entries, view } = await this.settled(target, leftOut, signal);
    const zero = { x: 0, y: 0, z: 0 };
    if (entries.length === 0) return { entries, low: zero, high: zero };
    // Before the first wait: the model may be another one after it, and nothing of that one may be kept as this one.
    const state = { bodiesKey: this.stateName(describeBodies(entries, view)), revision: view.revision };
    const single = singleBody(entries);
    const body = single && view.bodies.find((b) => b.id === single.body);
    const facts = body && body.kind !== "mesh" ? await this.askFacts({ body: body.id, meshKey: body.meshKey }, signal) : null;
    const extents = await this.askAnchors(entries, state, (["x", "y", "z"] as const).map((axis): DrawingAnchorRequest => ({ kind: "extent", axis })), signal);
    const [x, y, z] = extents.map((result): DrawingRangeShape => {
      if (result.state !== "ok" || result.shape.kind !== "range") throw new DrawingUnavailable(notBuilt(entries, view));
      return result.shape;
    }) as [DrawingRangeShape, DrawingRangeShape, DrawingRangeShape];
    const low = facts?.min ?? { x: x.low, y: y.low, z: z.low };
    const high = facts?.max ?? { x: x.high, y: y.high, z: z.high };
    return { entries, low, high, ...(facts ? { facts, threads: await this.measureThreads(entries, state, view, facts, signal) } : {}) };
  }

  /** What the texts of holes are read from, the same as for the finished sheet: the facts of a single body, and the threads of all shown ones. Throws DrawingUnavailable. */
  async measureHoles(target: DrawingTarget, leftOut: readonly DrawingBodyRef[] = []): Promise<HoleSource> {
    const { entries, view } = await this.settled(target, leftOut);
    const doc = this.options.document.getSnapshot(), base = { bodies: entries, timeline: doc.timeline, words: this.words(doc.settings) };
    if (entries.length === 0) return { ...base, threads: [] };
    const state = { bodiesKey: this.stateName(describeBodies(entries, view)), revision: view.revision };
    const single = singleBody(entries), body = single && view.bodies.find((b) => b.id === single.body);
    const facts = (body && body.kind !== "mesh" ? await this.askFacts({ body: body.id, meshKey: body.meshKey }) : null) ?? undefined;
    return { ...base, facts, threads: await this.measureThreads(entries, state, view, facts) };
  }

  private async measureThreads(entries: readonly ShownEntry[], state: ModelStamp, view: ModelView, facts: DrawingFactsResult | undefined, signal?: AbortSignal): Promise<SheetThread[]> {
    const { places, shown, built } = threadsShown(this.options.document.getSnapshot(), view, entries);
    // Before a moved body was moved its faces lay elsewhere: those are asked of the bodies by themselves.
    const alone = [...new Set(built.map((f) => f.body))].map((body): ShownEntry => ({ body, name: "", path: [] }));
    const lies = async (of: readonly ShownEntry[], at: ModelStamp, asked: readonly { entry: number; face: string }[]): Promise<Map<string, DrawingShape>> => {
      const results = await this.askAnchors(of, at, asked.map(({ entry, face }) => ({ kind: "face", entry, face })), signal);
      return new Map(results.flatMap((r, i) => (r.state === "ok" ? [[JSON.stringify([asked[i]!.entry, asked[i]!.face]), r.shape] as const] : [])));
    };
    const now = await lies(entries, state, shown);
    const then = await lies(alone, { ...state, bodiesKey: this.stateName(describeBodies(alone, view)) }, built.map(({ body, face }) => ({ entry: alone.findIndex((e) => e.body === body), face })));
    return threadsOnSheet(places, {
      shown: (entry, face) => now.get(JSON.stringify([entry, face])),
      built: (body, face) => then.get(JSON.stringify([alone.findIndex((e) => e.body === body), face])),
      length: (_, face) => facts?.rounds.find((r) => r.faces.includes(face))?.length,
    });
  }

  /** What the engine says to these anchors on the model as it is; an anchor whose body the drawing does not show is lost. Throws DrawingUnavailable. */
  async measureAnchors(target: DrawingTarget, anchors: readonly DrawingAnchor[], leftOut: readonly DrawingBodyRef[] = []): Promise<{ entries: readonly ShownEntry[]; results: DrawingAnchorResult[] }> {
    const { entries, view } = await this.settled(target, leftOut);
    const state = { bodiesKey: this.stateName(describeBodies(entries, view)), revision: view.revision };
    const requests = anchors.map((a) => anchorRequestOf(a, entries));
    const asked = entries.length === 0 ? [] : await this.askAnchors(entries, state, requests.filter((r): r is DrawingAnchorRequest => r !== null));
    let at = 0;
    return { entries, results: requests.map((r) => (r === null || entries.length === 0 ? { state: "lost" } : asked[at++]!)) };
  }

  /** The answers to a dimension that is not stored yet, with the place on its face (AnchorAnswers.spot) as the shown sheet will have it. */
  withSpot(d: SpottedDimension, { sheet, answers }: Pick<SheetInput, "sheet" | "answers">, found: AnchorAnswers): AnchorAnswers {
    const entries: readonly ShownEntry[] = answers.bodies;
    const spot = this.spotOf(d, sheet, { entries, bodiesKey: this.stateName(describeBodies(entries, this.options.model.getView())) }, answers, found.a, found.b);
    return spot ? { ...found, spot } : found;
  }

  /** The bodies of a target as an exploded view shows them, in the model as it is; `moved` false: there is nothing to move apart. Throws DrawingUnavailable. */
  async measureExploded(target: DrawingTarget, leftOut: readonly DrawingBodyRef[], explode: DrawingExplode): Promise<ExplodedParts> {
    const { entries, view } = await this.settled(target, leftOut);
    return this.explode({ target, entries, bodiesKey: this.stateName(describeBodies(entries, view)) }, explode);
  }

  private explode({ target, entries, bodiesKey }: { readonly target: DrawingTarget; readonly entries: readonly ShownEntry[]; readonly bodiesKey: string }, explode: DrawingExplode): ExplodedParts {
    const doc = this.options.document.getSnapshot(), view = this.options.model.getView(), frames = this.jointFrames;
    const key = JSON.stringify([bodiesKey, target, explode]);
    // Not from the whole document: a dimension that is moved does not have the ways worked out again.
    const of = [view.bodies, frames, doc.joints, doc.components, doc.occurrences, doc.timeline];
    const known = this.explodedParts.get(key);
    if (known && of.every((x, i) => x === known.of[i])) return known.parts;
    const { entries: at, ways } = explodedEntries({ doc, target, entries, bodies: view.bodies, frames }, explode);
    const moved = at.some((e, i) => JSON.stringify(e.place) !== JSON.stringify(entries[i]!.place));
    const parts: ExplodedParts = { entries: at, ways, moved, key: this.stateName(describeBodies(at, view)) };
    this.explodedParts.delete(key);
    this.explodedParts.set(key, { of, parts });
    for (const oldest of this.explodedParts.keys()) {
      if (this.explodedParts.size <= MOST_EXPLODED) break;
      this.explodedParts.delete(oldest);
    }
    return parts;
  }

  /** What is seen of the ways of an exploded view. */
  private piecesSeen(parts: ExplodedParts, among: readonly number[] | undefined): readonly GuidePiece[] {
    const kept = among ? undefined : [...this.explodedParts.values()].find((e) => e.parts === parts);
    if (kept?.pieces) return kept.pieces;
    const pieces = parts.ways.length ? guidePieces(basisOf("pictorial"), parts.ways, entriesAmong(parts.entries, among), this.options.model.getView().bodies) : [];
    if (kept) kept.pieces = pieces;
    return pieces;
  }

  /** The faces of a shown body where they lie in the drawing. */
  facesOf(entry: ShownEntry): ChamferFace[] | undefined {
    return chamferFaces(entry, this.options.model.getView().bodies);
  }

  /** Whether two references of one body lie on a flat face that is seen from its edge across this direction: then they have one place in it, however the part changes. */
  onOneLine(entry: ShownEntry, basis: ViewBasis, axis: "horizontal" | "vertical", a: DrawingAnchor, b: DrawingAnchor): boolean {
    const body = this.options.model.getView().bodies.find((x) => x.id === entry.body), names = body ? commonFaces(body, a, b) : [];
    return !!this.facesOf(entry)?.some((f) => f.plane && names.includes(f.name) && Math.abs(Math.abs(toView(basis, f.plane.normal)[axis === "horizontal" ? "u" : "v"]) - 1) < 1e-6);
  }

  /** The faces of the other chamfers of the same step that are as large as this one; empty where that is not certain. */
  alikeChamfers(body: string, face: string): readonly string[] {
    const found = this.options.model.getView().bodies.find((b) => b.id === body);
    return found ? alikeChamfers(found, face) : [];
  }

  /** Whether anything of a target is there to be drawn, in the model as it is. */
  hasBodies(target: DrawingTarget): boolean {
    return shownEntries(this.options.document.getSnapshot(), target, this.options.model.getView()).length > 0;
  }

  /** What a sheet shows now: its target, or for a part whose named body is gone the body that stands for it (targetNow). Throws DrawingUnavailable. */
  async targetOf(drawing: Drawing, sheet: DrawingSheet, signal?: AbortSignal): Promise<DrawingTarget> {
    if (sheet.target?.kind !== "body" || !drawing.parts) return targetOfSheet(drawing, sheet);
    const { view } = await this.settled(null, [], signal);
    const doc = this.options.document.getSnapshot();
    const nameOf = (description: string): string => this.stateName(description);
    const now = (): DrawingTarget | "open" => targetNow({ doc, drawing, sheet, view, equalOf: (key) => this.parts.get(key) }, partsAsk({ doc, drawing, view, nameOf }));
    let target = now();
    if (target === "open") {
      await this.measureParts(() => partsAsk({ doc, drawing, view, nameOf }), signal);
      target = now();
    }
    if (target === "open") throw new DrawingUnavailable({ code: "internal", cause: "An answer of the engine was not kept." });
    return target;
  }

  /** Which bodies of a drawing are the same part, with their true sizes; `ask` is from partsAsk or needsOf. Throws DrawingUnavailable. */
  async measureParts(ask: (view: ModelView, nameOf: (description: string) => string) => PartsAsk, signal?: AbortSignal): Promise<{ bodies: readonly PartBody[]; equal: ReadonlyMap<string, EqualBody> }> {
    const { view } = await this.settled(null, [], signal);
    const wanted = ask(view, (description) => this.stateName(description));
    const known = this.parts.get(wanted.key);
    if (known || wanted.ids.length === 0) return { bodies: wanted.bodies, equal: known ?? new Map() };
    let message: Reply<"drawing.parts">["message"];
    try {
      ({ message } = await this.send({ type: "drawing.parts", bodies: [...wanted.ids] }, null, undefined, signal));
    } catch (error) {
      throw new DrawingUnavailable(problemOf(error));
    }
    const problem = this.takeParts(wanted, message, view);
    if (problem) throw new DrawingUnavailable(problem);
    return { bodies: wanted.bodies, equal: this.parts.get(wanted.key)! };
  }

  /**
   * The face a thickness goes to from a clicked one, and the thickness there: the engine looks through the material at the clicked place `at` (view coordinates). "lost":
   * the face is not there any more. Whatever the engine is not sure of is "unclear" and never a number. Throws DrawingUnavailable.
   */
  async measureThickness(target: DrawingTarget, leftOut: readonly DrawingBodyRef[], looks: MeasuredView, face: Extract<DrawingAnchor, { kind: "face" }>, at: ViewPoint): Promise<{ readonly face: string; readonly value: number } | ThicknessRefusal | "lost"> {
    const { entries, view } = await this.settled(target, leftOut);
    const entry = entryOf(face.at, entries);
    if (entry === undefined) return "lost";
    const { towards, up } = typeof looks === "string" ? basisOf(looks) : looks;
    let message: Reply<"drawing.thickness">["message"];
    try {
      ({ message } = await this.send({ type: "drawing.thickness", ...engineBodies(entries), entry, face: face.face, towards, up, u: at.u, v: at.v }, null));
    } catch (error) {
      throw new DrawingUnavailable(problemOf(error));
    }
    if (message.revision !== view.revision) throw new DrawingUnavailable(CHANGED_MEANWHILE);
    const { thickness } = message;
    switch (thickness.state) {
      case "ok":
        // A slanted or curved other side has a length at this one place, but no thickness.
        return thickness.flat && thickness.parallel ? { face: thickness.face, value: thickness.distance } : "noOpposite";
      case "lost":
        return "lost";
      case "notBuilt":
        throw new DrawingUnavailable({ code: "not_built", cause: "The body of the clicked face was not built.", names: [entries[entry]!.name] });
      case "split":
        return "unclear";
      case "unclear":
        return thickness.reason === "notFlat" || thickness.reason === "noOpposite" ? thickness.reason : "unclear";
    }
  }

  /**
   * Where bodies can be seen in one view, by their places among the shown ones. `among`: the places of the bodies the view shows, when it leaves some out (shownIn); none of
   * the others is asked for. `explode`: of an exploded view. Throws DrawingUnavailable.
   */
  async measureSpots(
    target: DrawingTarget,
    leftOut: readonly DrawingBodyRef[],
    { view, among, explode }: { readonly view: PlainViewKind; readonly among?: readonly number[] | undefined; readonly explode?: DrawingExplode | undefined },
    of: readonly number[],
    signal?: AbortSignal,
  ): Promise<Map<number, DrawingSpot>> {
    const { entries, view: model } = await this.settled(target, leftOut, signal);
    const bodiesKey = this.stateName(describeBodies(entries, model));
    const parts = explode && this.explode({ target, entries, bodiesKey }, explode), moved = parts?.moved ? parts : undefined;
    const keyOf = (entry: number): string => spotKey(bodiesKey, { view, entry, ...(among ? { among } : {}), ...(moved ? { moved } : {}) });
    const wanted = among ? of.filter((e) => among.includes(e)) : of;
    const found = new Map(wanted.flatMap((entry) => (this.spots.has(keyOf(entry)) ? [[entry, this.spots.get(keyOf(entry))!] as const] : [])));
    for (let open = wanted.filter((e) => !found.has(e)); open.length > 0; open = open.slice(MAX_DRAWING_BALLOONS)) {
      const part = open.slice(0, MAX_DRAWING_BALLOONS);
      let message: Reply<"drawing.spots">["message"];
      try {
        ({ message } = await this.send({ type: "drawing.spots", ...engineBodies(entriesAmong(moved?.entries ?? entries, among)), ...VIEW_DIRECTIONS[view], of: placesAmong(part, among) }, null, undefined, signal));
      } catch (error) {
        throw new DrawingUnavailable(problemOf(error));
      }
      if (message.revision !== model.revision) throw new DrawingUnavailable(CHANGED_MEANWHILE);
      if (message.spots.length !== part.length) throw new DrawingUnavailable({ code: "broken_answer", cause: "drawing.spots answered another number of bodies than asked." });
      part.forEach((entry, i) => {
        found.set(entry, message.spots[i]!);
        this.keepSpot(keyOf(entry), message.spots[i]!);
      });
    }
    return found;
  }

  /**
   * One sheet, calculated to the end without showing it: for the PDF of a whole drawing, and for a command that has to know where things are. The drawing need not be in
   * the document yet. Throws DrawingUnavailable when anything of it cannot be calculated, when it shows no body (nothing_shown), and when the document changes meanwhile.
   * `fill`: the filled views are filled as well, for an output, which keeps the pictures of all its sheets in this map; without it they have their lines alone.
   */
  async sheetAhead(drawing: Drawing, sheet: DrawingSheet, signal?: AbortSignal, fill?: Map<string, ShadePicture>): Promise<{ input: SheetInput; pages: SheetScene[] }> {
    const doc = this.options.document.getSnapshot();
    this.loadFont();
    await this.measuring;
    await Promise.all(offeredLanguages.map(loadCatalogue)).catch(() => undefined);
    const { view } = await this.settled(null, [], signal);
    const same = (): void => {
      if (this.options.document.getSnapshot() !== doc || this.options.model.getView().revision !== view.revision) throw new DrawingUnavailable(CHANGED_MEANWHILE);
    };
    // The answers to one round can lead to another one: a section waits for what its cutting line hangs on.
    let needs = this.needsOf(drawing, sheet);
    const tried = new Set<string>();
    for (;;) {
      same();
      this.aheadBodies = needs.bodiesKey;
      // What failed before, for this sheet or the shown one, is tried once more.
      for (const key of allKeys(needs)) if (!tried.has(key)) this.failures.delete(key);
      const open = this.missing(needs);
      if (open.length === 0) break;
      for (const key of open) tried.add(key);
      const job: Job = { bodiesKey: needs.bodiesKey, cancelled: false, requestId: null };
      const stop = (): void => {
        job.cancelled = true;
        if (job.requestId !== null) this.options.link.cancel(job.requestId);
      };
      signal?.addEventListener("abort", stop, { once: true });
      try {
        await this.askAll(job, needs, () => {
          job.requestId = null;
        });
      } finally {
        signal?.removeEventListener("abort", stop);
      }
      stopWhenAborted(signal);
      const next = this.needsOf(drawing, sheet);
      // Something that is neither there nor failed after it was asked would be asked for ever.
      if (this.missing(next).some((key) => tried.has(key))) throw new DrawingUnavailable({ code: "internal", cause: "An answer of the engine was not kept." });
      needs = next;
    }
    if (showsNothing(sheet, needs)) throw new DrawingUnavailable(NOTHING_SHOWN);
    const { input: plain, problem } = this.assemble(drawing, sheet, needs, "ready", false);
    if (problem || !plain) throw new DrawingUnavailable(problem ?? { code: "internal", cause: "The sheet could not be built." });
    const input = fill ? await this.filled(plain, needs, fill, signal) : plain;
    same();
    try {
      return { input, pages: buildPages(input) };
    } catch (error) {
      throw new DrawingUnavailable({ code: "internal", cause: `The sheet could not be built: ${error instanceof Error ? error.message : String(error)}` });
    }
  }

  /**
   * What a sketch on a view can hold on to, and how one that is there lies on the part as it is now. Everything else on the sheet is left aside. Throws DrawingUnavailable,
   * also when the view shows nothing.
   */
  async measureSketchGround(drawing: Drawing, sheet: DrawingSheet, id: string, stored?: DrawingSheetSketch): Promise<SketchGround> {
    const own = sheet.views.find((v) => v.id === id);
    // The view is measured also when it is off. The others stay, as all views together say which bodies the sheet shows, and those it does not need cost nothing while off.
    const views = sheet.views.map((v) => {
      if (v.id !== id) return isPlainView(v) || v.id === own?.from ? v : { ...v, off: true as const };
      const { off: _off, ...on } = v;
      return on;
    });
    const { id: sheetId, paper, landscape, size, scale, target, title } = sheet;
    const only: DrawingSheet = { id: sheetId, paper, landscape, ...(size ? { size } : {}), ...(scale ? { scale } : {}), ...(target ? { target } : {}), title, notes: [], views, dimensions: [], ...(stored ? { sketches: [stored] } : {}) };
    const { input, pages } = await this.sheetAhead(drawing, only);
    const frame = frameOf(input, pages[0]!, id);
    if (!frame) throw new DrawingUnavailable(NOTHING_SHOWN);
    const now = input.answers.sketches?.get(stored?.id ?? ""), common = now ? { now } : {};
    const offered = offeredRefs(pages[0]!.marks, id, input.answers.bodies, this.options.model.getView().bodies);
    if (offered.length > MOST_OFFERED_REFS) return { ...common, edges: [], edgesLeftOut: offered.length };
    const { results } = await this.measureAnchors(await this.targetOf(drawing, sheet), offered.map((o) => o.anchor), leftOutRefs(only));
    return { ...common, edges: namedRefs(offered, results, frame.basis, frame.papers.model, stored?.refs ?? []) };
  }

  /** The input of an output with its fillings, which are put into `held`. */
  private async filled(input: SheetInput, needs: SheetNeeds, held: Map<string, ShadePicture>, signal: AbortSignal | undefined): Promise<SheetInput> {
    const plans = this.shadePlans(input, needs), { shades } = this;
    if (plans.size === 0) return input;
    // What failed before is tried once more, as the lines are.
    shades?.retry();
    const answers = new Map<string, ShadeAnswer>();
    let bytes = [...held.values()].reduce((n, p) => n + p.rgb.byteLength, 0);
    for (const [view, plan] of plans) {
      const known = "refused" in plan ? undefined : held.get(plan.key);
      let answer: ShadeAnswer = known ? { state: "ok", key: known.key, columns: known.columns, rows: known.rows } : { state: "none", reason: "failed" };
      if (!known && !("refused" in plan) && bytes + 3 * plan.columns * plan.rows > MOST_HELD_SHADES) answer = { state: "none", reason: "tooMany" };
      else if (!known && shades) {
        let made: Awaited<ReturnType<ShadeStore["make"]>>;
        try {
          made = await shades.make(plan, signal);
        } catch (error) {
          stopWhenAborted(signal);
          throw error;
        }
        if (made.state === "ok") {
          const { picture } = made;
          held.set(picture.key, picture);
          bytes += picture.rgb.byteLength;
          answer = { state: "ok", key: picture.key, columns: picture.columns, rows: picture.rows };
        } else answer = made;
      }
      answers.set(view, answer);
    }
    return { ...input, answers: { ...input.answers, shades: answers } };
  }

  /** What the filled views of a sheet are made from, as soon as their lines are there; none for a sheet without such a view. */
  private shadePlans({ sheet, answers, ...rest }: SheetInput, needs: SheetNeeds): Map<string, ShadePlanned> {
    const filled = sheet.views.filter((v) => v.shaded && !v.off && answers.views.get(v.id)?.box && answers.views.get(v.id)!.trust !== "none");
    if (filled.length === 0) return new Map();
    const input: SheetInput = { ...rest, sheet, answers }, scale = sheetScale(input), views = new Map<string, ShadeViewInput>();
    for (const view of filled) {
      const lines = answers.views.get(view.id)!, moved = needs.exploded.get(view.id);
      views.set(view.id, {
        basis: basisOf("pictorial"),
        box: lines.box!,
        factor: factorOf(view.scale ?? scale),
        entries: moved?.moved ? moved.entries : needs.entries,
        skip: new Set([...omittedEntries(view, needs.entries), ...lines.leftOut.map((l) => l.entry)]),
      });
    }
    return planShades(this.options.document.getSnapshot(), this.options.model.getView().bodies, views);
  }

  /**
   * Every sheet of a drawing in its order, calculated one after another, for one PDF of all of them. A sheet that cannot be calculated has a `problem` and no pages: it has to be
   * said before the file is saved. cancel() ends it, and then it throws DrawingUnavailable (cancelled), as it does when the model or the drawing changes meanwhile.
   */
  allSheets(id: string): Promise<SheetAhead[]> {
    return this.making(async (signal, progress) => {
      const drawing = drawingById(this.options.document.getSnapshot(), id);
      if (!drawing) throw new DrawingUnavailable({ code: "nothing_shown", cause: "The drawing is gone." });
      const out: SheetAhead[] = [], held = new Map<string, ShadePicture>();
      for (const [i, sheet] of drawing.sheets.entries()) {
        progress(i, drawing.sheets.length);
        if (drawingById(this.options.document.getSnapshot(), id) !== drawing) throw new DrawingUnavailable(CHANGED_MEANWHILE);
        try {
          out.push({ sheet, pages: (await this.sheetAhead(drawing, sheet, signal, held)).pages, shades: held });
        } catch (error) {
          stopWhenAborted(signal);
          if (!(error instanceof DrawingUnavailable) || error.problem.code === "cancelled" || error.problem.cause === CHANGED_MEANWHILE.cause) throw error;
          out.push({ sheet, pages: [], problem: error.problem });
        }
      }
      progress(drawing.sheets.length, drawing.sheets.length);
      return out;
    });
  }

  format(doc: HalfCubeDocument): SheetInput["format"] {
    return { settings: doc.settings, decimalComma: this.texts.getState().decimalComma };
  }

  /** The same for the document as it is. */
  formatNow(): SheetInput["format"] {
    return this.format(this.options.document.getSnapshot());
  }

  /** The number of the first page of a sheet and all pages of its drawing, as they are now. Undefined: the sheet is one of as many pages as there are sheets. */
  private pagesOf(drawing: Drawing, sheet: DrawingSheet, listed: Listed | undefined, words: SheetWords, measure: MeasureText): SheetInput["pages"] {
    const at = drawing.sheets.findIndex((s) => s.list === true);
    const list = drawing.sheets[at];
    if (!list || !listed) return undefined;
    const doc = this.options.document.getSnapshot();
    const own = (listed.pages ??= listPageCount({ sheet: list, rows: listed.rows, projection: projectionOf(doc.settings), defaults: partTexts(doc, drawing.target, [], drawing.name), words, list: listed.words, measure, firstPage: at + 1, format: this.format(doc), stamp: { words: words.stamp!, revisions: drawing.revisions } }));
    const index = drawing.sheets.findIndex((s) => s.id === sheet.id);
    return { first: index + 1 + (index > at ? own - 1 : 0), count: drawing.sheets.length - 1 + own };
  }

  /** The parts list of a drawing, worked out once for all its sheets: with thousands of parts it takes longer than everything else on the sheet of one part. */
  private listed(drawing: Drawing, bodies: readonly PartBody[], equal: ReadonlyMap<string, EqualBody>): Listed {
    const doc = this.options.document.getSnapshot(), { t, decimalComma } = this.texts.getState();
    const of = [drawing, doc, this.options.model.getView(), equal, t, decimalComma, this.measure];
    if (this.lastListed && of.every((x, i) => x === this.lastListed!.of[i])) return this.lastListed;
    const list = listRows({ parts: drawing.parts ?? [], bodies, equal });
    const names = new Map(bodies.map((b) => [b.id, b.name]));
    this.lastListed = { of, rows: list.rows, unread: list.unread.map((id) => names.get(id) ?? id), words: listWords(t, doc.settings) };
    return this.lastListed;
  }

  private async askAnchors(entries: readonly ShownEntry[], state: ModelStamp, requests: readonly DrawingAnchorRequest[], signal?: AbortSignal): Promise<DrawingAnchorResult[]> {
    if (requests.length === 0) return [];
    const keys = requests.map((r) => anchorKey(state.bodiesKey, r));
    const missing = [...new Map(requests.map((r, i) => [keys[i]!, r])).entries()].filter(([key]) => !this.anchors.has(key));
    const answers = new Map(keys.filter((key) => this.anchors.has(key)).map((key) => [key, this.anchors.get(key)!]));
    if (missing.length > 0) {
      let message: Reply<"drawing.anchors">["message"];
      try {
        ({ message } = await this.send({ type: "drawing.anchors", ...engineBodies(entries), anchors: missing.map(([, r]) => r) }, null, undefined, signal));
      } catch (error) {
        throw new DrawingUnavailable(problemOf(error));
      }
      if (message.revision !== state.revision) throw new DrawingUnavailable(CHANGED_MEANWHILE);
      if (message.anchors.length !== missing.length) throw new DrawingUnavailable({ code: "broken_answer", cause: "drawing.anchors answered another number of places than asked." });
      missing.forEach(([key], i) => {
        answers.set(key, message.anchors[i]!);
        this.remember(key, message.anchors[i]!);
      });
    }
    return keys.map((key) => answers.get(key)!);
  }

  private async askFacts({ body, meshKey }: { body: string; meshKey: string }, signal?: AbortSignal): Promise<DrawingFactsResult | null> {
    const key = factsKey(meshKey);
    const known = this.facts.get(key);
    if (known !== undefined) return known;
    let message: Reply<"drawing.facts">["message"];
    try {
      ({ message } = await this.send({ type: "drawing.facts", body }, null, undefined, signal));
    } catch (error) {
      // A mesh body and a body that was not built have no facts; the outer sizes are all there is then.
      if (error instanceof EngineCommandError && (error.code === "unsuitable_body" || error.code === "unknown_body" || error.code === "answer_too_large" || error.code === "limit_exceeded")) {
        this.keepFacts(key, null);
        return null;
      }
      throw new DrawingUnavailable(problemOf(error));
    }
    if (message.meshKey !== meshKey) throw new DrawingUnavailable(CHANGED_MEANWHILE);
    this.keepFacts(key, message);
    return message;
  }

  private keepFacts(key: string, facts: DrawingFactsResult | null): void {
    this.facts.delete(key);
    this.facts.set(key, facts);
    for (const oldest of this.facts.keys()) {
      if (this.facts.size <= MOST_FACTS) break;
      this.facts.delete(oldest);
    }
  }

  /** The shown bodies of a target once the model has caught up with the document; none for no target. */
  private async settled(target: DrawingTarget | null, leftOut: readonly DrawingBodyRef[], signal?: AbortSignal): Promise<{ entries: ShownEntry[]; view: ModelView }> {
    stopWhenAborted(signal);
    await new Promise<void>((resolve, reject) => {
      let off = () => {};
      const stop = (): void => {
        off();
        reject(new DrawingUnavailable(CANCELLED));
      };
      signal?.addEventListener("abort", stop, { once: true });
      const check = (): void => {
        const at = this.modelState();
        // A rebuild under way is waited for. A model that stands still without being up to date (held, or cancelled) would be waited for for ever.
        if (at === "waiting" && this.options.model.getView().pending) return;
        off();
        signal?.removeEventListener("abort", stop);
        if (at === "ready") resolve();
        else reject(new DrawingUnavailable(at === "waiting" ? { code: "model_busy", cause: "The model is not up to date with the document." } : at));
      };
      off = this.options.model.subscribe(check);
      check();
    });
    const view = this.options.model.getView();
    return { entries: target ? shownEntries(this.options.document.getSnapshot(), target, view, leftOut) : [], view };
  }

  // ---------------------------------------------------------------------------------------------- the open drawing

  private documentChanged(): void {
    if (this.options.document.lastChange === "load") this.anotherDocument();
    this.update();
  }

  /** Another document: its ids mean other things, and the drawing that was open is not in it. */
  private anotherDocument(): void {
    this.documentId = this.options.document.getSnapshot().documentId;
    this.abort();
    this.maker?.control.abort();
    this.shown = null;
    this.chosen = null;
    this.parts.clear();
    this.spots.clear();
    this.lines.clear();
    this.lineBytes = 0;
    this.bodyStates.clear();
    this.anchors.clear();
    this.facts.clear();
    this.solved.clear();
    this.explodedParts.clear();
    this.failures.clear();
    this.forgetLast();
  }

  private forgetLast(): void {
    this.lastLines.clear();
    this.lastAnchors.clear();
    this.lastSketches.clear();
    this.lastFacts = null;
    this.lastParts = null;
    this.lastListed = null;
  }

  private loadFont(): void {
    const load = this.options.measure;
    if (this.measure || this.measuring) return;
    if (!load) {
      this.fontProblem = { code: "font", cause: "No font to measure the texts of the sheet with." };
      return;
    }
    this.measuring = load().then(
      (measure) => {
        this.measure = measure;
        this.measuring = null;
        this.update();
      },
      (error: unknown) => {
        this.fontProblem = { code: "font", cause: `The font of the sheet could not be read: ${error instanceof Error ? error.message : String(error)}` };
        this.measuring = null;
        this.update();
      },
    );
  }

  /** Whether the engine's model is the one of the document. */
  private modelState(): "ready" | "waiting" | DrawingProblem {
    if (!this.options.link.isReady()) return { code: "engine_down", cause: "The engine is not running." };
    const view = this.options.model.getView();
    if (view.pending || view.purpose === "preview") return "waiting";
    if (view.error) return { code: "model_failed", cause: view.error.message };
    const shown = this.options.model.shownDocument();
    if (view.purpose === "commit" && shown && sameModelInput(shown, this.options.document.getSnapshot())) return "ready";
    // Nothing is computed and nothing is coming: the user cancelled the rebuild.
    if (view.purpose === null && shown !== null) return { code: "model_cancelled", cause: "The rebuild of the model was cancelled." };
    return "waiting";
  }

  private drawing(): Drawing | undefined {
    return this.shown === null ? undefined : drawingById(this.options.document.getSnapshot(), this.shown);
  }

  /** A short name for bodies in the state they are in. It stands in the key of every answer, so the description itself, megabytes for a large assembly, must not. */
  private stateName(description: string): string {
    const name = this.bodyStates.get(description) ?? `s${++this.bodyStateCount}`;
    // Used again: it is the newest. A state whose name was dropped gets a new one, and its answers are asked for again.
    this.bodyStates.delete(description);
    this.bodyStates.set(description, name);
    for (const oldest of this.bodyStates.keys()) {
      if (this.bodyStates.size <= MOST_BODY_STATES) break;
      // The caches keep the answers of these two by their names.
      const old = this.bodyStates.get(oldest);
      if (old !== this.currentBodies && old !== this.aheadBodies) this.bodyStates.delete(oldest);
    }
    return name;
  }

  private needs(): SheetNeeds | null {
    const drawing = this.drawing();
    return drawing ? this.needsOf(drawing, this.sheetNow(drawing)) : null;
  }

  private needsOf(drawing: Drawing, sheet: DrawingSheet): SheetNeeds {
    const doc = this.options.document.getSnapshot();
    return needsOf({ doc, drawing, sheet, view: this.options.model.getView(), nameOf: (description) => this.stateName(description), answerOf: (key) => this.anchors.get(key), equalOf: (key) => this.parts.get(key), explode: (of, explode) => this.explode(of, explode) });
  }

  private has(key: string): boolean {
    return this.anchors.has(key) || this.facts.has(key) || this.parts.has(key) || this.lines.has(key) || this.spots.has(key) || this.solved.has(key);
  }

  /** The keys of what is needed and neither there nor failed. */
  private missing(needs: SheetNeeds): string[] {
    return allKeys(needs).filter((key) => !this.has(key) && !this.failures.has(key));
  }

  private abort(): void {
    const job = this.job;
    this.job = null;
    this.progress = null;
    if (!job) return;
    job.cancelled = true;
    if (job.requestId !== null) this.options.link.cancel(job.requestId);
  }

  /** Looks at what changed: cancels what nobody needs any more, asks for what is missing and builds the sheet again. */
  private update(): void {
    if (this.disposed) return;
    // The model reports a new document before this service hears of it.
    if (this.options.document.getSnapshot().documentId !== this.documentId) this.anotherDocument();
    const drawing = this.drawing();
    if (!drawing) {
      this.abort();
      this.shades?.want([]);
      this.set(this.shown === null ? CLOSED : { ...CLOSED, drawing: this.shown });
      return;
    }
    const model = this.modelState();
    const sheet = this.sheetNow(drawing);
    const needs = this.needsOf(drawing, sheet);
    this.currentBodies = needs.bodiesKey;
    // An undo or a deleted sheet changes the shown one too, and a part whose body is gone goes on with another one.
    const of = JSON.stringify([drawing.id, sheet.id, needs.target]);
    if (of !== this.lastOf) this.forgetLast();
    this.lastOf = of;
    this.forgetFailures(needs);
    if (this.job && (model !== "ready" || this.job.bodiesKey !== needs.bodiesKey)) this.abort();
    if (model === "ready" && !this.job && this.missing(needs).length > 0) {
      const job: Job = { bodiesKey: needs.bodiesKey, cancelled: false, requestId: null };
      this.job = job;
      void this.run(job, needs);
    }
    this.publish(drawing, sheet, needs, model);
  }

  private async run(job: Job, needs: SheetNeeds): Promise<void> {
    try {
      await this.askAll(job, needs, () => {
        job.requestId = null;
        this.update();
      });
    } catch (error) {
      // Nothing here is meant to throw; a fault of the program ends as a problem, not as a sheet that waits for ever.
      if (!job.cancelled) this.fail(this.missing(needs), { code: "internal", cause: error instanceof Error ? error.message : String(error) });
    }
    if (job.cancelled) return;
    this.job = null;
    this.progress = null;
    this.update();
  }

  private forgetFailures(needs: SheetNeeds): void {
    if (this.failures.size <= MOST_FAILURES) return;
    const needed = new Set(allKeys(needs));
    for (const key of this.failures.keys()) if (!needed.has(key)) this.failures.delete(key);
  }

  private fail(keys: readonly string[], problem: DrawingProblem): void {
    for (const key of keys) this.failures.set(key, problem);
  }

  /** Sends one request. For a job its id is noted, so that it can be cancelled; else `signal` cancels it. */
  private send<C extends CommandInput>(command: C, job: Job | null, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Reply<C["type"]>> {
    stopWhenAborted(signal);
    const { id, reply } = this.options.link.request(command, {
      timeoutMs: command.type === "sketch.solve" ? SKETCH_SOLVE_TIMEOUT_MS : MODEL_STALL_TIMEOUT_MS,
      // The solver cannot stop in the middle of a solve, so one that takes long is offered to the user to cancel, like the solve of an open sketch.
      ...(command.type === "sketch.solve" ? { busy: { kind: "other" as const } } : {}),
      ...(onProgress
        ? {
            onProgress: (m) => {
              if (m.type === "progress") onProgress(m.done, m.total);
            },
          }
        : {}),
    });
    if (job) job.requestId = id;
    if (!signal) return reply;
    const stop = (): void => this.options.link.cancel(id);
    signal.addEventListener("abort", stop, { once: true });
    return reply.finally(() => signal.removeEventListener("abort", stop));
  }

  /** The requests of one job, the quick ones first: places of dimensions, facts, equal parts, then lines in small groups, sections one by one, and visible places. */
  private async askAll(job: Job, needs: SheetNeeds, step: () => void): Promise<void> {
    const { entries } = needs;
    const shownBodies = engineBodies(entries);
    const expected = new Map(this.options.model.getView().bodies.map((b) => [b.id, b.meshKey]));
    // A job is cancelled when the model changes; an answer of another revision to a job that still runs is not to be trusted.
    const { revision } = this.options.model.getView();
    /** A crash, a refusal or a cancel ends the job: what is left is as good as failed. */
    const over = (error: unknown): boolean => {
      const problem = problemOf(error);
      if (problem.code !== "engine_crashed" && problem.code !== "engine_refused" && problem.code !== "cancelled") return false;
      this.fail(this.missing(needs), problem);
      return true;
    };
    const progress = (done: number, total: number): void => {
      if (job.cancelled || this.job !== job) return;
      this.progress = { done, total };
      this.set({ ...this.state, progress: this.progress });
    };

    const allPlaces = [...needs.anchors].filter(([key]) => !this.anchors.has(key) && !this.failures.has(key)).map(([key, request]) => ({ key, request }));
    // The faces of threads as they were built: the same bodies, each once and in its own coordinates.
    const builtBodies = [...new Set([...needs.built.values()].map((f) => f.body))];
    const allBuilt = [...needs.built].filter(([key]) => !this.anchors.has(key) && !this.failures.has(key)).map(([key, f]) => ({ key, request: { kind: "face", entry: builtBodies.indexOf(f.body), face: f.face } satisfies DrawingAnchorRequest }));
    const inParts = <T>(list: readonly T[]): T[][] => Array.from({ length: Math.ceil(list.length / MAX_DRAWING_ANCHORS) }, (_, i) => list.slice(i * MAX_DRAWING_ANCHORS, (i + 1) * MAX_DRAWING_ANCHORS));
    for (const { of, places } of [...inParts(allPlaces).map((places) => ({ of: shownBodies, places })), ...inParts(allBuilt).map((places) => ({ of: { bodies: builtBodies }, places }))]) {
      const keys = places.map(({ key }) => key);
      try {
        const { message } = await this.send({ type: "drawing.anchors", ...of, anchors: places.map(({ request }) => request) }, job);
        if (job.cancelled) return;
        if (message.revision !== revision) this.fail(keys, { code: "broken_answer", cause: "drawing.anchors answered for another state of the model." });
        else if (message.anchors.length !== places.length) this.fail(keys, { code: "broken_answer", cause: "drawing.anchors answered another number of places than asked." });
        else keys.forEach((key, i) => this.remember(key, message.anchors[i]!));
      } catch (error) {
        if (job.cancelled || over(error)) return;
        this.fail(keys, problemOf(error));
      }
      step();
      if (job.cancelled) return;
    }

    for (const [key, { sketch, refs }] of needs.solves) {
      if (this.solved.has(key) || this.failures.has(key)) continue;
      try {
        const { message } = await this.send({ type: "sketch.solve", sketch, plane: { kind: "originPlane", plane: "xy" }, projected: projectedOfRefs(refs), diagnose: true, profiles: false }, job);
        if (job.cancelled) return;
        const holds = message.status === "solved" && !Object.values(message.constraints).includes("lost");
        this.keepSolved(key, holds ? unlessMoved(sketch, applySolved(sketch, message)) : null);
      } catch (error) {
        if (job.cancelled || over(error)) return;
        // The engine says no to this one sketch: the rest of the sheet is drawn all the same.
        if (error instanceof EngineCommandError && error.code !== "unsupported_command") this.keepSolved(key, null);
        else this.fail([key], problemOf(error));
      }
      step();
      if (job.cancelled) return;
    }

    const wanted = needs.facts;
    if (wanted && !this.facts.has(factsKey(wanted.meshKey)) && !this.failures.has(factsKey(wanted.meshKey))) {
      try {
        const { message } = await this.send({ type: "drawing.facts", body: wanted.body }, job);
        if (job.cancelled) return;
        if (message.meshKey === wanted.meshKey) this.keepFacts(factsKey(wanted.meshKey), message);
        else this.fail([factsKey(wanted.meshKey)], { code: "broken_answer", cause: "drawing.facts answered for another state of the model." });
      } catch (error) {
        if (job.cancelled || over(error)) return;
        // Without facts the sheet is drawn from the views alone; only an engine that says why not ends here.
        if (error instanceof EngineCommandError && error.code !== "unsupported_command") this.keepFacts(factsKey(wanted.meshKey), null);
        else this.fail([factsKey(wanted.meshKey)], problemOf(error));
      }
      step();
      if (job.cancelled) return;
    }

    const { parts } = needs;
    if (parts && parts.ids.length > 0 && !this.parts.has(parts.key) && !this.failures.has(parts.key)) {
      try {
        const { message } = await this.send({ type: "drawing.parts", bodies: [...parts.ids] }, job, progress);
        if (job.cancelled) return;
        const problem = this.takeParts(parts, message, this.options.model.getView());
        if (problem) this.fail([parts.key], problem);
      } catch (error) {
        if (job.cancelled || over(error)) return;
        this.fail([parts.key], problemOf(error));
      }
      if (this.job === job) this.progress = null;
      step();
      if (job.cancelled) return;
    }

    const edges = this.options.model.getView().bodies.reduce((n, b) => n + b.edges.length * entries.filter((e) => e.body === b.id).length, 0);
    const size = edges > MANY_EDGES ? 1 : VIEWS_AT_ONCE;
    const left = [...needs.views].filter(([key]) => !this.lines.has(key) && !this.failures.has(key));
    // Views that show the same bodies go together.
    const together = new Map<string, PlainAsk[]>();
    for (const [key, ask] of left) if (ask.kind !== "section" && ask.kind !== "bent") together.set(groupKey(ask), [...(together.get(groupKey(ask)) ?? []), [key, ask]]);
    const groups = [...together.values()].flatMap((open) => Array.from({ length: Math.ceil(open.length / size) }, (_, i) => open.slice(i * size, (i + 1) * size)));
    for (let group = groups.shift(); group; group = groups.shift()) {
      try {
        const { among, moved } = group[0]![1];
        const request = { type: "drawing.views" as const, ...engineBodies(entriesAmong(moved?.entries ?? entries, among)), views: group.map(([, ask]) => (ask.kind === "plain" ? viewRequestOf(ask.view) : ask.request)) };
        const answer = await this.send(request, job, progress);
        if (job.cancelled) return;
        this.takeViews(group, answer, expected);
      } catch (error) {
        if (job.cancelled || over(error)) return;
        const problem = problemOf(error);
        // Several views together can be too much where one alone is not.
        if (problem.code === "too_large" && group.length > 1) groups.unshift(...group.map((one) => [one]));
        else this.fail(group.map(([key]) => key), problem);
      }
      if (this.job === job) this.progress = null;
      step();
      if (job.cancelled) return;
    }

    const cutOnce = ({ whole: uncut, ...cut }: SectionRequest, among: readonly number[] | undefined): Promise<Reply<"drawing.section">> => {
      const whole = placesAmong(uncut ?? [], among);
      return this.send({ type: "drawing.section", ...engineBodies(entriesAmong(entries, among)), ...cut, ...(whole.length ? { whole } : {}) }, job, progress);
    };
    for (const [key, ask] of left) {
      if (ask.kind !== "section" && ask.kind !== "bent") continue;
      try {
        const answer = await cutOnce(ask.kind === "bent" ? ask.request.first : ask.request, ask.among);
        if (job.cancelled) return;
        const first = this.readCut(key, answer, expected, ask.among);
        if (first && ask.kind === "section") this.keep(key, first.lines, first.bytes);
        else if (first && ask.kind === "bent") {
          // Without its first part there is no section, and the second one takes as long again.
          const answered = first.lines.trust === "none" ? answer : await cutOnce(ask.request.second, ask.among);
          if (job.cancelled) return;
          const second = answered === answer ? first : this.readCut(key, answered, expected, ask.among);
          if (second) this.keep(key, joinBent(first.lines, second.lines, ask.request.join, ask.request.first.whole), first.bytes + (second === first ? 0 : second.bytes));
        }
      } catch (error) {
        if (job.cancelled || over(error)) return;
        this.fail([key], problemOf(error));
      }
      if (this.job === job) this.progress = null;
      step();
      if (job.cancelled) return;
    }

    const wantedSpots = [...needs.spots].filter(([key]) => !this.spots.has(key) && !this.failures.has(key));
    const spotGroup = (s: SpotAsk): string => `${s.view}${groupKey(s)}`;
    for (const group of new Set(wantedSpots.map(([, s]) => spotGroup(s)))) {
      const of = wantedSpots.filter(([, s]) => spotGroup(s) === group);
      const { view, among, moved } = of[0]![1];
      const keys = of.map(([key]) => key);
      try {
        const { message } = await this.send({ type: "drawing.spots", ...engineBodies(entriesAmong(moved?.entries ?? entries, among)), ...VIEW_DIRECTIONS[view], of: placesAmong(of.map(([, s]) => s.entry), among) }, job, progress);
        if (job.cancelled) return;
        if (message.revision !== revision || message.spots.length !== of.length) this.fail(keys, { code: "broken_answer", cause: "drawing.spots answered for another state of the model or another number of bodies." });
        else keys.forEach((key, i) => this.keepSpot(key, message.spots[i]!));
      } catch (error) {
        if (job.cancelled || over(error)) return;
        this.fail(keys, problemOf(error));
      }
      if (this.job === job) this.progress = null;
      step();
      if (job.cancelled) return;
    }
  }

  /** Keeps an answer of drawing.parts; a problem when it is not about the bodies as they are. */
  private takeParts(ask: PartsAsk, message: Reply<"drawing.parts">["message"], view: ModelView): DrawingProblem | null {
    const expected = new Map(view.bodies.map((b) => [b.id, b.meshKey]));
    if (message.revision !== view.revision || message.bodies.some((b) => expected.get(b.body) !== b.meshKey)) return { code: "broken_answer", cause: "drawing.parts answered for another state of the model." };
    this.parts.delete(ask.key);
    this.parts.set(ask.key, equalBodies(ask.ids, message.bodies));
    for (const oldest of this.parts.keys()) {
      if (this.parts.size <= MOST_PARTS) break;
      this.parts.delete(oldest);
    }
    return null;
  }

  /** The lines of an answer of drawing.section and how much room they take; null when it cannot be used, which is then noted as the failure of `key`. */
  private readCut(key: string, answer: Reply<"drawing.section">, expected: ReadonlyMap<string, string>, among: readonly number[] | undefined): { lines: SectionLines; bytes: number } | null {
    if (answer.message.bodies.some((stamp) => expected.get(stamp.body) !== stamp.meshKey)) {
      this.fail([key], { code: "broken_answer", cause: "drawing.section answered for another state of the model." });
      return null;
    }
    try {
      const lines = linesAmong(readSection(answer.message, answer.payload ?? new ArrayBuffer(0)), among);
      const curves = lines.lines.length + [...lines.areas, ...lines.covers].reduce((n, a) => n + a.border.length, 0);
      return { lines, bytes: (answer.payload?.byteLength ?? 0) + answer.message.names.reduce((n, name) => n + 2 * name.length, 0) + 200 * curves };
    } catch (error) {
      this.fail([key], { code: "broken_answer", cause: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  private keepSolved(key: string, sketch: SketchData | null): void {
    this.solved.delete(key);
    this.solved.set(key, sketch);
    for (const oldest of this.solved.keys()) {
      if (this.solved.size <= MOST_SOLVED) break;
      this.solved.delete(oldest);
    }
  }

  private keepSpot(key: string, spot: DrawingSpot): void {
    this.makeRoom(this.spots);
    this.spots.set(key, spot);
  }

  private takeViews(group: readonly PlainAsk[], answer: Reply<"drawing.views">, expected: ReadonlyMap<string, string>): void {
    const keys = group.map(([key]) => key);
    // Lines of another state of a body than the one shown would be taken for the right ones.
    if (answer.message.bodies.some((stamp) => expected.get(stamp.body) !== stamp.meshKey)) return this.fail(keys, { code: "broken_answer", cause: "drawing.views answered for another state of the model." });
    let views: ViewLines[];
    try {
      views = readViews(answer.message, answer.payload ?? new ArrayBuffer(0));
    } catch (error) {
      return this.fail(keys, { code: "broken_answer", cause: error instanceof Error ? error.message : String(error) });
    }
    if (views.length !== group.length) return this.fail(keys, { code: "broken_answer", cause: "drawing.views answered another number of views than asked." });
    const bytes = Math.ceil(((answer.payload?.byteLength ?? 0) + answer.message.names.reduce((n, name) => n + 2 * name.length, 0)) / group.length);
    views.forEach((lines, i) => this.keep(keys[i]!, linesAmong(lines, group[i]![1].among), bytes + 200 * lines.lines.length));
  }

  private keep(key: string, lines: ViewLines | SectionLines, bytes: number): void {
    this.lineBytes += bytes - (this.lines.get(key)?.bytes ?? 0);
    this.lines.delete(key);
    this.lines.set(key, { lines, bytes });
    for (const [old, entry] of this.lines) {
      if (this.lineBytes <= LINE_CACHE_BYTES) break;
      // Dropping what the sheet needs now would have it asked for again and again.
      if (old === key || old.startsWith(`${this.currentBodies}|`) || old.startsWith(`${this.aheadBodies}|`)) continue;
      this.lines.delete(old);
      this.lineBytes -= entry.bytes;
    }
  }

  private remember(key: string, result: DrawingAnchorResult): void {
    this.makeRoom(this.anchors);
    this.anchors.set(key, result);
  }

  /** Drops the oldest answers of a full cache. Those of a sheet that is being calculated stay, however many they are: it would ask for them again and again. */
  private makeRoom(cache: Map<string, unknown>): void {
    if (cache.size < MOST_ANCHORS || cache.size < this.roomAt.get(cache)!) return;
    for (const key of cache.keys()) {
      if (cache.size <= MOST_ANCHORS - DROP_AT_ONCE) break;
      if (!key.startsWith(`${this.currentBodies}|`) && !key.startsWith(`${this.aheadBodies}|`)) cache.delete(key);
    }
    // Full of what has to stay: searched again only after as many more.
    this.roomAt.set(cache, cache.size + DROP_AT_ONCE);
  }

  // ---------------------------------------------------------------------------------------------- the sheet

  /** Where on its face the line of a thickness, or of a radius or diameter seen from the side, ends in its view (face-spot.ts); null: at the point the engine names. */
  private spotOf(d: SpottedDimension, sheet: DrawingSheet, { entries, bodiesKey }: Pick<SheetNeeds, "entries" | "bodiesKey">, answers: Pick<SheetAnswers, "views" | "holds" | "ownDetails" | "extent" | "bends">, a: DrawingAnchorResult, b: DrawingAnchorResult | undefined): ViewPoint | null {
    if (d.a.kind !== "face" || a.state !== "ok") return null;
    const view = sheet.views.find((v) => v.id === d.view), entry = entryOf(d.a.at, entries);
    const join = view && answers.bends?.get(view.id), basis = view && (d.arm === "second" ? join?.second : basisOfView(view, sheet.views));
    if (!view || view.kind === "pictorial" || !basis || entry === undefined) return null;
    const picture = pictureOf(view, sheet.views, answers, sheet.scale ?? { paper: 1, model: 1 }, () => ({ minU: 0, minV: 0, maxU: 0, maxV: 0 }));
    const circle = picture?.circle, broken = picture?.whole?.box ? picture.broken : null;
    // On the hatching the line would point at the inside of the part.
    const arm = d.arm ?? "first", areas = d.kind === "thickness" ? cutFacesOf(picture?.whole && join ? linesOfArm(picture.whole, join, arm) : picture?.whole) : undefined;
    const hatched = areas?.length ? onHatching(areas) : undefined;
    const inPicture = (at: ViewPoint): boolean => {
      if (hatched?.(at) || (join && !isInArm(join, arm, at))) return false;
      if (circle) return Math.hypot(at.u - circle.u, at.v - circle.v) < circle.radius;
      return !broken || !isLeftOut(broken, broken.axis === "x" ? at.u : at.v);
    };
    // What a section or a broken-out place cut away hides nothing, and which that is the display does not tell.
    const of = view.kind === "detail" ? sheet.views.find((v) => v.id === view.from) : view, cut = of?.kind === "section" || !!of?.brokenOut;
    const hiding = cut ? [] : (shownIn(view, sheet.views, entries) ?? entries.map((_, i) => i));
    const key = JSON.stringify([bodiesKey, basis, d.kind, d.a, d.b, cut || (hiding.length === entries.length ? "all" : hiding), circle && [circle.u, circle.v, circle.radius], broken && [broken.axis, piecesOf(broken).map((p) => [p.low, p.high])], join && [arm, join.axis, join.border, join.move, join.first]]);
    let kept = this.faceSpots;
    if (areas) this.spotsBesideCuts.set(areas, (kept = this.spotsBesideCuts.get(areas) ?? new Map()));
    const known = kept.get(key);
    if (known !== undefined) return known;
    const common = { basis, shown: entries, bodies: this.options.model.getView().bodies, entry, inPicture };
    let spot: ViewPoint | null = null;
    if (d.kind === "thickness") {
      if (d.b?.kind !== "face" || b?.state !== "ok" || a.shape.kind !== "plane" || b.shape.kind !== "plane" || entryOf(d.b.at, entries) !== entry) return null;
      spot = thicknessSpot({ ...common, a: { name: d.a.face, shape: a.shape }, b: { name: d.b.face, shape: b.shape }, hiding });
    } else if ((d.kind === "diameter" || d.kind === "radius") && a.shape.kind === "cylinder") spot = axisSpot({ ...common, face: d.a.face, shape: a.shape });
    else return null;
    if (kept.size >= MOST_FACE_SPOTS) kept.clear();
    kept.set(key, spot);
    return spot;
  }

  /**
   * What a sheet is built from. `live`: for the shown sheet, where an older answer stands in until the newer one is there; `stale` names the views it is so for.
   * Without the font there is no input.
   */
  private assemble(drawing: Drawing, stored: DrawingSheet, needs: SheetNeeds, model: ReturnType<DrawingService["modelState"]>, live: boolean): { input: SheetInput | null; stale: Set<string>; problem: DrawingProblem | null } {
    const doc = this.options.document.getSnapshot();
    const { entries, bodiesKey } = needs;
    // The auxiliary views look where their faces look now.
    const sheet: DrawingSheet = needs.now.some((v, i) => v !== stored.views[i]) ? { ...stored, views: [...needs.now] } : stored;
    let problem: DrawingProblem | null = typeof model === "object" ? model : null;
    const failed = (key: string): void => {
      problem ??= this.failures.get(key) ?? null;
    };

    const anchors = new Map<string, AnchorAnswers>();
    const answerTo = (anchor: DrawingAnchor): DrawingAnchorResult | undefined => {
      const request = entries.length === 0 ? null : anchorRequestOf(anchor, entries);
      if (!request) return { state: "lost" };
      const key = anchorKey(bodiesKey, request);
      failed(key);
      const stored = JSON.stringify(anchor);
      const result = this.anchors.get(key);
      if (result && live) this.lastAnchors.set(stored, result);
      return result ?? (live ? this.lastAnchors.get(stored) : undefined);
    };

    const views = new Map<string, ViewLines | SectionLines>();
    const stale = new Set<string>();
    const holds = new Map<string, (DrawingAnchorResult | undefined)[]>();
    const bends = new Map<string, BentJoin>();
    const ownDetails = new Set<string>();
    needs.extents?.forEach(failed);
    const extent = needs.extents && extentFrom(needs.extents.map((key) => this.anchors.get(key)));
    /** The outline of a view with all bodies: one that leaves some out, or is opened somewhere, keeps it, so that nothing on the sheet moves. */
    const outlineOf = (kind: ViewKind): DrawingBox | undefined => extent && boxOf(kind, extent.low, extent.high);
    for (const view of sheet.views) {
      const plain = isPlainView(view);
      if ((plain || !view.off || needs.lineKeys.has(view.id)) && anchorsOfView(view).length > 0) holds.set(view.id, holdAnswers(view, entries, answerTo));
      const own = needs.lineKeys.has(view.id) || needs.blank.has(view.id);
      if (view.kind === "detail") {
        if (!own) continue;
        ownDetails.add(view.id);
      }
      // A detail that has lines of its own has them in the way of the view it is taken from.
      const of = view.kind === "detail" ? sheet.views.find((v) => v.id === view.from) : view, cutting = of?.kind === "section" || !!of?.brokenOut;
      const keepsOutline = plain && view.kind !== "pictorial" && needs.extents !== undefined;
      if (entries.length === 0 || needs.blank.has(view.id)) {
        const box = keepsOutline ? outlineOf(view.kind) : undefined;
        views.set(view.id, { ...NOTHING, ...(box ? { box } : {}), ...(cutting ? { areas: [], covers: [] } : {}) });
        continue;
      }
      if (needs.flat.has(view.id)) {
        views.set(view.id, NO_LINES);
        continue;
      }
      const key = needs.lineKeys.get(view.id);
      if (key === undefined) continue;
      const cached = key === null ? undefined : this.lines.get(key);
      if (key !== null) failed(key);
      if (cached) {
        // Used again: it is the newest.
        this.keep(key!, cached.lines, cached.bytes);
        if (live) this.lastLines.set(view.id, { lines: cached.lines, join: needs.bends.get(view.id) });
      }
      // How the parts of a section with a bend lie belongs to its lines, those of before too.
      const last = live && !cached ? this.lastLines.get(view.id) : undefined, join = last ? last.join : needs.bends.get(view.id);
      if (join) bends.set(view.id, join);
      // While the model is rebuilt even the cached lines may be those of before.
      const old = !cached || model !== "ready";
      const lines = cached?.lines ?? last?.lines;
      // A section whose cutting line cannot be placed gets no lines either, nor does any other view that waits for something that failed.
      const given = key === null ? this.missing(needs).length === 0 && !this.job : this.failures.has(key);
      if (lines) {
        const box = keepsOutline && (shownIn(view, sheet.views, entries) || view.brokenOut) ? outlineOf(view.kind) : undefined;
        views.set(view.id, box ? { ...lines, box } : lines);
        if (old) stale.add(view.id);
      } else if (given) views.set(view.id, NO_LINES);
    }
    for (const view of sheet.views) if (view.kind === "detail" && !ownDetails.has(view.id) && view.from !== undefined && stale.has(view.from)) stale.add(view.id);

    const model3d = this.options.model.getView();
    /** Which lines show these references, in a view where some may be cut away. */
    const linesOf = (view: string, list: readonly DrawingAnchor[]) =>
      isCutOpen(sheet, view) ? { lines: list.map((anchor) => (anchor.kind === "extent" ? undefined : linesOfAnchor(model3d.bodies.find((m) => m.id === anchor.at.body), anchor))) } : {};
    for (const d of sheet.dimensions) {
      const a = answerTo(d.a);
      const b = d.b && answerTo(d.b);
      const more = d.more?.map(answerTo);
      if (!a || (d.b && !b) || more?.some((m) => !m)) continue;
      const spot = this.spotOf(d, sheet, needs, { views, holds, ownDetails, bends, ...(extent ? { extent } : {}) }, a, b);
      const faces = d.kind === "chamfer" && d.a.kind === "face" ? chamferFaces(entries[entryOf(d.a.at, entries) ?? -1], model3d.bodies) : undefined;
      anchors.set(d.id, { a, ...(b ? { b } : {}), ...(more ? { more: more as DrawingAnchorResult[] } : {}), ...(spot ? { spot } : {}), ...(faces ? { faces } : {}), ...(d.kind === "chamfer" && d.more && d.a.kind === "face" ? { alike: this.alikeChamfers(d.a.at.body, d.a.face) } : {}), ...linesOf(d.view, [d.a, ...(d.b ? [d.b] : [])]) });
    }

    const single = singleBody(entries);
    let facts: DrawingFactsResult | undefined;
    if (needs.facts) {
      failed(factsKey(needs.facts.meshKey));
      const now = this.facts.get(factsKey(needs.facts.meshKey));
      if (now && live) this.lastFacts = { body: needs.facts.body, facts: now };
      facts = now ?? (live && now === undefined && this.lastFacts?.body === single?.body ? this.lastFacts?.facts : undefined);
    }

    const all = (list: readonly DrawingAnchor[]): DrawingAnchorResult[] | undefined => {
      const found = list.map(answerTo);
      return found.includes(undefined) ? undefined : (found as DrawingAnchorResult[]);
    };
    const centres = new Map<string, Pick<AnchorAnswers, "a" | "b" | "more">>();
    for (const c of sheet.centres ?? []) {
      const a = answerTo(c.a), b = c.b && answerTo(c.b), more = c.more && all(c.more);
      if (a && (!c.b || b) && (!c.more || more)) centres.set(c.id, { a, ...(b ? { b } : {}), ...(more ? { more } : {}) });
    }
    const holeTables = new Map<string, HoleTableAnswers>();
    for (const table of sheet.holeTables ?? []) {
      const originX = answerTo(table.originX), originY = table.originY && answerTo(table.originY), rows = all(table.holes.map((h) => h.at));
      if (originX && (!table.originY || originY) && rows) holeTables.set(table.id, { originX, ...(originY ? { originY } : {}), holes: rows, ...linesOf(table.view, anchorsOfHoleTable(table)) });
    }
    const sketches = new Map<string, SketchAnswer>();
    for (const x of sheet.sketches ?? []) {
      const followed = needs.sketches.get(x.id);
      if (followed === undefined) continue;
      x.refs?.forEach((r) => answerTo(r.anchor));
      let answer: SketchAnswer | undefined;
      if (followed?.state === "same" || followed?.state === "moved") {
        const key = solveKey(x.sketch, followed.refs), now = this.solved.get(key);
        failed(key);
        if (now !== undefined) answer = { ...followed, state: now ? "ok" : "unsolved", sketch: now ?? x.sketch };
      } else if (followed) answer = { ...followed, state: followed.state, sketch: x.sketch };
      const last = live && !answer ? this.lastSketches.get(x.id) : undefined;
      if (answer && live) this.lastSketches.set(x.id, { of: x.sketch, answer });
      const shown = answer ?? (last?.of === x.sketch ? last.answer : undefined);
      if (shown) sketches.set(x.id, shown);
    }
    const shapeAt = (key: string): DrawingShape | undefined => {
      const result = this.anchors.get(key);
      return result?.state === "ok" ? result.shape : undefined;
    };
    const threads = threadsOnSheet(needs.threads, {
      shown: (entry, face) => shapeAt(anchorKey(bodiesKey, { kind: "face", entry, face })),
      built: (body, face) => shapeAt(builtKey(bodiesKey, { body, face })),
      length: (_, face) => facts?.rounds.find((r) => r.faces.includes(face))?.length,
    });
    for (const key of needs.built.keys()) failed(key);
    if (needs.threads.length) for (const key of needs.anchors.keys()) failed(key);
    const exploded: NonNullable<SheetAnswers["exploded"]> = new Map(sheet.views.flatMap((v) => {
      const own = needs.exploded.get(v.id);
      return own ? [[v.id, { moved: own.moved, ways: own.ways, pieces: v.off ? [] : this.piecesSeen(own, shownIn(v, sheet.views, entries)) }] as const] : [];
    }));

    const { language } = this.texts.getState();
    let parts: SheetParts | undefined, listed: Listed | undefined;
    if (needs.parts) {
      const { key, bodies, ids } = needs.parts;
      failed(key);
      const now = ids.length === 0 ? NO_EQUAL : this.parts.get(key);
      if (now && live) this.lastParts = now;
      listed = this.listed(drawing, bodies, now ?? (live ? this.lastParts : null) ?? NO_EQUAL);
      parts = { rows: listed.rows, unread: listed.unread, pending: !now || model !== "ready", words: listed.words };
    }
    const spots = new Map<string, Map<number, DrawingSpot>>();
    for (const view of sheet.views) {
      if (!isPlainView(view)) continue;
      const among = shownIn(view, sheet.views, entries), own = needs.exploded.get(view.id);
      const seen = new Map<number, DrawingSpot>(), group = groupKey({ ...(among ? { among } : {}), ...(own?.moved ? { moved: own } : {}) });
      for (const [key, spot] of needs.spots) {
        if (spot.view !== view.kind || groupKey(spot) !== group) continue;
        failed(key);
        const known = this.spots.get(key);
        if (known) seen.set(spot.entry, known);
      }
      if (seen.size) spots.set(view.id, seen);
    }

    if (!this.measure) return { input: null, stale, problem: problem ?? this.fontProblem };
    const { target } = needs;
    const words = this.words(doc.settings);
    const defaults = partTexts(doc, target, entries.map((e) => e.body), drawing.name);
    // On the sheet of one part stands the name its row has in the list.
    const named = sheet.target?.kind === "body" ? parts?.rows.find((r) => r.part !== undefined && r.bodies.includes(target.kind === "body" ? target.body : ""))?.name : undefined;
    const pages = this.pagesOf(drawing, sheet, listed, words, this.measure);
    const input: SheetInput = {
      drawing,
      // Whatever asks this sheet what it shows gets the body that stands for the part now.
      sheet: sheet.target?.kind === "body" && target.kind === "body" && target.body !== sheet.target.body ? { ...sheet, target } : sheet,
      projection: projectionOf(doc.settings),
      answers: { bodies: entries, views, anchors, ...(ownDetails.size ? { ownDetails } : {}), ...(facts ? { facts } : {}), ...(holds.size ? { holds } : {}), ...(spots.size ? { spots } : {}), ...(extent ? { extent } : {}), ...(needs.facings.size ? { facings: needs.facings } : {}), ...(exploded.size ? { exploded } : {}), ...(threads.length ? { threads } : {}), ...(centres.size ? { centres } : {}), ...(holeTables.size ? { holeTables } : {}), ...(bends.size ? { bends } : {}), ...(sketches.size ? { sketches } : {}) },
      defaults: named === undefined ? defaults : { ...defaults, title: named },
      failedSteps: failedSteps(doc, model3d, entries),
      words,
      format: this.format(doc),
      timeline: doc.timeline,
      ...(sheet.title.mass && !sheet.list ? { mass: this.massOf(doc, entries, model3d) } : {}),
      measure: this.measure,
      openingName: openingNamer(doc.timeline, [...new Set([language, ...offeredLanguages])].map(catalogueOf)),
      ...(parts ? { parts } : {}),
      ...(pages ? { pages } : {}),
    };
    return { input, stale, problem };
  }

  private massOf(doc: HalfCubeDocument, entries: readonly ShownEntry[], { bodies }: ModelView): NonNullable<SheetInput["mass"]> {
    const volumes = new Map(bodies.map((b) => [b.id, b.volume]));
    return sheetMass(doc, entries, (body) => volumes.get(body));
  }

  private publish(drawing: Drawing, sheet: DrawingSheet, needs: SheetNeeds, model: ReturnType<DrawingService["modelState"]>): void {
    const found = this.assemble(drawing, sheet, needs, model, true);
    const { stale } = found;
    let { input } = found, filling = false;
    if (input) {
      // While the model is rebuilt the lines are those of before, and a filling of the bodies as they are now would not fit them.
      const plans = model === "ready" ? this.shadePlans(input, needs) : new Map<string, ShadePlanned>();
      for (const view of plans.keys()) if (stale.has(view)) plans.delete(view);
      const { shades } = this;
      shades?.want(plans.values());
      const answers = new Map([...plans].map(([view, plan]): [string, ShadeAnswer] => [view, shades ? shades.answer(plan) : { state: "none", reason: "failed" }]));
      filling = [...answers.values()].some((a) => a.state === "pending");
      if (answers.size) input = { ...input, answers: { ...input.answers, shades: answers } };
    } else this.shades?.want([]);
    let { problem } = found;
    let pages: SheetScene[] = [];
    if (input) {
      try {
        pages = buildPages(input);
      } catch (error) {
        problem = { code: "internal", cause: `The sheet could not be built: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    const scene = pages[0] ?? null;

    if (showsNothing(sheet, needs) && model === "ready") problem ??= NOTHING_SHOWN;
    const complete = model === "ready" && !this.job && !filling && this.missing(needs).length === 0;
    const phase: DrawingPhase =
      typeof model === "object" ? "failed" : model === "waiting" ? "waiting" : this.job ? "calculating" : problem ? "failed" : complete && scene ? "ready" : "calculating";
    this.set({ drawing: drawing.id, sheet: sheet.id, phase, scene, input, stale, progress: this.progress, problem, ...(sheet.list ? { pages } : {}) });
  }

  private set(next: DrawingState): void {
    const { maker } = this;
    const state = maker ? { ...next, making: { done: maker.done, total: maker.total } } : next;
    if (state === this.state) return;
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

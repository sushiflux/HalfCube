// The values of the hole dialog and how they become a hole step. Pure functions, no React.
//
// The fields show plain numbers in the document unit (or a formula). A size from the standards ("M6") is a shortcut: while the size field holds a
// size of the tables the dialog fills the diameter, the counterbore and the countersink from them (standards.ts), and the numbers stay editable
// afterwards; the step stores the numbers and, besides them, which standard they were taken from.
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { countersinkHeight, MAX_CONE_ANGLE_DEG } from "../../document/kinds/hole.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { BodyEdgeRef, BodyFaceRef, DocumentSettings, GeomRef, HoleFeature, Quantity } from "../../document/types.ts";
import { samePitch } from "../common/metric-pitches.ts";
import {
  clearanceDiameter,
  coarsePitch,
  counterboreFor,
  countersinkFor,
  COUNTERSINK_ANGLE_DEG,
  DEFAULT_CLEARANCE_FIT,
  DEFAULT_THREAD_FIT,
  DRILL_POINT_ANGLE_DEG,
  normalSize,
  sizeRow,
  STANDARD_NAMES,
  threadHoleDiameter,
  type ClearanceFit,
} from "./standards.ts";

export type HoleType = HoleFeature["holeType"];
export const HOLE_TYPES: readonly HoleType[] = ["simple", "counterbore", "countersink"];
export type PlacementMode = "points" | "face";
export type HoleEnd = "blind" | "through";

/** The fields that hold a number or a formula. */
export type HoleFieldId =
  | "diameter"
  | "depth"
  | "tipAngle"
  | "counterboreDiameter"
  | "counterboreDepth"
  | "countersinkDiameter"
  | "countersinkAngle"
  | "distance1"
  | "distance2";

/** What a new hole starts with: the primary lengths at 10 mm, the values behind them fit that. */
export const HOLE_START = {
  diameterMm: 10,
  depthMm: 10,
  counterboreDiameterMm: 15,
  counterboreDepthMm: 5,
  countersinkDiameterMm: 15,
  distanceMm: 10,
} as const;

export interface HoleForm {
  mode: PlacementMode;
  /** Sketch points or circles whose centres get a hole, in the order of the choice. */
  points: readonly GeomRef[];
  face: BodyFaceRef | null;
  edge1: BodyEdgeRef | null;
  edge2: BodyEdgeRef | null;
  distance1: string;
  distance2: string;
  /** The body the holes are cut into; "" while none is chosen. */
  body: string;
  holeType: HoleType;
  /** What the size field says ("M6", or whatever was typed); a size of the tables fills the numbers. */
  size: string;
  fit: ClearanceFit;
  /** The hole is for a thread: its diameter is the thread hole, and the step carries a cosmetic thread. */
  threaded: boolean;
  /** The pitch of that thread when it is not the coarse one of the size; null: the coarse one. */
  pitch: Quantity | null;
  diameter: string;
  end: HoleEnd;
  depth: string;
  tip: boolean;
  tipAngle: string;
  counterboreDiameter: string;
  counterboreDepth: string;
  countersinkDiameter: string;
  countersinkAngle: string;
}

/** The fields the form reads for its current choices, in the order the dialog shows them. */
export function fieldsOf(form: HoleForm): readonly HoleFieldId[] {
  const out: HoleFieldId[] = [];
  if (form.mode === "face") out.push("distance1", "distance2");
  out.push("diameter");
  if (form.holeType === "counterbore") out.push("counterboreDiameter", "counterboreDepth");
  if (form.holeType === "countersink") out.push("countersinkDiameter", "countersinkAngle");
  if (form.end === "blind") {
    out.push("depth");
    if (form.tip) out.push("tipAngle");
  }
  return out;
}

const lengthText = (q: Quantity | undefined, fallbackMm: number, settings: DocumentSettings, decimalComma: boolean): string =>
  q ? (q.expression ?? lengthNumberText(q.value, settings, decimalComma)) : lengthNumberText(fallbackMm, settings, decimalComma);
const angleText = (q: Quantity | undefined, fallbackDeg: number, settings: DocumentSettings, decimalComma: boolean): string =>
  q ? (q.expression ?? angleNumberText(q.value, settings, decimalComma)) : angleNumberText(fallbackDeg, settings, decimalComma);

/** The pitch an existing step's thread has besides the coarse one of its size, or null. */
function finerPitch(f: HoleFeature): Quantity | null {
  if (!f.thread) return null;
  const coarse = coarsePitch(f.thread.size);
  return coarse !== undefined && f.thread.pitch.expression === undefined && samePitch(f.thread.pitch.value, coarse) ? null : f.thread.pitch;
}

/** The form with another size: it starts with the coarse pitch of that size; the same size written differently keeps its pitch. */
export function withSizeText(form: HoleForm, size: string): HoleForm {
  return { ...form, size, pitch: normalSize(size) === normalSize(form.size) ? form.pitch : null };
}

/** The form of an existing step. */
export function formFromFeature(f: HoleFeature, settings: DocumentSettings, decimalComma: boolean): HoleForm {
  const on = f.placement.kind === "face" ? f.placement : null;
  const threaded = f.thread !== undefined;
  return {
    mode: f.placement.kind,
    points: f.placement.kind === "points" ? f.placement.points : [],
    face: on?.face ?? null,
    edge1: on?.edge1 ?? null,
    edge2: on?.edge2 ?? null,
    distance1: lengthText(on?.distance1, HOLE_START.distanceMm, settings, decimalComma),
    distance2: lengthText(on?.distance2, HOLE_START.distanceMm, settings, decimalComma),
    body: f.body,
    holeType: f.holeType,
    size: f.standard?.size ?? f.thread?.size ?? "",
    fit: (["fine", "medium", "coarse"] as const).find((x) => x === f.standard?.fit) ?? DEFAULT_CLEARANCE_FIT,
    threaded,
    pitch: finerPitch(f),
    diameter: lengthText(f.diameter, HOLE_START.diameterMm, settings, decimalComma),
    end: f.throughAll ? "through" : "blind",
    depth: lengthText(f.depth, HOLE_START.depthMm, settings, decimalComma),
    tip: f.tipAngle !== undefined,
    tipAngle: angleText(f.tipAngle, DRILL_POINT_ANGLE_DEG, settings, decimalComma),
    counterboreDiameter: lengthText(f.counterboreDiameter, HOLE_START.counterboreDiameterMm, settings, decimalComma),
    counterboreDepth: lengthText(f.counterboreDepth, HOLE_START.counterboreDepthMm, settings, decimalComma),
    countersinkDiameter: lengthText(f.countersinkDiameter, HOLE_START.countersinkDiameterMm, settings, decimalComma),
    countersinkAngle: angleText(f.countersinkAngle, COUNTERSINK_ANGLE_DEG, settings, decimalComma),
  };
}

/** The form of a new hole: on the given choice (what was selected when it started), with the start values. */
export function startForm(seed: Partial<Pick<HoleForm, "mode" | "points" | "face" | "body">>, settings: DocumentSettings, decimalComma: boolean): HoleForm {
  const num = (mm: number) => lengthNumberText(mm, settings, decimalComma);
  return {
    mode: seed.mode ?? "points",
    points: seed.points ?? [],
    face: seed.face ?? null,
    edge1: null,
    edge2: null,
    distance1: num(HOLE_START.distanceMm),
    distance2: num(HOLE_START.distanceMm),
    body: seed.body ?? "",
    holeType: "simple",
    size: "",
    fit: DEFAULT_CLEARANCE_FIT,
    threaded: false,
    pitch: null,
    diameter: num(HOLE_START.diameterMm),
    end: "blind",
    depth: num(HOLE_START.depthMm),
    tip: false,
    tipAngle: angleNumberText(DRILL_POINT_ANGLE_DEG, settings, decimalComma),
    counterboreDiameter: num(HOLE_START.counterboreDiameterMm),
    counterboreDepth: num(HOLE_START.counterboreDepthMm),
    countersinkDiameter: num(HOLE_START.countersinkDiameterMm),
    countersinkAngle: angleNumberText(COUNTERSINK_ANGLE_DEG, settings, decimalComma),
  };
}

/**
 * The numbers a size of the tables stands for, written into the form: the diameter (the clearance hole of the fit, or the thread hole when the hole
 * is for a thread) and, by hole type, the counterbore or the countersink. A size the tables do not have changes nothing.
 */
export function withSize(form: HoleForm, settings: DocumentSettings, decimalComma: boolean): HoleForm {
  const size = normalSize(form.size);
  if (size === null) return form;
  const num = (mm: number) => lengthNumberText(mm, settings, decimalComma);
  const next: HoleForm = { ...form };
  const diameter = form.threaded ? threadHoleDiameter(size, form.pitch?.value) : clearanceDiameter(size, form.fit);
  if (diameter !== undefined) next.diameter = num(diameter);
  if (form.holeType === "counterbore") {
    const bore = counterboreFor(size);
    if (bore) {
      next.counterboreDiameter = num(bore.diameter);
      next.counterboreDepth = num(bore.depth);
    }
  }
  if (form.holeType === "countersink") {
    const sink = countersinkFor(size);
    if (sink) {
      next.countersinkDiameter = num(sink.diameter);
      next.countersinkAngle = angleNumberText(sink.angle, settings, decimalComma);
    }
  }
  return next;
}

// ------------------------------------------------------------------------------------------------ reading

/** What the form says is wrong as a whole, not with one field: the dialog words it. */
export type HoleFormProblem = "cboreDiameter" | "cboreDepth" | "csinkDiameter" | "csinkAngle" | "csinkDepth" | "tipAngle" | "noThreadSize";

export type FieldError = Extract<QuantityParse, { ok: false }>;

export interface HoleReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula of the field may use; absent: plain numbers only. */
  scope?: (field: HoleFieldId) => NameScope | undefined;
}

export interface HoleReading {
  /** The fields of the form that do not read. */
  errors: Partial<Record<HoleFieldId, FieldError>>;
  values: Partial<Record<HoleFieldId, Quantity>>;
  problems: HoleFormProblem[];
  /** What the step still lacks before it can be previewed: where the holes go, the body. */
  missing: "placement" | "body" | null;
  /** Every field reads and nothing is wrong with the numbers (the placement and the body may still be missing). */
  numbersOk: boolean;
}

const IS_ANGLE: ReadonlySet<HoleFieldId> = new Set(["tipAngle", "countersinkAngle"]);

function read(text: string, field: HoleFieldId, sign: "positive" | "any", ctx: HoleReadContext): QuantityParse {
  const scope = ctx.scope?.(field);
  return parseValueInput(text, { kind: IS_ANGLE.has(field) ? "angle" : "length", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** Whether the placement is complete: at least one point, or a face with its two edges. */
export function hasPlacement(form: HoleForm): boolean {
  return form.mode === "points" ? form.points.length > 0 : form.face !== null && form.edge1 !== null && form.edge2 !== null;
}

/** Reads the form: the fields it uses, then the relations between the numbers. */
export function readForm(form: HoleForm, ctx: HoleReadContext): HoleReading {
  const errors: HoleReading["errors"] = {};
  const values: HoleReading["values"] = {};
  const problems: HoleFormProblem[] = [];
  for (const field of fieldsOf(form)) {
    // A distance may be 0 (the hole on the edge's line); every other number is above 0.
    const parse = read(form[field], field, field === "distance1" || field === "distance2" ? "any" : "positive", ctx);
    if (!parse.ok) errors[field] = parse;
    else if ((field === "distance1" || field === "distance2") && parse.value.value < 0) errors[field] = { ok: false, error: "notPositive", text: form[field] };
    else values[field] = parse.value;
  }
  const v = (field: HoleFieldId): number | undefined => values[field]?.value;
  const diameter = v("diameter");
  const depth = form.end === "blind" ? v("depth") : undefined;
  if (form.holeType === "counterbore") {
    const d = v("counterboreDiameter");
    const cd = v("counterboreDepth");
    if (d !== undefined && diameter !== undefined && !(d > diameter)) problems.push("cboreDiameter");
    if (cd !== undefined && depth !== undefined && !(cd < depth)) problems.push("cboreDepth");
  }
  if (form.holeType === "countersink") {
    const d = v("countersinkDiameter");
    const a = v("countersinkAngle");
    if (d !== undefined && diameter !== undefined && !(d > diameter)) problems.push("csinkDiameter");
    if (a !== undefined && !(a < MAX_CONE_ANGLE_DEG)) problems.push("csinkAngle");
    else if (a !== undefined && d !== undefined && diameter !== undefined && d > diameter && depth !== undefined && !(countersinkHeight(diameter, d, a) < depth)) problems.push("csinkDepth");
  }
  if (form.end === "blind" && form.tip) {
    const a = v("tipAngle");
    if (a !== undefined && !(a < MAX_CONE_ANGLE_DEG)) problems.push("tipAngle");
  }
  // A hole for a thread needs a size of the tables (the cosmetic thread says which thread it is).
  if (form.threaded && (normalSize(form.size) === null || coarsePitch(form.size) === undefined)) problems.push("noThreadSize");
  const missing = !hasPlacement(form) ? "placement" : form.body === "" ? "body" : null;
  return { errors, values, problems, missing, numbersOk: Object.keys(errors).length === 0 && problems.length === 0 };
}

const mm = (value: number): Quantity => ({ value, unit: "mm" });

/**
 * The step for a form that reads (numbersOk, nothing missing), on top of `base` (id, name, component and the other fields stay). The fields of the
 * other hole types and of the other end are not stored. Which standard the numbers came from is stored while the size is one of the tables.
 */
export function featureFromForm(base: HoleFeature, form: HoleForm, reading: HoleReading): HoleFeature {
  const q = (field: HoleFieldId): Quantity => reading.values[field] ?? mm(0);
  const {
    standard: _standard,
    thread: _thread,
    depth: _depth,
    throughAll: _through,
    tipAngle: _tip,
    counterboreDiameter: _cbd,
    counterboreDepth: _cbh,
    countersinkDiameter: _csd,
    countersinkAngle: _csa,
    ...rest
  } = base;
  const placement: HoleFeature["placement"] =
    form.mode === "points"
      ? { kind: "points", points: [...form.points] }
      : { kind: "face", face: form.face!, edge1: form.edge1!, distance1: q("distance1"), edge2: form.edge2!, distance2: q("distance2") };
  const size = normalSize(form.size);
  const metric = size ? sizeRow(size) : undefined;
  const feature: HoleFeature = {
    ...rest,
    placement,
    holeType: form.holeType,
    diameter: q("diameter"),
    body: form.body,
    ...(form.end === "through" ? { throughAll: true as const } : { depth: q("depth") }),
    ...(form.end === "blind" && form.tip ? { tipAngle: q("tipAngle") } : {}),
    ...(form.holeType === "counterbore" ? { counterboreDiameter: q("counterboreDiameter"), counterboreDepth: q("counterboreDepth") } : {}),
    ...(form.holeType === "countersink" ? { countersinkDiameter: q("countersinkDiameter"), countersinkAngle: q("countersinkAngle") } : {}),
    ...(size ? { standard: { norm: form.threaded ? STANDARD_NAMES.pitch : STANDARD_NAMES.clearance, size, fit: form.threaded ? DEFAULT_THREAD_FIT : form.fit } } : {}),
    ...(form.threaded && metric ? { thread: { standard: STANDARD_NAMES.thread, size: metric.size, pitch: form.pitch ?? mm(metric.pitch), diameter: mm(metric.nominal), fit: DEFAULT_THREAD_FIT } } : {}),
  };
  return feature;
}

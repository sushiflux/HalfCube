// The values of the coil dialog and how they become a coil step. Pure functions, no React.
//
// The fields show plain numbers in the document unit (or a formula) and the height is always positive: the opposite direction is its own
// check box, stored as the sign of the height (as the engine reads it). Which two of revolutions, height and pitch count is the coil type's
// business; the third value is not shown, the step keeps it up to date (protocol: "the third follows from them and is kept up to date by
// the application"), so a reader of the document sees all three.
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { parseScalarInput, parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { MAX_COIL_ANGLE_DEG, MAX_COIL_REVOLUTIONS } from "../../document/kinds/coil.ts";
import { parseQuantity, type QuantityParse } from "../../document/quantity.ts";
import type { CoilFeature, DocumentSettings, PlaneRef, Quantity, Scalar } from "../../document/types.ts";
import type { FeatureOperation } from "../../ui/feature-dialog/types.ts";

export type CoilType = CoilFeature["coilType"];
export type CoilSection = CoilFeature["section"];

export const COIL_TYPES: readonly CoilType[] = ["revolutionsHeight", "revolutionsPitch", "heightPitch", "spiral"];
export const COIL_SECTIONS: readonly CoilSection[] = ["circular", "square", "triangleOutside", "triangleInside"];

/** The fields that hold a number or a formula (the centre is plain and has its own parser). */
export type CoilFieldId = "diameter" | "revolutions" | "height" | "pitch" | "angle" | "sectionSize";

/** The fields a coil of this type reads, in the order the dialog shows them. */
export function fieldsOf(type: CoilType): readonly CoilFieldId[] {
  switch (type) {
    case "revolutionsHeight":
      return ["diameter", "revolutions", "height", "angle", "sectionSize"];
    case "revolutionsPitch":
      return ["diameter", "revolutions", "pitch", "angle", "sectionSize"];
    case "heightPitch":
      return ["diameter", "height", "pitch", "angle", "sectionSize"];
    case "spiral":
      return ["diameter", "revolutions", "pitch", "sectionSize"];
  }
}

export interface CoilForm {
  plane: PlaneRef;
  /** The centre in the plane's frame, in the document unit. */
  centerX: string;
  centerY: string;
  diameter: string;
  coilType: CoilType;
  revolutions: string;
  /** The height without its direction (positive). */
  height: string;
  pitch: string;
  angle: string;
  /** Against the plane normal (not for a spiral). */
  reversed: boolean;
  section: CoilSection;
  sectionSize: string;
  operation: FeatureOperation;
  /** The bodies a join, cut or intersect works on, in the order of the choice. */
  targets: readonly string[];
}

export interface CoilStartValues {
  diameterMm: number;
  heightMm: number;
  revolutions: number;
  /** The wire starts thinner than the coil is wide (a wire as wide as the coil would reach its axis at once). */
  sectionMm: number;
}

/**
 * What a new coil starts with. Lengths start at 10 mm (E106) except the wire: with a section of 10 mm the 10 mm coil would reach its own axis
 * and the dialog would open with a refused preview, so the section starts at 1 mm.
 */
export const COIL_START: CoilStartValues = { diameterMm: 10, heightMm: 10, revolutions: 3, sectionMm: 1 };

const TURNED = /^-\((.*)\)$/s;

function balanced(text: string): boolean {
  let depth = 0;
  for (const c of text) {
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** A formula stored for a reversed height is the typed one with its sign turned: "-(h / 2)" is typed as "h / 2". */
function heightFormula(q: Quantity, reversed: boolean): string | undefined {
  const formula = q.expression;
  if (formula === undefined || !reversed) return formula;
  const inner = TURNED.exec(formula.trim())?.[1];
  return inner !== undefined && balanced(inner) ? inner : `-(${formula})`;
}

const lengthText = (q: Quantity, settings: DocumentSettings, decimalComma: boolean, abs = false): string =>
  q.expression ?? lengthNumberText(abs ? Math.abs(q.value) : q.value, settings, decimalComma);

const scalarText = (s: Scalar, decimalComma: boolean): string => {
  if (s.expression !== undefined) return s.expression;
  const text = Number(s.value.toFixed(6)).toString();
  return decimalComma ? text.replace(".", ",") : text;
};

/** The form of an existing step. */
export function formFromFeature(f: CoilFeature, settings: DocumentSettings, decimalComma: boolean): CoilForm {
  const reversed = f.coilType !== "spiral" && f.height.value < 0;
  const heightExpression = heightFormula(f.height, reversed);
  return {
    plane: f.plane,
    centerX: lengthNumberText(f.center.x, settings, decimalComma),
    centerY: lengthNumberText(f.center.y, settings, decimalComma),
    diameter: lengthText(f.diameter, settings, decimalComma),
    coilType: f.coilType,
    revolutions: scalarText(f.revolutions, decimalComma),
    height: heightExpression ?? lengthNumberText(Math.abs(f.height.value), settings, decimalComma),
    pitch: lengthText(f.pitch, settings, decimalComma),
    angle: f.angle.expression ?? angleNumberText(f.angle.value, settings, decimalComma),
    reversed,
    section: f.section,
    sectionSize: lengthText(f.sectionSize, settings, decimalComma),
    operation: f.operation,
    targets: f.operation === "newBody" ? [] : [f.body, ...(f.moreTargets ?? [])],
  };
}

/** The form of a new coil: on the plane, at its origin, with the start values. */
export function startForm(plane: PlaneRef, settings: DocumentSettings, decimalComma: boolean): CoilForm {
  return {
    plane,
    centerX: lengthNumberText(0, settings, decimalComma),
    centerY: lengthNumberText(0, settings, decimalComma),
    diameter: lengthNumberText(COIL_START.diameterMm, settings, decimalComma),
    coilType: "revolutionsHeight",
    revolutions: scalarText({ value: COIL_START.revolutions }, decimalComma),
    height: lengthNumberText(COIL_START.heightMm, settings, decimalComma),
    pitch: lengthNumberText(COIL_START.heightMm / COIL_START.revolutions, settings, decimalComma),
    angle: angleNumberText(0, settings, decimalComma),
    reversed: false,
    section: "circular",
    sectionSize: lengthNumberText(COIL_START.sectionMm, settings, decimalComma),
    operation: "newBody",
    targets: [],
  };
}

// ------------------------------------------------------------------------------------------------ reading

/** What the form says is wrong as a whole, not with one field: the dialog words it. */
export type CoilFormProblem = "revolutionsLimit" | "angleRange" | "noTarget";

export type FieldError = Extract<QuantityParse, { ok: false }>;

export interface CoilReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula of the field may use; absent: plain numbers only. */
  scope?: (field: CoilFieldId) => NameScope | undefined;
}

export interface CoilReading {
  /** The fields of the type that do not read. */
  errors: Partial<Record<CoilFieldId | "centerX" | "centerY", FieldError>>;
  /** Everything that reads, as quantities. */
  values: Partial<Record<CoilFieldId, Quantity | Scalar>>;
  center: { x: number | null; y: number | null };
  problems: CoilFormProblem[];
  /** The step's values when everything reads and nothing is wrong. */
  ok: boolean;
}

function length(text: string, sign: "positive" | "nonZero" | "any", field: CoilFieldId, ctx: CoilReadContext): QuantityParse {
  const scope = ctx.scope?.(field);
  return parseValueInput(text, { kind: "length", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** Reads the form as the step's values. Only the fields of the coil type are read. */
export function readForm(form: CoilForm, ctx: CoilReadContext): CoilReading {
  const errors: CoilReading["errors"] = {};
  const values: CoilReading["values"] = {};
  const problems: CoilFormProblem[] = [];
  const keep = (field: CoilFieldId, parse: QuantityParse): void => {
    if (parse.ok) values[field] = parse.value;
    else errors[field] = parse;
  };
  for (const field of fieldsOf(form.coilType)) {
    switch (field) {
      case "diameter":
        keep(field, length(form.diameter, "positive", field, ctx));
        break;
      case "sectionSize":
        keep(field, length(form.sectionSize, "positive", field, ctx));
        break;
      case "height":
        keep(field, length(form.height, "positive", field, ctx));
        break;
      case "pitch":
        keep(field, length(form.pitch, "positive", field, ctx));
        break;
      case "angle": {
        const scope = ctx.scope?.(field);
        const parse = parseValueInput(form.angle, { kind: "angle", sign: "any", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
        keep(field, parse);
        if (parse.ok && !(Math.abs(parse.value.value) < MAX_COIL_ANGLE_DEG)) problems.push("angleRange");
        break;
      }
      case "revolutions": {
        const scope = ctx.scope?.(field);
        const parse = parseScalarInput(form.revolutions, { sign: "positive", decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
        if (parse.ok) {
          values[field] = parse.value;
          if (parse.value.value > MAX_COIL_REVOLUTIONS) problems.push("revolutionsLimit");
        } else errors[field] = parse;
        break;
      }
    }
  }
  if (form.coilType === "heightPitch" && values.height && values.pitch) {
    const turns = (values.height as Quantity).value / (values.pitch as Quantity).value;
    if (turns > MAX_COIL_REVOLUTIONS) problems.push("revolutionsLimit");
  }
  const center = { x: null as number | null, y: null as number | null };
  for (const axis of ["x", "y"] as const) {
    const parse = parseQuantity(axis === "x" ? form.centerX : form.centerY, "length", { sign: "any", settings: ctx.settings });
    if (parse.ok) center[axis] = parse.value.value;
    else errors[axis === "x" ? "centerX" : "centerY"] = parse;
  }
  if (form.operation !== "newBody" && form.targets.length === 0) problems.push("noTarget");
  return { errors, values, center, problems, ok: Object.keys(errors).length === 0 && problems.length === 0 };
}

const mm = (value: number): Quantity => ({ value, unit: "mm" });

/**
 * The step's own fields for a form that reads (reading.ok), on top of `base` (id, name, component, body and the other fields stay). The value
 * the type does not read is made from the two it does: revolutions, height and pitch always agree. A reversed coil has a negative height.
 */
export function featureFromForm(base: CoilFeature, form: CoilForm, reading: CoilReading): CoilFeature {
  const q = (field: CoilFieldId): Quantity => reading.values[field] as Quantity;
  const type = form.coilType;
  const direction = type !== "spiral" && form.reversed ? -1 : 1;
  const signed = (v: Quantity): Quantity => {
    if (direction === 1) return v;
    return { value: -v.value, unit: "mm", ...(v.expression !== undefined ? { expression: `-(${v.expression})` } : {}) };
  };
  let revolutions: Scalar;
  let height: Quantity;
  let pitch: Quantity;
  switch (type) {
    case "revolutionsHeight": {
      revolutions = reading.values.revolutions as Scalar;
      height = signed(q("height"));
      pitch = mm(q("height").value / revolutions.value);
      break;
    }
    case "revolutionsPitch": {
      revolutions = reading.values.revolutions as Scalar;
      pitch = q("pitch");
      height = signed(mm(revolutions.value * pitch.value));
      break;
    }
    case "heightPitch": {
      pitch = q("pitch");
      height = signed(q("height"));
      revolutions = { value: q("height").value / pitch.value };
      break;
    }
    case "spiral": {
      revolutions = reading.values.revolutions as Scalar;
      pitch = q("pitch");
      height = mm(0);
      break;
    }
  }
  const { moreTargets: _drop, ...rest } = base;
  const feature: CoilFeature = {
    ...rest,
    plane: form.plane,
    center: { x: reading.center.x ?? 0, y: reading.center.y ?? 0 },
    diameter: q("diameter"),
    coilType: type,
    revolutions,
    height,
    pitch,
    angle: type === "spiral" ? { value: 0, unit: "deg" } : (reading.values.angle as Quantity),
    section: form.section,
    sectionSize: q("sectionSize"),
    operation: form.operation,
  };
  return feature;
}

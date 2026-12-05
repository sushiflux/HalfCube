// The values of the pipe dialog and how they become a pipe step. Pure functions, no React.
//
// The fields show plain numbers in the document unit (or a formula). The path is no text field: it is a chain chosen in the view, held by the
// command and stored in the form as it is in the step. The wall belongs to a hollow pipe: while the check box is off its text is kept (so a
// hollow pipe that is switched off and on again keeps its wall) but never read and never stored.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { pipeWallLimit, type PipeSection } from "../../document/kinds/pipe.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, GeomRef, PipeFeature, Quantity } from "../../document/types.ts";
import type { FeatureOperation } from "../../ui/feature-dialog/types.ts";

export type { PipeSection };

export const PIPE_SECTIONS: readonly PipeSection[] = ["circular", "square", "triangular"];

/** The fields that hold a number or a formula. */
export type PipeFieldId = "sectionSize" | "wall";

/** The start values of a new pipe: lengths start at 10 mm (E106) except the wall, which must stay under half of that (1 mm). */
export const PIPE_START = { sizeMm: 10, wallMm: 1 } as const;

export interface PipeForm {
  /** The path chain in order: sketch curves and body edges; empty while the user has not chosen it yet. */
  path: readonly GeomRef[];
  section: PipeSection;
  sectionSize: string;
  hollow: boolean;
  wall: string;
  operation: FeatureOperation;
  /** The bodies a join, cut or intersect works on, in the order of the choice. */
  targets: readonly string[];
}

const lengthText = (q: Quantity, settings: DocumentSettings, decimalComma: boolean): string => q.expression ?? lengthNumberText(q.value, settings, decimalComma);

/** The form of an existing step. */
export function formFromFeature(f: PipeFeature, settings: DocumentSettings, decimalComma: boolean): PipeForm {
  return {
    path: f.path,
    section: f.section,
    sectionSize: lengthText(f.sectionSize, settings, decimalComma),
    hollow: f.hollow,
    wall: f.wall ? lengthText(f.wall, settings, decimalComma) : lengthNumberText(PIPE_START.wallMm, settings, decimalComma),
    operation: f.operation,
    targets: f.operation === "newBody" ? [] : [f.body, ...(f.moreTargets ?? [])],
  };
}

/** The form of a new pipe: a round section of 10 mm, solid, as a new body; `path` is what was selected when it started (often nothing). */
export function startForm(settings: DocumentSettings, decimalComma: boolean, path: readonly GeomRef[] = []): PipeForm {
  return {
    path,
    section: "circular",
    sectionSize: lengthNumberText(PIPE_START.sizeMm, settings, decimalComma),
    hollow: false,
    wall: lengthNumberText(PIPE_START.wallMm, settings, decimalComma),
    operation: "newBody",
    targets: [],
  };
}

/** What the form says is wrong as a whole, not with one field: the dialog words it. */
export type PipeFormProblem = "wallLimit" | "noTarget";

export type FieldError = Extract<QuantityParse, { ok: false }>;

export interface PipeReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula of the field may use; absent: plain numbers only. */
  scope?: (field: PipeFieldId) => NameScope | undefined;
}

export interface PipeReading {
  /** The fields that do not read (the wall only while the pipe is hollow). */
  errors: Partial<Record<PipeFieldId, FieldError>>;
  /** Everything that reads, as quantities. */
  values: Partial<Record<PipeFieldId, Quantity>>;
  problems: PipeFormProblem[];
  /** The step's values when everything reads and nothing is wrong (the path is not part of it: the editor says "no path"). */
  ok: boolean;
}

function length(text: string, field: PipeFieldId, ctx: PipeReadContext): QuantityParse {
  const scope = ctx.scope?.(field);
  return parseValueInput(text, { kind: "length", sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** Reads the form as the step's values. The wall is read only for a hollow pipe. */
export function readForm(form: PipeForm, ctx: PipeReadContext): PipeReading {
  const errors: PipeReading["errors"] = {};
  const values: PipeReading["values"] = {};
  const problems: PipeFormProblem[] = [];
  const keep = (field: PipeFieldId, parse: QuantityParse): void => {
    if (parse.ok) values[field] = parse.value;
    else errors[field] = parse;
  };
  keep("sectionSize", length(form.sectionSize, "sectionSize", ctx));
  if (form.hollow) keep("wall", length(form.wall, "wall", ctx));
  if (values.sectionSize && values.wall && !(values.wall.value < pipeWallLimit(form.section, values.sectionSize.value))) problems.push("wallLimit");
  if (form.operation !== "newBody" && form.targets.length === 0) problems.push("noTarget");
  return { errors, values, problems, ok: Object.keys(errors).length === 0 && problems.length === 0 };
}

/** The step's own fields for a form that reads (reading.ok), on top of `base` (id, name, component, body and the other fields stay). */
export function featureFromForm(base: PipeFeature, form: PipeForm, reading: PipeReading): PipeFeature {
  const { moreTargets: _drop, wall: _wall, ...rest } = base;
  return {
    ...rest,
    path: [...form.path],
    section: form.section,
    sectionSize: reading.values.sectionSize as Quantity,
    hollow: form.hollow,
    ...(form.hollow && reading.values.wall ? { wall: reading.values.wall } : {}),
    operation: form.operation,
  };
}

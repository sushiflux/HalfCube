// The commands of the pattern step: `pattern.create` and `pattern.edit`, for the command interface, scripts and tests. They use the same editor
// as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a
// command commits what the dialog would commit, or nothing (one undo step).
//
// Objects, directions, the axis and the path are named by the caller as the document stores them (body or step ids; references of the kinds a
// direction, an axis or a path curve can be): a command never works one out from the geometry. Whether they exist and serve is the engine's
// answer when the step is previewed (upstream_failed, reference_unsuitable, pattern_directions_parallel, pattern_path_too_short, ...).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, count, nullable, number, object, oneOf, optional, quantityInput, resolveQuantity, string, type ParseEnv, type QuantityInput } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { documentScope } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef, Quantity, Scalar } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import type { PatternDraft, PatternEditor } from "./pattern-editor.ts";
import { patternStep, type PatternDistribution, type PatternLayout, type PatternOrientation, type PatternPlace, type PatternSource } from "./pattern-feature.ts";
import { PATTERN_MIN_SIZE } from "../../document/kinds/pattern.ts";
import { PATTERN_COUNT_RULE, PATTERN_FORMULA_COUNT } from "./pattern-form.ts";
import { defaultDraft, draftOf, editPattern, hostOf, layoutStart, startPattern } from "./pattern-start.ts";

const SOURCES = ["bodies", "steps"] as const satisfies readonly PatternSource[];
const LAYOUTS = ["rectangular", "circular", "path"] as const satisfies readonly PatternLayout[];
const DISTRIBUTIONS = ["spacing", "extent"] as const satisfies readonly PatternDistribution[];
const ORIENTATIONS = ["identical", "path"] as const satisfies readonly PatternOrientation[];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const places = (what: string) => count({ min: PATTERN_COUNT_RULE.min, formulaMin: PATTERN_FORMULA_COUNT.min, max: PATTERN_COUNT_RULE.max, description: `${what}, the source's place included; a whole number of at least 2, or a formula (it may also give 1).` });

const shape = {
  source: optional(oneOf(SOURCES, { description: "bodies (default): copies bodies as they are; steps: copies what earlier body steps made (their tool bodies) and applies it again." })),
  objects: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies or of the steps to copy, as source says." }),
  layout: optional(oneOf(LAYOUTS, { description: "rectangular (default): in rows along direction1 (and direction2); circular: around axis; path: along the curves of path." })),
  direction1: optional(geomRef("axis", { description: "rectangular: the first direction (a sketch line, a straight edge, an origin or construction axis)." })),
  direction2: optional(geomRef("axis", { description: "rectangular: the second direction; absent: one row." })),
  axis: optional(geomRef("axis", { description: "circular: the axis the copies stand around." })),
  path: optional(array(geomRef("curve"), { minItems: 1, description: "path: the curves of the path in order (sketch curves or body edges)." })),
  orientation: optional(oneOf(ORIENTATIONS, { description: "path only: identical (default) keeps every copy turned as the source is; path turns each copy with the path." })),
  distribution: optional(oneOf(DISTRIBUTIONS, { description: "spacing: spacing1/spacing2 from one place to the next; extent: from the first place to the last (circular: 360° spreads the copies all around). Default: spacing, circular extent." })),
  count1: optional(places("Places along the first direction (around the axis, along the path)")),
  count2: optional(places("rectangular with direction2: places along it")),
  spacing1: optional(quantityInput({ description: "A length (circular: an angle), not 0; the sign is the direction (a path: a negative value measures from its end). Default 10 mm, circular 360°." })),
  spacing2: optional(quantityInput({ description: "rectangular with direction2: a length, not 0. Default 10 mm." })),
  sizeStart: optional(number({ min: PATTERN_MIN_SIZE, description: "rectangular and circular: the size at the first place in percent of the source (100: as it is), at least 1. The size changes evenly to sizeEnd at the last place of the first direction; the source itself is never changed. Default 100." })),
  sizeEnd: optional(number({ min: PATTERN_MIN_SIZE, description: "rectangular and circular: the size at the last place of the first direction in percent of the source, at least 1. Default 100." })),
  spacingEnd: optional(nullable(quantityInput({ description: "rectangular with distribution spacing: the distance from the next-to-last place to the last one, the distances changing evenly from spacing1 to it (centre to centre); a length with the sign of spacing1. null or absent on a new step: spacing1 everywhere." }))),
  radiusStart: optional(nullable(quantityInput({ description: "circular: the distance of the centre of the first place from the axis, a length of at least 0; the distance changes evenly to radiusEnd, so the copies form a spiral. null or absent on a new step: the source's own distance." }))),
  radiusEnd: optional(nullable(quantityInput({ description: "circular: the distance of the centre of the last place from the axis, a length of at least 0. null or absent on a new step: as radiusStart." }))),
  skipped: optional(array(object({ index1: number({ integer: true, min: 0 }), index2: optional(number({ integer: true, min: 0 })) }), { description: "Places left out (indices from 0, never the source's place 0/0)." })),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default): every copy becomes a body of its own; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the pattern step." }), ...shape, objects: optional(shape.objects) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.pattern.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to copy." };
}

function needsPattern(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "pattern") ? true : { reason: "no_pattern", message: "The document has no pattern." };
}

interface Given {
  source?: PatternSource;
  objects?: string[];
  layout?: PatternLayout;
  direction1?: GeomRef;
  direction2?: GeomRef;
  axis?: GeomRef;
  path?: GeomRef[];
  orientation?: PatternOrientation;
  distribution?: PatternDistribution;
  count1?: Scalar;
  count2?: Scalar;
  spacing1?: QuantityInput;
  spacing2?: QuantityInput;
  sizeStart?: number;
  sizeEnd?: number;
  spacingEnd?: QuantityInput | null;
  radiusStart?: QuantityInput | null;
  radiusEnd?: QuantityInput | null;
  skipped?: PatternPlace[];
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

function given(p: Partial<Record<keyof Given, unknown>>): Given {
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && k !== "feature")) as Given;
}

function quantityOf(input: QuantityInput, kind: "length" | "angle", env: ParseEnv, path: string, sign: "nonZero" | "any" = "nonZero"): Quantity {
  const r = resolveQuantity(input, kind, env, path, sign);
  return r.ok ? r.value : failParams(r.issues);
}

/** A distance from the axis: a length of at least 0, or null (the source's own; the start's). */
function radiusOf(input: QuantityInput | null, env: ParseEnv, path: string): Quantity | null {
  if (input === null) return null;
  const q = quantityOf(input, "length", env, path, "any");
  if (q.value < 0) failParams([{ path, message: "A distance from the axis is at least 0.", code: "tooSmall" }]);
  return q;
}

/** The fields a layout takes: a reference of another layout is refused by name, not dropped without a word. */
const LAYOUT_FIELDS: Readonly<Record<PatternLayout, readonly (keyof Given)[]>> = {
  rectangular: ["direction1", "direction2", "count2", "spacing2", "spacingEnd"],
  circular: ["axis", "radiusStart", "radiusEnd"],
  path: ["path", "orientation"],
};

/** The progression belongs to rows and to the circular layout, never to a path. */
const PROGRESSION_FIELDS: readonly (keyof Given)[] = ["sizeStart", "sizeEnd"];

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
function draftFrom(ctx: CommandContext, featureId: string | null, g: Given, before: PatternDraft): PatternDraft {
  const layout = g.layout ?? before.layout;
  const otherLayouts = (Object.keys(LAYOUT_FIELDS) as PatternLayout[]).filter((l) => l !== layout).flatMap((l) => LAYOUT_FIELDS[l]);
  for (const key of otherLayouts) {
    if (g[key] !== undefined && !LAYOUT_FIELDS[layout].includes(key)) failParams([{ path: key, message: `${key} does not belong to the layout ${layout}.`, code: "notAllowed" }]);
  }
  if (layout === "path") {
    for (const key of PROGRESSION_FIELDS) if (g[key] !== undefined) failParams([{ path: key, message: `${key} does not belong to the layout path.`, code: "notAllowed" }]);
  }
  const relaid = layout !== before.layout;
  const start = layoutStart(layout);
  const distribution = g.distribution ?? (relaid ? start.distribution : before.distribution);
  const doc = ctx.store.getSnapshot();
  const env: ParseEnv = { settings: doc.settings, scope: () => documentScope(doc) };
  const kind = layout === "circular" ? "angle" : "length";
  const spacing1 = g.spacing1 !== undefined ? quantityOf(g.spacing1, kind, env, "spacing1") : relaid ? start.spacing1 : before.spacing1;
  const spacing2 = g.spacing2 !== undefined ? quantityOf(g.spacing2, "length", env, "spacing2") : before.spacing2;
  const direction2 = g.direction2 ?? (relaid ? null : before.direction2);
  if ((g.count2 !== undefined || g.spacing2 !== undefined) && !direction2) failParams([{ path: "direction2", message: "count2 and spacing2 need direction2.", code: "required" }]);
  // A count not given keeps the step's own, its formula included.
  const count1 = g.count1 ?? before.count1;
  if (layout === "circular") {
    const turn = distribution === "spacing" ? (count1.value - 1) * Math.abs(spacing1.value) >= 360 : Math.abs(spacing1.value) > 360;
    if (turn) failParams([{ path: "spacing1", message: "Together the copies reach beyond a full turn; a total angle (distribution extent) of exactly 360° spreads them all around.", code: "turnTooLarge" }]);
  }
  // The progression: a value not given keeps the step's own (its formula included); a new layout starts without one.
  const spacingEnd = g.spacingEnd !== undefined ? (g.spacingEnd === null ? null : quantityOf(g.spacingEnd, "length", env, "spacingEnd")) : relaid ? null : before.spacingEnd;
  if (spacingEnd && distribution !== "spacing") failParams([{ path: "spacingEnd", message: "spacingEnd needs the distribution spacing; an extent spreads the places evenly.", code: "notAllowed" }]);
  if (spacingEnd && spacingEnd.value > 0 !== spacing1.value > 0) failParams([{ path: "spacingEnd", message: "spacingEnd runs the same way as spacing1 (the same sign).", code: "sign" }]);
  const radiusStart = g.radiusStart !== undefined ? radiusOf(g.radiusStart, env, "radiusStart") : relaid ? null : before.radiusStart;
  const radiusEnd = g.radiusEnd !== undefined ? radiusOf(g.radiusEnd, env, "radiusEnd") : relaid ? null : before.radiusEnd;
  const operation = g.operation ?? before.choice.operation;
  const targets = operation === "newBody" ? [] : (g.targets ?? before.choice.targets);
  if (operation === "newBody" && g.targets !== undefined) failParams([{ path: "targets", message: "New bodies have no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(doc, featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  const source = g.source ?? before.source;
  return {
    source,
    objects: g.objects ?? (g.source !== undefined && g.source !== before.source ? [] : before.objects),
    layout,
    direction1: g.direction1 ?? (relaid ? null : before.direction1),
    direction2,
    axis: g.axis ?? (relaid ? null : before.axis),
    path: g.path ?? (relaid ? [] : before.path),
    orientation: g.orientation ?? (relaid ? "identical" : before.orientation),
    distribution,
    count1,
    count2: g.count2 ?? before.count2,
    spacing1,
    spacing2,
    sizeStart: g.sizeStart !== undefined ? { value: g.sizeStart } : before.sizeStart,
    sizeEnd: g.sizeEnd !== undefined ? { value: g.sizeEnd } : before.sizeEnd,
    spacingEnd,
    radiusStart,
    radiusEnd,
    skipped: g.skipped ?? (relaid ? [] : before.skipped),
    choice: { operation, targets },
  };
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: PatternEditor) {
  const bodies = editor.bodyIds;
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, bodies };
}

export function definePatternCommands(registry: CommandRegistry): void {
  registry.define({
    id: "pattern.create",
    title: "commands.pattern.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, p) => {
      const g = given(p);
      const draft = draftFrom(ctx, null, g, defaultDraft({ ...(g.layout ? { layout: g.layout } : {}) }));
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startPattern(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "pattern.edit",
    title: "commands.pattern.edit",
    params: object(editShape),
    available: needsPattern,
    run: async (ctx, p) => {
      const feature = patternStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no pattern step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, given(p), draftOf(feature));
      const editor = editPattern(hostFor(ctx), feature.id);
      editor.set(draft);
      return commit(editor);
    },
  });
}

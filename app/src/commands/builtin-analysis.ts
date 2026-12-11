// Commands on the analysis entries of the document: add, rename, change settings, change the target, show and hide (the eye in the browser tree)
// and delete. The "Analyse" menu and the node "Analysen" of the browser tree run them; the later AI interface calls the same ones. Every command is
// one undo step; the work itself is in document/analyses.ts. Which kinds, targets and settings there are comes from the kinds that are offered
// (analyses/rules.ts, analyses/registry.ts), so a new kind changes nothing here.
import { analysisOf } from "../analyses/registry.ts";
import { rulesOf } from "../analyses/rules.ts";
import type { AnalysisTarget } from "../analyses/types.ts";
import {
  ANALYSIS_KINDS,
  MAX_ANALYSIS_NAME_LENGTH,
  analysesOf,
  createAnalysis,
  deleteAnalysis,
  nextAnalysisName,
  renameAnalysis,
  setAnalysisTarget,
  setAnalysisVisible,
  updateAnalysisSettings,
  type AnalysisEditFailure,
  type NewAnalysis,
} from "../document/index.ts";
import type { Analysis } from "../document/types.ts";
import { fail, failParams, type CommandRegistry } from "./registry.ts";
import { array, boolean, object, oneOf, optional, string, type Param, type ParamIssue, type Shape } from "./params.ts";

const analysisId = string({ minLength: 1, description: "Id of the analysis entry (\"a3\")." });
const entryName = (description: string) => string({ minLength: 1, maxLength: MAX_ANALYSIS_NAME_LENGTH, description });

const faceRef = object({ body: string({ minLength: 1 }), face: string({ minLength: 1, description: "Persistent face name." }) });
const edgeRef = object({ body: string({ minLength: 1 }), edge: string({ minLength: 1, description: "Persistent edge name." }) });

/** The fields of a target, each named with the target kinds that need it. */
const TARGET_FIELDS = {
  component: optional(string({ minLength: 1, description: "component: the id of the component." })),
  bodies: optional(array(string({ minLength: 1 }), { minItems: 1, description: "bodies: the ids of the bodies." })),
  faces: optional(array(faceRef, { minItems: 1, description: "faces: the faces by body and persistent name." })),
  edges: optional(array(edgeRef, { minItems: 1, description: "edges: the edges by body and persistent name." })),
  sketch: optional(string({ minLength: 1, description: "sketchCurves, sketch: the id of the sketch step." })),
  curves: optional(array(string({ minLength: 1 }), { minItems: 1, description: "sketchCurves: the ids of the curves of that sketch." })),
} as const satisfies Shape;

type TargetKind = AnalysisTarget["kind"];
const FIELDS_OF: Readonly<Record<TargetKind, readonly (keyof typeof TARGET_FIELDS)[]>> = {
  component: ["component"],
  allBodies: [],
  bodies: ["bodies"],
  faces: ["faces"],
  edges: ["edges"],
  sketchCurves: ["sketch", "curves"],
  sketch: ["sketch"],
};

/** The target as a command takes it: its kind and the fields that kind needs (the others are left out). Only what an offered kind can have. */
function targetParamOf(kinds: readonly Analysis["kind"][]) {
  const usedBy = new Map<string, Analysis["kind"][]>();
  for (const kind of kinds) {
    const key = rulesOf(kind).targets.kinds.join(", ");
    usedBy.set(key, [...(usedBy.get(key) ?? []), kind]);
  }
  const targets = [...new Set(kinds.flatMap((kind) => rulesOf(kind).targets.kinds))];
  const needed = new Set<string>(targets.flatMap((target) => FIELDS_OF[target]));
  const fields = Object.fromEntries(Object.entries(TARGET_FIELDS).filter(([name]) => needed.has(name))) as Partial<typeof TARGET_FIELDS>;
  return object(
    { kind: oneOf(targets, { description: [...usedBy].map(([list, users]) => `${list}: for ${users.join(", ")}.`).join(" ") }), ...(fields as typeof TARGET_FIELDS) },
    { description: "What the entry is about." },
  );
}

/** A setting two kinds have under the same name with other values: what one of them takes. The document check holds it to the entry's own kind. */
function either(params: readonly Param<unknown, boolean>[]): Param<unknown, true> {
  return {
    schema: { anyOf: params.map((p) => p.schema) },
    optional: true,
    parse(input, env, path) {
      const issues: ParamIssue[] = [];
      for (const param of params) {
        const read = param.parse(input, env, path);
        if (read.ok) return read;
        issues.push(...read.issues);
      }
      return { ok: false, issues };
    },
  };
}

/** The settings of the kinds together; the ones that do not belong to the entry's kind are refused by the document. */
function settingsParamOf(kinds: readonly Analysis["kind"][]) {
  const byName = new Map<string, Map<string, Param<unknown, boolean>>>();
  for (const kind of kinds) {
    for (const [name, param] of Object.entries(analysisOf(kind).settings)) {
      const forms = byName.get(name) ?? new Map<string, Param<unknown, boolean>>();
      const form = JSON.stringify(param.schema);
      if (!forms.has(form)) forms.set(form, param);
      byName.set(name, forms);
    }
  }
  const shape: Shape = Object.fromEntries([...byName].map(([name, forms]) => [name, forms.size === 1 ? [...forms.values()][0]! : either([...forms.values()])]));
  return object(shape, { description: "Settings of the entry's kind." });
}

type TargetFields = {
  kind: TargetKind;
  component?: string | undefined;
  bodies?: string[] | undefined;
  faces?: { body: string; face: string }[] | undefined;
  edges?: { body: string; edge: string }[] | undefined;
  sketch?: string | undefined;
  curves?: string[] | undefined;
};

/** The document's target from the command's fields; a field the kind needs and the command lacks answers invalid_params. */
function targetOf(input: TargetFields): AnalysisTarget {
  const need = <T>(value: T | undefined, field: string): T => {
    if (value === undefined) return failParams([{ path: `target.${field}`, message: `target.${field} is required for a target of kind "${input.kind}".`, code: "required" }]);
    return value;
  };
  switch (input.kind) {
    case "component":
      return { kind: "component", component: need(input.component, "component") };
    case "allBodies":
      return { kind: "allBodies" };
    case "bodies":
      return { kind: "bodies", bodies: need(input.bodies, "bodies") };
    case "faces":
      return { kind: "faces", faces: need(input.faces, "faces") };
    case "edges":
      return { kind: "edges", edges: need(input.edges, "edges") };
    case "sketchCurves":
      return { kind: "sketchCurves", sketch: need(input.sketch, "sketch"), curves: need(input.curves, "curves") };
    case "sketch":
      return { kind: "sketch", sketch: need(input.sketch, "sketch") };
  }
}

/** Answers a refused edit with the error the caller can act on. */
function refuse(failure: AnalysisEditFailure): never {
  switch (failure.reason) {
    case "invalid_name":
      return failParams(failure.problems.map((message) => ({ path: "name", message, code: failure.reason })));
    case "invalid_target":
      return failParams(failure.problems.map((message) => ({ path: "target", message, code: failure.reason })));
    case "invalid_settings":
      return failParams(failure.problems.map((message) => ({ path: "settings", message, code: failure.reason })));
    case "too_many":
      return fail("refused", `The document holds ${failure.limit} analysis entries already, which is the most it can hold; delete one first.`, { reason: "too_many", limit: failure.limit });
    case "not_found":
      return fail("not_found", `No analysis entry has the id "${failure.id}".`, { id: failure.id });
  }
}

export function defineAnalysisCommands(registry: CommandRegistry): void {
  const targetParam = targetParamOf(ANALYSIS_KINDS);
  const settingsParam = settingsParamOf(ANALYSIS_KINDS);

  registry.define({
    id: "analysis.add",
    title: "commands.analysis.add",
    params: object({
      kind: oneOf(ANALYSIS_KINDS, { description: "What the entry shows." }),
      name: optional(entryName("Name of the entry. Default \"<kind word> <n>\" with the first number no entry of the kind carries yet.")),
      target: targetParam,
      settings: optional(settingsParam),
      visible: optional(boolean({ description: "The eye of the entry; default true." })),
    }),
    run: (ctx, p) => {
      const target = targetOf(p.target);
      const name = p.name ?? nextAnalysisName(analysesOf(ctx.store.getSnapshot()), p.kind, p.kind);
      const input = { kind: p.kind, name, target, ...(p.settings ? { settings: p.settings } : {}), ...(p.visible === undefined ? {} : { visible: p.visible }) } as NewAnalysis;
      const result = createAnalysis(ctx.store, input);
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis, hidden: result.hidden };
    },
  });

  registry.define({
    id: "analysis.rename",
    title: "commands.analysis.rename",
    params: object({ id: analysisId, name: entryName("The new name; spaces around it are dropped.") }),
    run: (ctx, p) => {
      const result = renameAnalysis(ctx.store, p.id, p.name);
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis, changed: result.changed };
    },
  });

  registry.define({
    id: "analysis.setSettings",
    title: "commands.analysis.setSettings",
    params: object({ id: analysisId, settings: settingsParam }),
    run: (ctx, p) => {
      const result = updateAnalysisSettings(ctx.store, p.id, p.settings);
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis, changed: result.changed };
    },
  });

  registry.define({
    id: "analysis.setTarget",
    title: "commands.analysis.setTarget",
    params: object({ id: analysisId, target: targetParam }),
    run: (ctx, p) => {
      const result = setAnalysisTarget(ctx.store, p.id, targetOf(p.target));
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis, changed: result.changed, hidden: result.hidden };
    },
  });

  registry.define({
    id: "analysis.setVisible",
    title: "commands.analysis.setVisible",
    params: object({ id: analysisId, visible: boolean({ description: "The eye: true shows the entry (and hides the entries it displaces), false hides it." }) }),
    run: (ctx, p) => {
      const result = setAnalysisVisible(ctx.store, p.id, p.visible);
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis, changed: result.changed, hidden: result.hidden };
    },
  });

  registry.define({
    id: "analysis.delete",
    title: "commands.analysis.delete",
    params: object({ id: analysisId }),
    run: (ctx, p) => {
      const result = deleteAnalysis(ctx.store, p.id);
      if (!result.ok) return refuse(result);
      return { analysis: result.analysis satisfies Analysis };
    },
  });
}

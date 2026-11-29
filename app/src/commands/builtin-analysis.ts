// Commands on the analysis entries of the document (zebra, curvature map, curvature comb): add, rename, change settings, change the
// target, show and hide (the eye in the browser tree) and delete. The "Analyse" menu and the node "Analysen" of the browser tree run them;
// the later AI interface calls the same ones. Every command is one undo step; the work itself is in document/analyses.ts.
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
import type { Analysis, CombTarget, SurfaceTarget } from "../document/types.ts";
import { fail, failParams, type CommandRegistry } from "./registry.ts";
import { array, boolean, number, object, oneOf, optional, string } from "./params.ts";

const analysisId = string({ minLength: 1, description: "Id of the analysis entry (\"a3\")." });
const entryName = (description: string) => string({ minLength: 1, maxLength: MAX_ANALYSIS_NAME_LENGTH, description });

const faceRef = object({ body: string({ minLength: 1 }), face: string({ minLength: 1, description: "Persistent face name." }) });
const edgeRef = object({ body: string({ minLength: 1 }), edge: string({ minLength: 1, description: "Persistent edge name." }) });

/** The target as a command takes it: its kind and the fields that kind needs (the others are left out). */
const targetParam = object(
  {
    kind: oneOf(["component", "allBodies", "faces", "edges", "sketchCurves", "sketch"] as const, {
      description: "component, allBodies, faces: for a zebra or a curvature map. edges, sketchCurves, sketch: for a curvature comb.",
    }),
    component: optional(string({ minLength: 1, description: "component: the id of the component." })),
    faces: optional(array(faceRef, { minItems: 1, description: "faces: the faces by body and persistent name." })),
    edges: optional(array(edgeRef, { minItems: 1, description: "edges: the edges by body and persistent name." })),
    sketch: optional(string({ minLength: 1, description: "sketchCurves, sketch: the id of the sketch step." })),
    curves: optional(array(string({ minLength: 1 }), { minItems: 1, description: "sketchCurves: the ids of the curves of that sketch." })),
  },
  { description: "What the entry colours or combs." },
);

const rangeParam = object({ mode: oneOf(["auto", "manual"] as const), min: number(), max: number() }, { description: "The values the colour bar spans; min is less than max." });

/** The settings of any kind; the ones that do not belong to the entry's kind are refused. */
const settingsParam = object(
  {
    direction: optional(oneOf(["horizontal", "vertical", "diagonal"] as const)),
    spacing: optional(number({ min: 6, max: 28, description: "Zebra: distance between two stripes in degrees." })),
    fixedTo: optional(oneOf(["environment", "view"] as const)),
    accuracy: optional(oneOf(["fine", "veryFine"] as const)),
    showEdges: optional(boolean()),
    curvature: optional(oneOf(["gaussian", "mean", "max"] as const)),
    range: optional(rangeParam),
    teeth: optional(number({ integer: true, min: 2, max: 1000 })),
    lengthScale: optional(number({ min: 0.001, max: 100000 })),
    envelope: optional(boolean()),
    side: optional(oneOf(["outside", "inside"] as const)),
  },
  { description: "Settings of the entry's kind." },
);

type TargetFields = {
  kind: "component" | "allBodies" | "faces" | "edges" | "sketchCurves" | "sketch";
  component?: string | undefined;
  faces?: { body: string; face: string }[] | undefined;
  edges?: { body: string; edge: string }[] | undefined;
  sketch?: string | undefined;
  curves?: string[] | undefined;
};

/** The document's target from the command's fields; a field the kind needs and the command lacks answers invalid_params. */
function targetOf(input: TargetFields): SurfaceTarget | CombTarget {
  const need = <T>(value: T | undefined, field: string): T => {
    if (value === undefined) return failParams([{ path: `target.${field}`, message: `target.${field} is required for a target of kind "${input.kind}".`, code: "required" }]);
    return value;
  };
  switch (input.kind) {
    case "component":
      return { kind: "component", component: need(input.component, "component") };
    case "allBodies":
      return { kind: "allBodies" };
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
  registry.define({
    id: "analysis.add",
    title: "commands.analysis.add",
    params: object({
      kind: oneOf(ANALYSIS_KINDS, { description: "zebra, curvatureMap or curvatureComb." }),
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

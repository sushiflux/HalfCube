// The commands of the loft step: `loft.create` and `loft.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The sections, start points, rails and the centre line are named by the caller as the document stores them: a command never works one out
// from the geometry. Whether the areas exist, whether the sections can be matched (loft_incompatible without start points), whether a rail
// touches every section (rail_off_section) is the engine's answer when the step is previewed.
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, string } from "../../commands/params.ts";
import type { ParamIssue } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import type { LoftDraft, LoftEditor } from "./loft-editor.ts";
import { LOFT_MAX_RAILS, loftStep, type LoftGuide, type LoftSection } from "./loft-feature.ts";
import { defaultDraft, draftOf, editLoft, hostOf, startLoft } from "./loft-start.ts";

const GUIDES = ["none", "rails", "centreLine"] as const satisfies readonly LoftGuide[];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const curveChain = (description: string) =>
  array(geomRef("curve", { description: "A link: a sketch curve { kind: sketchCurve, sketch, curve } or a body edge { kind: bodyEdge, edge: { body, edge } }." }), {
    minItems: 1,
    description,
  });

const shape = {
  sections: array(
    object({
      profile: optional(
        object({ sketch: string({ minLength: 1, description: "Id of the sketch step." }), region: string({ minLength: 1, description: "Key of the closed area, as the engine names it." }) }),
      ),
      point: optional(geomRef("point", { description: "A point the loft ends in (only the first or the last section): a sketch point, a corner, a construction point." })),
      start: optional(
        geomRef("point", {
          description:
            "A point on the outline of an area where its curves start to be matched with the other sections (a sketch point of the outline). Sections with different numbers of curves need it on every section; they are matched by arc length from it.",
        }),
      ),
    }),
    { minItems: 2, description: "The sections in order: each exactly one of profile (a closed area) and point (first or last only)." },
  ),
  ruled: optional(boolean({ description: "Straight faces between neighbouring sections instead of smooth ones. Default false." })),
  closed: optional(boolean({ description: "The loft runs from the last section back to the first (at least three areas, no point). Default false." })),
  guide: optional(oneOf(GUIDES, { description: "none (default): free; rails: the outline follows the rails; centreLine: the sections follow the centre line." })),
  rails: optional(array(curveChain("A rail as a chain in order; it touches every section."), { minItems: 1, maxItems: LOFT_MAX_RAILS, description: `guide rails only: one or ${LOFT_MAX_RAILS} rails.` })),
  centreLine: optional(curveChain("guide centreLine only: the chain the sections follow, in order.")),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the loft step." }), ...shape, sections: optional(shape.sections) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.loft.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "sketch") ? true : { reason: "no_sketch", message: "The document has no sketch to loft." };
}

function needsLoft(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "loft") ? true : { reason: "no_loft", message: "The document has no loft." };
}

interface GivenSection {
  profile?: { sketch: string; region: string } | undefined;
  point?: GeomRef | undefined;
  start?: GeomRef | undefined;
}

interface Given {
  sections?: GivenSection[];
  ruled?: boolean;
  closed?: boolean;
  guide?: LoftGuide;
  rails?: GeomRef[][];
  centreLine?: GeomRef[];
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

/** The sections as the step stores them, or every issue with them (one of profile and point, a point only at an end, no start on a point). */
function sectionsFrom(given: readonly GivenSection[]): LoftSection[] {
  const issues: ParamIssue[] = [];
  given.forEach((s, i) => {
    if ((s.profile !== undefined) === (s.point !== undefined)) {
      issues.push({ path: `sections.${i}`, message: "A section is exactly one of profile (a closed area) and point.", code: "oneOf" });
    }
    if (s.point && i !== 0 && i !== given.length - 1) {
      issues.push({ path: `sections.${i}.point`, message: "Only the first and the last section may be a point.", code: "notAllowed" });
    }
    if (s.point && s.start) issues.push({ path: `sections.${i}.start`, message: "A point section has no outline to start on.", code: "notAllowed" });
  });
  if (issues.length > 0) failParams(issues);
  return given.map((s) =>
    s.point ? { point: s.point } : { profile: { sketch: s.profile!.sketch, region: s.profile!.region }, ...(s.start ? { start: s.start } : {}) },
  );
}

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
function draftFrom(ctx: CommandContext, featureId: string | null, given: Given, before: LoftDraft): LoftDraft {
  const sections = given.sections ? sectionsFrom(given.sections) : before.sections;
  if (!sections.some((s) => s.profile)) failParams([{ path: "sections", message: "A loft needs at least one closed area among its sections.", code: "required" }]);
  const ruled = given.ruled ?? before.ruled;
  const closed = given.closed ?? before.closed;
  if (closed && (sections.length < 3 || sections.some((s) => s.point))) {
    failParams([{ path: "closed", message: "A closed loft needs at least three sections and no point section.", code: "notAllowed" }]);
  }
  const guide = given.guide ?? (given.rails ? "rails" : given.centreLine ? "centreLine" : before.guide);
  if (given.rails && guide !== "rails") failParams([{ path: "rails", message: "Rails belong to the guide rails.", code: "notAllowed" }]);
  if (given.centreLine && guide !== "centreLine") failParams([{ path: "centreLine", message: "The centre line belongs to the guide centreLine.", code: "notAllowed" }]);
  const rails = guide === "rails" ? (given.rails ?? before.rails) : [];
  const centreLine = guide === "centreLine" ? (given.centreLine ?? before.centreLine) : [];
  if (guide === "rails" && rails.length === 0) failParams([{ path: "rails", message: "The guide rails needs at least one rail.", code: "required" }]);
  if (guide === "centreLine" && centreLine.length === 0) failParams([{ path: "centreLine", message: "The guide centreLine needs the centre line.", code: "required" }]);
  const operation = given.operation ?? before.choice.operation;
  const targets = operation === "newBody" ? [] : (given.targets ?? before.choice.targets);
  if (operation === "newBody" && given.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { sections, ruled, closed, guide, rails, centreLine, choice: { operation, targets } };
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: LoftEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

function givenOf(p: {
  sections?: GivenSection[] | undefined;
  ruled?: boolean | undefined;
  closed?: boolean | undefined;
  guide?: LoftGuide | undefined;
  rails?: GeomRef[][] | undefined;
  centreLine?: GeomRef[] | undefined;
  operation?: (typeof OPERATIONS)[number] | undefined;
  targets?: string[] | undefined;
}): Given {
  return {
    ...(p.sections ? { sections: p.sections } : {}),
    ...(p.ruled !== undefined ? { ruled: p.ruled } : {}),
    ...(p.closed !== undefined ? { closed: p.closed } : {}),
    ...(p.guide ? { guide: p.guide } : {}),
    ...(p.rails ? { rails: p.rails } : {}),
    ...(p.centreLine ? { centreLine: p.centreLine } : {}),
    ...(p.operation ? { operation: p.operation } : {}),
    ...(p.targets ? { targets: p.targets } : {}),
  };
}

export function defineLoftCommands(registry: CommandRegistry): void {
  registry.define({
    id: "loft.create",
    title: "commands.loft.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      const draft = draftFrom(ctx, null, givenOf(p), defaultDraft());
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startLoft(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "loft.edit",
    title: "commands.loft.edit",
    params: object(editShape),
    available: needsLoft,
    run: async (ctx, p) => {
      const feature = loftStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no loft step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, givenOf(p), draftOf(feature));
      const editor = editLoft(hostFor(ctx), feature.id);
      editor.set(draft);
      return commit(editor);
    },
  });
}

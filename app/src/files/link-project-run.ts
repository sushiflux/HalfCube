// Puts a file in as a part that stays the part of it, and takes over a newer state of such a file (link-project.ts makes the plans, link-types.ts says what they are
// for). As with an insertion the engine builds the planned document once as a preview, and what it built stays in its cache, so the commit after it costs nothing.
//
// A take-over stops between the two: the preview stands and the user reads what the new state does to the document. The report needs both, what was built of the
// document before and of the plan, so it is true for exactly the document it was made for; when that changed meanwhile, nothing is committed and the caller asks again.
//
// A step of the new state that is red is one of two things. It is red in the file as well: then the file is like that, and the report says so. Or it is built there and
// fails here: then the part would not be what the file says, and the take-over is refused. Only the file on its own can tell, so it is built for that, as a preview too.
//
// A step can also be red because the engine dropped a mesh or a shape it was given (it keeps those no built step uses only as long as there is room). That says nothing
// about the file: the bytes are here, so they are sent once more and the state is built again before anything is read from it.
import type { HalfCubeDocument } from "../document/types.ts";
import { partMark } from "../document/links.ts";
import type { ModelView } from "../model/editors.ts";
import type { StepStatus } from "../engine/generated/protocol.ts";
import type { ModelSync } from "../model/model-sync.ts";
import type { InsertFacts, InsertPlace } from "./insert-project.ts";
import { ATTEMPTS, commitBuilt, HeldFiles, notBuilt, type InsertTarget } from "./insert-project-run.ts";
import { counted, planLink, planTakeOver } from "./link-project.ts";
import { takeOverReport, type Built } from "./link-report.ts";
import type { LinkNotes, LinkPlan, LinkRefusal, SourceFile, TakeOverEnd, TakeOverPlan, TakeOverReport, TakeOverStep } from "./link-types.ts";

export type LinkOutcome =
  | { kind: "done"; component: string; occurrence: string; facts: InsertFacts; notes: LinkNotes }
  | { kind: "refused"; refusal: LinkRefusal }
  /** The engine did not get to an answer. Nothing was changed. */
  | { kind: "failed"; error: Error }
  | { kind: "cancelled" };

/** Puts the file in as a linked part, as one undo step; the document is only changed when the outcome is "done". */
export async function linkProject(target: InsertTarget, source: SourceFile, place: InsertPlace): Promise<LinkOutcome> {
  const { document: store } = target;
  const outcome = await commitBuilt<Extract<LinkPlan, { ok: true }>, LinkRefusal>(target, source.files, (before, fileBytes) =>
    planLink(before, source, { ...place, nextId: store.nextIdValue, nextParameter: store.nextParameterValue, fileBytes, newId: (kind) => store.newId(kind) }),
  );
  if (outcome.kind !== "done") return outcome;
  const { component, occurrence, facts, notes } = outcome.plan;
  source.isFileOf?.(component);
  return { kind: "done", component, occurrence, facts, notes };
}

export interface TakeOverTarget extends InsertTarget {
  sync: InsertTarget["sync"] & Pick<ModelSync, "refresh" | "getView" | "shownDocument">;
}

/** How often a state is built again because the engine had dropped a mesh or a shape of it. */
const RESENDS = 3;

const lacksFile = (step: StepStatus): boolean => step.state === "error" && (step.problem?.code === "mesh_missing" || step.problem?.code === "shape_missing");

type Ready = Extract<TakeOverPlan, { ok: true; doc: HalfCubeDocument }>;

/**
 * Plans the take-over of a chosen file for a linked part, builds it and says what it does. With "ready" the preview stands until accept() or cancel() is called, one of
 * which has to come; every other answer leaves the document and the view as they were.
 */
export async function takeOver(target: TakeOverTarget, component: string, source: SourceFile): Promise<TakeOverStep> {
  const { document: store, meshes, sync } = target;
  const held = new HeldFiles(meshes, source.files);
  let previewed = false;
  let open = false;
  const clear = (): void => {
    if (previewed) void sync.clearPreview();
    held.release();
  };
  /** Builds a document in place of the open one; the view, or what to answer. */
  const show = async (doc: HalfCubeDocument): Promise<ModelView | "again" | Exclude<TakeOverStep, { kind: "ready" | "same" }>> => {
    previewed = true;
    const built = await sync.setPreview({ build: () => doc, features: [] });
    return built.kind === "superseded" ? "again" : withFiles(target, doc, built);
  };
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const before = store.getSnapshot();
      const plan = planTakeOver(before, component, source, { nextId: store.nextIdValue, nextParameter: store.nextParameterValue, fileBytes: held.sizeOf, newId: (kind) => store.newId(kind) });
      if (!plan.ok) return { kind: "refused", refusal: plan.refusal };
      if (plan.state === "same") {
        // Nothing to change, but the user may have found the file again in another place that has the same name in the project.
        source.isFileOf?.(component);
        return { kind: "same", file: source.file };
      }
      const former = before.links!.find((l) => l.component === component)!.file;
      const ready = (report: TakeOverReport): TakeOverStep => {
        open = true;
        return decision(target, before, plan, source, report, clear);
      };
      if (plan.state === "sameContent") return ready(nothingChanged(source.file, former));
      const stopped = sync.refusalFor(plan.doc);
      if (stopped) return { kind: "failed", error: stopped };

      const old = await viewOf(target, before);
      if (old === "again") continue;
      if ("kind" in old) return old;
      held.hold();
      let view = await show(plan.doc);
      if (view === "again") continue;
      if ("kind" in view) return view;

      const red = newlyRed(plan, component, old, view);
      const lacking = red.find((s) => s.lacksFile);
      if (lacking) return { kind: "failed", error: new Error(`The engine does not keep the mesh file of the step "${lacking.name}": ${lacking.message}`) };
      let failing: string[] = [];
      if (red.length > 0) {
        // Under the id of the open document, so the engine takes it for a state of that one and keeps what it saved of it.
        const alone = await show({ ...source.doc, documentId: before.documentId });
        if (alone === "again") continue;
        if ("kind" in alone) return alone;
        const lacksThere = alone.steps.find(lacksFile);
        if (lacksThere) return { kind: "failed", error: new Error(`The engine does not keep a mesh file of the project: ${lacksThere.problem?.message ?? ""}`) };
        const redThere = new Set(redSteps(alone).map((s) => s.featureId));
        const here = red.find((s) => !redThere.has(s.inFile));
        if (here) return { kind: "refused", refusal: { reason: "step_failed", step: here.name, message: here.message } };
        failing = red.map((s) => s.name);
        view = await show(plan.doc);
        if (view === "again") continue;
        if ("kind" in view) return view;
      }
      if (store.getSnapshot() !== before) continue;
      const shown: Built = { doc: plan.doc, view };
      return ready(takeOverReport({ state: plan.state, component: { before: component, after: plan.component }, other: plan.other, file: source.file, formerFile: former, before: { doc: before, view: old }, after: shown, failing }));
    }
    return { kind: "cancelled" };
  } finally {
    if (!open) clear();
  }
}

/** What was built of the open document, computed again when the view shows another state or none. */
async function viewOf(target: TakeOverTarget, doc: HalfCubeDocument): Promise<ModelView | "again" | Exclude<TakeOverStep, { kind: "ready" | "same" }>> {
  const { sync } = target;
  if (sync.shownDocument() === doc && !sync.getView().steps.some(lacksFile)) return sync.getView();
  return withFiles(target, doc, await sync.refresh());
}

/** The view of the state that was just built. When the engine lacked a file that is at hand, it gets it once more with the same state. */
async function withFiles({ sync, meshes }: TakeOverTarget, doc: HalfCubeDocument, first: Awaited<ReturnType<ModelSync["refresh"]>>): Promise<ModelView | "again" | Exclude<TakeOverStep, { kind: "ready" | "same" }>> {
  const atHand = new Set(doc.timeline.flatMap((f) => ("checksum" in f && meshes.bytesOf(f.checksum) !== undefined ? [f.id] : [])));
  let built = first;
  for (let resend = 0; ; resend++) {
    if (built.kind === "failed") return notBuilt(built.error);
    if (sync.shownDocument() !== doc) return "again";
    const view = sync.getView();
    if (resend === RESENDS || !view.steps.some((s) => lacksFile(s) && atHand.has(s.featureId))) return view;
    // The view noticed it as well and asks for the state again (ModelMeshes.needsAgain); this request takes the place of that one, and its answer can be waited for.
    built = await sync.refresh();
  }
}

const redSteps = (view: Pick<ModelView, "steps">) => view.steps.filter((s) => s.state === "error");

/** The steps of the part that are red in the plan and were not in the document, with what they are called in the file. */
function newlyRed(plan: Ready, component: string, before: ModelView, after: ModelView): { name: string; message: string; inFile: string; lacksFile: boolean }[] {
  const mark = partMark(plan.component)!;
  const known = plan.component === component ? new Set(redSteps(before).flatMap((s) => (plan.other(s.featureId) ? [] : [s.featureId]))) : new Set<string>();
  const names = new Map(plan.doc.timeline.map((f) => [f.id, f.name]));
  return redSteps(after)
    .filter((s) => s.featureId.startsWith(mark, 1) && !known.has(s.featureId))
    .map((s) => ({ name: names.get(s.featureId) ?? s.featureId, message: s.problem?.message ?? "", inFile: s.featureId.slice(0, 1) + s.featureId.slice(1 + mark.length), lacksFile: lacksFile(s) }));
}

const nothingChanged = (file: string, former: string): TakeOverReport => ({
  state: "sameContent",
  file,
  ...(former === file ? {} : { formerFile: former }),
  bodies: { changed: counted([]), added: counted([]), removed: counted([]) },
  innerParts: 0,
  losses: [],
  failing: counted([]),
});

/** The answer that waits for the user. Whatever is called first counts, and calling again does nothing. */
function decision({ document: store }: TakeOverTarget, before: HalfCubeDocument, plan: Ready, source: SourceFile, report: TakeOverReport, clear: () => void): TakeOverStep {
  let end: TakeOverEnd | null = null;
  const once = (decide: () => TakeOverEnd): TakeOverEnd => {
    if (end !== null) return end;
    end = { kind: "changed" };
    try {
      return (end = decide());
    } finally {
      clear();
    }
  };
  return {
    kind: "ready",
    report,
    accept: () =>
      once(() => {
        if (store.getSnapshot() !== before) return { kind: "changed" };
        store.commit(plan.doc, plan.permit);
        source.isFileOf?.(plan.component);
        return { kind: "done", component: plan.component };
      }),
    cancel: () => void once(() => ({ kind: "changed" })),
  };
}

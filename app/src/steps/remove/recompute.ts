// "Alle berechnen" as far as the app knows it: how the model's engine side is reached, and what an answer of the engine is summed up to
// for the status line. The work itself is ModelSync.recomputeAll (model/model-sync.ts): it sends model.sync with noCache, so the engine rebuilds every
// step, and it lets go of what was held back (the steps that ended the engine, a cancelled state). Pure apart from the lookup.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { tryEditorHost } from "../../model/preview-host.ts";

/** The engine side of the model as "Alle berechnen" uses it (ModelSync is one, structurally). */
export interface RecomputeHost {
  recomputeAll(): Promise<LatestResult<Reply<"model.sync">>>;
}

const isRecomputeHost = (value: unknown): value is RecomputeHost => typeof value === "object" && value !== null && typeof (value as RecomputeHost).recomputeAll === "function";

/** The engine side of a model that can recompute everything, or null (a stand-in without one). */
export function recomputeHostOf(model: HalfCubeModel): RecomputeHost | null {
  const sync: unknown = tryEditorHost(model)?.sync;
  return isRecomputeHost(sync) ? sync : null;
}

/** What the engine answered to a recompute, for the status line and for the command's answer. */
export interface RecomputeSummary {
  /** Steps of the timeline (every one the engine reports on, also the ones switched off or behind the rollback marker). */
  steps: number;
  /** Steps that were built (state ok or warning). */
  built: number;
  /** Steps that failed. */
  failed: number;
  /** The worst state of all steps. */
  outcome: "ok" | "warning" | "error";
  /** How long the engine needed in all, in milliseconds. */
  ms: number;
}

/** The part of an answer or of the shown view that the summary reads (a ModelResult and a ModelView both have it). */
export interface RecomputeAnswer {
  steps: readonly StepStatus[];
  outcome: RecomputeSummary["outcome"] | null;
  timings: { totalMs: number } | null;
}

export function summaryOf(answer: RecomputeAnswer): RecomputeSummary {
  const steps = answer.steps;
  return {
    steps: steps.length,
    built: steps.filter((s) => s.state === "ok" || s.state === "warning").length,
    failed: steps.filter((s) => s.state === "error").length,
    outcome: answer.outcome ?? "ok",
    ms: answer.timings?.totalMs ?? 0,
  };
}

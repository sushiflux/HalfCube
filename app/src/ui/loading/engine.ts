// Maps the engine session's status to what the loading screen and the loading panel show. Pure and free of React,
// so it can be tested on its own. Types only from the engine: this module never starts anything.
//
// The cause and the details of a problem come from the engine session in English and are shown unchanged (they quote
// the engine and the operating system); the headline per problem code is translated here.
import type { EnginePhase, EngineProblem, EngineProblemCode, EngineStatus, StartupStep, StartupStepId } from "../../engine/status.ts";
import type { MessageKey, MessageParams } from "../../i18n/types.ts";
import type { LoadingError, LoadingProgress, LoadingStep, LoadingStepState } from "./types.ts";

type Translate = (key: MessageKey, params?: MessageParams) => string;

/** Text while the step waits or runs, and once it is done. */
const stepLabels: Record<StartupStepId, readonly [active: MessageKey, done: MessageKey]> = {
  engine: ["loading.start.engineActive", "loading.start.engineDone"],
  kernel: ["loading.start.kernelActive", "loading.start.kernelDone"],
  solver: ["loading.start.solverActive", "loading.start.solverDone"],
};

/** Beside a step that takes longer than it normally does. The start of the engine has a usual reason: Windows checks files it does not know yet. */
const slowTexts: Record<StartupStepId, MessageKey> = {
  engine: "loading.start.engineSlow",
  kernel: "loading.start.slow",
  solver: "loading.start.slow",
};

const problemHeadlines: Record<EngineProblemCode, MessageKey> = {
  engine_start_failed: "engineProblem.engine_start_failed",
  engine_download_stalled: "engineProblem.engine_download_stalled",
  engine_compile_stalled: "engineProblem.engine_compile_stalled",
  engine_refused: "engineProblem.engine_refused",
  engine_crashed: "engineProblem.engine_crashed",
  engine_hung: "engineProblem.engine_hung",
  engine_connection_lost: "engineProblem.engine_connection_lost",
  kernel_selftest_failed: "engineProblem.kernel_selftest_failed",
  solver_selftest_failed: "engineProblem.solver_selftest_failed",
  engine_command_failed: "engineProblem.engine_command_failed",
  engine_restart_limit: "engineProblem.engine_restart_limit",
};

const stepStates: Record<StartupStep["state"], LoadingStepState | null> = {
  pending: "pending",
  running: "active",
  done: "done",
  failed: "failed",
  skipped: null, // not run: not shown, and the session does not count it in its progress either
};

export function engineProblemHeadline(code: EngineProblemCode, t: Translate): string {
  return t(problemHeadlines[code]);
}

/** The error card: translated headline, the stable code, the engine's cause and the full report, buttons: try again. */
export function engineProblemToError(problem: EngineProblem, t: Translate): LoadingError {
  return {
    headline: engineProblemHeadline(problem.code, t),
    code: problem.code,
    details: [
      { kind: "text", text: problem.message },
      { kind: "code", text: problem.details },
    ],
    actions: [{ id: "retry", label: t("common.retry"), primary: true }],
  };
}

function toLoadingSteps(steps: readonly StartupStep[], t: Translate): LoadingStep[] {
  const out: LoadingStep[] = [];
  for (const step of steps) {
    const state = stepStates[step.state];
    if (state === null) continue;
    const [active, done] = stepLabels[step.id];
    out.push({
      id: step.id,
      label: t(state === "done" ? done : active),
      state,
      ...(step.detail && (state === "done" || state === "failed") ? { detail: step.detail } : {}),
    });
  }
  return out;
}

/** The first start (full screen) or a later (re)start while the app runs (panel). */
export type EngineMode = "start" | "running";

/** How the window names what a crash note named: a step and a body by their names in the open document, never by their ids. */
export interface CrashNames {
  /** null: the open document does not hold the step, because the command that makes it has not been answered yet. */
  step(id: string): string | null;
  body(id: string): string;
}

/** What the window of the engine restart says about a crash that named a step: what happened, and what happens now. */
export function crashWords(problem: EngineProblem, t: Translate, names: CrashNames): { subtitle: string; note: string } | null {
  const crash = problem.crashedStep;
  if (!crash) return null;
  const step = names.step(crash.id);
  if (step === null) return { subtitle: t("model.problem.crash_new_step"), note: t("model.problem.crash_new_step_next") };
  return {
    subtitle: crash.body === null ? t("model.problem.crash_building", { step }) : t("model.problem.crash_meshing", { step, body: names.body(crash.body) }),
    note: t("model.problem.crash_next", { step }),
  };
}

/**
 * The loading input for the engine's status.
 * start: the steps of the first start; a failure becomes the error card. A step that takes unusually long says so, and why that can be.
 * running: the engine went away while the app runs (or is being started again): a heading, the reason as a warning
 * step with the engine's own cause as sub line, then the steps of the new start. When the crash named a step and `names` is given, the
 * sub line and the note say which step it was, by its name, and what happens to it now (crashWords).
 */
export function engineStatusToProgress(status: EngineStatus, t: Translate, mode: EngineMode, names?: CrashNames): LoadingProgress {
  const steps = toLoadingSteps(status.steps, t);
  const failedProblem = status.phase === "failed" ? status.problem : null;
  const error = failedProblem ? engineProblemToError(failedProblem, t) : undefined;

  const slow = status.steps.find((step) => step.state === "running" && step.slow === true);
  if (mode === "start") {
    // Beside the step itself: the start screen shows one step at a time.
    if (slow) for (const step of steps) if (step.id === slow.id) step.detail = t(slowTexts[slow.id]);
    return { steps, ...(error ? { error } : {}) };
  }

  const restarting = status.phase === "restarting";
  const progress: LoadingProgress = {
    title: t(status.phase === "failed" ? "loading.panel.failedTitle" : restarting ? "loading.panel.restartingTitle" : "loading.panel.startingTitle"),
    steps,
  };
  if (restarting && status.problem) {
    progress.steps = [
      { id: "problem", label: engineProblemHeadline(status.problem.code, t), state: "warning", weight: 0 },
      ...steps,
    ];
    const crash = names ? crashWords(status.problem, t, names) : null;
    progress.subtitle = crash?.subtitle ?? status.problem.message;
    progress.note = crash?.note ?? t("loading.panel.restartingNote");
  }
  // The panel lists every step, so the sentence goes to its note.
  if (slow) progress.note = t(slowTexts[slow.id]);
  if (error) progress.error = error;
  return progress;
}

/** The start screen with the step that comes before the engine (platform-limits.ts) in front; the program itself has none. */
export const withStartStep = (progress: LoadingProgress, before: LoadingStep | null): LoadingProgress => (before === null ? progress : { ...progress, steps: [before, ...progress.steps] });

export type EngineView = "none" | "screen" | "panel";

/**
 * What to show for the session phase. Until the loading screen has handed over (startupDone), it is the full screen,
 * also at the very end while the logo flies. Afterwards anything but a running engine is the panel over the work area.
 */
export function selectEngineView(phase: EnginePhase, startupDone: boolean): EngineView {
  if (!startupDone) return "screen";
  return phase === "ready" || phase === "stopped" || phase === "idle" ? "none" : "panel";
}

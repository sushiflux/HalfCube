import { describe, expect, it } from "vitest";
import { catalogues, createI18nStore, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { EngineProblem, EngineProblemCode, EngineStatus, StartupStep } from "../../../app/src/engine/status.ts";
import {
  crashWords,
  engineProblemHeadline,
  engineProblemToError,
  engineStatusToProgress,
  selectEngineView,
} from "../../../app/src/ui/loading/engine.ts";
import { isComplete, overallProgress } from "../../../app/src/ui/loading/progress.ts";
import type { MessageKey, MessageParams } from "../../../app/src/i18n/types.ts";

const tFor = (lang: "de" | "en") => (key: MessageKey, params?: MessageParams) => formatMessage(lookup(catalogues[lang], key), params);
const en = tFor("en");
const de = tFor("de");

const step = (id: StartupStep["id"], state: StartupStep["state"], detail?: string): StartupStep => ({
  id,
  state,
  ...(detail ? { detail } : {}),
});

function status(patch: Partial<EngineStatus>): EngineStatus {
  return {
    phase: "starting",
    attempt: 1,
    restarts: 0,
    steps: [step("engine", "pending"), step("kernel", "pending"), step("solver", "pending")],
    progress: 0,
    engine: null,
    selftests: { kernel: null, solver: null },
    problem: null,
    history: [],
    revision: 1,
    ...patch,
  };
}

const problem = (code: EngineProblemCode, extra: Partial<EngineProblem> = {}): EngineProblem => ({
  code,
  step: "engine",
  message: "The engine program was not found: C:\\x\\halfcube-engine.exe",
  details: "HalfCube engine problem\nCode: engine_start_failed\n\nCause: not found",
  occurredAt: "2026-11-25T10:00:00.000Z",
  ...extra,
});

describe("first start (screen)", () => {
  it("shows the three real steps with their state and the right label for it", () => {
    const p = engineStatusToProgress(
      status({ steps: [step("engine", "done", "halfcube-engine 1.0"), step("kernel", "running"), step("solver", "pending")] }),
      en,
      "start",
    );
    expect(p.steps.map((s) => [s.id, s.state, s.label])).toEqual([
      ["engine", "done", "Engine started"],
      ["kernel", "active", "Checking the geometry kernel"],
      ["solver", "pending", "Checking the sketch solver"],
    ]);
    expect(p.steps[0]?.detail).toBe("halfcube-engine 1.0");
    expect(p.error).toBeUndefined();
  });

  it("says beside the running step that it takes unusually long, with the usual reason for the engine", () => {
    const slow = (id: StartupStep["id"]): StartupStep => ({ ...step(id, "running"), slow: true });
    const engine = engineStatusToProgress(status({ steps: [slow("engine"), step("kernel", "pending"), step("solver", "pending")] }), en, "start");
    expect(engine.steps.map((s) => s.detail)).toEqual([en("loading.start.engineSlow"), undefined, undefined]);
    expect(engine.error).toBeUndefined();
    const kernel = engineStatusToProgress(status({ steps: [step("engine", "done", "halfcube-engine 1.0"), slow("kernel"), step("solver", "pending")] }), en, "start");
    expect(kernel.steps.map((s) => s.detail)).toEqual(["halfcube-engine 1.0", en("loading.start.slow"), undefined]);
    const restart = engineStatusToProgress(status({ phase: "restarting", problem: problem("engine_crashed"), steps: [slow("engine"), step("kernel", "skipped"), step("solver", "skipped")] }), en, "running");
    expect(restart.note).toBe(en("loading.start.engineSlow"));
    expect(restart.steps.every((s) => s.detail === undefined)).toBe(true);
  });

  it("is German in German", () => {
    const p = engineStatusToProgress(status({ steps: [step("engine", "running"), step("kernel", "pending"), step("solver", "pending")] }), de, "start");
    expect(p.steps[0]?.label).toBe("Engine wird gestartet");
  });

  it("derives the overall progress from the finished steps (one third each)", () => {
    const none = engineStatusToProgress(status({}), en, "start");
    expect(overallProgress(none)).toBe(0);
    const two = engineStatusToProgress(
      status({ steps: [step("engine", "done"), step("kernel", "done"), step("solver", "running")] }),
      en,
      "start",
    );
    expect(overallProgress(two)).toBeCloseTo(2 / 3);
  });

  it("is complete (hand-over) when all steps are done", () => {
    const p = engineStatusToProgress(
      status({ phase: "ready", steps: [step("engine", "done"), step("kernel", "done"), step("solver", "done")], progress: 1 }),
      en,
      "start",
    );
    expect(isComplete(p)).toBe(true);
  });

  it("does not show skipped steps", () => {
    const p = engineStatusToProgress(status({ steps: [step("engine", "running"), step("kernel", "skipped"), step("solver", "skipped")] }), en, "start");
    expect(p.steps.map((s) => s.id)).toEqual(["engine"]);
  });

  it("a failure becomes the error card: translated headline, code, the engine's cause unchanged, full report, retry", () => {
    const pr = problem("engine_start_failed");
    const p = engineStatusToProgress(
      status({ phase: "failed", steps: [step("engine", "failed"), step("kernel", "pending"), step("solver", "pending")], problem: pr }),
      de,
      "start",
    );
    expect(p.steps[0]?.state).toBe("failed");
    expect(p.error).toEqual({
      headline: "Engine konnte nicht gestartet werden",
      code: "engine_start_failed",
      details: [
        { kind: "text", text: pr.message },
        { kind: "code", text: pr.details },
      ],
      actions: [{ id: "retry", label: "Erneut versuchen", primary: true }],
    });
    expect(isComplete(p)).toBe(false);
  });

  it("shows the old problem as an error only in the failed phase", () => {
    const p = engineStatusToProgress(status({ phase: "starting", problem: problem("engine_crashed") }), en, "start");
    expect(p.error).toBeUndefined();
  });
});

describe("while the app runs (panel)", () => {
  it("an automatic restart: heading, the reason as warning step, the engine's cause as sub line, then the new start", () => {
    const pr = problem("engine_crashed", { message: "The engine stopped unexpectedly. Exit code 0xC0000005" });
    const p = engineStatusToProgress(
      status({
        phase: "restarting",
        restarts: 1,
        problem: pr,
        steps: [step("engine", "running"), step("kernel", "skipped"), step("solver", "skipped")],
      }),
      en,
      "running",
    );
    expect(p.title).toBe("Restarting the engine");
    expect(p.subtitle).toBe(pr.message);
    expect(p.note).toBe("This happens automatically, you do not need to do anything.");
    expect(p.steps.map((s) => [s.id, s.state])).toEqual([
      ["problem", "warning"],
      ["engine", "active"],
    ]);
    expect(p.steps[0]?.label).toBe("The engine crashed");
    expect(p.error).toBeUndefined();
    expect(overallProgress(p)).toBe(0);
  });

  it("a crash that named a step: the sub line and the note name it by its name, never by its id, in both languages", () => {
    const restarting = (crashedStep: EngineProblem["crashedStep"]) =>
      status({
        phase: "restarting",
        restarts: 1,
        problem: problem("engine_crashed", { message: "The engine stopped unexpectedly. Exit code 0xC0000005", ...(crashedStep ? { crashedStep } : {}) }),
        steps: [step("engine", "running"), step("kernel", "skipped"), step("solver", "skipped")],
      });
    const names = { step: (id: string) => (id === "f2" ? "Extrusion 2" : `?${id}`), body: (id: string) => (id === "b1" ? "Körper 1" : `?${id}`) };

    const building = engineStatusToProgress(restarting({ id: "f2", body: null }), en, "running", names);
    expect(building.subtitle).toBe("The engine crashed while computing the step “Extrusion 2”.");
    expect(building.note).toContain("“Extrusion 2” is then not computed again and shows as failed");
    expect(building.steps[0]?.label).toBe("The engine crashed");
    const buildingDe = engineStatusToProgress(restarting({ id: "f2", body: null }), de, "running", names);
    expect(buildingDe.subtitle).toBe("Die Engine ist beim Berechnen des Schritts „Extrusion 2“ abgestürzt.");
    expect(buildingDe.note).toContain("Der Schritt „Extrusion 2“ wird dann nicht noch einmal berechnet und erscheint als fehlgeschlagen");

    const meshing = engineStatusToProgress(restarting({ id: "f2", body: "b1" }), de, "running", names);
    expect(meshing.subtitle).toBe("Die Engine ist beim Darstellen des Körpers „Körper 1“ abgestürzt, den der Schritt „Extrusion 2“ erzeugt hat.");
    expect(engineStatusToProgress(restarting({ id: "f2", body: "b1" }), en, "running", names).subtitle).toBe(
      "The engine crashed while displaying the body “Körper 1”, which the step “Extrusion 2” made.",
    );
    for (const text of [building.subtitle, building.note, buildingDe.subtitle, buildingDe.note, meshing.subtitle]) {
      expect(text).not.toMatch(/\bf2\b|\bb1\b|[{}]/);
    }
  });

  it("without a step in the crash note, or without names, the window says what it said before", () => {
    const restarting = (extra: Partial<EngineProblem>) =>
      status({ phase: "restarting", problem: problem("engine_crashed", { message: "The engine stopped unexpectedly.", ...extra }), steps: [step("engine", "running")] });
    const names = { step: () => "x", body: () => "y" };
    const plain = engineStatusToProgress(restarting({}), en, "running", names);
    expect(plain.subtitle).toBe("The engine stopped unexpectedly.");
    expect(plain.note).toBe("This happens automatically, you do not need to do anything.");
    const unnamed = engineStatusToProgress(restarting({ crashedStep: { id: "f2", body: null } }), en, "running");
    expect(unnamed.subtitle).toBe("The engine stopped unexpectedly.");
    expect(unnamed.note).toBe("This happens automatically, you do not need to do anything.");
    expect(crashWords(problem("engine_crashed"), en, names)).toBeNull();
  });

  it("a crash on a step the document does not hold yet speaks of the new step, without a name in quotes", () => {
    const p = problem("engine_crashed", { crashedStep: { id: "f9", body: null } });
    const unknown = { step: () => null, body: () => "Body1" };
    for (const [t, what, next] of [
      [en, "The engine crashed while computing the new step.", "The new step is not added"],
      [de, "Die Engine ist beim Berechnen des neuen Schritts abgestürzt.", "Der neue Schritt wird nicht angelegt"],
    ] as const) {
      const words = crashWords(p, t, unknown);
      expect(words?.subtitle).toBe(what);
      expect(words?.note).toContain(next);
      expect(`${words?.subtitle}${words?.note}`).not.toMatch(/[„“”]/);
    }
  });

  it("the restart limit shows the full error with a retry", () => {
    const pr = problem("engine_restart_limit", { message: "The engine stopped 4 times within 60 s (limit 3)." });
    const p = engineStatusToProgress(status({ phase: "failed", problem: pr, steps: [step("engine", "pending"), step("kernel", "pending"), step("solver", "pending")] }), en, "running");
    expect(p.title).toBe("The engine is not available");
    expect(p.error?.code).toBe("engine_restart_limit");
    expect(p.error?.headline).toBe("The engine was restarted too often, automatic restarts stopped");
    expect(p.error?.actions?.[0]?.id).toBe("retry");
    expect(p.subtitle).toBeUndefined();
  });

  it("a new start after retry is a plain 'starting' panel without a reason", () => {
    const p = engineStatusToProgress(status({ phase: "starting", problem: null }), en, "running");
    expect(p.title).toBe("Starting the engine");
    expect(p.steps.some((s) => s.id === "problem")).toBe(false);
  });
});

describe("which view", () => {
  it("is the full screen until it has handed over, whatever the phase", () => {
    for (const phase of ["idle", "starting", "ready", "failed", "restarting", "stopped"] as const) {
      expect(selectEngineView(phase, false)).toBe("screen");
    }
  });

  it("afterwards only a running engine shows nothing; restarting and failed show the panel", () => {
    expect(selectEngineView("ready", true)).toBe("none");
    expect(selectEngineView("stopped", true)).toBe("none");
    expect(selectEngineView("restarting", true)).toBe("panel");
    expect(selectEngineView("failed", true)).toBe("panel");
    expect(selectEngineView("starting", true)).toBe("panel");
  });
});

describe("problem headlines", () => {
  const codes: EngineProblemCode[] = [
    "engine_start_failed",
    "engine_refused",
    "engine_crashed",
    "engine_hung",
    "engine_connection_lost",
    "kernel_selftest_failed",
    "solver_selftest_failed",
    "engine_command_failed",
    "engine_restart_limit",
  ];

  it("exist for every problem code in both languages and differ per code", () => {
    for (const t of [en, de]) {
      const headlines = codes.map((c) => engineProblemHeadline(c, t));
      expect(headlines.every((h) => h.trim() !== "")).toBe(true);
      expect(new Set(headlines).size).toBe(codes.length);
    }
  });

  it("the error card keeps the report text untouched", () => {
    const pr = problem("kernel_selftest_failed", { message: "Kernel self-test failed: volume 0", details: "line1\nline2" });
    const error = engineProblemToError(pr, en);
    expect(error.details).toEqual([
      { kind: "text", text: "Kernel self-test failed: volume 0" },
      { kind: "code", text: "line1\nline2" },
    ]);
  });
});

describe("language switch", () => {
  it("the same status follows the language", () => {
    const store = createI18nStore({ preferences: { get: () => undefined, set: () => undefined }, initialLanguage: () => "en" });
    const s = status({ steps: [step("engine", "running"), step("kernel", "pending"), step("solver", "pending")] });
    expect(engineStatusToProgress(s, store.getState().t, "start").steps[0]?.label).toBe("Starting the engine");
    store.setLanguage("de");
    expect(engineStatusToProgress(s, store.getState().t, "start").steps[0]?.label).toBe("Engine wird gestartet");
  });
});

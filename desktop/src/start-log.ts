// The log of a program start: how long each step took and, while one is still running, what the start is waiting for. The steps after the window's
// creation are said by the page (app/src/ui/loading/start-log.ts). It writes a handful of lines per start and keeps nothing.
import { START_STEP_STATES, START_STEPS, type StartStepName, type StartStepState } from "../../app/src/engine/bridge.ts";

/** When a step that still runs is named in the log, counted from its beginning. */
const STILL_WAITING_MS = [5_000, 15_000, 30_000, 60_000, 120_000];

/** What the log calls a step. */
const stepNames: Record<StartStepName, string> = {
  page: "first drawing of the page",
  engine: "engine start and handshake",
  kernel: "kernel self-test",
  solver: "solver self-test",
  handover: "hand-over from the loading screen to the main window",
};

export class StartLog {
  private current: { step: StartStepName; since: number } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly log: (line: string) => void;

  constructor(log: (line: string) => void) {
    this.log = log;
  }

  /** A message of the page: checked here, because it comes from outside the main process. */
  fromPage(step: unknown, state: unknown): void {
    const name = START_STEPS.find((s) => s === step);
    const how = START_STEP_STATES.find((s) => s === state);
    if (name && how) this.report(name, how);
  }

  report(step: StartStepName, state: StartStepState): void {
    if (state === "running") {
      this.stop();
      this.current = { step, since: performance.now() };
      this.wait(0);
      return;
    }
    if (this.current?.step !== step) return;
    const ms = Math.round(performance.now() - this.current.since);
    this.stop();
    this.log(`start: ${stepNames[step]} ${state} after ${ms} ms`);
  }

  /** Nothing is waited for any more (the page went away). */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.current = null;
  }

  private wait(index: number): void {
    const at = STILL_WAITING_MS[index];
    const current = this.current;
    if (at === undefined || !current) return;
    this.timer = setTimeout(
      () => {
        this.log(`start: still waiting for ${stepNames[current.step]} (${at / 1000} s)`);
        this.wait(index + 1);
      },
      at - (STILL_WAITING_MS[index - 1] ?? 0),
    );
    // The log never keeps the program alive.
    this.timer.unref();
  }
}

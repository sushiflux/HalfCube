// The log of a program start: what the page says about its steps, and what the main process writes from it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineStatus, StartupStep, StatusListener } from "../../../app/src/engine/status.ts";
import { followStart } from "../../../app/src/ui/loading/start-log.ts";
import { StartLog } from "../../../desktop/src/start-log.ts";

describe("StartLog", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("writes how long a step took, and names the one it still waits for", () => {
    const lines: string[] = [];
    const log = new StartLog((line) => lines.push(line));
    log.report("page", "running");
    vi.advanceTimersByTime(300);
    log.report("page", "done");
    log.fromPage("engine", "running");
    vi.advanceTimersByTime(16_000);
    log.fromPage("engine", "done");
    vi.advanceTimersByTime(200_000);
    expect(lines).toEqual([
      "start: first drawing of the page done after 300 ms",
      "start: still waiting for engine start and handshake (5 s)",
      "start: still waiting for engine start and handshake (15 s)",
      "start: engine start and handshake done after 16000 ms",
    ]);
  });

  it("ignores what is no step, a step it does not wait for, and a page that went away", () => {
    const lines: string[] = [];
    const log = new StartLog((line) => lines.push(line));
    log.fromPage("engine\nforged", "done");
    log.fromPage("engine", { state: "done" });
    log.fromPage("kernel", "done");
    log.report("page", "running");
    log.stop();
    vi.advanceTimersByTime(200_000);
    expect(lines).toEqual([]);
  });
});

describe("followStart", () => {
  const steps = (...states: StartupStep["state"][]): StartupStep[] => (["engine", "kernel", "solver"] as const).map((id, i) => ({ id, state: states[i]! }));
  function session() {
    let status = { attempt: 0, phase: "idle", steps: steps("pending", "pending", "pending") } as EngineStatus;
    const listeners = new Set<StatusListener>();
    return {
      getStatus: () => status,
      subscribe: (l: StatusListener) => {
        listeners.add(l);
        return () => void listeners.delete(l);
      },
      set: (patch: Partial<EngineStatus>) => {
        status = { ...status, ...patch };
        for (const l of [...listeners]) l(status);
      },
      listeners,
    };
  }

  it("says every step once, then the hand-over, and stops listening", () => {
    const s = session();
    const told: string[] = [];
    followStart(s, (step, state) => told.push(`${step} ${state}`));
    s.set({ attempt: 1, phase: "starting", steps: steps("running", "pending", "pending") });
    s.set({ steps: [{ id: "engine", state: "running", slow: true }, ...steps("running", "pending", "pending").slice(1)] });
    s.set({ steps: steps("done", "running", "pending") });
    s.set({ steps: steps("done", "done", "running") });
    s.set({ steps: steps("done", "done", "done") });
    s.set({ phase: "ready" });
    expect(told).toEqual(["engine running", "engine done", "kernel running", "kernel done", "solver running", "solver done", "handover running"]);
    expect(s.listeners.size).toBe(0);
  });

  it("follows the next try after a failure", () => {
    const s = session();
    const told: string[] = [];
    followStart(s, (step, state) => told.push(`${step} ${state}`));
    s.set({ attempt: 1, phase: "starting", steps: steps("running", "pending", "pending") });
    s.set({ phase: "failed", steps: steps("failed", "pending", "pending") });
    s.set({ attempt: 2, phase: "starting", steps: steps("running", "pending", "pending") });
    expect(told).toEqual(["engine running", "engine failed", "engine running"]);
  });
});

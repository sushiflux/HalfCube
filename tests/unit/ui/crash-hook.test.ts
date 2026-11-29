// The hook of the error boundary (app/src/screens/crash/crash-hook.ts): it tells the program that the page crashed (review 1.1,
// finding 5), and a failing hook never hides the crash page.
import { describe, expect, it, vi } from "vitest";
import { runCrashHook } from "../../../app/src/screens/crash/crash-hook.ts";

describe("runCrashHook", () => {
  it("calls the hook once", () => {
    const hook = vi.fn<() => void>();
    runCrashHook(hook, () => undefined);
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it("a hook that throws is logged and does not throw", () => {
    const log = vi.fn<(error: unknown) => void>();
    const failure = new Error("bridge missing");
    expect(() =>
      runCrashHook(() => {
        throw failure;
      }, log),
    ).not.toThrow();
    expect(log).toHaveBeenCalledWith(failure);
  });

  it("works without a hook", () => {
    const log = vi.fn<(error: unknown) => void>();
    runCrashHook(undefined, log);
    expect(log).not.toHaveBeenCalled();
  });
});

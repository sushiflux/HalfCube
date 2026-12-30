// createEngineSession without the Electron preload bridge: there is no other engine, so the start must fail with a
// complete cause instead of silently trying something else.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEngineSession } from "../../../app/src/engine/create.ts";

describe("createEngineSession", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fails the start with a complete cause when the desktop bridge is missing", async () => {
    const session = createEngineSession({ restartDelayMs: 0 });
    const status = await session.start();
    expect(status.phase).toBe("failed");
    expect(status.problem?.code).toBe("engine_start_failed");
    expect(status.problem?.message).toBe("The desktop bridge of the Electron window is missing; HalfCube runs only as the desktop program.");
    expect(status.problem?.details).toContain("Connection: native engine process");
  });

  it.each([
    ["browser", "engine in the browser page"],
    ["electron", "native engine process"],
  ])("names the connection of a page with the %s bridge in the problem report", async (kind, name) => {
    const startEngine = () => Promise.resolve({ ok: false, message: "The download stopped." });
    vi.stubGlobal("window", { desktopBridge: { kind, startEngine }, addEventListener: () => undefined });
    const status = await createEngineSession({ restartDelayMs: 0 }).start();
    expect(status.problem?.message).toContain("The download stopped.");
    expect(status.problem?.details).toContain(`Connection: ${name}\n`);
  });
});

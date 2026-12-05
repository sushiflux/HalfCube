// The time limits of engine commands (roadmap 1.4): a command that is not answered within its limit stops the engine and counts as a
// hang. The user can cancel after 2 s, and measured sketches of 2,001 connected constraints need 13 s to solve, so a slow sketch must not
// be stopped (and, after two such stops, locked) at 10 s: sketch.solve has the same 60 s as model.sync.
import { describe, expect, it } from "vitest";
import { MODEL_SYNC_TIMEOUT_MS, SKETCH_SOLVE_TIMEOUT_MS } from "../../../app/src/model/engine-link.ts";

describe("time limits of engine commands", () => {
  it("gives sketch.solve the same 60 s as model.sync", () => {
    expect(MODEL_SYNC_TIMEOUT_MS).toBe(60_000);
    expect(SKETCH_SOLVE_TIMEOUT_MS).toBe(60_000);
  });
});

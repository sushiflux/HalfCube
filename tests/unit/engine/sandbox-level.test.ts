// The sandbox level the window shows (app/src/engine/sandbox-level.ts): the weakest level reported in a program run stays,
// because the engine shares its error output with the launcher and could name a stronger level than the real one.
import { describe, expect, it } from "vitest";
import { createSandboxLevelStore, sandboxLevel } from "../../../app/src/engine/sandbox-level.ts";

describe("sandbox level store", () => {
  it("only the two AppContainer levels count as contained; an unknown name counts as weak", () => {
    expect(sandboxLevel("lpac").contained).toBe(true);
    expect(sandboxLevel("appcontainer").contained).toBe(true);
    expect(sandboxLevel("low-integrity").contained).toBe(false);
    expect(sandboxLevel("job-only").contained).toBe(false);
    expect(sandboxLevel("none").contained).toBe(false);
  });

  it("starts empty, takes the first report and keeps the weakest one after that", () => {
    const store = createSandboxLevelStore();
    let calls = 0;
    store.subscribe(() => calls++);
    expect(store.get()).toBeNull();
    store.report("lpac");
    expect(store.get()?.level).toBe("lpac");
    store.report("lpac");
    store.report("low-integrity");
    expect(store.get()).toEqual({ level: "low-integrity", contained: false });
    // A later stronger line (a new engine, or one forged on the shared stderr) does not hide the weaker one.
    store.report("lpac");
    expect(store.get()?.level).toBe("low-integrity");
    store.report("mystery");
    expect(store.get()?.level).toBe("mystery");
    expect(calls).toBe(3);
  });
});

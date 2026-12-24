// A damaged STEP file the kernel's reader never comes back from, and that no check can see beforehand: an edge whose curve in the plane of its face is missing
// makes it cut a broken curve into points without end. The engine cannot be asked to stop there, so the time limit of cad.read ends it, with an error that
// names the command, and the next file is read by the next engine.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const endless = (): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "step-endless-edge.stp")));

describeUnless(skipUnlessNativeRelease, "cad.read of a file the kernel never finishes", () => {
  it("is ended by the time limit, with an error that names the command", async () => {
    const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    const bytes = endless();
    const error = await engine.client
      .request({ type: "cad.read", file: { offset: 0, byteLength: bytes.byteLength } }, { payload: bytes.buffer, timeoutMs: 1500 })
      .reply.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineCrashedError);
    expect((error as Error).message).toContain("did not answer cad.read");
    await engine.client.stop();
  }, 30_000);
});

// Taking over a file with a mesh the engine has dropped. The engine forgets meshes that no built step uses once they take too much memory, and the application only
// learns it from the step that fails with mesh_missing. That is no fault of the file: the mesh is sent once more and the state built again before anything is judged.
// Skipped, with the reason in the name, without an engine build.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { linkProject, takeOver } from "../../../app/src/files/link-project-run.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { hostDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { newer, sourceOf } from "../../fixtures/links/source.ts";
import { binaryStl, boxTriangles, meshStep } from "../model/mesh-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const SLOW = 120_000;
const file = partFile();

/** The file with one more step, a mesh of this height, and the mesh. A mesh the engine was given once is known to it, so every test takes another one. */
function withMesh(height: number) {
  const bytes = binaryStl(boxTriangles(4, 5, height));
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const doc = newer(file, (d) => ({
    ...d,
    timeline: [...d.timeline, meshStep("f50", checksum)],
    components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { id: "b50", name: "Netz", createdBy: "f50", visible: true }] } : c)),
  }));
  return sourceOf(doc, "Bein.hcube", [{ checksum, bytes }]);
}

describeUnless(skipUnlessNativeRelease, "a mesh the engine has dropped", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  let part = "";
  /** How many times the engine still loses a mesh it is given. */
  let losing = 0;
  let given = 0;
  let count = 0;
  const target = () => ({ document: m.document, meshes: m.meshes, sync: m.sync });

  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    const real = realLink(engine);
    const request = ((command: { type: string }, options: never) => {
      if (command.type === "mesh.load") {
        given++;
        if (losing > 0) {
          losing--;
          return { id: 0, reply: new Promise(() => undefined) };
        }
      }
      return real.request(command as never, options);
    }) as unknown as EngineLink["request"];
    m = new HalfCubeModelImpl({ ...real, request }, createEmptyDocument({ rootName: "Tisch", documentId: "doc-netz" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
  }, SLOW);
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The document with the linked part, and an engine that loses the next `times` meshes. */
  async function start(times: number): Promise<void> {
    m.document.load({ ...hostDocument(), documentId: `doc-netz-${count++}` });
    const outcome = await linkProject(target(), sourceOf(file), { name: "Bein", parent: "root" });
    if (outcome.kind !== "done") throw new Error(JSON.stringify(outcome));
    part = outcome.component;
    await m.sync.refresh();
    given = 0;
    losing = times;
  }

  it("that never comes back stops the take-over as a failure of the engine, not of the file", async () => {
    await start(100);
    const step = await takeOver(target(), part, withMesh(6));
    expect(step.kind).toBe("failed");
    expect(m.document.getSnapshot().timeline.some((f) => f.type === "meshImport")).toBe(false);
    await m.sync.refresh();
    expect(m.getModelView().purpose).toBe("commit");
  }, SLOW);

  it("is sent once more and the state is built again, so the take-over is ready with nothing red", async () => {
    await start(1);
    const step = await takeOver(target(), part, withMesh(7));
    if (step.kind !== "ready") throw new Error(JSON.stringify(step));
    expect(given).toBe(2);
    expect(step.report.failing.count).toBe(0);
    expect(step.report.bodies.added.names).toEqual(["Netz"]);
    expect(step.accept().kind).toBe("done");
    await m.sync.refresh();
    expect(m.getModelView().steps.filter((s) => s.state === "error")).toEqual([]);
  }, SLOW);
});

// The drawing service and its commands against the real release engine. While the built engine does not compute one of the drawing commands yet (it answers
// unsupported_command), the test skips itself and says so.
import { expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DRAWING_MODELS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { okResult } from "../commands/helpers.ts";
import { measure } from "../drawing/sheet-helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const NOT_YET = "Skipped: the built engine answers unsupported_command to a drawing command, so the drawing service cannot be tried against it.";

describeUnless(skipUnlessNativeRelease, "the drawing service and the engine", () => {
  // An engine of its own for each: a second model on one engine would count its revisions from the start again.
  it.for(DRAWING_MODELS)("makes a drawing of %s and calculates its sheet", { timeout: 120_000 }, async (name, context) => {
    const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-drawing-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
      drawings: { measure: async () => measure },
    });
    try {
      model.document.load(drawingAnswers(name).document);
      await vi.waitFor(() => expect(model.getModelView()).toMatchObject({ pending: false, purpose: "commit" }), { timeout: 30_000 });
      const created = await model.commands.run("drawing.create", {});
      if (!created.ok && created.error.details?.["problem"] === "unsupported") {
        console.warn(NOT_YET);
        context.skip(NOT_YET);
      }
      const { drawing } = okResult<{ drawing: { id: string } }>(created);
      model.drawings.open(drawing.id);
      await vi.waitFor(() => expect(["ready", "failed"]).toContain(model.drawings.getState().phase), { timeout: 60_000 });
      const state = model.drawings.getState();
      if (state.problem?.code === "unsupported") {
        console.warn(NOT_YET);
        context.skip(NOT_YET);
      }
      expect(state.problem).toBeNull();
      expect(state.phase).toBe("ready");
      expect(state.scene?.pending).toBe(false);
      expect([...state.scene!.dimensions.values()].filter((d) => d.state !== "ok")).toEqual([]);
      expect(state.scene!.warnings.filter((w) => w.kind === "viewEmpty")).toEqual([]);
      expect(documentProblems(model.document.getSnapshot())).toEqual([]);
      expect(engine.schemaErrors).toEqual([]);
    } finally {
      model.dispose();
      await engine.client.stop();
    }
  });
});

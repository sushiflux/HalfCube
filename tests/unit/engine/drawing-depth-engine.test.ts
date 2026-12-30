// The sheet of a plate with holes of different depths against the real engine, made by the command and calculated by the service with the German words of the
// program: every depth that matters is written. Skipped, with the reason in the name, without an engine build.
import { expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { okResult } from "../commands/helpers.ts";
import { blockDocument } from "../drawing/real-parts.ts";
import { measure } from "../drawing/sheet-helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "the depths on a sheet", () => {
  it("writes how deep the holes go, which goes through, and shows the underside", { timeout: 120_000 }, async () => {
    const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-depths" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
      drawings: { texts: { getState: () => makeState("de"), subscribe: () => () => undefined }, measure: async () => measure },
    });
    try {
      const { materials: _none, ...plate } = blockDocument([400, 300, 30], [
          { kind: "hole", side: "top", at: [60, 60], r: 4, depth: 5 },
          { kind: "hole", side: "top", at: [140, 90], r: 4, depth: 12 },
          { kind: "hole", side: "top", at: [220, 120], r: 5 },
          { kind: "hole", side: "bottom", at: [320, 200], r: 6, depth: 9 },
          { kind: "pocket", side: "top", from: [60, 180], to: [180, 250], depth: 7 },
      ]);
      model.document.load(plate);
      await vi.waitFor(() => expect(model.getModelView()).toMatchObject({ pending: false, purpose: "commit" }), { timeout: 30_000 });
      const { drawing } = okResult<{ drawing: { id: string; sheets: { views: { kind: string }[] }[] } }>(await model.commands.run("drawing.create", {}));
      model.drawings.open(drawing.id);
      await vi.waitFor(() => expect(model.drawings.getState()).toMatchObject({ phase: "ready", scene: { pending: false } }), { timeout: 60_000 });
      const scene = model.drawings.getState().scene!;
      const written = scene.marks.flatMap((m) => (m.kind === "text" && !m.screenOnly ? [m.text] : []));
      const all = written.join("\n");
      for (const depth of [/(?<!\d)5 tief/, /(?<!\d)12 tief/, /(?<!\d)9 tief/, /durch/]) expect(all).toMatch(depth);
      expect(drawing.sheets[0]!.views.map((v) => v.kind)).toContain("bottom");
      expect(written).toContain("Untersicht");
      expect(scene.warnings.filter((w) => w.kind === "openingWithoutDimension" || w.kind === "viewEmpty")).toEqual([]);
      expect(engine.schemaErrors).toEqual([]);
    } finally {
      model.dispose();
      await engine.client.stop();
    }
  });
});

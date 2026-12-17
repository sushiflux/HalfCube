// The fat lines of the 3D view (body edges, outlines, hidden edges: three.js Line2NodeMaterial) are smoothed by alpha to coverage, which
// works only while they are drawn into a multisampled target. Checked in both backends, drawn straight to the screen (no
// rest image) and through the rest pipeline of the default quality "high": WebGL2 by the state of every instanced draw of a frame, WebGPU
// by the multisample state of the line pipelines a new display style creates (app/src/dev/viewport-demo.tsx, perf.coverage).
import { expect, test } from "../support/fixtures.ts";
import { demo } from "../support/viewport.ts";
import type { CoverageReport } from "../../../app/src/dev/viewport-demo.tsx";

const cases = [
  { renderer: "auto", graphics: null },
  { renderer: "auto", graphics: "high" },
  { renderer: "webgl2", graphics: null },
  { renderer: "webgl2", graphics: "high" },
] as const;

for (const c of cases) {
  test(`lines are drawn with alpha to coverage under MSAA 4x (${c.renderer === "auto" ? "WebGPU when available" : "WebGL2 forced"}, ${c.graphics ?? "no rest image"})`, async ({ app }) => {
    const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", bodies: "reference", display: "shadedEdges" });
    if (c.renderer === "webgl2") q.set("renderer", "webgl2");
    if (c.graphics) q.set("graphics", c.graphics);
    await app.open(`?${q.toString()}`);
    const page = app.page;
    await page.waitForFunction(() => (window as unknown as { __viewportDemo?: { perf?: unknown } }).__viewportDemo?.perf !== undefined, undefined, { timeout: 120_000 });
    await demo<void>(page, "viewport.whenIdle");
    const backend = await demo<{ backend: string; msaaSamples: number }>(page, "viewport.backend");
    expect(backend.msaaSamples).toBe(4);
    // The hidden-line style brings line passes that were not drawn before (the hidden edges and outlines behind the faces).
    let r = await demo<CoverageReport>(page, "perf.coverage", ["shadedHidden"]);
    test.info().annotations.push({ type: `coverage (${backend.backend})`, description: JSON.stringify(r) });
    if (backend.backend === "WebGL2") {
      // The chunks of a large model draw its lines in a few calls; body by body every line layer is a call of its own. Only the faded lines go without, the same in both.
      expect(r.drawSamples, "chunks are drawn into a multisampled target only").toEqual([4]);
      expect(r.drawsWithCoverage, "lines of the chunks with alpha to coverage").toBeGreaterThan(0);
      const chunked = r;
      await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
      await page.evaluate(() => (window as unknown as { __viewportDemo: { viewport: { setBatchFrom(bodies: number): void } } }).__viewportDemo.viewport.setBatchFrom(Infinity));
      await demo<void>(page, "viewport.whenIdle");
      r = await demo<CoverageReport>(page, "perf.coverage", ["shadedHidden"]);
      test.info().annotations.push({ type: "coverage (WebGL2, body by body)", description: JSON.stringify(r) });
      expect(chunked.draws - chunked.drawsWithCoverage, "line draws without alpha to coverage").toBeLessThanOrEqual(r.draws - r.drawsWithCoverage);
      expect(r.draws, "fat lines drawn").toBeGreaterThan(100);
      // Faded lines (the axes beyond the origin planes) are blended instead; every opaque line uses alpha to coverage.
      expect(r.drawsWithCoverage / r.draws, "share of line draws with alpha to coverage").toBeGreaterThan(0.9);
      expect(r.drawSamples, "drawn into a multisampled target only").toEqual([4]);
    } else {
      expect(r.pipelines, "new line pipelines").toBeGreaterThan(0);
      expect(r.pipelinesWithCoverage, "every new line pipeline with alpha to coverage").toBe(r.pipelines);
      expect(r.pipelineSamples).toEqual([4]);
    }
  });
}

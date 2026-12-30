// The DXF file from the lines the real engine finds: the holes of a plate as true circles at their places, and parts with rounded edges, whose contour is partly or
// wholly made of tangent edges.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { PlainViewKind } from "../../../app/src/document/drawings.ts";
import { readViews, type ViewLines } from "../../../app/src/drawing/curves.ts";
import { writeViewDxf, type DxfView } from "../../../app/src/drawing/dxf/write.ts";
import { viewRequestOf } from "../../../app/src/drawing/requests.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { readDxf, type Drawing } from "./dxf-reader.ts";
import { blockDocument, type Cut } from "./real-parts.ts";

const HOLES: readonly Cut[] = [{ kind: "hole", side: "top", at: [50, 40], r: 8 }, { kind: "hole", side: "top", at: [140, 70], r: 12 }];
const TOP_EDGES = ["f2:end:l20", "f2:end:l21", "f2:end:l22", "f2:end:l23"];
const BOTTOM_EDGES = TOP_EDGES.map((e) => e.replace("end", "start"));
const UPRIGHT_EDGES = ["f2:lateral:p20", "f2:lateral:p21", "f2:lateral:p22", "f2:lateral:p23"];

describeUnless(skipUnlessNativeRelease, "DXF of a view, from the real engine", () => {
  let engine: TestEngine;
  let revision = 0;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(() => engine.client.stop());

  /** The plate 200 x 120 x 40, its edges rounded where named. */
  async function views(cuts: readonly Cut[], rounded: readonly string[], kinds: readonly PlainViewKind[]): Promise<ViewLines[]> {
    const link = realLink(engine);
    const doc = blockDocument([200, 120, 40], cuts);
    const fillet = { id: "f900", type: "fillet", name: "R", component: "root", sets: [{ edges: rounded.map((edge) => ({ body: "b900", edge })), radius: { value: 6, unit: "mm" } }] };
    const document = rounded.length ? { ...doc, timeline: [...doc.timeline, fillet as unknown as (typeof doc.timeline)[number]] } : doc;
    const synced = await link.request({ type: "model.sync", revision: ++revision, purpose: "commit", document }).reply;
    expect((synced.message as { steps?: { state: string }[] }).steps?.filter((s) => s.state !== "ok") ?? []).toEqual([]);
    const answered = await link.request({ type: "drawing.views", bodies: ["b900"], views: kinds.map(viewRequestOf) }).reply;
    return readViews(answered.message, answered.payload ?? new ArrayBuffer(0));
  }

  function written(lines: ViewLines): DxfView & { drawing: Drawing } {
    const result = writeViewDxf(lines);
    if (!result.ok) throw new Error(result.reason);
    return { ...result, drawing: readDxf(result.bytes) };
  }

  const kindsOf = (d: Drawing) => d.entities.map((e) => e.kind).sort().join(" ");

  it("gives a plate with holes as four lines and two circles, each once", async () => {
    const [top, front] = await views(HOLES, [], ["top", "front"]);
    const above = written(top!);
    expect(kindsOf(above.drawing)).toBe("CIRCLE CIRCLE LINE LINE LINE LINE");
    expect([above.width, above.height, above.openEnds, above.tangentLeftOut]).toEqual([200, 120, 0, 0]);
    const circles = above.drawing.entities.flatMap((e) => (e.kind === "CIRCLE" ? [[e.center.x, e.center.y, e.radius]] : [])).sort((a, b) => a[2]! - b[2]!);
    expect(circles).toEqual([[50, 40, 8], [140, 70, 12]]);
    const side = written(front!);
    expect(kindsOf(side.drawing)).toBe("LINE LINE LINE LINE");
    expect([side.width, side.height, side.openEnds]).toEqual([200, 40, 0]);
  });

  it("gives rounded corners as true arcs", async () => {
    const [top, front] = await views([], UPRIGHT_EDGES, ["top", "front"]);
    const above = written(top!);
    expect(kindsOf(above.drawing)).toBe("ARC ARC ARC ARC LINE LINE LINE LINE");
    expect([above.openEnds, above.width, above.height]).toEqual([0, 200, 120]);
    const side = written(front!);
    expect([side.openEnds, side.width, side.height]).toEqual([0, 200, 40]);
  });

  it.each([
    ["the top edges", TOP_EDGES],
    ["top and bottom edges", [...TOP_EDGES, ...BOTTOM_EDGES]],
    ["all edges", [...TOP_EDGES, ...BOTTOM_EDGES, ...UPRIGHT_EDGES]],
  ])("keeps the whole contour with %s rounded", async (_, rounded) => {
    for (const lines of await views([], rounded, ["top", "front", "left"])) {
      const result = written(lines);
      expect(result.openEnds).toBe(0);
    }
    const [top, front] = await views([], rounded, ["top", "front"]);
    expect([written(top!).width, written(top!).height]).toEqual([200, 120]);
    expect([written(front!).width, written(front!).height]).toEqual([200, 40]);
  });

  it("writes the picture at an angle with its ellipses, closed", async () => {
    const [picture] = await views(HOLES, UPRIGHT_EDGES, ["pictorial"]);
    const result = written(picture!);
    expect(result.drawing.entities.some((e) => e.kind === "POLYLINE")).toBe(true);
    expect(result.openEnds).toBe(0);
  });
});

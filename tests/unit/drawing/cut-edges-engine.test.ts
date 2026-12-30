// Dimensions and notes on the lines of a cut, with the real engine: what one or two picked lines measure, that the sheet then shows that number at the drawn line, and
// that a line whose face does not lie there exactly is not offered.
import { afterEach, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Drawing, DrawingAnchor, DrawingCallout, DrawingDimension, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { calloutSpotOf } from "../../../app/src/drawing/callouts.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { cutFaces, measurableEdges } from "../../../app/src/screens/main/drawing/edit/cut-edges.ts";
import { edgesOfScene, looksOf, measuredBy, viewOnPaper, type PaperEdge, type PickContext } from "../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { okResult } from "../commands/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { blockDocument, plateDocument } from "./real-parts.ts";
import { measure } from "./sheet-helpers.ts";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A document with a drawing and a section across the view from above, through these points. */
async function section(document: HalfCubeDocument, points: readonly { u: number; v: number }[]) {
  const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-cut" }), {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    drawings: { measure: async () => measure },
  });
  close = async () => {
    model.dispose();
    await engine.client.stop();
  };
  const { materials: _none, ...rest } = document;
  model.document.load(rest);
  await vi.waitFor(() => expect(model.getModelView()).toMatchObject({ pending: false, purpose: "commit" }), { timeout: 30_000 });
  const run = async <T,>(id: string, params: Record<string, unknown>) => okResult<T>(await model.commands.run(id, params));
  const { drawing } = await run<{ drawing: Drawing }>("drawing.create", {});
  const top = drawing.sheets[0]!.views.find((v) => v.kind === "top")!.id;
  const { view } = await run<{ view: string }>("drawing.view.section", { id: drawing.id, view: top, points });
  const service = model.drawings;
  service.open(drawing.id);
  const calculated = async () => {
    await vi.waitFor(() => expect(service.getState()).toMatchObject({ phase: "ready" }), { timeout: 30_000 });
    await vi.waitFor(() => expect(service.getState().scene!.pending).toBeFalsy(), { timeout: 30_000 });
    return { input: service.getState().input!, scene: service.getState().scene! };
  };
  const { input, scene } = await calculated();
  const all = edgesOfScene(scene), { bodies } = input.answers;
  const faces = cutFaces(all, bodies);
  const { results } = await service.measureAnchors(drawing.target, faces.map((f) => f.anchor));
  const shapes = new Map(faces.flatMap(({ key }, i) => (results[i]?.state === "ok" ? [[key, results[i].shape] as const] : [])));
  const paper = (id: string) => viewOnPaper(scene, input, id);
  const edges = measurableEdges(all, shapes, (id) => looksOf(input.sheet.views, id), paper);
  const context: PickContext = { views: input.sheet.views, shown: bodies, bodies: model.getModelView().bodies, edges, paper };
  const dimension = async (...picks: PaperEdge[]): Promise<{ made: DrawingDimension; scene: SheetScene }> => {
    const picked = measuredBy(picks, context);
    if (!("a" in picked)) throw new Error(JSON.stringify(picked));
    const place = picked.kind === "distance" ? { kind: "row", side: "below", row: 1 } : picked.kind === "angle" ? { kind: "arc", radius: 12, sector: 0 } : { kind: "leader", to: { x: 8, y: -8 } };
    const { dimension: made } = await run<{ dimension: DrawingDimension }>("drawing.dimension.add", { id: drawing.id, view, kind: picked.kind, a: picked.a, ...(picked.b ? { b: picked.b } : {}), place });
    return { made, scene: (await calculated()).scene };
  };
  const cut = (list: readonly PaperEdge[]) => list.filter((e) => e.view === view && e.cut);
  return { run, drawing, view, all: cut(all), cut: cut(edges), context, dimension, calculated, bodies };
}

/** The upright and the level lines, from left to right and from top to bottom. */
const lying = (edges: readonly PaperEdge[], way: "x" | "y") =>
  edges.filter((e) => e.curves.every((c) => c.kind === "line" && Math.abs(c.start[way] - c.end[way]) < 1e-6)).sort((a, b) => placeOf(a, way) - placeOf(b, way));
const placeOf = (e: PaperEdge, way: "x" | "y") => (e.curves[0]?.kind === "line" ? e.curves[0].start[way] : 0);

const HOLE = { kind: "hole", side: "top", at: [60, 60], r: 10 } as const;
const across = (v: number) => [{ u: -20, v }, { u: 220, v }];

describeUnless(skipUnlessNativeRelease, "the lines of a cut", () => {
  it("measure the board: its thickness with one click or two, its length, the hole and the way to it", async () => {
    const s = await section(blockDocument([200, 120, 40], [HOLE]), across(60));
    const upright = lying(s.cut, "x"), level = lying(s.cut, "y");
    // The two ends and the two walls of the hole; the upper and the lower side.
    expect([upright.length, level.length, s.cut.length]).toEqual([4, 2, 6]);
    const [end, wall, wallBehind, farEnd] = upright as [PaperEdge, PaperEdge, PaperEdge, PaperEdge];
    const values: number[] = [];
    for (const picks of [[end], [level[0]!, level[1]!], [level[0]!], [end, farEnd], [wall], [wall, wallBehind], [end, wall], [wallBehind, farEnd]]) {
      const { made, scene } = await s.dimension(...picks);
      expect(scene.dimensions.get(made.id)).toMatchObject({ state: "ok" });
      values.push(made.was);
    }
    expect(values).toEqual([40, 40, 200, 200, 20, 20, 50, 130]);
  }, 120_000);

  it("carry a note that stays, on the sheet and on paper", async () => {
    const s = await section(blockDocument([200, 120, 40], [HOLE]), across(60));
    const [edge] = lying(s.all, "y") as [PaperEdge];
    const spot = calloutSpotOf(edge.entry, edge.name, "cut", s.bodies)!;
    const { callout } = await s.run<{ callout: DrawingCallout }>("drawing.callout.add", { id: s.drawing.id, view: s.view, spot, share: 0.5, text: "Kante gebrochen", to: { x: 12, y: -12 } });
    const { scene } = await s.calculated();
    expect(scene.warnings.filter((w) => w.kind === "calloutLost")).toEqual([]);
    expect(scene.marks.some((m) => m.kind === "text" && m.text === "Kante gebrochen" && !m.screenOnly && m.owner.kind === "note" && m.owner.id === callout.id)).toBe(true);
  }, 120_000);

  it("are not offered where the hole is cut beside its middle, and never taken for an edge", async () => {
    const s = await section(blockDocument([200, 120, 40], [HOLE]), across(54));
    expect(lying(s.all, "x")).toHaveLength(4);
    const upright = lying(s.cut, "x");
    expect(upright.map((e) => e.exact)).toEqual([{ kind: "flat" }, { kind: "flat" }]);
    const kinds = s.cut.flatMap((e) => {
      const picked = measuredBy([e, upright[0] === e ? upright[1]! : upright[0]!], s.context);
      return "a" in picked ? [picked.a, picked.b!].map((a: DrawingAnchor) => a.kind) : [];
    });
    expect(new Set(kinds)).toEqual(new Set(["face"]));
  }, 120_000);

  it("give the angle of a slanted side, and wait for the second line there", async () => {
    // A plate of 40 mm whose outline, seen from the front, has a side at 45 degrees.
    const s = await section(plateDocument("xz", [[0, 0], [200, 0], [160, 40], [0, 40]], 120), [{ u: -20, v: -60 }, { u: 220, v: -60 }]);
    const slanted = s.cut.filter((e) => e.exact?.kind === "slanted");
    expect(slanted).toHaveLength(1);
    expect(measuredBy([slanted[0]!], s.context)).toEqual({ needs: "second" });
    const { made } = await s.dimension(slanted[0]!, lying(s.cut, "y")[1]!);
    expect([made.kind, [45, 135].includes(Math.round(made.was))]).toEqual(["angle", true]);
  }, 120_000);
});

// Which chamfers of a step count as alike, measured on the bodies of the real engine, and what a picked line of a view offers as a chamfer.
import { expect, it } from "vitest";
import type { DrawingDimension } from "../../../app/src/document/types.ts";
import { alikeChamfers } from "../../../app/src/drawing/chamfer-count.ts";
import { chamferText, measureChamfer } from "../../../app/src/drawing/chamfer.ts";
import { touchPoint } from "../../../app/src/drawing/dimension.ts";
import { readOnSheet } from "../../../app/src/drawing/scene.ts";
import { frameOf as viewFrameOf } from "../../../app/src/drawing/frames.ts";
import { chamferAt } from "../../../app/src/screens/main/drawing/edit/chamfer-pick.ts";
import { edgesOfScene } from "../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { drawingIn, refusal, step, type Runs } from "../commands/drawing-steps.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingOnEngine } from "./blocks-engine.ts";
import { deg, hole, mm, part, points } from "./threaded-parts.ts";
import { words } from "./sheet-helpers.ts";

const set = (edges: readonly string[], more: object = {}) => ({ edges: edges.map((edge) => ({ body: "b900", edge })), kind: "equal", distance: mm(2), ...more });
const chamfer = (id: string, ...sets: object[]) => ({ id, type: "chamfer", name: "Fase", component: "root", sets });
const UPRIGHT = ["f2:lateral:p20", "f2:lateral:p21", "f2:lateral:p22", "f2:lateral:p23"], RIM = ["f2:end:l20", "f2:end:l21", "f2:end:l22", "f2:end:l23"];
const face = (edge: string, step = "f8"): string => `${step}:chamfer:${edge}`;

describeUnless(skipUnlessNativeRelease, "equal chamfers of one step", () => {
  const bodyWith = async (more: readonly unknown[]) => {
    const on = await drawingOnEngine(part([60, 40, 20], more));
    const { steps, bodies } = on.model.getModelView();
    await on.close();
    expect([...steps.values()].filter((s) => s.state !== "ok")).toEqual([]);
    return bodies[0]!;
  };

  it("counts four corners, and all around the upper side", async () => {
    for (const edges of [UPRIGHT, RIM]) expect(alikeChamfers(await bodyWith([chamfer("f8", set(edges))]), face(edges[0]!)).toSorted()).toEqual(edges.slice(1).map((e) => face(e)).toSorted());
  });

  it("counts only what has the same length and angle, and nothing of another step", async () => {
    const body = await bodyWith([
      chamfer("f8", set(UPRIGHT.slice(0, 2)), set([UPRIGHT[2]!], { kind: "distanceAngle", angle: deg(30) })),
      chamfer("f9", set([UPRIGHT[3]!])),
    ]);
    expect(alikeChamfers(body, face(UPRIGHT[0]!))).toEqual([face(UPRIGHT[1]!)]);
    expect(alikeChamfers(body, face(UPRIGHT[2]!))).toEqual([]);
    expect(alikeChamfers(body, face(UPRIGHT[3]!, "f9"))).toEqual([]);
    expect(alikeChamfers(body, "f2:end")).toEqual([]);
  });

  it("counts round ones at the mouths of holes", async () => {
    const rims = [0, 1, 2].map((i) => `f6:hole:p5${i}:rim`);
    const body = await bodyWith([points(5, [[15, 20], [30, 20], [45, 20]]), hole("f6", 5, { throughAll: true }, 3), chamfer("f8", set(rims, { distance: mm(1) }))]);
    expect(alikeChamfers(body, face(rims[1]!)).toSorted()).toEqual([face(rims[0]!), face(rims[2]!)]);
  });

  it("counts nothing where a chamfer of the step was cut up", async () => {
    // A hole through one of the chamfers and the edge below it, from above, cuts a piece out of it.
    const body = await bodyWith([chamfer("f8", set(RIM)), points(5, [[30, 1]]), hole("f6", 5, { throughAll: true, diameter: mm(6) })]);
    expect(body.faces.filter((f) => f.name.startsWith(face(RIM[0]!))).length).toBe(2);
    expect(alikeChamfers(body, face(RIM[1]!))).toEqual([]);
  });

  it("a picked slanted line is the chamfer, a straight one beside it is none", async () => {
    const on = await drawingOnEngine(part([60, 40, 20], [chamfer("f8", set(UPRIGHT))]));
    await on.run("drawing.create", {});
    const { scene, input } = await on.show(on.drawing().sheets[0]!.id), top = on.drawing().sheets[0]!.views.find((v) => v.kind === "top")!.id;
    const found = edgesOfScene(scene!).filter((e) => e.view === top).map((e) => chamferAt(e, input!, scene!, on.drawings));
    const chamfers = found.flatMap((f) => (f && typeof f !== "string" ? [f] : []));
    expect(chamfers.map((f) => f.a.face).toSorted()).toEqual(UPRIGHT.map((e) => face(e)));
    expect(new Set(chamfers.map((f) => chamferText({ length: f.value, angle: f.angle }, words.number)))).toEqual(new Set(["2 × 45°"]));
    expect(chamfers.every((f) => f.more.length === 3)).toBe(true);
    expect(found.filter((f) => f === null).length).toBeGreaterThanOrEqual(4);
    await on.close();
  });

  it("a round chamfer that is cut is one too", async () => {
    const on = await drawingOnEngine(part([60, 40, 20], [points(5, [[30, 20]]), hole("f6", 5, { throughAll: true }), chamfer("f8", set(["f6:hole:p50:rim"], { distance: mm(1) }))]));
    await on.run("drawing.create", {});
    const view = on.drawing().sheets[0]!.views.find((v) => v.kind === "top")!.id;
    await on.run("drawing.view.section", { id: on.drawing().id, view, points: [{ u: -10, v: 20 }, { u: 70, v: 20 }] });
    const { scene, input } = await on.show(on.drawing().sheets[0]!.id), cut = on.drawing().sheets[0]!.views.find((v) => v.kind === "section")!.id;
    const found = edgesOfScene(scene!).filter((e) => e.view === cut && e.cut).flatMap((e) => { const f = chamferAt(e, input!, scene!, on.drawings); return f && typeof f !== "string" ? [f] : []; });
    expect(found.map((f) => [f.a.face, chamferText({ length: f.value, angle: f.angle }, words.number)])).toEqual([0, 1].map(() => [face("f6:hole:p50:rim"), "1 × 45°"]));
    await on.close();
  });

  it("the leader of a round one touches the side its text is on, and the side that is drawn where only one is", async () => {
    const block = part([60, 40, 20], [chamfer("f8", set(["f2:end:c20"], { distance: mm(4) }))]);
    const doc = {
      ...block,
      timeline: block.timeline.map((f) =>
        f.id === "f1" ? { ...f, sketch: { points: [{ id: "p10", x: 0, y: 0 }], lines: [], circles: [{ id: "c20", center: "p10", radius: 15, construction: false }], constraints: [] } } : f.id === "f2" ? { ...f, profile: { sketch: "f1", region: "c20" } } : f,
      ),
    };
    const on = await drawingOnEngine(doc), s: Runs = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
    const sheet = () => drawingIn(s).sheets[0]!, at = { body: "b900" }, name = face("f2:end:c20");
    const viewId = (kind: string) => sheet().views.find((v) => v.kind === kind)!.id;
    /** Where the leader touches, in the coordinates of the view. */
    const touched = async (view: string, x: number): Promise<number> => {
      const { dimension } = await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.addChamfer", { view, at, face: name, to: { x, y: -9 } });
      const { input, pages } = await on.drawings.sheetAhead(drawingIn(s), sheet()), frame = viewFrameOf(input, pages[0]!, view)!;
      const { geometry, value, angle } = readOnSheet(input, dimension, frame);
      if (geometry?.kind !== "spot") throw new Error("no place");
      expect([value, angle]).toEqual([expect.closeTo(4, 6), expect.closeTo(45, 6)]);
      const touch = touchPoint(frame.papers.model, geometry, { x, y: -9 }), places = [geometry, ...(geometry.other ? [geometry.other] : [])];
      // The tip of the arrow that is drawn.
      const tips = pages[0]!.marks.flatMap((m) => (m.kind === "fill" && m.owner.kind === "dimension" && m.owner.id === dimension.id ? m.points : []));
      expect(tips.some((t) => Math.hypot(t.x - touch.x, t.y - touch.y) < 1e-6)).toBe(true);
      return places.find((p) => { const q = frame.papers.model.at(p.u, p.v); return Math.hypot(q.x - touch.x, q.y - touch.y) < 1e-6; })!.u;
    };
    const both = async (view: string) => [await touched(view, -12), await touched(view, 12)].map((u) => Math.round(u * 1000) / 1000);
    const front = viewId("front");
    expect(await both(front)).toEqual([-13, 13]);

    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -30, v: 0 }, { u: 30, v: 0 }] });
    expect(await both(viewId("section"))).toEqual([-13, 13]);
    // One side cut, the other one seen from outside.
    await step(s, "drawing.view.setHalf", { view: viewId("section"), half: {} });
    expect(await both(viewId("section"))).toEqual([-13, 13]);

    // A detail draws one side only: its leader touches that one, wherever the text is.
    await step(s, "drawing.view.detail", { view: front, centre: { u: 13, v: 18 }, radius: 6 });
    expect(await both(viewId("detail"))).toEqual([13, 13]);

    // Half of the left line is broken out: outline and cut are one line together.
    await step(s, "drawing.view.addBrokenOut", { view: front, outline: [{ u: -20, v: 18 }, { u: -5, v: 18 }, { u: -5, v: 25 }, { u: -20, v: 25 }] });
    expect(await both(front)).toEqual([-13, 13]);

    // Where a line is missing on one side, only the other side says something.
    const { input, pages } = await on.drawings.sheetAhead(drawingIn(s), sheet()), { basis, whole } = viewFrameOf(input, pages[0]!, front)!, faces = on.drawings.facesOf(input.answers.bodies[0]!)!;
    const without = (side: number) => measureChamfer(whole!.lines.filter((l) => l.name !== name || l.curve.kind !== "line" || Math.sign(l.curve.start.x) !== side), 0, name, faces, basis);
    for (const side of [-1, 1]) {
      expect(without(side)).toMatchObject({ length: expect.closeTo(4, 6) as number, middle: { u: expect.closeTo(-13 * side, 6) as number } });
      expect(without(side)).not.toHaveProperty("other");
    }

    // Without a place of its own the text goes where it does not lead across the part.
    const { dimension } = await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.addChamfer", { view: viewId("section"), at, face: name });
    expect(dimension.place.kind === "leader" && dimension.place.to.x).toBeLessThan(0);
    await on.close();
  }, 60_000);

  it("the commands count, leave it out again, and say when the chamfers are not alike any more", async () => {
    const on = await drawingOnEngine(part([60, 40, 20], [chamfer("f8", set(UPRIGHT))])), s: Runs = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
    const sheet = () => drawingIn(s).sheets[0]!, view = sheet().views.find((v) => v.kind === "top")!.id, at = { body: "b900" };
    const shown = async (id: string) => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!.dimensions.get(id)!;
    const add = async (more: object) => (await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.addChamfer", { view, at, face: face(UPRIGHT[0]!), to: { x: 12, y: -7 }, ...more })).dimension;
    const all = await add({}), one = await add({ alike: false });
    expect(all).toMatchObject({ place: { kind: "leader", to: { x: 12, y: -7 } }, was: 2, wasAngle: 45 });
    expect([(await shown(all.id)).text, (await shown(one.id)).text]).toEqual(["4× 2 × 45°", "2 × 45°"]);
    const now = () => sheet().dimensions.find((d) => d.id === all.id)!;
    await step(s, "drawing.dimension.set", { dimension: all.id, alike: false });
    expect(now()).not.toHaveProperty("more");
    await step(s, "drawing.dimension.set", { dimension: all.id, alike: true });
    expect(now().more).toHaveLength(3);
    await step(s, "drawing.dimension.reattach", { dimension: all.id, a: { kind: "face", at, face: face(UPRIGHT[1]!) } });
    expect([now().a, now().more!.length]).toEqual([{ kind: "face", at, face: face(UPRIGHT[1]!) }, 3]);
    const distance = sheet().dimensions.find((d) => d.kind === "distance")!;
    expect(await refusal(s, "drawing.dimension.set", { dimension: distance.id, alike: true })).toBe("alikeKind");

    await on.run("chamfer.edit", { feature: "f8", sets: [set(UPRIGHT.slice(0, 3)), set(UPRIGHT.slice(3), { distance: mm(3) })].map((x) => ({ ...x, distance: `${x.distance.value} mm` })) });
    await on.settled();
    expect(await shown(all.id)).toMatchObject({ state: "lost" });
    expect((await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!.warnings).toContainEqual({ kind: "dimensionLost", dimension: all.id, reason: "notAlike" });
    expect(await shown(one.id)).toMatchObject({ state: "ok", text: "2 × 45°" });
    await step(s, "drawing.dimension.set", { dimension: all.id, alike: true });
    expect((await shown(all.id)).text).toBe("3× 2 × 45°");
    await on.close();
  }, 60_000);
});

// What a sheet must never pass over in silence, on answers of the real engine: a part whose body is gone, lines that vanish in a shortened view, a cutting line whose view
// is off the sheet, bodies one view leaves out, a row without a sheet, a body that cannot be built, and answers that belong to another sheet.
import { afterEach, expect, it } from "vitest";
import { isPlainView } from "../../../app/src/document/drawings.ts";
import type { DrawingView } from "../../../app/src/document/types.ts";
import { MOST_ANCHORS } from "../../../app/src/drawing/service.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { sheetNotices } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { blocks, bodyOf, drawingOnEngine, stepOf, type Block, type OnEngine } from "./blocks-engine.ts";
import { blockDocument } from "./real-parts.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const SIDE = ["Seite", 400, 300, 19] as const;
const THREE_SIDES: readonly Block[] = [[...SIDE, 0, 0], [...SIDE, 0, 400], [...SIDE, 0, 1200], ["Boden", 600, 300, 19, 500, 0]];

/** The bodies whose edges a view draws, and those whose cut faces it hatches. */
const drawnIn = (scene: SheetScene, view: string, kind: "line" | "hatch") =>
  new Set(scene.marks.flatMap(({ owner }) => (owner.kind === kind && owner.view === view ? [owner.entry] : [])));
const circlesIn = (scene: SheetScene, view: string) => scene.marks.filter((m) => m.kind === "stroke" && m.owner.kind === "line" && m.owner.view === view && m.curves.some((c) => c.kind === "circle")).length;
const kinds = (scene: SheetScene) => scene.warnings.map((w) => w.kind);

describeUnless(skipUnlessNativeRelease, "a sheet says what it does not show", () => {
  let s: OnEngine;
  afterEach(() => s.close());
  const viewOf = (kind: DrawingView["kind"]) => s.drawing().sheets[0]!.views.find((v) => v.kind === kind)!;
  /** The sheet that shows a body of a row of the parts list. */
  const sheetOfPart = (number: number) => {
    const { bodies } = s.drawing().parts!.find((p) => p.number === number)!;
    return s.drawing().sheets.find((x) => x.target?.kind === "body" && bodies.includes(x.target.body))!;
  };
  const numberOf = (body: string) => s.drawing().parts!.find((p) => p.bodies.includes(body))!.number;

  it("a part goes on with the next body of its row, and is said to show nothing when the row has none left", async () => {
    s = await drawingOnEngine(blocks(THREE_SIDES));
    await s.run("drawing.create", { parts: true });
    const sheet = sheetOfPart(numberOf(bodyOf(0))), index = s.drawing().sheets.indexOf(sheet);
    expect(sheet.target).toEqual({ kind: "body", body: bodyOf(0) });
    await s.run("timeline.delete", { steps: [stepOf(0)] });
    await s.settled();
    const [one] = (await s.sheets()).slice(index);
    expect(one!.problem).toBeUndefined();
    expect(one!.pages[0]!.marks.some((m) => m.owner.kind === "line")).toBe(true);
    expect((await s.show(sheet.id)).input!.answers.bodies.map((b) => b.body)).toEqual([bodyOf(1)]);
    // A dimension is measured on the body that is shown, by its id.
    const view = sheet.views[0]!.id, a = { kind: "extent", axis: "x", end: "low" }, b = { kind: "extent", axis: "x", end: "high" };
    const made = await s.run<{ dimension: { was: number } }>("drawing.dimension.add", { id: s.drawing().id, view, kind: "distance", a, b, place: { kind: "row", side: "below", row: 3 } });
    expect(made.dimension.was).toBe(400);

    await s.run("timeline.delete", { steps: [stepOf(1), stepOf(2)] });
    await s.settled();
    const all = await s.sheets();
    expect([all[index]!.problem?.code, all[index]!.pages]).toEqual(["nothing_shown", []]);
    expect(all.filter((x) => x.problem).length).toBe(1);
    expect(await s.show(sheet.id)).toMatchObject({ phase: "failed", problem: { code: "nothing_shown" } });
  });

  it("no body that only looks the same takes the place of a part, until the user accepts the list", async () => {
    s = await drawingOnEngine(blocks([THREE_SIDES[0]!, THREE_SIDES[3]!]));
    await s.run("drawing.create", { parts: true });
    const sheet = sheetOfPart(numberOf(bodyOf(0)));
    // The stored row is made to know another body only: the one that is there is equal, but nobody has said that it is this part.
    s.model.document.commit((d) => ({
      ...d,
      drawings: d.drawings!.map((x) => ({ ...x, parts: x.parts!.map((p) => ({ ...p, bodies: p.bodies.map((b) => (b === bodyOf(0) ? "b77" : b)) })), sheets: x.sheets.map((y) => (y.id === sheet.id ? { ...y, target: { kind: "body" as const, body: "b77" } } : y)) })),
    }));
    expect(await s.show(sheet.id)).toMatchObject({ phase: "failed", problem: { code: "nothing_shown" } });
  });

  it("a hidden hole in the left-out piece is said, and the suggested piece holds none", async () => {
    s = await drawingOnEngine(blockDocument([1000, 120, 40], [{ kind: "hole", side: "bottom", at: [500, 60], r: 10, depth: 20 }]));
    await s.run("drawing.create", {});
    const id = s.drawing().id, sheet = s.drawing().sheets[0]!, view = viewOf("top").id;
    for (const d of sheet.dimensions) await s.run("drawing.dimension.delete", { id, dimension: d.id });
    await s.run("drawing.view.set", { id, view, hidden: true });
    await s.run("drawing.view.shorten", { id, view, keep: { axis: "horizontal", low: 300, high: 300 } });
    const cut = (await s.show(sheet.id)).scene!;
    expect([circlesIn(cut, view), kinds(cut).includes("breakHides")]).toEqual([0, true]);
    await s.run("drawing.view.shorten", { id, view });
    const suggested = (await s.show(sheet.id)).scene!;
    expect([circlesIn(suggested, view), kinds(suggested).includes("breakHides")]).toEqual([1, false]);
    // A view that does not show hidden lines has nothing to say about them.
    await s.run("drawing.view.shorten", { id, view, keep: { axis: "horizontal", low: 300, high: 300 } });
    await s.run("drawing.view.set", { id, view, hidden: false });
    expect(kinds((await s.show(sheet.id)).scene!)).not.toContain("breakHides");
  });

  it("a row whose sheet went with its body to another part has none: said on the list and by the command", async () => {
    s = await drawingOnEngine(blocks(THREE_SIDES));
    await s.run("drawing.create", { parts: true });
    const list = s.drawing().sheets.find((x) => x.list)!, number = numberOf(bodyOf(1));
    expect(kinds((await s.show(list.id)).scene!)).not.toContain("partsWithoutSheet");
    s.model.document.commit((d) => ({ ...d, timeline: d.timeline.map((f) => (f.id === stepOf(0) ? { ...f, distance: { value: 25, unit: "mm" } } : f)) as typeof d.timeline }));
    await s.settled();
    const before = s.drawing().sheets.length;
    const accepted = await s.run<{ withoutSheet: { part: string; number: number }[] }>("drawing.parts.accept", { id: s.drawing().id });
    expect(accepted.withoutSheet).toEqual([{ part: s.drawing().parts!.find((p) => p.number === number)!.id, number }]);
    expect(s.drawing().sheets).toHaveLength(before);
    const { scene } = await s.show(list.id);
    expect(sheetNotices(german, scene!, (view) => view).map((n) => n.text)).toContain(`Teil ${number} hat kein eigenes Blatt.`);
  });

  it("what the parts list leaves out stays, whichever sheet is the first", async () => {
    s = await drawingOnEngine(blocks([...THREE_SIDES, ["Hilfskörper", 80, 60, 40, 0, 800]]));
    await s.run("body.setVisible", { bodies: [bodyOf(2), bodyOf(4)], visible: false });
    await s.run("drawing.create", { parts: true });
    const id = s.drawing().id, main = s.drawing().sheets[0]!, list = s.drawing().sheets.find((x) => x.list)!;
    expect(s.drawing().leftOut).toEqual([{ body: bodyOf(2) }, { body: bodyOf(4) }]);
    const rows = async () => (await s.show(list.id)).input!.parts!.rows.map((r) => [r.state, r.count, r.bodies]);
    const made = await rows();
    expect(made.map(([state]) => state)).toEqual(["ok", "ok"]);
    await s.run("body.setVisible", { bodies: [bodyOf(2), bodyOf(4)], visible: true });
    await s.run("drawing.sheet.add", { id });
    const other = s.drawing().sheets.at(-1)!.id;
    await s.run("drawing.view.add", { id, sheet: other, kind: "front" });
    await s.run("drawing.sheet.move", { id, sheet: other, to: 0 });
    expect(await rows()).toEqual(made);
    await s.run("drawing.sheet.remove", { id, sheet: main.id });
    expect(await rows()).toEqual(made);
  });

  it("a section and a detail whose view is off the sheet say that their line and circle are missing", async () => {
    s = await drawingOnEngine(blockDocument([200, 120, 40], [{ kind: "hole", side: "top", at: [60, 60], r: 10 }]));
    await s.run("drawing.create", {});
    const id = s.drawing().id, sheet = s.drawing().sheets[0]!.id, view = viewOf("top").id;
    const section = await s.run<{ view: string }>("drawing.view.section", { id, view, points: [{ u: -20, v: 60 }, { u: 220, v: 60 }] });
    const detail = await s.run<{ view: string }>("drawing.view.detail", { id, view, centre: { u: 60, v: 60 }, radius: 15 });
    expect(kinds((await s.show(sheet)).scene!)).not.toContain("motherOff");
    await s.run("drawing.view.set", { id, view, off: true });
    const scene = (await s.show(sheet)).scene!;
    expect(scene.warnings.filter((w) => w.kind === "motherOff")).toEqual([
      { kind: "motherOff", view: section.view, of: "section", letter: "A" },
      { kind: "motherOff", view: detail.view, of: "detail", letter: "Z" },
    ]);
    expect(sheetNotices(german, scene, (view) => view).filter((n) => n.id.startsWith("motherOff")).map((n) => n.text)).toEqual([
      "Schnitt A–A: Die Ansicht, aus der er stammt, ist nicht auf dem Blatt. Darum fehlt die Schnittlinie.",
      "Einzelheit Z: Die Ansicht, aus der sie stammt, ist nicht auf dem Blatt. Darum fehlt der Kreis.",
    ]);
  });

  it("a sheet that comes up because the shown one is deleted, or by undo, never shows lines or sizes of the other part", async () => {
    s = await drawingOnEngine(blocks([[...SIDE, 0, 0], ["Boden", 600, 250, 25, 500, 0], ["Klotz", 80, 60, 40, 0, 800]]));
    await s.run("drawing.create", { parts: true });
    const id = s.drawing().id, part = s.drawing().sheets[2]!;
    await s.show(part.id);
    const wrong: unknown[] = [];
    const off = s.drawings.subscribe(() => {
      const { input, scene, sheet, stale } = s.drawings.getState();
      if (!input || !scene || sheet === part.id) return;
      if (stale.size > 0 || input.answers.views.size > 0) {
        const [body] = input.answers.bodies, box = input.answers.views.get(input.sheet.views.find((v) => v.kind === "top")!.id)?.box;
        const [w] = body!.name === "Boden" ? [600] : body!.name === "Klotz" ? [80] : [400];
        if (stale.size > 0 || (box && Math.abs(box.maxU - box.minU - w) > 1e-6)) wrong.push([sheet, body!.name, box]);
      }
    });
    await s.run("drawing.sheet.remove", { id, sheet: part.id });
    const next = s.drawing().sheets[2]!;
    expect((await s.show(next.id)).phase).toBe("ready");
    off();
    expect(wrong).toEqual([]);
  });

  it("a full memory for places and seen bodies drops old answers, never those of the sheet that is being calculated", async () => {
    s = await drawingOnEngine(blocks(THREE_SIDES));
    await s.run("drawing.create", { parts: true });
    const caches = s.drawings as unknown as { anchors: Map<string, unknown>; spots: Map<string, unknown> };
    for (const room of [2, 1]) {
      for (const cache of [caches.anchors, caches.spots]) {
        cache.clear();
        for (let i = 0; i < MOST_ANCHORS - room; i++) cache.set(`old${i}`, { state: "lost" });
      }
      expect((await s.sheets()).map((x) => x.problem?.cause)).toEqual(s.drawing().sheets.map(() => undefined));
      expect(Math.max(caches.anchors.size, caches.spots.size)).toBeLessThanOrEqual(MOST_ANCHORS);
      expect(caches.anchors.size).toBeGreaterThan(MOST_ANCHORS / 2);
      expect([caches.anchors.has("old0"), caches.anchors.has(`old${MOST_ANCHORS - room - 1}`)]).toEqual([false, true]);
    }
  });

  it("a body left out of one view hides nothing there and has no cut face, and the views keep their places", async () => {
    s = await drawingOnEngine(blocks([["Deckel", 400, 300, 60, 0, 0], ["Klotz", 100, 80, 40, 150, 100]]));
    await s.run("drawing.create", {});
    const id = s.drawing().id, sheet = s.drawing().sheets[0]!.id, view = viewOf("top").id;
    const section = await s.run<{ view: string }>("drawing.view.section", { id, view, points: [{ u: -20, v: 140 }, { u: 420, v: 140 }] });
    const detail = await s.run<{ view: string }>("drawing.view.detail", { id, view, centre: { u: 160, v: 110 }, radius: 30 });
    const before = (await s.show(sheet)).scene!;
    // The block stands inside the outline of the lid and is lower: the lid hides it.
    expect([...drawnIn(before, view, "line")]).toEqual([0]);
    expect([...drawnIn(before, section.view, "hatch")].sort((a, b) => a - b)).toEqual([0, 1]);
    const omitted = [{ kind: "body", at: { body: bodyOf(0) } }];
    await s.run("drawing.view.set", { id, view, omitted });
    await s.run("drawing.view.set", { id, view: section.view, omitted });
    const after = (await s.show(sheet)).scene!;
    expect([...drawnIn(after, view, "line")]).toEqual([1]);
    expect([...drawnIn(after, section.view, "hatch")]).toEqual([1]);
    // A detail is a piece of its view and leaves out the same.
    expect([...drawnIn(after, detail.view, "line")]).toEqual([1]);
    for (const v of s.drawing().sheets[0]!.views.filter(isPlainView)) expect(after.views.get(v.id)).toEqual(before.views.get(v.id));
    expect(after.scale).toEqual(before.scale);
    // Everything left out of one view: it is empty and keeps its place too.
    await s.run("drawing.view.set", { id, view, omitted: [...omitted, { kind: "body", at: { body: bodyOf(1) } }] });
    const empty = await s.show(sheet);
    expect([empty.phase, drawnIn(empty.scene!, view, "line").size]).toEqual(["ready", 0]);
    expect(empty.scene!.views.get(view)).toEqual(before.views.get(view));
  });

  it("a detail leaves out a body its view shows", async () => {
    s = await drawingOnEngine(blocks([["Deckel", 400, 300, 60, 0, 0], ["Klotz", 100, 80, 40, 150, 100]]));
    await s.run("drawing.create", {});
    const id = s.drawing().id, sheet = s.drawing().sheets[0]!.id, view = viewOf("top").id;
    const detail = await s.run<{ view: string }>("drawing.view.detail", { id, view, centre: { u: 160, v: 110 }, radius: 30 });
    await s.run("drawing.view.set", { id, view: detail.view, omitted: [{ kind: "body", at: { body: bodyOf(0) } }] });
    const { scene, phase } = await s.show(sheet);
    expect(phase).toBe("ready");
    expect([[...drawnIn(scene!, view, "line")], [...drawnIn(scene!, detail.view, "line")]]).toEqual([[0], [1]]);
  });

  it("a body that cannot be built is named", async () => {
    const doc = blocks(THREE_SIDES);
    (doc.timeline[7] as unknown as { profile: { region: string } }).profile.region = "l1030,l1031,l1032,l9999";
    s = await drawingOnEngine(doc);
    const answer = await s.model.commands.run("drawing.create", { parts: true });
    if (answer.ok) throw new Error("The drawing was made.");
    expect(answer.error.details).toMatchObject({ drawing: "notBuiltNamed", names: ["Boden"] });
    expect(commandErrorWords(german, answer.error)).toBe("Nicht berechnet: Boden. Behebe erst den Fehler im Modell.");
  });
});

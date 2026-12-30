// Drawings of an assembly edited at random: after every command the document is valid, a refused command has changed nothing, undo and redo give back exactly the state of
// before, and a saved and loaded document goes on like the one it was. The same seed gives the same run.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import type { Drawing, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DrawingUnavailable } from "../../../app/src/drawing/service.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { drawingModel } from "./fake-drawing-engine.ts";

type Setup = ReturnType<typeof drawingModel>;

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ends the run with what went wrong and where. */
function need(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

const EDGES = ["f1:edge:front-left", "f1:edge:bottom-front", "f2:edge:rim+", "f1:edge:top-right", "gone"];

/** One command with parameters that mostly fit the drawing, and sometimes do not. */
function anyCommand(next: () => number, drawing: Drawing): [string, Record<string, unknown>] {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const between = (low: number, high: number) => Math.round((low + next() * (high - low)) * 10) / 10 + 0;
  const sheet: DrawingSheet = pick(drawing.sheets);
  const view = sheet.views.length ? pick(sheet.views).id : "z9999";
  const oneOf = (kind: string) => pick([...sheet.views.filter((v) => v.kind === kind).map((v) => v.id), view]);
  const edge = { kind: "edge", at: { body: "b1" }, edge: pick(EDGES) };
  const body = pick(["b1", "b2", "b3"]);
  const at = { u: between(-30, 220), v: between(-10, 210) };
  const balloon = sheet.balloons?.length ? pick(sheet.balloons).id : "z9999";
  const callout = sheet.callouts?.length ? pick(sheet.callouts).id : "z9999";
  const dimension = sheet.dimensions.length ? pick(sheet.dimensions).id : "z9999";
  const part = drawing.parts?.length ? pick(drawing.parts).id : "z9999";
  return pick<() => [string, Record<string, unknown>]>([
    () => ["drawing.sheet.add", pick<Record<string, unknown>>([{}, { body }, { component: "root" }, { list: true }, { body, after: sheet.id, name: "Teil" }])],
    () => ["drawing.sheet.remove", { sheet: sheet.id }],
    () => ["drawing.sheet.rename", { sheet: sheet.id, name: pick([null, "Blatt", " Ecke "]) }],
    () => ["drawing.sheet.move", { sheet: sheet.id, to: Math.floor(next() * 6) }],
    () => ["drawing.view.add", { sheet: sheet.id, kind: pick(["top", "front", "left", "right", "back", "bottom", "pictorial"]) }],
    () => ["drawing.view.remove", { view }],
    () => ["drawing.view.section", { view, points: [at, { u: at.u + between(-200, 200), v: at.v + between(-3, 3) }, ...(next() < 0.4 ? [{ u: between(0, 200), v: between(0, 200) }, { u: between(0, 200), v: between(0, 200) }] : [])], ...(next() < 0.4 ? { holds: [{ leg: 0, to: edge }] } : {}) }],
    () => ["drawing.view.editSection", { view: oneOf("section"), ...pick<Record<string, unknown>>([{ flip: next() < 0.5 }, { move: { leg: 0, at: between(-200, 200) } }, { letter: pick(["A", "B", "Q"]) }, { holds: [{ leg: 0, to: edge }] }, { free: [0] }, { start: between(-60, 0) }, { points: [at, { u: at.u + 100, v: at.v }] }]) }],
    () => ["drawing.view.detail", { view, centre: at, radius: between(1, 40), ...(next() < 0.4 ? { hold: edge } : {}) }],
    () => ["drawing.view.editDetail", { view: oneOf("detail"), ...pick<Record<string, unknown>>([{ radius: between(1, 60) }, { centre: at }, { hold: null }, { scale: { paper: 2, model: 1 } }]) }],
    () => ["drawing.view.shorten", { view, ...pick<Record<string, unknown>>([{}, { keep: null }, { keep: { axis: pick(["horizontal", "vertical"]), low: between(1, 150), high: between(1, 150) } }]) }],
    () => ["drawing.view.set", { view, off: next() < 0.5 }],
    () => ["drawing.view.move", { view, place: { x: between(20, 380), y: between(20, 250) } }],
    () => ["drawing.whole", { body: { body }, whole: next() < 0.6, same: next() < 0.5 }],
    () => ["drawing.parts.make", { numbers: next() < 0.8 }],
    () => ["drawing.parts.accept", {}],
    () => ["drawing.parts.edit", { part, ...pick<Record<string, unknown>>([{ name: "Leiste" }, { name: null }, { off: next() < 0.5 }]) }],
    () => ["drawing.balloon.add", { sheet: sheet.id }],
    () => ["drawing.balloon.move", { balloon, place: { side: pick(["left", "right", "above", "below"]), offset: between(5, 40), shift: between(-40, 40) } }],
    () => ["drawing.balloon.delete", { balloon }],
    () => ["drawing.callout.add", { view, spot: edge, share: next(), text: "Furnier", to: { x: between(-20, 20), y: between(-20, 20) } }],
    () => ["drawing.callout.delete", { callout }],
    () => ["drawing.dimension.angle", { view, a: edge, b: { ...edge, edge: pick(EDGES) }, radius: 14 }],
    () => ["drawing.dimension.delete", { dimension }],
    () => ["drawing.setPaper", { sheet: sheet.id, paper: pick(["A4", "A3", "A2"]) }],
    () => ["drawing.setScale", { sheet: sheet.id, scale: pick([null, { paper: 1, model: 5 }]) }],
    () => ["drawing.setWay", { way: pick(["base", "chain", "table"]) }],
    () => ["drawing.setTitle", { sheet: sheet.id, title: "Ecke", notes: ["Kanten brechen"] }],
    () => ["drawing.setTitle", { sheet: sheet.id, ...pick<Record<string, unknown>>([{ number: "7" }, { mass: next() < 0.6 }, { revision: "B" }, { general: { kind: "iso2768_1989", grade: "m" } }, { tolerance: "±0,2" }]) }],
    () => ["drawing.setPaper", { sheet: sheet.id, ...pick<Record<string, unknown>>([{ size: { width: between(150, 900), height: between(150, 900) } }, { zones: next() < 0.5 }, { landscape: next() < 0.5 }, { paper: "archB" }]) }],
    () => ["drawing.dimension.setTolerance", { dimension, tolerance: pick<unknown>([null, { kind: "even", value: 0.1 }, { kind: "deviations", upper: between(-1, 1), lower: between(-1, 1) }, { kind: "fit", code: pick(["H7", "h7", "zz9"]), show: "both" }]) }],
    () => ["drawing.dimension.copyTolerance", { from: dimension, to: pick([dimension, ...sheet.dimensions.map((d) => d.id)]) }],
    () => ["drawing.dimension.set", { dimension, ...pick<Record<string, unknown>>([{ decimals: 3 }, { decimals: null }, { exact: next() < 0.5 }, { full: next() < 0.5 }, { bracket: next() < 0.5 }]) }],
    () => [pick(["drawing.dimension.addChain", "drawing.dimension.addBaseline"]), { view, refs: [edge, { ...edge, edge: pick(EDGES) }, { kind: "extent", axis: "x", end: "low" }], axis: pick(["horizontal", "vertical"]), place: { kind: "row", side: pick(["below", "left"]), row: 2 } }],
    () => ["drawing.view.setHalf", { view: oneOf("section"), half: pick<unknown>([null, {}, { at: between(-50, 250) }, { keep: "after" }]) }],
    () => ["drawing.view.addBrokenOut", { view, outline: [at, { u: at.u + between(5, 60), v: at.v }, { u: at.u + between(5, 60), v: at.v + between(5, 60) }], ...(next() < 0.5 ? { depth: between(-200, 20) } : {}) }],
    () => ["drawing.view.removeBrokenOut", { view, index: 0 }],
    () => ["drawing.view.setBreaks", { view, breaks: pick<unknown>([null, { axis: pick(["horizontal", "vertical"]), low: between(1, 90), high: between(1, 90), keep: [{ from: at.u, to: at.u + between(1, 40) }] }]) }],
    () => ["drawing.view.addExploded", { sheet: sheet.id, amount: next() }],
    () => ["drawing.view.setExplode", { view: oneOf("pictorial"), explode: pick<unknown>([null, { amount: next() }, { guides: false }, { noGuide: [{ body }] }]) }],
    () => ["drawing.sheet.addExploded", {}],
    () => ["drawing.centre.add", { view, a: edge, ...(next() < 0.7 ? { b: { ...edge, edge: pick(EDGES) } } : {}) }],
    () => ["drawing.centre.delete", { centre: sheet.centres?.length ? pick(sheet.centres).id : "z9999" }],
    () => ["drawing.shape.add", { sheet: sheet.id, kind: pick(["line", "rectangle", "circle"]), from: { x: between(0, 300), y: between(0, 200) }, to: { x: between(0, 300), y: between(0, 200) } }],
    () => ["drawing.shape.set", { shape: sheet.shapes?.length ? pick(sheet.shapes).id : "z9999", ...pick<Record<string, unknown>>([{ by: { x: 5, y: -5 } }, { dashed: next() < 0.5 }]) }],
    () => ["drawing.revision.add", { text: "Maß geändert" }],
    () => ["drawing.revision.delete", { row: 0 }],
  ])();
}

/** What a saved file goes through: written as JSON and read again, and what the engine is sent is of the right form. */
function saved(doc: HalfCubeDocument): HalfCubeDocument {
  const problems = commandProblems({ type: "model.sync", id: 1, revision: 1, document: doc, purpose: "commit" });
  need(problems.length === 0, JSON.stringify(problems));
  return JSON.parse(JSON.stringify(doc)) as HalfCubeDocument;
}

async function everySheet(s: Setup, seed: string) {
  for (const drawing of s.store.getSnapshot().drawings ?? []) {
    for (const x of await s.service.allSheets(drawing.id)) {
      // A sheet is there, or it says why not; nothing else is thrown.
      need(x.pages.length > 0 || x.problem?.code !== "internal", `${seed}: ${x.problem?.cause}`);
    }
  }
}

const EDITS = 70;

describe("random edits of a drawing", () => {
  it.each(Array.from({ length: 10 }, (_, i) => 1 + i * 97))("seed %i", { timeout: 60_000 }, async (seed) => {
    const next = random(seed);
    const s = drawingModel("cabinet-corner");
    // Every state of the document since it was loaded, and where in them it is.
    let states = [s.store.getSnapshot()], here = 0;
    const kept = (label: string) => need(s.store.getSnapshot() === states[here], `${label}: not the state it has to be`);
    let done = 0, refusals = 0;
    for (let n = 0; n < EDITS; n++) {
      const drawing = s.store.getSnapshot().drawings?.[0];
      const label = `seed ${seed}, edit ${n}`;
      const what = next();
      if (what < 0.12) {
        if (s.store.undo()) here -= 1;
        kept(`${label}: undo`);
      } else if (what < 0.2) {
        if (s.store.redo()) here += 1;
        kept(`${label}: redo`);
      } else if (what < 0.24) {
        const before = s.store.getSnapshot();
        const read = saved(before);
        need(isDeepStrictEqual(read, before), `${label}: the saved document is another one`);
        s.store.load(read);
        states = [s.store.getSnapshot()];
        here = 0;
      } else {
        const [command, params] = drawing ? anyCommand(next, drawing) : (["drawing.create", { parts: next() < 0.8 }] as const);
        const answer = await s.commands.run(command, drawing ? { id: drawing.id, ...params } : params);
        const after = s.store.getSnapshot();
        const told = `${label}: ${command} ${JSON.stringify(params)}`;
        if (!answer.ok) {
          refusals += 1;
          need(answer.error.code !== "engine", `${told}: ${answer.error.message}`);
          kept(told);
          continue;
        }
        done += 1;
        if (after === states[here]) continue;
        need(documentProblems(after).length === 0, `${told}: ${JSON.stringify(documentProblems(after))}`);
        saved(after);
        states = [...states.slice(0, here + 1), after];
        here += 1;
        // One undo step: back and forth again.
        s.store.undo();
        need(s.store.getSnapshot() === states[here - 1], `${told}: undo`);
        s.store.redo();
        kept(`${told}: redo`);
      }
    }
    // The run has to have done something, and all the way back is where it began.
    need(done > EDITS / 5, `seed ${seed}: only ${done} edits, ${refusals} refused`);
    await everySheet(s, `seed ${seed}`);
    while (s.store.undo()) here -= 1;
    expect(here).toBe(0);
    kept(`seed ${seed}: back to the start`);
  });
});

it("a service that is asked for a drawing that is gone says so", async () => {
  const s = drawingModel("cabinet-corner");
  await expect(s.service.allSheets("z1")).rejects.toBeInstanceOf(DrawingUnavailable);
});

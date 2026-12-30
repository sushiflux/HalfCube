// The stored answers of the engine (tests/fixtures/drawing) and what reads them: they have the shape of the protocol, the lines are read into curves that lie in the box
// of their view, a payload that does not hold what the message says is refused, and the anchors of a drawing become the requests the engine knows.
import { describe, expect, it } from "vitest";
import { readSection, readViews, type FlatPoint } from "../../../app/src/drawing/curves.ts";
import { VIEW_DIRECTIONS, anchorRequestOf, entryOf, viewRequestOf } from "../../../app/src/drawing/requests.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { EngineMessage } from "../../../app/src/engine/generated/protocol.ts";
import { DRAWING_MODELS, STORED_VIEWS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { commandProblems, engineMessageProblems } from "../engine/helpers/schema.ts";

describe.each(DRAWING_MODELS)("%s", (model) => {
  const stored = drawingAnswers(model);

  it("has the shape of the protocol, for a valid document", () => {
    expect(documentProblems(stored.document)).toEqual([]);
    for (const request of Object.values(stored.requests)) expect(commandProblems({ id: 1, ...request })).toEqual([]);
    const { views, anchors, facts } = stored.answers;
    const messages = [views.message, anchors, ...(facts ? [facts] : [])].map((m): EngineMessage => ({ ...m, replyTo: 1 }));
    expect(messages.flatMap((m) => engineMessageProblems(m))).toEqual([]);
    expect(stored.answers.anchors.anchors).toHaveLength(stored.requests.anchors.anchors.length);
    expect(stored.bodies.map((b) => b.body)).toEqual(stored.requests.views.bodies);
    expect(stored.requests.views.views).toEqual(STORED_VIEWS.map(viewRequestOf));
  });

  it("has the lines of every view, inside its box and with a body and a name", () => {
    for (const kind of STORED_VIEWS) {
      const { trust, doubts, leftOut, box, lines } = stored.view(kind);
      expect([trust, doubts, leftOut]).toEqual(["exact", [], []]);
      expect(lines.length).toBeGreaterThan(5);
      const inside = (p: FlatPoint) => p.x > box!.minU - 1e-4 && p.x < box!.maxU + 1e-4 && p.y > box!.minV - 1e-4 && p.y < box!.maxV + 1e-4;
      expect(lines.filter((l) => !stored.bodies[l.entry] || l.name === "")).toEqual([]);
      const ends = lines.flatMap((l) => ("start" in l.curve ? [l.curve.start, l.curve.end] : []));
      expect(ends.filter((p) => !inside(p))).toEqual([]);
      // An outline has the name of a face, every other line that of an edge, so a dimension can be attached to each.
      const known = new Set(stored.requests.anchors.anchors.flatMap((r) => (r.kind === "edge" ? [`${r.entry} ${r.edge}`] : r.kind === "face" ? [`${r.entry} face ${r.face}`] : [])));
      expect(lines.filter((l) => !known.has(`${l.entry} ${l.class === "outline" ? "face " : ""}${l.name}`))).toEqual([]);
      const offCircle = lines.flatMap(({ curve: c }) => (c.kind === "arc" ? [c.start, c.end].map((p) => Math.hypot(p.x - c.center.x, p.y - c.center.y) - c.radius) : []));
      expect(offCircle.filter((d) => Math.abs(d) > 1e-6)).toEqual([]);
    }
  });
});

it("the models have what sheets are tested with", () => {
  const size = (box: { minU: number; minV: number; maxU: number; maxV: number }) => [box.maxU - box.minU, box.maxV - box.minV].map((n) => Math.round(n * 1000) / 1000);
  const worktop = drawingAnswers("worktop"), bracket = drawingAnswers("bracket"), table = drawingAnswers("small-table");
  expect(STORED_VIEWS.slice(0, 3).map((k) => size(worktop.view(k).box!))).toEqual([[2460, 600], [2460, 38], [600, 38]]);
  expect(STORED_VIEWS.slice(0, 3).map((k) => size(bracket.view(k).box!))).toEqual([[60, 40], [60, 50], [40, 50]]);
  expect(size(table.view("top").box!)).toEqual([600, 400]);
  const kinds = (m: typeof table, k: (typeof STORED_VIEWS)[number]) => new Set(m.view(k).lines.map((l) => l.curve.kind));
  expect(kinds(worktop, "top")).toEqual(new Set(["line", "arc"]));
  expect(kinds(bracket, "top")).toContain("circle");
  expect(kinds(table, "pictorial")).toContain("ellipseArc");
  expect(new Set(bracket.view("top").lines.map((l) => l.class))).toContain("smooth");
  expect(new Set(table.view("front").lines.map((l) => l.class))).toContain("outline");
  for (const m of [worktop, bracket, table]) expect(new Set(m.view("pictorial").lines.map((l) => l.visible)).size).toBe(2);
  expect(worktop.answers.facts!.openings).toHaveLength(4);
  expect(bracket.answers.facts!.unexplained).toMatchObject([{ surface: "plane", count: 4 }]);
  expect(table.answers.facts).toBeUndefined();
});

describe("reading the lines", () => {
  const { answers, payload } = drawingAnswers("worktop");
  const { message } = answers.views, [first] = message.views;
  const write = (at: number, value: number, as: "setUint32" | "setFloat64") => {
    const copy = payload.slice(0);
    new DataView(copy)[as](at, value, true);
    return copy;
  };

  it("refuses a payload that does not hold what the message says", () => {
    const only = (over: object) => ({ names: message.names, views: [{ ...first!, ...over }] });
    const { table, numbers } = first!;
    const bad: [Parameters<typeof readViews>[0], ArrayBuffer | null][] = [
      [message, null],
      [message, payload.slice(0, 100)],
      [only({ count: first!.count + 1 }), payload],
      [only({ table: { ...table, offset: -8 } }), payload],
      [only({ numbers: { ...numbers, byteLength: numbers.byteLength - 4 } }), payload],
      [only({ numbers: { ...numbers, byteLength: 8 } }), payload],
      [{ ...message, names: [] }, payload],
      [message, write(table.offset, 7, "setUint32")],
      [message, write(table.offset, 6, "setUint32")],
      [message, write(table.offset + 4, 5, "setUint32")],
      [message, write(table.offset + 16, 1e6, "setUint32")],
      [message, write(table.offset + 20, 4e9, "setUint32")],
      [message, write(table.offset + 24, 3, "setUint32")],
      [message, write(numbers.offset, Number.NaN, "setFloat64")],
      [message, write(numbers.offset, Number.POSITIVE_INFINITY, "setFloat64")],
    ];
    for (const [m, p] of bad) expect(() => readViews(m, p)).toThrow(/^The lines of a drawing: /);
  });

  it("a view that was given up has no lines and says why", () => {
    const empty = { offset: 0, byteLength: 0 };
    const view = { trust: "none" as const, doubts: [{ reason: "timeLimit" as const, count: 60_000, entries: [] }], leftOut: [], count: 0, table: empty, numbers: empty, timeMs: 60_000 };
    expect(readViews({ names: [], views: [view] }, null)).toEqual([{ trust: "none", doubts: view.doubts, leftOut: [], box: undefined, lines: [] }]);
  });

  it("reads splines, and refuses one whose counts do not fit", () => {
    const spline = [2, 0, 3, 2, 0, 0, 5, 10, 10, 0, 1, 0.5, 1, 0, 1, 3, 3];
    const read = (n: number[]) => {
      const table = new Uint32Array([6, 2, 1, 0, 0, 0, n.length, 0]), numbers = new Float64Array(n), all = new Uint8Array(32 + numbers.byteLength);
      all.set(new Uint8Array(table.buffer));
      all.set(new Uint8Array(numbers.buffer), 32);
      const view = { trust: "exact" as const, doubts: [], leftOut: [], count: 1, table: { offset: 0, byteLength: 28 }, numbers: { offset: 32, byteLength: numbers.byteLength }, timeMs: 0 };
      return readViews({ names: ["f1:side"], views: [view] }, all.buffer)[0]!.lines[0]!;
    };
    expect(read(spline)).toEqual({
      class: "outline", visible: true, entry: 0, name: "f1:side",
      curve: { kind: "spline", degree: 2, periodic: false, poles: [{ x: 0, y: 0 }, { x: 5, y: 10 }, { x: 10, y: 0 }], weights: [1, 0.5, 1], knots: [0, 1], multiplicities: [3, 3] },
    });
    for (const [at, value] of [[0, 0], [0, 1.5], [2, 1e9], [2, -3], [3, 1], [3, 3]] as const) expect(() => read(spline.with(at, value))).toThrow(/spline/);
    expect(() => read([])).toThrow(/spline/);
  });

  it("reads a section: the lines behind the cut, and the borders of what is hatched and of what hides it", () => {
    const point = (x: number, y: number) => [x, y];
    const lines = [[point(0, 0), point(4, 0)], [point(4, 0), point(4, 3)], [point(4, 3), point(0, 0)]].map((p) => p.flat());
    const numbers = new Float64Array(lines.flat());
    // One visible line of the view of the class cut, then the three borders; all of them read the same numbers.
    const row = (n: number) => [1, 3, 1, 0, 0, n * 4, 4];
    const table = new Uint32Array([row(0), row(0), row(1), row(2)].flat());
    const at = Math.ceil(table.byteLength / 8) * 8, payload = new Uint8Array(at + numbers.byteLength);
    payload.set(new Uint8Array(table.buffer));
    payload.set(new Uint8Array(numbers.buffer), at);
    const view = { trust: "exact" as const, doubts: [], leftOut: [], box: { minU: 0, minV: 0, maxU: 4, maxV: 3 }, count: 1, table: { offset: 0, byteLength: 28 }, numbers: { offset: at, byteLength: numbers.byteLength }, timeMs: 0 };
    const message = { names: ["f1:end"], view, borders: { offset: 28, byteLength: 84 }, areas: [{ entry: 0, from: 0, count: 3 }], covers: [{ entry: 2, from: 1, count: 1 }] };
    const section = readSection(message, payload.buffer);
    expect(section.lines).toEqual([{ class: "cut", visible: true, entry: 0, name: "f1:end", curve: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4, y: 0 } } }]);
    expect(section.areas).toEqual([{ entry: 0, border: lines.map(([x, y, u, v]) => ({ kind: "line", start: { x, y }, end: { x: u, y: v } })) }]);
    expect(section.covers).toEqual([{ entry: 2, border: [section.areas[0]!.border[1]] }]);
    // The class of a line where a face breaks off, and a number that is no class.
    const classed = (n: number) => { const changed = payload.slice(); changed[4] = n; return () => readSection(message, changed.buffer).lines[0]!.class; };
    expect(classed(4)()).toBe("break");
    expect(classed(5)).toThrow(/not described as it has to be/);
    for (const over of [{ areas: [{ entry: 0, from: 1, count: 3 }] }, { covers: [{ entry: 0, from: 4, count: 1 }] }, { borders: { offset: 28, byteLength: 80 } }, { borders: { offset: 28, byteLength: 8400 } }])
      expect(() => readSection({ ...message, ...over }, payload.buffer)).toThrow(/^The lines of a drawing: /);
  });
});

describe("the requests", () => {
  const { bodies, anchor, answers } = drawingAnswers("small-table");

  it("a body is found by its whole way; without one only the place without occurrences is meant", () => {
    expect(bodies.map((b) => entryOf(b, bodies))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(entryOf({ body: "b3" }, [{ body: "b3", path: [], name: "A" }])).toBe(0);
    for (const gone of [{ body: "b3" }, { body: "b9" }, { body: "b3", path: [] }, { body: "b3", path: ["i2"] }, { body: "b3", path: ["i5", "i2"] }]) expect(entryOf(gone, bodies)).toBeUndefined();
  });

  it("an anchor names the body by its place, and is lost without asking when the body is not shown", () => {
    const at = { body: "b2", path: ["i3"] };
    expect(anchorRequestOf({ kind: "edge", at, edge: "f2:end" }, bodies)).toEqual({ kind: "edge", entry: 2, edge: "f2:end" });
    expect(anchorRequestOf({ kind: "vertex", at, vertex: "x" }, bodies)).toEqual({ kind: "vertex", entry: 2, vertex: "x" });
    expect(anchorRequestOf({ kind: "face", at, face: "f2:side", side: "low" }, bodies)).toEqual({ kind: "face", entry: 2, face: "f2:side" });
    expect(anchorRequestOf({ kind: "extent", axis: "x", end: "low" }, bodies)).toEqual({ kind: "extent", axis: "x" });
    expect(anchorRequestOf({ kind: "extent", axis: "x", end: "low", bodies: [at, { body: "b1", path: ["i1"] }] }, bodies)).toEqual({ kind: "extent", axis: "x", entries: [2, 0] });
    expect(anchorRequestOf({ kind: "extent", axis: "x", end: "low", bodies: [at, { body: "b9" }] }, bodies)).toBeNull();
    expect(anchorRequestOf({ kind: "edge", at: { body: "b9" }, edge: "f2:end" }, bodies)).toBeNull();
  });

  it("the stored answers are found by an anchor of the document", () => {
    expect(anchor({ kind: "extent", axis: "x", end: "high" })).toEqual({ state: "ok", shape: { kind: "range", low: expect.closeTo(-300, 6), high: expect.closeTo(300, 6) } });
    expect(answers.anchors.anchors.map((a) => a.state)).not.toContain("lost");
    expect(anchor({ kind: "face", at: { body: "b1", path: ["i1"] }, face: "f99:side" })).toEqual({ state: "lost" });
    expect(anchor({ kind: "face", at: { body: "b99" }, face: "f1:side" })).toEqual({ state: "lost" });
  });

  it("no view looks along what is up in it", () => {
    for (const { towards, up } of Object.values(VIEW_DIRECTIONS)) expect(Math.abs(towards.x * up.x + towards.y * up.y + towards.z * up.z)).toBeLessThan(Math.hypot(towards.x, towards.y, towards.z));
  });
});

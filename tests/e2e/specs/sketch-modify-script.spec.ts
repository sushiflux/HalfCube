// the script flow through the command registry (what a script or the AI interface does) against the native engine:
// sketch.curveCuts reads the places where the curves cut each other, sketch.trim.modify cuts with them; the commands of the other modifications
// (fillet, offset, move, scale) work the same way as the tools, every one is ONE undo step, and a refusal comes back with its reason and changes nothing.
import { expect, test } from "../support/fixtures.ts";
import { addShape, command, openSketch } from "../support/sketch-drive.ts";
import { arcMiddle, arcRadius, dimensionsOfKind, fingerprint, lineBetween, lineEnds, place, readSketch, undoRestores } from "../support/sketch-modify.ts";

type PageOf = Parameters<typeof command>[0];

interface Outcome {
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
}

/** Runs a command of the registry and returns the whole answer (the refusals too). */
const run = (page: PageOf, id: string, params: unknown): Promise<Outcome> =>
  page.evaluate(([name, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown): Promise<Outcome> } } } }).__halfcube.model.commands.run(name, p), [id, params] as const);

interface CutEntry {
  curve: string;
  cuts: { t: number; x: number; y: number; with: string; kind: string; point?: string }[];
}

async function cross(page: PageOf): Promise<{ l1: string; l2: string }> {
  await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 } });
  await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -60, y: 70 } });
  const s = await readSketch(page);
  return { l1: lineBetween(s, [-90, 40], [-30, 40]), l2: lineBetween(s, [-60, 10], [-60, 70]) };
}

test("sketch.curveCuts names the cut of two crossing lines; sketch.trim.modify with that cut ends the line on the other one, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { l1, l2 } = await cross(page);
  const first = await readSketch(page);
  const before = fingerprint(first);

  const all = await run(page, "sketch.curveCuts", {});
  expect(all.ok, JSON.stringify(all)).toBe(true);
  const curves = all.result!["curves"] as CutEntry[];
  expect(curves.map((c) => c.curve).sort()).toEqual([l1, l2].sort());
  const one = await run(page, "sketch.curveCuts", { curve: l1 });
  const entry = (one.result!["curves"] as CutEntry[])[0]!;
  expect(entry.curve).toBe(l1);
  expect(entry.cuts).toHaveLength(1);
  const cut = entry.cuts[0]!;
  expect(cut.t).toBeCloseTo(0.5, 6);
  expect(cut.with).toBe(l2);
  expect([cut.x, cut.y]).toEqual([-60, 40]);
  // Reading changes nothing and makes no undo step.
  expect(fingerprint(await readSketch(page))).toBe(before);

  // The piece from the start to the cut stays: what lies behind the cut goes.
  const trimmed = await run(page, "sketch.trim.modify", {
    curve: l1,
    pieces: [{ from: { at: "start" }, to: { at: "cut", t: cut.t, boundary: cut.with, ...(cut.point ? { point: cut.point } : {}) } }],
  });
  expect(trimmed.ok, JSON.stringify(trimmed)).toBe(true);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(lineEnds(after, l1)).toEqual([[-90, 40], [-60, 40]]);
  const end = after.lines.find((l) => l.id === l1)!.p2;
  expect(after.constraints.some((c) => c.kind === "pointOnCurve" && c.refs.includes(end) && c.refs.includes(l2))).toBe(true);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("a script that asks for a curve that is not there, or for a trim that cuts nothing, is refused with its reason and nothing changes", async ({ app }) => {
  const page = await openSketch(app);
  const { l1 } = await cross(page);
  const before = fingerprint(await readSketch(page));
  const missing = await run(page, "sketch.curveCuts", { curve: "nope" });
  expect(missing.ok).toBe(false);
  expect(missing.error!.code).toBe("not_found");
  const unknown = await run(page, "sketch.trim.modify", { curve: "nope", pieces: [{ from: { at: "start" }, to: { at: "end" } }] });
  expect(unknown.ok).toBe(false);
  // The one piece from the start to the end is the whole line: nothing goes.
  const whole = await run(page, "sketch.trim.modify", { curve: l1, pieces: [{ from: { at: "start" }, to: { at: "end" } }] });
  expect(whole.ok).toBe(false);
  expect(whole.error!.message).toContain("Nothing of");
  // A cut without its parameter t is a malformed parameter.
  const malformed = await run(page, "sketch.trim.modify", { curve: l1, pieces: [{ from: { at: "start" }, to: { at: "cut" } }] });
  expect(malformed.ok).toBe(false);
  expect(malformed.error!.code).toBe("invalid_params");
  expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
  expect(app.errors).toEqual([]);
});

test("a copy of a pattern is not trimmed by a script either: the refusal says why", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.circle.add", { center: { x: -90, y: 40 }, diameter: "20 mm" });
  const source = (await readSketch(page)).circles[0]!.id;
  await addShape(page, "pattern", { kind: "rectangular", sources: [source], count1: 2, direction1: { value: 0, unit: "deg" }, spacing1: { value: 40, unit: "mm" } });
  await command(page, "sketch.line.add", { start: { x: -110, y: 40 }, end: { x: -30, y: 40 } });
  const s = await readSketch(page);
  const copy = s.circles.find((c) => c.id !== source)!;
  const before = fingerprint(s);
  const cuts = await run(page, "sketch.curveCuts", { curve: copy.id });
  expect(cuts.ok, JSON.stringify(cuts)).toBe(true);
  const entry = (cuts.result!["curves"] as CutEntry[])[0]!;
  const t = entry.cuts[0]!.t;
  const refused = await run(page, "sketch.trim.modify", { curve: copy.id, pieces: [{ from: { at: "cut", t }, to: { at: "end" } }] });
  expect(refused.ok).toBe(false);
  expect(refused.error!.message).toMatch(/pattern/i);
  expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
  expect(app.errors).toEqual([]);
});

test("sketch.fillet.modify, sketch.offset.modify, sketch.move.modify and sketch.scale.modify make the same changes as the tools, each in ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });
  const s0 = await readSketch(page);
  const bottom = lineBetween(s0, [-80, 20], [-20, 20]);
  const right = lineBetween(s0, [-20, 20], [-20, 60]);
  const start = fingerprint(s0);

  const fillet = await run(page, "sketch.fillet.modify", { a: bottom, b: right, radius: "5 mm" });
  expect(fillet.ok, JSON.stringify(fillet)).toBe(true);
  const rounded = await readSketch(page);
  expect(rounded.arcs).toHaveLength(1);
  expect(dimensionsOfKind(rounded, "radius")[0]!.value.value).toBeCloseTo(5, 6);
  await undoRestores(page, start);

  const offset = await run(page, "sketch.offset.modify", { curve: bottom, distance: "10 mm", toward: { x: -50, y: 0 }, chain: false });
  expect(offset.ok, JSON.stringify(offset)).toBe(true);
  const copied = await readSketch(page);
  expect(copied.lines).toHaveLength(5);
  expect(dimensionsOfKind(copied, "offset")).toHaveLength(1);
  await undoRestores(page, start);

  const move = await run(page, "sketch.move.modify", { ids: s0.lines.map((l) => l.id), dx: "10 mm", dy: "0 mm" });
  expect(move.ok, JSON.stringify(move)).toBe(true);
  expect(lineEnds(await readSketch(page), bottom)).toEqual([[-70, 20], [-10, 20]]);
  await undoRestores(page, start);

  const scale = await run(page, "sketch.scale.modify", { ids: s0.lines.map((l) => l.id), factor: 2, center: { x: -80, y: 20 } });
  expect(scale.ok, JSON.stringify(scale)).toBe(true);
  expect(lineEnds(await readSketch(page), bottom)).toEqual([[-80, 20], [40, 20]]);
  await undoRestores(page, start);
  expect(app.errors).toEqual([]);
});

test("sketch.move.modify of a line that a dimension holds is refused, the answer names the dimension, nothing changes", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -60, y: 30 }, end: { x: -20, y: 30 } });
  const line = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [line.p1, "@origin"], value: null });
  const held = await readSketch(page);
  const name = `d${held.dimensions[0]!.number}`;
  const before = fingerprint(held);
  const refused = await run(page, "sketch.move.modify", { ids: [line.id], dx: "10 mm", dy: "0 mm" });
  expect(refused.ok).toBe(false);
  expect(refused.error!.message).toContain(name);
  expect(place(await readSketch(page), line.p1)).toEqual([-60, 30]);
  expect(fingerprint(await readSketch(page)), "nothing changed").toBe(before);
  expect(app.errors).toEqual([]);
});

// The flow of a script that first reads where the curves cut each other (sketch.curveCuts) and then cuts with exactly those places (sketch.trim.modify):
// two cuts on one line (the piece between them goes, the two outer pieces stay, each outer end lies on the curve that cuts it), and a circle cut by
// a line (the half that is named stays as an arc). Each is ONE undo step.
test("sketch.curveCuts then sketch.trim.modify with two cuts: the piece between them goes, both ends of the line lie on the cutting lines, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 40 }, end: { x: -30, y: 40 } });
  await command(page, "sketch.line.add", { start: { x: -75, y: 10 }, end: { x: -75, y: 70 } });
  await command(page, "sketch.line.add", { start: { x: -45, y: 10 }, end: { x: -45, y: 70 } });
  const first = await readSketch(page);
  const flat = lineBetween(first, [-90, 40], [-30, 40]);
  const left = lineBetween(first, [-75, 10], [-75, 70]);
  const right = lineBetween(first, [-45, 10], [-45, 70]);
  const before = fingerprint(first);

  const read = await run(page, "sketch.curveCuts", { curve: flat });
  expect(read.ok, JSON.stringify(read)).toBe(true);
  const entry = (read.result!["curves"] as CutEntry[])[0]!;
  // The cuts come sorted along the line: first the left one, then the right one.
  expect(entry.cuts.map((c) => c.with)).toEqual([left, right]);
  expect(entry.cuts[0]!.t).toBeCloseTo(0.25, 6);
  expect(entry.cuts[1]!.t).toBeCloseTo(0.75, 6);
  expect(fingerprint(await readSketch(page)), "reading changes nothing").toBe(before);

  // Both outer pieces stay, the middle one goes.
  const [a, b] = entry.cuts as [CutEntry["cuts"][number], CutEntry["cuts"][number]];
  const cutEnd = (c: CutEntry["cuts"][number]) => ({ at: "cut", t: c.t, boundary: c.with, ...(c.point ? { point: c.point } : {}) });
  const trimmed = await run(page, "sketch.trim.modify", { curve: flat, pieces: [{ from: { at: "start" }, to: cutEnd(a) }, { from: cutEnd(b), to: { at: "end" } }] });
  expect(trimmed.ok, JSON.stringify(trimmed)).toBe(true);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  const horizontal = after.lines.filter((l) => !l.construction && lineEnds(after, l.id).every(([, y]) => Math.abs(y - 40) < 1e-6));
  const ends = horizontal.map((l) => lineEnds(after, l.id).map(([x]) => x).sort((p, q) => p - q)).sort((p, q) => p[0]! - q[0]!);
  expect(ends, "two pieces of the line: start to the left cut, right cut to the end").toEqual([[-90, -75], [-45, -30]]);
  // The new ends lie on the lines that cut them.
  const onLine = (line: string) => after.constraints.some((c) => c.kind === "pointOnCurve" && c.refs.includes(line) && horizontal.some((h) => c.refs.some((r) => r === after.lines.find((l) => l.id === h.id)!.p1 || r === after.lines.find((l) => l.id === h.id)!.p2)));
  expect(onLine(left), "an end lies on the left line").toBe(true);
  expect(onLine(right), "an end lies on the right line").toBe(true);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("sketch.curveCuts then sketch.trim.modify on a circle cut by a line: the named half stays as an arc of the same radius, the other half goes, ONE undo step", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.circle.add", { center: { x: -60, y: 40 }, diameter: "40 mm" });
  await command(page, "sketch.line.add", { start: { x: -60, y: 5 }, end: { x: -60, y: 75 } });
  const first = await readSketch(page);
  const circle = first.circles[0]!.id;
  const before = fingerprint(first);

  const read = await run(page, "sketch.curveCuts", { curve: circle });
  expect(read.ok, JSON.stringify(read)).toBe(true);
  const entry = (read.result!["curves"] as CutEntry[])[0]!;
  expect(entry.cuts, "the line cuts the circle twice").toHaveLength(2);
  const [a, b] = entry.cuts as [CutEntry["cuts"][number], CutEntry["cuts"][number]];
  expect([a.x, b.x].map((x) => Math.round(x))).toEqual([-60, -60]);
  expect([a.y, b.y].map((y) => Math.round(y)).sort((p, q) => p - q)).toEqual([20, 60]);
  expect(a.t).toBeLessThan(b.t);
  const cutEnd = (c: CutEntry["cuts"][number]) => ({ at: "cut", t: c.t, boundary: c.with, ...(c.point ? { point: c.point } : {}) });

  // The piece from the first to the second cut (counter-clockwise along the circle) stays.
  const trimmed = await run(page, "sketch.trim.modify", { curve: circle, pieces: [{ from: cutEnd(a), to: cutEnd(b) }] });
  expect(trimmed.ok, JSON.stringify(trimmed)).toBe(true);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.circles, "the circle became an arc").toHaveLength(0);
  expect(after.arcs).toHaveLength(1);
  const arc = after.arcs[0]!;
  expect(arcRadius(after, arc.id)).toBeCloseTo(20, 5);
  const startEnd = [place(after, arc.start), place(after, arc.end)].map(([, y]) => Math.round(y)).sort((p, q) => p - q);
  expect(startEnd, "the arc ends are the two cuts").toEqual([20, 60]);
  // Its middle is on the side the cuts name: counter-clockwise from the first cut to the second.
  const angleA = Math.atan2(a.y - 40, a.x + 60);
  const sweep = (((Math.atan2(b.y - 40, b.x + 60) - angleA) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const middle = arcMiddle(after, arc.id);
  expect(middle[0]).toBeCloseTo(-60 + 20 * Math.cos(angleA + sweep / 2), 4);
  expect(middle[1]).toBeCloseTo(40 + 20 * Math.sin(angleA + sweep / 2), 4);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

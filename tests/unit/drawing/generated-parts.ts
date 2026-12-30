// Boards and blocks with cut-outs and holes right through, made by a seeded rule, with the facts, views and anchor answers the engine would give for them.
import type { DrawingAnchor, Vec3 } from "../../../app/src/document/types.ts";
import type { DrawingAnchorResult, DrawingFactEdge, DrawingFactsResult, DrawingLevel, DrawingOpening, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import type { FlatCurve } from "../../../app/src/drawing/curves.ts";
import { basisOf, toView, type ViewKind } from "../../../app/src/drawing/viewspace.ts";
import type { ShownBody, ViewLines } from "../../../app/src/drawing/types.ts";

export interface Cut {
  readonly form: "rectangle" | "circle";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly radius: number;
}

export interface Board {
  readonly size: Vec3;
  readonly cuts: readonly Cut[];
}

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** `count` openings in their own cells of a grid, so that they neither touch each other nor the edge. */
export function board(size: Vec3, count: number, seed: number): Board {
  const next = random(seed);
  const columns = Math.min(4, Math.max(1, count));
  const rows = Math.max(1, Math.ceil(count / columns));
  const cell = { x: size.x / columns, y: size.y / rows };
  const cuts: Cut[] = [];
  for (let i = 0; i < count; i++) {
    const circle = next() < 0.4;
    const whole = (from: number, to: number) => Math.max(2, Math.round(from + next() * (to - from)));
    let width = whole(cell.x * 0.2, cell.x * 0.7), depth = whole(cell.y * 0.2, cell.y * 0.7);
    if (circle) width = depth = Math.min(width, depth);
    const x = Math.round((i % columns) * cell.x + cell.x * 0.1 + next() * (cell.x * 0.8 - width));
    const y = Math.round(Math.floor(i / columns) * cell.y + cell.y * 0.1 + next() * (cell.y * 0.8 - depth));
    const radius = circle ? width / 2 : next() < 0.5 ? 0 : Math.max(1, Math.round(Math.min(width, depth) * 0.05));
    cuts.push({ form: circle ? "circle" : "rectangle", x, y, width, depth, radius });
  }
  return { size, cuts };
}

const line = (start: Vec3, end: Vec3): DrawingShape => ({ kind: "line", start, end });
const point = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export interface Part {
  readonly board: Board;
  readonly facts: DrawingFactsResult;
  readonly bodies: readonly ShownBody[];
  readonly answer: (anchor: DrawingAnchor) => DrawingAnchorResult;
  readonly view: (kind: ViewKind) => ViewLines;
}

export function partOf(shape: Board): Part {
  const { x: w, y: d, z: h } = shape.size;
  const shapes = new Map<string, DrawingShape>();
  const edge = (name: string, s: DrawingShape): DrawingFactEdge => {
    shapes.set(name, s);
    return { edge: name, shape: s };
  };
  const rectangle = (name: string, x0: number, y0: number, x1: number, y1: number, z: number) => [
    edge(`${name}:front:${z}`, line(point(x0, y0, z), point(x1, y0, z))),
    edge(`${name}:right:${z}`, line(point(x1, y0, z), point(x1, y1, z))),
    edge(`${name}:back:${z}`, line(point(x1, y1, z), point(x0, y1, z))),
    edge(`${name}:left:${z}`, line(point(x0, y1, z), point(x0, y0, z))),
  ];
  const rim = { bottom: rectangle("rim", 0, 0, w, d, 0), top: rectangle("rim", 0, 0, w, d, h) };
  const upright = [[0, 0], [w, 0], [w, d], [0, d]].map(([x, y], i) => edge(`upright:${i}`, line(point(x!, y!, 0), point(x!, y!, h))));
  const side = (name: "front" | "back" | "left" | "right"): DrawingFactEdge[] => [
    ...rim.bottom.filter((e) => e.edge.includes(name)),
    ...rim.top.filter((e) => e.edge.includes(name)),
    ...upright.filter((e) => {
      const s = e.shape as { start: Vec3 };
      return name === "front" ? s.start.y === 0 : name === "back" ? s.start.y === d : name === "left" ? s.start.x === 0 : s.start.x === w;
    }),
  ];
  const levels: DrawingLevel[] = [
    { axis: "x", at: 0, faces: ["left"], edges: side("left") },
    { axis: "x", at: w, faces: ["right"], edges: side("right") },
    { axis: "y", at: 0, faces: ["front"], edges: side("front") },
    { axis: "y", at: d, faces: ["back"], edges: side("back") },
    { axis: "z", at: 0, faces: ["bottom"], edges: rim.bottom },
    { axis: "z", at: h, faces: ["top"], edges: rim.top },
  ];
  const openings: DrawingOpening[] = [];
  shape.cuts.forEach((cut, i) => {
    const x1 = cut.x + cut.width, y1 = cut.y + cut.depth, r = cut.radius;
    for (const [face, z, looks] of [["top", h, "high"], ["bottom", 0, "low"]] as const) {
      let edges: DrawingFactEdge[];
      if (cut.form === "circle") {
        const center = point(cut.x + r, cut.y + r, z);
        edges = [edge(`hole${i}:${z}`, { kind: "circle", center, axis: point(0, 0, 1), radius: r })];
      } else {
        edges = [
          edge(`cut${i}:front:${z}`, line(point(cut.x + r, cut.y, z), point(x1 - r, cut.y, z))),
          edge(`cut${i}:right:${z}`, line(point(x1, cut.y + r, z), point(x1, y1 - r, z))),
          edge(`cut${i}:back:${z}`, line(point(x1 - r, y1, z), point(cut.x + r, y1, z))),
          edge(`cut${i}:left:${z}`, line(point(cut.x, y1 - r, z), point(cut.x, cut.y + r, z))),
        ];
        if (r > 0)
          for (const [n, cx, cy, sx, sy] of [[0, x1 - r, y1 - r, 1, 1], [1, cut.x + r, y1 - r, -1, 1], [2, cut.x + r, cut.y + r, -1, -1], [3, x1 - r, cut.y + r, 1, -1]] as const)
          {
            // Counter-clockwise from above, as an arc of a view runs.
            const across = point(cx + sx * r, cy, z), up = point(cx, cy + sy * r, z);
            const [start, end] = sx * sy > 0 ? [across, up] : [up, across];
            edges.push(edge(`cut${i}:corner${n}:${z}`, { kind: "circle", center: point(cx, cy, z), axis: point(0, 0, 1), radius: r, start, end }));
          }
      }
      openings.push({ face, axis: "z", looks, form: cut.form, min: point(cut.x, cut.y, z), max: point(x1, y1, z), ...(r ? { radius: r } : {}), edges });
    }
  });
  const facts: DrawingFactsResult = {
    type: "drawingFactsResult", replyTo: 1, body: "b1", meshKey: "m", revision: 1,
    min: point(0, 0, 0), max: point(w, d, h), faceCount: 6 + 8 * shape.cuts.length,
    levels, openings, rounds: [], corners: [], unexplained: [], complete: true, timeMs: 0,
  };
  const answer = (anchor: DrawingAnchor): DrawingAnchorResult => {
    if (anchor.kind === "edge") {
      const s = shapes.get(anchor.edge);
      return s ? { state: "ok", shape: s } : { state: "lost" };
    }
    if (anchor.kind === "extent") return { state: "ok", shape: { kind: "range", low: 0, high: shape.size[anchor.axis] } };
    if (anchor.kind === "face") {
      const level = levels.find((l) => l.faces.includes(anchor.face));
      return level ? { state: "ok", shape: { kind: "plane", at: { ...point(0, 0, 0), [level.axis]: level.at }, normal: { ...point(0, 0, 0), [level.axis]: 1 } } } : { state: "lost" };
    }
    return { state: "lost" };
  };
  const view = (kind: ViewKind): ViewLines => {
    const basis = basisOf(kind);
    const lines = [...shapes].flatMap(([name, s]) => {
      if (s.kind !== "line" && s.kind !== "circle") return [];
      let curve: FlatCurve;
      if (s.kind === "line") {
        const a = toView(basis, s.start), b = toView(basis, s.end);
        if (Math.hypot(a.u - b.u, a.v - b.v) < 1e-9) return [];
        curve = { kind: "line", start: { x: a.u, y: a.v }, end: { x: b.u, y: b.v } };
      } else {
        if (kind !== "top") return [];
        const c = toView(basis, s.center);
        curve = s.start && s.end
          ? { kind: "arc", center: { x: c.u, y: c.v }, radius: s.radius, start: { x: s.start.x, y: s.start.y }, end: { x: s.end.x, y: s.end.y } }
          : { kind: "circle", center: { x: c.u, y: c.v }, radius: s.radius };
      }
      return [{ curve, class: "sharp" as const, visible: kind === "top" ? name.endsWith(`:${h}`) : name.startsWith("rim") || name.startsWith("upright"), entry: 0, name }];
    });
    const corners = [0, w].flatMap((x) => [0, d].flatMap((y) => [0, h].map((z) => toView(basis, point(x, y, z)))));
    const us = corners.map((c) => c.u), vs = corners.map((c) => c.v);
    return { trust: "exact", doubts: [], leftOut: [], box: { minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) }, lines };
  };
  return { board: shape, facts, bodies: [{ body: "b1", path: [], name: "Platte" }], answer, view };
}

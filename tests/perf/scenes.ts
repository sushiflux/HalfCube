// The assemblies the load measurements run on. Every part is built the way a part is drawn by hand: a dimensioned rectangle pulled up to a plate, four
// drilled holes, a round boss with a bore, the upright edges of the plate rounded and the rim of the boss chamfered (10 steps with 4 solved sketches).
// "A" is 60 parts that all differ in their sizes, "B" 10 such parts at 60 places, "C" a large project file of your own (HALFCUBE_LOAD_FILE).
import { createEmptyDocument } from "../../app/src/document/index.ts";
import { withCurrentFormat } from "../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../app/src/document/types.ts";
import { projectEntry } from "../e2e/support/project-file.ts";

export type CaseName = "a" | "b" | "c";

/** The project file of case "c"; undefined when none is named. */
export const LARGE_FILE = process.env.HALFCUBE_LOAD_FILE;

const PARTS = { a: { parts: 60, places: 60 }, b: { parts: 10, places: 60 } } as const;

const mm = (value: number) => ({ value, unit: "mm" as const });

type Entry = Record<string, unknown>;

/** The 10 steps of part `n` (0-based) with ids of their own. */
function partSteps(n: number): { steps: Entry[]; body: string; component: string; heightStep: string } {
  const component = `h${n + 1}`;
  const body = `b${n + 1}`;
  const id = (k: number) => `f${n * 10 + k}`;
  const width = 60 + (n % 7) * 6 + Math.floor(n / 7);
  const depth = 40 + (n % 5) * 5;
  const height = 12 + (n % 4) * 3;
  const hole = 4 + (n % 3);
  const boss = Math.round(Math.min(width, depth) * 0.45);
  const bossHeight = 8 + (n % 3) * 2;
  const round = 3 + (n % 3) * 0.5;

  const sketch = (step: string, points: Entry[], lines: Entry[], circles: Entry[], constraints: Entry[]): Entry => ({
    id: step,
    type: "sketch",
    name: `Sketch ${step}`,
    component,
    visible: false,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: { points, lines, circles, constraints, steps: [] },
  });
  const extrude = (step: string, from: string, regions: string[], distance: number, more: Entry): Entry => ({
    id: step,
    type: "extrude",
    name: `Extrude ${step}`,
    component,
    profile: { sketch: from, region: regions[0]! },
    ...(regions.length > 1 ? { regions: regions.slice(1) } : {}),
    extent: "oneSide",
    distance: mm(distance),
    body,
    ...more,
  });
  const circlesAt = (step: string, centres: [number, number][], diameter: number): Entry => {
    const points = centres.map(([x, y], i) => ({ id: `${step}p${i + 1}`, x, y }));
    const circles = centres.map((_, i) => ({ id: `${step}c${i + 1}`, center: `${step}p${i + 1}`, radius: diameter / 2, construction: false }));
    const constraints = centres.flatMap((_, i) => [
      { id: `${step}k${i * 2 + 1}`, kind: "fix", refs: [`${step}p${i + 1}`] },
      { id: `${step}k${i * 2 + 2}`, kind: "diameter", refs: [`${step}c${i + 1}`], value: mm(diameter), driving: true, label: { x: 1, y: 1 } },
    ]);
    return sketch(step, points, [], circles, constraints);
  };

  const s = id(1);
  const corners: [number, number][] = [[0, 0], [width, 0], [width, depth], [0, depth]];
  const outline = sketch(
    id(1),
    corners.map(([x, y], i) => ({ id: `${s}p${i + 1}`, x, y })),
    corners.map((_, i) => ({ id: `${s}l${i + 1}`, p1: `${s}p${i + 1}`, p2: `${s}p${((i + 1) % 4) + 1}`, construction: false })),
    [],
    [
      { id: `${s}k1`, kind: "horizontal", refs: [`${s}l1`] },
      { id: `${s}k2`, kind: "vertical", refs: [`${s}l2`] },
      { id: `${s}k3`, kind: "horizontal", refs: [`${s}l3`] },
      { id: `${s}k4`, kind: "vertical", refs: [`${s}l4`] },
      { id: `${s}k5`, kind: "fix", refs: [`${s}p1`] },
      { id: `${s}k6`, kind: "distance", refs: [`${s}l1`], value: mm(width), driving: true, label: { x: 0, y: 1 } },
      { id: `${s}k7`, kind: "distance", refs: [`${s}l2`], value: mm(depth), driving: true, label: { x: 0, y: 1 } },
    ],
  );
  const inset = 8;
  const middle: [number, number] = [width / 2, depth / 2];
  const through = 4 * (height + bossHeight);
  const steps: Entry[] = [
    outline,
    extrude(id(2), id(1), [[1, 2, 3, 4].map((l) => `${s}l${l}`).join(",")], height, { operation: "newBody" }),
    circlesAt(id(3), [[inset, inset], [width - inset, inset], [width - inset, depth - inset], [inset, depth - inset]], hole),
    extrude(id(4), id(3), [1, 2, 3, 4].map((c) => `${id(3)}c${c}`), through, { extent: "symmetric", operation: "cut" }),
    circlesAt(id(5), [middle], boss),
    extrude(id(6), id(5), [`${id(5)}c1`], bossHeight, { startOffset: mm(height), operation: "join" }),
    circlesAt(id(7), [middle], Math.round(boss * 0.5)),
    extrude(id(8), id(7), [`${id(7)}c1`], through, { extent: "symmetric", operation: "cut" }),
    {
      id: id(9),
      type: "fillet",
      name: `Fillet ${id(9)}`,
      component,
      sets: [{ edges: [1, 2, 3, 4].map((p) => ({ body, edge: `${id(2)}:lateral:${s}p${p}` })), radius: mm(round) }],
    },
    { id: id(10), type: "chamfer", name: `Chamfer ${id(10)}`, component, sets: [{ edges: [{ body, edge: `${id(6)}:end:${id(5)}c1` }], kind: "equal", distance: mm(1) }] },
  ];
  return { steps, body, component, heightStep: id(2) };
}

export interface Assembly {
  document: HalfCubeDocument;
  bodies: number;
  /** Bodies the view draws: one per place of a part. */
  places: number;
  /** The extrude step whose distance the measurement changes, and the path of an occurrence that is moved. */
  changeStep: string;
  movedPath: string | null;
}

function generated(kind: "a" | "b"): Assembly {
  const { parts, places } = PARTS[kind];
  const made = Array.from({ length: parts }, (_, n) => partSteps(n));
  const empty = createEmptyDocument({ rootName: "Assembly" });
  const columns = 10;
  const document = withCurrentFormat({
    ...empty,
    nextId: parts * 10 + places + 100,
    timeline: made.flatMap((p) => p.steps) as unknown as HalfCubeDocument["timeline"],
    components: [
      ...empty.components,
      ...made.map((p, n) => ({ id: p.component, name: `Part ${n + 1}`, color: n % 10, bodies: [{ id: p.body, name: `Body ${n + 1}`, createdBy: p.heightStep, visible: true }] })),
    ],
    occurrences: Array.from({ length: places }, (_, k) => ({
      id: `i${k + 1}`,
      component: made[k % parts]!.component,
      in: "root",
      place: { move: { x: (k % columns) * 130, y: Math.floor(k / columns) * 100, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } },
    })),
  });
  return { document, bodies: parts, places, changeStep: made[Math.floor(parts / 2)]!.heightStep, movedPath: "i27" };
}

/** The extrude step of the large file that is changed; default is the middle one of the extrusions that make a body. */
const LARGE_CHANGE_STEP = process.env.HALFCUBE_LOAD_STEP;

export function assembly(kind: CaseName): Assembly {
  if (kind !== "c") return generated(kind);
  if (!LARGE_FILE) throw new Error('Case "c" needs a project file: set HALFCUBE_LOAD_FILE.');
  const document = JSON.parse(projectEntry(LARGE_FILE, "history.json")) as HalfCubeDocument;
  const bodies = document.components.reduce((sum, c) => sum + c.bodies.length, 0);
  const extrudes = document.timeline.filter((f) => f.type === "extrude" && f.extent === "oneSide" && f.operation === "newBody" && !f.suppressed);
  const change = LARGE_CHANGE_STEP ?? extrudes[Math.floor(extrudes.length / 2)]!.id;
  return { document, bodies, places: bodies, changeStep: change, movedPath: null };
}

/** The document with the distance of one extrusion longer by `by` millimetres (away from zero). */
export function withLongerExtrusion(document: HalfCubeDocument, step: string, by: number): HalfCubeDocument {
  return {
    ...document,
    timeline: document.timeline.map((f) => (f.id === step && f.type === "extrude" ? { ...f, distance: { value: f.distance.value + Math.sign(f.distance.value) * by, unit: "mm" as const } } : f)),
  };
}

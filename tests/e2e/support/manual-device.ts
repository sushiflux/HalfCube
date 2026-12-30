// The made-up demo devices of the manual's figures (names in the language of the manual): a small 3D printer whose print head holds two components, used
// by manual-screenshots-components and manual-screenshots-exchange, a wall shelf with a bracket at three places, used by manual-screenshots-parts, and a bedside
// cabinet with a door and a drawer, used by manual-screenshots-joints and the tests of connections.
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { boxOn, documentWith } from "./inspect.ts";
import type { Lang } from "./manual-shots.ts";

export type Names = Record<Lang, string>;

/** id, names, parent, colour number (the top component is always grey). */
export const COMPONENTS: readonly [id: string, name: Names, parent: string | null, color: number | null][] = [
  ["root", { de: "3D-Drucker", en: "3D printer" }, null, null],
  ["c1", { de: "Gehäuse", en: "Housing" }, "root", 0],
  ["c2", { de: "Rahmen", en: "Frame" }, "root", 4],
  ["c3", { de: "Druckbett", en: "Print bed" }, "root", 6],
  ["c4", { de: "Druckkopf", en: "Print head" }, "root", 8],
  ["c5", { de: "Düse", en: "Nozzle" }, "c4", 10],
  ["c6", { de: "Lüfter", en: "Fan" }, "c4", 9],
];

/**
 * A small open-frame 3D printer: a housing with rounded corners and a power supply at the back, two uprights, a bed on its carriage, and a print head with
 * two guide rods, a carriage, a hot end with its nozzle and a fan. Nine bodies in six components, each body made of an outline drawn in the XY plane and
 * pulled up from a height (x to the right, y to the back, z up; the front is at -y).
 */
export function printer(lang: Lang): HalfCubeDocument {
  const n = (de: string, en: string): string => (lang === "de" ? de : en);
  const steps: Record<string, unknown>[] = [];
  let next = 1;
  // One body or one more piece of it: a sketch in the XY plane and its extrusion from `from` up to `to`.
  const piece = (component: string, name: string, sketch: Record<string, unknown>, region: string, from: number, to: number, body: string, join: boolean): void => {
    const s = `f${next++}`;
    steps.push({ id: s, type: "sketch", name: `${name} ${n("Skizze", "sketch")}`, component, visible: false, plane: onPlane("xy"), sketch });
    steps.push({
      id: `f${next++}`, type: "extrude", name, component, profile: { sketch: s, region }, extent: "oneSide", distance: q(to - from),
      ...(from !== 0 ? { startOffset: q(from) } : {}), operation: join ? "join" : "newBody", body,
    });
  };
  const block = (component: string, name: string, p: string, x: Pt, y: Pt, z: Pt, body: string, join = false): void => {
    const o = outline(p, [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]]);
    piece(component, name, o.sketch, o.region, z[0], z[1], body, join);
  };
  const rounded = (component: string, name: string, p: string, x: Pt, y: Pt, r: number, z: Pt, body: string, join = false): void =>
    piece(component, name, roundedRect(p, x, y, r), `${p}l1,${p}l2,${p}l3,${p}l4,${p}r1,${p}r2,${p}r3,${p}r4`, z[0], z[1], body, join);
  const round = (component: string, name: string, p: string, at: Pt, diameter: number, z: Pt, body: string, join = false): void =>
    piece(
      component, name,
      { points: [{ id: `${p}m`, x: at[0], y: at[1] }], lines: [], circles: [{ id: `${p}c`, center: `${p}m`, radius: diameter / 2, construction: false }], constraints: [] },
      `${p}c`, z[0], z[1], body, join,
    );

  rounded("c1", n("Bodenplatte", "Base plate"), "ba", [-130, 130], [-125, 105], 16, [0, 42], "b1");
  block("c1", n("Netzteil", "Power supply"), "ps", [-95, 95], [62, 102], [42, 92], "b2");
  block("c2", n("Pfosten links", "Left post"), "pl", [-122, -102], [30, 50], [42, 330], "b3");
  block("c2", n("Pfosten rechts", "Right post"), "pr", [102, 122], [30, 50], [42, 330], "b4");
  block("c3", n("Bett", "Bed"), "bc", [-60, 60], [-90, 50], [42, 56], "b5");
  rounded("c3", n("Bett", "Bed"), "bp", [-95, 95], [-112, 70], 6, [56, 62], "b5", true);
  // Two guide rods held by an X end at each post.
  block("c4", n("Schiene", "Rail"), "ru", [-102, 102], [35, 45], [212, 222], "b7");
  block("c4", n("X-Ende links", "Left X end"), "el", [-102, -88], [30, 50], [166, 228], "b7", true);
  block("c4", n("X-Ende rechts", "Right X end"), "er", [88, 102], [30, 50], [166, 228], "b7", true);
  block("c4", n("Schiene", "Rail"), "rl", [-88, 88], [35, 45], [174, 184], "b7", true);
  block("c4", n("Schlitten", "Carriage"), "ca", [-28, 28], [20, 34], [160, 236], "b6");
  round("c5", n("Kühlkörper", "Heat sink"), "hs", [0, 8], 22, [146, 206], "b8");
  block("c5", n("Heizblock", "Heater block"), "hb", [-12, 14], [-2, 18], [130, 146], "b8", true);
  round("c5", n("Düse", "Nozzle"), "nz", [0, 8], 7, [120, 130], "b8", true);
  block("c6", n("Lüfter", "Fan"), "fa", [-22, 22], [-15, -3], [154, 198], "b9");

  const bodies: [string, string, string][] = [
    ["b1", "c1", n("Bodenplatte", "Base plate")], ["b2", "c1", n("Netzteil", "Power supply")],
    ["b3", "c2", n("Pfosten links", "Left post")], ["b4", "c2", n("Pfosten rechts", "Right post")],
    ["b5", "c3", n("Bett", "Bed")], ["b6", "c4", n("Schlitten", "Carriage")], ["b7", "c4", n("Schiene", "Rail")],
    ["b8", "c5", n("Düse", "Nozzle")], ["b9", "c6", n("Lüfterrahmen", "Fan frame")],
  ];
  // The step that makes a body: the first extrusion with its id that makes a new body.
  const makes = (body: string): string => (steps.find((f) => f["body"] === body && f["operation"] === "newBody")!["id"] as string);
  const doc = documentWith([], []);
  return {
    ...doc,
    timeline: steps as unknown as HalfCubeDocument["timeline"],
    components: COMPONENTS.map(([id, name, parent, color]) => ({
      ...doc.components[0]!,
      id,
      name: name[lang],
      ...(parent !== null && parent !== "root" ? { parent } : {}),
      ...(color !== null ? { color } : {}),
      bodies: bodies.filter(([, c]) => c === id).map(([body, , bodyName]) => ({ id: body, name: bodyName, createdBy: makes(body), visible: true })),
    })) as HalfCubeDocument["components"],
  };
}

type Pt = [number, number];

/** A closed outline of straight lines in sketch coordinates, as the sketch of a step; its region key is the ids of its lines. */
function outline(p: string, corners: readonly Pt[]): { sketch: Record<string, unknown>; region: string } {
  const id = (k: string, n: number) => `${p}${k}${String(n).padStart(2, "0")}`;
  const points = corners.map(([x, y], i) => ({ id: id("p", i + 1), x, y }));
  const lines = corners.map((_, i) => ({ id: id("l", i + 1), p1: id("p", i + 1), p2: id("p", ((i + 1) % corners.length) + 1), construction: false }));
  return { sketch: { points, lines, circles: [], constraints: [] }, region: lines.map((l) => l.id).join(",") };
}

/** A board outline in the XY plane, square at the back (y = 0) and with rounded front corners of radius `r`; width along x, depth towards -y. */
function roundedFront(p: string, width: number, depth: number, r: number): Record<string, unknown> {
  const w = width / 2;
  const pts: [string, number, number][] = [
    ["a", w, 0], ["b", -w, 0], ["c", -w, -depth + r], ["d", -w + r, -depth], ["e", w - r, -depth], ["f", w, -depth + r], ["m", -w + r, -depth + r], ["n", w - r, -depth + r],
  ];
  const line = (id: string, a: string, b: string) => ({ id: `${p}${id}`, p1: `${p}${a}`, p2: `${p}${b}`, construction: false });
  return {
    points: pts.map(([id, x, y]) => ({ id: `${p}${id}`, x, y })),
    lines: [line("l1", "a", "b"), line("l2", "b", "c"), line("l3", "d", "e"), line("l4", "f", "a")],
    // Counter-clockwise seen from above: the left front corner from the side to the front edge, the right one from the front edge to the side.
    arcs: [
      { id: `${p}r1`, center: `${p}m`, start: `${p}c`, end: `${p}d`, construction: false },
      { id: `${p}r2`, center: `${p}n`, start: `${p}e`, end: `${p}f`, construction: false },
    ],
    circles: [],
    constraints: [],
  };
}

/** A rectangle in the XY plane from x[0] to x[1] and y[0] to y[1] with all four corners rounded by `r`; its region key is the ids of its lines and arcs. */
function roundedRect(p: string, x: Pt, y: Pt, r: number): Record<string, unknown> {
  const [x0, x1] = x;
  const [y0, y1] = y;
  const pts: [string, number, number][] = [
    ["a", x0 + r, y0], ["b", x1 - r, y0], ["c", x1, y0 + r], ["d", x1, y1 - r], ["e", x1 - r, y1], ["f", x0 + r, y1], ["g", x0, y1 - r], ["h", x0, y0 + r],
    ["m1", x1 - r, y0 + r], ["m2", x1 - r, y1 - r], ["m3", x0 + r, y1 - r], ["m4", x0 + r, y0 + r],
  ];
  const line = (id: string, a: string, b: string) => ({ id: `${p}${id}`, p1: `${p}${a}`, p2: `${p}${b}`, construction: false });
  // Each corner counter-clockwise seen from above, from the end of one edge to the start of the next.
  const arc = (id: string, m: string, a: string, b: string) => ({ id: `${p}${id}`, center: `${p}${m}`, start: `${p}${a}`, end: `${p}${b}`, construction: false });
  return {
    points: pts.map(([id, px, py]) => ({ id: `${p}${id}`, x: px, y: py })),
    lines: [line("l1", "a", "b"), line("l2", "c", "d"), line("l3", "e", "f"), line("l4", "g", "h")],
    arcs: [arc("r1", "m1", "b", "c"), arc("r2", "m2", "d", "e"), arc("r3", "m3", "f", "g"), arc("r4", "m4", "h", "a")],
    circles: [],
    constraints: [],
  };
}

const q = (value: number) => ({ value, unit: "mm" as const });
const onPlane = (planeId: "xy" | "xz" | "yz") => ({ kind: "originPlane" as const, plane: planeId });

/**
 * A small wall shelf for the figures of parts that are inserted several times: a back panel, an L-shaped bracket with a rib at three places on it, and a
 * shelf board with rounded front corners on the brackets, with two wooden pegs that a step of their own joins to the board, so the two are built together.
 * Bracket profile in the YZ plane (y towards the wall, z up), 24 mm wide; the board lies on the arms at 110 mm.
 */
export function shelf(lang: Lang): HalfCubeDocument {
  const n = (de: string, en: string): string => (lang === "de" ? de : en);
  const angle = outline("wa", [[0, 30], [0, 110], [-85, 110], [-85, 105], [-5, 105], [-5, 30]]);
  const rib = outline("wr", [[-5, 45], [-5, 105], [-65, 105]]);
  const steps: Record<string, unknown>[] = [
    { id: "f1", type: "sketch", name: n("Winkelprofil", "Angle profile"), component: "h1", visible: false, plane: onPlane("yz"), sketch: angle.sketch },
    { id: "f2", type: "extrude", name: n("Winkel", "Angle"), component: "h1", profile: { sketch: "f1", region: angle.region }, extent: "symmetric", distance: q(24), operation: "newBody", body: "b1" },
    { id: "f3", type: "sketch", name: n("Rippenprofil", "Rib profile"), component: "h1", visible: false, plane: onPlane("yz"), sketch: rib.sketch },
    { id: "f4", type: "extrude", name: n("Rippe", "Rib"), component: "h1", profile: { sketch: "f3", region: rib.region }, extent: "symmetric", distance: q(5), operation: "join", body: "b1" },
    { id: "f5", type: "sketch", name: n("Brettumriss", "Board outline"), component: "h2", visible: false, plane: onPlane("xy"), sketch: roundedFront("bo", 300, 95, 12) },
    { id: "f6", type: "extrude", name: n("Brett", "Board"), component: "h2", profile: { sketch: "f5", region: "bol1,bol2,bol3,bol4,bor1,bor2" }, extent: "oneSide", distance: q(18), startOffset: q(110), operation: "newBody", body: "b2" },
    {
      id: "f7", type: "sketch", name: n("Zapfenkreise", "Peg circles"), component: "h3", visible: false, plane: onPlane("xy"),
      sketch: { points: [{ id: "zp1", x: -132, y: -78 }, { id: "zp2", x: 132, y: -78 }], lines: [], circles: [{ id: "zc1", center: "zp1", radius: 4, construction: false }, { id: "zc2", center: "zp2", radius: 4, construction: false }], constraints: [] },
    },
    { id: "f8", type: "extrude", name: n("Zapfen", "Peg"), component: "h3", profile: { sketch: "f7", region: "zc1" }, regions: ["zc2"], extent: "oneSide", distance: q(14), startOffset: q(128), operation: "join", body: "b2" },
  ];
  const doc = documentWith([...steps, boxOn("f9", n("Rückwand", "Back panel"), [0, 6], [340, 12, 150], { body: "b4" })], [{ id: "b4", name: n("Rückwand", "Back panel"), createdBy: "f9" }]);
  const at = (id: string, x: number) => ({ id, component: "h1", in: "root", place: { move: { x, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } });
  return withCurrentFormat({
    ...doc,
    components: [
      { ...doc.components[0]!, name: n("Wandregal", "Wall shelf") },
      { id: "h1", name: n("Halter", "Bracket"), color: 0, bodies: [{ id: "b1", name: n("Winkel", "Angle"), visible: true, createdBy: "f2" }] },
      { id: "h2", name: n("Regalbrett", "Shelf board"), color: 4, bodies: [{ id: "b2", name: n("Brett", "Board"), visible: true, createdBy: "f6" }] },
      { id: "h3", name: n("Stift", "Pin"), color: 8, bodies: [] },
    ],
    occurrences: [at("i1", -110), at("i2", 0), at("i3", 110)],
  });
}

/** Where the door and the drawer of the bedside cabinet lie before they are connected: the door beside the cabinet, the drawer already in its opening. */
export const NIGHTSTAND_DOOR_AWAY = { x: 620, y: -260, z: 0 };
/** The boards and handles of the bedside cabinet: 7 in the carcass, 2 in the door, 6 in the drawer. */
export const NIGHTSTAND_BODIES = 15;

/**
 * A bedside cabinet for the connections and the exploded view, built board by board as a joiner would: the carcass (held in place) has a plinth, two sides, a
 * bottom, a back, a shelf and a top, the door for the lower opening a leaf and a handle, the drawer for the upper one a front, two sides, a back, a bottom and a
 * handle. Bottom and shelf sit in grooves of the sides, 6 mm deep, so the front edge of a side is divided into pieces at each opening. The door hangs on the
 * right (its hinge edge is the right back edge, the handle on the left), so that a turn by a positive angle about the upward hinge axis opens it to the front.
 * The door is built where it belongs and put beside the cabinet; the drawer already sits in its opening. The carcass is white, door and drawer are beech. Every
 * board is an outline in the XY plane pulled up from a height, so its upright edges point up (x to the right, y to the back, z up; the front is at -y).
 */
export function nightstand(lang: Lang): HalfCubeDocument {
  const n = (de: string, en: string): string => (lang === "de" ? de : en);
  const steps: Record<string, unknown>[] = [];
  let next = 1;
  const bodies: { id: string; component: string; name: string; createdBy: string }[] = [];
  const board = (component: string, name: string, p: string, x: Pt, y: Pt, z: Pt): void => {
    const o = outline(p, [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]]);
    const s = `f${next++}`;
    steps.push({ id: s, type: "sketch", name: `${name} ${n("Skizze", "sketch")}`, component, visible: false, plane: onPlane("xy"), sketch: o.sketch });
    bodies.push({ id: `b${bodies.length + 1}`, component, name, createdBy: `f${next}` });
    steps.push({
      id: `f${next++}`, type: "extrude", name, component, profile: { sketch: s, region: o.region }, extent: "oneSide", distance: q(z[1] - z[0]),
      ...(z[0] !== 0 ? { startOffset: q(z[0]) } : {}), operation: "newBody", body: bodies.at(-1)!.id,
    });
  };
  /** The grooves of the last board in the sides of the carcass: its own outline, cut out of both. */
  const groove = (name: string, sides: readonly [string, string]): void => {
    const last = steps.at(-1)!;
    steps.push({ ...last, id: `f${next++}`, name, operation: "cut", body: sides[0], moreTargets: [sides[1]] });
  };
  board("n1", n("Sockel", "Plinth"), "so", [-200, 200], [-170, 170], [0, 60]);
  board("n1", n("Seite links", "Left side"), "sl", [-225, -207], [-190, 190], [60, 578]);
  board("n1", n("Seite rechts", "Right side"), "sr", [207, 225], [-190, 190], [60, 578]);
  board("n1", n("Boden", "Bottom"), "bo", [-213, 213], [-190, 190], [60, 78]);
  groove(n("Nuten für den Boden", "Grooves for the bottom"), ["b2", "b3"]);
  board("n1", n("Rückwand", "Back"), "rw", [-207, 207], [178, 190], [78, 560]);
  board("n1", n("Fachboden", "Shelf"), "fb", [-213, 213], [-190, 178], [400, 418]);
  groove(n("Nuten für den Fachboden", "Grooves for the shelf"), ["b2", "b3"]);
  board("n1", n("Deckplatte", "Top"), "dp", [-230, 230], [-196, 194], [578, 596]);
  board("n2", n("Türblatt", "Door leaf"), "tb", [-206, 206], [-208, -190], [79, 397]);
  board("n2", n("Türgriff", "Door handle"), "tg", [-176, -160], [-226, -208], [190, 290]);
  board("n3", n("Schubkastenfront", "Drawer front"), "sf", [-206, 206], [-208, -190], [419, 577]);
  board("n3", n("Schubkastenseite links", "Left drawer side"), "kl", [-195, -183], [-190, 165], [428, 540]);
  board("n3", n("Schubkastenseite rechts", "Right drawer side"), "kr", [183, 195], [-190, 165], [428, 540]);
  board("n3", n("Schubkastenrückwand", "Drawer back"), "kh", [-183, 183], [153, 165], [428, 540]);
  board("n3", n("Schubkastenboden", "Drawer bottom"), "kb", [-183, 183], [-190, 153], [440, 446]);
  board("n3", n("Schubkastengriff", "Drawer handle"), "sg", [-60, 60], [-226, -208], [490, 506]);
  const bodiesOf = (component: string, appearance: string) =>
    bodies.filter((b) => b.component === component).map(({ id, name, createdBy }) => ({ id, name, visible: true, createdBy, appearance }));
  const doc = documentWith([], []);
  const at = (id: string, component: string, move: { x: number; y: number; z: number }, fixed = false) => ({
    id, component, in: "root", place: { move, turn: { x: 0, y: 0, z: 0, w: 1 } }, ...(fixed ? { fixed: true as const } : {}),
  });
  return withCurrentFormat({
    ...doc,
    timeline: steps as unknown as HalfCubeDocument["timeline"],
    components: [
      { ...doc.components[0]!, name: n("Nachttisch", "Bedside cabinet") },
      { id: "n1", name: n("Korpus", "Carcass"), color: 0, bodies: bodiesOf("n1", "y1") },
      { id: "n2", name: n("Tür", "Door"), color: 4, bodies: bodiesOf("n2", "y2") },
      { id: "n3", name: n("Schublade", "Drawer"), color: 8, bodies: bodiesOf("n3", "y2") },
    ] as HalfCubeDocument["components"],
    appearances: [
      { id: "y1", name: n("Kunststoff weiß", "Plastic white"), baseColor: "#e8e8e4", metalness: 0, roughness: 0.5, source: "library", libraryId: "plasticwhite" },
      { id: "y2", name: n("Holz Buche", "Wood beech"), baseColor: "#c8a272", metalness: 0, roughness: 0.7, source: "library", libraryId: "beech" },
    ],
    occurrences: [at("k1", "n1", { x: 0, y: 0, z: 0 }, true), at("t1", "n2", NIGHTSTAND_DOOR_AWAY), at("s1", "n3", { x: 0, y: 0, z: 0 })],
  });
}

/**
 * A visitor chair for the figures about surfaces: two steel side frames (runner, legs, rail), a seat board and a back board, and a cushion on each. The bodies are
 * numbered in this order: b1 to b8 the frames, b9 the seat board, b10 the back board, b11 the seat cushion, b12 the back cushion. x to the right, y to the back.
 */
export function visitorChair(lang: Lang): HalfCubeDocument {
  const n = (de: string, en: string): string => (lang === "de" ? de : en);
  const doc = documentWith([], []);
  const component = doc.components[0]!.id;
  const steps: Record<string, unknown>[] = [];
  const bodies: { id: string; name: string; visible: boolean; createdBy: string; appearance?: string }[] = [];
  const board = (name: string, x: Pt, y: Pt, z: Pt, appearance?: string): void => {
    const nr = bodies.length + 1;
    const o = outline(`c${nr}`, [[x[0], y[0]], [x[1], y[0]], [x[1], y[1]], [x[0], y[1]]]);
    const sketch = `f${2 * nr - 1}`, extrude = `f${2 * nr}`, body = `b${nr}`;
    steps.push({ id: sketch, type: "sketch", name: `${name} ${n("Skizze", "sketch")}`, component, visible: false, plane: onPlane("xy"), sketch: o.sketch });
    steps.push({ id: extrude, type: "extrude", name, component, profile: { sketch, region: o.region }, extent: "oneSide", distance: q(z[1] - z[0]), ...(z[0] !== 0 ? { startOffset: q(z[0]) } : {}), operation: "newBody", body });
    bodies.push({ id: body, name, visible: true, createdBy: extrude, ...(appearance ? { appearance } : {}) });
  };
  const sides: readonly [string, Pt][] = [[n("links", "left"), [-262, -232]], [n("rechts", "right"), [232, 262]]];
  for (const [side, x] of sides) board(`${n("Kufe", "Runner")} ${side}`, x, [-230, 230], [0, 20], "y1");
  for (const [side, x] of sides) board(`${n("Bein vorn", "Front leg")} ${side}`, x, [-230, -200], [20, 410], "y1");
  for (const [side, x] of sides) board(`${n("Lehnenholm", "Back post")} ${side}`, x, [200, 230], [20, 900], "y1");
  for (const [side, x] of sides) board(`${n("Zarge", "Rail")} ${side}`, x, [-230, 200], [410, 430], "y1");
  board(n("Sitzbrett", "Seat board"), [-232, 232], [-220, 200], [430, 450]);
  board(n("Lehnenbrett", "Back board"), [-232, 232], [200, 218], [640, 880]);
  board(n("Sitzpolster", "Seat cushion"), [-215, 215], [-205, 185], [450, 505]);
  board(n("Rückenpolster", "Back cushion"), [-200, 200], [165, 200], [665, 855]);
  return withCurrentFormat({
    ...doc,
    timeline: steps as unknown as HalfCubeDocument["timeline"],
    components: [{ ...doc.components[0]!, name: n("Besucherstuhl", "Visitor chair"), bodies }] as HalfCubeDocument["components"],
    appearances: [{ id: "y1", name: n("Stahl dunkel", "Dark steel"), baseColor: "#4a4f55", metalness: 0.9, roughness: 0.4, source: "custom" }],
  });
}

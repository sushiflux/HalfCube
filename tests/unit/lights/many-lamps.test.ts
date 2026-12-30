// A small file can place a part with lamps ten thousand times. What is worked out from it stays within what a picture takes, and within a moment.
import { describe, expect, it } from "vitest";
import { lightProblems } from "../../../app/src/document/lights.ts";
import type { HalfCubeDocument, Lamp, LightGroup } from "../../../app/src/document/types.ts";
import type { LampBody } from "../../../app/src/lights/lamp-geometry.ts";
import { lightList } from "../../../app/src/lights/light-list.ts";
import { gradientColours, lampSigns, MAX_LAMP_SIGNS, worldLights } from "../../../app/src/lights/world-lights.ts";
import { MAX_RENDER_OWN_LAMPS } from "../../../app/src/render/generated/protocol.ts";
import { glowBoosts } from "../../../app/src/render/glow-light.ts";
import { lampBox } from "./helpers.ts";

// A shared build machine is slower than any computer the program runs on.
const SLOWER = process.env.CI ? 2.5 : 1;
const PLACES = 10_000, LAMPS = 200;
const none = { x: 0, y: 0, z: 0 };
const seat = { path: [], body: "b1", face: "f1:side0", at: none, normal: { x: 0, y: 0, z: 1 }, middle: none };
const lamp = (i: number, more: object = {}): Lamp => ({ id: `l${i}`, name: `L${i}`, in: "h1", color: "#ffffff", strength: 50, kind: "spot", cone: 60, seat, ...more });
const occurrences = Array.from({ length: PLACES }, (_, i) => ({ id: `i${i + 1}`, component: "h1", in: "root" }));
const docOf = (lamps: Lamp[]) => ({ components: [{ id: "root", name: "", bodies: [] }, { id: "h1", name: "", bodies: [{ id: "b1", name: "", createdBy: "f1" }] }], occurrences, lamps, timeline: [] }) as unknown as HalfCubeDocument;
const places = occurrences.map((o, i) => ({ body: "b1", path: o.id, at: { move: [i, 0, 0] as [number, number, number], turn: [0, 0, 0, 1] as [number, number, number, number] } }));
const bodies: ReadonlyMap<string, LampBody> = new Map([["b1", lampBox("b1", [0, 0, 0], [1, 1, 1])]]);
const sceneOf = (lamps: Lamp[]) => ({ doc: docOf(lamps), bodies, places, radius: 100 });
const many = Array.from({ length: LAMPS }, (_, i) => lamp(i));

describe("lamps at very many places", { timeout: 10_000 }, () => {
  it("the lights end just beyond what a picture takes, so it is refused instead of filling the memory", () => {
    const { length } = worldLights(sceneOf(many));
    expect(length).toBeGreaterThan(MAX_RENDER_OWN_LAMPS);
    expect(length).toBeLessThan(MAX_RENDER_OWN_LAMPS + 100);
  });

  it("as many as a picture takes are all there", () => {
    expect(worldLights(sceneOf(many.slice(0, 5)))).toHaveLength(5 * PLACES);
  });

  it("a target that is nowhere is not looked for again at every place", () => {
    expect(worldLights(sceneOf([lamp(1, { target: { path: ["i99999"], at: none } })]))).toHaveLength(PLACES);
  });

  it("every lamp keeps its signs, but only so many are drawn", () => {
    const signs = lampSigns(sceneOf(many));
    expect(signs).toHaveLength(MAX_LAMP_SIGNS);
    expect(new Set(signs.map((s) => s.lamp)).size).toBe(LAMPS);
  });

  it("a way that is longer than parts can lie in each other is refused", () => {
    const long = Array<string>(33).fill("i1");
    expect(lightProblems(docOf([lamp(1, { target: { path: long.slice(1), at: none } })])).filter((p) => p.includes("at most"))).toEqual([]);
    expect(lightProblems(docOf([lamp(1, { target: { path: long, at: none } })]))).toContain("document.lamps[0].target.path has 33 occurrences; a way to a part has at most 32.");
    expect(lightProblems(docOf([lamp(1, { seat: { ...seat, path: long } })]))).toContain("document.lamps[0].seat.path has 33 occurrences; a way to a part has at most 32.");
  });
});

it("a hundred thousand faces that glow are listed within a moment", { timeout: 10_000 }, () => {
  const faces = 100_000, faceAppearances = Array.from({ length: faces }, (_, i) => ({ face: `a${i}`, appearance: "y1" }));
  const lightGroups = Array.from({ length: 10 }, (_, g) => ({ id: `g${g}`, name: "", members: Array.from({ length: 10_000 }, (_, i) => ({ kind: "face", body: "b1", face: `m${g}_${i}` })) }));
  const appearances = [{ id: "y1", name: "", baseColor: "#ffffff", metalness: 0, roughness: 0, source: "custom", glow: { color: "#ffffff", strength: 1 } }];
  const doc = { components: [{ id: "root", name: "", bodies: [{ id: "b1", name: "", createdBy: "f1", appearance: "y1", faceAppearances }] }], appearances, lightGroups, timeline: [] } as unknown as HalfCubeDocument;
  expect(lightList(doc, null).lights).toHaveLength(1 + 2 * faces);
});

it("glowing parts that touch are one lamp, others are not", () => {
  const part = (key: string, x: number) => ({ key, area: 500, min: [x, 0, 0] as [number, number, number], max: [x + 1, 1, 1] as [number, number, number] });
  const alone = glowBoosts([part("a", 0)], 100).get("a")!;
  expect(glowBoosts([part("a", 0), part("b", 1)], 100).get("a")).toBeCloseTo(alone / 2, 9);
  expect(glowBoosts([part("a", 0), part("b", 50)], 100).get("a")).toBeCloseTo(alone, 9);
});

const side = 224;
/** A flat sheet of a hundred thousand triangles, with curved edges across it. */
function sheet(edges = 0): LampBody {
  const positions: number[] = [], indices: number[] = [], edgePoints: number[] = [];
  for (let y = 0; y <= side; y++) for (let x = 0; x <= side; x++) positions.push(x, y, 0);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const a = y * (side + 1) + x, b = a + side + 1;
    indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
  // Each from one side of the sheet to the other, along whole points.
  for (let e = 0; e < edges; e++) for (let i = 0; i <= 16; i++) edgePoints.push(i % 2 ? e : side - e, 14 * i, 0);
  const normals = positions.map((_, i) => (i % 3 === 2 ? 1 : 0)), count = indices.length / 3;
  return { id: "b1", faces: [{ name: "f1:side0", triangleStart: 0, triangleCount: count }], edges: Array.from({ length: edges }, (_, e) => ({ name: `f1:edge${e}`, pointStart: 17 * e, pointCount: 17, curve: "other" })), vertices: [], mesh: { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), triangleFace: new Uint32Array(count), edgePoints } } as unknown as LampBody;
}

it("two hundred lamps on a face of a hundred thousand triangles are placed within a moment, each at the nearest point", { timeout: 8_000 }, () => {
  const body = sheet(), middle = { x: side / 2, y: side / 2, z: 0 };
  const lamps = Array.from({ length: LAMPS }, (_, i) => lamp(i, { seat: { ...seat, at: { x: i + 0.25, y: 100.5, z: 3 }, middle } }));
  const found = worldLights({ ...sceneOf(lamps), bodies: new Map([["b1", body]]), places: places.slice(0, 1) });
  expect(found).toHaveLength(LAMPS);
  found.forEach(({ position: [x, y] }, i) => {
    expect(x).toBeCloseTo(i + 0.25, 3);
    expect(y).toBeCloseTo(100.5, 3);
  });
});

it("two hundred strips along edges across a hundred thousand triangles are placed within a moment", { timeout: 20_000 }, () => {
  const lamps = Array.from({ length: LAMPS }, (_, i): Lamp => ({ id: `l${i}`, name: `L${i}`, in: "h1", color: "#ffffff", strength: 50, kind: "strip", edge: { path: [], body: "b1", edge: `f1:edge${i}` } }));
  const scene = { ...sceneOf(lamps), bodies: new Map([["b1", sheet(LAMPS)]]), places: places.slice(0, 1) }, start = performance.now(), found = worldLights(scene);
  expect(performance.now() - start).toBeLessThan(3000 * SLOWER);
  expect(found).toHaveLength(LAMPS * 16);
  // They shine away from the sheet.
  for (const { direction } of found) expect(direction[2]).toBeCloseTo(1, 6);
});

describe("many groups with a colour gradient", { timeout: 20_000 }, () => {
  const colors = ["#ff0000", "#0000ff"];
  const within = <T,>(ms: number, work: () => T): T => {
    const start = performance.now(), result = work();
    expect(performance.now() - start).toBeLessThan(ms * SLOWER);
    return result;
  };

  it("a hundred groups of three thousand lights each are coloured within a moment, and end with what a picture takes", () => {
    const spread = Array.from({ length: 1500 }, (_, i) => ({ id: `i${i + 1}`, component: "h1", in: "root", place: { move: { x: (i * 619) % 1000, y: (i * 353) % 997, z: (i * 131) % 991 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }));
    const lightGroups = Array.from({ length: 100 }, (_, g): LightGroup => ({ id: `g${g}`, name: `G${g}`, gradient: { colors }, members: [g, g + 100].map((i) => ({ kind: "lamp", lamp: `l${i}` })) }));
    const doc = { ...docOf(many), occurrences: spread, lightGroups } as HalfCubeDocument;
    expect(lightProblems(doc)).toEqual([]);
    const { lamps } = within(4000, () => gradientColours(doc, bodies));
    expect(lamps.size).toBe(MAX_RENDER_OWN_LAMPS);
    // Every group that is coloured has the whole gradient, also the ones that run along their longest side.
    for (const lamp of ["l0", "l1", "l10"]) expect(new Set([...lamps].filter(([key]) => key.startsWith(`${lamp}@`)).map(([, colour]) => colour)).size).toBeGreaterThan(100);
  });

  it("the faces of a body with very many are found within a moment", () => {
    const count = 50_000, faces = Array.from({ length: count }, (_, i) => ({ name: `f1:s${i}`, triangleStart: i % 12, triangleCount: 1 }));
    const body = { ...lampBox("b1", [0, 0, 0], [1, 1, 1]), faces } as unknown as LampBody;
    const lightGroups = Array.from({ length: 5 }, (_, g): LightGroup => ({ id: `g${g}`, name: `G${g}`, gradient: { colors }, members: Array.from({ length: 10_000 }, (_, i) => ({ kind: "face", body: "b1", face: `f1:s${count - 1 - g * 10_000 - i}` })) }));
    const appearances = [{ id: "y1", name: "", baseColor: "#ffffff", metalness: 0, roughness: 0, source: "custom", glow: { color: "#ffffff", strength: 1 } }];
    const doc = { components: [{ id: "root", name: "", bodies: [{ id: "b1", name: "", createdBy: "f1", appearance: "y1" }] }], appearances, lightGroups, timeline: [] } as unknown as HalfCubeDocument;
    expect(within(3000, () => gradientColours(doc, new Map([["b1", body]]))).lights.size).toBe(count);
  });
});

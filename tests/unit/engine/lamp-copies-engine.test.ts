// Lamps on the copies of a pattern and a mirror step, with the bodies the real engine makes: every copy has the names, corners and edges that say how it lies, so the
// light on it is where the original's light goes when the original is moved, turned, mirrored or made larger the same way. Skipped, with the reason in the name, when the
// engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { placesOfBodies } from "../../../app/src/assembly/placed-bodies.ts";
import type { Feature, HalfCubeDocument, Lamp } from "../../../app/src/document/types.ts";
import type { LightChange } from "../../../app/src/lights/light-edit.ts";
import { worldLights, type AreaWorldLight, type WorldLight } from "../../../app/src/lights/world-lights.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { bodyView } from "../../../app/src/model/payload.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { degQ, mmQ } from "../../fixtures/engine/cases.ts";
import { changed, xyz } from "../lights/helpers.ts";
import { docWith } from "../render/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

type P = [number, number, number];
const step = (id: string, type: Feature["type"], rest: object): Feature => ({ id, name: id, component: "root", type, ...rest }) as Feature;
const primitive = { plane: { kind: "originPlane", plane: "xy" }, center: { x: 30, y: 10 }, operation: "newBody", body: "b1" };
const box = step("f1", "box", { ...primitive, width: mmQ(20), depth: mmQ(10), height: mmQ(5) });
const cylinder = step("f1", "cylinder", { ...primitive, diameter: mmQ(12), height: mmQ(8) });
const sphere = step("f1", "sphere", { ...primitive, diameter: mmQ(12) });
const copies = { source: "bodies", objects: ["b1"], operation: "newBody", body: "b2" };
const rows = step("f2", "pattern", { ...copies, layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: 3 }, distribution: "spacing", spacing1: mmQ(50) });
const grid = { ...rows, direction2: { kind: "originAxis", axis: "y" }, count2: { value: 2 }, spacing2: mmQ(40), skipped: [{ index1: 1 }] } as Feature;
const round = step("f2", "pattern", { ...copies, layout: "circular", axis: { kind: "originAxis", axis: "z" }, count1: { value: 4 }, distribution: "extent", spacing1: degQ(360) });
const mirror = step("f2", "mirror", { ...copies, plane: { kind: "originPlane", plane: "yz" } });

const documentOf = (made: number, ...timeline: Feature[]): HalfCubeDocument => ({
  ...docWith([{ id: "b1" }, ...Array.from({ length: made }, (_, i) => ({ id: `b${i + 2}`, createdBy: "f2" }))]),
  timeline,
});

describeUnless(skipUnlessNativeRelease, "lamps on copies the real engine makes", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const build = async (document: HalfCubeDocument): Promise<ReadonlyMap<string, BodyView>> => {
    const { message, payload } = await engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply;
    expect(message.outcome).toBe("ok");
    expect(engine.schemaErrors).toEqual([]);
    return new Map(message.bodies.map((b) => [b.bodyId, bodyView(b, payload)]));
  };
  /** The lights on every body in the order of the places. */
  const lit = async (document: HalfCubeDocument, change: (body: BodyView) => LightChange["params"] & object): Promise<{ lights: WorldLight[]; lamp: Lamp }> => {
    const bodies = await build(document), { doc } = changed(document, bodies, { command: "lamp.create", params: change(bodies.get("b1")!) } as LightChange);
    return { lights: worldLights({ doc, bodies, places: placesOfBodies(doc, [...bodies.keys()]), radius: 100 }), lamp: doc.lamps![0]! };
  };
  /** The face that looks along `normal` most. */
  const faceTo = (body: BodyView, normal: P): string => body.faces.find((f) => f.plane && f.plane.normal.x * normal[0] + f.plane.normal.y * normal[1] + f.plane.normal.z * normal[2] > 0.99)!.name;
  /** How far the lights are from being that of the original with `images` made of it: in mm, and in the directions. */
  const offImages = (lights: readonly WorldLight[], images: readonly ((v: Vec3, direction: boolean) => P)[]): number => {
    const [original, ...others] = lights;
    if (!original || others.length !== images.length) return Infinity;
    const between = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    return Math.max(...images.flatMap((image, i) => {
      const other = others[i]!, off = [between(image(original.position, false), other.position), between(image(original.direction, true), other.direction)];
      if (!("right" in original)) return off;
      // Both ways along it are the same lamp.
      const right = image(original.right, true), own = (other as AreaWorldLight).right;
      return [...off, Math.min(between(right, own), between(right, [-own[0], -own[1], -own[2]]))];
    }));
  };
  const moved = (x: number, y = 0) => ([a, b, c]: Vec3, direction: boolean): P => (direction ? [a, b, c] : [a + x, b + y, c]);
  const quarter = (times: number) => (v: Vec3): P => Array.from({ length: times }).reduce<P>(([x, y, z]) => [-y, x, z], [...v]);
  const image = ([x, y, z]: Vec3): P => [-x, y, z];

  const onTop = { point: xyz(35, 12, 5) }, aside = { target: { point: xyz(60, -20, 0) } };
  const spot = (b: BodyView) => ({ kind: "spot", seat: { body: "b1", face: faceTo(b, [0, 0, 1]), ...onTop }, ...aside }) as never;
  const panel = (b: BodyView) => ({ kind: "panel", seat: { body: "b1", face: faceTo(b, [1, 0, 0]), point: xyz(40, 12, 3) }, ...aside, turn: 20, width: 4, height: 2 }) as never;

  it("a rectangular pattern, also in two directions with a place left out", async () => {
    expect(offImages((await lit(documentOf(2, box, rows), spot)).lights, [moved(50), moved(100)])).toBeLessThan(1e-4);
    expect(offImages((await lit(documentOf(4, box, grid), panel)).lights, [moved(100), moved(0, 40), moved(50, 40), moved(100, 40)])).toBeLessThan(1e-4);
  });

  it("a circular pattern", async () => {
    expect(offImages((await lit(documentOf(3, box, round), spot)).lights, [quarter(1), quarter(2), quarter(3)])).toBeLessThan(1e-4);
    expect(offImages((await lit(documentOf(3, box, round), panel)).lights, [quarter(1), quarter(2), quarter(3)])).toBeLessThan(1e-4);
  });

  it("a mirror step: the light points to the other side", async () => {
    const { lights } = await lit(documentOf(1, box, mirror), spot);
    expect(lights[0]!.direction[0]).toBeGreaterThan(0.1);
    expect(offImages(lights, [image])).toBeLessThan(1e-4);
    expect(offImages((await lit(documentOf(1, box, mirror), panel)).lights, [image])).toBeLessThan(1e-4);
  });

  it("a strip runs along the matching edge", async () => {
    const strip = (b: BodyView) => ({ kind: "strip", seat: { body: "b1", edge: b.edges[3]!.name } }) as never;
    expect(offImages((await lit(documentOf(2, box, rows), strip)).lights, [moved(50), moved(100)])).toBeLessThan(1e-4);
    expect(offImages((await lit(documentOf(1, box, mirror), strip)).lights, [image])).toBeLessThan(1e-4);
  });

  it("round bodies, which have no corners", async () => {
    const top = (b: BodyView) => ({ kind: "spot", seat: { body: "b1", face: faceTo(b, [0, 0, 1]), point: xyz(33, 12, 8) }, ...aside }) as never;
    const side = (b: BodyView) => ({ kind: "bulb", seat: { body: "b1", face: b.faces.find((f) => !f.plane)!.name, point: xyz(34, 15, 3) }, size: 1 }) as never;
    for (const place of [top, side]) {
      expect(offImages((await lit(documentOf(3, cylinder, round), place)).lights, [quarter(1), quarter(2), quarter(3)])).toBeLessThan(1e-4);
      expect(offImages((await lit(documentOf(1, cylinder, mirror), place)).lights, [image])).toBeLessThan(1e-4);
    }
    expect(offImages((await lit(documentOf(3, sphere, round), side)).lights, [quarter(1), quarter(2), quarter(3)])).toBeLessThan(1e-2);
    expect(offImages((await lit(documentOf(1, sphere, mirror), side)).lights, [image])).toBeLessThan(1e-2);
  });

  it("copies that get smaller: the lamp too, at the place that matches", async () => {
    const { lights } = await lit(documentOf(2, box, { ...rows, sizeEnd: { value: 50 } } as Feature), panel);
    const widths = (lights as AreaWorldLight[]).map((l) => l.width);
    expect(widths).toEqual([4, 3, 2].map((w) => expect.closeTo(w, 6)));
  });

  it("copies of copies, and a copy that is moved or cut later", async () => {
    const both = step("f3", "mirror", { ...copies, objects: ["b1", "b2"], body: "b4", plane: { kind: "originPlane", plane: "yz" } });
    const doc = documentOf(2, box, rows, both), root = doc.components[0]!;
    const four = { ...doc, components: [{ ...root, bodies: [...root.bodies, { id: "b4", name: "b4", createdBy: "f3", visible: true }, { id: "b5", name: "b5", createdBy: "f3", visible: true }] }] };
    expect(offImages((await lit(four, spot)).lights, [moved(50), moved(100), image, (v, d) => image(moved(50)(v, d))])).toBeLessThan(1e-4);

    const shift = step("f3", "move", { objects: ["b3"], transform: { kind: "translate", vector: { x: mmQ(0), y: mmQ(70), z: mmQ(0) } }, copy: false });
    expect(offImages((await lit(documentOf(2, box, rows, shift), spot)).lights, [moved(50), moved(100, 70)])).toBeLessThan(1e-4);

    // The second copy gets a rounded edge: three of its corners' names are others now, the rest says how it lies.
    const plain = await build(documentOf(2, box, rows)), edge = plain.get("b2")!.edges[0]!.name;
    const rounded = step("f3", "fillet", { sets: [{ edges: [{ body: "b2", edge }], radius: mmQ(1) }] });
    expect(offImages((await lit(documentOf(2, box, rows, rounded), spot)).lights, [moved(50), moved(100)])).toBeLessThan(1e-4);
  });
});

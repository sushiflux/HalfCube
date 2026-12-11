// The environment map look (viewport/analysis-envmap.ts): the table of the room (the formulas of its texels, its picture, that it differs from the zebra's two
// stripe colours), the mirrored direction for a camera in perspective and orthographic view, and the material.
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { ZEBRA_DARK, ZEBRA_LIGHT } from "../../../app/src/theme/analysis-colours.ts";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import {
  bakeRoom,
  directionOfTexel,
  ENVIRONMENT_EXPOSURE,
  environmentMaterial,
  environmentTexture,
  mirroredDirection,
  roomFrame,
  texelOfDirection,
  toneCurve,
} from "../../../app/src/viewport/analysis-envmap.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const W = 96;
const H = 48;
const near = (a: Vec3, b: Vec3, digits = 9) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, digits));

describe("the table's formulas", () => {
  it("find the texel of a direction again for the direction of a texel, and agree on the axes", () => {
    for (const [u, v] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.7], [0.33, 0.95], [0.01, 0.5]] as const) {
      const [u2, v2] = texelOfDirection(directionOfTexel(u, v));
      expect([u2, v2]).toEqual([expect.closeTo(u, 9), expect.closeTo(v, 9)]);
    }
    near(directionOfTexel(0.5, 0.5), [1, 0, 0]);
    near(directionOfTexel(0.75, 0.5), [0, 1, 0]);
    near(directionOfTexel(0.5, 1), [0, 0, 1]);
    near(directionOfTexel(0.5, 0), [0, 0, -1]);
    expect(texelOfDirection([0, 0, 1])[1]).toBeCloseTo(1, 12);
    // A direction need not be a unit vector.
    expect(texelOfDirection([0, 0, 5])).toEqual(texelOfDirection([0, 0, 1]));
  });

  it("turn the Z-up world into the Y-up room: up is up, and the turn keeps lengths and handedness", () => {
    near(roomFrame([0, 0, 1]), [0, 1, 0]);
    near(roomFrame([1, 0, 0]), [1, 0, 0]);
    near(roomFrame([0, 1, 0]), [0, 0, -1]);
    const [x, y, z] = roomFrame([0.3, -0.5, 0.8]);
    expect(Math.hypot(x, y, z)).toBeCloseTo(Math.hypot(0.3, 0.5, 0.8), 12);
  });

  it("put radiance on a curve that keeps the lamps below white and the dark at dark", () => {
    expect(toneCurve(0)).toBe(0);
    expect(toneCurve(50)).toBeLessThan(1);
    expect(toneCurve(50)).toBeGreaterThan(0.8);
    expect(toneCurve(1)).toBeCloseTo(ENVIRONMENT_EXPOSURE / (1 + ENVIRONMENT_EXPOSURE), 12);
  });
});

describe("the table of the room", () => {
  const table = bakeRoom(W, H);
  const at = (direction: Vec3): number => {
    const [u, v] = texelOfDirection(direction);
    const i = Math.min(W - 1, Math.floor(u * W));
    const j = Math.min(H - 1, Math.floor(v * H));
    return table[(j * W + i) * 4]!;
  };

  it("has the size of its picture, opaque, and is the same every time", () => {
    expect(table).toHaveLength(W * H * 4);
    for (let i = 3; i < table.length; i += 4) expect(table[i]).toBe(255);
    expect(Array.from(bakeRoom(W, H))).toEqual(Array.from(table));
  });

  it("shows the area lamps of the room where they are, bright, and the rest of the room dimmer: a picture, not two colours", () => {
    // The room is Y-up with its lamps on the walls; the world is Z-up, so a room direction (x, y, z) is the world direction (x, -z, y). Lamp "+z" of the room
    // stands at (-0.46, 5.39, 14.52) from the middle (the room sits 3.5 below its own origin), lamp "+x" at (14.9, 8.70, -1.83).
    expect(at([-0.462, -14.52, 5.39])).toBeGreaterThan(230);
    expect(at([14.904, 1.832, 8.698])).toBeGreaterThan(200);
    const greys = new Set<number>();
    for (let i = 0; i < table.length; i += 4) greys.add(table[i]!);
    expect(greys.size).toBeGreaterThan(40);
    expect(Math.min(...greys)).toBeLessThan(120);
    expect(Math.max(...greys)).toBeGreaterThan(230);
  });

  it("differs from the zebra: it has many levels where the zebra has two, and most of the picture is neither of the zebra's colours", () => {
    const hex = (c: string) => parseInt(c.slice(1, 3), 16);
    const zebra = [hex(ZEBRA_LIGHT), hex(ZEBRA_DARK)];
    let between = 0;
    for (let i = 0; i < table.length; i += 4) if (zebra.every((z) => Math.abs(table[i]! - z) > 24)) between++;
    expect(between / (table.length / 4)).toBeGreaterThan(0.5);
  });

  it("is dimmer towards the floor than towards the ceiling: the point light of the room is high up", () => {
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) expect(at([x * 0.1, y * 0.1, -1]) + 25, `${x}, ${y}`).toBeLessThan(at([x * 0.1, y * 0.1, 1]));
  });

  it("is the picture of the room, part by part: floor, boxes, walls, lamps and ceiling", () => {
    // Every eighth column of every sixth row from the floor up, as a ray tracer of three.js gives it for the meshes of the room.
    const picture = [
      [99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99],
      [97, 97, 97, 98, 98, 98, 98, 97, 97, 97, 96, 96],
      [87, 88, 49, 90, 90, 90, 90, 89, 88, 59, 59, 27],
      [67, 15, 116, 46, 74, 44, 45, 17, 51, 51, 14, 28],
      [96, 31, 80, 83, 47, 82, 82, 47, 85, 85, 52, 67],
      [95, 47, 107, 112, 65, 109, 228, 66, 231, 114, 72, 91],
      [65, 53, 84, 90, 58, 86, 89, 55, 102, 104, 51, 51],
      [131, 132, 133, 135, 135, 135, 134, 133, 132, 130, 130, 130],
    ];
    picture.forEach((row, r) => row.forEach((value, c) => {
      expect(Math.abs(table[((r * 6 + 2) * W + c * 8 + 3) * 4]! - value), `row ${r}, column ${c}`).toBeLessThanOrEqual(1);
    }));
  });
});

describe("the mirrored direction", () => {
  const view = (over: Partial<ViewState> = {}): ViewState => ({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 300, ...over });

  it("is the way back to the eye for a face that looks straight at the camera, in both projections, whatever way the camera turns", () => {
    expect.hasAssertions();
    for (const azimuth of [0, 0.7, 2.2, -1.4]) {
      for (const elevation of [0, 0.5, -0.9]) {
        const camera = cameraBasis(view({ azimuth, elevation }));
        const back: Vec3 = [-camera.forward[0], -camera.forward[1], -camera.forward[2]];
        near(mirroredDirection(camera, [0, 0, 1], [0, 0, -300], false), back);
        near(mirroredDirection(camera, [0, 0, 1], [0, 0, -300], true), back);
      }
    }
  });

  it("is the mirror direction of the world for any camera: R = 2 (N.V) N - V with V the way to the eye, in the world", () => {
    expect.hasAssertions();
    const dotv = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const unit = (p: Vec3): Vec3 => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; };
    const toView = (c: ReturnType<typeof cameraBasis>, p: Vec3): Vec3 => [dotv(p, c.right), dotv(p, c.up), -dotv(p, c.forward)];
    const worldNormal = unit([0.2, -0.7, 0.55]);
    const point: Vec3 = [30, -12, 8];
    for (const azimuth of [0, 1.1, -2.3, 3]) {
      for (const elevation of [0.3, -0.6]) {
        const camera = cameraBasis(view({ azimuth, elevation, roll: 0.4 }));
        const mirror = (toEye: Vec3): Vec3 => { const k = 2 * dotv(worldNormal, toEye); return [worldNormal[0] * k - toEye[0], worldNormal[1] * k - toEye[1], worldNormal[2] * k - toEye[2]]; };
        // Orthographic: the way to the eye is straight back along the view, the same for every point.
        near(mirroredDirection(camera, toView(camera, worldNormal), toView(camera, [0, 0, 0]), true), unit(mirror([-camera.forward[0], -camera.forward[1], -camera.forward[2]])));
        // Perspective: the way to the eye starts at the point.
        const offset: Vec3 = [point[0] - camera.eye[0], point[1] - camera.eye[1], point[2] - camera.eye[2]];
        near(mirroredDirection(camera, toView(camera, worldNormal), toView(camera, offset), false), unit(mirror(unit([-offset[0], -offset[1], -offset[2]]))));
      }
    }
  });

  it("differs between perspective and orthographic for a point off the axis, and agrees on the axis", () => {
    const camera = cameraBasis(view({ azimuth: 0.4, elevation: 0.3 }));
    const normal: Vec3 = [0, 0, 1];
    const off: Vec3 = [80, 30, -300];
    const p = mirroredDirection(camera, normal, off, false);
    const o = mirroredDirection(camera, normal, off, true);
    expect(Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2])).toBeGreaterThan(0.05);
    near(mirroredDirection(camera, normal, [0, 0, -300], false), mirroredDirection(camera, normal, [0, 0, -300], true));
  });

  it("is a unit vector, and independent of any light: it is a function of the camera, the normal and the point alone", () => {
    const camera = cameraBasis(view({ azimuth: 1, elevation: -0.2 }));
    const r = mirroredDirection(camera, [0.3, 0.4, 0.8], [10, -20, -250], false);
    expect(Math.hypot(...r)).toBeCloseTo(1, 12);
  });
});

describe("the material", () => {
  it("has a colour from the table that nothing in the view changes, on both sides of a face", () => {
    const material = environmentMaterial("room");
    expect(material).toBeInstanceOf(THREE.MeshBasicNodeMaterial);
    expect(material.lights).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
    expect(material.colorNode).toBeTruthy();
    material.dispose();
  });

  it("shares one table between all materials, which stays after a material is gone", () => {
    const table = environmentTexture();
    expect(table.image.width).toBe(384);
    expect(table.image.height).toBe(192);
    expect(table.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(table.wrapS).toBe(THREE.RepeatWrapping);
    environmentMaterial("room").dispose();
    expect(environmentTexture()).toBe(table);
  });
});

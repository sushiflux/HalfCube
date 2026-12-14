// The seven parts of a coordinate system as things of the view: their ids both ways, where they lie, and which one a click takes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coordinateSystemItems, coordinateSystemPartId, coordinateSystemPartOfRef, COORDINATE_SYSTEM_PARTS } from "../../../app/src/viewport/construction-pick.ts";
import { ORIGIN_POINT_STEP_ID, originAxisStepId } from "../../../app/src/viewport/construction.ts";
import { planeNormal } from "../../../app/src/viewport/geometry.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

type V = { x: number; y: number; z: number };
type F = { origin: V; u: V; v: V; normal: V };
const table = JSON.parse(readFileSync(new URL("../../fixtures/engine/coordinate-system-frames.json", import.meta.url), "utf8")) as { frames: { name: string; system: F; planes: Record<"xy" | "xz" | "yz", F> }[] };
const vec = (v: V): Vec3 => [v.x, v.y, v.z];
const close = (a: Vec3, b: Vec3) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i]!, 10));

describe("the ids of the parts", () => {
  it("name the step and the part, both ways", () => {
    for (const part of COORDINATE_SYSTEM_PARTS) {
      expect(coordinateSystemPartOfRef({ kind: "construction", stepId: coordinateSystemPartId("f3", part) })).toEqual({ kind: "coordinateSystem", step: "f3", part });
    }
  });

  it("are no ids of a step, of the origin or of anything else", () => {
    for (const stepId of ["f3", "f3:", ":xy", "f3:xyz", "f3:xy:x", ORIGIN_POINT_STEP_ID, "origin:origin", ...(["x", "y", "z"] as const).map(originAxisStepId)]) {
      expect({ stepId, part: coordinateSystemPartOfRef({ kind: "construction", stepId }) }).toEqual({ stepId, part: null });
    }
    expect(coordinateSystemPartOfRef({ kind: "plane", plane: "xy" })).toBeNull();
    expect(coordinateSystemPartOfRef(null)).toBeNull();
  });
});

describe("the items of the parts", () => {
  for (const { name, system, planes } of table.frames) {
    it(`lie on the axes and planes of the coordinate system: ${name}`, () => {
      const items = coordinateSystemItems("f3", { origin: vec(system.origin), x: vec(system.u), y: vec(system.v), z: vec(system.normal) }, 20);
      expect(items.map((i) => i.stepId)).toEqual(COORDINATE_SYSTEM_PARTS.map((p) => coordinateSystemPartId("f3", p)));
      for (const item of items) {
        const part = coordinateSystemPartOfRef({ kind: "construction", stepId: item.stepId })!.part;
        if (item.type === "plane") {
          const expected = planes[part as "xy" | "xz" | "yz"];
          close(item.frame.xAxis, vec(expected.u));
          close(item.frame.yAxis, vec(expected.v));
          close(planeNormal(item.frame), vec(expected.normal));
          // One corner of the square is the origin.
          close(item.frame.origin.map((n, i) => n - item.halfWidth * item.frame.xAxis[i]! - item.halfHeight * item.frame.yAxis[i]!) as unknown as Vec3, vec(system.origin));
        } else if (item.type === "axis") {
          close(item.from, vec(system.origin));
          const direction = vec({ x: system.u, y: system.v, z: system.normal }[part as "x" | "y" | "z"]);
          close(item.to, item.from.map((n, i) => n + (20 * 46 / 24) * direction[i]!) as unknown as Vec3);
        } else if (item.type === "point") close(item.point, vec(system.origin));
        // A coordinate system makes no 3D curve item.
        else throw new Error(`a coordinate system made an item of the type ${item.type}`);
      }
    });
  }
});

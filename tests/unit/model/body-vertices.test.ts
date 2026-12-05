// The corners of a body between the engine and the 3D view, on answers the real engine recorded: the list reaches BodyView, becomes the view's
// xyz buffer (vertex id = index), is picked there at the place of the corner, and a pick turns back into the reference a step stores.
import { describe, expect, it } from "vitest";
import { loadRecording } from "../../fixtures/engine/recording.ts";
import type { BodyResult, BodyVertex, ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { entityGeomRef, vertexPositions, vertexRefName } from "../../../app/src/model/body-vertices.ts";
import { bodyView } from "../../../app/src/model/payload.ts";
import { DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { nearestPoint, VERTEX_PICK_PX } from "../../../app/src/viewport/picking.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const view: ViewState = { target: [30, 20, 5], azimuth: Math.PI / 4, elevation: 0.6, distance: 220 };

function body(name: string): { result: BodyResult; payload: ArrayBuffer | null } {
  const { recorded, payload } = loadRecording(name);
  return { result: (recorded.reply as ModelResult).bodies[0]!, payload };
}

describe("the corners of a body the engine delivers", () => {
  it("reach the model's BodyView with their names and places, in the order of the engine's list", () => {
    const { result, payload } = body("sync-rectangle");
    const v = bodyView(result, payload);
    expect(v.vertices).toHaveLength(8);
    expect(v.vertices).toEqual(result.vertices);
    expect(v.vertices![0]).toEqual({ name: "f2:start:p1", point: { x: 0, y: 0, z: 0 } });
  });

  it("are left out of the BodyView when the engine sends none (an older engine)", () => {
    const { result, payload } = body("sync-rectangle");
    const { vertices: _dropped, ...older } = result;
    expect("vertices" in bodyView(older, payload)).toBe(false);
  });

  it("a body with only round edges has none (a cylinder has no corners)", () => {
    const { result, payload } = body("sync-disc-xz");
    expect(vertexPositions(bodyView(result, payload).vertices)).toBeNull();
  });

  it("every corner is an end of a drawn edge of the body (the corners and the edges agree)", () => {
    const { result, payload } = body("sync-rectangle");
    const v = bodyView(result, payload);
    const ends: [number, number, number][] = [];
    const p = v.mesh.edgePoints;
    for (const e of v.edges) {
      for (const k of [e.pointStart, e.pointStart + e.pointCount - 1]) ends.push([p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!]);
    }
    for (const c of v.vertices!) {
      expect(ends.some((e) => Math.hypot(e[0] - c.point.x, e[1] - c.point.y, e[2] - c.point.z) < 1e-4) ? c.name : `no edge ends at ${c.name}`).toBe(c.name);
    }
  });
});

describe("the view's buffer of corners", () => {
  const { result, payload } = body("sync-rectangle");
  const v = bodyView(result, payload);
  const positions = vertexPositions(v.vertices)!;

  it("has three numbers per corner, the vertex id of the view being the index in the engine's list", () => {
    expect(positions).toBeInstanceOf(Float32Array);
    expect(positions.length).toBe(8 * 3);
    v.vertices!.forEach((c, i) => expect([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]).toEqual([c.point.x, c.point.y, c.point.z]));
  });

  it("each corner is found by a pointer at its place, and gives its own index", () => {
    v.vertices!.forEach((c, i) => {
      const s = worldToScreen(view, lens, [c.point.x, c.point.y, c.point.z])!;
      const hit = nearestPoint(view, lens, positions, s.x + 2, s.y - 1, VERTEX_PICK_PX);
      expect(hit === null ? `${c.name} not found` : hit.index).toBe(i);
    });
  });
});

describe("a pick turned into the reference a step stores", () => {
  const vertices: BodyVertex[] = [
    { name: "f2:start:p1", point: { x: 0, y: 0, z: 0 } },
    { name: "f2:end:p1", refName: "p1:top", point: { x: 0, y: 0, z: 10 } },
  ];

  it("a corner is a bodyVertex reference with the name a new reference stores: the reference name where there is one, else the persistent name", () => {
    expect(entityGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 0 }, [{ id: "b1", vertices }])).toEqual({ kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:start:p1" } });
    expect(entityGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 1 }, [{ id: "b1", vertices }])).toEqual({ kind: "bodyVertex", vertex: { body: "b1", vertex: "p1:top" } });
    expect(vertexRefName(vertices, 1)).toBe("p1:top");
  });

  it("a corner that is not in the shown model gives nothing", () => {
    expect(entityGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 5 }, [{ id: "b1", vertices }])).toBeNull();
    expect(entityGeomRef({ kind: "vertex", bodyId: "other", vertexId: 0 }, [{ id: "b1", vertices }])).toBeNull();
    expect(entityGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 0 }, [{ id: "b1" }])).toBeNull();
  });

  it("a construction pick is a construction reference with the id of its step", () => {
    expect(entityGeomRef({ kind: "construction", stepId: "f7" }, [])).toEqual({ kind: "construction", step: "f7" });
  });

  it("every other pick has its own lookup and gives nothing here", () => {
    expect(entityGeomRef({ kind: "face", bodyId: "b1", faceId: 0 }, [{ id: "b1", vertices }])).toBeNull();
    expect(entityGeomRef({ kind: "plane", plane: "xy" }, [])).toBeNull();
  });
});

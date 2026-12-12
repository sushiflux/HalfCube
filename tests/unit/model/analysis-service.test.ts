// The analysis service: the commands it sends to the engine, the typed arrays on the payload, and the engine's errors passing through.
import { describe, expect, it } from "vitest";
import type { Reply } from "../../../app/src/engine/client.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { EdgeCombResult, SurfaceCurvatureResult } from "../../../app/src/engine/generated/protocol.ts";
import { AnalysisService, combAnalysis, surfaceAnalysis } from "../../../app/src/model/analysis-service.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";

const ref = (offset: number, byteLength: number) => ({ offset, byteLength });

/** One triangle: three vertices (positions, normals, k1, k2) and one index triple, laid out one after the other. */
function payloadOfTriangle(): { buffer: ArrayBuffer; message: SurfaceCurvatureResult } {
  const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const k1 = Float32Array.from([0.1, 0.1, 0.1]);
  const k2 = Float32Array.from([0, 0, 0]);
  const indices = Uint32Array.from([0, 1, 2]);
  const triangleFace = Uint32Array.from([0]);
  const parts = [positions, normals, k1, k2, indices, triangleFace];
  const buffer = new ArrayBuffer(parts.reduce((n, p) => n + p.byteLength, 0));
  const refs: { offset: number; byteLength: number }[] = [];
  let at = 0;
  for (const p of parts) {
    new Uint8Array(buffer, at, p.byteLength).set(new Uint8Array(p.buffer));
    refs.push(ref(at, p.byteLength));
    at += p.byteLength;
  }
  const message: SurfaceCurvatureResult = {
    type: "surfaceCurvatureResult",
    replyTo: 1,
    body: "b1",
    meshKey: "k1",
    revision: 3,
    accuracy: "fine",
    faces: [{ name: "f2:start", surface: "plane", triangleStart: 0, triangleCount: 1, vertexStart: 0, vertexCount: 3, estimatedVertices: 0 }],
    missingFaces: ["f9"],
    mesh: { vertexCount: 3, triangleCount: 1, origin: { x: 0, y: 0, z: 0 }, positions: refs[0]!, normals: refs[1]!, k1: refs[2]!, k2: refs[3]!, indices: refs[4]!, triangleFace: refs[5]! },
    meshMs: 1,
    timeMs: 2,
  };
  return { buffer, message };
}

describe("the typed arrays of an answer", () => {
  it("are views on the payload, with the face list, the mesh key and the missing faces carried over", () => {
    const { buffer, message } = payloadOfTriangle();
    const a = surfaceAnalysis(message, buffer);
    expect(a).toMatchObject({ body: "b1", meshKey: "k1", revision: 3, accuracy: "fine", missingFaces: ["f9"] });
    expect([...a.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect([...a.k1]).toEqual([Math.fround(0.1), Math.fround(0.1), Math.fround(0.1)]);
    expect([...a.indices]).toEqual([0, 1, 2]);
    expect(a.positions.buffer).toBe(buffer);
  });

  it("refuse a buffer reference that does not fit the payload, naming what and which body", () => {
    const { buffer, message } = payloadOfTriangle();
    const bad = { ...message, mesh: { ...message.mesh, k2: ref(0, buffer.byteLength + 4) } };
    expect(() => surfaceAnalysis(bad, buffer)).toThrow(/k2 of the analysis of body b1/);
  });

  it("of a comb carry the samples and the curves", () => {
    const points = Float32Array.from([0, 0, 0, 1, 0, 0]);
    const directions = Float32Array.from([0, 1, 0, 0, 1, 0]);
    const curvature = Float32Array.from([0.5, 0.5]);
    const buffer = new ArrayBuffer(points.byteLength + directions.byteLength + curvature.byteLength);
    new Uint8Array(buffer).set(new Uint8Array(points.buffer), 0);
    new Uint8Array(buffer).set(new Uint8Array(directions.buffer), points.byteLength);
    new Uint8Array(buffer).set(new Uint8Array(curvature.buffer), points.byteLength + directions.byteLength);
    const message: EdgeCombResult = {
      type: "edgeCombResult",
      replyTo: 2,
      revision: 4,
      spacing: 1,
      totalLength: 1,
      curves: [],
      missing: [{ body: "b1", edge: "gone" }],
      samples: { sampleCount: 2, origin: { x: 0, y: 0, z: 0 }, points: ref(0, 24), directions: ref(24, 24), curvature: ref(48, 8) },
      timeMs: 1,
    };
    const a = combAnalysis(message, buffer);
    expect([...a.curvature]).toEqual([0.5, 0.5]);
    expect(a.missing).toEqual([{ body: "b1", edge: "gone" }]);
    expect(a).toMatchObject({ revision: 4, spacing: 1, totalLength: 1 });
  });
});

describe("the service", () => {
  function linkThat(answer: (command: Record<string, unknown>) => Promise<Reply>): { link: EngineLink; sent: Record<string, unknown>[] } {
    const sent: Record<string, unknown>[] = [];
    const link: EngineLink = {
      isReady: () => true,
      onReady: () => () => undefined,
      request: (command: Record<string, unknown>) => {
        sent.push(command);
        return { id: sent.length, reply: answer(command) };
      },
      cancel: () => undefined,
    };
    return { link, sent };
  }

  it("asks for the faces and the accuracy it is given (all faces: no face list) and returns the typed answer", async () => {
    const { buffer, message } = payloadOfTriangle();
    const { link, sent } = linkThat(() => Promise.resolve({ message, payload: buffer }));
    const service = new AnalysisService(link);
    const all = await service.surface({ body: "b1", faces: null, accuracy: "fine" });
    expect(sent[0]).toEqual({ type: "analysis.surfaceCurvature", body: "b1", accuracy: "fine" });
    expect(all.meshKey).toBe("k1");
    await service.surface({ body: "b1", faces: ["f2:end"], accuracy: "veryFine" });
    expect(sent[1]).toEqual({ type: "analysis.surfaceCurvature", body: "b1", faces: ["f2:end"], accuracy: "veryFine" });
    expect(service.ready).toBe(true);
  });

  it("asks for the comb of edges with the density", async () => {
    const { link, sent } = linkThat(() => Promise.reject(new Error("stop")));
    await expect(new AnalysisService(link).comb({ edges: [{ body: "b1", edge: "e1" }], teeth: 50 })).rejects.toThrow("stop");
    expect(sent[0]).toEqual({ type: "analysis.edgeComb", edges: [{ body: "b1", edge: "e1" }], teeth: 50 });
  });

  it("passes the engine's error on as it is: unknown_body names its code", async () => {
    const error = new EngineCommandError({ type: "error", replyTo: 1, code: "unknown_body", message: "The body b7 was not built by the last model.sync (revision 5)." }, 1);
    const { link } = linkThat(() => Promise.reject(error));
    await expect(new AnalysisService(link).surface({ body: "b7", faces: null, accuracy: "fine" })).rejects.toMatchObject({ code: "unknown_body", message: expect.stringContaining("b7") });
  });
});

// The messages of the picture program: what the strict readers take and refuse, the sums only checkScene can see, and a storm of broken messages.
import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP } from "../../../app/src/document/render-setup.ts";
import { checkScene, checkSize } from "../../../app/src/render/check.ts";
import {
  MAX_RENDER_ID,
  MAX_RENDER_INSTANCES,
  MAX_RENDER_SAMPLES,
  MAX_RENDER_SIDE,
  MAX_RENDER_TRIANGLES,
  RenderProtocolError,
  readFromProgram,
  readToProgram,
  type RenderMessage,
  type SceneMessage,
} from "../../../app/src/render/generated/protocol.ts";
import { pixelsOf, QUALITY, RENDER_QUALITIES, RENDER_SIZES, smallerSize } from "../../../app/src/render/output.ts";
import { RENDER_ASPECTS } from "../../../app/src/document/render-setup.ts";
import { buildScene, takeSnapshot } from "../../../app/src/render/scene.ts";
import { boxView, docWith, modelView, READY } from "./helpers.ts";

const pose = { target: [0, 0, 0] as [number, number, number], eye: [0, -300, 100] as [number, number, number], up: [0, 0, 1] as [number, number, number], projection: "perspective" as const, orthoHeight: 200 };
const { message: scene, payload } = buildScene(takeSnapshot(docWith([{ id: "b1" }]), modelView(boxView("b1", [0, 0, 0], [40, 40, 20])), pose)!, new Map(), 1);
const render: RenderMessage = { type: "render", job: 1, scene: 1, size: { width: 160, height: 90 }, samples: 8, noiseThreshold: 0.1, denoise: true, seconds: 0 };
type Tree = Record<string, unknown>;
const changed = <T extends object>(of: T, change: (copy: T) => void): T => {
  const copy = structuredClone(of);
  change(copy);
  return copy;
};
/** What the reader of the messages to the program says: "refused" only for the error of the protocol. */
const answerTo = (value: unknown, bytes = 0): string => {
  try {
    readToProgram(value, bytes);
    return "read";
  } catch (error) {
    return error instanceof RenderProtocolError ? "refused" : String(error);
  }
};

describe("the strict readers", () => {
  it("give back what they read and nothing else", () => {
    const sent: unknown = JSON.parse(JSON.stringify(scene));
    expect(readToProgram(sent, payload.byteLength)).toEqual(sent);
    expect(readToProgram(render, 0)).toEqual(render);
    expect(readFromProgram(READY, 0)).toEqual(READY);
  });

  it("refuse unknown fields, missing ones, wrong types and numbers that are none", () => {
    expect(answerTo({ ...render, path: "C:\\evil.exe" })).toBe("refused");
    expect(answerTo(changed(render as unknown as Tree, (r) => delete r.samples))).toBe("refused");
    for (const samples of [0, -1, 1.5, MAX_RENDER_SAMPLES + 1, NaN, Infinity, "8", null]) expect(answerTo({ ...render, samples })).toBe("refused");
    for (const job of [-1, MAX_RENDER_ID + 1, 0.5]) expect(answerTo({ ...render, job })).toBe("refused");
    for (const width of [0, 15, MAX_RENDER_SIDE + 1]) expect(answerTo({ ...render, size: { width, height: 90 } })).toBe("refused");
    for (const value of [null, 5, "x", [], {}, { type: "nothing" }, { type: "constructor" }, { type: "__proto__" }]) expect(answerTo(value)).toBe("refused");
  });

  it("take a place and a camera for one picture only, a body that is there in part, and the seed of the noise", () => {
    const own = { ...render, seed: 7, instances: [{ ...scene.instances[0]!, opacity: 0.5 }], camera: scene.camera };
    expect(readToProgram(JSON.parse(JSON.stringify(own)), 0)).toEqual(JSON.parse(JSON.stringify(own)));
    for (const opacity of [-0.1, 1.1, null, "1"]) expect(answerTo({ ...render, instances: [{ ...scene.instances[0]!, opacity }] })).toBe("refused");
    for (const seed of [-1, 0.5, MAX_RENDER_ID + 1]) expect(answerTo({ ...render, seed })).toBe("refused");
    expect(answerTo({ ...render, camera: { ...scene.camera, eye: { x: 0, y: 0 } } })).toBe("refused");
    expect(answerTo({ ...render, instances: Array.from({ length: MAX_RENDER_INSTANCES + 1 }, () => scene.instances[0]!) })).toBe("refused");
    expect(() => readFromProgram({ ...READY, revision: undefined }, 0)).toThrow(RenderProtocolError);
  });

  it("refuse buffers outside of the payload, and a payload where none belongs", () => {
    expect(answerTo(scene, payload.byteLength - 16)).toBe("refused");
    expect(answerTo(changed(scene, (s) => (s.meshes[0]!.positions.offset = 8)), payload.byteLength)).toBe("refused");
    expect(answerTo(changed(scene, (s) => (s.instances[0]!.matrix = [1, 0, 0] as never)), payload.byteLength)).toBe("refused");
    expect(answerTo(changed(scene, (s) => (s.instances = Array.from({ length: MAX_RENDER_INSTANCES + 1 }, () => s.instances[0]!))), payload.byteLength)).toBe("refused");
    expect(answerTo(render, 16)).toBe("refused");
  });

  it("take what a program may say only in its own direction", () => {
    expect(answerTo(READY)).toBe("refused");
    expect(() => readFromProgram(render, 0)).toThrow(RenderProtocolError);
  });
});

describe("the checks over several fields", () => {
  it("see buffers that do not fit their counts, and names of nothing", () => {
    const bad: ((s: SceneMessage) => void)[] = [
      (s) => s.meshes[0]!.vertexCount++,
      (s) => s.meshes[0]!.triangleCount--,
      (s) => (s.meshes[0]!.look = s.looks.length),
      (s) => (s.instances[0]!.mesh = s.meshes.length),
    ];
    checkScene(scene);
    for (const change of bad) expect(() => checkScene(changed(scene, change))).toThrow(RenderProtocolError);
  });

  it("add up what all meshes have together", () => {
    const half = Math.floor(MAX_RENDER_TRIANGLES / 2) + 1;
    const mesh = { ...scene.meshes[0]!, vertexCount: 3, triangleCount: half, positions: { offset: 0, byteLength: 36 }, normals: { offset: 0, byteLength: 36 }, indices: { offset: 0, byteLength: half * 12 } };
    delete mesh.triangleLooks;
    expect(() => checkScene({ meshes: [mesh, mesh], instances: [], looks: scene.looks, textures: [] })).toThrow(/triangles together/);
  });

  it("let every size and shape the user can choose through, and nothing with more pixels than allowed", () => {
    for (const size of RENDER_SIZES)
      for (const aspect of RENDER_ASPECTS) {
        const pixels = pixelsOf(size, aspect);
        expect(() => checkSize(pixels)).not.toThrow();
        for (const quality of RENDER_QUALITIES) expect(() => readToProgram({ ...render, size: pixels, ...QUALITY[quality] }, 0)).not.toThrow();
      }
    expect(() => checkSize({ width: MAX_RENDER_SIDE, height: MAX_RENDER_SIDE })).toThrow(RenderProtocolError);
    expect(pixelsOf("fullHd", "wide")).toEqual({ width: 1920, height: 1080 });
    expect(pixelsOf("fullHd", "portrait")).toEqual({ width: 1080, height: 1350 });
    expect(pixelsOf("wqhd", "wide")).toEqual({ width: 2560, height: 1440 });
    expect(pixelsOf("4k", "wide")).toEqual({ width: 3840, height: 2160 });
    expect([smallerSize("4k"), smallerSize("wqhd"), smallerSize("small")]).toEqual(["wqhd", "fullHd", null]);
    expect(DEFAULT_RENDER_SETUP.aspect).toBe("wide");
  });
});

it("every quality asks for more than the one before", () => {
  const steps = RENDER_QUALITIES.map((q) => QUALITY[q]);
  for (const [i, step] of steps.entries()) {
    if (i === 0) continue;
    expect(step.samples).toBeGreaterThan(steps[i - 1]!.samples);
    expect(step.noiseThreshold).toBeLessThan(steps[i - 1]!.noiseThreshold);
  }
});

it("a storm of broken messages: each is refused with the protocol's error or read, never anything else", () => {
  let seed = 20261224;
  const random = (): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const odd = [null, -1, 1e308, -0, 0.5, "", "x".repeat(5000), [], {}, true, Number.MAX_SAFE_INTEGER, NaN, { offset: 0, byteLength: 2 ** 40 }, "__proto__"];
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const break_ = (value: unknown): unknown => {
    let node = value as Tree;
    for (let depth = 0; depth < 6; depth++) {
      const keys = Object.keys(node);
      if (keys.length === 0) return value;
      const key = pick(keys);
      const child = node[key];
      if (typeof child === "object" && child !== null && random() < 0.75) {
        node = child as Tree;
        continue;
      }
      const what = random();
      if (what < 0.2) delete node[key];
      else if (what < 0.3) node[`${key}2`] = child;
      else node[key] = structuredClone(pick(odd));
      return value;
    }
    return value;
  };
  let refused = 0;
  const other: string[] = [];
  for (let i = 0; i < 20_000; i++) {
    const base = pick([scene, render, { type: "cancel", job: 1 }, READY, { type: "progress", job: 1, phase: "rendering", samples: 1, part: 0.5, seconds: 1 }]);
    const value = break_(structuredClone(base));
    for (const read of [readToProgram, readFromProgram]) {
      try {
        const message = read(value, payload.byteLength);
        if (message.type === "scene") checkScene(message);
      } catch (error) {
        if (error instanceof RenderProtocolError) refused++;
        else other.push(String(error));
      }
    }
  }
  expect(other).toEqual([]);
  expect(refused).toBeGreaterThan(20_000);
});

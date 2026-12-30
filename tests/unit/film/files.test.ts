// The two files of a film are foreign data when they are read back: whatever was changed, cut off or made up is refused before anything is done with it.
import { describe, expect, it } from "vitest";
import { FilmFileError, MOTION_FIRST_BYTES, motionFile, motionFileBytes, motionHeadBytes, readMotionHead, readMotionRecord, readSceneFile, type MotionRecord } from "../../../app/src/film/files.ts";
import { joined, prepared } from "./helpers.ts";

const scene = joined((await prepared()).scene);
const changed = (bytes: Uint8Array, change: (view: DataView, copy: Uint8Array) => void): Uint8Array => {
  const copy = bytes.slice();
  change(new DataView(copy.buffer), copy);
  return copy;
};
/** The same file with another message, as long as it was. */
const withMessage = (change: (message: Record<string, unknown>) => void): Uint8Array => {
  const length = new DataView(scene.buffer).getUint32(8, true);
  const message = JSON.parse(new TextDecoder().decode(scene.subarray(16, 16 + length))) as Record<string, unknown>;
  change(message);
  const text = new TextEncoder().encode(JSON.stringify(message)), start = Math.ceil((16 + length) / 16) * 16, begin = Math.ceil((16 + text.byteLength) / 16) * 16;
  const out = new Uint8Array(begin + scene.byteLength - start);
  out.set(scene.subarray(0, 16));
  new DataView(out.buffer).setUint32(8, text.byteLength, true);
  out.set(text, 16);
  out.set(scene.subarray(start), begin);
  return out;
};

describe("the scene", () => {
  it("comes back as it was written", () => {
    const { message, payload } = readSceneFile(scene);
    expect(message.type).toBe("scene");
    expect(payload.byteLength).toBe(message.meshes.reduce((n, m) => Math.max(n, m.indices.offset + m.indices.byteLength), 0));
    expect(() => readSceneFile(withMessage(() => undefined))).not.toThrow();
  });

  it.each<[string, Uint8Array]>([
    ["nothing", new Uint8Array(0)],
    ["another file", changed(scene, (_, b) => b.fill(65, 0, 8))],
    ["only its beginning", scene.slice(0, 12)],
    ["cut off", scene.slice(0, -4)],
    ["a length beyond its end", changed(scene, (v) => v.setUint32(8, 0xfffffff0, true))],
    ["no JSON", changed(scene, (_, b) => b.fill(0xff, 16, 32))],
    ["a mesh that is not there", withMessage((m) => ((m.instances as { mesh: number }[])[0]!.mesh = 99))],
    ["a mesh beyond the data", withMessage((m) => ((m.meshes as { indices: { offset: number } }[])[0]!.indices.offset = 1 << 28))],
    ["a field nobody knows", withMessage((m) => (m.path = "C:/x"))],
    ["another message", withMessage((m) => (m.type = "render"))],
    ["a number that is none", withMessage((m) => ((m.instances as { matrix: unknown[] }[])[0]!.matrix[3] = null))],
  ])("%s is refused", (_, bytes) => {
    expect(() => readSceneFile(bytes)).toThrow(/film|scene|mesh|matrix/);
  });
});

describe("the motion", () => {
  const camera = { projection: "perspective", eye: { x: 1, y: 2, z: 3 }, forward: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, fovY: 0.6, height: 2, near: 0.01, far: 10, aperture: 0, focus: 1 } as const;
  const matrix = [1, 0, 0, 0.5, 0, 1, 0, 0, 0, 0, 1, 0];
  const moment = (index: number): MotionRecord => ({ camera, instances: [{ there: 1, matrix }, { there: index / 10, matrix }], text: index === 3 ? { index: 1, opacity: 0.5 } : null });
  const file = joined(motionFile(11, [0, 2], moment, 1000));
  const read = (bytes: Uint8Array, index: number) => {
    const head = readMotionHead(bytes.subarray(0, motionHeadBytes(bytes.subarray(0, MOTION_FIRST_BYTES), bytes.byteLength)));
    const { position, length } = head.record(index);
    return readMotionRecord(bytes.subarray(position, position + length), head.meshes);
  };

  it("has the length that was announced, however small the pieces are", () => {
    expect(file.byteLength).toBe(motionFileBytes(11, 2));
    for (const piece of [64, 333, 1e6]) {
      const pieces = [...motionFile(11, [0, 2], moment, piece)].filter((p) => p !== null);
      expect(Math.max(...pieces.map((p) => p.byteLength))).toBeLessThanOrEqual(piece);
      expect(joined(pieces)).toEqual(file);
    }
  });

  it("comes back picture by picture; what is not there is left out, what is half there says so", () => {
    expect(read(file, 0).instances).toEqual([{ mesh: 0, matrix }]);
    expect(read(file, 5).instances).toEqual([{ mesh: 0, matrix }, { mesh: 2, matrix, opacity: 0.5 }]);
    expect(read(file, 10).instances).toEqual([{ mesh: 0, matrix }, { mesh: 2, matrix }]);
    expect(read(file, 3).text).toEqual({ index: 1, opacity: 0.5 });
    expect(read(file, 4)).toMatchObject({ camera, text: null });
  });

  it.each<[string, (view: DataView, copy: Uint8Array) => void]>([
    ["another file", (_, b) => b.fill(65, 0, 8)],
    ["more pictures than it has", (v) => v.setUint32(8, 12, true)],
    ["millions of pictures", (v) => v.setUint32(8, 0xffffffff, true)],
    ["no pictures", (v) => v.setUint32(8, 0, true)],
    ["more parts than it has", (v) => v.setUint32(12, 0xffffffff, true)],
    ["a part that is there more than wholly", (v) => v.setFloat32(24 + 18 * 8, 1.5, true)],
    ["a part that is there by no number", (v) => v.setFloat32(24 + 18 * 8, Number.NaN, true)],
  ])("%s is refused", (_, change) => {
    expect(() => read(changed(file, change), 0)).toThrow(FilmFileError);
  });
});

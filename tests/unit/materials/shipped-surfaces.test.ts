// The surfaces the program ships: the list is valid, every picture is the file the list says it is, and a surface that is used becomes an appearance of the document
// with its pictures.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { surfaceFault } from "../../../app/src/document/surface.ts";
import { pictureHeader, withoutMetadata } from "../../../app/src/materials/picture-file.ts";
import { shippedSurface, shippedSurfaceFiles, shippedSurfaceProblems, shippedSurfaces, shippedSurfaceUrl, takeShippedSurface } from "../../../app/src/materials/shipped-surfaces.ts";
import { ownSurface, takeOwnSurface } from "../../../app/src/materials/own-surface.ts";
import type { PictureTaken } from "../../../app/src/materials/surface-pictures.ts";
import { drawn } from "../../fixtures/surfaces/patterns.ts";

const fileOf = (name: string): Uint8Array => new Uint8Array(readFileSync(join(import.meta.dirname, "../../../app/src/materials/surfaces", name)));
const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

describe("the shipped surfaces", () => {
  it("the list is valid, and every ball and picture has an address", () => {
    const { surfaces } = shippedSurfaces();
    expect(surfaces.length).toBeGreaterThan(20);
    const named = surfaces.flatMap((s) => [s.ball, s.texture.color, s.texture.roughness, s.texture.height]).filter((f) => f !== undefined);
    expect(named.filter((f) => !shippedSurfaceUrl(f))).toEqual([]);
  });

  it("every picture is the file the list describes, and holds nothing but the picture", () => {
    const { pictures } = shippedSurfaces();
    for (const { file, checksum, type, width, height, bytes } of pictures) {
      const b = fileOf(file);
      expect([file, sha(b), b.byteLength, pictureHeader(b)]).toEqual([file, checksum, bytes, { type, width, height }]);
      // The checksum in the document is the one of the list.
      expect(withoutMetadata(b)).toBe(b);
    }
  });

  it("a wrong list is refused with the place of every mistake", () => {
    const list = structuredClone(shippedSurfaces()) as unknown as { surfaces: Record<string, unknown>[]; pictures: Record<string, unknown>[] };
    list.surfaces[0]!.group = "nowhere";
    list.surfaces[1]!.texture = { ...(list.surfaces[1]!.texture as object), color: "gone.jpg", rotation: 400 };
    list.surfaces[2]!.extra = 1;
    list.pictures[0]!.source = {};
    const problems = shippedSurfaceProblems(list, shippedSurfaceFiles()).join("\n");
    for (const part of ["surfaces[0] (", ".group names no group", ".texture.color names no picture", ".texture.rotation", ".extra is not a field", "pictures[0].source"]) expect(problems).toContain(part);
    expect(shippedSurfaceProblems(null, [])).toHaveLength(1);
  });

  const taking = (refuseAt = Infinity) => {
    const release = vi.fn<() => void>();
    let n = 0;
    const take = (file: Uint8Array): Promise<PictureTaken> => {
      if (++n > refuseAt) return Promise.resolve({ ok: false, code: "HC-SURFACE-003" });
      return Promise.resolve({ ok: true, release, picture: { checksum: sha(file), ...pictureHeader(file)!, bytes: file.byteLength } });
    };
    return { release, take };
  };
  const load = (file: string): Promise<Uint8Array> => Promise.resolve(fileOf(file));

  it("one that is used becomes an appearance with its pictures, named in the language", async () => {
    const pictures = taking(), taken = await takeShippedSurface(shippedSurface("carbon")!, pictures, "de", load);
    if (!taken.ok) throw new Error(taken.code);
    expect(taken.surface).toMatchObject({ name: "Carbon glänzend", source: "library", libraryId: "surface/carbon", clearcoat: 1, texture: { tileWidth: 60, relief: 0.12, color: { type: "jpeg" }, height: { type: "jpeg" } } });
    expect(surfaceFault(taken.surface)).toBeNull();
    expect(pictures.release).not.toHaveBeenCalled();
    taken.release();
    expect(pictures.release).toHaveBeenCalledTimes(2);
  });

  it("lets go of what it took when a picture is refused or cannot be read", async () => {
    const refused = taking(1);
    expect(await takeShippedSurface(shippedSurface("oaknatural")!, refused, "en", load)).toMatchObject({ ok: false });
    expect(refused.release).toHaveBeenCalledTimes(1);
    const broken = taking();
    await expect(takeShippedSurface(shippedSurface("oaknatural")!, broken, "en", (f) => (f === "oak-natural.jpg" ? load(f) : Promise.reject(new Error("gone"))))).rejects.toThrow("gone");
    expect(broken.release).toHaveBeenCalledTimes(1);
  });
});

describe("a file of the user as a surface", () => {
  const picture = { checksum: "a".repeat(64), type: "png" as const, width: 200, height: 100, bytes: 9 };
  it("lets go of the picture when no surface comes of it, and holds it when one does", async () => {
    const release = vi.fn<() => void>(), take = (): Promise<PictureTaken> => Promise.resolve({ ok: true, picture, release });
    await expect(takeOwnSurface({ take, all: () => Promise.reject(new Error("no memory")) }, new Uint8Array(), "Mine")).rejects.toThrow("no memory");
    expect(release).toHaveBeenCalledTimes(1);
    expect(await takeOwnSurface({ take, all: () => Promise.resolve(new Map()) }, new Uint8Array(), "Mine")).toMatchObject({ ok: true, surface: { name: "Mine", texture: { color: picture } } });
    expect(release).toHaveBeenCalledTimes(1);
  });
});

it("a surface from pictures of the user: their averages, their shape, a relief only with a height", async () => {
  const at = (c: string) => ({ checksum: c.repeat(64), type: "png" as const, width: 200, height: 100, bytes: 9 });
  const pixels = new Map([["a".repeat(64), drawn(2, 1, (x) => (x < 0.5 ? [255, 255, 255] : [0, 0, 0]))], ["b".repeat(64), drawn(2, 2, () => [51, 51, 51])]]);
  const decoded = { all: () => Promise.resolve(pixels) };
  // Half the light, not half the number.
  expect(await ownSurface({ color: at("a"), roughness: at("b") }, decoded, { name: "Mine", size: 80 })).toEqual({ name: "Mine", baseColor: "#bcbcbc", metalness: 0, roughness: 0.2, source: "custom", texture: { color: at("a"), roughness: at("b"), tileWidth: 80, tileHeight: 40, rotation: 0 } });
  expect((await ownSurface({ height: at("a") }, decoded, { name: "Mine" })).texture).toMatchObject({ tileWidth: 100, relief: 0.5 });
});

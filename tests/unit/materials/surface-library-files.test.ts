// The folder of the shipped surfaces (app/src/materials/surfaces/) beyond what shipped-surfaces.test.ts checks of the list: nothing in it that is not used, small enough to
// ship, named in every language, and every picture with its source.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Names = Record<string, string>;
interface List {
  groups: { key: string; name: Names }[];
  surfaces: { key: string; name: Names; search: Names; texture: { color?: string; roughness?: string; height?: string }; ball: string }[];
  pictures: { file: string; bytes: number; source: { origin: string; title: string; author: string; licence: string; changes: string; url?: string } }[];
}

const folder = new URL("../../../app/src/materials/surfaces/", import.meta.url);
const list = JSON.parse(readFileSync(new URL("surfaces.json", folder), "utf8")) as List;
const LANGUAGES = ["de", "en", "es", "fr", "it", "ru"];

describe("the folder of the shipped surfaces", () => {
  it("holds the pictures and balls that are used, and nothing else", () => {
    const used = new Set(list.surfaces.flatMap(({ texture: t }) => [t.color, t.roughness, t.height]).filter((f) => f !== undefined));
    expect(readdirSync(folder).filter((f) => f !== "balls" && f !== "surfaces.json").sort()).toEqual([...used].sort());
    expect(list.pictures.map((p) => p.file).sort()).toEqual([...used].sort());
    expect(readdirSync(new URL("balls/", folder)).map((f) => `balls/${f}`).sort()).toEqual(list.surfaces.map((s) => s.ball).sort());
  });

  it("stays below 18 MB", () => {
    expect(list.pictures.reduce((sum, p) => sum + p.bytes, 0)).toBeLessThan(18_000_000);
  });

  it("names everything in every language, and no two surfaces alike", () => {
    const texts = [...list.groups.map((g) => g.name), ...list.surfaces.flatMap((s) => [s.name, s.search])];
    expect(texts.filter((t) => LANGUAGES.some((l) => !t[l]?.trim()))).toEqual([]);
    for (const l of LANGUAGES) expect(new Set(list.surfaces.map((s) => s.name[l])).size).toBe(list.surfaces.length);
  });

  it("says where every picture comes from", () => {
    const known = ({ origin, title, author, licence, changes, url }: List["pictures"][number]["source"]): boolean =>
      Boolean(title && author && changes) && (origin === "HalfCube" || (origin === "Poly Haven" && licence === "CC0-1.0" && url!.startsWith("https://polyhaven.com/a/")));
    expect(list.pictures.filter((p) => !known(p.source)).map((p) => p.file)).toEqual([]);
  });
});

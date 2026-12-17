// The picture of an appearance: the ball is drawn in software (a round picture with a see-through outside, the colour in the middle, metal and
// roughness changing the picture), kept per set of values, and drawn by the list, the preview and the dot of the tree as markup. The real canvas and the
// pointer are in a window; here only the markup and the pixels are checked.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { ballOf, lookOf } from "../../../app/src/materials/appearance.ts";
import { clearSphereCache, renderSphere, SPHERE_CACHE_LIMIT, sphereCacheStats, sphereImage, sphereKey } from "../../../app/src/ui/appearance-preview/index.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { AppearanceList } = await load<{ AppearanceList: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/AppearanceList.tsx");
const { AppearanceDot } = await load<{ AppearanceDot: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/AppearanceDot.tsx");
const { AppearancePreview } = await load<{ AppearancePreview: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/appearance-preview/AppearancePreview.tsx");

beforeAll(() => i18n.setLanguage("de"));
beforeEach(() => clearSphereCache());

const brass = { color: "#c8a23a", metalness: 1, roughness: 0.3 };
const plastic = { color: "#c8a23a", metalness: 0, roughness: 0.6 };
const pixel = (p: { width: number; data: Uint8ClampedArray }, x: number, y: number): number[] => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
const sum = (a: number[]): number => a.reduce((n, v) => n + v, 0);

describe("renderSphere", () => {
  it("draws a round picture: see-through in the corners, solid in the middle", () => {
    const p = renderSphere(plastic, 64, "light");
    expect(p.width).toBe(64);
    expect(p.height).toBe(64);
    expect(p.data).toHaveLength(64 * 64 * 4);
    expect(pixel(p, 0, 0)[3]).toBe(0);
    expect(pixel(p, 63, 63)[3]).toBe(0);
    expect(pixel(p, 32, 32)[3]).toBe(255);
  });
  it("is the same picture for the same values, and another one for another value", () => {
    expect([...renderSphere(plastic, 40, "light").data]).toEqual([...renderSphere(plastic, 40, "light").data]);
    expect([...renderSphere(plastic, 40, "light").data]).not.toEqual([...renderSphere(brass, 40, "light").data]);
    expect([...renderSphere(plastic, 40, "light").data]).not.toEqual([...renderSphere({ ...plastic, roughness: 0.1 }, 40, "light").data]);
  });
  it("takes the base colour: a red ball is redder than blue in its middle", () => {
    const red = pixel(renderSphere({ color: "#cc2222", metalness: 0, roughness: 0.6 }, 48, "light"), 24, 24);
    expect(red[0]!).toBeGreaterThan(red[2]!);
    const blue = pixel(renderSphere({ color: "#2222cc", metalness: 0, roughness: 0.6 }, 48, "light"), 24, 24);
    expect(blue[2]!).toBeGreaterThan(blue[0]!);
  });
  it("lets a metal mirror the ground it stands on: lighter below on a light ground than on a dark one", () => {
    const lower = (look: typeof brass, ground: "light" | "dark") => sum(pixel(renderSphere(look, 64, ground), 32, 54).slice(0, 3));
    expect(lower(brass, "light") - lower(brass, "dark")).toBeGreaterThan(60);
  });
});

describe("a ball of glass", () => {
  const glass = { color: "#eef5f8", metalness: 0, roughness: 0.08, seeThrough: "acrylic" as const };
  const { seeThrough: _, ...solid } = glass;
  it("lets its ground show through in the middle and is denser at the rim; the same values without it are a solid ball", () => {
    const p = renderSphere(glass, 64, "light");
    const middle = pixel(p, 32, 32)[3]!, rim = pixel(p, 2, 32)[3]!;
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(150);
    expect(rim).toBeGreaterThan(middle + 40);
    expect(pixel(renderSphere(solid, 64, "light"), 32, 32)[3]).toBe(255);
  });
  it("shows the light of the upper left as a spot with an edge, and as a soft glow in a frosted one", () => {
    const steepest = (roughness: number): number => {
      const p = renderSphere({ ...glass, roughness }, 92, "dark");
      const row = Array.from({ length: 45 }, (_, i) => sum(pixel(p, 15 + i, 31).slice(0, 3)) * (pixel(p, 15 + i, 31)[3]! / 255));
      return Math.max(...row.slice(1).map((v, i) => Math.abs(v - row[i]!)));
    };
    expect(steepest(0.04)).toBeGreaterThan(4 * steepest(0.7));
  });
  it("tells glass from acrylic by the rim, and is another picture in the cache than the solid ball", () => {
    const rim = (seeThrough: "glass" | "acrylic") => pixel(renderSphere({ ...glass, seeThrough }, 92, "dark"), 2, 46);
    expect(rim("glass")[1]! - rim("glass")[0]!).toBeGreaterThan(20);
    expect(sum(rim("acrylic").slice(0, 3))).toBeGreaterThan(sum(rim("glass").slice(0, 3)));
    expect(sphereKey(glass, 30, "light")).not.toBe(sphereKey(solid, 30, "light"));
  });
});

describe("the cache of pictures", () => {
  it("draws a set of values once", () => {
    sphereImage(plastic, 60, "light");
    sphereImage(plastic, 60, "light");
    sphereImage({ ...plastic, color: "#C8A23A" }, 60, "light");
    expect(sphereCacheStats()).toEqual({ drawn: 1, kept: 1 });
    sphereImage(plastic, 60, "dark");
    sphereImage(plastic, 24, "light");
    expect(sphereCacheStats()).toEqual({ drawn: 3, kept: 3 });
  });
  it("treats values that differ by less than a hundredth as one", () => {
    sphereImage({ ...plastic, roughness: 0.601 }, 24, "light");
    sphereImage({ ...plastic, roughness: 0.604 }, 24, "light");
    expect(sphereCacheStats().drawn).toBe(1);
    expect(sphereKey({ ...plastic, roughness: 0.601 }, 24, "light")).toBe(sphereKey({ ...plastic, roughness: 0.604 }, 24, "light"));
  });
  it("keeps a limited number and lets the least recently used one go first", () => {
    for (let i = 0; i < SPHERE_CACHE_LIMIT + 5; i++) sphereImage({ ...plastic, roughness: (i % 100) / 100, metalness: Math.floor(i / 100) / 10 }, 8, "light");
    expect(sphereCacheStats().kept).toBe(SPHERE_CACHE_LIMIT);
  });
});

const rows = [
  { value: "doc:y1", name: "Messing", look: lookOf({ baseColor: "#c8a23a", metalness: 1, roughness: 0.3 }), ball: ballOf(lookOf({ baseColor: "#c8a23a", metalness: 1, roughness: 0.3 })), own: true, usage: 3 },
  { value: "doc:y2", name: "Rot", look: lookOf({ baseColor: "#c0392b", metalness: 0, roughness: 0.6 }), ball: ballOf(lookOf({ baseColor: "#c0392b", metalness: 0, roughness: 0.6 })), own: false, usage: 1 },
];
const libraryRow = { value: "lib:alu", name: "Aluminium", look: lookOf({ baseColor: "#bcc2c8", metalness: 0.9, roughness: 0.4 }), ball: ballOf(lookOf({ baseColor: "#bcc2c8", metalness: 0.9, roughness: 0.4 })), own: false, usage: 0 };
const list = (props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(AppearanceList, {
      groups: { document: rows, library: [libraryRow] },
      query: "",
      value: "doc:y2",
      onChange: () => undefined,
      previewLook: rows[1]!.look,
      previewName: "Rot",
      previewFrom: "document",
      note: null,
      ...props,
    }),
  );

describe("the list of the dialog", () => {
  it("shows the entry none first and every row with a ball and its name, the chosen one selected", () => {
    const html = list();
    expect(html.indexOf('data-value="none"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-value="none"')).toBeLessThan(html.indexOf('data-value="doc:y1"'));
    expect(html).toContain("Keine eigene Darstellung");
    expect(html).toContain("Messing");
    expect(html).toMatch(/aria-selected="true"[^>]*data-value="doc:y2"/);
    expect(html.match(/aria-selected="false"/g)).toHaveLength(3);
    expect(html).toContain('role="listbox"');
  });
  it("heads the two groups with their counts and puts the document's before the library's", () => {
    const html = list();
    expect(html).toMatch(/Im Dokument<span[^>]*>2<\/span>/);
    expect(html).toMatch(/Bibliothek<span[^>]*>1<\/span>/);
    expect(html.indexOf("appearance-group-document")).toBeLessThan(html.indexOf("appearance-group-library"));
    expect(html.indexOf('data-value="doc:y2"')).toBeLessThan(html.indexOf('data-value="lib:alu"'));
  });
  it("writes under each name its metalness and roughness, marks the user's own entries and says how many bodies use an entry", () => {
    const html = list();
    expect(html).toContain("Metallisch 100 % · Rauheit 30 %");
    expect(html).toContain("Metallisch 0 % · Rauheit 60 %");
    expect(html.match(/>Eigene</g)).toHaveLength(1);
    expect(html).toContain("3 Körper");
    expect(html).toContain("1 Körper");
  });
  it("says why a group is empty and what a search without a hit means, and shows the note of the entry none", () => {
    const empty = list({ groups: { document: [], library: [] }, value: "none", previewLook: null, previewName: "Keine eigene Darstellung", previewFrom: "none", note: "Die Fläche folgt wieder dem Körper." });
    expect(empty).toContain("Das Dokument hat noch keine Darstellung.");
    expect(empty).toContain("Keine Treffer.");
    expect(empty).toContain("Die Fläche folgt wieder dem Körper.");
    expect(empty).toContain("data-empty");
    const miss = list({ groups: { document: [], library: [] }, query: "zzz" });
    expect(miss).toContain("Nichts gefunden für „zzz“");
    expect(miss).not.toContain("appearance-group-document");
  });
  it("shows the three values of the chosen look under the preview, and the dashes with nothing chosen", () => {
    expect(list()).toContain("#C0392B");
    const nothing = list({ value: "", previewLook: null, previewName: null, previewFrom: "nothing" });
    expect(nothing).toContain("Nichts gewählt");
    expect(nothing).toContain("Wähle eine Darstellung aus der Liste");
    expect(nothing).toContain("–");
  });
  it("puts only one row in the tab order", () => {
    expect(list().match(/tabindex="0"/g)).toHaveLength(1);
    expect(list({ value: "" }).match(/tabindex="0"/g)).toHaveLength(1);
  });
});

describe("the preview", () => {
  it("shows two patches, the name and the three values", () => {
    const html = renderToStaticMarkup(createElement(AppearancePreview, { look: brass, name: "Messing" }));
    expect(html).toContain('data-testid="appearance-patch-light"');
    expect(html).toContain('data-testid="appearance-patch-dark"');
    expect(html).toContain("Messing");
    expect(html).toContain("#C8A23A");
    expect(html).toContain("100 %");
    expect(html).toContain("30 %");
  });
  it("shows dashes and the empty ring when nothing is chosen", () => {
    const html = renderToStaticMarkup(createElement(AppearancePreview, { look: null, name: null }));
    expect(html).toContain("Nichts gewählt");
    expect(html).toContain("–");
    expect(html).toContain("data-empty");
  });
});

describe("the dot of a tree row", () => {
  const row = (appearance: unknown) => ({ id: "body:b1", kind: "body", label: "Deckel", depth: 2, hasChildren: false, expanded: false, appearance });
  it("keeps its room without a ball for a body that has no appearance", () => {
    const html = renderToStaticMarkup(createElement(AppearanceDot, { row: row(undefined) }));
    expect(html).toContain('data-testid="tree-dot-body:b1"');
    expect(html).toContain("data-empty");
    expect(html).not.toContain("<canvas");
  });
  it("draws a ball in the body's colour and names the appearance for screen readers", () => {
    const html = renderToStaticMarkup(createElement(AppearanceDot, { row: row({ look: brass, name: "Messing", fromMaterial: false, faces: 0, material: null }) }));
    expect(html).toContain("<canvas");
    expect(html).toContain('data-color="#c8a23a"');
    expect(html).toContain("Darstellung: Messing");
  });
  it("dims a ball together with a row that is covered and keeps the ring for a body with painted faces only", () => {
    const dim = renderToStaticMarkup(createElement(AppearanceDot, { row: { ...row({ look: brass, name: "Messing", fromMaterial: false, faces: 0, material: null }), eye: { shown: false, covered: true } } }));
    expect(dim).toContain("opacity-55");
    const faces = renderToStaticMarkup(createElement(AppearanceDot, { row: row({ look: null, name: null, fromMaterial: false, faces: 2, material: null }) }));
    expect(faces).toContain("data-faces=\"2\"");
    expect(faces).toContain("data-empty");
  });
});

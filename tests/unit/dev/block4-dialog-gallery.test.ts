// The gallery of the function dialogs (dev demo ?demo=block4): every dialog in every state a person can reach draws in both languages, and the rows
// that belong to one mode of a function (a full turn has no angle, a fixed sweep no twist, no rails without the rail guide, no depth until it is
// switched on) take no room while the mode is another: they are not drawn at all, where only a row that comes and goes while the user types keeps
// its room unseen. The look itself (clipping, the room of the rows) is measured in the browser with the gallery; this test keeps the structure.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { PATTERN_GLYPH } from "../../../app/src/steps/pattern/glyphs.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { galleryDialog, galleryDialogIds, galleryVariantNames } = await load<{
  galleryDialog: (id: string, variant: string, ctx: { doc: unknown; language: "de" | "en" }) => ReactNode;
  galleryDialogIds: readonly string[];
  galleryVariantNames: (id: string) => readonly string[];
}>("../../../app/src/dev/block4-dialogs/registry.tsx");
const { galleryDocument } = await load<{ galleryDocument: () => unknown }>("../../../app/src/dev/block4-dialogs-demo.tsx");

const html = (id: string, variant: string, language: "de" | "en"): string => {
  i18n.setLanguage(language);
  return renderToStaticMarkup(createElement("div", null, galleryDialog(id, variant, { doc: galleryDocument(), language })));
};
/** The markup without the invisible copies that hold room (data-reserve): the message texts, and the longest entry in front of the chosen one of a selection field. What is left is the rows. */
const withoutReserve = (markup: string): string => markup.replace(/<span[^>]*data-reserve="[^"]*"[^>]*><\/span>/g, "").replace(/<span data-reserve="[^"]*"[^>]*>/g, "<span>");
const has = (markup: string, testId: string): boolean => markup.includes(`data-testid="${testId}"`);
// The load of the components through a variable path (see above) also serves the glyph and the card.
const { Glyph } = await load<{ Glyph: (props: { name: string }) => ReactNode }>("../../../app/src/ui/Glyph.tsx");
const { UnlinkCardView } = await load<{ UnlinkCardView: (props: { label: string; hint: string; onUnlink: () => void }) => ReactNode }>("../../../app/src/screens/sketch/project/UnlinkCard.tsx");
const glyphMarkup = (name: string): string => renderToStaticMarkup(createElement(Glyph, { name }));
/** The names of the rows of a dialog (the label spans of the frame) in the order they stand. */
const rowNames = (markup: string): string[] => [...markup.matchAll(/<span class="[^"]*text-\[12px\] font-medium text-muted[^"]*"(?: data-row-label="")?>([^<]+)<\/span>/g)].map((m) => m[1]!.replaceAll("\u00AD", ""));

describe("the gallery of the function dialogs", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("draws every dialog in every state, in German and in English", () => {
    expect(galleryDialogIds.length).toBeGreaterThanOrEqual(18);
    for (const language of ["de", "en"] as const) {
      for (const id of galleryDialogIds) {
        const variants = galleryVariantNames(id);
        expect(variants.length, `${id} has a state`).toBeGreaterThan(0);
        for (const variant of variants) expect(has(html(id, variant, language), `${id}-dialog`), `${id}:${variant} (${language})`).toBe(true);
      }
    }
  });

  it("revolve: the angles belong to the extent, a full turn has none and the second only exists for two sides", () => {
    for (const language of ["de", "en"] as const) {
      const angle = html("revolve", "angle", language);
      expect(has(angle, "revolve-angle")).toBe(true);
      expect(has(angle, "revolve-angle2")).toBe(false);
      expect(has(html("revolve", "fullTurn", language), "revolve-angle")).toBe(false);
      const two = html("revolve", "twoSides", language);
      expect(has(two, "revolve-angle")).toBe(true);
      expect(has(two, "revolve-angle2")).toBe(true);
    }
  });

  it("sweep: a fixed orientation has no twist row", () => {
    expect(has(html("sweep", "path", "de"), "sweep-twist")).toBe(true);
    expect(has(html("sweep", "fixed", "de"), "sweep-twist")).toBe(false);
    expect(has(html("sweep", "fixed", "de"), "sweep-scale")).toBe(true);
  });

  it("rib and web: the depth row opens when the depth is limited and keeps no empty room before", () => {
    for (const type of ["rib", "web"] as const) {
      const off = html(type, type, "de");
      const on = html(type, "depth", "de");
      expect(has(off, `${type}-depth`)).toBe(false);
      expect(has(on, `${type}-depth`)).toBe(true);
      expect(withoutReserve(off)).not.toContain("invisible");
    }
  });

  it("loft: the rail rows exist only for the rail guide", () => {
    const free = html("loft", "none", "de");
    expect(has(free, "loft-rail1")).toBe(false);
    expect(has(free, "loft-active-rail1")).toBe(false);
    const rails = html("loft", "rails", "de");
    expect(has(rails, "loft-rail1")).toBe(true);
    expect(has(rails, "loft-active-rail1")).toBe(true);
    expect(withoutReserve(free)).not.toContain("invisible");
  });

  it("the bodies a join goes to stand under their question, for every dialog that has them", () => {
    const join = html("mirror", "join", "de");
    expect(join).toContain('<span class="mb-1 block text-[12px] font-medium text-muted">Körper, mit dem verbunden wird</span>');
    expect(html("coil", "join", "de")).toContain("Körper, mit dem verbunden wird</span>");
  });

  it("coil: the type is a connected vertical list of four choices that are all there at once (no select), with the ids coil-type-*", () => {
    for (const language of ["de", "en"] as const) {
      const spiral = html("coil", "spiral", language);
      for (const id of ["revolutionsHeight", "revolutionsPitch", "heightPitch", "spiral"]) expect(has(spiral, `coil-type-${id}`), `type ${id}`).toBe(true);
      expect(has(spiral, "coil-type")).toBe(false);
      expect(spiral).toContain('aria-orientation="vertical"');
      expect(spiral).toContain("data-tall");
      // The same four rows of numbers in every type: nothing moves when the type changes.
      expect(rowNames(html("coil", "revolutionsHeight", language)).length).toBe(rowNames(spiral).length);
    }
  });

  it("thread: a thread over the whole face has no length, offset or start; a partial one has", () => {
    const full = html("thread", "bolt", "de");
    for (const id of ["thread-length", "thread-offset", "thread-reversed"]) expect(has(full, id), `row ${id}`).toBe(false);
    const part = html("thread", "partial", "de");
    for (const id of ["thread-length", "thread-offset", "thread-reversed"]) expect(has(part, id), `row ${id}`).toBe(true);
    expect(withoutReserve(full)).not.toContain("invisible");
  });

  it("hole: the rows of the other place and the clearance of a threaded hole are not drawn", () => {
    const points = html("hole", "points", "de");
    expect(has(points, "hole-points")).toBe(true);
    for (const id of ["hole-face", "hole-edge1", "hole-edge2", "hole-distance1", "hole-distance2"]) expect(has(points, id), `row ${id}`).toBe(false);
    const face = html("hole", "face", "de");
    expect(has(face, "hole-points")).toBe(false);
    for (const id of ["hole-face", "hole-edge1", "hole-edge2"]) expect(has(face, id), `row ${id}`).toBe(true);
    expect(html("hole", "threaded", "de")).not.toContain("hole-fit-");
    expect(points).toContain("hole-fit-");
    // The body a hole is drilled into is asked for as that, not as a body "to join to".
    expect(points).toContain("Körper, in den gebohrt wird");
    expect(html("hole", "points", "en")).toContain("Body to drill into");
  });

  it("pipe: the wall row opens with the hollow tick and keeps no empty room before", () => {
    const solid = html("pipe", "circular", "de");
    expect(has(solid, "pipe-wall")).toBe(false);
    expect(withoutReserve(solid)).not.toContain("invisible");
    expect(has(html("pipe", "hollow", "de"), "pipe-wall")).toBe(true);
  });

  it("no dialog shows two rows with the same name, in German or in English (box: the side of the height is 'Richtung', not 'Höhe' again)", () => {
    for (const language of ["de", "en"] as const) {
      for (const id of galleryDialogIds) {
        for (const variant of galleryVariantNames(id)) {
          const names = rowNames(html(id, variant, language));
          expect(new Set(names).size, `${id}:${variant} (${language}): ${names.join(" | ")}`).toBe(names.length);
        }
      }
    }
    const box = html("box", "box", "de");
    expect(box.indexOf('data-testid="box-symmetric"')).toBeLessThan(box.indexOf('data-testid="box-height"'));
    expect(box.indexOf('data-testid="box-depth"')).toBeLessThan(box.indexOf('data-testid="box-symmetric"'));
  });

  it("the long German names may break at a soft hyphen in the 78 px column, and the English ones carry none", () => {
    const soft = "\u00AD";
    for (const [dialog, variant, word] of [
      ["thread", "bolt", "Nenn"],
      ["thread", "bolt", "Kern"],
      ["thread", "bolt", "Toleranz"],
      ["hole", "counterbore", "Senk"],
      ["torus", "torus", "Ring"],
      ["torus", "torus", "Röhren"],
      ["emboss", "emboss", "Skizzen"],
    ] as const) {
      expect(html(dialog, variant, "de"), `${dialog}: ${word}`).toContain(`${word}${soft}`);
      expect(html(dialog, variant, "en")).not.toContain(soft);
    }
    // With the hyphens taken out the words are the words they were.
    expect(rowNames(html("thread", "bolt", "de"))).toEqual(expect.arrayContaining(["Nenndurchmesser", "Kerndurchmesser", "Toleranzklasse"]));
  });

  it("the extent row of a thread and of a rib or web is not named like the length row beneath it", () => {
    expect(rowNames(html("thread", "partial", "de"))).toEqual(expect.arrayContaining(["Ausdehnung", "Länge"]));
    expect(rowNames(html("thread", "partial", "en"))).toEqual(expect.arrayContaining(["Extent", "Length"]));
    expect(rowNames(html("rib", "depth", "de"))).toEqual(expect.arrayContaining(["Ausdehnung", "Tiefe"]));
    expect(rowNames(html("web", "depth", "en"))).toEqual(expect.arrayContaining(["Extent", "Depth"]));
  });

  it("every dialog of the second block has the symbol of its function in its header, never the generic body", () => {
    const generic = glyphMarkup("body");
    const header = (markup: string): string => /<h2[^>]*><span class="text-\[18px\]">(<svg[\s\S]*?<\/svg>)<\/span>/.exec(markup)?.[1] ?? "";
    for (const [dialog, variant] of [["coil", "spiral"], ["pipe", "circular"], ["sweep", "path"], ["pattern", "rows"], ["pattern", "circular"], ["pattern", "path"]] as const) {
      expect(header(html(dialog, variant, "de")), `${dialog}:${variant}`).not.toBe("");
      expect(header(html(dialog, variant, "de")), `${dialog}:${variant}`).not.toBe(generic);
    }
    // A pattern dialog follows its layout: three layouts, three symbols.
    const heads = ["rows", "circular", "path"].map((variant) => header(html("pattern", variant, "de")));
    expect(new Set(heads).size).toBe(3);
    expect(heads[0]).toBe(glyphMarkup(PATTERN_GLYPH.rectangular));
    expect(heads[1]).toBe(glyphMarkup(PATTERN_GLYPH.circular));
    expect(heads[2]).toBe(glyphMarkup(PATTERN_GLYPH.path));
    expect(header(html("coil", "spiral", "de"))).toBe(glyphMarkup("fnCoil"));
    expect(header(html("pipe", "circular", "de"))).toBe(glyphMarkup("fnPipe"));
    expect(header(html("sweep", "path", "de"))).toBe(glyphMarkup("fnSweep"));
  });
});

describe("the card \"Verknüpfung lösen\" of the sketch column", () => {
  it("is one card with the frame of the tool switches and one frameless button over its whole area (no frame inside a frame)", () => {
    const markup = renderToStaticMarkup(createElement(UnlinkCardView, { label: "Verknüpfung lösen", hint: "Macht die projizierte Geometrie zu eigener Geometrie.", onUnlink: () => undefined }));
    expect(markup).toContain('data-testid="sketch-unlink"');
    expect(markup).toContain('data-testid="sketch-unlink-button"');
    expect(markup).toContain("Verknüpfung lösen");
    expect(markup.match(/border-line-strong/g)).toHaveLength(1);
    // The hint is our own tooltip, not the browser's title.
    expect(markup).toContain('data-tip="Macht die projizierte Geometrie zu eigener Geometrie."');
    expect(markup).not.toContain("title=");
    // The same text size and the accent symbol of the hint line and the switches card.
    expect(markup).toContain("text-[12.5px]");
    expect(markup).toContain("text-primary");
  });
});

// The menus of the navigation bar as data: which entries they offer, in which order, with which icon and texts, and how the
// arrow keys move through them.
import { describe, expect, it } from "vitest";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { displayEntries, entryOf, nextMenuIndex, openMenuKeys, orbitEntries, projectionEntries } from "../../../app/src/screens/main/nav-menu-model.ts";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";
import { displayStyles } from "../../../app/src/viewport/types.ts";

const text = (lang: "de" | "en", key: MessageKey): string => lookup(catalogues[lang], key);

describe("the display menu", () => {
  it("offers the six display styles of the viewport in the order the viewport lists them", () => {
    expect(displayEntries.map((e) => e.value)).toEqual([...displayStyles]);
  });

  it("names them as decided, in German", () => {
    expect(displayEntries.map((e) => text("de", e.label))).toEqual([
      "Schattiert",
      "Schattiert mit verdeckten Kanten",
      "Schattiert mit sichtbaren Kanten",
      "Drahtgitter",
      "Drahtgitter mit verdeckten Kanten",
      "Drahtgitter, nur sichtbare Kanten",
    ]);
  });

  it('"shaded" is the style without edges and "shadedEdges" the one with visible edges (the old "shaded" drew the edges)', () => {
    expect(text("de", entryOf(displayEntries, "shaded").label)).toBe("Schattiert");
    expect(text("de", entryOf(displayEntries, "shadedEdges").label)).toBe("Schattiert mit sichtbaren Kanten");
    expect(text("en", entryOf(displayEntries, "shadedEdges").label)).toBe("Shaded with visible edges");
  });

  it("offers orthographic (the start value) and perspective as the second group", () => {
    expect(projectionEntries.map((e) => [e.value, text("de", e.label)])).toEqual([
      ["orthographic", "Orthografisch"],
      ["perspective", "Perspektivisch"],
    ]);
  });
});

describe("the orbit menu", () => {
  it("offers free orbiting first and the fixed up axis (the viewport's turntable) second, each with its explanation", () => {
    expect(orbitEntries.map((e) => [e.value, text("de", e.label), e.hint ? text("de", e.hint) : null])).toEqual([
      ["free", "Frei drehen", "In jede Richtung, auch über Kopf"],
      ["turntable", "Drehen mit fester Hochachse", "Z bleibt senkrecht, der Horizont waagrecht"],
    ]);
  });
});

describe("icons and texts", () => {
  const entries = [...displayEntries, ...projectionEntries, ...orbitEntries];

  it("every entry has a glyph that exists", () => {
    for (const e of entries) expect(glyphData).toHaveProperty(e.glyph);
  });

  it("every entry's texts exist in German and English", () => {
    for (const e of entries) {
      for (const key of [e.label, ...(e.hint ? [e.hint] : [])]) {
        expect(text("de", key)).not.toBe("");
        expect(text("en", key)).not.toBe("");
      }
    }
  });

  it("looking an unknown value up is an error, not a silent first entry", () => {
    expect(() => entryOf(orbitEntries, "trackball" as "free")).toThrow(/no entry/);
  });
});

describe("keyboard movement in a menu", () => {
  it("Down and Up move and wrap at both ends", () => {
    expect(nextMenuIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextMenuIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextMenuIndex("ArrowUp", 2, 3)).toBe(1);
  });

  it("from no focus Down takes the first and Up the last entry; Home and End jump to the ends", () => {
    expect(nextMenuIndex("ArrowDown", -1, 8)).toBe(0);
    expect(nextMenuIndex("ArrowUp", -1, 8)).toBe(7);
    expect(nextMenuIndex("Home", 4, 8)).toBe(0);
    expect(nextMenuIndex("End", 4, 8)).toBe(7);
  });

  it("any other key, and an empty menu, do nothing", () => {
    expect(nextMenuIndex("Enter", 1, 3)).toBeNull();
    expect(nextMenuIndex("a", 1, 3)).toBeNull();
    expect(nextMenuIndex("ArrowDown", 0, 0)).toBeNull();
  });

  it("Up and Down open a menu from its button", () => {
    expect(openMenuKeys).toEqual(["ArrowUp", "ArrowDown"]);
  });
});

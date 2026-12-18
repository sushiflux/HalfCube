// The state of the manual panel: opening, the book's three answers, the section the reader is at, the stored width and the address.
import { describe, expect, it } from "vitest";
import { createHelpStore, HELP_WIDTH, panelWidthFor, readWidth, sectionOf } from "../../../app/src/help/help-store.ts";

function make(initial?: string, stored?: string) {
  const prefs = new Map<string, string>(stored === undefined ? [] : [["help.width", stored]]);
  const written: (string | null)[] = [];
  const store = createHelpStore({
    preferences: { get: (key: string) => prefs.get(key), set: (key: string, value: string) => void prefs.set(key, value) },
    initialAnchor: initial,
    persistAnchor: (anchor) => void written.push(anchor),
  });
  return { store, prefs, written };
}

describe("the book and F1", () => {
  it("closed it opens at the section of the moment, open at another section it jumps there, open there already it closes", () => {
    const { store } = make();
    expect(store.get().open).toBe(false);
    expect(store.press("s-4-6")).toBe("opened");
    expect(store.get()).toMatchObject({ open: true, anchor: "s-4-6", shown: "s-4-6" });
    store.reportShown("s-9-1");
    expect(store.press("s-4-6")).toBe("jumped");
    expect(store.get()).toMatchObject({ open: true, shown: "s-4-6" });
    expect(store.press("s-4-6")).toBe("closed");
    expect(store.get().open).toBe(false);
  });

  it("every request to show a section counts, so the same section can be asked for again", () => {
    const { store } = make();
    store.openAt("s-4-6");
    const first = store.get().jump;
    store.openAt("s-4-6");
    expect(store.get().jump).toBe(first + 1);
  });

  it("the panel never moves by itself: what the reader reads is only reported, and the jump counter stays", () => {
    const { store } = make();
    store.openAt("s-4-6");
    const jump = store.get().jump;
    store.reportShown("s-5-2");
    expect(store.get()).toMatchObject({ shown: "s-5-2", anchor: "s-4-6", jump });
  });

  it("a paragraph anchor of a section counts as that section (s-7-12--rest is in s-7-12), a neighbour does not", () => {
    expect(sectionOf("s-7-12--rest")).toBe("s-7-12");
    expect(sectionOf("s-7-1")).not.toBe(sectionOf("s-7-12"));
  });
});

describe("the address", () => {
  it("a reload with an open section opens the panel there", () => {
    const { store } = make("s-7-12");
    expect(store.get()).toMatchObject({ open: true, shown: "s-7-12" });
  });

  it("opening and closing, and what the reader moves to, are written into the address; closing clears it", () => {
    const { store, written } = make();
    store.openAt("s-4-6");
    store.reportShown("s-5-2");
    store.close();
    expect(written).toEqual(["s-4-6", "s-5-2", null]);
  });
});

describe("the width", () => {
  it("starts at the standard, reads a stored width and ignores nonsense", () => {
    expect(make().store.get().width).toBe(HELP_WIDTH.initial);
    expect(make(undefined, "512").store.get().width).toBe(512);
    for (const bad of ["x", "10", "5000", "-400", ""]) expect(readWidth(bad)).toBe(HELP_WIDTH.initial);
  });

  it("is clamped, stored once dragging ends and remembered", () => {
    const { store, prefs } = make();
    store.setWidth(9999, { persist: false });
    expect(store.get().width).toBe(HELP_WIDTH.max);
    expect(prefs.has("help.width")).toBe(false);
    store.setWidth(100, { persist: false });
    expect(store.get().width).toBe(HELP_WIDTH.min);
    store.commitWidth();
    expect(prefs.get("help.width")).toBe(String(HELP_WIDTH.min));
  });

  it("leaves the view its room in a small window", () => {
    expect(panelWidthFor(600, 1600)).toBe(600);
    const narrow = panelWidthFor(600, 900);
    expect(900 - narrow).toBeGreaterThanOrEqual(400);
    expect(narrow).toBeGreaterThanOrEqual(HELP_WIDTH.min);
  });
});

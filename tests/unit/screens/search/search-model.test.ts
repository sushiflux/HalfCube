// The command search's rules (E139, mockup 43): how a typed text is matched and marked, the order of the list, the key S and where the list opens. Pure
// (search-model.ts); the window and the keys it listens to are in tests/e2e/specs/command-search.spec.ts.
import { describe, expect, it } from "vitest";
import {
  SEARCH_MARGIN_PX,
  SEARCH_WIDTH_PX,
  flatHits,
  isSearchKey,
  markParts,
  matchName,
  placeAtField,
  placeAtPointer,
  queryWords,
  searchList,
  stepSelection,
  type SearchEntry,
  type SearchKeyContext,
  type SearchKeyEvent,
} from "../../../../app/src/screens/main/search/search-model.ts";

const entry = (id: string, name: string, over: Partial<SearchEntry> = {}): SearchEntry => ({
  id,
  kind: "tool",
  glyph: "check",
  name,
  where: "Körper › Ändern",
  unavailable: null,
  run: () => undefined,
  ...over,
});

describe("matching", () => {
  it("every word of the text is the start of a word of the name; capitals and accents do not matter", () => {
    expect(matchName("Verrunden", "ver")?.spans).toEqual([[0, 3]]);
    expect(matchName("Verrunden", "VERR")?.spans).toEqual([[0, 4]]);
    expect(matchName("Drücken/Ziehen", "druck")?.spans).toEqual([[0, 5]]);
    expect(matchName("Drücken/Ziehen", "zie")?.spans).toEqual([[8, 11]]);
    expect(matchName("Materialien verwalten…", "ma ver")?.spans).toEqual([
      [0, 2],
      [12, 15],
    ]);
    expect(matchName("Materialien verwalten…", "ver ma")?.spans).toEqual([
      [0, 2],
      [12, 15],
    ]);
  });

  it("a text in the middle of a word is no match, and neither is a word the name does not have", () => {
    expect(matchName("Verrunden", "run")).toBeNull();
    expect(matchName("Verrunden", "zirkel")).toBeNull();
    expect(matchName("Verrunden", "ver x")).toBeNull();
  });

  it("each word of the text needs a word of its own in the name, and a first choice that leaves a later word without one is given up", () => {
    expect(matchName("Verrunden", "ver ver")).toBeNull();
    expect(matchName("Verbinden vorne", "v ve")?.spans).toEqual([
      [0, 2],
      [10, 11],
    ]);
  });

  it("no text matches everything with nothing marked; a text without a letter or digit matches nothing", () => {
    expect(matchName("Verrunden", "")).toEqual({ spans: [], first: 0 });
    expect(matchName("Verrunden", "  ")).toEqual({ spans: [], first: 0 });
    expect(matchName("Verrunden", "…")).toBeNull();
    expect(queryWords(" Ver  runden… ")).toEqual(["ver", "runden"]);
  });

  it("the position of the first matched word tells how close the match is", () => {
    expect(matchName("Materialien verwalten", "mat")?.first).toBe(0);
    expect(matchName("Materialien verwalten", "ver")?.first).toBe(1);
  });

  it("marks the matched parts of the name, letter for letter", () => {
    const parts = markParts("Materialien verwalten…", matchName("Materialien verwalten…", "ma ver")!.spans);
    expect(parts).toEqual([
      { text: "Ma", marked: true },
      { text: "terialien ", marked: false },
      { text: "ver", marked: true },
      { text: "walten…", marked: false },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe("Materialien verwalten…");
    expect(markParts("Linie", [])).toEqual([{ text: "Linie", marked: false }]);
  });

  it("an accent is folded one letter to one letter, so the marks stay on the right letters", () => {
    expect(markParts("Größe ändern", matchName("Größe ändern", "gro aend")?.spans ?? [])).toEqual([{ text: "Größe ändern", marked: false }]);
    expect(markParts("Änderung", matchName("Änderung", "ande")!.spans)).toEqual([
      { text: "Ände", marked: true },
      { text: "rung", marked: false },
    ]);
  });
});

describe("the list", () => {
  const entries = [
    entry("tool:fillet", "Verrunden"),
    entry("tool:move", "Verschieben"),
    entry("tool:joint", "Verbindung"),
    entry("tool:materials", "Materialien verwalten…", { where: "Werkzeuge › Material" }),
    entry("menu:save", "Speichern", { kind: "menu", where: "Datei" }),
    entry("menu:saveAs", "Speichern unter…", { kind: "menu", where: "Datei" }),
    entry("setting:wheelZoom", "Zoomrichtung des Mausrads", { kind: "setting", where: "Einstellungen › Navigation" }),
    entry("setting:orbit", "Drehen um den Punkt unter dem Mauszeiger", { kind: "setting", where: "Einstellungen › Navigation" }),
  ];
  const ids = (groups: ReturnType<typeof searchList>) => flatHits(groups).map((h) => h.entry.id);

  it("an empty text lists the recently used entries only, newest first; an id that is not in the catalogue is left out", () => {
    const groups = searchList(entries, "", ["tool:materials", "tool:gone", "tool:fillet"]);
    expect(groups.map((g) => g.id)).toEqual(["recent"]);
    expect(ids(groups)).toEqual(["tool:materials", "tool:fillet"]);
    expect(flatHits(groups).every((h) => h.recent)).toBe(true);
    expect(searchList(entries, "", [])).toEqual([]);
  });

  it("a text lists what matches, in groups: commands, menu, settings", () => {
    expect(searchList(entries, "s", []).map((g) => g.id)).toEqual(["menu"]);
    expect(searchList(entries, "m", []).map((g) => g.id)).toEqual(["tool", "setting"]);
    expect(searchList(entries, "u", []).map((g) => g.id)).toEqual(["menu", "setting"]);
    expect(ids(searchList(entries, "maus", []))).toEqual(["setting:wheelZoom", "setting:orbit"]);
  });

  it("in a group the recently used stand first (newest first), then the text at the start of the name, then the catalogue's order", () => {
    expect(ids(searchList(entries, "ver", []))).toEqual(["tool:fillet", "tool:move", "tool:joint", "tool:materials"]);
    expect(ids(searchList(entries, "ver", ["tool:joint", "tool:materials"]))).toEqual(["tool:joint", "tool:materials", "tool:fillet", "tool:move"]);
    expect(ids(searchList(entries, "ver", ["tool:materials"]))).toEqual(["tool:materials", "tool:fillet", "tool:move", "tool:joint"]);
  });

  it("an entry is also found by its alias words, after the hits by name and with nothing marked", () => {
    const withAlias = [
      entry("setting:line-bodyEdge", "Körperkanten", { kind: "setting", where: "Einstellungen › Darstellung › Linien", alias: "Kante Kanten Linie Körper" }),
      entry("setting:line-hiddenEdge", "Verdeckte Kanten", { kind: "setting", where: "Einstellungen › Darstellung › Linien", alias: "Kante Linie verdeckt" }),
    ];
    const hits = flatHits(searchList(withAlias, "kante", []));
    expect(hits.map((h) => h.entry.id)).toEqual(["setting:line-hiddenEdge", "setting:line-bodyEdge"]);
    expect(hits[0]!.spans).toEqual([[10, 15]]);
    expect(hits[1]!.spans).toEqual([]);
    expect(flatHits(searchList(withAlias, "", []))).toEqual([]);
    expect(flatHits(searchList(withAlias, "raster", []))).toEqual([]);
  });

  it("whether an entry can be used changes neither its place nor whether it is listed (one query: availability only greys)", () => {
    const grey = entries.map((e, k) => (k % 2 === 0 ? { ...e, unavailable: "Braucht eine offene Skizze." } : e));
    for (const text of ["", "ver", "s", "maus", "m"]) {
      const recents = ["menu:save", "tool:fillet"];
      expect(ids(searchList(grey, text, recents))).toEqual(ids(searchList(entries, text, recents)));
    }
    expect(flatHits(searchList(grey, "ver", [])).find((h) => h.entry.id === "tool:fillet")?.entry.unavailable).toBe("Braucht eine offene Skizze.");
  });

  it("a text that matches nothing gives an empty list", () => {
    expect(searchList(entries, "zirkel", ["tool:fillet"])).toEqual([]);
  });

  it("carries the marked parts of each hit", () => {
    const hit = flatHits(searchList(entries, "ma ver", []))[0]!;
    expect(hit.entry.id).toBe("tool:materials");
    expect(hit.spans).toEqual([
      [0, 2],
      [12, 15],
    ]);
  });
});

describe("the arrow keys", () => {
  it("wrap round at both ends and start at the first or the last when nothing is chosen", () => {
    expect(stepSelection(0, 3, "ArrowDown")).toBe(1);
    expect(stepSelection(2, 3, "ArrowDown")).toBe(0);
    expect(stepSelection(0, 3, "ArrowUp")).toBe(2);
    expect(stepSelection(-1, 3, "ArrowDown")).toBe(0);
    expect(stepSelection(-1, 3, "ArrowUp")).toBe(2);
    expect(stepSelection(0, 0, "ArrowDown")).toBe(-1);
  });
});

describe("the key S", () => {
  const event = (over: Partial<SearchKeyEvent> = {}): SearchKeyEvent => ({ key: (over.code ?? "KeyS").replace(/^Key/, "").toLowerCase(), code: "KeyS", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false, defaultPrevented: false, ...over });
  const free: SearchKeyContext = { keysBelongToTarget: false, inert: false, menuOpen: false };

  it("a plain S opens the search", () => {
    expect(isSearchKey(event(), free)).toBe(true);
  });

  it("is the key labelled S (the character), no other key", () => {
    expect(isSearchKey(event({ code: "KeyZ" }), free)).toBe(false);
    expect(isSearchKey(event({ code: "Space", key: " " }), free)).toBe(false);
    expect(isSearchKey(event({ code: "KeyD", key: "s" }), free)).toBe(true);
  });

  it("Ctrl, Alt (AltGr), Meta and Shift make it another shortcut (Ctrl+S saves)", () => {
    for (const over of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) expect(isSearchKey(event(over), free)).toBe(false);
  });

  it("is left alone in a text field, a dialog or a menu (the letter is typed there), while a modal dialog covers the window, held down, composing or already taken", () => {
    expect(isSearchKey(event(), { ...free, keysBelongToTarget: true })).toBe(false);
    expect(isSearchKey(event(), { ...free, inert: true })).toBe(false);
    expect(isSearchKey(event(), { ...free, menuOpen: true })).toBe(false);
    expect(isSearchKey(event({ repeat: true }), free)).toBe(false);
    expect(isSearchKey(event({ isComposing: true }), free)).toBe(false);
    expect(isSearchKey(event({ defaultPrevented: true }), free)).toBe(false);
  });
});

describe("where the list opens", () => {
  const win = { width: 1280, height: 800 };

  it("at the pointer: the input line lies under the pointer", () => {
    const p = placeAtPointer({ x: 600, y: 300 }, win);
    expect(p.left + p.width / 2).toBe(600);
    expect(p.top).toBe(300 - 22);
    expect(p.width).toBe(SEARCH_WIDTH_PX);
  });

  it("near an edge it moves until it lies whole in the window", () => {
    for (const at of [
      { x: 0, y: 0 },
      { x: 1280, y: 0 },
      { x: 0, y: 800 },
      { x: 1280, y: 800 },
      { x: 640, y: 799 },
    ]) {
      const p = placeAtPointer(at, win);
      expect(p.left).toBeGreaterThanOrEqual(SEARCH_MARGIN_PX);
      expect(p.left + p.width).toBeLessThanOrEqual(win.width - SEARCH_MARGIN_PX);
      expect(p.top).toBeGreaterThanOrEqual(SEARCH_MARGIN_PX);
      expect(p.top + 44 + p.rowsMax + 36).toBeLessThanOrEqual(win.height - SEARCH_MARGIN_PX);
    }
  });

  it("in a low or narrow window the rows are limited and scroll, and the list is never wider than the window", () => {
    const low = placeAtPointer({ x: 100, y: 100 }, { width: 960, height: 300 });
    expect(low.rowsMax).toBeLessThan(340);
    expect(low.top + 44 + low.rowsMax + 36).toBeLessThanOrEqual(300 - SEARCH_MARGIN_PX);
    expect(placeAtPointer({ x: 100, y: 100 }, { width: 300, height: 800 }).width).toBe(300 - 2 * SEARCH_MARGIN_PX);
  });

  it("at the field: directly under it, its right edge in line with the field's, kept in the window", () => {
    const p = placeAtField({ left: 700, right: 960, bottom: 34 }, win);
    expect(p.left + p.width).toBe(960);
    expect(p.top).toBe(33);
    const edge = placeAtField({ left: 0, right: 100, bottom: 34 }, win);
    expect(edge.left).toBe(SEARCH_MARGIN_PX);
  });
});

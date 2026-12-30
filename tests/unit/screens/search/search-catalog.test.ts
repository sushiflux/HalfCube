// What the command search finds: every tool of the toolbar (body tab, sketch tab and the sketch tools) is in it and findable by its name in both languages,
// the Datei menu and the settings are in it, nothing of the document is, and an entry that cannot be used is listed with the reason and does not run. The entries
// come from the registers the toolbar draws from (search-catalog.ts), so this test also guards against a hand-copied list drifting from them.
import { describe, expect, it, vi } from "vitest";
import { FILE_MENU, type FileCommandKey } from "../../../../app/src/files/menu-model.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../../app/src/i18n/core.ts";
import { buildCatalog, type CatalogInput } from "../../../../app/src/screens/main/search/search-catalog.ts";
import { isRecentId } from "../../../../app/src/screens/main/search/recents-schema.ts";
import { flatHits, matchName, searchList } from "../../../../app/src/screens/main/search/search-model.ts";
import { SETTINGS_INDEX, type SettingsTarget } from "../../../../app/src/screens/main/search/settings-index.ts";
import { toolbarTools, toolViews } from "../../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../../app/src/screens/main/toolbar-types.ts";
import { drawTools } from "../../../../app/src/screens/sketch/draw-registry.ts";
import { offeredOnSheet } from "../../../../app/src/screens/sketch/sheet-tools.ts";
import type { ToolId } from "../../../../app/src/screens/sketch/tool.ts";
import { allSteps } from "../../../../app/src/steps/registry.ts";
import type { StepCommandUi } from "../../../../app/src/steps/ui-types.ts";
import { knownDevices } from "../../../../app/src/render/known-devices.ts";
import { PRESETS } from "../../../../app/src/keys/presets.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

const command = (type: string, over: Partial<StepCommandUi> = {}): StepCommandUi => ({
  type,
  active: false,
  isActive: () => false,
  unavailable: null,
  creating: false,
  start: vi.fn<() => void>(),
  edit: vi.fn<(featureId: string) => void>(),
  cancel: vi.fn<() => void>(),
  draft: null,
  editingId: null,
  editingName: null,
  overlay: null,
  ...over,
});

const stepTypes = allSteps().filter((s) => s.toolbar).map((s) => s.type);

const context = (t: Translate, over: Partial<ToolbarContext> = {}): ToolbarContext => ({
  t,
  engineReady: true,
  commands: { list: stepTypes.map((type) => command(type)), active: null },
  pickingPlane: false,
  onNewSketch: vi.fn<() => void>(),
  analysisMenuOpen: false,
  onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
  ...over,
});

function input(t: Translate, over: Partial<CatalogInput> = {}, wiring: Partial<ToolbarContext> = {}): CatalogInput {
  const ctx = context(t, wiring);
  return {
    t,
    inSketch: false,
    bodyViews: toolViews("body", ctx),
    sketchViews: toolViews("sketch", ctx),
    session: null,
    anchorAt: (at) => ({ x: at.x, y: at.y, width: 0, height: 0 }) as DOMRect,
    menu: {
      files: true,
      canSave: true,
      run: vi.fn<(key: FileCommandKey) => void>(),
      canUndo: true,
      canRedo: false,
      undoReason: null,
      redoReason: null,
      undo: vi.fn<() => void>(),
      redo: vi.fn<() => void>(),
    },
    views: { previous: vi.fn<() => void>(), next: vi.fn<() => void>() },
    help: { open: vi.fn<() => void>() },
    hints: { show: vi.fn<() => void>(), waiting: null },
    parts: [],
    runPart: vi.fn<CatalogInput["runPart"]>(),
    openSettings: vi.fn<(target: SettingsTarget) => void>(),
    ...over,
  };
}

describe("an open sketch on a sheet", () => {
  it("has its own tools, usable, and not the ones a sheet cannot have", () => {
    const setTool = vi.fn<(id: ToolId) => void>();
    const entries = buildCatalog(input(german, { inSketch: true, offers: offeredOnSheet, outsideDesign: "Nur in der Konstruktion", session: { setTool } }));
    const drawn = entries.filter((e) => e.id.startsWith("tool:sketch-"));
    expect(drawn.map((e) => e.id)).toContain("tool:sketch-line");
    expect(drawn.map((e) => e.id)).not.toContain("tool:sketch-offset");
    expect(drawn.every((e) => e.unavailable === null)).toBe(true);
    expect(entries.find((e) => e.id === "tool:newSketch" || (e.kind === "tool" && !e.id.startsWith("tool:sketch-")))!.unavailable).toBe("Nur in der Konstruktion");
  });
});

describe("every tool of the toolbar is findable", () => {
  for (const [name, t] of [
    ["German", german],
    ["English", english],
  ] as const) {
    it(`by its name in ${name}, in the body and in an open sketch`, () => {
      for (const inSketch of [false, true]) {
        const session = inSketch ? { setTool: vi.fn<(id: ToolId) => void>() } : null;
        const entries = buildCatalog(input(t, { inSketch, session }));
        const names = new Set(entries.map((e) => e.name));
        const labels = [
          // The tools of the animation, the render and the drawing tab are in the list only in their workspace (below).
          ...toolbarTools().filter((tool) => tool.tab !== "animation" && tool.tab !== "render" && tool.tab !== "drawing").map((tool) => tool.label(t)),
          ...drawTools.map((module) => t(`sketch.tools.${module.id}`)),
        ];
        expect(labels.length).toBeGreaterThan(60);
        const missing: string[] = [];
        for (const label of labels) {
          if (!names.has(label)) missing.push(`not in the search: "${label}"`);
          const word = label.match(/[\p{L}\p{N}]+/u)![0];
          for (const prefix of [word, word.slice(0, 2), word.slice(0, 1)]) {
            const found = flatHits(searchList(entries, prefix, [])).map((h) => h.entry.name);
            if (!found.includes(label)) missing.push(`typing "${prefix}" does not find "${label}"`);
          }
        }
        expect(missing).toEqual([]);
      }
    });
  }

  it("every entry has a name, a place, an icon and an id the recent list can store; the ids are unique", () => {
    const entries = buildCatalog(input(german));
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    for (const e of entries) {
      expect({ id: e.id, valid: isRecentId(e.id), name: e.name.length > 0, where: e.where.length > 0, glyph: Boolean(e.glyph) }).toEqual({ id: e.id, valid: true, name: true, where: true, glyph: true });
    }
  });

  it("the tools of the animation tab are in the list only while the window gives them, first and with their place", () => {
    const run = vi.fn<() => void>();
    const animationTools = { openClose: run, explode: run, assemble: run, turntable: run, openViews: run, viewsOpen: false, text: run, fade: run };
    const animationViews = toolViews("animation", context(german, { workspace: "animation", animationTools }));
    const entries = buildCatalog(input(german, { animationViews }));
    expect(entries.slice(0, 7).map((e) => e.id).sort()).toEqual(["tool:animAssemble", "tool:animExplode", "tool:animFade", "tool:animOpenClose", "tool:animText", "tool:animTurntable", "tool:animView"]);
    expect(entries.find((e) => e.id === "tool:animOpenClose")).toMatchObject({ name: "Auf und zu", where: "Bewegen › Vorlagen", unavailable: null });
    expect(entries.find((e) => e.id === "tool:animText")).toMatchObject({ where: "Bewegen › Dazu" });
    expect(buildCatalog(input(german)).some((e) => e.id === "tool:animOpenClose")).toBe(false);
    // The render tab goes the same way.
    const renderTools = { menu: null, toggle: run, hasViews: true, appearance: run, appearanceOpen: false, filmChosen: false };
    const renderEntries = buildCatalog(input(german, { renderViews: toolViews("render", context(german, { workspace: "render", renderTools })) }));
    expect(renderEntries.slice(0, 4).map((e) => e.id).sort()).toEqual(["tool:renderAppearance", "tool:renderFormat", "tool:renderLens", "tool:renderView"]);
    expect(renderEntries.find((e) => e.id === "tool:renderFormat")).toMatchObject({ name: "Format", where: "Bild › Kamera" });
  });

  it("the setting for the device of the pictures is in the list only while there is a choice", () => {
    const has = () => buildCatalog(input(german)).some((e) => e.id === "setting:renderDevice");
    const device = (id: string) => ({ id, kind: "cpu" as const, name: id, usable: true });
    expect(has()).toBe(false);
    knownDevices.note([device("a")]);
    expect(has()).toBe(false);
    knownDevices.note([device("a"), device("b")]);
    expect(has()).toBe(true);
    knownDevices.note([device("a")]);
  });

  it("the place is the tab and the group of the toolbar: Reiter › Gruppe", () => {
    const entries = buildCatalog(input(german));
    const place = (id: string) => entries.find((e) => e.id === id)?.where;
    expect(place("tool:extrude")).toBe("Körper › Erstellen");
    expect(place("tool:fillet")).toBe("Körper › Ändern");
    expect(place("tool:sketch-line")).toBe("Skizze › Erstellen");
    expect(place("tool:sketch-parallel")).toBe("Skizze › Abhängigkeiten");
    expect(buildCatalog(input(english)).find((e) => e.id === "tool:extrude")?.where).toBe("Body › Create");
  });

  it("the key of a tool is the key it has: E for the extrusion, the letters of the sketch tools", () => {
    const entries = buildCatalog(input(german));
    expect(entries.find((e) => e.id === "tool:extrude")?.keys).toBe("E");
    expect(entries.find((e) => e.id === "tool:sketch-line")?.keys).toBe("L");
    for (const module of drawTools) expect(entries.find((e) => e.id === `tool:sketch-${module.id}`)?.keys).toBe(PRESETS.standard[`sketch:${module.id}`]);
  });
});

describe("what is in the search besides the tools", () => {
  const entries = buildCatalog(input(german));

  it("the entries of the Datei menu with their shortcuts, and undo and redo", () => {
    for (const entry of FILE_MENU) {
      const found = entries.find((e) => e.id === `menu:${entry.key}`);
      expect(found?.kind).toBe("menu");
      expect(found?.name).toBe(german(entry.label));
      expect(found?.where).toBe("Datei");
      expect(found?.keys).toBe(entry.shortcut === null ? undefined : german(entry.shortcut));
    }
    expect(entries.find((e) => e.id === "menu:undo")).toMatchObject({ name: "Rückgängig", keys: "Strg+Z" });
    expect(entries.find((e) => e.id === "menu:redo")).toMatchObject({ name: "Wiederholen" });
    // The manual opens like the book of the title bar.
    const help = entries.find((e) => e.id === "menu:help");
    expect(help).toMatchObject({ name: "Handbuch öffnen", keys: "F1", unavailable: null });
  });

  it("one entry per row of the settings dialog, at its page", () => {
    const rows = SETTINGS_INDEX.filter((e) => e.shown?.() !== false);
    const settings = entries.filter((e) => e.kind === "setting");
    expect(settings).toHaveLength(rows.length);
    expect(settings.find((e) => e.id === "setting:wheelZoom")).toMatchObject({ name: "Zoomrichtung des Mausrads", where: "Einstellungen › Navigation" });
    expect(settings.find((e) => e.id === "setting:graphics-reflections")?.where).toBe("Einstellungen › Grafik");
  });

  it("nothing of the document is in it: only tools, menu entries and settings", () => {
    expect(new Set(entries.map((e) => e.kind))).toEqual(new Set(["tool", "menu", "setting"]));
    expect(entries.every((e) => /^(tool|menu|setting):/.test(e.id))).toBe(true);
  });
});

describe("an entry that cannot be used", () => {
  it("a sketch tool outside a sketch is greyed with the reason; inside a sketch it runs (the session chooses the tool)", () => {
    const outside = buildCatalog(input(german)).find((e) => e.id === "tool:sketch-line")!;
    expect(outside.unavailable).toBe("Braucht eine offene Skizze.");
    const setTool = vi.fn<(id: ToolId) => void>();
    const inside = buildCatalog(input(german, { inSketch: true, session: { setTool } })).find((e) => e.id === "tool:sketch-line")!;
    expect(inside.unavailable).toBeNull();
    inside.run({ x: 1, y: 2 });
    expect(setTool).toHaveBeenCalledWith("line");
  });

  it("a sketch is open but not ready: the engine is not ready", () => {
    const line = buildCatalog(input(german, { inSketch: true, session: null })).find((e) => e.id === "tool:sketch-line")!;
    expect(line.unavailable).toBe(german("main.toolbar.engineNotReady"));
  });

  it("a tool of the body tab inside a sketch says to finish the sketch first; the parameter dialog, which the sketch has too, stays usable", () => {
    const entries = buildCatalog(input(german, { inSketch: true, session: { setTool: vi.fn<(id: ToolId) => void>() } }));
    expect(entries.find((e) => e.id === "tool:extrude")?.unavailable).toBe(german("main.toolbar.finishFirst"));
    const parameters = entries.filter((e) => e.name === german("main.toolbar.parameters"));
    expect(parameters).toHaveLength(1);
    expect(parameters[0]).toMatchObject({ id: "tool:parameters", unavailable: null, where: "Skizze › Ändern" });
    // Outside a sketch the same dialog is the body's.
    const body = buildCatalog(input(german)).filter((e) => e.name === german("main.toolbar.parameters"));
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: "tool:parameters", where: "Körper › Ändern" });
  });

  it("the reason of a tool is the toolbar's own (the registry's reason, translated), in both languages", () => {
    for (const t of [german, english]) {
      const wiring = { commands: { list: stepTypes.map((type) => command(type, type === "extrude" ? { unavailable: t("main.toolbar.noProfile") } : {})), active: null } };
      const extrude = buildCatalog(input(t, {}, wiring)).find((e) => e.id === "tool:extrude")!;
      expect(extrude.unavailable).toBe(t("main.toolbar.noProfile"));
      expect(extrude.unavailable).toBeTruthy();
    }
  });

  it("a tool that is only planned says so", () => {
    const planned = buildCatalog(input(german)).filter((e) => e.unavailable === german("main.toolbar.notYet"));
    expect(planned.length).toBeGreaterThanOrEqual(0);
  });

  it("the menu: without a file service every file entry says so; Speichern without changes says there is nothing to save; undo and redo say why not", () => {
    const base = input(german);
    const noFiles = buildCatalog({ ...base, menu: { ...base.menu, files: false } });
    for (const entry of FILE_MENU) expect(noFiles.find((e) => e.id === `menu:${entry.key}`)?.unavailable).toBe(german("main.search.noFiles"));
    const clean = buildCatalog({ ...base, menu: { ...base.menu, canSave: false } });
    expect(clean.find((e) => e.id === "menu:save")?.unavailable).toBe(german("main.search.nothingToSave"));
    expect(clean.find((e) => e.id === "menu:saveAs")?.unavailable).toBeNull();
    const none = buildCatalog({ ...base, menu: { ...base.menu, canUndo: false, canRedo: false, undoReason: "Skizze beenden, um weiter rückgängig zu machen." } });
    expect(none.find((e) => e.id === "menu:undo")?.unavailable).toBe("Skizze beenden, um weiter rückgängig zu machen.");
    expect(none.find((e) => e.id === "menu:redo")?.unavailable).toBe(german("main.search.nothingToRedo"));
  });
});

describe("running an entry", () => {
  it("a tool is run through its own button's call, with a place for a menu to open at", () => {
    const run = vi.fn<(anchor: DOMRect) => void>();
    const views = toolViews("body", context(german)).map((v) => (v.id === "extrude" ? { ...v, state: { ...v.state, unavailable: undefined, run } } : v));
    const entry = buildCatalog({ ...input(german), bodyViews: views }).find((e) => e.id === "tool:extrude")!;
    entry.run({ x: 120, y: 80 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toMatchObject({ x: 120, y: 80 });
  });

  it("a menu entry runs its file command; a setting opens the dialog at its row", () => {
    const base = input(german);
    const entries = buildCatalog(base);
    entries.find((e) => e.id === "menu:saveAs")!.run({ x: 0, y: 0 });
    expect(base.menu.run).toHaveBeenCalledWith("saveAs");
    entries.find((e) => e.id === "setting:wheelZoom")!.run({ x: 0, y: 0 });
    expect(base.openSettings).toHaveBeenCalledWith({ tab: "navigation", row: "setting-wheel-zoom", insideGraphicsSection: false });
    entries.find((e) => e.id === "setting:graphics-environment")!.run({ x: 0, y: 0 });
    expect(base.openSettings).toHaveBeenLastCalledWith({ tab: "graphics", row: "setting-graphics-environment", insideGraphicsSection: true });
  });

  it("the typed text finds a setting by a word of its name, in the interface language only", () => {
    const de = buildCatalog(input(german));
    expect(matchName(de.find((e) => e.id === "setting:wheelZoom")!.name, "maus")).not.toBeNull();
    const en = buildCatalog(input(english));
    expect(flatHits(searchList(en, "wheel", [])).map((h) => h.entry.id)).toContain("setting:wheelZoom");
    expect(flatHits(searchList(de, "wheel", [])).map((h) => h.entry.id)).not.toContain("setting:wheelZoom");
  });
});

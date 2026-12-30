// The output of a drawing: when "Ausgeben" may be used, what it says before saving, the own logo and what a new drawing takes over from the settings.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_DRAWING_LOGO_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import type { DrawingState } from "../../../app/src/drawing/service.ts";
import type { SheetScene, SheetWarning } from "../../../app/src/drawing/types.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { newTitle, partTexts } from "../../../app/src/model/drawing-edit.ts";
import { fitWithin, prepareLogo } from "../../../app/src/screens/main/drawing/output/logo-file.ts";
import { missingReason, paperScene, pdfBlocked, pdfFileName, pdfNotes, sheetBlocked } from "../../../app/src/screens/main/drawing/output/pdf-export.ts";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn<() => void>() } }));
const { DrawingLogoStore, LOGO_FILE } = await import("../../../desktop/src/files/drawing-logo.ts");

const { t } = makeState("de");

const scene = (warnings: SheetWarning[] = [], pending = false): SheetScene =>
  ({ width: 420, height: 297, scale: { paper: 1, model: 10 }, marks: [], views: [], dimensions: new Map(), fields: [], warnings, pending }) as unknown as SheetScene;

const state = (patch: Partial<DrawingState> = {}): DrawingState => ({ drawing: "z1", phase: "ready", scene: scene(), input: null, stale: new Set(), ...patch }) as unknown as DrawingState;

describe("\"Ausgeben\"", () => {
  const at = { drawingId: "z1", creating: false };

  it("works only for a finished sheet and otherwise says why", () => {
    expect(pdfBlocked(t, { ...at, state: state() })).toBeUndefined();
    expect(pdfBlocked(t, { drawingId: null, creating: false, state: state() })).toBe("Es gibt noch kein Blatt.");
    for (const patch of [{ phase: "calculating" }, { phase: "waiting" }, { stale: new Set(["v1"]) }, { scene: scene([], true) }, { scene: null }, { drawing: "z2" }] as Partial<DrawingState>[]) {
      expect(pdfBlocked(t, { ...at, state: state(patch) })).toContain("noch berechnet");
    }
    expect(pdfBlocked(t, { ...at, state: state({ phase: "failed" }) })).toContain("nicht berechnet werden");
  });

  it("says of a sheet whose part is gone that there is nothing left to see, for the buttons and as the reason in the window", () => {
    const problem = { code: "nothing_shown", cause: "x" } as const;
    expect(pdfBlocked(t, { ...at, state: state({ phase: "failed", scene: null, problem }) })).toContain("nichts mehr zu sehen");
    expect(sheetBlocked(t, state({ phase: "failed", scene: null, problem }))).toBe(missingReason(t, problem));
    expect(missingReason(t, { code: "too_large", cause: "x" })).not.toContain("nichts mehr zu sehen");
    expect(sheetBlocked(t, state())).toBeUndefined();
  });

  it("names lost and changed dimensions first, in one and in many", () => {
    const one = pdfNotes(t, scene([{ kind: "dimensionLost" } as SheetWarning, { kind: "tooFine" }]), String);
    expect(one.map((n) => [n.id, n.tone])).toEqual([["lost", "important"], ["tooFine", "remark"]]);
    expect(one[0]!.text).toBe("1 Maß hat seine Kante verloren und fehlt in der Ausgabe.");
    // Nothing of a dimension whose place a view no longer shows is gone.
    const hidden = { kind: "dimensionLost", dimension: "z1", notShown: true } as const;
    expect(pdfNotes(t, scene([{ kind: "dimensionLost", dimension: "z2" }, hidden]), String).map((n) => [n.id, n.tone, n.text])).toEqual([
      ["lost", "important", "1 Maß hat seine Kante verloren und fehlt in der Ausgabe."],
      ["notShown", "important", "1 Maß fehlt in der Ausgabe, weil die Ansicht seine Stelle nicht mehr zeigt."],
    ]);
    expect(pdfNotes(makeState("en").t, scene([hidden, hidden]), String).map((n) => n.text)).toEqual(["2 dimensions are not in the output because the views no longer show their places."]);
    const many = pdfNotes(t, scene([{ kind: "dimensionChanged" }, { kind: "dimensionChanged" }] as SheetWarning[]), String);
    expect(many[0]!.text).toContain("2 geänderte Maße");
  });

  it("previews without what is only for the screen", () => {
    const marks = [{ kind: "line" }, { kind: "line", screenOnly: true }] as unknown as SheetScene["marks"];
    expect(paperScene({ ...scene(), marks }).marks).toHaveLength(1);
  });

  it("suggests the name of the drawing without characters a file name cannot hold", () => {
    expect(pdfFileName("Platte: links/rechts")).toBe("Platte_ links_rechts.pdf");
  });
});

/** The start of a PNG file of this size; the rest is not read here. */
function png(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

/** The start of a JPEG file of this stored size with the Exif note of how to turn it. */
function jpeg(width: number, height: number, orientation: number): Uint8Array {
  const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  return Uint8Array.from([0xff, 0xd8, ...exif, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
}

describe("the own logo", () => {
  it("takes a picture within the limits as it is", async () => {
    const file = png(300, 100);
    const shrink = vi.fn<() => Promise<Uint8Array>>();
    expect(await prepareLogo(file, shrink)).toEqual({ ok: true, bytes: file, type: "png", width: 300, height: 100 });
    expect(shrink).not.toHaveBeenCalled();
  });

  it("makes a large one smaller in its proportions, and smaller again while it is too heavy", async () => {
    expect(fitWithin(8000, 2000)).toEqual({ width: 4000, height: 1000 });
    const answers = [new Uint8Array(MAX_DRAWING_LOGO_BYTES + 1), new Uint8Array(10)];
    const sizes: number[] = [];
    const result = await prepareLogo(png(8000, 2000), (_file, _type, width) => {
      sizes.push(width);
      return Promise.resolve(answers.shift()!);
    });
    expect(sizes).toEqual([4000, 3000]);
    expect(result).toMatchObject({ ok: true, width: 3000, height: 750 });
  });

  it("draws a photograph upright that its camera says to turn, in the proportions it is shown with", async () => {
    const shrink = vi.fn<(file: Uint8Array, type: string, width: number, height: number) => Promise<Uint8Array>>(() => Promise.resolve(new Uint8Array(10)));
    // Stored lying, shown standing (orientation 6): a large one is shrunk to 2000 x 4000, not to 4000 x 2000.
    expect(await prepareLogo(jpeg(6000, 3000, 6), shrink)).toMatchObject({ ok: true, width: 2000, height: 4000 });
    // A small one is turned too.
    expect(await prepareLogo(jpeg(300, 100, 8), shrink)).toMatchObject({ ok: true, width: 100, height: 300 });
    // Upside down keeps width and height.
    expect(await prepareLogo(jpeg(300, 100, 3), shrink)).toMatchObject({ ok: true, width: 300, height: 100 });
    expect(shrink).toHaveBeenCalledTimes(3);
    // Without a turn a small one stays as it is.
    const file = jpeg(300, 100, 1);
    expect(await prepareLogo(file, shrink)).toMatchObject({ ok: true, bytes: file });
  });

  it("refuses what is no PNG or JPEG", async () => {
    expect(await prepareLogo(new TextEncoder().encode("GIF89a"))).toEqual({ ok: false, reason: "notAPicture" });
  });

  it("is kept in the data folder, replaced whole and removed; nothing else is stored", async () => {
    const folder = mkdtempSync(join(tmpdir(), "halfcube-logo-"));
    try {
      const store = new DrawingLogoStore(folder);
      expect(await store.load()).toBeNull();
      expect(await store.save(png(10, 10))).toEqual({ ok: true });
      expect((await store.load())?.byteLength).toBe(64);
      await expect(store.save(new Uint8Array([1, 2, 3]))).rejects.toThrow(TypeError);
      await expect(store.save(png(10, 10, MAX_DRAWING_LOGO_BYTES + 1))).rejects.toThrow(TypeError);
      writeFileSync(join(folder, LOGO_FILE), "not a picture");
      expect(await store.load()).toBeNull();
      expect(await store.remove()).toEqual({ ok: true });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("the title block of a new drawing", () => {
  const doc = {
    appearances: [{ id: "a1", name: "Eiche" }],
    components: [{ id: "root", name: "Arbeitsplatte", bodies: [{ id: "b1", appearance: "a1" }, { id: "b2", appearance: "a1" }] }],
  } as unknown as HalfCubeDocument;

  it("stores date and what the settings hold, and neither title nor material", () => {
    expect(newTitle({ name: "", tolerance: "", date: "27.12.2026" })).toEqual({ date: "27.12.2026" });
    expect(newTitle({ name: "A. B.", tolerance: "± 1 mm", date: "27.12.2026" })).toEqual({ date: "27.12.2026", name: "A. B.", tolerance: "± 1 mm" });
  });

  it("names the part and its surface as they are now; nothing is invented", () => {
    expect(partTexts(doc, { kind: "component", component: "root" }, ["b1", "b2"], "Blatt")).toEqual({ title: "Arbeitsplatte", material: "Eiche" });
    expect(partTexts(doc, { kind: "body", body: "b9" }, [], "Blatt")).toEqual({ title: "Blatt", material: "" });
  });
});

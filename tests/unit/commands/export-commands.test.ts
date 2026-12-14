// The commands of the export: export.run builds the file and hands it to the desktop bridge (never a path), export.open sends the window event.
// The registry runs on a small stand-in model (a document and the bodies of its model view); the bridge, the source of the bill of materials and
// the language are the dependencies of defineExportCommands, so no window and no file system take part.
import { afterEach, describe, expect, it } from "vitest";
import { defineExportCommands, type ExportDeps } from "../../../app/src/commands/builtin-export.ts";
import { CommandRegistry } from "../../../app/src/commands/registry.ts";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { BomCsvFunction } from "../../../app/src/export/export-file.ts";
import type { ExportRequester } from "../../../app/src/export/engine-export.ts";
import type { ExportBridge, ExportSaveRequest, ExportSaveResult } from "../../../app/src/files/export-types.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { OPEN_EXPORT_EVENT, requestExportDialog, type OpenExportRequest } from "../../../app/src/materials/dialog-events.ts";
import type { HalfCubeModel, ModelView } from "../../../app/src/model/editors.ts";

const base = createEmptyDocument({ rootName: "Gehäuse", documentId: "doc-export" });
const document = {
  ...base,
  components: [{ id: "root", name: "Gehäuse", bodies: [{ id: "b1", name: "Deckel", createdBy: "f1", visible: true }, { id: "b2", name: "Boden", createdBy: "f2", visible: true }] }],
};
const view = {
  bodies: [
    { id: "b1", preview: false, meshKey: "k1" },
    { id: "b2", preview: false, meshKey: "k2" },
  ],
  steps: [],
} as unknown as ModelView;
// A stand-in for the bill of materials that writes the separator it is asked for, as the real one does (the one of the language otherwise).
const fakeBom: BomCsvFunction = (doc, _model, lang, options) => {
  const separator = options?.separator ?? (lang === "de" ? ";" : ",");
  const line = (fields: string[]) => fields.map((f) => (f.includes(separator) ? `"${f}"` : f)).join(separator);
  return [line(["Körper", "Masse"]), ...doc.components.flatMap((c) => c.bodies.map((b) => line([b.name, lang === "de" ? "1,5" : "1.5"])))].join("\r\n") + "\r\n";
};

function setup(overrides: Partial<ExportDeps> = {}, bridgeAnswer: ExportSaveResult = { kind: "saved", displayName: "Gehaeuse-Stueckliste.csv", displayPath: "D:\\Teile\\Gehaeuse-Stueckliste.csv" }) {
  const store = new DocumentStore(document);
  const model = { document: store, getModelView: () => view } as unknown as HalfCubeModel;
  const workspace = new CommandWorkspace(store);
  const registry = new CommandRegistry({ model, store, workspace });
  const saved: ExportSaveRequest[] = [];
  const bridge: ExportBridge = {
    save: async (request) => {
      saved.push(request);
      return bridgeAnswer;
    },
  };
  const deps: ExportDeps = {
    bridge: () => bridge,
    bomCsv: () => fakeBom,
    language: () => "de",
    words: () => ({ fileKind: "Stueckliste", labels: { title: "Speichern", filterName: "CSV-Dateien" } }),
    requester: () => undefined,
    ...overrides,
  };
  defineExportCommands(registry, deps);
  return { registry, store, workspace, saved, deps };
}

// ignoreBOM: the byte order mark stays in the text, so the test can see it.
const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

describe("export.run", () => {
  it("hands the bytes of the bill of materials to the bridge with the format, a suggested name and the dialog texts, and answers with the saved file", async () => {
    const { registry, saved } = setup();
    const answer = await registry.run("export.run", { format: "bom-csv" });
    expect(answer).toEqual({ ok: true, result: { saved: true, name: "Gehaeuse-Stueckliste.csv", path: "D:\\Teile\\Gehaeuse-Stueckliste.csv", bodies: ["b1", "b2"] } });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ format: "bom-csv", suggestedName: "Gehäuse-Stueckliste.csv", labels: { title: "Speichern", filterName: "CSV-Dateien" } });
    expect(Object.keys(saved[0]!).sort()).toEqual(["bytes", "format", "labels", "suggestedName"]);
    expect(text(saved[0]!.bytes)).toBe("\uFEFFKörper;Masse\r\nDeckel;1,5\r\nBoden;1,5\r\n");
  });

  it("does not run while a dialog holds the model preview: the bodies of a preview are not the committed ones, so it answers busy and writes nothing", async () => {
    const { registry, workspace, saved } = setup();
    const release = workspace.claimDialog("extrude")!;
    expect(await registry.run("export.run", { format: "bom-csv" })).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "dialog_open", dialog: "extrude" } } });
    expect(saved).toEqual([]);
    release();
    expect(await registry.run("export.run", { format: "bom-csv" })).toMatchObject({ ok: true, result: { saved: true } });
  });

  it("exports only the chosen bodies, with the separator and without the byte order mark when asked", async () => {
    const { registry, saved } = setup();
    expect(await registry.run("export.run", { format: "bom-csv", bodies: ["b2"], separator: "comma", bom: false })).toMatchObject({ ok: true, result: { saved: true, bodies: ["b2"] } });
    expect(text(saved[0]!.bytes)).toBe('Körper,Masse\r\nBoden,"1,5"\r\n');
  });

  it("takes the separator and the numbers of the interface language", async () => {
    const { registry, saved } = setup({ language: () => "en" });
    await registry.run("export.run", { format: "bom-csv", bodies: ["b1"] });
    expect(text(saved[0]!.bytes)).toBe("\uFEFFKörper,Masse\r\nDeckel,1.5\r\n");
  });

  it("uses the file name it is given as the dialog's suggestion, and names no path in any case", async () => {
    const { registry, saved } = setup();
    await registry.run("export.run", { format: "bom-csv", fileName: "Teil.csv" });
    expect(saved[0]?.suggestedName).toBe("Teil.csv");
    expect(registry.list().find((c) => c.id === "export.run")?.params).not.toHaveProperty("properties.path");
    expect(await registry.run("export.run", { format: "bom-csv", path: "C:\\x.csv" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(saved).toHaveLength(1);
  });

  it("answers a cancelled dialog without an error", async () => {
    const { registry } = setup({}, { kind: "cancelled" });
    expect(await registry.run("export.run", { format: "bom-csv" })).toEqual({ ok: true, result: { saved: false } });
  });

  it("answers a failed write as refused, with the code and the system's text for the dialog", async () => {
    const error = { code: "HC-EXPORT-002" as const, systemCode: "EACCES", systemText: "EACCES: permission denied", path: "D:\\x\\a.csv" };
    const { registry } = setup({}, { kind: "error", error });
    const answer = await registry.run("export.run", { format: "bom-csv" });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "write_failed", exportError: error } } });
    expect(answer.ok ? "" : answer.error.message).toContain("HC-EXPORT-002, EACCES");
  });

  it("answers a bridge that throws as unavailable, and an unknown body and an empty selection with their reasons", async () => {
    const throwing = setup({
      bridge: () => ({
        save: async () => {
          throw new Error("An export is already waiting for the user's choice in this window.");
        },
      }),
    });
    expect(await throwing.registry.run("export.run", { format: "bom-csv" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "bridge_refused" } } });
    const { registry, saved } = setup();
    expect(await registry.run("export.run", { format: "bom-csv", bodies: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await registry.run("export.run", { format: "bom-csv", bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(saved).toEqual([]);
  });

  it("refuses a result over 16 MiB before anything is handed over", async () => {
    const { registry, saved } = setup({ bomCsv: () => () => `a;b\r\n${"x;y\r\n".repeat(4 * 1024 * 1024)}` });
    expect(await registry.run("export.run", { format: "bom-csv" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_large", maxSize: 16 * 1024 * 1024 } } });
    expect(saved).toEqual([]);
  });

  it("refuses unknown formats, separators and fields; it is unavailable without the desktop bridge and without bodies", async () => {
    const { registry } = setup();
    expect(await registry.run("export.run", { format: "dwg" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("export.run", { format: "bom-csv", separator: "pipe" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("export.run", { format: "bom-csv", fileName: "" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("export.run", { format: "bom-csv", fileName: "x".repeat(201) })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await setup({ bridge: () => undefined }).registry.run("export.run", { format: "bom-csv" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_desktop" } } });
  });

  it("makes no undo step and leaves the document as it is", async () => {
    const { registry, store } = setup();
    const before = store.getSnapshot();
    await registry.run("export.run", { format: "bom-csv" });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });
});

describe("export.run, the geometry formats", () => {
  /** A stand-in engine: records each request and answers a file of the given bytes for the bodies it was asked for, with their mesh keys. */
  function engine(answer?: (command: Parameters<ExportRequester>[0]) => Promise<Awaited<ReturnType<ExportRequester>>>) {
    const requests: Parameters<ExportRequester>[0][] = [];
    const requester: ExportRequester = async (command) => {
      requests.push(command);
      if (answer) return answer(command);
      const bytes = new TextEncoder().encode("ISO-10303-21;");
      const payload = new Uint8Array(16);
      payload.set(bytes);
      const bodies = command.type === "export.bodies" ? command.bodies.map((b) => ({ body: b.body, meshKey: b.body === "b1" ? "k1" : "k2" })) : [];
      return {
        message: { type: "exportResult", replyTo: 1, file: { offset: 0, byteLength: bytes.byteLength }, format: command.format, revision: 3, bodies, skipped: [], triangleCount: 12, entityCount: 0, timeMs: 1 },
        payload: payload.buffer,
      };
    };
    return { requester, requests };
  }

  it("sends export.bodies with the names, colours, components and component ids the document holds, and hands the engine's bytes to the bridge", async () => {
    const e = engine();
    const { registry, saved } = setup({ requester: () => e.requester, words: () => ({ fileKind: "CAD", labels: { title: "Speichern", filterName: "STEP-Dateien" } }) }, { kind: "saved", displayName: "x.step", displayPath: "D:\\x.step" });
    const answer = await registry.run("export.run", { format: "step" });
    expect(answer).toMatchObject({ ok: true, result: { saved: true, bodies: ["b1", "b2"], skipped: [] } });
    expect(e.requests).toEqual([
      {
        type: "export.bodies",
        format: "step",
        bodies: [
          { body: "b1", name: "Deckel", component: "Gehäuse", componentId: "root" },
          { body: "b2", name: "Boden", component: "Gehäuse", componentId: "root" },
        ],
        title: "Gehäuse",
      },
    ]);
    expect(saved[0]).toMatchObject({ format: "step", suggestedName: "Gehäuse-CAD.step" });
    expect(text(saved[0]!.bytes)).toBe("ISO-10303-21;");
  });

  it("sends the mesh quality only for the mesh formats, and answers the triangle count", async () => {
    const e = engine();
    const { registry } = setup({ requester: () => e.requester });
    expect(await registry.run("export.run", { format: "stl", quality: "fine", bodies: ["b2"] })).toMatchObject({ ok: true, result: { triangleCount: 12, bodies: ["b2"] } });
    expect(await registry.run("export.run", { format: "3mf" })).toMatchObject({ ok: true });
    expect(e.requests.map((r) => (r.type === "export.bodies" ? r.quality : null))).toEqual(["fine", "normal"]);
    expect(await registry.run("export.run", { format: "step", quality: "fine" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { reason: "quality_for_exact" } } });
    expect(await registry.run("export.run", { format: "stl", quality: "rough" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("takes only the shown bodies when none are named, and every body when all are hidden", async () => {
    const e = engine();
    const hidden = { ...document, components: [{ ...document.components[0]!, bodies: [document.components[0]!.bodies[0]!, { ...document.components[0]!.bodies[1]!, visible: false }] }] };
    const store = new DocumentStore(hidden);
    const model = { document: store, getModelView: () => view } as unknown as HalfCubeModel;
    const registry = new CommandRegistry({ model, store, workspace: new CommandWorkspace(store) });
    defineExportCommands(registry, { ...setup().deps, requester: () => e.requester });
    expect(await registry.run("export.run", { format: "obj" })).toMatchObject({ ok: true, result: { bodies: ["b1"] } });
    expect(await registry.run("export.run", { format: "obj", bodies: ["b2"] })).toMatchObject({ ok: true, result: { bodies: ["b2"] } });
  });

  it("refuses a file of an older state of a body (the mesh key differs from the shown one) and writes nothing", async () => {
    const e = engine(async (command) => {
      const payload = new Uint8Array(8).buffer;
      return {
        message: { type: "exportResult", replyTo: 1, file: { offset: 0, byteLength: 4 }, format: command.format, revision: 2, bodies: [{ body: "b1", meshKey: "old" }], skipped: [], triangleCount: 12, entityCount: 0, timeMs: 1 },
        payload,
      };
    });
    const { registry, saved } = setup({ requester: () => e.requester });
    expect(await registry.run("export.run", { format: "stl", bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "engine", details: { reason: "engine_failed", cause: "model_changed" } } });
    expect(saved).toEqual([]);
  });

  it("turns the engine's errors into their causes: only meshes, too large, a writer failure, no engine", async () => {
    const fails = (code: string, extra: Record<string, unknown> = {}) =>
      engine(async () => {
        throw new EngineCommandError({ type: "error", code, message: `engine says ${code}`, detail: "raw text", ...extra } as never, 7);
      });
    const only = setup({ requester: () => fails("unsuitable_body").requester });
    expect(await only.registry.run("export.run", { format: "iges" })).toMatchObject({ ok: false, error: { code: "engine", details: { cause: "only_meshes", engineCode: "unsuitable_body", detail: "raw text" } } });
    const large = setup({ requester: () => fails("limit_exceeded", { limit: { what: "exportBytes", actual: 3e8, allowed: 268435456 } }).requester });
    expect(await large.registry.run("export.run", { format: "stl" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_large", size: 3e8, maxSize: 268435456 } } });
    const writer = setup({ requester: () => fails("export_failed").requester });
    expect(await writer.registry.run("export.run", { format: "step" })).toMatchObject({ ok: false, error: { code: "engine", details: { cause: "other", engineCode: "export_failed" } } });
    const none = setup();
    expect(await none.registry.run("export.run", { format: "step" })).toMatchObject({ ok: false, error: { code: "engine", details: { cause: "no_engine" } } });
    expect(only.saved.length + large.saved.length + writer.saved.length + none.saved.length).toBe(0);
  });

  it("DXF: needs a sketch that worked in the model, sends export.sketch and suggests the sketch's name", async () => {
    const e = engine(async () => {
      const bytes = new TextEncoder().encode("0\r\nSECTION\r\n0\r\nEOF\r\n");
      return { message: { type: "exportResult", replyTo: 1, file: { offset: 0, byteLength: bytes.byteLength }, format: "dxf", revision: 3, bodies: [], skipped: [], triangleCount: 0, entityCount: 4, timeMs: 1 }, payload: bytes.buffer };
    });
    const sketch = (id: string, name: string) => ({ id, type: "sketch", name, component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } });
    const withSketch = { ...document, timeline: [sketch("f3", "Grundriss"), sketch("f4", "Kaputt")] } as unknown as typeof document;
    const sketchView = { ...view, steps: [{ featureId: "f3", state: "ok" }, { featureId: "f4", state: "error" }] } as unknown as ModelView;
    const store = new DocumentStore(withSketch);
    const model = { document: store, getModelView: () => sketchView } as unknown as HalfCubeModel;
    const registry = new CommandRegistry({ model, store, workspace: new CommandWorkspace(store) });
    const base = setup();
    defineExportCommands(registry, { ...base.deps, requester: () => e.requester, words: () => ({ fileKind: "Skizze", labels: { title: "Speichern", filterName: "DXF-Dateien" } }) });
    expect(await registry.run("export.run", { format: "dxf", sketch: "f3" })).toMatchObject({ ok: true, result: { entityCount: 4 } });
    expect(e.requests).toEqual([{ type: "export.sketch", format: "dxf", sketch: "f3" }]);
    expect(base.saved[0]).toMatchObject({ format: "dxf", suggestedName: "Gehäuse-Grundriss.dxf" });
    expect(await registry.run("export.run", { format: "dxf" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { reason: "no_sketch" } } });
    expect(await registry.run("export.run", { format: "dxf", sketch: "f4" })).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "unknown_sketch" } } });
    expect(await registry.run("export.run", { format: "dxf", sketch: "f3", bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { reason: "bodies_for_dxf" } } });
    expect(await registry.run("export.run", { format: "stl", sketch: "f3" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { reason: "sketch_for_bodies" } } });
    expect(e.requests).toHaveLength(1);
  });
});

describe("export.open and the window event", () => {
  const original = (globalThis as { window?: unknown }).window;
  afterEach(() => {
    if (original === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = original;
  });

  function listen(answer: (request: OpenExportRequest) => void): OpenExportRequest[] {
    const seen: OpenExportRequest[] = [];
    const target = new EventTarget();
    target.addEventListener(OPEN_EXPORT_EVENT, (event) => {
      const detail = (event as CustomEvent<OpenExportRequest>).detail;
      seen.push({ ...detail });
      answer(detail);
    });
    (globalThis as { window?: unknown }).window = target;
    return seen;
  }

  it("is unavailable when no window listens, and opens the dialog with the preselection when one takes the request", async () => {
    const { registry } = setup();
    expect(requestExportDialog()).toEqual({ ok: false, reason: "No main window is listening." });
    expect(await registry.run("export.open", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_window" } } });
    const seen = listen((request) => {
      request.handled = true;
    });
    expect(await registry.run("export.open", {})).toEqual({ ok: true, result: {} });
    expect(await registry.run("export.open", { format: "bom-csv", bodies: ["b2"] })).toEqual({ ok: true, result: {} });
    expect(seen).toEqual([{ handled: false }, { handled: false, format: "bom-csv", bodies: ["b2"] }]);
  });

  it("passes on why a window refused", async () => {
    const { registry } = setup();
    listen((request) => {
      request.refused = "A function is open: confirm or cancel it first.";
    });
    expect(await registry.run("export.open", {})).toMatchObject({ ok: false, error: { code: "unavailable", message: expect.stringContaining("A function is open") } });
  });

  it("is unavailable without the desktop bridge, where no export dialog could write anything", async () => {
    const { registry } = setup({ bridge: () => undefined });
    expect(await registry.run("export.open", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_desktop" } } });
  });

  it("has both commands, each defined once (the titles are checked in command-titles.test.ts)", () => {
    const { registry } = setup();
    expect(registry.list().map((c) => c.id)).toEqual(["export.open", "export.run"]);
    expect(() => defineExportCommands(registry)).toThrow("defined twice");
  });
});

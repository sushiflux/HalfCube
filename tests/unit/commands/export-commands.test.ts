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
import type { ExportBridge, ExportSaveRequest, ExportSaveResult } from "../../../app/src/files/export-types.ts";
import { OPEN_EXPORT_EVENT, requestExportDialog, type OpenExportRequest } from "../../../app/src/materials/dialog-events.ts";
import type { HalfCubeModel, ModelView } from "../../../app/src/model/editors.ts";

const base = createEmptyDocument({ rootName: "Gehäuse", documentId: "doc-export" });
const document = {
  ...base,
  components: [{ id: "root", name: "Gehäuse", bodies: [{ id: "b1", name: "Deckel", createdBy: "f1", visible: true }, { id: "b2", name: "Boden", createdBy: "f2", visible: true }] }],
};
const view = { bodies: [{ id: "b1", preview: false }, { id: "b2", preview: false }] } as unknown as ModelView;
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
    expect(await registry.run("export.run", { format: "stl" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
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

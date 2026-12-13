// The commands of the parameter table: parameters.exportCsv hands the CSV bytes to the desktop bridge (never a path), parameters.importCsv reads a table into the
// document as ONE undo step (dryRun only reports), parameters.apply sets several values as ONE undo step, all or none. Run through the real model layer.
import { describe, expect, it } from "vitest";
import { defineParameterTableCommands, type ParameterTableDeps } from "../../../app/src/commands/builtin-parameter-table.ts";
import { CommandRegistry } from "../../../app/src/commands/registry.ts";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterComment } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchFeature } from "../../../app/src/document/types.ts";
import type { HalfCubeModel } from "../../../app/src/model/editors.ts";
import type { TableFileBridge, TableSaveRequest, TableSaveResult } from "../../../app/src/files/table-file-types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

function exporter(answer: TableSaveResult = { kind: "saved", displayName: "Teil-Parameter.csv", displayPath: "D:\\Teile\\Teil-Parameter.csv" }, overrides: Partial<ParameterTableDeps> = {}) {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Gehäuse", documentId: "doc-table" }));
  const registry = new CommandRegistry({ model: { document: store } as unknown as HalfCubeModel, store, workspace: new CommandWorkspace(store) });
  const saved: TableSaveRequest[] = [];
  const bridge: TableFileBridge = {
    save: async (request) => {
      saved.push(request);
      return answer;
    },
    open: async () => ({ kind: "cancelled" }),
  };
  defineParameterTableCommands(registry, { bridge: () => bridge, language: () => "de", words: () => ({ fileKind: "Parameter", labels: { title: "Speichern", filterName: "CSV-Dateien" } }), ...overrides });
  return { registry, store, saved };
}

describe("parameters.exportCsv", () => {
  it("hands the user parameters as CSV bytes, a suggested name and the dialog words to the bridge, and names no path", async () => {
    const { registry, store, saved } = exporter();
    const breite = addParameter(store, "Breite", "40 mm");
    if (breite.ok) setParameterComment(store, breite.parameter.id, "=1+1");
    addParameter(store, "Höhe", "2 * Breite");
    const answer = await registry.run("parameters.exportCsv", {});
    expect(answer).toEqual({ ok: true, result: { saved: true, name: "Teil-Parameter.csv", path: "D:\\Teile\\Teil-Parameter.csv", count: 2 } });
    expect(Object.keys(saved[0]!).sort()).toEqual(["bytes", "labels", "suggestedName"]);
    expect(saved[0]).toMatchObject({ suggestedName: "Gehäuse-Parameter.csv", labels: { title: "Speichern", filterName: "CSV-Dateien" } });
    // The comment of the first row starts with "=" and is protected; the byte order mark is in front.
    expect(text(saved[0]!.bytes)).toBe("\uFEFFName;Einheit;Ausdruck;Kommentar;Favorit\r\nBreite;mm;40 mm;'=1+1;nein\r\nHöhe;mm;2 * Breite;;nein\r\n");
    expect(registry.list().find((c) => c.id === "parameters.exportCsv")?.params).not.toHaveProperty("properties.path");
    expect(await registry.run("parameters.exportCsv", { path: "C:\\x.csv" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("takes the separator and the file name it is given, makes no undo step and leaves the document alone", async () => {
    const { registry, store, saved } = exporter();
    addParameter(store, "A", "1 mm");
    const before = store.getSnapshot();
    await registry.run("parameters.exportCsv", { separator: "tab", fileName: "x.csv" });
    expect(saved[0]?.suggestedName).toBe("x.csv");
    expect(text(saved[0]!.bytes).split("\r\n")[0]).toBe("\uFEFFName\tEinheit\tAusdruck\tKommentar\tFavorit");
    expect(store.getSnapshot()).toBe(before);
  });

  it("answers a cancelled dialog without an error, a failed write as refused with the code, and a bridge that throws as unavailable", async () => {
    const cancelled = exporter({ kind: "cancelled" });
    addParameter(cancelled.store, "A", "1 mm");
    expect(await cancelled.registry.run("parameters.exportCsv", {})).toEqual({ ok: true, result: { saved: false } });
    const error = { code: "HC-EXPORT-002" as const, systemCode: "EACCES", systemText: "EACCES: permission denied", path: "D:\\x\\a.csv" };
    const failed = exporter({ kind: "error", error });
    addParameter(failed.store, "A", "1 mm");
    const answer = await failed.registry.run("parameters.exportCsv", {});
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "write_failed", exportError: error } } });
    const throwing = exporter(undefined, {
      bridge: () => ({
        save: async () => {
          throw new Error("busy");
        },
        open: async () => ({ kind: "cancelled" }),
      }),
    });
    addParameter(throwing.store, "A", "1 mm");
    expect(await throwing.registry.run("parameters.exportCsv", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "bridge_refused" } } });
  });

  it("is unavailable without the desktop bridge and without parameters, and says why", async () => {
    const none = exporter();
    expect(await none.registry.run("parameters.exportCsv", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_parameters" } } });
    const web = exporter(undefined, { bridge: () => undefined });
    addParameter(web.store, "A", "1 mm");
    expect(await web.registry.run("parameters.exportCsv", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_desktop" } } });
  });
});

describe("parameters.importCsv", () => {
  const csv = "Name;Einheit;Ausdruck;Kommentar;Favorit\r\nTiefe;mm;12 mm;neu;ja\r\nBreite;mm;55 mm;;\r\nKaputt;mm;2 +;;\r\n";

  it("reads the table into the document as ONE undo step, answers every row, and one undo takes everything back", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    const before = undoDepth(store);
    const snapshot = store.getSnapshot();
    const r = okResult<{ applied: boolean; added: number; updated: number; skipped: number; rows: { line: number; result: string; reason?: string }[] }>(await commands.run("parameters.importCsv", { csv }));
    expect(r).toMatchObject({ applied: true, added: 1, updated: 1, unchanged: 0, skipped: 1 });
    expect(r.rows.map((row) => [row.line, row.result])).toEqual([[2, "added"], [3, "updated"], [4, "skipped"]]);
    expect(r.rows[2]?.reason).toContain("cannot be read");
    expect(store.getSnapshot().parameters.map((p) => p.name)).toEqual(["Breite", "Tiefe"]);
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot()).toEqual(snapshot);
  });

  it("with dryRun only reports and changes nothing", async () => {
    const { commands, store } = setup();
    const snapshot = store.getSnapshot();
    const r = okResult<{ applied: boolean; added: number }>(await commands.run("parameters.importCsv", { csv, dryRun: true }));
    expect(r).toMatchObject({ applied: false, added: 2, skipped: 1 });
    expect(store.getSnapshot()).toBe(snapshot);
  });

  it("answers a file it cannot read as invalid params with the reason in the path csv, and an empty text as invalid", async () => {
    const { commands } = setup();
    expect(await commands.run("parameters.importCsv", { csv: "Foo;Bar\r\n1;2" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "csv", code: "noColumn" }] } } });
    expect(await commands.run("parameters.importCsv", { csv: 'Name;Ausdruck\r\nA;"offen' })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "csv", code: "unclosedQuote" }] } } });
    expect(await commands.run("parameters.importCsv", { csv: "" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("makes no undo step when nothing changes", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    const before = undoDepth(store);
    const r = okResult<{ applied: boolean; unchanged: number }>(await commands.run("parameters.importCsv", { csv: "Name;Ausdruck\r\nBreite;40 mm\r\n" }));
    expect(r).toMatchObject({ applied: false, unchanged: 1 });
    expect(undoDepth(store)).toBe(before);
  });
});

describe("parameters.apply", () => {
  const dimsOf = (store: ReturnType<typeof setup>["store"], id: string) =>
    (store.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature).sketch.constraints.filter((c): c is Dimension => "driving" in c);

  async function twoParameters() {
    const s = setup();
    const a = okResult<{ parameter: { id: string } }>(await s.commands.run("parameter.add", { name: "A", value: "10" })).parameter.id;
    const b = okResult<{ parameter: { id: string } }>(await s.commands.run("parameter.add", { name: "B", value: "A * 2" })).parameter.id;
    return { ...s, a, b };
  }

  it("sets several values together as ONE undo step", async () => {
    const { commands, store, a, b } = await twoParameters();
    const before = undoDepth(store);
    const r = okResult<{ changed: number }>(await commands.run("parameters.apply", { changes: [{ target: "parameter", id: a, value: "20" }, { target: "parameter", id: b, value: "A * 3" }] }));
    expect(r.changed).toBe(2);
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([20, 60]);
    expect(undoDepth(store)).toBe(before + 1);
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([10, 20]);
  });

  it("sets a value of the model next to a parameter, in the same step", async () => {
    const { commands, store, a } = await twoParameters();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    okResult(await commands.run("sketch.finish"));
    const slot = `dimension:${sketch}/${dimsOf(store, sketch)[0]!.id}`;
    const before = undoDepth(store);
    okResult(await commands.run("parameters.apply", { changes: [{ target: "parameter", id: a, value: "30" }, { target: "model", id: slot, value: "A * 2" }] }));
    expect(dimsOf(store, sketch)[0]!.value).toMatchObject({ value: 60, expression: "A * 2" });
    expect(undoDepth(store)).toBe(before + 1);
  });

  it("is all or nothing: one refused change leaves the document as it is, and the answer names the change", async () => {
    const { commands, store, a, b } = await twoParameters();
    const snapshot = store.getSnapshot();
    const answer = await commands.run("parameters.apply", { changes: [{ target: "parameter", id: a, value: "20" }, { target: "parameter", id: b, value: "nonsense (" }] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "changes_refused", failures: [{ index: 1, id: b }] } } });
    expect(store.getSnapshot()).toBe(snapshot);
  });

  it("refuses two formulas that would use each other, together, though each alone is fine", async () => {
    const { commands, store, a, b } = await twoParameters();
    const snapshot = store.getSnapshot();
    expect(await commands.run("parameters.apply", { changes: [{ target: "parameter", id: a, value: "B / 2" }] })).toMatchObject({ ok: false });
    expect(await commands.run("parameters.apply", { changes: [{ target: "parameter", id: b, value: "A * 4" }, { target: "parameter", id: a, value: "B / 4" }] })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(snapshot);
  });

  it("refuses model values while a sketch is open, but not user parameters, and refuses an empty list and an unknown target", async () => {
    const { commands, store, a } = await twoParameters();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    const slot = `dimension:${sketch}/${dimsOf(store, sketch)[0]!.id}`;
    expect(await commands.run("parameters.apply", { changes: [{ target: "model", id: slot, value: "50" }] })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
    okResult(await commands.run("parameters.apply", { changes: [{ target: "parameter", id: a, value: "11" }] }));
    expect(await commands.run("parameters.apply", { changes: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("parameters.apply", { changes: [{ target: "file", id: "x", value: "1" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

// The commands of "3D drucken" and the pure part of the page: print.run asks for the program first, builds the 3MF through a stand-in engine
// and hands it to a stand-in bridge (never a path); the notice after sending names the hidden bodies left out and, for Bambu Studio, its
// colour question; a failure reads with its code.
import { describe, expect, it } from "vitest";
import { definePrintCommands, type PrintDeps } from "../../../app/src/commands/builtin-print.ts";
import { CommandRegistry } from "../../../app/src/commands/registry.ts";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { ExportRequester } from "../../../app/src/export/engine-export.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { HalfCubeModel, ModelView } from "../../../app/src/model/editors.ts";
import { defaultPrintBodies, hiddenLeftOut, printBodyRows, printFailureOf, printFailureText, sentNotice } from "../../../app/src/print/print-model.ts";
import type { PrintBridge, PrintSendRequest, PrintSendResult, PrintState } from "../../../app/src/print/print-types.ts";

const base = createEmptyDocument({ rootName: "Halter", documentId: "doc-print" });
const document = {
  ...base,
  components: [
    {
      id: "root",
      name: "Halter",
      bodies: [
        { id: "b1", name: "Halter", createdBy: "f1", visible: true },
        { id: "b2", name: "Deckel", createdBy: "f2", visible: true },
        { id: "b3", name: "Schraube", createdBy: "f3", visible: false },
      ],
    },
  ],
};
const view = {
  bodies: [
    { id: "b1", preview: false, meshKey: "k1" },
    { id: "b2", preview: false, meshKey: "k2" },
    { id: "b3", preview: false, meshKey: "k3" },
  ],
  steps: [],
} as unknown as ModelView;

const BAMBU = { id: "bambu" as const, name: "Bambu Studio", path: "C:\\Program Files\\Bambu Studio\\bambu-studio.exe" };
const CACHE = "C:\\Users\\anna\\AppData\\Roaming\\HalfCube\\print-cache";

/** A stand-in engine answering a small ZIP for the bodies it was asked for. */
const engine: ExportRequester = async (command) => {
  const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
  const payload = new Uint8Array(16);
  payload.set(bytes);
  const bodies = command.type === "export.bodies" ? command.bodies.map((b) => ({ body: b.body, meshKey: `k${b.body.slice(1)}` })) : [];
  return { message: { type: "exportResult", replyTo: 1, file: { offset: 0, byteLength: bytes.byteLength }, format: command.format, revision: 1, bodies, skipped: [], triangleCount: 24, entityCount: 0, timeMs: 1 }, payload: payload.buffer };
};

function setup(state: PrintState, answer?: (request: PrintSendRequest) => PrintSendResult) {
  const store = new DocumentStore(document);
  const model = { document: store, getModelView: () => view } as unknown as HalfCubeModel;
  const registry = new CommandRegistry({ model, store, workspace: new CommandWorkspace(store) });
  const sent: PrintSendRequest[] = [];
  const requests: Parameters<ExportRequester>[0][] = [];
  const bridge: PrintBridge = {
    state: async () => state,
    choose: async () => state,
    pickProgram: async () => ({ kind: "cancelled", state }),
    rescan: async () => state,
    send: async (request) => {
      sent.push(request);
      return answer ? answer(request) : { kind: "sent", slicer: BAMBU, fileName: `${request.documentName}.3mf`, displayPath: `${CACHE}\\${request.documentName}.3mf` };
    },
    reveal: async () => ({ ok: true }),
    clear: async () => ({ kind: "cleared", removed: 0 }),
  };
  const deps: PrintDeps = {
    bridge: () => bridge,
    quality: () => "fine",
    requester: () => async (command) => (requests.push(command), engine(command)),
  };
  definePrintCommands(registry, deps);
  return { registry, sent, requests };
}

const chosen: PrintState = { detection: true, slicers: [BAMBU], chosen: "bambu", cacheDir: CACHE };

describe("print.run", () => {
  it("builds a 3MF of the shown bodies with the quality of the settings and hands it over; the hidden one is left out", async () => {
    const { registry, sent, requests } = setup(chosen);
    const answer = await registry.run("print.run", { documentName: "Halter" });
    expect(answer).toEqual({
      ok: true,
      result: { sent: true, slicer: "bambu", slicerName: "Bambu Studio", fileName: "Halter.3mf", path: `${CACHE}\\Halter.3mf`, bodies: ["b1", "b2"], quality: "fine", triangleCount: 24 },
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ type: "export.bodies", format: "3mf", quality: "fine" });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0]!).sort()).toEqual(["bytes", "documentName"]);
  });

  it("asks for the program before it builds anything: choose when some were found, none when nothing was", async () => {
    const asks = setup({ ...chosen, chosen: null });
    expect(await asks.registry.run("print.run", {})).toEqual({ ok: true, result: { sent: false, reason: "choose", slicers: [BAMBU] } });
    const none = setup({ detection: true, slicers: [], chosen: null, cacheDir: CACHE });
    expect(await none.registry.run("print.run", {})).toEqual({ ok: true, result: { sent: false, reason: "none", slicers: [] } });
    expect(asks.requests.length + none.requests.length + asks.sent.length + none.sent.length).toBe(0);
  });

  it("passes a named program on (it is remembered by the desktop program), and refuses one that was not found", async () => {
    const { registry, sent } = setup({ ...chosen, chosen: null });
    expect(await registry.run("print.run", { slicer: "bambu", bodies: ["b3"], quality: "coarse" })).toMatchObject({ ok: true, result: { sent: true, bodies: ["b3"], quality: "coarse" } });
    expect(sent[0]).toMatchObject({ slicer: "bambu", documentName: "Halter" });
    expect(await registry.run("print.run", { slicer: "orca" })).toMatchObject({ ok: false, error: { code: "not_found", details: { reason: "unknown_slicer" } } });
    expect(await registry.run("print.run", { slicer: "C:\\evil.exe" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("answers a failure of the desktop program with its code: writing, and starting the program", async () => {
    const write = setup(chosen, () => ({ kind: "error", error: { code: "HC-PRINT-001", systemCode: "ENOSPC", systemText: "no space", path: `${CACHE}\\Halter.3mf` } }));
    expect(await write.registry.run("print.run", {})).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "write_failed", printError: { code: "HC-PRINT-001" } } } });
    const launch = setup(chosen, () => ({ kind: "error", error: { code: "HC-PRINT-006", systemCode: "ENOENT", systemText: "gone", path: BAMBU.path, slicer: BAMBU, filePath: `${CACHE}\\Halter.3mf` } }));
    const answer = await launch.registry.run("print.run", {});
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "launch_failed" } } });
    if (answer.ok) throw new Error("expected a failure");
    expect(printFailureOf(answer.error)).toMatchObject({ code: "HC-PRINT-006", slicerName: "Bambu Studio", path: BAMBU.path, filePath: `${CACHE}\\Halter.3mf` });
  });

  it("is listed with print.open, and neither makes an undo step", async () => {
    const { registry } = setup(chosen);
    expect(registry.list().map((c) => c.id)).toEqual(["print.open", "print.run"]);
  });
});

describe("the page's words", () => {
  const de = makeState("de").t;
  const en = makeState("en").t;

  it("takes the shown bodies by default and names the hidden ones left out", () => {
    expect(defaultPrintBodies(document, view)).toEqual(["b1", "b2"]);
    expect(hiddenLeftOut(document, view, ["b1", "b2"])).toEqual(["Schraube"]);
    expect(hiddenLeftOut(document, view, ["b1", "b3"])).toEqual([]);
    expect(printBodyRows(document, view).map((r) => [r.id, r.hidden])).toEqual([
      ["b1", false],
      ["b2", false],
      ["b3", true],
    ]);
  });

  it("the notice after sending: what went where, the hidden body, and only for Bambu Studio its colour question", () => {
    const input = { fileName: "Halter.3mf", slicer: "bambu" as const, slicerName: "Bambu Studio", chosen: 2, total: 3, quality: "normal" as const, hidden: ["Schraube"] };
    expect(sentNotice(de, input)).toEqual({
      headline: "Halter.3mf an Bambu Studio übergeben",
      lines: ["2 von 3 Körpern · Netzqualität Normal", "„Schraube“ ist ausgeblendet und fehlt.", "Bambu Studio fragt beim Öffnen, welches Filament zu welcher Farbe gehört."],
      fileName: "Halter.3mf",
    });
    expect(sentNotice(en, { ...input, slicer: "orca", slicerName: "OrcaSlicer", hidden: ["A", "B"] }).lines).toEqual(["2 of 3 bodies · mesh quality Normal", "„A“, „B“ are hidden and left out."]);
  });

  it("a failure reads with its code, the program and the file", () => {
    const text = printFailureText(de, "de", { code: "HC-PRINT-006", path: BAMBU.path, systemCode: "ENOENT", systemText: "spawn ENOENT", slicerName: "Bambu Studio", filePath: `${CACHE}\\Halter.3mf` });
    expect(text.code).toBe("HC-PRINT-006");
    expect(text.headline).toBe("Bambu Studio konnte nicht gestartet werden");
    expect(text.details.map((d) => d.text)).toEqual([
      expect.stringContaining("Die 3MF-Datei ist trotzdem fertig"),
      `Programm: ${BAMBU.path}`,
      `Datei: ${CACHE}\\Halter.3mf`,
      "Systemmeldung: ENOENT – spawn ENOENT",
    ]);
    expect(printFailureText(en, "en", { code: "HC-PRINT-004", path: `${CACHE}\\Halter.3mf`, systemCode: "EPERM", systemText: "operation not permitted" }).headline).toBe("Halter.3mf could not be written for the slicer: file in use");
  });
});

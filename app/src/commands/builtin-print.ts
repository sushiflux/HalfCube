// Commands of "3D drucken": "print.open" asks the main window for the dialog "Körper und Qualität" (the File menu entry "3D drucken…"; the first
// time it asks for the slicer), "print.run" builds a 3MF of the chosen bodies through the engine (the same file as the 3MF export: one object per
// body, with name and colour, in millimetres) and hands it to the desktop program, which writes it into its cache folder and starts the chosen
// slicer with it. Neither changes the document, so none makes an undo step.
// The page never names a program or a path: a slicer is named by its id, and only programs the desktop program found or the user picked in its
// own file dialog have one.
import { branding } from "../branding.ts";
import { buildEngineExport, defaultExportBodies, type ExportRequester } from "../export/engine-export.ts";
import { existingBodyIds } from "../export/export-file.ts";
import { MESH_QUALITIES, type MeshQuality } from "../files/export-types.ts";
import { getDesktopBridge } from "../platform.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { requestPrintDialog } from "../print/print-events.ts";
import { KNOWN_SLICERS, MAX_PRINT_BYTES, MAX_PRINT_NAME, type PrintBridge, type SlicerId } from "../print/print-types.ts";
import { fail, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { array, object, oneOf, optional, string } from "./params.ts";

const SLICER_IDS = [...KNOWN_SLICERS, "custom"] as const satisfies readonly SlicerId[];

/** What the commands need from outside; the defaults are the desktop bridge and the running program. Tests hand in their own. */
export interface PrintDeps {
  bridge(): PrintBridge | undefined;
  /** The mesh quality of the settings page "Drucken". */
  quality(): MeshQuality;
  /** The way to the engine; absent when no engine side exists. */
  requester(ctx: CommandContext): ExportRequester | undefined;
}

export const defaultPrintDeps: PrintDeps = {
  bridge: () => getDesktopBridge()?.print,
  quality: () => settingsStore.getState().printQuality,
  requester: (ctx) => {
    const analysis = ctx.model.analysis;
    return analysis ? (command) => analysis.request(command) : undefined;
  },
};

const noDesktop: Unavailable = { reason: "needs_desktop", message: "3D printing is available only in the desktop program." };

export function definePrintCommands(registry: CommandRegistry, deps: PrintDeps = defaultPrintDeps): void {
  const available = (ctx: AvailabilityContext): true | Unavailable => {
    if (!deps.bridge()) return noDesktop;
    return existingBodyIds(ctx.store.getSnapshot(), ctx.model.getModelView()).length > 0 ? true : { reason: "no_bodies", message: "The model has no bodies to print." };
  };

  registry.define({
    id: "print.open",
    title: "commands.print.open",
    params: object({}),
    undo: "none",
    duringGesture: "run",
    available,
    run: () => {
      const r = requestPrintDialog({ action: "dialog" });
      if (!r.ok) fail("unavailable", `The 3D print dialog cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });

  registry.define({
    id: "print.run",
    title: "commands.print.run",
    params: object({
      bodies: optional(array(string({ minLength: 1 }), { minItems: 1, description: "The ids of the bodies to print. Absent: the shown bodies (every body when all are hidden)." })),
      quality: optional(oneOf(MESH_QUALITIES, { description: "How finely curved faces are cut into triangles (coarse 0.1 mm / 20°, normal 0.02 mm / 10°, fine 0.005 mm / 5°). Absent: the setting of the page \"Drucken\"." })),
      slicer: optional(
        oneOf(SLICER_IDS, {
          description: "Open in this program and remember it: \"bambu\", \"orca\", \"prusa\" (when the program found it) or \"custom\" (the program the user picked). Absent: the remembered one.",
        }),
      ),
      documentName: optional(string({ minLength: 1, maxLength: MAX_PRINT_NAME, description: "The name the file in the cache folder gets (without a folder). Absent: the name of the top component." })),
    }),
    undo: "none",
    duringGesture: "run",
    available,
    run: async (ctx, p) => {
      const bridge = deps.bridge() ?? fail("unavailable", noDesktop.message, { reason: noDesktop.reason });
      const doc = ctx.store.getSnapshot();
      const view = ctx.model.getModelView();
      // Which program: asked first, so nothing is built when the user still has to choose one (or none was found).
      let state;
      try {
        state = await bridge.state();
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        return fail("unavailable", `The desktop program did not answer: ${text}`, { reason: "bridge_refused", error: text });
      }
      if (p.slicer !== undefined && !state.slicers.some((s) => s.id === p.slicer)) {
        return fail("not_found", `"${p.slicer}" is not a program that was found or picked.`, { reason: "unknown_slicer", slicers: state.slicers.map((s) => s.id) });
      }
      if (p.slicer === undefined && state.chosen === null) return { sent: false as const, reason: state.slicers.length === 0 ? ("none" as const) : ("choose" as const), slicers: state.slicers };

      const bodies = p.bodies ?? defaultExportBodies(doc, view);
      const quality = p.quality ?? deps.quality();
      const built = await buildEngineExport({ format: "3mf", doc, view, bodies, quality, nested: false, request: deps.requester(ctx) });
      if (!built.ok) {
        switch (built.reason) {
          case "no_bodies":
            return fail("unavailable", "The model has no bodies to print.", { reason: "no_bodies" });
          case "unknown_body":
            return fail("not_found", `The model has no body "${built.id}".`, { id: built.id });
          case "too_large":
            return fail("refused", `The file would have ${built.size} bytes; at most ${built.maxSize} bytes can be printed.`, { reason: "too_large", size: built.size, maxSize: built.maxSize });
          case "engine_failed":
            return fail("engine", `The engine built no file: ${built.message}`, { reason: "engine_failed", cause: built.cause, ...(built.engineCode ? { engineCode: built.engineCode } : {}) });
          // A sketch is only asked for by DXF; a 3MF never gets here.
          case "no_sketch":
          case "unknown_sketch":
            return fail("internal", "The 3MF file could not be built.", { reason: built.reason });
        }
      }
      if (built.bytes.byteLength > MAX_PRINT_BYTES) {
        return fail("refused", `The file would have ${built.bytes.byteLength} bytes; at most ${MAX_PRINT_BYTES} bytes can be printed.`, { reason: "too_large", size: built.bytes.byteLength, maxSize: MAX_PRINT_BYTES });
      }
      const documentName = p.documentName ?? (doc.components[0]?.name || branding.name);
      let result;
      try {
        result = await bridge.send({ bytes: built.bytes, documentName, ...(p.slicer !== undefined ? { slicer: p.slicer } : {}) });
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        return fail("unavailable", `The desktop program did not take the file: ${text}`, { reason: "bridge_refused", error: text });
      }
      switch (result.kind) {
        case "choose":
        case "none":
          return { sent: false as const, reason: result.kind, slicers: result.state.slicers };
        case "sent":
          return { sent: true as const, slicer: result.slicer.id, slicerName: result.slicer.name, fileName: result.fileName, path: result.displayPath, bodies: built.bodies, quality, triangleCount: built.triangleCount };
        case "error": {
          const e = result.error;
          const reason = e.code === "HC-PRINT-006" ? "launch_failed" : "write_failed";
          return fail("refused", `${reason === "launch_failed" ? "The slicer could not be started" : "The file could not be written"} (${e.code}${e.systemCode ? `, ${e.systemCode}` : ""}): ${e.systemText || "no system message"}`, {
            reason,
            printError: e,
          });
        }
      }
    },
  });
}

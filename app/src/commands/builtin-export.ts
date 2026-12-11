// Commands of the export: "export.run" builds the file of a format from the document and has the desktop program write it where the user
// chooses in the system's save dialog; "export.open" opens the export dialog (the File menu and other dialogs, such as the bill of
// materials, send the same window event, defined in materials/dialog-events.ts). The work is in export/export-file.ts. Neither command changes the document, so none makes an undo step.
// The page never names a path: the save dialog is the only way to a target, and a file name given here is only the dialog's first suggestion.
import { CSV_SEPARATORS } from "../export/csv-text.ts";
import { buildExportFile, existingBodyIds, suggestedFileName, type BomCsvFunction } from "../export/export-file.ts";
import { EXPORT_FORMATS, EXPORT_FORMAT_IDS, type ExportBridge, type ExportFormatId } from "../files/export-types.ts";
import type { DialogLabels } from "../files/types.ts";
import { i18n } from "../i18n/runtime.ts";
import { bomCsv } from "../materials/bom-csv.ts";
import { requestExportDialog } from "../materials/dialog-events.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { getDesktopBridge } from "../platform.ts";
import { fail, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { array, boolean, object, oneOf, optional, string } from "./params.ts";

/** What the commands need from outside; the defaults are the desktop bridge and the running interface. Tests hand in their own. */
export interface ExportDeps {
  bridge(): ExportBridge | undefined;
  bomCsv(): BomCsvFunction;
  language(): Language;
  /** The words of the interface that go into the save dialog and the suggested file name. */
  words(format: ExportFormatId): { fileKind: string; labels: DialogLabels };
}

export const defaultExportDeps: ExportDeps = {
  bridge: () => getDesktopBridge()?.exporter,
  bomCsv: () => bomCsv,
  language: () => i18n.getState().language,
  words: (format) => {
    const { t } = i18n.getState();
    return {
      fileKind: t(`steps.export.formats.${format}.fileKind` as MessageKey),
      labels: { title: t("steps.export.saveDialogTitle"), filterName: t(`steps.export.formats.${format}.filterName` as MessageKey) },
    };
  },
};

const noDesktop: Unavailable = { reason: "needs_desktop", message: "Exporting files is available only in the desktop program." };

export function defineExportCommands(registry: CommandRegistry, deps: ExportDeps = defaultExportDeps): void {
  const needsDesktop = (): true | Unavailable => (deps.bridge() ? true : noDesktop);

  registry.define({
    id: "export.open",
    title: "commands.export.open",
    params: object({
      format: optional(oneOf(EXPORT_FORMAT_IDS, { description: "The format the dialog starts with. Absent: the first one." })),
      bodies: optional(array(string({ minLength: 1 }), { description: "The ids of the bodies the dialog starts with chosen. Absent: all bodies." })),
    }),
    undo: "none",
    // Opening a dialog changes nothing in the document.
    duringGesture: "run",
    available: needsDesktop,
    run: (_ctx, p) => {
      const r = requestExportDialog({ ...(p.format !== undefined ? { format: p.format } : {}), ...(p.bodies !== undefined ? { bodies: p.bodies } : {}) });
      if (!r.ok) fail("unavailable", `The export dialog cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });

  registry.define({
    id: "export.run",
    title: "commands.export.run",
    params: object({
      format: oneOf(EXPORT_FORMAT_IDS, { description: `The format of the file: ${EXPORT_FORMAT_IDS.map((id) => `"${id}" (${EXPORT_FORMATS[id].extension})`).join(", ")}.` }),
      bodies: optional(array(string({ minLength: 1 }), { minItems: 1, description: "The ids of the bodies to export. Absent: every body of the model." })),
      separator: optional(oneOf(CSV_SEPARATORS, { description: "CSV only: the separator of the columns. Absent: the one of the interface language (semicolon for German, comma for English)." })),
      bom: optional(boolean({ description: "CSV only: write a UTF-8 byte order mark so spreadsheets read the umlauts (default true)." })),
      fileName: optional(string({ minLength: 1, maxLength: 200, description: "The file name the save dialog starts with, without a folder. The dialog stays: there is no way to name a path." })),
    }),
    undo: "none",
    // Not while a dialog holds the preview: the model then shows the dialog's preview, in which a body that is being edited is a preview body and is left out
    // (and the volumes in a list are those of the preview), so the file would not be the committed document's. The command answers busy, like the other commands.
    duringGesture: "run",
    available: (ctx: AvailabilityContext) => {
      const desktop = needsDesktop();
      if (desktop !== true) return desktop;
      return existingBodyIds(ctx.store.getSnapshot(), ctx.model.getModelView()).length > 0 ? true : { reason: "no_bodies", message: "The model has no bodies to export." };
    },
    run: async (ctx, p) => {
      const bridge = deps.bridge() ?? fail("unavailable", noDesktop.message, { reason: noDesktop.reason });
      const doc = ctx.store.getSnapshot();
      const language = deps.language();
      const words = deps.words(p.format);
      const built = buildExportFile({
        format: p.format,
        doc,
        view: ctx.model.getModelView(),
        language,
        bodies: p.bodies,
        separator: p.separator,
        bom: p.bom,
        bomCsv: deps.bomCsv(),
      });
      if (!built.ok) {
        switch (built.reason) {
          case "no_bodies":
            return fail("unavailable", "The model has no bodies to export.", { reason: "no_bodies" });
          case "unknown_body":
            return fail("not_found", `The model has no body "${built.id}".`, { id: built.id });
          case "too_large":
            return fail("refused", `The file would have ${built.size} bytes; at most ${built.maxSize} bytes can be exported.`, { reason: "too_large", size: built.size, maxSize: built.maxSize });
        }
      }
      const suggestedName = p.fileName ?? suggestedFileName(doc, words.fileKind, EXPORT_FORMATS[p.format].extension);
      let result;
      try {
        result = await bridge.save({ format: p.format, bytes: built.bytes, suggestedName, labels: words.labels });
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        return fail("unavailable", `The desktop program did not take the export: ${text}`, { reason: "bridge_refused", error: text });
      }
      switch (result.kind) {
        case "cancelled":
          return { saved: false as const };
        case "saved":
          return { saved: true as const, name: result.displayName, path: result.displayPath, bodies: built.bodies };
        case "error": {
          const e = result.error;
          return fail("refused", `The file could not be written (${e.code}${e.systemCode ? `, ${e.systemCode}` : ""}): ${e.systemText || "no system message"}`, { reason: "write_failed", exportError: e });
        }
      }
    },
  });
}

// A file dragged onto the window opens the import dialog with it. While a file is over the window an outline and a line say so; the drop itself is read here
// (the page gets the bytes of the dropped file, never a path) and handed to the dialog like a file the native dialog chose. More than one file: the first.
// A file is never navigated to: the browser's own handling of a dropped file is switched off for the whole window.
import { useEffect, useRef, useState } from "react";
import { MAX_CAD_FILE_BYTES, MAX_MESH_BYTES } from "../../engine/generated/protocol.ts";
import type { FileFlow } from "../../files/flow.ts";
import { showImportDialog } from "../../files/host.ts";
import { filePrompts } from "../../files/prompts.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { Glyph } from "../../ui/Glyph.tsx";

const MAX_IMPORT_BYTES = Math.max(MAX_CAD_FILE_BYTES, MAX_MESH_BYTES);

const hasFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes("Files");

export function ImportDrop({ flow, blocked = null }: { flow: FileFlow | null; blocked?: string | null }) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  // dragenter and dragleave come for every element the pointer crosses: only the first enter and the last leave count.
  const depth = useRef(0);
  // Why a dropped file is not taken: the workspace (no import in the animation) or this build of the interface.
  const refused = blocked ?? lockedReason("file", "drop");

  useEffect(() => {
    if (flow === null) return;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setOver(true);
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = refused === undefined ? "copy" : "none";
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      const file = event.dataTransfer?.files[0];
      if (!file || refused !== undefined) return;
      void (async () => {
        if (file.size > MAX_IMPORT_BYTES) {
          await filePrompts.ask<"problem">({ kind: "problem", problem: { code: "HC-FILE-002", name: file.name, size: file.size, maxSize: MAX_IMPORT_BYTES } });
          return;
        }
        let bytes: Uint8Array;
        try {
          bytes = new Uint8Array(await file.arrayBuffer());
        } catch (error) {
          await filePrompts.ask<"problem">({ kind: "problem", problem: { code: "HC-FILE-001", name: file.name, systemText: error instanceof Error ? error.message : String(error) } });
          return;
        }
        showImportDialog({ displayName: file.name, bytes });
      })();
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [flow, refused]);

  if (!over) return null;
  return (
    <div aria-hidden="true" data-testid="import-drop" className="pointer-events-none fixed inset-2 z-[60] grid place-items-center rounded-card border-2 border-dashed border-primary bg-primary-soft/60">
      <span className="flex items-center gap-2 rounded-card border border-primary bg-surface px-4 py-2 text-[14px] font-semibold text-fg shadow-card">
        <Glyph name="fileImport" strokeWidth={1.8} />
        {refused ?? t("steps.import.dropHint")}
      </span>
    </div>
  );
}

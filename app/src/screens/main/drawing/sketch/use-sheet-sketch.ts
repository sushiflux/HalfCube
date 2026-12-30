// The open sketch on a sheet as the window runs it: its editor, the layer that draws it on the drawing table and the session of its tools. The session is the one every sketch
// has; here it offers fewer tools and takes plain numbers. The layer comes from the table (SheetSketchMode.tsx), which knows where the paper lies.
import { useEffect, useRef, useState } from "react";
import type { CommandWorkspace, WorkspaceState } from "../../../../commands/workspace.ts";
import type { SketchEditor, SketchView } from "../../../../model/index.ts";
import type { SketchLayer, SketchLayerOptions } from "../../../../viewport/sketch/types.ts";
import { SketchSession, type Rejection, type RejectChoice } from "../../../sketch/session.ts";
import { offeredOnSheet } from "../../../sketch/sheet-tools.ts";
import type { ToolId } from "../../../sketch/tool.ts";
import { useSketchView } from "../../hooks.ts";

export type SheetSketchAt = NonNullable<WorkspaceState["sheetSketch"]> & { readonly view?: string };

export interface SheetSketchOptions {
  workspace: CommandWorkspace;
  /** The open sketch when it is one on a sheet, and where it lies. */
  editor: SketchEditor | null;
  at: SheetSketchAt | null;
  options: SketchLayerOptions;
  decimalComma: boolean;
  reject: (rejection: Rejection) => Promise<RejectChoice>;
  onTool: (id: ToolId) => void;
  /** The key of a tool was pressed that a sketch on a sheet does not have. */
  onNotOffered: () => void;
}

export interface SheetSketch {
  readonly at: SheetSketchAt | null;
  readonly editor: SketchEditor | null;
  readonly view: SketchView | null;
  readonly session: SketchSession | null;
  readonly layer: SketchLayer | null;
  readonly setLayer: (layer: SketchLayer | null) => void;
  readonly options: SketchLayerOptions;
}

export function useSheetSketch({ workspace, editor, at, options, decimalComma, reject, onTool, onNotOffered }: SheetSketchOptions): SheetSketch {
  const view = useSketchView(editor);
  const [layer, setLayer] = useState<SketchLayer | null>(null);
  const [session, setSession] = useState<SketchSession | null>(null);
  const latest = useRef({ options, decimalComma, reject, onTool, onNotOffered });
  useEffect(() => {
    latest.current = { options, decimalComma, reject, onTool, onNotOffered };
  });
  useEffect(() => {
    if (!editor || !layer) return;
    const store = workspace.sketchStore;
    const opened = new SketchSession({
      editor,
      layer,
      options: latest.current.options,
      reject: (rejection) => latest.current.reject(rejection),
      decimalComma: latest.current.decimalComma,
      settings: () => store.getSnapshot().settings,
      onTool: (id) => latest.current.onTool(id),
      offers: offeredOnSheet,
      onNotOffered: () => latest.current.onNotOffered(),
      formulas: false,
    });
    setSession(opened);
    return () => {
      opened.dispose();
      setSession(null);
    };
  }, [workspace, editor, layer]);
  useEffect(() => {
    session?.setOptions(options);
  }, [session, options]);
  return { at, editor, view, session, layer, setLayer, options };
}

// The see-through value of bodies in the main window, in one place: gives the 3D view the opacity the document says (in every view), opens
// the context menu for a body or component row of the tree and for a right-click on a body in the view, previews the slider live, and runs
// the command that takes the value when the menu closes (one undo step, or a hint in the status line when the model is busy). Selecting
// never looks at the value.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { allBodies, opacityOfTransparency, transparencyOf } from "../../document/body-transparency.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { requestAppearanceDialog } from "../../commands/builtin-appearance.ts";
import { requestMaterialDialog } from "../../commands/builtin-material.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { EntityRef, Viewport } from "../../viewport/index.ts";
import type { Failure } from "./report.tsx";
import { MaterialMenuEntries, type MaterialDialogKind } from "./MaterialMenuEntries.tsx";
import { TransparencyMenu } from "./TransparencyMenu.tsx";
import { refusalLine } from "./toolbar-dialog.ts";
import { bodiesOfRef, bodiesOfSelection, chooseTargets, namedValues, summaryOfBodies, type TransparencyRequest } from "./transparency-model.ts";
import type { TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface BodyTransparencyOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  /** A change of the engine's bodies (the view uploads them with the document's values; this applies them again to be sure). */
  modelRevision: unknown;
  /** True while nothing else owns the view's mouse (no open sketch, no command that picks). */
  enabled: boolean;
  /** What is selected in the view. */
  selection: readonly EntityRef[];
  /** Selects things in the view like a click does. */
  select: (refs: readonly EntityRef[]) => void;
  /** More entries for the menu of a body row of the tree (renaming, deleting ...); the function gets the row's id and the way to end the menu. */
  extraEntries?: ((rowId: string, done: () => void) => ReactNode) | undefined;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface BodyTransparency {
  /** The menu (it draws into the page's body, so it can stand anywhere in the window), or null while it is closed. */
  menu: ReactNode;
  /** The menu of a body row or component row of the tree. */
  openForRow: (row: TreeRow, at: { x: number; y: number }) => void;
  /** At least one body of the document is see-through (the quick option "Alle undurchsichtig" is only on then). */
  anyTransparent: boolean;
  /** Sets every see-through body to 0 % as one undo step. */
  makeAllOpaque: () => Promise<void>;
}

export function useBodyTransparency({ model, doc, viewport, modelRevision, enabled, selection, select, extraEntries, show, report }: BodyTransparencyOptions): BodyTransparency {
  const { t } = useI18n();
  const [request, setRequest] = useState<TransparencyRequest | null>(null);
  // The value the slider shows while the menu is open: only the view follows it, never the document.
  const previewRef = useRef<{ ids: ReadonlySet<string>; value: number } | null>(null);
  const latest = useRef({ doc, selection, enabled });
  useEffect(() => {
    latest.current = { doc, selection, enabled };
  });

  /** Every body of the document gets its opacity (the previewed value where there is one). */
  const apply = useCallback(() => {
    if (!viewport) return;
    const preview = previewRef.current;
    for (const body of allBodies(latest.current.doc)) {
      const percent = preview?.ids.has(body.id) ? preview.value : transparencyOf(body);
      viewport.setBodyOpacity(body.id, opacityOfTransparency(percent));
    }
  }, [viewport]);
  const key = useMemo(
    () =>
      allBodies(doc)
        .map((b) => `${b.id}:${transparencyOf(b)}`)
        .join(","),
    [doc],
  );
  useEffect(() => {
    apply();
  }, [apply, key, modelRevision]);

  const open = useCallback((next: TransparencyRequest) => {
    if (next.bodies.length > 0) setRequest(next);
  }, []);

  const openForRow = useCallback(
    (row: TreeRow, at: { x: number; y: number }) => {
      const { doc: current, selection: selected } = latest.current;
      if (row.kind === "component" && row.componentId) {
        const component = current.components.find((c) => c.id === row.componentId);
        if (!component) return;
        open({ ...at, bodies: component.bodies.map((b) => b.id), component: { id: component.id, name: component.name }, source: { kind: "tree", rowId: row.id } });
      } else if (row.kind === "body" && row.bodyId) {
        open({ ...at, bodies: chooseTargets([row.bodyId], bodiesOfSelection(current, selected)), component: null, source: { kind: "tree", rowId: row.id } });
      }
    },
    [open],
  );

  // A right-click on a body, a face or an edge of it, or a component in the view. What is under the pointer wins: when it is part of a
  // selection of several bodies the menu is for the whole selection, otherwise the thing is selected and the menu is for it alone.
  useEffect(() => {
    if (!viewport) return;
    return viewport.on("contextMenu", (pick, at) => {
      const { doc: current, selection: selected, enabled: on } = latest.current;
      if (!on || !pick) return;
      const clicked = bodiesOfRef(current, pick.ref);
      if (clicked.length === 0) return;
      const targets = chooseTargets(clicked, bodiesOfSelection(current, selected));
      const wholeSelection = targets.length !== clicked.length || targets.some((id, i) => id !== clicked[i]);
      if (!wholeSelection) select([pick.ref]);
      const componentId = !wholeSelection && pick.ref.kind === "component" ? pick.ref.componentId : null;
      const component = componentId === null ? undefined : current.components.find((c) => c.id === componentId);
      open({ ...at, bodies: targets, component: component ? { id: component.id, name: component.name } : null, source: { kind: "view" } });
    });
  }, [viewport, open, select]);

  // The menu goes with the mode: when something else takes the view's mouse (a sketch opens) it closes without taking anything.
  useEffect(() => {
    if (enabled) return;
    previewRef.current = null;
    apply();
  }, [enabled, apply]);
  const [seenEnabled, setSeenEnabled] = useState(enabled);
  if (seenEnabled !== enabled) {
    setSeenEnabled(enabled);
    if (!enabled && request !== null) setRequest(null);
  }
  // Whatever way the menu ends, the view shows the document's values again (after the command, so nothing flashes back in between).
  useEffect(() => {
    if (request === null && previewRef.current === null) apply();
  }, [request, apply]);

  const onPreview = useCallback(
    (value: number | null) => {
      const ids = request ? new Set(request.bodies) : new Set<string>();
      previewRef.current = value === null ? null : { ids, value };
      apply();
    },
    [request, apply],
  );

  /** Runs the command that takes the value; a busy model shows a hint in the status line, any other failure opens the failure window. */
  const commit = useCallback(
    async (value: number, bodies: readonly string[]): Promise<void> => {
      const answer = await model.commands.run("body.setTransparency", { value, bodies: [...bodies] });
      if (answer.ok) return;
      if (answer.error.code === "busy") {
        show({ text: t("main.tree.eyeBusy"), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.transparencyTitle"), code: "HC-MAIN-023", text: t("main.errors.transparencyText"), error: new Error(answer.error.message) });
    },
    [model, show, report, t],
  );

  const onClose = useCallback(
    async (value: number | null) => {
      const closing = request;
      setRequest(null);
      if (closing?.source.kind === "tree") {
        const rowId = closing.source.rowId;
        // The focus goes back to the row the menu was opened on (after the menu is gone from the page).
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(rowId)}"]`)?.focus());
      }
      if (value === null || !closing) {
        previewRef.current = null;
        apply();
        return;
      }
      await commit(value, closing.bodies);
      previewRef.current = null;
      apply();
    },
    [request, apply, commit],
  );

  /** "Alle undurchsichtig" of the navigation bar: every body that is see-through goes to 0 %, as one undo step through the same command. */
  const makeAllOpaque = useCallback(async () => {
    const seeThrough = allBodies(latest.current.doc).filter((b) => transparencyOf(b) > 0);
    if (seeThrough.length === 0) return;
    await commit(0, seeThrough.map((b) => b.id));
    previewRef.current = null;
    apply();
  }, [apply, commit]);

  /**
   * "Physisches Material…" and "Darstellung…" of the menu: the menu's target becomes the selection (a click in the view has selected it already; a row of the
   * tree selects its body or component), then the dialog is asked for a moment after the menu has gone, so the focus it takes is not taken away again.
   */
  const openDialog = useCallback(
    (kind: MaterialDialogKind, closing: TransparencyRequest) => {
      if (closing.source.kind === "tree") {
        select(closing.component ? [{ kind: "component", componentId: closing.component.id }] : closing.bodies.map((bodyId) => ({ kind: "body" as const, bodyId })));
      }
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const answer = kind === "material" ? requestMaterialDialog() : requestAppearanceDialog();
          if (!answer.ok) show({ text: refusalLine(t, answer), tone: "warning" });
        }),
      );
    },
    [select, show, t],
  );
  const extra = request
    ? (done: () => void) => (
        <>
          {request.source.kind === "tree" && request.component === null && extraEntries ? extraEntries(request.source.rowId, done) : null}
          <MaterialMenuEntries
            onChoose={(kind) => {
              done();
              openDialog(kind, request);
            }}
          />
        </>
      )
    : undefined;
  const menu = request ? <TransparencyMenuHost request={request} doc={doc} onPreview={onPreview} onClose={(v) => void onClose(v)} extra={extra} /> : null;
  return { menu, openForRow, anyTransparent: allBodies(doc).some((b) => transparencyOf(b) > 0), makeAllOpaque };
}

function TransparencyMenuHost({ request, doc, onPreview, onClose, extra }: { request: TransparencyRequest; doc: HalfCubeDocument; onPreview: (value: number | null) => void; onClose: (value: number | null) => void; extra: ((done: () => void) => ReactNode) | undefined }) {
  const { t } = useI18n();
  const summary = summaryOfBodies(doc, request.bodies);
  const values = namedValues(doc, request.bodies);
  const single = values.length === 1 ? values[0]!.name : null;
  const name = request.component ? request.component.name : (single ?? t("main.transparency.targetBodies", { count: values.length }));
  const target = request.component ? t("main.transparency.targetComponent", { name: request.component.name }) : name;
  return <TransparencyMenu at={{ x: request.x, y: request.y }} summary={summary} values={values} name={name} target={target} componentName={request.component?.name ?? null} onPreview={onPreview} onClose={onClose} extra={extra} />;
}

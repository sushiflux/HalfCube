// The see-through value of bodies in the main window, in one place: gives the 3D view the opacity the document says (in every view), opens
// the context menu for a body or component row of the tree and for a right-click on a body in the view, previews the slider live, and runs
// the command that takes the value when the menu closes (one undo step, or a hint in the status line when the model is busy). Selecting
// never looks at the value.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { allBodies, bodyIdsOfComponent, opacityOfTransparency, transparencyOf } from "../../document/body-transparency.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { requestAppearanceDialog } from "../../commands/builtin-appearance.ts";
import { requestMaterialDialog } from "../../commands/builtin-material.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { EntityRef, PickResult, Viewport } from "../../viewport/index.ts";
import type { Failure } from "./report.tsx";
import type { ComponentMenuTarget } from "./use-components.tsx";
import { MaterialMenuEntries, type MaterialDialogKind } from "./MaterialMenuEntries.tsx";
import { linkedText } from "../../model/linked-text.ts";
import { TransparencyMenu } from "./TransparencyMenu.tsx";
import { refusalLine } from "./toolbar-dialog.ts";
import { bodiesOfRef, bodiesOfSelection, chooseTargets, namedValues, percentText, summaryOfBodies, type TransparencyRequest } from "./transparency-model.ts";
import type { TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";
import { HostWindowProvider } from "../../ui/host-window.tsx";
import { focusLater } from "../../ui/focus-later.ts";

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
  /** More entries for the menu of a body row of the tree (renaming, deleting ...); the function gets the row's id, the way to end the menu and the entries about components, which it puts in their place. */
  extraEntries?: ((rowId: string, done: () => void, between: ReactNode) => ReactNode) | undefined;
  /** The entries about components, for a component and for bodies, in the tree and in the view; the function gets the place of the menu and the way to end it. */
  componentEntries?: ((target: ComponentMenuTarget, at: { x: number; y: number; host?: Window | undefined }, done: () => void) => ReactNode) | undefined;
  /** The menu of a component without bodies was asked for: there is nothing to make see-through, so it has a menu of its own. */
  onEmptyComponent?: ((componentId: string, at: { x: number; y: number; host?: Window | undefined }, rowId: string) => void) | undefined;
  /** The part a thing in the view belongs to, when a click there is about the part and not about the thing; `choose` makes it the chosen one. */
  partOfView?: ((ref: EntityRef) => { component: string; rowId: string; name: string; choose: () => void } | null) | undefined;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

/** What a right-click or a held right button at a pick acts on, for the ring menu: the name and the kind to show in its list, and the value now. */
export interface ViewTarget {
  name: string;
  kind: "body" | "bodies" | "component";
  count: number;
  /** The value of the see-through setting as text ("50 %", "gemischt"). */
  value: string;
}

export interface BodyTransparency {
  /** The menu (it draws into the page's body, so it can stand anywhere in the window), or null while it is closed. */
  menu: ReactNode;
  /** The menu of a body row or component row of the tree. */
  openForRow: (row: TreeRow, at: { x: number; y: number; host?: Window | undefined }) => void;
  /** What the menu of a right-click in the view at this pick would be about, or null (nothing of a body there, or the view's mouse belongs to something else). */
  targetOfView: (pick: PickResult | null) => ViewTarget | null;
  /** The menu of a right-click at this pick, opened at the place (what the click does itself, for the ring menu's row "Durchsichtigkeit"). */
  openForView: (pick: PickResult | null, at: { x: number; y: number }) => void;
  /** "Physisches Material…" or "Erscheinungsbild…" for the thing at this pick (the same as the entries of the context menu). */
  dialogForView: (kind: MaterialDialogKind, pick: PickResult | null) => void;
  /** At least one body of the document is see-through (the quick option "Alle undurchsichtig" is only on then). */
  anyTransparent: boolean;
  /** Sets every see-through body to 0 % as one undo step. */
  makeAllOpaque: () => Promise<void>;
}

export function useBodyTransparency({ model, doc, viewport, modelRevision, enabled, selection, select, extraEntries, componentEntries, onEmptyComponent, partOfView, show, report }: BodyTransparencyOptions): BodyTransparency {
  const { t } = useI18n();
  const [request, setRequest] = useState<TransparencyRequest | null>(null);
  // The value the slider shows while the menu is open: only the view follows it, never the document.
  const previewRef = useRef<{ ids: ReadonlySet<string>; value: number } | null>(null);
  const latest = useRef({ doc, selection, enabled, partOfView });
  useEffect(() => {
    latest.current = { doc, selection, enabled, partOfView };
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
    (row: TreeRow, at: { x: number; y: number; host?: Window | undefined }) => {
      const { doc: current, selection: selected } = latest.current;
      if (row.kind === "component" && row.componentId) {
        const component = current.components.find((c) => c.id === row.componentId);
        if (!component) return;
        const bodies = bodyIdsOfComponent(current, component.id);
        if (bodies.length === 0) {
          onEmptyComponent?.(component.id, at, row.id);
          return;
        }
        open({ ...at, bodies, component: { id: component.id, name: component.name }, source: { kind: "tree", rowId: row.id } });
      } else if (row.kind === "body" && row.bodyId) {
        open({ ...at, bodies: chooseTargets([row.bodyId], bodiesOfSelection(current, selected)), component: null, source: { kind: "tree", rowId: row.id } });
      }
    },
    [open, onEmptyComponent],
  );

  // A right-click on a body, a face or an edge of it, or a component in the view. What is under the pointer wins: when it is part of a
  // selection of several bodies the menu is for the whole selection, otherwise the thing is selected and the menu is for it alone.
  /** What a pick in the view is for: the bodies the menu acts on (the whole selection when the pick is part of it) and the component, or null. */
  const resolveView = useCallback((pick: PickResult | null) => {
    const { doc: current, selection: selected, enabled: on } = latest.current;
    if (!on || !pick) return null;
    const part = latest.current.partOfView?.(pick.ref);
    if (part) return { pick, bodies: bodyIdsOfComponent(current, part.component), wholeSelection: false, component: { id: part.component, name: part.name }, rowId: part.rowId, choose: part.choose };
    const clicked = bodiesOfRef(current, pick.ref);
    if (clicked.length === 0) return null;
    const targets = chooseTargets(clicked, bodiesOfSelection(current, selected));
    const wholeSelection = targets.length !== clicked.length || targets.some((id, i) => id !== clicked[i]);
    const componentId = !wholeSelection && pick.ref.kind === "component" ? pick.ref.componentId : null;
    const component = componentId === null ? undefined : current.components.find((c) => c.id === componentId);
    return { pick, bodies: targets, wholeSelection, component: component ? { id: component.id, name: component.name } : null, rowId: undefined, choose: undefined };
  }, []);

  /** Opens the menu for a pick: what is under the pointer wins; a thing outside a selection is selected alone first. */
  const openForView = useCallback(
    (pick: PickResult | null, at: { x: number; y: number }) => {
      const target = resolveView(pick);
      if (!target) return;
      if (target.choose) target.choose();
      else if (!target.wholeSelection) select([target.pick.ref]);
      open({ ...at, bodies: target.bodies, component: target.component, source: { kind: "view", rowId: target.rowId } });
    },
    [resolveView, open, select],
  );

  const targetOfView = useCallback(
    (pick: PickResult | null): ViewTarget | null => {
      const target = resolveView(pick);
      if (!target) return null;
      const values = namedValues(latest.current.doc, target.bodies);
      const summary = summaryOfBodies(latest.current.doc, target.bodies);
      const single = values.length === 1 ? values[0]!.name : null;
      return {
        name: target.component ? target.component.name : (single ?? t("main.transparency.targetBodies", { count: values.length })),
        kind: target.component ? "component" : values.length > 1 ? "bodies" : "body",
        count: values.length,
        value: summary.kind === "single" ? percentText(summary.value) : t("main.transparency.mixed"),
      };
    },
    [resolveView, t],
  );

  useEffect(() => {
    if (!viewport) return;
    return viewport.on("contextMenu", (pick, at) => openForView(pick, at));
  }, [viewport, openForView]);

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
        focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(rowId)}"]`));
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
   * "Physisches Material…" and "Erscheinungsbild…" of the menu: the menu's target becomes the selection (a click in the view has selected it already; a row of the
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
  const dialogForView = useCallback(
    (kind: MaterialDialogKind, pick: PickResult | null) => {
      const target = resolveView(pick);
      if (!target) return;
      // The dialogs work on the selection: what is under the pointer becomes it, as a click on the thing would have made it.
      if (target.choose) target.choose();
      else if (!target.wholeSelection) select([target.pick.ref]);
      openDialog(kind, { x: 0, y: 0, bodies: target.bodies, component: target.component, source: { kind: "view" } });
    },
    [resolveView, select, openDialog],
  );
  const aboutComponents = (r: TransparencyRequest, done: () => void): ReactNode =>
    componentEntries?.(r.component ? { component: r.component.id, ...(r.source.rowId === undefined ? {} : { rowId: r.source.rowId }) } : { bodies: r.bodies }, { x: r.x, y: r.y, host: r.host }, done);
  // The material and the look of a part that comes from a file are set in that file.
  const inFile =
    request && doc.links !== undefined
      ? model.commands.linkedRefusal("body.setMaterial", request.component ? { components: [request.component.id] } : { bodies: [...request.bodies] })
      : null;
  const extra = request
    ? (done: () => void) => (
        <>
          {request.source.kind === "tree" && request.component === null && extraEntries ? extraEntries(request.source.rowId, done, aboutComponents(request, done)) : aboutComponents(request, done)}
          <MaterialMenuEntries
            blocked={inFile === null ? undefined : linkedText(t, inFile)}
            onChoose={(kind) => {
              done();
              openDialog(kind, request);
            }}
          />
        </>
      )
    : undefined;
  const menu = request ? <TransparencyMenuHost request={request} doc={doc} onPreview={onPreview} onClose={(v) => void onClose(v)} extra={extra} /> : null;
  return { menu, openForRow, targetOfView, openForView, dialogForView, anyTransparent: allBodies(doc).some((b) => transparencyOf(b) > 0), makeAllOpaque };
}

function TransparencyMenuHost({ request, doc, onPreview, onClose, extra }: { request: TransparencyRequest; doc: HalfCubeDocument; onPreview: (value: number | null) => void; onClose: (value: number | null) => void; extra: ((done: () => void) => ReactNode) | undefined }) {
  const { t } = useI18n();
  const summary = summaryOfBodies(doc, request.bodies);
  const values = namedValues(doc, request.bodies);
  const single = values.length === 1 ? values[0]!.name : null;
  const name = request.component ? request.component.name : (single ?? t("main.transparency.targetBodies", { count: values.length }));
  const target = request.component ? t("main.transparency.targetComponent", { name: request.component.name }) : name;
  return (
    <HostWindowProvider host={request.host}>
      <TransparencyMenu at={{ x: request.x, y: request.y }} summary={summary} values={values} name={name} target={target} componentName={request.component?.name ?? null} onPreview={onPreview} onClose={onClose} extra={extra} />
    </HostWindowProvider>
  );
}

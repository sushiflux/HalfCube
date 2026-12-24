// The node "Ansichten" of the browser tree as the window runs it: which views the camera stands on, what is open on a view (the
// inline rename, the key picker, the delete question, all remembered in the address so a reload keeps them), and the actions the
// tree calls. The commands and their messages are in use-view-actions.ts.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { HalfCubeDocument, NamedView } from "../../document/types.ts";
import { viewsAtPose } from "../../document/views.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { inDocument } from "../../viewport/document-view.ts";
import type { Viewport } from "../../viewport/index.ts";
import { viewPoseOf } from "./camera-bridge.ts";
import { focusViewRow } from "./view-focus.ts";
import { patchUrl, readUrlState, type ViewOp } from "./url-state.ts";
import type { ViewActions } from "./use-view-actions.ts";
import type { ViewMenuState, ViewOpen, ViewsNodeProps } from "./views-node-props.ts";

const EMPTY_VIEWS: readonly NamedView[] = [];
const NO_VIEWS_CURRENT: ReadonlySet<string> = new Set();

export interface NamedViewsOptions {
  doc: HalfCubeDocument;
  viewport: Viewport | null;
  actions: ViewActions;
}

export function useNamedViews({ doc, viewport, actions }: NamedViewsOptions): ViewsNodeProps {
  const { t } = useI18n();
  const confirm = useConfirm();
  const views = doc.views ?? EMPTY_VIEWS;
  const viewsRef = useRef(views);
  useEffect(() => {
    viewsRef.current = views;
  }, [views]);

  const [expanded, setExpanded] = useState(true);
  const [menuState, setMenu] = useState<ViewMenuState | null>(null);
  // What is open on a view (the inline rename, the picker, the delete question) comes back after a reload.
  const [op, setOp] = useState<{ id: string; kind: ViewOp } | null>(() => {
    const url = readUrlState();
    return url.view && url.viewop ? { id: url.view, kind: url.viewop } : null;
  });
  // An edit that is open on a view that is gone (undo, a new document) is not shown, and the address forgets it.
  const opValid = op !== null && views.some((v) => v.id === op.id);
  useEffect(() => {
    patchUrl(opValid && op ? { view: op.id, viewop: op.kind } : { view: null, viewop: null });
  }, [op, opValid]);
  const open = useMemo<ViewOpen | null>(() => (opValid && op && op.kind !== "delete" ? { id: op.id, kind: op.kind } : null), [op, opValid]);
  const menu = menuState && views.some((v) => v.id === menuState.id) ? menuState : null;

  // The views the camera stands on: their rows are marked. Every view whose stored pose equals the camera counts, so two views saved
  // from the same place are both marked (the mark says "the camera is exactly here", not "this is the one you used last"). The snapshot is the ids as one text, so a camera
  // that moves without reaching or leaving a view changes nothing.
  const subscribeCamera = useCallback((listener: () => void) => (viewport ? viewport.on("view", listener) : () => undefined), [viewport]);
  const readCurrent = useCallback(() => (viewport ? [...viewsAtPose(views, viewPoseOf(inDocument(viewport).getCameraPose()))].join(",") : ""), [viewport, views]);
  const currentIds = useSyncExternalStore(subscribeCamera, readCurrent);
  const current = useMemo<ReadonlySet<string>>(() => (currentIds === "" ? NO_VIEWS_CURRENT : new Set(currentIds.split(","))), [currentIds]);

  const askDelete = useCallback(
    async (id: string) => {
      const view = viewsRef.current.find((v) => v.id === id);
      if (!view) return;
      setMenu(null);
      setOp({ id, kind: "delete" });
      const confirmed = await confirm({
        title: t("main.views.deleteTitle", { name: view.name }),
        message: (
          <div className="flex flex-col gap-2">
            <p>{view.key === null ? t("main.views.deleteText") : t("main.views.deleteTextKey", { key: view.key })}</p>
            <p className="text-muted">{t("main.views.deleteUndo")}</p>
          </div>
        ),
        confirmLabel: t("main.views.deleteConfirm"),
        tone: "destructive",
      });
      setOp(null);
      if (confirmed) await actions.deleteNow(id);
      else focusViewRow(id);
    },
    [actions, confirm, t],
  );

  // A reload while the delete question was open asks it again.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const url = readUrlState();
    if (url.viewop === "delete" && url.view) void askDelete(url.view);
  }, [askDelete]);

  return useMemo<ViewsNodeProps>(
    () => ({
      views,
      expanded,
      onToggle: () => {
        setMenu(null);
        setOp(null);
        setExpanded((on) => !on);
      },
      hasCamera: viewport !== null,
      current,
      open,
      menu,
      onAdd: () => {
        void actions.add().then(({ id }) => {
          if (id) {
            setExpanded(true);
            setMenu(null);
            setOp({ id, kind: "rename" });
          }
        });
      },
      onJump: (id) => void actions.recallId(id),
      onStartRename: (id) => {
        setMenu(null);
        setOp({ id, kind: "rename" });
      },
      onRename: async (id, name, focusRow) => {
        const outcome = await actions.rename(id, name);
        if (outcome !== "busy") {
          setOp(null);
          if (focusRow) focusViewRow(id);
        }
        return outcome;
      },
      onCloseOpen: (focusRow) => {
        const id = open?.id;
        setOp(null);
        if (focusRow && id) focusViewRow(id);
      },
      onUpdate: (id) => {
        setMenu(null);
        void actions.update(id);
      },
      onStartKeyPicker: (id) => {
        setMenu(null);
        setOp({ id, kind: "key" });
      },
      onAssignKey: (id, key) => {
        void actions.assignKey(id, key).then((outcome) => {
          if (outcome === "busy") return;
          setOp(null);
          focusViewRow(id);
        });
      },
      onAskDelete: (id) => void askDelete(id),
      onOpenMenu: (id, x, y) => {
        setOp(null);
        setMenu({ id, x, y });
      },
      onCloseMenu: () => setMenu(null),
    }),
    [views, expanded, viewport, current, open, menu, actions, askDelete],
  );
}

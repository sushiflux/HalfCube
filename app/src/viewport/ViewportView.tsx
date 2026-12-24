// React host of the 3D view: creates the views inside their cells, keeps their style in step with the active theme (a theme or
// mode switch updates them live), shows the axis navigator in the active view, and cleans everything up on unmount. Also safe
// in React's strict mode, where an effect runs, is cleaned up and runs again. When the graphics device is lost a view restores
// itself once; when that fails it shows HC-VIEW-003 with a button that starts the views anew (the layout stays).
// Multi-view: the area is a CSS grid of up to four cells (view-layout.ts), each with a canvas of its own, driven together by a
// ViewGroup (view-group.ts) that the rest of the app sees as one Viewport. Every cell of a layout with several views has a header
// (PaneHeader.tsx: the name as a menu, the projection, "gekoppelt", the button that shows the view alone) and a small axis navigator
// of its own with the Home button beside it (HomeButton.tsx). The header of the active cell carries a fill and an accent line on its
// bottom edge. A press or a wheel turn in a cell makes it active. One view can be shown alone over the whole area (a header with the
// way back, and a tag that says which layout comes back). A single view without a larger layout behind it has neither header nor tag.
// The first view never goes away; it moves between cells, so its camera and its GPU content survive every layout change.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { lineStylesStore, useLineOverrides } from "../theme/line-styles-runtime.ts";
import { themeStore, useTheme } from "../theme/runtime.ts";
import { Button } from "../ui/Button.tsx";
import { cx } from "../ui/cx.ts";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { currentVersion } from "../version.ts";
import { AxisNavigator } from "./AxisNavigator.tsx";
import { HomeButton, type HomeMenuProps } from "./HomeButton.tsx";
import { OppositeButton } from "./OppositeButton.tsx";
import { PaneHeader } from "./PaneHeader.tsx";
import { attachSeeThroughKey } from "./see-through-key.ts";
import { createViewport } from "./index.ts";
import { paneChrome } from "./pane-chrome.ts";
import type { AxisLabelMode } from "./navigator-model.ts";
import type { NavigationPreset, WheelZoomDirection } from "./navigation.ts";
import { styleFromTheme } from "./style.ts";
import type { GraphicsOptions } from "./graphics.ts";
import type { DisplayStyle, OrbitMode, OrbitPivotMode, PaneViewport, Projection, RendererRequest, ViewportOptions } from "./types.ts";
import { CoordinateSystemLabels } from "./CoordinateSystemLabels.tsx";
import { CrossingLabels } from "./CrossingLabels.tsx";
import { OrbitHint } from "./OrbitHint.tsx";
import { claimAutoReload, clearAutoReload } from "./load-retry.ts";
import { describeGraphicsLoss, describeViewportFailure, describeViewportLoadFailure, isModuleLoadError, probeGraphics, type GraphicsLoss, type GraphicsProbe } from "./unavailable.ts";
import { ViewGroup, type GroupSnapshot, type PaneInfo, type SoloInfo } from "./view-group.ts";
import type { SceneId } from "./scene-id.ts";
import { SINGLE_LAYOUT, assignInstances, layoutGrid, type ViewLayout } from "./view-layout.ts";

/** What a host may draw into one cell (above the canvas): the cell's running view and its place in the layout. */
export interface PaneOverlayInfo {
  slot: number;
  viewport: PaneViewport<SceneId>;
  active: boolean;
  /** The open sketch is in this cell. */
  sketch: boolean;
  /** More than one view is shown. */
  multi: boolean;
}

export interface ViewportViewProps {
  className?: string;
  navigationPreset?: NavigationPreset;
  /** Which way the mouse wheel zooms (a pinch is not affected). Set in the settings dialog. */
  wheelZoom?: WheelZoomDirection;
  /** Letters of the axis navigator: view initials (default) or X, Y, Z. Set in the settings dialog. */
  axisLabels?: AxisLabelMode;
  /** "webgl2" forces the fallback backend (tests, diagnosis). */
  renderer?: RendererRequest;
  /** Performance tests only: the renderer records GPU timestamps (ViewportOptions.gpuTiming). Read when the views start. */
  gpuTiming?: boolean;
  /** Called with the views (one Viewport for the app) once the first runs, and with null when they are gone. */
  onViewport?: (group: ViewGroup | null) => void;
  /** The layout to start with (read once, and again when the views are started anew after HC-VIEW-003 they keep the current one). */
  initialLayout?: ViewLayout;
  /** The layout changed (the list "Aufteilung" in the navigation bar). */
  onLayout?: (layout: ViewLayout) => void;
  /** Content the host draws into every cell over its canvas (tags of the origin axes, the open sketch). */
  paneOverlay?: (pane: PaneOverlayInfo) => ReactNode;
  /** The start view of the document behind the Home button (its menu); without it the Home button has no menu. */
  homeMenu?: HomeMenuProps;
  /** Only the picture of each view: no headers and no word about the others (the window shows one view alone itself). */
  plain?: boolean;
  /** Something covers the views: the controls beside the axis navigator are away. */
  covered?: boolean;
  /**
   * Start values (the settings dialog's): read when a view is created (and when it is created anew after HC-VIEW-003), never
   * applied to a running view, so a later change of these props does not undo what the user switched in the quick options.
   */
  displayStyle?: DisplayStyle;
  projection?: Projection;
  orbitMode?: OrbitMode;
  orbitPivotMode?: OrbitPivotMode;
  /** Graphics options (graphics.ts, the "Grafik" tab): given at creation and applied live when they change. */
  graphics?: Partial<GraphicsOptions>;
}

type Failure = { kind: "start"; error: Error; probe: GraphicsProbe } | { kind: "load"; error: Error } | { kind: "lost"; loss: GraphicsLoss; probe: GraphicsProbe };

const noSubscribe = () => () => undefined;

/** What the cells show before the views run: only the first view's cell, where the layout puts it. */
function startSnapshot(layout: ViewLayout): GroupSnapshot {
  const grid = layoutGrid(layout.kind);
  const ids = assignInstances([], null, layout, 1).ids;
  const slot = Math.max(0, ids.indexOf(0));
  return {
    layout,
    active: slot,
    solo: null,
    sketchSlot: null,
    columns: grid.columns,
    rows: grid.rows,
    panes: [{ slot, instance: 0, content: layout.contents[slot] ?? "perspective", locked: false, title: "perspective", area: grid.areas[slot] ?? "auto", viewport: null, failed: false, section: null }],
  };
}

/** The layout, the active view and the cells of a running group (a fixed start state while there is none). */
export function useGroupSnapshot(group: ViewGroup | null, fallback: ViewLayout = SINGLE_LAYOUT): GroupSnapshot {
  const start = useMemo(() => startSnapshot(fallback), [fallback]);
  return useSyncExternalStore(group?.subscribe ?? noSubscribe, group ? group.getSnapshot : () => start);
}

export function ViewportView({
  className,
  navigationPreset = "mouse",
  wheelZoom = "down-out",
  axisLabels = "views",
  renderer = "auto",
  gpuTiming = false,
  onViewport,
  initialLayout,
  onLayout,
  paneOverlay,
  homeMenu,
  plain = false,
  covered = false,
  displayStyle,
  projection,
  orbitMode,
  orbitPivotMode,
  graphics,
}: ViewportViewProps) {
  const { t } = useI18n();
  const { theme, mode } = useTheme();
  // The user's line styles of the active theme and mode (settings page "Darstellung → Linien"): a change restyles every view at once.
  const lineOverrides = useLineOverrides(theme, mode);
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [group, setGroup] = useState<ViewGroup | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** Counts the starts: "Restart 3D view" after HC-VIEW-003 makes new views. */
  const [generation, setGeneration] = useState(0);
  // The layout survives a restart of the views: the newest one is kept here (the group reports every change).
  const [startLayout, setStartLayout] = useState<ViewLayout>(() => initialLayout ?? SINGLE_LAYOUT);
  const layoutRef = useRef<ViewLayout>(startLayout);
  const onLayoutRef = useRef(onLayout);
  // The newest start values, read by the effect that creates the views (they are not its dependencies: see the props). Updated in
  // an effect declared before that one, so it runs first.
  const startValues = useRef({ displayStyle, projection, orbitMode, orbitPivotMode, graphics });
  useEffect(() => {
    startValues.current = { displayStyle, projection, orbitMode, orbitPivotMode, graphics };
    onLayoutRef.current = onLayout;
  });
  // What the user reads: what failed and what to do; the library's own error text only as the technical detail.
  const failureText = useMemo(() => {
    if (!failure) return null;
    if (failure.kind === "load") return describeViewportLoadFailure(failure.error, t);
    return failure.kind === "start" ? describeViewportFailure(failure.error, failure.probe, t) : describeGraphicsLoss(failure.loss, failure.probe, t);
  }, [failure, t]);

  useEffect(() => {
    const host = hostRef.current;
    const root = rootRef.current;
    if (!host || !root) return;
    let cancelled = false;
    let created: ViewGroup | null = null;
    let offGraphics: (() => void) | null = null;
    setFailure(null);
    // The options of every view: the theme store has the newest state; the preset and later theme changes come from the effects below.
    const options = (): ViewportOptions => {
      const now = themeStore.getState();
      const start = startValues.current;
      return {
        style: styleFromTheme(now.theme, now.mode, lineStylesStore.get(now.theme, now.mode)),
        renderer,
        ...(gpuTiming ? { gpuTiming: true } : {}),
        // The device-loss test hook exists only in the dev channel (the end-to-end tests run there).
        testHooks: currentVersion().channel === "dev",
        ...(start.displayStyle !== undefined ? { displayStyle: start.displayStyle } : {}),
        ...(start.projection !== undefined ? { projection: start.projection } : {}),
        ...(start.orbitMode !== undefined ? { orbitMode: start.orbitMode } : {}),
        ...(start.orbitPivotMode !== undefined ? { orbitPivotMode: start.orbitPivotMode } : {}),
        ...(start.graphics !== undefined ? { graphics: start.graphics } : {}),
      };
    };
    createViewport<SceneId>(host, options()).then(
      (vp) => {
        if (cancelled) {
          vp.dispose();
          return;
        }
        clearAutoReload();
        created = new ViewGroup(vp, host, root, {
          layout: layoutRef.current,
          createPane: (paneHost) => createViewport<SceneId>(paneHost, options()),
          onPaneError: (error) => console.error("A further 3D view could not start:", error),
          onLayout: (layout) => {
            layoutRef.current = layout;
            onLayoutRef.current?.(layout);
          },
        });
        offGraphics = created.on("graphics", (event) => {
          if (event.state === "failed") setFailure({ kind: "lost", loss: { api: event.api, message: event.message, reason: event.reason, error: event.error }, probe: probeGraphics() });
        });
        setGroup(created);
      },
      (error: unknown) => {
        if (cancelled) return;
        const err = error instanceof Error ? error : new Error(String(error));
        if (isModuleLoadError(err)) {
          // Dev build only: reload once by itself at the first start (a stale dev-server cache); never in shipped builds.
          if (import.meta.env.DEV && generation === 0 && claimAutoReload()) {
            window.location.reload();
            return;
          }
          setFailure({ kind: "load", error: err });
          return;
        }
        setFailure({ kind: "start", error: err, probe: probeGraphics() });
      },
    );
    return () => {
      cancelled = true;
      offGraphics?.();
      created?.dispose();
      setGroup(null);
      setStartLayout(layoutRef.current);
    };
  }, [renderer, gpuTiming, generation]);

  useEffect(() => {
    onViewport?.(group);
  }, [group, onViewport]);

  useEffect(() => {
    group?.setStyle(styleFromTheme(theme, mode, lineOverrides));
  }, [group, theme, mode, lineOverrides]);

  useEffect(() => {
    group?.setNavigationPreset(navigationPreset);
  }, [group, navigationPreset]);

  useEffect(() => {
    group?.setWheelZoomDirection(wheelZoom);
  }, [group, wheelZoom]);

  // The see-through look while the right Alt key (AltGr) is held (see-through-key.ts): every view, in sketch mode too. Display only.
  useEffect(() => {
    if (!group) return;
    return attachSeeThroughKey((on) => group.setSeeThrough(on));
  }, [group]);

  // A new object with the same values must not count as a change: compare by content.
  const graphicsKey = graphics ? JSON.stringify(graphics) : "";
  useEffect(() => {
    if (group && graphicsKey !== "") group.setGraphics(JSON.parse(graphicsKey) as Partial<GraphicsOptions>);
  }, [group, graphicsKey]);

  const snapshot = useGroupSnapshot(group, startLayout);
  const multi = snapshot.panes.length > 1 || snapshot.layout.kind !== "one";
  const lost = failure?.kind === "lost";

  return (
    <div
      ref={rootRef}
      className={cx("relative grid overflow-hidden", multi ? "gap-px bg-muted" : "bg-bg", className)}
      style={{ gridTemplateColumns: snapshot.columns, gridTemplateRows: snapshot.rows }}
      data-testid="viewport"
      data-layout={snapshot.layout.kind}
      data-active-slot={snapshot.active}
      data-solo={snapshot.solo ? snapshot.solo.layout.kind : undefined}
    >
      {snapshot.panes.map((pane) => (
        <Pane
          // The first view keeps its element for good (its canvas lives in it); the others are keyed per start of the views.
          key={pane.instance === 0 ? "main" : `${generation}:${pane.instance}`}
          pane={pane}
          group={group}
          hostRef={pane.instance === 0 ? hostRef : undefined}
          active={pane.slot === snapshot.active}
          sketch={pane.slot === snapshot.sketchSlot}
          sketchOpen={snapshot.sketchSlot !== null}
          multi={multi}
          solo={snapshot.solo}
          homeMenu={homeMenu}
          axisLabels={axisLabels}
          showNavigator={!lost && !covered}
          plain={plain}
          overlay={paneOverlay}
        />
      ))}
      {failureText ? (
        <div className="absolute inset-0 grid place-items-center bg-bg p-6">
          <ErrorNotice
            className="max-w-xl"
            headline={failureText.headline}
            code={failureText.code}
            defaultOpen
            details={failureText.blocks}
            actions={
              lost ? (
                <Button data-testid="viewport-restart" onClick={() => setGeneration((g) => g + 1)}>
                  {t("viewport.lostRestart")}
                </Button>
              ) : failure?.kind === "load" ? (
                <Button data-testid="viewport-reload" onClick={() => window.location.reload()}>
                  {t("viewport.loadReload")}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : null}
    </div>
  );
}

interface PaneProps {
  pane: PaneInfo;
  group: ViewGroup | null;
  hostRef: RefObject<HTMLDivElement | null> | undefined;
  active: boolean;
  sketch: boolean;
  /** A sketch is open in some view. */
  sketchOpen: boolean;
  multi: boolean;
  /** Set while one view of a larger layout is shown alone. */
  solo: SoloInfo | null;
  axisLabels: AxisLabelMode;
  showNavigator: boolean;
  /** Only the picture of the view: no header, no word about the other views. */
  plain: boolean;
  overlay: ViewportViewProps["paneOverlay"];
  homeMenu: HomeMenuProps | undefined;
}

function Pane({ pane, group, hostRef, active, sketch, sketchOpen, multi, solo, axisLabels, showNavigator, plain, overlay, homeMenu }: PaneProps) {
  const { t } = useI18n();
  const name = t(`viewport.multi.contents.${pane.title}`);
  const vp = pane.viewport;
  const chrome = paneChrome({ multi: multi && !plain, solo: solo !== null && !plain, active, locked: pane.locked, sketchOpen });
  return (
    <div
      // `isolate`: what a cell draws over its canvas stays inside the cell's layer, under the bars and menus over the view area.
      className="relative isolate flex min-h-0 min-w-0 flex-col overflow-hidden bg-bg"
      style={{ gridArea: pane.area }}
      data-testid={`view-pane-${pane.slot}`}
      data-active={active || undefined}
      data-content={pane.content}
      data-locked={pane.locked || undefined}
      data-sketch={sketch || undefined}
      aria-label={chrome.header ? t(active && multi ? "viewport.multi.paneActive" : "viewport.multi.pane", { n: pane.slot + 1, name }) : undefined}
      role={chrome.header ? "region" : undefined}
      // A press or a wheel turn anywhere in a cell makes it the active view (keys, saved views and "Einpassen" act on it).
      onPointerDownCapture={() => group?.activate(pane.slot)}
      onWheelCapture={() => group?.activate(pane.slot)}
    >
      {chrome.header ? (
        <PaneHeader
          slot={pane.slot}
          content={pane.content}
          title={pane.title}
          active={chrome.headerActive}
          locked={pane.locked}
          soloAction={chrome.soloAction ?? "solo"}
          disabledReason={chrome.headerDisabled ? t("viewport.multi.headerSketchOpen") : undefined}
          onContent={(content) => group?.setContent(pane.slot, content)}
          section={pane.section}
          onSection={(on) => group?.setSectionShownIn(pane.slot, on)}
          onSolo={() => (solo ? group?.showAll() : group?.showAlone(pane.slot))}
        />
      ) : null}
      {/* The body of the cell: the canvas and everything drawn over it (the sketch mode measures in this element). */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={hostRef ?? ((el) => group?.attachHost(pane.instance, el))}
          className="absolute inset-0"
          data-testid={pane.instance === 0 ? "viewport-host" : `viewport-host-${pane.slot}`}
        />
        {pane.failed ? (
          <p className="absolute inset-0 grid place-items-center p-4 text-center text-[12.5px] text-muted">{t("viewport.failedTitle")}</p>
        ) : null}
        {solo && !plain ? (
          <div
            data-overlay=""
            role="status"
            data-testid="view-solo-tag"
            className="absolute top-[var(--badge-clear,2.5rem)] left-1/2 z-[1] flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-ctl border border-muted bg-surface py-1 pr-1.5 pl-2.5 text-[12.5px] shadow-card"
          >
            <span aria-hidden="true" className="text-[16px] text-muted">
              <Glyph name="arrowsMinimize" />
            </span>
            <b className="font-semibold">{t("viewport.multi.soloName", { name })}</b>
            <span className="text-muted">{t("viewport.multi.soloNote", { layout: t(`viewport.multi.layouts.${solo.layout.kind}`) })}</span>
            <span aria-hidden="true" className="h-4 w-px bg-line" />
            <Button size="sm" data-testid="view-solo-back" onClick={() => group?.showAll()}>
              {t("viewport.multi.showAll")}
            </Button>
          </div>
        ) : null}
        {vp ? <CoordinateSystemLabels viewport={vp} /> : null}
        {vp ? <CrossingLabels viewport={vp} /> : null}
        {vp ? <OrbitHint viewport={vp} /> : null}
        {vp && showNavigator ? (
          <div className="pointer-events-none absolute top-3 right-3 z-[1] flex items-start" data-testid={`view-controls-${pane.slot}`}>
            {/* Beside the navigator's square (the arrows' band above it is skipped): Home, and under it the button "Gegenseite". With a picture frame in the view
                (plain) they are one row on the line of the badge, above the frame. */}
            <div className={plain ? "-mt-1 mr-1 flex items-start rounded-ctl bg-surface" : "mt-[26px] flex flex-col items-start gap-1"}>
              {chrome.home ? <HomeButton pane={vp} menu={homeMenu} /> : null}
              <OppositeButton viewport={vp} locked={pane.locked} />
            </div>
            <AxisNavigator viewport={vp} labels={axisLabels} size={chrome.navigatorSize} locked={pane.locked} />
          </div>
        ) : null}
        {vp && overlay ? overlay({ slot: pane.slot, viewport: vp, active, sketch, multi }) : null}
      </div>
    </div>
  );
}

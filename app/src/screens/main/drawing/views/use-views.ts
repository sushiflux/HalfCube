// The views that show more than a side of the part, on the sheet: a place that is broken out, the axis of a half section, a view straight at a slanted face, stretches a
// long view leaves out, and parts drawn apart. Nothing reaches the document before the last click of a tool; then it is one command and one undo step. What follows the
// pointer is drawn from what is known already, only the lines of a new view are asked for, once.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isPlainView, targetOfSheet } from "../../../../document/drawings.ts";
import { bodyRefKey } from "../../../../document/drawing-places.ts";
import type { DrawingBodyRef, DrawingScale, DrawingShorten, DrawingView } from "../../../../document/types.ts";
import { MAX_DRAWING_STRETCHES } from "../../../../engine/generated/protocol.ts";
import { sightReach } from "../../../../drawing/broken-out.ts";
import type { SectionLines, ViewLines } from "../../../../drawing/curves.ts";
import { guidePieces } from "../../../../drawing/exploded.ts";
import { nextLetter } from "../../../../drawing/detail.ts";
import { frameOf, type ViewFrame } from "../../../../drawing/frames.ts";
import { frameOf as paperFrame } from "../../../../drawing/paper.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import { leftOutRefs } from "../../../../drawing/shown.ts";
import type { FlatPoint, SceneBox, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { basisOf, type ViewPoint } from "../../../../drawing/viewspace.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { BodyView } from "../../../../model/editors.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import { arrowWay, bodyEdgeOf, edgeShape, edgesOfScene, refOf, type PaperEdge } from "../edit/sheet-geometry.ts";
import type { EditSelection } from "../edit/use-drawing-edit.ts";
import { gridOf, placeInside, roundTo, viewFor, viewPointAt } from "../section/section-geometry.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import type { DrawingController } from "../use-drawing-workspace.ts";
import { withStretch } from "./breaks.ts";
import { explodedPath, explodeParts, type ExplodeParts } from "./explode-preview.ts";
import { canShowSlanted, seekSpot, slantedOf, slantedUnder, type SlantedFace, type SlantedView } from "./slanted-pick.ts";

const TRIAL = "trialView";
type HeldFacing = NonNullable<ReturnType<NonNullable<SheetInput["answers"]["facings"]>["get"]>>;

export type ViewTool = "outline" | "depth" | "axis" | "slanted" | "break";

type Stage =
  /** The outline of a broken-out place, corner by corner or in one stroke. `index`: it replaces the one that is there. */
  | { readonly kind: "outline"; readonly view: string | null; readonly points: readonly ViewPoint[]; readonly index?: number }
  | { readonly kind: "depth"; readonly view: string; readonly index: number }
  | { readonly kind: "axis"; readonly section: string }
  | { readonly kind: "slanted" }
  | { readonly kind: "placeSlanted"; readonly face: SlantedFace }
  | { readonly kind: "break"; readonly view: string | null; readonly from: ViewPoint | null };

interface Work {
  /** The sheet it belongs to: on another one it is forgotten. */
  readonly key: string;
  readonly stage: Stage | null;
  readonly pointer: FlatPoint | null;
  /** The pointer was last moved with the keyboard. */
  readonly keyed: boolean;
  /** An outline that is being moved, by this much on the paper. */
  readonly moved: { readonly view: string; readonly index: number; readonly by: FlatPoint } | null;
  /** The slider of an exploded view is being moved. */
  readonly slide: { readonly view: string; readonly amount: number } | null;
}

/** What is drawn over the sheet, in mm of paper. */
export interface ViewOverlay {
  /** The line that is being drawn, and the area it closes. */
  readonly line?: string;
  readonly area?: string;
  /** What will be left out, or the face under the pointer. */
  readonly band?: SceneBox;
  /** The parts on their way. */
  readonly parts?: string;
  readonly dots: readonly FlatPoint[];
  readonly cross: FlatPoint | null;
}

export interface ViewsOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  on: boolean;
  controller: DrawingController;
  base: SheetScene | null;
  input: SheetInput | null;
  bodies: readonly BodyView[];
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  show: (message: StatusMessage) => void;
  select: (selection: EditSelection | null) => void;
}

export interface ViewsEdit {
  readonly tool: ViewTool | null;
  readonly start: (tool: "outline" | "slanted" | "break", view?: string) => void;
  readonly stop: () => void;
  /** The sheet with the new view on it; null: there is none. */
  readonly scene: SheetScene | null;
  readonly pale: ReadonlySet<string>;
  /** The lines of the new view are still being calculated. */
  readonly waiting: boolean;
  readonly overlay: ViewOverlay | null;
  readonly hint: string | null;
  /** The tool takes places of the sheet; otherwise it takes edges. */
  readonly takesPlaces: boolean;
  readonly canFinish: boolean;
  readonly finish: () => void;
  readonly point: (at: FlatPoint, perMm: number, pressed: boolean) => void;
  readonly press: (at: FlatPoint, perMm: number) => void;
  readonly release: (at: FlatPoint, perMm: number, moved: boolean) => void;
  readonly keys: (key: string, far: boolean, perMm: number) => boolean;
  readonly cancel: (keepTool?: boolean) => boolean;
  /** The edges a tool offers; null: it takes none. */
  readonly edges: readonly PaperEdge[] | null;
  readonly pickEdge: (edge: PaperEdge) => void;
  readonly dragging: boolean;
  readonly dragOutline: (view: string, index: number, delta: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  readonly nudgeOutline: (view: string, index: number, key: string, far: boolean) => boolean;
  /** How deep a broken-out place goes, from the front of the parts, in mm; null while that is not known. */
  readonly depthOf: (view: string, index: number) => number | null;
  readonly setDepth: (view: string, index: number, depth: number) => void;
  readonly pickDepth: (view: string, index: number) => void;
  readonly redraw: (view: string, index: number) => void;
  readonly half: (section: string, on: boolean) => void;
  readonly otherHalf: (section: string) => void;
  readonly pickAxis: (section: string) => void;
  readonly slide: { readonly view: string; readonly amount: number } | null;
  /** `held`: with the pointer on the slider. */
  readonly slideTo: (view: string, amount: number, held: boolean) => void;
  /** The slider was let go of: the view is calculated at this place. */
  readonly endSlide: () => void;
  readonly setExplode: (view: string, explode: { readonly amount?: number; readonly guides?: boolean; readonly noGuide?: readonly DrawingBodyRef[] } | null) => void;
  /** The bodies that come along each way of the parts of this sheet, also those whose line is left out. */
  readonly guideWays: () => Promise<readonly (readonly DrawingBodyRef[])[]>;
  /** null: that of the sheet. */
  readonly setScale: (view: string, scale: DrawingScale | null) => void;
  readonly showThreads: (view: string, on: boolean) => void;
  /** Shows the exploded view of the drawing, and makes it on a sheet of its own first when there is none. */
  readonly explosion: () => void;
}

/** What snaps, in pixels. */
const SNAP_PX = 10;
/** A click this near to a point of the outline, in mm of paper, closes it. */
const SAME_PLACE = 3;
/** So far apart are the points of a line drawn in one stroke, in mm of paper. */
const STROKE_STEP = 0.8;
const KEY_STEP = 1;
const KEY_STEP_FAR = 10;
/** So long, in ms, the places of the slanted faces are looked for before the page is drawn again. */
const SEEK_SLICE = 25;
/** The least stretch that is left out, in mm of paper. */
const LEAST_STRETCH = 1;

const NONE: ReadonlySet<string> = new Set();
const FREE: Work = { key: "", stage: null, pointer: null, keyed: false, moved: null, slide: null };

const pathOf = (points: readonly FlatPoint[], closed: boolean): string => (points.length === 0 ? "" : `M${points.map((p) => `${p.x} ${p.y}`).join("L")}${closed ? "Z" : ""}`);
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A straight view that shows all of itself: only there a place can be broken out. */
const canBreakOut = (view: DrawingView | undefined): boolean => view !== undefined && isPlainView(view) && view.kind !== "pictorial" && !view.shorten;
const canShorten = (view: DrawingView | undefined): boolean => view !== undefined && view.kind !== "pictorial" && view.kind !== "detail" && !view.brokenOut;

export function useViews({ t, model, on, controller, base, input, bodies, run, show, select }: ViewsOptions): ViewsEdit {
  const { drawing } = controller;
  const { drawings: service } = model;
  const sheet = input?.sheet;
  const key = on && drawing && sheet && base ? `${drawing.id}:${sheet.id}` : "";
  const [work, setWork] = useState<Work>(FREE);
  const now = key !== "" && work.key === key ? work : FREE;
  const { stage, pointer, moved, slide } = now;
  // A press and its release can come before the page was drawn anew: both read what is true now.
  const live = useRef<Work>(FREE);
  useEffect(() => {
    live.current = now;
  });
  const put = useCallback(
    (change: Partial<Work>) => {
      const next = { ...(live.current.key === key ? live.current : FREE), key, ...change };
      live.current = next;
      setWork(next);
    },
    [key],
  );
  const viewOf = useCallback((id: string | null | undefined) => sheet?.views.find((v) => v.id === id), [sheet]);
  const frame = useCallback((id: string | null | undefined): ViewFrame | null => (id && input && base ? frameOf(input, base, id) : null), [input, base]);

  const stop = useCallback(() => {
    if (live.current.stage || live.current.moved || live.current.slide) put({ stage: null, pointer: null, keyed: false, moved: null, slide: null });
  }, [put]);
  const say = useCallback((text: string) => show({ text, tone: "warning" }), [show]);

  /** A command is on its way: a second click must not send it again. */
  const busy = useRef(false);
  const commit = useCallback(
    async (id: string, params: Record<string, unknown>, done?: (result: Record<string, unknown>) => void): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      try {
        const result = await run(id, params);
        if (result) done?.(result);
        return result !== null;
      } finally {
        busy.current = false;
      }
    },
    [run],
  );

  // ---------------------------------------------------------------------------------------------- a view straight at a slanted face

  const picking = stage?.kind === "slanted";
  const slantedViews = useMemo((): readonly (readonly [string, SlantedView])[] => {
    if (!picking || !sheet || !input) return [];
    return sheet.views.filter((v) => canShowSlanted(v)).map((v) => [v.id, slantedOf(v, input.answers.bodies, bodies)] as const);
  }, [picking, sheet, input, bodies]);
  const slantedAt = useCallback(
    (at: FlatPoint, perMm: number): SlantedFace | null => {
      for (const [id, of] of slantedViews) {
        const paper = frame(id)?.papers.model;
        const found = paper && slantedUnder(of, viewPointAt(paper, at), SNAP_PX / perMm / paper.factor);
        if (found) return found;
      }
      return null;
    },
    [slantedViews, frame],
  );
  const [perMm, setPerMm] = useState(4);
  const hovered = useMemo(() => (picking && pointer ? slantedAt(pointer, perMm) : null), [picking, pointer, perMm, slantedAt]);
  /** The faces the keyboard walks along. Where one is seen is only worked out when the walk comes to it. */
  const walk = useMemo(
    () =>
      slantedViews.flatMap(([id, of]) => {
        const paper = frame(id)?.papers.model;
        return paper ? of.faces.map((face) => ({ of, face, paper })) : [];
      }),
    [slantedViews, frame],
  );
  /** Where the keyboard stands in that walk, and a walk that has no place anywhere. */
  const walked = useRef<{ face: SlantedFace; index: number; at: FlatPoint } | null>(null);
  const nowhere = useRef<typeof walk | null>(null);
  /** A face that is seen is still being looked for. */
  const seeking = useRef<{ readonly stage: Stage; readonly pointer: FlatPoint | null; readonly timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => clearTimeout(seeking.current?.timer), []);

  const trialOf = useCallback(
    (face: SlantedFace, place?: FlatPoint): DrawingView | null => {
      const mother = viewOf(face.view);
      if (!sheet || !mother) return null;
      return {
        id: TRIAL, kind: "auxiliary", from: face.view, letter: nextLetter("section", sheet.views) ?? "", facing: { face: { kind: "face", at: face.at, face: face.face }, last: face.towards },
        ...(mother.hidden ? { hidden: true } : {}), ...(place ? { place } : {}), shown: [], omitted: leftOutRefs(sheet).map((at) => ({ kind: "body" as const, at })), sight: [],
      };
    },
    [sheet, viewOf],
  );
  const placed = stage?.kind === "placeSlanted" ? stage.face : null;
  const [ahead, setAhead] = useState<{ of: SlantedFace; lines: ViewLines | SectionLines | null; facing?: HeldFacing | undefined } | null>(null);
  useEffect(() => {
    const trial = placed && trialOf(placed);
    if (!trial || !placed || !drawing || !sheet || !service || ahead?.of === placed) return;
    const control = new AbortController(), { balloons: _balloons, callouts: _callouts, ...rest } = sheet;
    service.sheetAhead(drawing, { ...rest, views: [...sheet.views.filter(isPlainView), trial], dimensions: [] }, control.signal).then(
      (found) => {
        if (!control.signal.aborted) setAhead({ of: placed, lines: found.input.answers.views.get(TRIAL) ?? null, facing: found.input.answers.facings?.get(TRIAL) });
      },
      (error: unknown) => {
        // Its outline stands in for the picture; the view on the sheet says itself what is wrong.
        if (control.signal.aborted) return;
        console.warn("The preview of the view could not be calculated.", error);
        setAhead({ of: placed, lines: null });
      },
    );
    return () => control.abort();
  }, [placed, trialOf, drawing, sheet, service, ahead]);

  const room = useMemo(() => (sheet ? paperFrame(sheet.paper, sheet.landscape, sheet.size) : null), [sheet]);
  const scene = useMemo((): SheetScene | null => {
    if (!input || !placed || !room) return null;
    const lines = ahead?.of === placed ? ahead.lines : null;
    const facing = lines ? ahead?.facing : undefined;
    const answers = lines ? { ...input.answers, views: new Map(input.answers.views).set(TRIAL, lines), ...(facing ? { facings: new Map(input.answers.facings).set(TRIAL, facing) } : {}) } : input.answers;
    const built = (place?: FlatPoint) => {
      const trial = trialOf(placed, place);
      return trial && buildScene({ ...input, sheet: { ...input.sheet, views: [...input.sheet.views, trial] }, answers });
    };
    try {
      const first = built();
      if (!pointer) return first;
      return built(placeInside(pointer, first?.views.get(TRIAL) ?? { width: 0, height: 0 }, room));
    } catch (error) {
      // This runs outside the boundary of the sheet: a preview that cannot be built leaves the sheet as it was.
      logSheetError(error);
      return null;
    }
  }, [input, placed, pointer, ahead, trialOf, room]);

  // ---------------------------------------------------------------------------------------------- the slider of an exploded view

  const [parts, setParts] = useState<{ view: string; of: SheetScene | null; parts: ExplodeParts } | null>(null);
  const sliding = slide?.view ?? null;
  useEffect(() => {
    if (sliding === null || !service || !drawing || !sheet || (parts?.view === sliding && parts.of === base)) return;
    let current = true;
    const at = (amount: number) => service.measureExploded(targetOfSheet(drawing, sheet), leftOutRefs(sheet), { amount });
    void Promise.all([at(0), at(1)]).then(
      ([together, apart]) => {
        if (current) setParts({ view: sliding, of: base, parts: explodeParts(together.entries, apart.entries, bodies) });
      },
      // Without them the slider moves alone, and the view follows when it is let go of.
      (error: unknown) => console.warn("The ways of the parts could not be measured.", error),
    );
    return () => {
      current = false;
    };
  }, [sliding, service, drawing, sheet, base, bodies, parts]);

  const guideWays = useCallback(async (): Promise<readonly (readonly DrawingBodyRef[])[]> => {
    if (!service || !drawing || !sheet) return [];
    try {
      const { entries, ways: all } = await service.measureExploded(targetOfSheet(drawing, sheet), leftOutRefs(sheet), { amount: 1, guides: true });
      // Only the lines that can be seen with the parts all the way apart are offered.
      const seen = new Set(guidePieces(basisOf("pictorial"), all, entries, bodies).map((piece) => piece.way)), ways = all.filter((_, i) => seen.has(i));
      // A part and its only body come along the same way.
      return [...new Map(ways.map(({ bodies }) => [bodies.map((r) => bodyRefKey(r.body, r.path)).join("|"), bodies])).values()];
    } catch (error) {
      console.warn("The ways of the parts could not be measured.", error);
      return [];
    }
  }, [service, drawing, sheet, bodies]);
  /** The command says when the scale of the sheet had to stay although the parts have no room. */
  const explodeTo = useCallback(
    (view: string, explode: Parameters<ViewsEdit["setExplode"]>[1]) =>
      commit("drawing.view.setExplode", { view, explode }, (result) => {
        if (result["scaleKept"] === true) say(t("main.drawingEdit.views.scaleKept"));
      }),
    [commit, say, t],
  );

  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  /** Cancelled with Esc while the pointer still holds the slider: what it moves until it is let go of does not count. */
  const letGo = useRef(false);
  const endSlide = useCallback(() => {
    clearTimeout(later.current);
    letGo.current = false;
    const { slide: at } = live.current;
    if (!at) return;
    if (viewOf(at.view)?.explode?.amount === at.amount) return put({ slide: null });
    void explodeTo(at.view, { amount: at.amount }).finally(() => put({ slide: null }));
  }, [viewOf, explodeTo, put]);
  const slideTo = useCallback(
    (view: string, amount: number, held: boolean) => {
      if ((letGo.current && held) || busy.current) return;
      letGo.current = false;
      put({ slide: { view, amount } });
      // Moved with the keys nobody lets go of it: it is calculated once they rest.
      clearTimeout(later.current);
      if (!held) later.current = setTimeout(endSlide, 900);
    },
    [put, endSlide],
  );

  // ---------------------------------------------------------------------------------------------- what is drawn over the sheet

  /** What of a view is left out by a stretch from here to there, and in which direction. */
  const stretchTo = useCallback(
    (of: Extract<Stage, { kind: "break" }>, at: FlatPoint): { axis: DrawingShorten["axis"]; from: number; to: number; band: SceneBox } | null => {
      const own = frame(of.view), view = viewOf(of.view);
      if (!own || !view || !of.from) return null;
      const start = own.papers.model.at(of.from.u, of.from.v), end = viewPointAt(own.papers.model, at), { box, papers, factor } = own;
      const across = Math.abs(at.x - start.x), up = Math.abs(at.y - start.y);
      // A shortened view keeps its direction; otherwise it is the one the pointer moves in.
      const axis = view.shorten?.axis ?? (Math.max(across, up) < LEAST_STRETCH ? (box.maxU - box.minU >= box.maxV - box.minV ? "horizontal" : "vertical") : across >= up ? "horizontal" : "vertical");
      const grid = gridOf(factor), { lines: paper } = papers;
      const from = roundTo(axis === "horizontal" ? of.from.u : of.from.v, grid), to = roundTo(axis === "horizontal" ? end.u : end.v, grid);
      const band = axis === "horizontal" ? { x: Math.min(start.x, at.x), y: paper.y, width: across, height: paper.height } : { x: paper.x, y: Math.min(start.y, at.y), width: paper.width, height: up };
      return { axis, from, to, band };
    },
    [frame, viewOf],
  );

  const outlineOnPaper = useCallback(
    (view: string, index: number): FlatPoint[] | null => {
      const own = frame(view), outline = own?.brokenOuts?.[index]?.brokenOut.outline;
      return own && outline ? outline.map(({ u, v }) => own.papers.model.at(u, v)) : null;
    },
    [frame],
  );
  const overlay = useMemo((): ViewOverlay | null => {
    const cross = now.keyed ? pointer : null, none = { dots: [] as readonly FlatPoint[], cross };
    if (slide) {
      const own = frame(slide.view), { x, y, width, height } = own?.papers.lines ?? { x: 0, y: 0, width: 0, height: 0 };
      return own && parts?.view === slide.view ? { ...none, parts: explodedPath(parts.parts, slide.amount, { x: x + width / 2, y: y + height / 2 }, own.factor) } : null;
    }
    if (moved) {
      const points = outlineOnPaper(moved.view, moved.index)?.map((p) => ({ x: p.x + moved.by.x, y: p.y + moved.by.y }));
      return points ? { ...none, line: pathOf(points, true), area: pathOf(points, true) } : null;
    }
    if (!stage) return null;
    if (stage.kind === "outline") {
      const own = frame(stage.view);
      if (!own || stage.points.length === 0) return none;
      const points = stage.points.map(({ u, v }) => own.papers.model.at(u, v)), all = pointer ? [...points, pointer] : points;
      return { ...none, line: pathOf(all, false), ...(all.length > 2 ? { area: pathOf(all, true) } : {}), dots: [points[0]!] };
    }
    if (stage.kind === "break") {
      const own = frame(stage.view);
      if (!own || !stage.from) return none;
      const to = pointer && stretchTo(stage, pointer);
      return to ? { ...none, band: to.band } : { ...none, dots: [own.papers.model.at(stage.from.u, stage.from.v)] };
    }
    if (stage.kind === "slanted" && hovered) {
      const paper = frame(hovered.view)?.papers.model;
      if (!paper) return none;
      const d = hovered.triangles.map((corners) => pathOf(corners.map(({ u, v }) => paper.at(u, v)), true)).join("");
      return { ...none, area: d, ...(hovered.edgeOn ? { line: d } : {}) };
    }
    return none;
  }, [stage, pointer, now.keyed, moved, slide, parts, frame, outlineOnPaper, stretchTo, hovered]);

  // ---------------------------------------------------------------------------------------------- the tools

  const finish = useCallback(() => {
    const { stage: of } = live.current;
    if (of?.kind !== "outline" || !of.view) return;
    if (of.points.length < 3) return say(t("main.drawing.refused.outlineFlat"));
    const { view, index } = of, outline = of.points.map(({ u, v }) => ({ u, v }));
    const sent = index === undefined ? commit("drawing.view.addBrokenOut", { view, outline }, (result) => {
      stop();
      select({ kind: "brokenOut", view, index: Number(result["index"]) });
      show({ text: t("main.drawingEdit.views.placed.brokenOut"), tone: "info" });
    }) : commit("drawing.view.editBrokenOut", { view, index, outline }, () => {
      stop();
      select({ kind: "brokenOut", view, index });
    });
    // What was refused is drawn again; the message says why.
    void sent.then((made) => {
      if (!made && live.current.stage?.kind === "outline") put({ stage: { ...of, points: [], view: index === undefined ? null : view } });
    });
  }, [commit, stop, select, show, say, t, put]);

  const click = useCallback(
    (at: FlatPoint, pixels: number) => {
      const { stage: of } = live.current;
      if (!of || !base || !sheet || busy.current) return;
      if (of.kind === "slanted") {
        const face = slantedAt(at, pixels);
        return face ? put({ stage: { kind: "placeSlanted", face }, pointer: null, keyed: false }) : say(t("main.drawingEdit.views.refused.noSlanted"));
      }
      if (of.kind === "placeSlanted") {
        const box = scene?.views.get(TRIAL);
        if (!box) return;
        const { view, at: body, face } = of.face;
        return void commit("drawing.view.addAuxiliary", { view, at: body, face, place: { x: round1(box.x + box.width / 2), y: round1(box.y + box.height / 2) } }, (result) => {
          stop();
          select({ kind: "view", id: String(result["view"]) });
          show({ text: t("main.drawingEdit.views.placed.auxiliary"), tone: "info" });
        });
      }
      if (of.kind === "outline") {
        const id = of.view ?? viewFor("detail", base, sheet.views, at), own = frame(id), view = viewOf(id);
        if (!id || !own || !view || !isPlainView(view) || view.kind === "pictorial") return say(t("main.drawingEdit.views.refused.straight"));
        if (!canBreakOut(view)) return say(t("main.drawing.refused.notWithBreaks"));
        const near = (p: ViewPoint | undefined): boolean => {
          const there = p && own.papers.model.at(p.u, p.v);
          return there !== undefined && Math.hypot(at.x - there.x, at.y - there.y) < SAME_PLACE;
        };
        // On the first point again, or a double click: that closes it.
        if (of.points.length > 2 && (near(of.points[0]) || near(of.points.at(-1)))) return finish();
        if (near(of.points.at(-1))) return;
        return put({ stage: { ...of, view: id, points: [...of.points, viewPointAt(own.papers.model, at)] }, pointer: at });
      }
      if (of.kind !== "break") return;
      const id = of.view ?? viewFor("detail", base, sheet.views, at), own = frame(id), view = viewOf(id);
      if (!id || !own || !view || view.kind === "pictorial") return say(t("main.drawingEdit.views.refused.flat"));
      if (!canShorten(view)) return say(t("main.drawing.refused.notWithBreaks"));
      if (!of.from) return put({ stage: { kind: "break", view: id, from: viewPointAt(own.papers.model, at) }, pointer: at });
      const to = stretchTo({ ...of, view: id }, at);
      if (!to || Math.max(to.axis === "horizontal" ? to.band.width : to.band.height, 0) < LEAST_STRETCH) return;
      const breaks = withStretch(view.shorten, to.axis, own.box, to.from, to.to);
      if (!breaks) return say(t("main.drawingEdit.views.refused.ends"));
      if ((breaks.keep?.length ?? 0) > MAX_DRAWING_STRETCHES) return say(t("main.drawingEdit.views.refused.breaks", { limit: MAX_DRAWING_STRETCHES + 1 }));
      void commit("drawing.view.setBreaks", { view: id, breaks }, () => {
        stop();
        select({ kind: "view", id });
      });
    },
    [base, sheet, slantedAt, scene, frame, viewOf, stretchTo, commit, finish, put, say, select, show, stop, t],
  );

  /** The press put down the first point: released somewhere else, that is the whole outline or stretch. */
  const began = useRef(false);
  const press = useCallback(
    (at: FlatPoint, pixels: number) => {
      const { stage: of } = live.current;
      began.current = (of?.kind === "outline" && of.points.length === 0) || (of?.kind === "break" && !of.from);
      if (began.current) click(at, pixels);
    },
    [click],
  );
  const point = useCallback(
    (at: FlatPoint, pixels: number, pressed: boolean) => {
      const { stage: of } = live.current;
      if (!of || busy.current) return;
      setPerMm(pixels);
      if (of.kind === "outline" && pressed && began.current && of.points.length > 0) {
        const own = frame(of.view), last = of.points.at(-1)!, there = own?.papers.model.at(last.u, last.v);
        if (own && there && Math.hypot(at.x - there.x, at.y - there.y) >= STROKE_STEP) return put({ stage: { ...of, points: [...of.points, viewPointAt(own.papers.model, at)] }, pointer: at, keyed: false });
      }
      put({ pointer: at, keyed: false });
    },
    [frame, put],
  );
  const release = useCallback(
    (at: FlatPoint, pixels: number, far: boolean) => {
      const first = began.current;
      began.current = false;
      if (!first) return click(at, pixels);
      const { stage: of } = live.current;
      if (!far || (of?.kind === "outline" && of.points.length < 2)) return;
      if (of?.kind === "outline") return finish();
      click(at, pixels);
    },
    [click, finish],
  );

  const keys = useCallback(
    (pressed: string, far: boolean, pixels: number): boolean => {
      const { stage: of, pointer: at, keyed } = live.current;
      if (!of || !base || !sheet) return false;
      const way = arrowWay(pressed);
      setPerMm(pixels);
      /** An arrow moves the pointer over the paper. */
      const step = (towards: FlatPoint, from: FlatPoint, moving: boolean) => {
        const by = far ? KEY_STEP_FAR : KEY_STEP;
        // The first key only shows where the pointer is.
        put({ pointer: moving ? { x: Math.min(base.width, Math.max(0, from.x + towards.x * by)), y: Math.min(base.height, Math.max(0, from.y + towards.y * by)) } : from, keyed: true });
      };
      const trial = scene?.views.get(TRIAL), start = viewOf("view" in of ? of.view : null) ?? sheet.views.find((v) => !v.off && (of.kind === "break" ? canShorten(v) : canBreakOut(v)));
      const box = trial ?? (start && base.views.get(start.id));
      const from = at ?? (box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: base.width / 2, y: base.height / 2 });
      if (way && of.kind === "slanted" && walk.length > 0 && nowhere.current !== walk) {
        // An arrow while the last one is still looking for its face is dropped.
        if (seeking.current?.stage === of && seeking.current.pointer === at) return true;
        clearTimeout(seeking.current?.timer);
        const last = walked.current, face = last && walk[last.index]?.face;
        const onIt = face && at && Math.hypot(last.at.x - at.x, last.at.y - at.y) < 1e-6 && face.view === last.face.view && face.face === last.face.face && bodyRefKey(face.at.body, face.at.path) === bodyRefKey(last.face.at.body, last.face.at.path);
        const here = onIt ? last.index : -1;
        const by = here < 0 || way.x + way.y > 0 ? 1 : -1;
        const seek = (index: number, left: number): void => {
          seeking.current = null;
          // Meanwhile the tool was left or the pointer was moved.
          if (live.current.stage !== of || live.current.pointer !== at) return;
          const began = performance.now(), got = seekSpot(walk, index, by, left, () => performance.now() - began > SEEK_SLICE);
          if (!got) {
            nowhere.current = walk;
            return step(way, from, at !== null);
          }
          if ("next" in got) {
            seeking.current = { stage: of, pointer: at, timer: setTimeout(seek, 0, got.next, got.left) };
            return;
          }
          const spot = walk[got.found]!.paper.at(got.spot.u, got.spot.v);
          walked.current = { face: walk[got.found]!.face, index: got.found, at: spot };
          put({ pointer: spot, keyed: true });
        };
        seek(here < 0 ? 0 : (here + by + walk.length) % walk.length, walk.length);
        return true;
      }
      if (way) {
        step(way, from, at !== null || trial !== undefined);
        return true;
      }
      if (pressed !== "Enter" && pressed !== " ") return false;
      if (pressed === "Enter" && of.kind === "outline" && of.points.length > 2 && !keyed) finish();
      else if (at || trial) click(from, pixels);
      else put({ pointer: from, keyed: true });
      return true;
    },
    [base, sheet, walk, scene, viewOf, put, finish, click],
  );

  const cancel = useCallback(
    (keepTool?: boolean): boolean => {
      const { stage: of, moved: dragged, slide: slid } = live.current;
      began.current = false;
      if (slid) {
        clearTimeout(later.current);
        letGo.current = true;
        put({ slide: null });
      } else if (dragged) put({ moved: null });
      else if (!of) return false;
      else if (of.kind === "placeSlanted") put({ stage: { kind: "slanted" }, pointer: null });
      else if (of.kind === "outline" && of.points.length > 0) put({ stage: { ...of, view: of.points.length > 1 || of.index !== undefined ? of.view : null, points: of.points.slice(0, -1) } });
      else if (of.kind === "break" && of.from) put({ stage: { ...of, from: null } });
      // A right click leaves the tool as it is.
      else if (keepTool) return false;
      else {
        stop();
        if (of.kind === "depth" || (of.kind === "outline" && of.index !== undefined && of.view)) select({ kind: "brokenOut", view: of.view!, index: of.index! });
        else if (of.kind === "axis") select({ kind: "view", id: of.section });
      }
      return true;
    },
    [put, stop, select],
  );

  // ---------------------------------------------------------------------------------------------- picking edges

  const edges = useMemo((): readonly PaperEdge[] | null => {
    if (!base || !input || (stage?.kind !== "depth" && stage?.kind !== "axis")) return null;
    const pick = { shown: input.answers.bodies, bodies }, plain = new Set(input.sheet.views.filter((v) => isPlainView(v) && !v.explode).map((v) => v.id));
    return edgesOfScene(base).filter((e) => {
      if (e.cut || !plain.has(e.view)) return false;
      if (stage.kind === "depth" || e.outline) return true;
      const shape = edgeShape(e, bodyEdgeOf(e, pick)?.curve);
      return shape === "circle" || shape === "arc";
    });
  }, [stage, base, input, bodies]);
  const pickEdge = useCallback(
    (edge: PaperEdge) => {
      const { stage: of } = live.current, body = input?.answers.bodies[edge.entry];
      if (!body || (of?.kind !== "depth" && of?.kind !== "axis")) return;
      const at: DrawingBodyRef = refOf(body), anchor = edge.outline ? { kind: "face" as const, at, face: edge.name } : { kind: "edge" as const, at, edge: edge.name };
      if (of.kind === "depth") {
        const { view, index } = of;
        return void commit("drawing.view.editBrokenOut", { view, index, depthTo: anchor }, () => {
          stop();
          select({ kind: "brokenOut", view, index });
        });
      }
      const { section } = of;
      void commit("drawing.view.setHalf", { view: section, half: { to: anchor } }, () => {
        stop();
        select({ kind: "view", id: section });
      });
    },
    [input, commit, stop, select],
  );

  // ---------------------------------------------------------------------------------------------- changing what is there

  const front = useCallback(
    (id: string): number | null => {
      const view = viewOf(id), extent = input?.answers.extent;
      return view && isPlainView(view) && extent ? sightReach(view.kind, extent.low, extent.high)[1] : null;
    },
    [viewOf, input],
  );
  const moveOutline = useCallback(
    (view: string, index: number, by: FlatPoint): Promise<boolean> => {
      const own = frame(view), outline = own?.brokenOuts?.[index]?.brokenOut.outline;
      if (!own || !outline) return Promise.resolve(false);
      const grid = gridOf(own.factor), du = roundTo(by.x / own.factor, grid), dv = roundTo(-by.y / own.factor, grid);
      if (du === 0 && dv === 0) return Promise.resolve(false);
      return commit("drawing.view.editBrokenOut", { view, index, outline: outline.map((p) => ({ u: p.u + du, v: p.v + dv })) });
    },
    [frame, commit],
  );

  const begin = useCallback((next: Stage) => put({ stage: next, pointer: null, keyed: false, moved: null, slide: null }), [put]);
  const start = useCallback(
    (wanted: "outline" | "slanted" | "break", view?: string) => {
      if (!sheet || !input) return;
      if (wanted === "outline") {
        if (!sheet.views.some((v) => !v.off && canBreakOut(v))) return say(t("main.drawingEdit.views.refused.noStraight"));
        return begin({ kind: "outline", view: null, points: [] });
      }
      if (wanted === "break") return begin({ kind: "break", view: view ?? null, from: null });
      const any = sheet.views.some((v) => canShowSlanted(v) && slantedOf(v, input.answers.bodies, bodies).faces.length > 0);
      if (!any) return say(t("main.drawingEdit.views.refused.nothingSlanted"));
      begin({ kind: "slanted" });
    },
    [sheet, input, bodies, begin, say, t],
  );

  /** A view on a sheet that is still being shown: it is chosen as soon as the sheet is there. */
  const wanted = useRef<{ readonly sheet: string; readonly view: string } | null>(null);
  useEffect(() => {
    const { current: next } = wanted;
    if (!next || sheet?.id !== next.sheet || !base?.views.has(next.view)) return;
    wanted.current = null;
    select({ kind: "view", id: next.view });
  }, [sheet, base, select]);
  const explosion = useCallback(() => {
    if (!drawing || !service) return;
    const there = drawing.sheets.flatMap((s) => s.views.flatMap((v) => (v.explode && !v.off ? [{ sheet: s.id, view: v.id }] : [])))[0];
    const shown = (at: { sheet: string; view: string }) => {
      if (sheet?.id === at.sheet) return select({ kind: "view", id: at.view });
      wanted.current = at;
      service.showSheet(at.sheet);
    };
    if (there) return shown(there);
    void commit("drawing.sheet.addExploded", {}, (result) => {
      shown({ sheet: String(result["sheet"]), view: String(result["view"]) });
      // Single numbers without a place are among the notices of the sheet.
      show(result["numbersProblem"] !== undefined ? { text: t("main.drawingWorkspace.parts.noNumbers"), tone: "warning" } : { text: t("main.drawingEdit.views.placed.exploded"), tone: "info" });
    });
  }, [drawing, service, sheet, commit, select, show, t]);

  const hint = useMemo((): string | null => {
    if (!stage) return null;
    const h = "main.drawingEdit.views.hint";
    switch (stage.kind) {
      case "outline":
        return t(stage.points.length === 0 ? `${h}.outline` : stage.points.length < 3 ? `${h}.outlineNext` : `${h}.outlineClose`);
      case "break":
        return t(stage.from ? `${h}.breakTo` : `${h}.breakFrom`);
      case "depth":
      case "axis":
      case "slanted":
      case "placeSlanted":
        return t(`${h}.${stage.kind}`);
    }
  }, [stage, t]);

  const pale = useMemo((): ReadonlySet<string> => (placed ? new Set([TRIAL]) : slide ? new Set([slide.view]) : NONE), [placed, slide]);

  return {
    tool: !stage ? null : stage.kind === "placeSlanted" ? "slanted" : stage.kind,
    start,
    stop,
    scene,
    pale,
    waiting: placed !== null && ahead?.of !== placed,
    overlay,
    hint,
    takesPlaces: stage !== null && stage.kind !== "depth" && stage.kind !== "axis",
    canFinish: stage?.kind === "outline" && stage.points.length > 2,
    finish,
    point,
    press,
    release,
    keys,
    cancel,
    edges,
    pickEdge,
    dragging: moved !== null,
    dragOutline: (view, index, by) => {
      put({ moved: { view, index, by } });
      select({ kind: "brokenOut", view, index });
    },
    endDrag: () => {
      const { moved: at } = live.current;
      if (at) void moveOutline(at.view, at.index, at.by).finally(() => put({ moved: null }));
    },
    abortDrag: () => put({ moved: null }),
    nudgeOutline: (view, index, pressed, far) => {
      const way = arrowWay(pressed), by = far ? KEY_STEP_FAR : KEY_STEP;
      if (way) void moveOutline(view, index, { x: way.x * by, y: way.y * by });
      return way !== undefined;
    },
    depthOf: (view, index) => {
      const near = front(view), at = frame(view)?.brokenOuts?.[index]?.brokenOut.depth;
      return near === null || at === undefined ? null : near - at;
    },
    setDepth: (view, index, depth) => {
      const near = front(view);
      if (near !== null) void commit("drawing.view.editBrokenOut", { view, index, depth: near - depth });
    },
    pickDepth: (view, index) => begin({ kind: "depth", view, index }),
    redraw: (view, index) => begin({ kind: "outline", view, points: [], index }),
    half: (section, wanted) => {
      // One half that shows the whole part stands without a cutting line: from now on the view is what is chosen.
      select({ kind: "view", id: section });
      void commit("drawing.view.setHalf", { view: section, half: wanted ? {} : null });
    },
    otherHalf: (section) => {
      const half = viewOf(section)?.cut?.half;
      if (half) void commit("drawing.view.setHalf", { view: section, half: { keep: half.keep === "before" ? "after" : "before" } });
    },
    pickAxis: (section) => begin({ kind: "axis", section }),
    slide,
    slideTo,
    endSlide,
    setExplode: (view, explode) => void explodeTo(view, explode),
    guideWays,
    setScale: (view, scale) => void commit("drawing.view.set", { view, scale }),
    showThreads: (view, on) => void commit("drawing.view.set", { view, noThreads: !on }),
    explosion,
  };
}

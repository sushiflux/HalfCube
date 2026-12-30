// Sections, details and shortened views on the sheet: drawing a cutting line or a circle, putting the result down, and changing them later on the sheet itself.
// Nothing reaches the document before the last click; then it is one command and one undo step. While something is drawn or dragged the sheet shows a preview built
// from a trial view. Only the lines of a new section need the engine: they are asked for as soon as the line is finished.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isPlainView } from "../../../../document/drawings.ts";
import type { DrawingCut, DrawingScale, DrawingSheet, DrawingView } from "../../../../document/types.ts";
import { MAX_DRAWING_CUT_LEGS, type DrawingBox } from "../../../../engine/generated/protocol.ts";
import { bentThrough } from "../../../../drawing/bend.ts";
import type { SectionLines, ViewLines } from "../../../../drawing/curves.ts";
import { Taken } from "../../../../drawing/clear.ts";
import { detailCircle, detailScale, nextLetter } from "../../../../drawing/detail.ts";
import { frameOf, type ViewFrame } from "../../../../drawing/frames.ts";
import { frameOf as paperFrame } from "../../../../drawing/paper.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import { acrossOf, cutThrough } from "../../../../drawing/section.ts";
import { leftOutRefs } from "../../../../drawing/shown.ts";
import type { BentJoin, FlatPoint, SceneMark, SceneOwner, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { ViewPoint } from "../../../../drawing/viewspace.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import type { EditSelection } from "../edit/use-drawing-edit.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import type { StatusMessage } from "../../use-status-line.ts";
import { halfToMiddle } from "../../../../drawing/half.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import {
  LEAST_CIRCLE,
  bendPointAt,
  bentCrosses,
  cornerOf,
  crosses,
  draggedPiece,
  draggedSteps,
  firstPointer,
  gridOf,
  holdsOfPoints,
  holeCentres,
  linePointAt,
  loose,
  openLine,
  placeInside,
  pointsOf,
  roundTo,
  stepPlace,
  viewFor,
  viewPointAt,
  withPiece,
  withStep,
  withSteps,
  type LinePoint,
  type Reach,
} from "./section-geometry.ts";

/** The id of the view that is not in the document yet. */
export const TRIAL = "trial";

export type SectionTool = "section" | "detail" | "step";
export type BendHandle = "corner" | "point";

type Command = { readonly id: string; readonly params: Record<string, unknown> };

/** What is being drawn. A line knows its view from its first point on. */
type Stage =
  | { readonly kind: "line"; readonly view: string | null; readonly points: readonly LinePoint[] }
  | { readonly kind: "placeSection"; readonly view: string; readonly points: readonly LinePoint[] }
  | { readonly kind: "circle"; readonly view: string | null; readonly centre: LinePoint | null }
  | { readonly kind: "placeDetail"; readonly view: string; readonly centre: LinePoint; readonly radius: number }
  | { readonly kind: "step"; readonly section: string; readonly place: { readonly piece: number; readonly on: number } | null };

interface Work {
  /** The sheet it belongs to: on another one it is forgotten. */
  readonly key: string;
  readonly stage: Stage | null;
  /** Where the pointer is, in mm of paper. */
  readonly pointer: FlatPoint | null;
  /** The pointer was last moved with the keyboard. */
  readonly keyed: boolean;
  /** Pixels per mm of paper, for what snaps. */
  readonly perMm: number;
  /** The preview of a change that is being dragged. */
  readonly drag: { readonly sheet: DrawingSheet; readonly stale: string | null; readonly command: Command | null } | null;
}

/** What the tool draws over the sheet itself. */
export interface Overlay {
  readonly marks: readonly SceneMark[];
  /** Places that were clicked or snapped to. */
  readonly dots: readonly FlatPoint[];
  /** The pointer of the keyboard. */
  readonly cross: FlatPoint | null;
}

export interface SectionOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  on: boolean;
  controller: DrawingController;
  base: SheetScene | null;
  input: SheetInput | null;
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  show: (message: StatusMessage) => void;
  select: (selection: EditSelection | null) => void;
}

export interface SectionEdit {
  readonly tool: SectionTool | null;
  /** `then`: called with the id of the new section once it is put down. */
  readonly toggle: (tool: "section" | "detail", then?: (id: string) => void, half?: boolean) => void;
  readonly stop: () => void;
  /** The sheet with the preview; null: nothing is drawn or dragged. */
  readonly scene: SheetScene | null;
  /** The views of the preview that are pale: not in the document yet, or older than the line that is dragged. */
  readonly pale: ReadonlySet<string>;
  readonly overlay: Overlay | null;
  readonly hint: string | null;
  /** The line has two points: it can be finished. A line with a bend finishes by itself with its third one. */
  readonly canFinish: boolean;
  /** Whether the line that is drawn turns off, a choice beside the hint; null: there is no such choice now. */
  readonly bendChoice: boolean | null;
  readonly chooseBend: (on: boolean) => void;
  readonly finish: () => void;
  /** The pointer over the sheet, in mm of paper. `perMm`: pixels per mm, for what snaps. */
  readonly point: (at: FlatPoint, perMm: number) => void;
  readonly press: (at: FlatPoint, perMm: number) => void;
  readonly release: (at: FlatPoint, perMm: number, moved: boolean) => void;
  readonly keys: (key: string, far: boolean, perMm: number) => boolean;
  /** One step back. `keepTool`: a right click never leaves the tool. False: there was nothing to take back. */
  readonly cancel: (keepTool?: boolean) => boolean;
  readonly dragging: boolean;
  readonly dragPiece: (id: string, piece: number, delta: FlatPoint, perMm: number) => void;
  readonly dragStep: (id: string, step: number, delta: FlatPoint) => void;
  /** Drags the place where a line turns off, or the point it runs on to behind it. */
  readonly dragBend: (id: string, what: BendHandle, delta: FlatPoint, perMm: number) => void;
  readonly nudgeBend: (id: string, what: BendHandle, key: string, far: boolean) => boolean;
  /** Where the point behind the bend lies on the paper, also while it is dragged. */
  readonly bendSpot: (id: string) => FlatPoint | null;
  /** Takes the bend out of a line: the part behind it goes, and the dimensions in it. */
  readonly unbend: (id: string) => void;
  readonly dragCircle: (id: string, delta: FlatPoint, perMm: number) => void;
  readonly dragRadius: (id: string, pointer: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  readonly nudge: (selection: EditSelection, key: string, far: boolean) => boolean;
  readonly flip: (id: string) => void;
  readonly addStep: (id: string) => void;
  /** Lets go of every edge or face the line or the circle follows. */
  readonly free: (id: string) => void;
  readonly setLetter: (id: string, letter: string) => void;
  readonly setScale: (id: string, scale: DrawingScale) => void;
  readonly shorten: (id: string, on: boolean) => void;
  /** Whether every section of the drawing leaves a body whole; `same`: with all bodies of the same number. */
  readonly keepWhole: (entry: number, whole: boolean, same?: boolean) => void;
}

/** What snaps, in pixels on the screen and in mm of paper. */
const SNAP_PX = 10;
const LEVEL_MM = 3.5;
/** A click this near to the last point, in mm of paper, ends the line. */
const SAME_PLACE = 3;
/** One step of an arrow key, in mm of paper, and with Shift. */
const KEY_STEP = 1;
const KEY_STEP_FAR = 10;

const NONE: ReadonlySet<string> = new Set();
const FREE: Work = { key: "", stage: null, pointer: null, keyed: false, perMm: 4, drag: null };

const LETTERS = /^[A-Z]{1,2}$/;

const reachOf = (factor: number, perMm: number): Reach => ({ near: SNAP_PX / perMm / factor, level: LEVEL_MM / factor, grid: gridOf(factor) });

/** The radius of a circle whose rim runs through a place of the paper, in mm of the model. */
function radiusAt(of: ViewFrame, centre: ViewPoint, at: FlatPoint): number {
  const on = of.papers.model.at(centre.u, centre.v);
  return roundTo(Math.max(LEAST_CIRCLE, Math.hypot(at.x - on.x, at.y - on.y)) / of.factor, gridOf(of.factor));
}

export function useSection({ t, model, on, controller, base, input, run, show, select }: SectionOptions): SectionEdit {
  const { drawing } = controller;
  const sheet = input?.sheet;
  const key = on && drawing && sheet && base ? `${drawing.id}:${sheet.id}` : "";
  const [work, setWork] = useState<Work>(FREE);
  const now = key !== "" && work.key === key ? work : FREE;
  const { stage, pointer, drag, perMm: scaleNow } = now;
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

  const frame = useCallback((id: string | null | undefined): ViewFrame | null => (id && input && base ? frameOf(input, base, id) : null), [input, base]);
  const centresOf = useCallback((of: ViewFrame) => holeCentres(of, input?.answers.bodies ?? []), [input]);

  // ---------------------------------------------------------------------------------------------- the lines of a new section, asked for ahead

  const [ahead, setAhead] = useState<{ of: Stage; lines: ViewLines | SectionLines; join: BentJoin | undefined } | null>(null);
  /** The section being drawn goes only as far as the middle of the part. */
  const [half, setHalf] = useState(false);
  /** The section being drawn turns off once. */
  const [bend, setBend] = useState(false);
  const bent = bend && !half;
  const lineOf = useCallback(
    (points: readonly LinePoint[], box: DrawingBox): DrawingCut | null => {
      if (!bent || points.length < 3) return cutThrough(points, box);
      const found = bentThrough(points, box);
      return found === "near" || found === "straight" ? null : found;
    },
    [bent],
  );
  const trialOf = useCallback(
    (of: Stage | null, place?: FlatPoint): DrawingView | null => {
      if (!sheet || !base || (of?.kind !== "placeSection" && of?.kind !== "placeDetail")) return null;
      const same = { id: TRIAL, from: of.view, ...(place ? { place } : {}), shown: [], omitted: leftOutRefs(sheet).map((at) => ({ kind: "body" as const, at })), sight: [] };
      if (of.kind === "placeDetail") {
        const mother = sheet.views.find((v) => v.id === of.view);
        const { u, v } = of.centre;
        return { ...same, kind: "detail", letter: nextLetter("detail", sheet.views) ?? "", circle: { u, v, radius: of.radius }, scale: detailScale(base.scale), ...(mother?.hidden ? { hidden: true } : {}) };
      }
      const box = frame(of.view)?.box;
      const cut = box && lineOf(of.points, box);
      if (!cut) return null;
      const mother = sheet.views.find((v) => v.id === of.view);
      return { ...same, kind: "section", letter: nextLetter("section", sheet.views) ?? "", cut: half && mother && isPlainView(mother) && cut.legs.length === 1 ? halfToMiddle(mother.kind, cut, box) : cut };
    },
    [sheet, base, frame, half, lineOf],
  );
  const { drawings: service } = model;
  const waiting = stage?.kind === "placeSection" ? stage : null;
  useEffect(() => {
    const trial = trialOf(waiting);
    if (!waiting || !trial || !drawing || !sheet || !service || ahead?.of === waiting) return;
    const control = new AbortController();
    const { balloons: _balloons, callouts: _callouts, ...rest } = sheet;
    service.sheetAhead(drawing, { ...rest, views: [...sheet.views.filter(isPlainView), trial], dimensions: [] }, control.signal).then(
      (found) => {
        const lines = found.input.answers.views.get(TRIAL);
        if (lines && !control.signal.aborted) setAhead({ of: waiting, lines, join: found.input.answers.bends?.get(TRIAL) });
      },
      (error: unknown) => {
        // The outline stands in for the picture; the section on the sheet says itself what is wrong.
        if (!control.signal.aborted) console.warn("The preview of the section could not be calculated.", error);
      },
    );
    return () => control.abort();
  }, [waiting, trialOf, drawing, sheet, service, ahead]);

  // ---------------------------------------------------------------------------------------------- the preview

  const room = useMemo(() => (sheet ? paperFrame(sheet.paper, sheet.landscape) : null), [sheet]);
  const scene = useMemo((): SheetScene | null => {
    if (!input || !base) return null;
    try {
      if (drag) return buildScene({ ...input, sheet: drag.sheet, answers: withoutHolds(input, drag.sheet) });
      const trial = trialOf(stage);
      if (!trial || !room) return null;
      const lines = ahead?.of === stage ? ahead.lines : undefined, join = lines ? ahead!.join : undefined;
      const bends = join ? new Map(input.answers.bends).set(TRIAL, join) : input.answers.bends;
      const answers = lines ? { ...input.answers, views: new Map(input.answers.views).set(TRIAL, lines), ...(bends ? { bends } : {}) } : input.answers;
      const built = (place?: FlatPoint) => buildScene({ ...input, sheet: { ...input.sheet, views: [...input.sheet.views, place ? { ...trial, place } : trial] }, answers });
      // Until the pointer comes, it stands at a free place.
      if (!pointer) return built();
      const { width, height } = trialSize(frame(trial.from), trial, lines, base.scale) ?? built().views.get(TRIAL) ?? { width: 0, height: 0 };
      return built(placeInside(pointer, { width, height }, room));
    } catch (error) {
      // This runs outside the boundary of the sheet: a preview that cannot be built leaves the sheet as it was.
      logSheetError(error);
      return null;
    }
  }, [input, base, drag, stage, pointer, ahead, trialOf, room, frame]);

  const pale = useMemo((): ReadonlySet<string> => (drag?.stale ? new Set([drag.stale]) : stage?.kind === "placeSection" || stage?.kind === "placeDetail" ? new Set([TRIAL]) : NONE), [drag, stage]);

  /** The next point of the line for a place on the paper, in the view the line lies on. */
  const nextPoint = useCallback(
    (of: ViewFrame, points: readonly LinePoint[], at: FlatPoint, perMm: number): LinePoint => linePointAt(points, viewPointAt(of.papers.model, at), of.box, centresOf(of), reachOf(of.factor, perMm)),
    [centresOf],
  );
  /** As nextPoint; the point behind a bend may lie in any direction. */
  const pointFor = useCallback(
    (of: ViewFrame, points: readonly LinePoint[], at: FlatPoint, perMm: number): LinePoint =>
      bent && points.length >= 2 ? bendPointAt(points[1]!, viewPointAt(of.papers.model, at), centresOf(of), reachOf(of.factor, perMm)) : nextPoint(of, points, at, perMm),
    [bent, centresOf, nextPoint],
  );
  /** The centre of a circle: a hole seen as one, or the place itself. */
  const nextCentre = useCallback(
    (of: ViewFrame, at: FlatPoint, perMm: number): LinePoint => {
      const round = centresOf(of).filter((c) => !c.only), found = linePointAt([], viewPointAt(of.papers.model, at), { minU: -Infinity, minV: -Infinity, maxU: Infinity, maxV: Infinity }, round, reachOf(of.factor, perMm));
      return found;
    },
    [centresOf],
  );
  /** What the letter of the line keeps clear of while it is drawn: the same as on the finished sheet. Hatching, centre lines and what is written last make way for it. */
  const letterRoom = useMemo(() => {
    if (!base || !input || !room) return undefined;
    const there = base.marks.filter((m) => !m.screenOnly && m.owner.kind !== "hatch" && !(m.owner.kind === "view" && m.kind === "stroke" && m.dash));
    return { taken: new Taken(input.measure, there), frame: room };
  }, [base, input, room]);
  const overlay = useMemo((): Overlay | null => {
    if (!stage || !input || !base || !sheet) return null;
    const cross = now.keyed ? pointer : null;
    const none = { marks: [] as readonly SceneMark[], dots: [] as readonly FlatPoint[], cross };
    const perMm = scaleNow;
    if (stage.kind === "line") {
      if (!stage.view) {
        const view = pointer && viewFor("section", base, sheet.views, pointer), of = frame(view);
        const p = of && pointer ? nextPoint(of, [], pointer, perMm) : null;
        return { ...none, dots: p?.held && of ? [of.papers.model.at(p.u, p.v)] : [] };
      }
      const of = frame(stage.view);
      if (!of) return none;
      const p = pointer ? pointFor(of, stage.points, pointer, perMm) : null;
      // Where the pointer would not make a line, the one of the points so far stays.
      const line = (p ? lineOf([...stage.points, p], of.box) : null) ?? lineOf(stage.points, of.box);
      const first = stage.points[0]!;
      const held = [...(bent && stage.points[1] ? [of.papers.model.at(stage.points[1].u, stage.points[1].v)] : []), ...(p?.held ? [of.papers.model.at(p.u, p.v)] : [])];
      if (!line) return { ...none, dots: [of.papers.model.at(first.u, first.v)] };
      const { marks, start } = openLine(ownerOf("cutLine", stage.view), of.papers.model, of.box, line, nextLetter("section", sheet.views) ?? "", input.measure, letterRoom);
      return { marks, dots: [...(start ? [start] : []), ...held], cross };
    }
    if (stage.kind === "circle") {
      const of = frame(stage.view ?? (pointer && viewFor("detail", base, sheet.views, pointer)));
      if (!of || !pointer) return none;
      if (!stage.centre) {
        const p = nextCentre(of, pointer, perMm);
        return { ...none, dots: p.held ? [of.papers.model.at(p.u, p.v)] : [] };
      }
      const { u, v } = stage.centre;
      const { marks } = detailCircle(ownerOf("detailCircle", of.view.id), of.papers.model, { u, v, radius: radiusAt(of, stage.centre, pointer) }, nextLetter("detail", sheet.views) ?? "", input.measure, letterRoom);
      return { marks, dots: [of.papers.model.at(u, v)], cross };
    }
    if (stage.kind === "step") {
      const cut = frame(stage.section)?.cut, of = frame(sheet.views.find((v) => v.id === stage.section)?.from);
      if (!cut || !of) return none;
      const place = stage.place ?? (pointer && stepPlace(cut, viewPointAt(of.papers.model, pointer), of.box, gridOf(of.factor)));
      if (!place) return none;
      const across = acrossOf(cut), { at } = cut.legs[place.piece]!;
      return { ...none, dots: [of.papers.model.at(cut.along.u * place.on + across.u * at, cut.along.v * place.on + across.v * at)] };
    }
    return none;
  }, [stage, pointer, now.keyed, scaleNow, input, base, sheet, frame, nextPoint, pointFor, lineOf, bent, nextCentre, letterRoom]);

  const hint = useMemo((): string | null => {
    if (!stage) return null;
    const word = (): "start" | "end" | "more" | "corner" | "bendEnd" | "placeSection" | "centre" | "radius" | "placeDetail" | "step" | "stepTo" => {
      switch (stage.kind) {
        case "line":
          if (bent && stage.points.length > 0) return stage.points.length === 1 ? "corner" : "bendEnd";
          return stage.points.length === 0 ? "start" : stage.points.length === 1 ? "end" : "more";
        case "circle":
          return stage.centre ? "radius" : "centre";
        case "step":
          return stage.place ? "stepTo" : "step";
        case "placeSection":
        case "placeDetail":
          return stage.kind;
      }
    };
    return t(`main.drawingEdit.section.hint.${word()}`);
  }, [stage, bent, t]);

  // ---------------------------------------------------------------------------------------------- drawing

  const refuse = useCallback((why: "noView" | "beside" | "noPlace" | "letter" | "steps") => show({ text: t(`main.drawingEdit.section.refused.${why}`), tone: "warning" }), [show, t]);
  const stop = useCallback(() => {
    if (live.current.stage || live.current.drag) put({ stage: null, drag: null, pointer: null, keyed: false });
  }, [put]);

  const finish = useCallback(() => {
    const { stage: at } = live.current;
    // A line with a bend is finished with its third point.
    if (at?.kind !== "line" || !at.view || at.points.length < 2 || bent) return;
    const box = frame(at.view)?.box, line = box && cutThrough(at.points, box);
    if (!line || !crosses(line, box)) return refuse("beside");
    put({ stage: { kind: "placeSection", view: at.view, points: at.points }, pointer: null, keyed: false });
  }, [bent, frame, put, refuse]);

  const afterwards = useRef<((id: string) => void) | undefined>(undefined);
  /** A command is on its way: a second click must not send it again. */
  const busy = useRef(false);
  const commit = useCallback(
    async (command: Command, done?: (result: Record<string, unknown>) => void) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const result = await run(command.id, command.params);
        if (result) done?.(result);
      } finally {
        busy.current = false;
      }
    },
    [run],
  );

  const place = useCallback(() => {
    const { stage: at } = live.current;
    const box = scene?.views.get(TRIAL);
    if (!box || (at?.kind !== "placeSection" && at?.kind !== "placeDetail")) return;
    const middle = { x: Math.round((box.x + box.width / 2) * 10) / 10, y: Math.round((box.y + box.height / 2) * 10) / 10 };
    const plain = ({ u, v }: LinePoint) => ({ u, v });
    if (at.kind === "placeDetail") {
      const { centre, radius } = at;
      return void commit({ id: "drawing.view.detail", params: { view: at.view, centre: plain(centre), radius, place: middle, ...(centre.held ? { hold: centre.held.anchor } : {}) } }, () => {
        stop();
        show({ text: t("main.drawingEdit.section.placed.detail"), tone: "info" });
      });
    }
    const viewBox = frame(at.view)?.box, line = viewBox && lineOf(at.points, viewBox);
    if (!line) return;
    const holds = holdsOfPoints(line, at.points);
    // The bend and the point behind it follow the holes they were put on.
    const corner = line.bend && at.points[1]?.held, far = line.bend && at.points[2]?.held;
    const turned = line.bend ? { bend: true, ...(corner && !corner.only ? { bendHold: corner.anchor } : {}), ...(far && !far.only ? { toHold: far.anchor } : {}) } : {};
    void commit({ id: "drawing.view.section", params: { view: at.view, points: at.points.map(plain), place: middle, ...turned, ...(holds.length ? { holds } : {}), ...(half ? { half } : {}) } }, (result) => {
      stop();
      if (afterwards.current) return afterwards.current(String(result["view"]));
      show({ text: t("main.drawingEdit.section.placed.section"), tone: "info" });
    });
  }, [scene, frame, lineOf, commit, stop, show, t, half]);

  const placeStep = useCallback(
    (at: FlatPoint, perMm: number) => {
      const { stage: of } = live.current;
      if (of?.kind !== "step") return;
      const own = frame(of.section), cut = own?.cut, view = sheet?.views.find((v) => v.id === of.section), mother = frame(view?.from);
      if (!own || !cut || !mother) return;
      const on = viewPointAt(mother.papers.model, at);
      if (!of.place) {
        const found = stepPlace(cut, on, mother.box, gridOf(mother.factor));
        if (found) put({ stage: { ...of, place: found }, pointer: at });
        return;
      }
      const to = stepTo(cut, of.place, on, mother, centresOf(mother), reachOf(mother.factor, perMm));
      const old = cut.legs[of.place.piece]!;
      if (Math.abs(to.at - old.at) < gridOf(mother.factor) / 2) return;
      const next = withStep(cut, of.place, to.at), { piece } = of.place;
      // Drawn again as a whole; what a piece hung on it hangs on still.
      const holds = (view?.cut?.legs ?? []).flatMap((leg, i) => (leg.hold && own.holds[i] === "ok" ? [{ leg: i > piece ? i + 1 : i, to: leg.hold.anchor }] : []));
      if (to.held) holds.push({ leg: piece + 1, to: to.held.anchor });
      const { section } = of;
      void commit({ id: "drawing.view.editSection", params: { view: section, points: pointsOf(next, mother.box, mother.factor), ...(holds.length ? { holds } : {}) } }, () => {
        stop();
        select({ kind: "cutLine", id: section, piece: piece + 1 });
      });
    },
    [sheet, frame, centresOf, put, commit, stop, select],
  );

  const click = useCallback(
    (at: FlatPoint, perMm: number) => {
      const { stage: of } = live.current;
      if (!of || !base || !sheet || busy.current) return;
      if (of.kind === "placeSection" || of.kind === "placeDetail") return place();
      if (of.kind === "step") return placeStep(at, perMm);
      if (of.kind === "line") {
        const id = of.view ?? viewFor("section", base, sheet.views, at), own = frame(id);
        if (!id || !own) return refuse("noView");
        const last = of.points.at(-1), there = last && own.papers.model.at(last.u, last.v);
        if (there && Math.hypot(at.x - there.x, at.y - there.y) < SAME_PLACE) return finish();
        const p = pointFor(own, of.points, at, perMm);
        const points = [...of.points, p];
        if (bent && points.length === 3) {
          const found = bentThrough(points, own.box);
          // The third point is taken only when the line turns off there.
          if (found === "near" || found === "straight") return show({ text: t(`main.drawing.refused.${found === "near" ? "bendNear" : "bendStraight"}`), tone: "warning" });
          if (!found || !bentCrosses(found, own.box)) return refuse("beside");
          return put({ stage: { kind: "placeSection", view: id, points }, pointer: null, keyed: false });
        }
        const line = cutThrough(points, own.box);
        if (line && line.legs.length > MAX_DRAWING_CUT_LEGS) return refuse("steps");
        return put({ stage: { kind: "line", view: id, points }, pointer: at });
      }
      const id = of.view ?? viewFor("detail", base, sheet.views, at), own = frame(id);
      if (!id || !own) return refuse("noPlace");
      if (!of.centre) return put({ stage: { kind: "circle", view: id, centre: nextCentre(own, at, perMm) }, pointer: at });
      const on = own.papers.model.at(of.centre.u, of.centre.v);
      if (Math.hypot(at.x - on.x, at.y - on.y) < LEAST_CIRCLE) return;
      put({ stage: { kind: "placeDetail", view: id, centre: of.centre, radius: radiusAt(own, of.centre, at) }, pointer: null, keyed: false });
    },
    [base, sheet, frame, place, placeStep, finish, pointFor, nextCentre, bent, put, refuse, show, t],
  );

  const point = useCallback(
    (at: FlatPoint, perMm: number) => {
      if (live.current.stage && !busy.current) put({ pointer: at, keyed: false, perMm });
    },
    [put],
  );
  /** The press put down the first point: released somewhere else, that is the end of a straight line or the rim of the circle. */
  const began = useRef(false);
  const press = useCallback(
    (at: FlatPoint, perMm: number) => {
      const { stage: of } = live.current;
      began.current = (of?.kind === "line" && of.points.length === 0) || (of?.kind === "circle" && !of.centre);
      if (began.current) click(at, perMm);
    },
    [click],
  );
  const release = useCallback(
    (at: FlatPoint, perMm: number, moved: boolean) => {
      const first = began.current;
      began.current = false;
      if (!first) return click(at, perMm);
      const { stage: of } = live.current;
      if (!moved || (of?.kind === "line" && of.points.length !== 1)) return;
      click(at, perMm);
      finish();
    },
    [click, finish],
  );

  const keys = useCallback(
    (pressed: string, far: boolean, perMm: number): boolean => {
      const { stage: of, pointer: at, keyed } = live.current;
      if (!of || !base || !sheet) return false;
      const box = scene?.views.get(TRIAL);
      const from = (): FlatPoint => at ?? (box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : firstPointer(of.kind === "circle" ? "detail" : "section", base, sheet.views));
      const way = arrowWay(pressed);
      if (way) {
        const by = far ? KEY_STEP_FAR : KEY_STEP, start = from();
        // The first key only shows where the pointer is.
        put({ pointer: at || box ? { x: Math.min(base.width, Math.max(0, start.x + way.x * by)), y: Math.min(base.height, Math.max(0, start.y + way.y * by)) } : start, keyed: true });
        return true;
      }
      if (pressed !== "Enter" && pressed !== " ") return false;
      if (pressed === "Enter" && of.kind === "line" && of.points.length > 1 && !keyed && !bent) finish();
      else if (at || box) click(from(), perMm);
      else put({ pointer: from(), keyed: true });
      return true;
    },
    [base, sheet, scene, bent, put, finish, click],
  );

  const cancel = useCallback(
    (keepTool?: boolean): boolean => {
      const { stage: of, drag: dragged } = live.current;
      began.current = false;
      if (dragged) put({ drag: null });
      else if (!of) return false;
      // Back from a line with a bend its third point goes too: with it the line would be finished already.
      else if (of.kind === "placeSection") put({ stage: { kind: "line", view: of.view, points: bent ? of.points.slice(0, 2) : of.points } });
      else if (of.kind === "placeDetail") put({ stage: { kind: "circle", view: of.view, centre: of.centre } });
      else if (of.kind === "line" && of.points.length > 0) put({ stage: { kind: "line", view: of.points.length > 1 ? of.view : null, points: of.points.slice(0, -1) } });
      else if (of.kind === "circle" && of.centre) put({ stage: { kind: "circle", view: null, centre: null } });
      else if (of.kind === "step" && of.place) put({ stage: { ...of, place: null } });
      // A right click leaves the tool as it is.
      else if (keepTool) return false;
      else {
        stop();
        if (of.kind === "step") select({ kind: "cutLine", id: of.section, piece: 0 });
      }
      return true;
    },
    [bent, put, stop, select],
  );

  const chooseBend = useCallback(
    (on: boolean) => {
      setBend(on);
      const { stage: of } = live.current;
      // A stepped line is no line with a bend: the first two points stay, they are its first part.
      if (of?.kind === "line" && of.points.length > 2) put({ stage: { ...of, points: of.points.slice(0, 2) } });
    },
    [put],
  );

  // The rest of the line on its new level while a step is placed: a drag without a button.
  const stepping = useMemo(() => {
    if (stage?.kind !== "step" || !stage.place || !pointer || !sheet || !input) return null;
    const cut = frame(stage.section)?.cut, mother = frame(sheet.views.find((v) => v.id === stage.section)?.from);
    if (!cut || !mother) return null;
    const to = stepTo(cut, stage.place, viewPointAt(mother.papers.model, pointer), mother, centresOf(mother), reachOf(mother.factor, scaleNow));
    const next = withCut(sheet, stage.section, withStep(cut, stage.place, to.at));
    try {
      return { section: stage.section, scene: buildScene({ ...input, sheet: next, answers: withoutHolds(input, next) }) };
    } catch (error) {
      logSheetError(error);
      return null;
    }
  }, [stage, pointer, scaleNow, sheet, input, frame, centresOf]);

  // ---------------------------------------------------------------------------------------------- changing what is there

  const line = useCallback(
    (id: string) => {
      const view = sheet?.views.find((v) => v.id === id), own = frame(id), mother = frame(view?.from);
      return sheet && view && own?.cut && mother ? { sheet, view, cut: own.cut, mother } : null;
    },
    [sheet, frame],
  );
  const circle = useCallback(
    (id: string) => {
      const view = sheet?.views.find((v) => v.id === id), own = frame(id), mother = frame(view?.from);
      return sheet && view && own?.circle && mother ? { sheet, view, circle: own.circle, mother } : null;
    },
    [sheet, frame],
  );

  const pieceMoved = useCallback(
    (id: string, piece: number, delta: FlatPoint, perMm: number | null) => {
      const at = line(id);
      if (!at || !at.cut.legs[piece]) return null;
      const { factor } = at.mother;
      const to = draggedPiece(at.cut, piece, delta, factor, perMm === null ? [] : centresOf(at.mother), reachOf(factor, perMm ?? 1));
      const command: Command | null =
        to.at === at.cut.legs[piece].at ? null : { id: "drawing.view.editSection", params: { view: id, move: { leg: piece, at: to.at }, ...(to.held ? { holds: [{ leg: piece, to: to.held.anchor }] } : {}) } };
      return { sheet: withCut(at.sheet, id, withPiece(at.cut, piece, to.at)), stale: command ? id : null, command };
    },
    [line, centresOf],
  );
  const stepMoved = useCallback(
    (id: string, step: number, delta: FlatPoint) => {
      const at = line(id);
      if (!at || at.cut.legs[step]?.to === undefined) return null;
      const steps = draggedSteps(at.cut, step, delta, at.mother.factor, at.mother.box);
      const command: Command | null = steps[step] === at.cut.legs[step].to ? null : { id: "drawing.view.editSection", params: { view: id, steps } };
      return { sheet: withCut(at.sheet, id, withSteps(at.cut, steps)), stale: command ? id : null, command };
    },
    [line],
  );
  const bendMoved = useCallback(
    (id: string, what: BendHandle, delta: FlatPoint, perMm: number | null) => {
      const at = line(id);
      if (!at?.cut.bend) return null;
      const { cut, mother } = at, turn = cut.bend!, { factor } = mother;
      const corner = cornerOf(cut), old = what === "corner" ? corner : turn.to;
      const wanted = { u: old.u + delta.x / factor, v: old.v - delta.y / factor };
      // With the keys nothing snaps to a hole, or one would never get away from it.
      const p = bendPointAt(what === "point" ? corner : null, wanted, perMm === null ? [] : centresOf(mother), reachOf(factor, perMm ?? 1));
      const same = Math.hypot(p.u - old.u, p.v - old.v) < 1e-6;
      if (what === "point") {
        const command: Command | null = same ? null : { id: "drawing.view.editSection", params: { view: id, turn: { to: { u: p.u, v: p.v }, ...(p.held ? { toHold: p.held.anchor } : {}) } } };
        return { sheet: withCut(at.sheet, id, { ...cut, bend: { ...turn, to: { u: p.u, v: p.v } } }), stale: command ? id : null, command };
      }
      const across = acrossOf(cut), beside = p.u * across.u + p.v * across.v, along = p.u * cut.along.u + p.v * cut.along.v;
      const moved = Math.abs(beside - cut.legs[0]!.at) > 1e-6;
      const command: Command | null = same
        ? null
        : {
            id: "drawing.view.editSection",
            params: {
              view: id,
              ...(moved ? { move: { leg: 0, at: beside } } : {}),
              ...(p.held ? { holds: [{ leg: 0, to: p.held.anchor }] } : {}),
              turn: { at: along, ...(p.held ? { hold: p.held.anchor } : {}) },
            },
          };
      return { sheet: withCut(at.sheet, id, { ...cut, legs: [{ ...cut.legs[0]!, at: beside }], bend: { ...turn, at: along } }), stale: command ? id : null, command };
    },
    [line, centresOf],
  );
  const circleMoved = useCallback(
    (id: string, to: FlatPoint, perMm: number | null) => {
      const at = circle(id);
      if (!at) return null;
      const centre: LinePoint = perMm === null ? viewPointAt(at.mother.papers.model, to) : nextCentre(at.mother, to, perMm);
      const grid = gridOf(at.mother.factor), { held } = centre;
      const { u, v } = held ?? { u: roundTo(centre.u, grid), v: roundTo(centre.v, grid) };
      const params = { view: id, centre: { u, v }, ...(held ? { hold: held.anchor } : {}) };
      return { sheet: withCircle(at.sheet, id, { u, v, radius: at.circle.radius }), stale: null, command: { id: "drawing.view.editDetail", params } };
    },
    [circle, nextCentre],
  );

  const dragTo = (next: Work["drag"], selection: EditSelection) => {
    if (!next) return;
    put({ drag: next });
    select(selection);
  };
  const centreOnPaper = (id: string): FlatPoint | null => {
    const at = circle(id);
    return at && at.mother.papers.model.at(at.circle.u, at.circle.v);
  };

  const nudge = (selection: EditSelection, pressed: string, far: boolean): boolean => {
    const way = arrowWay(pressed);
    if (!way || (selection.kind !== "cutLine" && selection.kind !== "detailCircle")) return false;
    const by = far ? KEY_STEP_FAR : KEY_STEP, delta = { x: way.x * by, y: way.y * by };
    let moved: Work["drag"];
    if (selection.kind === "detailCircle") {
      const on = centreOnPaper(selection.id);
      moved = on && circleMoved(selection.id, { x: on.x + delta.x, y: on.y + delta.y }, null);
    } else {
      const at = line(selection.id);
      if (!at) return true;
      // Behind a bend the line swings about it.
      if (at.cut.bend && selection.piece > 0) {
        const swung = bendMoved(selection.id, "point", delta, null);
        if (swung?.command) void commit(swung.command);
        return true;
      }
      // Across itself a piece moves; along itself its step does.
      const { along, legs } = at.cut, piece = Math.min(selection.piece, legs.length - 1);
      const lengthwise = Math.abs(delta.x * along.u - delta.y * along.v) > Math.abs(delta.x * along.v + delta.y * along.u);
      moved = !lengthwise ? pieceMoved(selection.id, piece, delta, null) : legs.length > 1 ? stepMoved(selection.id, Math.min(piece, legs.length - 2), delta) : null;
    }
    if (moved?.command) void commit(moved.command);
    return true;
  };

  const change = (id: string, params: Record<string, unknown>) => {
    const view = sheet?.views.find((v) => v.id === id);
    if (view) void commit({ id: view.kind === "section" ? "drawing.view.editSection" : "drawing.view.editDetail", params: { view: id, ...params } });
  };

  const tool: SectionTool | null = !stage ? null : stage.kind === "step" ? "step" : stage.kind === "line" || stage.kind === "placeSection" ? "section" : "detail";
  return {
    tool,
    toggle: (wanted, then, toMiddle = false) => {
      afterwards.current = then;
      setHalf(toMiddle);
      setBend(false);
      if (tool === wanted && !then) return stop();
      put({ stage: wanted === "section" ? { kind: "line", view: null, points: [] } : { kind: "circle", view: null, centre: null }, pointer: null, keyed: false, drag: null });
    },
    stop,
    scene: stepping?.scene ?? scene,
    pale: stepping ? new Set([stepping.section]) : pale,
    overlay,
    hint,
    canFinish: stage?.kind === "line" && stage.points.length > 1 && !bent,
    bendChoice: stage?.kind === "line" && !half ? bend : null,
    chooseBend,
    finish,
    point,
    press,
    release,
    keys,
    cancel,
    dragging: drag !== null,
    dragPiece: (id, piece, delta, perMm) => dragTo(pieceMoved(id, piece, delta, perMm), { kind: "cutLine", id, piece }),
    dragStep: (id, step, delta) => dragTo(stepMoved(id, step, delta), { kind: "cutLine", id, piece: step }),
    dragBend: (id, what, delta, perMm) => dragTo(bendMoved(id, what, delta, perMm), { kind: "cutLine", id, piece: what === "point" ? 1 : 0 }),
    nudgeBend: (id, what, pressed, far) => {
      const way = arrowWay(pressed), by = far ? KEY_STEP_FAR : KEY_STEP;
      if (!way) return false;
      const moved = bendMoved(id, what, { x: way.x * by, y: way.y * by }, null);
      if (moved?.command) void commit(moved.command);
      return true;
    },
    bendSpot: (id) => {
      const view = (drag?.sheet ?? sheet)?.views.find((v) => v.id === id);
      const to = drag ? view?.cut?.bend?.to : frame(id)?.cut?.bend?.to;
      const mother = frame(view?.from);
      return to && mother ? mother.papers.model.at(to.u, to.v) : null;
    },
    unbend: (id) =>
      void commit({ id: "drawing.view.editSection", params: { view: id, bend: false } }, (result) => {
        const gone = Number(result["removedDimensions"] ?? 0);
        select({ kind: "cutLine", id, piece: 0 });
        if (gone) show({ text: gone === 1 ? t("main.drawingEdit.section.unbentOne") : t("main.drawingEdit.section.unbentMany", { count: gone }), tone: "warning" });
        else show({ text: t("main.drawingEdit.section.unbent"), tone: "info" });
      }),
    dragCircle: (id, delta, perMm) => {
      const on = centreOnPaper(id);
      if (on) dragTo(circleMoved(id, { x: on.x + delta.x, y: on.y + delta.y }, perMm), { kind: "detailCircle", id });
    },
    dragRadius: (id, to) => {
      const at = circle(id);
      if (!at) return;
      const radius = radiusAt(at.mother, at.circle, to);
      const { u, v } = at.circle;
      dragTo({ sheet: withCircle(at.sheet, id, { u, v, radius }), stale: null, command: radius === at.circle.radius ? null : { id: "drawing.view.editDetail", params: { view: id, radius } } }, { kind: "detailCircle", id });
    },
    endDrag: () => {
      const command = live.current.drag?.command;
      if (!command) return put({ drag: null });
      void commit(command).finally(() => put({ drag: null }));
    },
    abortDrag: () => put({ drag: null }),
    nudge,
    flip: (id) => change(id, { flip: sheet?.views.find((v) => v.id === id)?.cut?.flip !== true }),
    addStep: (id) => {
      const legs = sheet?.views.find((v) => v.id === id)?.cut?.legs.length ?? 0;
      if (legs >= MAX_DRAWING_CUT_LEGS) return refuse("steps");
      put({ stage: { kind: "step", section: id, place: null }, pointer: null, keyed: false, drag: null });
    },
    free: (id) => {
      const view = sheet?.views.find((v) => v.id === id);
      const turned = view?.cut?.bend?.hold || view?.cut?.bend?.toHold ? { turn: { hold: null, toHold: null } } : {};
      if (view?.kind === "section") change(id, { free: (view.cut?.legs ?? []).flatMap((leg, i) => (leg.hold ? [i] : [])), ...turned });
      else if (view) change(id, { hold: null });
    },
    setLetter: (id, letter) => {
      if (!LETTERS.test(letter)) return refuse("letter");
      if (sheet?.views.some((v) => v.id !== id && v.letter === letter)) return show({ text: t("main.drawingEdit.section.refused.letterTaken", { letter }), tone: "warning" });
      change(id, { letter });
    },
    setScale: (id, scale) => change(id, { scale }),
    shorten: (id, wanted) => void commit({ id: "drawing.view.shorten", params: { view: id, ...(wanted ? {} : { keep: null }) } }),
    keepWhole: (entry, whole, same) => {
      const body = input?.answers.bodies[entry];
      if (!body || !sheet) return;
      const params = { sheet: sheet.id, body: { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) }, whole, ...(same ? { same } : {}) };
      void commit({ id: "drawing.whole", params }, () => {
        if (!whole) return;
        select(null);
        show({ text: t("main.drawingEdit.section.keptDone", { name: body.name }), tone: "info" });
      });
    },
  };
}

const ownerOf = (kind: "cutLine" | "detailCircle", view: string): SceneOwner => ({ kind, id: TRIAL, view });

const withCut = (sheet: DrawingSheet, id: string, cut: NonNullable<DrawingView["cut"]>): DrawingSheet => ({ ...sheet, views: sheet.views.map((v) => (v.id === id ? { ...v, cut: loose(cut) } : v)) });
const withCircle = (sheet: DrawingSheet, id: string, circle: NonNullable<DrawingView["circle"]>): DrawingSheet => ({ ...sheet, views: sheet.views.map((v) => (v.id === id ? { ...v, circle } : v)) });

/** A line that is dragged hangs on nothing: the answers to what it hung on would be read for other pieces. */
function withoutHolds(input: SheetInput, sheet: DrawingSheet): SheetInput["answers"] {
  const holds = new Map([...(input.answers.holds ?? [])].filter(([id]) => sheet.views.find((v) => v.id === id) === input.sheet.views.find((v) => v.id === id)));
  return { ...input.answers, holds };
}

/** Where the line goes on behind a new step: at the pointer, or through the centre of a hole near it. */
function stepTo(cut: NonNullable<DrawingView["cut"]>, place: { readonly piece: number }, on: { u: number; v: number }, mother: ViewFrame, centres: ReturnType<typeof holeCentres>, reach: Reach) {
  const across = acrossOf(cut), { at } = cut.legs[place.piece]!;
  const by = on.u * across.u + on.v * across.v - at;
  return draggedPiece(cut, place.piece, { x: by * across.u * mother.factor, y: -by * across.v * mother.factor }, mother.factor, centres, reach);
}

/** The size of a new view on the paper, when it is known without building the sheet. */
function trialSize(mother: ViewFrame | null, trial: DrawingView, lines: ViewLines | undefined, scale: DrawingScale): { width: number; height: number } | null {
  if (trial.circle && trial.scale) {
    const size = (2 * trial.circle.radius * trial.scale.paper) / trial.scale.model;
    return { width: size, height: size };
  }
  const box = lines?.box, factor = scale.paper / scale.model;
  return mother && box ? { width: (box.maxU - box.minU) * factor, height: (box.maxV - box.minV) * factor } : null;
}

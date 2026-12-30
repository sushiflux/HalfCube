// Changing a drawing on its sheet: what is chosen, the tools that pick edges (dimension, visible edge, attaching a dimension again), dragging with a preview and
// one command on release, and the texts typed in place. Everything that changes the document goes through a command, one undo step each.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commandErrorWords } from "../../../../commands/common.ts";
import type { CommandError, CommandResult } from "../../../../commands/registry.ts";
import { projectionOf, targetOfSheet } from "../../../../document/drawings.ts";
import type { DrawingAnchor, DrawingDimension, DrawingDimensionPlace, DrawingSheet, DrawingView, HalfCubeDocument } from "../../../../document/types.ts";
import { isLinearPlace, paperView, touchPoint, type PaperView } from "../../../../drawing/dimension.ts";
import { buildScene, frameFor, readOnSheet } from "../../../../drawing/scene.ts";
import type { Arm } from "../../../../drawing/bend.ts";
import { leftOutRefs } from "../../../../drawing/shown.ts";
import { chamferText, type ChamferRefusal } from "../../../../drawing/chamfer.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { readDimension } from "../../../../drawing/state.ts";
import { dimensionText } from "../../../../drawing/text.ts";
import type { DrawingAnchorResult } from "../../../../engine/generated/protocol.ts";
import type { AnchorAnswers, FlatPoint, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { BodyView } from "../../../../model/editors.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import {
  draggedLine,
  edgeMiddle,
  edgesOfScene,
  firstPlace,
  isHorizontal,
  keepsOrigin,
  keyedPlace,
  linesBeside,
  looksOf,
  measuredBy,
  sidedAnchor,
  viewsWithoutDimensions,
  movedView,
  placeAt,
  reattachedBy,
  sheetWithViewMoved,
  textEndFor,
  viewOnPaper,
  arrowWay,
  type PaperEdge,
  type PickContext,
} from "./sheet-geometry.ts";
import { chamferAt, type PickedChamfer } from "./chamfer-pick.ts";
import { armOfEdge, looksOfArm, paperOfArm } from "./arm.ts";
import { cutFaces, measurableEdges, type CutShapes } from "./cut-edges.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import { viewTitle } from "../drawing-words.ts";
import { useSection, type SectionEdit, type SectionTool } from "../section/use-section.ts";
import { useViews, type ViewTool, type ViewsEdit } from "../views/use-views.ts";

export type EditSelection =
  | { readonly kind: "dimension"; readonly id: string }
  | { readonly kind: "view"; readonly id: string }
  | { readonly kind: "sight"; readonly view: string; readonly entry: number; readonly name: string }
  | { readonly kind: "grain"; readonly view: string }
  /** The cutting line of a section, taken at one of its pieces; the circle of a detail; the cut face of a body in a view. */
  | { readonly kind: "cutLine"; readonly id: string; readonly piece: number }
  | { readonly kind: "detailCircle"; readonly id: string }
  | { readonly kind: "hatch"; readonly view: string; readonly entry: number }
  /** A broken-out place of a view, by its place in the list. */
  | { readonly kind: "brokenOut"; readonly view: string; readonly index: number };

export type EditTool = "dim" | "sight" | "reattach" | SectionTool | ViewTool;

export const TITLE_FIELDS = ["title", "material", "edges", "tolerance", "name", "date"] as const;
export type TitleField = (typeof TITLE_FIELDS)[number];

/** The text being typed on the sheet. A note with the index behind the last one is a new note. */
export type TextEdit = { readonly kind: "title"; readonly field: TitleField } | { readonly kind: "note"; readonly index: number };

export type ViewKind = DrawingView["kind"];
export const VIEW_KINDS: readonly ViewKind[] = ["front", "top", "left", "right", "back", "bottom", "pictorial"];

const DRAFT_ID = "draft";

type Measured = Extract<ReturnType<typeof measuredBy>, { kind: unknown }>;

/** A dimension that is being placed: what was picked, what the engine says about it, and where the pointer wants it. */
interface Draft {
  readonly view: string;
  readonly measured: Measured;
  readonly answers: AnchorAnswers;
  readonly value: number;
  /** Of a section with a bend: the part that was picked in. */
  readonly arm?: Arm;
  readonly pointer: FlatPoint | null;
  readonly place: DrawingDimensionPlace | null;
  /** Of a chamfer: its angle, and the others it speaks for. */
  readonly chamfer?: Pick<PickedChamfer, "angle" | "more">;
  /** What else the picked line can say: its length, or the chamfer that it is. "notSquare": it is a chamfer, but one without a length and an angle. */
  readonly other?: Omit<Draft, "pointer" | "place" | "other"> | ChamferRefusal;
}

/** What a dimension that hangs on the pointer can say, with its values as they are. `chamfer` null: it cannot be said here. */
export interface DraftChoice {
  readonly value: "length" | "chamfer";
  readonly length: string;
  readonly chamfer: string | null;
}

interface Drag {
  readonly id: string;
  readonly sheet: DrawingSheet;
  /** The command of the release; null while nothing differs. */
  readonly command: { id: string; params: Record<string, unknown> } | null;
}

export interface DrawingEditOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The drawing workspace is shown. */
  on: boolean;
  drawing: DrawingController;
  /** The bodies of the model as it is shown, for the corners edges end in and for their faces. */
  bodies: readonly BodyView[];
  show: (message: StatusMessage) => void;
}

export interface DrawingEdit {
  /** Runs a command on the shown drawing and hands back the whole answer, so a field can say why it was refused. */
  readonly runCommand: (id: string, params: Record<string, unknown>) => Promise<CommandResult>;
  /** The sheet as it is shown: the calculated one, or the preview of a drag or of a dimension being placed. */
  readonly scene: SheetScene | null;
  readonly input: SheetInput | null;
  /** The drawing and its sheet can be changed now. */
  readonly ready: boolean;
  readonly selection: EditSelection | null;
  readonly select: (selection: EditSelection | null) => void;
  /** The chosen thing as the status line names it, or null. */
  readonly selectionName: string | null;
  readonly tool: EditTool | null;
  readonly toggleTool: (tool: "dim" | "sight" | "section" | "detail") => void;
  /** Sections, details and shortened views. */
  readonly section: SectionEdit;
  /** Half sections, broken-out places, views at slanted faces, several breaks and exploded views. */
  readonly views: ViewsEdit;
  /** Chosen in the list of views: the half section of the sheet, or a new one. */
  readonly halfSection: () => void;
  /** Ends every tool, whichever is on. */
  readonly endTools: () => void;
  /** Ends what is being drawn where it is; null: there is nothing to end yet. */
  readonly finish: (() => void) | null;
  /** The edges of the views while a tool picks them. */
  readonly edges: readonly PaperEdge[];
  readonly picked: ReadonlySet<string>;
  readonly pickEdge: (edge: PaperEdge) => void;
  /** The views on the sheet that take no dimensions while a tool sets one, and saying why. */
  readonly blocked: readonly string[];
  readonly explainBlocked: () => void;
  /** A dimension hangs on the pointer. */
  readonly placing: boolean;
  /** The line it was picked at is a chamfer: its length or the chamfer can be said. null: there is no choice. */
  readonly draftChoice: DraftChoice | null;
  readonly chooseDraft: (value: DraftChoice["value"]) => void;
  /** How many other chamfers of the same step are surely as large as that of a dimension. */
  readonly alikeCount: (dimension: DrawingDimension) => number;
  readonly pointDraft: (at: FlatPoint) => void;
  readonly placeDraft: (at?: FlatPoint) => void;
  readonly nudgeDraft: (key: string, far: boolean) => boolean;
  /** What the tool waits for, to be said at the top; null: no tool. */
  readonly hint: string | null;
  /** Escape or a right click: the text, the picks, the tool, the selection, in this order. False: there was nothing to cancel. */
  readonly cancel: (keepSelection?: boolean) => boolean;
  readonly dragging: boolean;
  readonly dragDimension: (id: string, delta: FlatPoint, pointer: FlatPoint) => void;
  readonly dragView: (id: string, delta: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  /** An arrow key on the chosen thing: a dimension by rows, a view by 1 mm (10 with Shift). */
  readonly nudge: (key: string, far: boolean) => boolean;
  /** The Delete key on the chosen thing. */
  readonly remove: () => boolean;
  readonly setTexts: (id: string, texts: { before?: string; after?: string; bracket?: boolean }) => void;
  readonly confirmDimension: (id: string) => void;
  readonly reattach: (id: string) => void;
  readonly viewSwitch: (id: string, change: { hidden?: boolean; shaded?: boolean; smooth?: boolean; off?: boolean }) => void;
  readonly toggleViewOfKind: (kind: ViewKind) => void;
  readonly toggleGrain: () => void;
  readonly rotateGrain: (view: string) => void;
  readonly text: TextEdit | null;
  readonly editText: (edit: TextEdit | null) => void;
  readonly addNote: () => void;
  /** What the field holds when it opens, and whether it is what the program fills in by itself. */
  readonly textValue: (edit: TextEdit) => { value: string; automatic: boolean };
  /** `null`: a title field goes back to what the program fills in. */
  readonly commitText: (edit: TextEdit, value: string | null) => void;
}

const sameSelection = (a: EditSelection, b: EditSelection): boolean => JSON.stringify(a) === JSON.stringify(b);

function draftDimension(draft: Draft, place: DrawingDimensionPlace): DrawingDimension {
  const { kind, a, b } = draft.measured;
  const { angle, more } = draft.chamfer ?? {};
  return { id: DRAFT_ID, view: draft.view, kind, a, ...(b ? { b } : {}), ...armOf(draft.arm), place, was: draft.value, ...(angle === undefined ? {} : { wasAngle: angle }), ...(more?.length ? { more: [...more] } : {}) };
}

const withDraft = (input: SheetInput, draft: Draft): SheetInput => ({ ...input, answers: { ...input.answers, anchors: new Map(input.answers.anchors).set(DRAFT_ID, draft.answers) } });

/** Where a dimension that is being placed measures in its view. */
function measuresAt(draft: Draft, input: SheetInput, scene: SheetScene): ReturnType<typeof readDimension>["geometry"] {
  const probe = draftDimension(draft, { kind: "row", side: "below", row: 0 });
  if (!draft.chamfer && !draft.arm) return readDimension(probe, looksOf(input.sheet.views, draft.view), input.answers.bodies, draft.answers).geometry;
  const frame = frameOf(input, scene, draft.view);
  return frame ? readOnSheet(withDraft(input, draft), probe, frameFor(frame, probe, input.answers)).geometry : undefined;
}

/** Of a section with a bend the part, for the draft and the command; other views have none. */
const inArm = (arm: Arm | undefined): { arm?: Arm } => (arm ? { arm } : {});
/** What a dimension keeps of it (DrawingDimension.arm): the part behind the bend. */
const armOf = (arm: Arm | undefined): Pick<DrawingDimension, "arm"> => (arm === "second" ? { arm } : {});

const chamferDraft = (view: string, { a, more, answers, value, angle }: PickedChamfer, arm: Arm | undefined): NonNullable<Exclude<Draft["other"], string>> => ({ view, measured: { kind: "chamfer", a }, answers, value, chamfer: { angle, more }, ...inArm(arm) });

export function useDrawingEdit({ t, model, doc, on, drawing: controller, bodies, show }: DrawingEditOptions): DrawingEdit {
  const { state, drawing, sheet } = controller;
  const shown = drawing !== undefined && state.drawing === drawing.id;
  const base = shown && !controller.creating ? state.scene : null;
  const input = shown ? state.input : null;
  const ready = on && drawing !== undefined && sheet !== undefined && base !== null && input !== null;
  const key = ready ? drawing.id : "";

  // Everything that is in the middle of being done belongs to one drawing and is forgotten with it.
  const [work, setWork] = useState<{
    key: string;
    selection: EditSelection | null;
    tool: EditTool | null;
    picks: readonly PaperEdge[];
    draft: Draft | null;
    drag: Drag | null;
    text: TextEdit | null;
    target: string | null;
  }>({ key: "", selection: null, tool: null, picks: [], draft: null, drag: null, text: null, target: null });
  const empty = { key, selection: null, tool: null, picks: [] as readonly PaperEdge[], draft: null, drag: null, text: null, target: null };
  const now = work.key === key && on ? work : empty;
  const patch = useCallback(
    (change: Partial<typeof work>) => setWork((before) => ({ ...(before.key === key ? before : { key, selection: null, tool: null, picks: [], draft: null, drag: null, text: null, target: null }), ...change })),
    [key],
  );

  // ---------------------------------------------------------------------------------------------- the sheet as it is shown

  const scene = useMemo((): SheetScene | null => {
    if (!base || !input) return base;
    let previewed: SheetInput | null = null;
    if (now.drag) previewed = { ...input, sheet: now.drag.sheet };
    else if (now.draft) {
      const paper = viewOnPaper(base, input, now.draft.view);
      const geometry = paper ? measuresAt(now.draft, input, base) : undefined;
      if (paper && geometry) {
        const place = now.draft.place ?? firstPlace(geometry);
        previewed = { ...withDraft(input, now.draft), sheet: { ...input.sheet, dimensions: [...input.sheet.dimensions, draftDimension(now.draft, place)] } };
      }
    }
    if (!previewed) return base;
    try {
      return buildScene(previewed);
    } catch (error) {
      // This runs outside the boundary of the sheet: a preview that cannot be built leaves the sheet as it was.
      logSheetError(error);
      return base;
    }
  }, [base, input, now.drag, now.draft]);

  /** Views that take no dimensions: nothing is picked there. */
  const without = useMemo(() => new Set(viewsWithoutDimensions(sheet?.views ?? [])), [sheet]);
  const blocked = useMemo(() => (now.tool === "dim" || now.tool === "reattach" ? [...without] : []), [now.tool, without]);
  const explainBlocked = useCallback(() => show({ text: t("main.drawingEdit.refused.pictorial"), tone: "warning" }), [show, t]);

  // A line of a cut takes a dimension only where its face lies exactly there. The model is asked for those faces as soon as a tool wants to measure.
  const [cut, setCut] = useState<{ of: SheetScene; shapes: CutShapes } | null>(null);
  const { drawings: service } = model;
  const measuring = now.tool === "dim" || now.tool === "reattach";
  useEffect(() => {
    if (!measuring || !base || !input || !service || !drawing || !sheet || cut?.of === base) return;
    const faces = cutFaces(edgesOfScene(base), input.answers.bodies);
    if (faces.length === 0) return;
    let current = true;
    service.measureAnchors(targetOfSheet(drawing, input.sheet), faces.map((f) => f.anchor), leftOutRefs(sheet)).then(
      ({ results }) => {
        if (current) setCut({ of: base, shapes: new Map(faces.flatMap(({ key: face }, i) => (results[i]?.state === "ok" ? [[face, results[i].shape] as const] : []))) });
      },
      // Without an answer the other lines can be measured all the same.
      (error: unknown) => console.warn("The cut faces could not be measured.", error),
    );
    return () => {
      current = false;
    };
  }, [measuring, base, input, service, drawing, sheet, cut]);
  const measurable = useMemo(() => {
    if (!measuring || !base || !input) return [];
    const all = edgesOfScene(base), found = measurableEdges(all, cut?.of === base ? cut.shapes : new Map(), (view, edge) => looksOfArm(input, view, armOfEdge(input, base, edge)), (view, edge) => paperOfArm(base, input, view, armOfEdge(input, base, edge)));
    if (!service) return found;
    // A round chamfer that is cut has no distance and no diameter, but it is a chamfer all the same.
    const keys = new Set(found.map((e) => e.key));
    return [...found, ...all.filter((e) => e.cut && !keys.has(e.key) && isMeasured(chamferAt(e, input, base, service)))];
  }, [measuring, base, input, cut, service]);
  // A thing that is gone (undone, taken off) is not chosen any more.
  const selection = useMemo((): EditSelection | null => {
    const s = now.selection;
    if (!s || !sheet) return null;
    if (s.kind === "dimension") return sheet.dimensions.some((d) => d.id === s.id && !sheet.views.find((v) => v.id === d.view)?.off) ? s : null;
    const view = sheet.views.find((v) => v.id === ("id" in s ? s.id : s.view));
    if (!view || view.off) return null;
    if (s.kind === "cutLine") return view.cut ? { ...s, piece: Math.min(s.piece, view.cut.legs.length - (view.cut.bend ? 0 : 1)) } : null;
    if (s.kind === "detailCircle") return view.circle ? s : null;
    if (s.kind === "brokenOut") return view.brokenOut?.[s.index] ? s : null;
    if (s.kind === "grain") return view.grain ? s : null;
    if (s.kind === "sight") return view.sight.length > 0 ? s : null;
    return s;
  }, [now.selection, sheet]);

  // ---------------------------------------------------------------------------------------------- commands

  const words = useCallback(
    (error: CommandError): string => {
      const text = commandErrorWords(t, error);
      if (text !== null) return text;
      console.warn(error.message);
      return t("main.drawingWorkspace.tree.failed");
    },
    [t],
  );
  const run = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
      if (!drawing) return null;
      const answer: CommandResult = await model.commands.run(id, { id: drawing.id, ...params }, { source: "ui" });
      if (answer.ok) return (answer.result ?? {}) as Record<string, unknown>;
      show({ text: words(answer.error), tone: "warning" });
      return null;
    },
    [model, drawing, show, words],
  );

  const runCommand = useCallback((id: string, params: Record<string, unknown>) => model.commands.run(id, { ...params, id: drawing?.id ?? "" }, { source: "ui" }), [model, drawing]);
  const choose = useCallback((next: EditSelection | null) => patch({ selection: next, text: null }), [patch]);
  const section = useSection({ t, model, on: ready, controller, base, input, run, show, select: choose });
  const views = useViews({ t, model, on: ready, controller, base, input, bodies, run, show, select: choose });

  // ---------------------------------------------------------------------------------------------- picking edges

  const edges = useMemo(() => {
    if (base && views.edges) return sortedEdges(views.edges);
    if (!base || !now.tool) return [];
    // A sign for a visible edge belongs to an edge of the part, never to a line of a cut.
    return sortedEdges(now.tool === "sight" ? edgesOfScene(base).filter((e) => !e.outline && !e.cut) : measurable.filter((e) => !blocked.includes(e.view)));
  }, [base, now.tool, measurable, blocked, views.edges]);
  /** `arm`: of a section with a bend only the lines of that part count, seen as it is. */
  const context = useCallback(
    (arm?: Arm): PickContext | null => {
      if (!base || !input) return null;
      const all = measuring ? measurable : edgesOfScene(base);
      return {
        views: input.sheet.views,
        shown: input.answers.bodies,
        bodies,
        edges: arm ? all.filter((e) => (armOfEdge(input, base, e) ?? arm) === arm) : all,
        paper: (view) => paperOfArm(base, input, view, arm),
      };
    },
    [base, input, bodies, measuring, measurable],
  );

  /** Which measurement is being asked for; an answer to an older one is dropped. */
  const asked = useRef(0);

  /** Two picks with what is known of them: the side of a picked outline follows the axis of its face. */
  const sided = useCallback(
    (view: string, measured: Measured, picks: readonly PaperEdge[], results: readonly DrawingAnchorResult[]): Measured => {
      const arm = base && input && picks[0] ? armOfEdge(input, base, picks[0]) : undefined;
      const paper = base && input ? paperOfArm(base, input, view, arm) : null;
      if (!paper || !input || picks.length < 2 || !measured.b) return measured;
      const looks = looksOfArm(input, view, arm);
      const side = (anchor: DrawingAnchor, i: number) => sidedAnchor(anchor, picks[i]!, results[i]?.state === "ok" ? results[i].shape : undefined, looks, paper);
      return { ...measured, a: side(measured.a, 0), b: side(measured.b, 1) };
    },
    [base, input],
  );

  /** What was picked, hung on the pointer; `other`: what the line can say as well. */
  const draftOf = useCallback(
    (own: NonNullable<Exclude<Draft["other"], string>>, pointer: FlatPoint | null, other?: Draft["other"]): Draft | null => {
      const paper = base && input ? paperOfArm(base, input, own.view, own.arm) : null;
      const draft: Draft = { ...own, pointer, place: null, ...(other ? { other } : {}) }, geometry = base && input ? measuresAt(draft, input, base) : undefined;
      return paper && geometry ? { ...draft, place: pointer ? placeAt(geometry, paper, pointer) : null } : null;
    },
    [base, input],
  );

  const measure = useCallback(
    async (view: string, first: Measured, picks: readonly PaperEdge[], pointer: FlatPoint | null, chamfer?: PickedChamfer | ChamferRefusal | null) => {
      const service = model.drawings;
      if (!service || !drawing || !sheet || !base || !input) return;
      const turn = ++asked.current;
      try {
        const anchors = [first.a, ...(first.b ? [first.b] : [])];
        const { results } = await service.measureAnchors(targetOfSheet(drawing, input.sheet), anchors, leftOutRefs(sheet));
        if (turn !== asked.current) return;
        const measured = sided(view, first, picks, results);
        const arm = picks[0] ? armOfEdge(input, base, picks[0]) : undefined;
        const answers = service.withSpot({ view, ...measured, ...armOf(arm) }, input, { a: results[0]!, ...(results[1] ? { b: results[1] } : {}) });
        const probe: DrawingDimension = { id: DRAFT_ID, view, kind: measured.kind, a: measured.a, ...(measured.b ? { b: measured.b } : {}), ...armOf(arm), place: { kind: "row", side: "below", row: 0 }, was: 0 };
        // Behind a bend the view is seen another way, and a dimension that would reach over it is refused like one of the finished sheet.
        const frame = arm ? frameOf(input, base, view) : null;
        const reading = frame ? readOnSheet({ ...input, answers: { ...input.answers, anchors: new Map(input.answers.anchors).set(DRAFT_ID, answers) } }, probe, frameFor(frame, probe, input.answers)) : readDimension(probe, looksOf(input.sheet.views, view), input.answers.bodies, answers);
        const paper = paperOfArm(base, input, view, arm);
        if (!reading.geometry || !paper) {
          show({ text: t(reading.overBend ? "main.drawing.refused.overBend" : "main.drawing.refused.noSize"), tone: "warning" });
          return patch({ picks: picks.slice(0, -1), draft: null });
        }
        patch({ picks, draft: { view, measured, answers, value: reading.value, ...inArm(arm), pointer, place: pointer ? placeAt(reading.geometry, paper, pointer) : null, ...(chamfer ? { other: isMeasured(chamfer) ? chamferDraft(view, chamfer, arm) : chamfer } : {}) } });
      } catch (error) {
        if (turn !== asked.current) return;
        console.warn(error);
        show({ text: t("main.drawing.refused.noModel"), tone: "warning" });
        patch({ picks: [], draft: null });
      }
    },
    [model, drawing, sheet, base, input, show, t, patch, sided],
  );

  const reattachTo = useCallback(
    async (dimension: string, first: Measured, view: string, picks: readonly PaperEdge[]) => {
      let measured = first;
      if (picks.length === 2 && picks.some((p) => p.outline) && model.drawings && drawing && sheet && first.b) {
        try {
          measured = sided(view, first, picks, (await model.drawings.measureAnchors(targetOfSheet(drawing, input?.sheet ?? sheet), [first.a, first.b], leftOutRefs(sheet))).results);
        } catch (error) {
          console.warn(error);
          show({ text: t("main.drawing.refused.noModel"), tone: "warning" });
          return patch({ picks: [] });
        }
      }
      const result = await run("drawing.dimension.reattach", { dimension, a: measured.a, ...(measured.b ? { b: measured.b } : {}) });
      if (result) patch({ tool: null, picks: [], draft: null, target: null, selection: { kind: "dimension", id: dimension } });
      else patch({ picks: [] });
    },
    [model, drawing, sheet, input, run, patch, sided, show, t],
  );

  const toggleSight = useCallback(
    (edge: PaperEdge) => {
      const at = context();
      const view = sheet?.views.find((v) => v.id === edge.view);
      const entry = at?.shown[edge.entry];
      if (!view || !entry || edge.outline) return;
      const same = (line: DrawingView["sight"][number]) => line.edge === edge.name && line.at.body === entry.body && (line.at.path ?? []).join("/") === entry.path.join("/");
      const sight = view.sight.some(same)
        ? view.sight.filter((line) => !same(line))
        : [...view.sight, { kind: "edge" as const, at: { body: entry.body, ...(entry.path.length > 0 ? { path: [...entry.path] } : {}) }, edge: edge.name }];
      void run("drawing.setSight", { view: view.id, sight });
    },
    [context, sheet, run],
  );

  const pickEdge = useCallback(
    (edge: PaperEdge) => {
      if (views.edges) return views.pickEdge(edge);
      if (now.tool === "sight") return toggleSight(edge);
      const arm = base && input ? armOfEdge(input, base, edge) : undefined;
      const at = context(arm);
      if (!at || !sheet) return;
      asked.current++;
      let picks = now.picks.some((p) => p.key === edge.key) ? now.picks.filter((p) => p.key !== edge.key) : [...now.picks, edge];
      // A dimension belongs to one view; a pick in another view starts again, and so does a third one.
      if (picks.length > 1 && (picks.some((p) => p.view !== edge.view) || picks.length > 2)) picks = [edge];
      if (picks.length === 0) return patch({ picks, draft: null });
      // Two lines from the two parts of a section with a bend: the picture does not show their distance on the part.
      if (arm && base && input && picks.some((p) => armOfEdge(input, base, p) !== arm)) return show({ text: t("main.drawing.refused.overBend"), tone: "warning" });
      const old = now.tool === "reattach" ? sheet.dimensions.find((d) => d.id === now.target) : undefined;
      const chamfer = picks.length === 1 && base && input && model.drawings && (now.tool === "dim" || old?.kind === "chamfer") ? chamferAt(edge, input, base, model.drawings) : null;
      const notHere = (why: ChamferRefusal) => show({ text: t(why === "notSquare" ? "main.drawing.refused.chamferNotSquare" : "main.drawing.refused.chamferNotInView"), tone: "warning" });
      if (old?.kind === "chamfer") {
        if (!isMeasured(chamfer)) return notHere(chamfer ?? "notInView");
        patch({ picks });
        return void reattachTo(old.id, { kind: "chamfer", a: chamfer.a }, edge.view, picks);
      }
      const measured = measuredBy(picks, at);
      // An outline or a line of a cut that is a chamfer has no size of its own that could be said instead.
      if (isMeasured(chamfer) && (edge.outline || "refused" in measured || "needs" in measured)) return patch({ picks, draft: draftOf(chamferDraft(edge.view, chamfer, arm), now.draft?.pointer ?? null) });
      if (typeof chamfer === "string" && (edge.outline || "refused" in measured)) return notHere(chamfer);
      if ("refused" in measured) {
        show({ text: t(measured.refused === "noCorners" ? "main.drawingEdit.refused.noCorners" : "main.drawing.refused.noSize"), tone: "warning" });
        return patch({ picks: now.picks, draft: now.draft });
      }
      if ("needs" in measured) return patch({ picks, draft: null });
      if (now.tool === "reattach" && now.target) {
        const next = reattachedBy(old, picks.length, measured, !!input && keepsOrigin(old, input.answers));
        if (!next) return patch({ picks, draft: null });
        patch({ picks });
        return void reattachTo(now.target, next, edge.view, picks);
      }
      patch({ picks, draft: null });
      void measure(edge.view, measured, picks, now.draft?.pointer ?? null, chamfer);
    },
    [views, now.tool, now.picks, now.draft, now.target, context, sheet, toggleSight, measure, draftOf, reattachTo, patch, show, t, base, input, model],
  );

  const draftGeometry = useCallback(() => {
    if (!now.draft || !base || !input) return null;
    const paper = paperOfArm(base, input, now.draft.view, now.draft.arm);
    const geometry = measuresAt(now.draft, input, base);
    return paper && geometry ? { paper, geometry } : null;
  }, [now.draft, base, input]);

  const pointDraft = useCallback(
    (pointer: FlatPoint) => {
      const at = draftGeometry();
      if (at && now.draft) patch({ draft: { ...now.draft, pointer, place: placeAt(at.geometry, at.paper, pointer) } });
    },
    [draftGeometry, now.draft, patch],
  );

  const placeDraft = useCallback(
    (pointer?: FlatPoint) => {
      const at = draftGeometry();
      const draft = now.draft;
      if (!at || !draft) return;
      // It stays exactly where it was clicked.
      const place = pointer ? placeAt(at.geometry, at.paper, pointer) : (draft.place ?? firstPlace(at.geometry));
      const { kind, a, b } = draft.measured;
      asked.current++;
      const arm = inArm(draft.arm);
      const added =
        kind === "angle" && place.kind === "arc"
          ? run("drawing.dimension.angle", { view: draft.view, a, b, radius: place.radius, sector: place.sector, ...arm })
          : kind === "chamfer" && place.kind === "leader" && a.kind === "face"
            ? run("drawing.dimension.addChamfer", { view: draft.view, at: a.at, face: a.face, to: place.to, ...arm })
            : run("drawing.dimension.add", { view: draft.view, kind, a, ...(b ? { b } : {}), place, ...arm });
      void added.then((result) => {
        const made = result?.["dimension"] as DrawingDimension | undefined;
        if (made) patch({ picks: [], draft: null, selection: { kind: "dimension", id: made.id } });
      });
    },
    [draftGeometry, now.draft, run, patch],
  );

  const draftChoice = useMemo((): DraftChoice | null => {
    const draft = now.draft, other = draft?.other;
    if (!draft || !other || !input) return null;
    const { number } = input.words, say = ({ value, chamfer }: Pick<Draft, "value" | "chamfer">): string => (chamfer ? chamferText({ length: value, angle: chamfer.angle }, number) : dimensionText({ kind: "distance" }, value, number));
    if (typeof other === "string") return { value: "length", length: say(draft), chamfer: null };
    return draft.chamfer ? { value: "chamfer", length: say(other), chamfer: say(draft) } : { value: "length", length: say(draft), chamfer: say(other) };
  }, [now.draft, input]);
  const chooseDraft = useCallback(
    (value: DraftChoice["value"]) => {
      const draft = now.draft, other = draft?.other;
      if (!draft || !other || typeof other === "string" || (value === "chamfer") === (draft.chamfer !== undefined)) return;
      const { pointer, place: _place, other: _other, ...own } = draft;
      const next = draftOf(other, pointer, own);
      if (next) patch({ draft: next });
    },
    [now.draft, draftOf, patch],
  );

  const nudgeDraft = useCallback(
    (pressed: string, far: boolean): boolean => {
      const at = draftGeometry();
      const draft = now.draft;
      if (!at || !draft) return false;
      const current = draftDimension(draft, draft.place ?? firstPlace(at.geometry));
      const next = keyedPlace(current, at.geometry, at.paper, pressed, far);
      if (!next) return false;
      if (next.place) patch({ draft: { ...draft, pointer: null, place: next.place } });
      return true;
    },
    [draftGeometry, now.draft, patch],
  );

  // ---------------------------------------------------------------------------------------------- dragging

  const dimensionOnPaper = useCallback(
    (id: string): { dimension: DrawingDimension; paper: PaperView; geometry: ReturnType<typeof readDimension>["geometry"] } | null => {
      const dimension = sheet?.dimensions.find((d) => d.id === id);
      if (!dimension || !base || !input) return null;
      const paper = viewOnPaper(base, input, dimension.view) ?? boxAsPaper(base, dimension.view);
      if (!paper) return null;
      const whole = frameOf(input, base, dimension.view), bent = whole?.view.cut?.bend !== undefined;
      // Of a section with a bend each part lies in its own place.
      const frame = whole && (bent || dimension.kind === "chamfer") ? frameFor(whole, dimension, input.answers) : null;
      const reading = frame ? readOnSheet(input, dimension, frame) : readDimension(dimension, looksOf(input.sheet.views, dimension.view), input.answers.bodies, input.answers.anchors.get(id));
      return { dimension, paper: bent && frame ? frame.papers.model : paper, geometry: reading.geometry };
    },
    [sheet, base, input],
  );

  const dragDimension = useCallback(
    (id: string, delta: FlatPoint, pointer: FlatPoint) => {
      const at = dimensionOnPaper(id);
      if (!at || !sheet) return;
      const { dimension, paper, geometry } = at;
      const move: { place?: DrawingDimensionPlace; textAt?: "a" | "b" } = {};
      if (dimension.place.kind === "leader") {
        const { to } = dimension.place, from = geometry?.kind === "spot" && geometry.other ? touchPoint(paper, geometry, to) : null;
        // The text stays at the pointer when its line changes over to the other side.
        move.place = from ? placeAt(geometry!, paper, { x: from.x + to.x + delta.x, y: from.y + to.y + delta.y }) : { kind: "leader", to: { x: round1(to.x + delta.x), y: round1(to.y + delta.y) } };
      } else if (isLinearPlace(dimension.place)) {
        const horizontal = isHorizontal(dimension, geometry);
        move.place = draggedLine(dimension, dimension.place, { view: paper, geometry, delta, others: linesBeside(sheet, dimension, horizontal) });
        // A text that stands outside its arrows goes to the end the pointer is nearer to.
        const box = base?.dimensions.get(id)?.box;
        if (box && geometry?.kind === "linear" && outside(geometry, paper, box, horizontal)) {
          const end = textEndFor(geometry, paper, pointer);
          if (end && end !== (dimension.textAt ?? "b")) move.textAt = end;
        }
      }
      const same = JSON.stringify(move.place) === JSON.stringify(dimension.place) && move.textAt === undefined;
      const next: DrawingDimension = { ...dimension, ...move };
      patch({
        drag: { id, sheet: { ...sheet, dimensions: sheet.dimensions.map((d) => (d.id === id ? next : d)) }, command: same ? null : { id: "drawing.dimension.move", params: { dimension: id, ...move } } },
        selection: { kind: "dimension", id },
      });
    },
    [dimensionOnPaper, sheet, base, patch],
  );

  const dragView = useCallback(
    (id: string, delta: FlatPoint) => {
      if (!sheet || !base) return;
      const move = movedView(sheet, base, projectionOf(doc.settings), id, delta);
      if (!move) return;
      patch({ drag: { id, sheet: sheetWithViewMoved(sheet, move), command: { id: "drawing.view.move", params: { ...move } } }, selection: { kind: "view", id } });
    },
    [sheet, base, doc.settings, patch],
  );

  const endDrag = useCallback(() => {
    const drag = now.drag;
    if (!drag) return;
    if (!drag.command) return patch({ drag: null });
    void run(drag.command.id, drag.command.params).then(() => patch({ drag: null }));
  }, [now.drag, run, patch]);

  // ---------------------------------------------------------------------------------------------- the chosen thing

  const viewSwitch = useCallback(
    (id: string, change: { hidden?: boolean; shaded?: boolean; smooth?: boolean; off?: boolean }) => void run("drawing.view.set", { view: id, ...change }),
    [run],
  );

  const nudge = useCallback(
    (pressed: string, far: boolean): boolean => {
      const way = arrowWay(pressed);
      if (!way || !selection || !sheet || !base) return false;
      if (selection.kind === "cutLine" || selection.kind === "detailCircle") return section.nudge(selection, pressed, far);
      if (selection.kind === "brokenOut") return views.nudgeOutline(selection.view, selection.index, pressed, far);
      if (selection.kind === "dimension") {
        const at = dimensionOnPaper(selection.id);
        const next = at && keyedPlace(at.dimension, at.geometry, at.paper, pressed, far);
        if (next) void run("drawing.dimension.move", { dimension: selection.id, ...next });
        return true;
      }
      if (selection.kind !== "view") return false;
      const by = far ? 10 : 1;
      const move = movedView(sheet, base, projectionOf(doc.settings), selection.id, { x: way.x * by, y: way.y * by });
      if (move) void run("drawing.view.move", { ...move });
      return true;
    },
    [selection, sheet, base, doc.settings, dimensionOnPaper, run, section, views],
  );

  const removeGrain = useCallback((view: string) => void run("drawing.setGrain", { view, grain: null }), [run]);

  const remove = useCallback((): boolean => {
    // A cut face is not a thing of its own: it goes with its section.
    if (!selection || selection.kind === "hatch") return false;
    if (selection.kind === "dimension") void run("drawing.dimension.delete", { dimension: selection.id });
    else if (selection.kind === "view" || selection.kind === "cutLine" || selection.kind === "detailCircle") {
      const view = sheet?.views.find((v) => v.id === selection.id);
      void run("drawing.view.remove", { view: selection.id }).then((result) => {
        if (result && view) show({ text: t("main.drawingWorkspace.tree.deleted", { name: viewTitle(t, view) }), tone: "info" });
      });
    }
    else if (selection.kind === "brokenOut") void run("drawing.view.removeBrokenOut", { view: selection.view, index: selection.index });
    else if (selection.kind === "grain") removeGrain(selection.view);
    else {
      const edge = base && edgesOfScene(base).find((e) => e.view === selection.view && e.entry === selection.entry && e.name === selection.name && !e.outline && !e.cut);
      const entry = input?.answers.bodies[selection.entry];
      const view = sheet?.views.find((v) => v.id === selection.view);
      if (view && entry) {
        const sight = view.sight.filter((line) => !(line.edge === (edge?.name ?? selection.name) && line.at.body === entry.body && (line.at.path ?? []).join("/") === entry.path.join("/")));
        void run("drawing.setSight", { view: view.id, sight });
      }
    }
    patch({ selection: null });
    return true;
  }, [selection, run, removeGrain, base, input, sheet, patch, show, t]);

  const toggleViewOfKind = useCallback(
    (kind: ViewKind) => {
      if (!sheet) return;
      const there = sheet.views.filter((v) => v.kind === kind && !v.explode);
      const visible = there.find((v) => !v.off);
      if (visible) return viewSwitch(visible.id, { off: true });
      if (there[0]) return viewSwitch(there[0].id, { off: false });
      void run("drawing.view.add", { sheet: sheet.id, kind });
    },
    [sheet, viewSwitch, run],
  );

  const toggleGrain = useCallback(() => {
    if (!sheet || !base) return;
    const marked = sheet.views.find((v) => v.grain && !v.off);
    if (marked) return removeGrain(marked.id);
    const view = sheet.views.find((v) => v.kind === "top" && !v.off) ?? sheet.views.find((v) => v.kind !== "pictorial" && !v.off);
    const box = view && base.views.get(view.id);
    if (!view || !box) return show({ text: t("main.drawingEdit.grain.noView"), tone: "warning" });
    void run("drawing.setGrain", { view: view.id, grain: box.width >= box.height ? "horizontal" : "vertical" });
  }, [sheet, base, removeGrain, run, show, t]);

  const rotateGrain = useCallback(
    (id: string) => {
      const view = sheet?.views.find((v) => v.id === id);
      if (view?.grain) void run("drawing.setGrain", { view: id, grain: view.grain === "horizontal" ? "vertical" : "horizontal" });
    },
    [sheet, run],
  );

  // ---------------------------------------------------------------------------------------------- texts typed on the sheet

  const textValue = useCallback(
    (edit: TextEdit): { value: string; automatic: boolean } => {
      if (!sheet || !input || !base) return { value: "", automatic: false };
      if (edit.kind === "note") return { value: sheet.notes[edit.index] ?? "", automatic: false };
      const stored = sheet.title[edit.field];
      if (stored !== undefined) return { value: stored, automatic: false };
      if (edit.field === "title") return { value: input.defaults.title, automatic: true };
      if (edit.field === "material") return { value: input.defaults.material, automatic: true };
      // What else the program writes there stands in the field itself: the second text behind its caption.
      const texts = base.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "title" && m.owner.id === edit.field ? [m.text] : []));
      return { value: texts[1] ?? "", automatic: true };
    },
    [sheet, input, base],
  );

  const commitText = useCallback(
    (edit: TextEdit, value: string | null) => {
      patch({ text: null });
      if (!sheet) return;
      if (edit.kind === "note") {
        const typed = (value ?? "").trim();
        const notes = [...sheet.notes];
        if (edit.index >= notes.length) {
          if (typed === "") return;
          notes.push(typed);
        } else if (typed === "") notes.splice(edit.index, 1);
        else if (typed === notes[edit.index]) return;
        else notes[edit.index] = typed;
        return void run("drawing.setTitle", { sheet: sheet.id, notes });
      }
      // What the program filled in stays filled in by the program while it is not changed.
      if (value === null ? sheet.title[edit.field] === undefined : value === textValue(edit).value) return;
      void run("drawing.setTitle", { sheet: sheet.id, [edit.field]: value });
    },
    [sheet, run, textValue, patch],
  );

  // ---------------------------------------------------------------------------------------------- tools and cancelling

  const cancel = useCallback(
    (keepSelection?: boolean): boolean => {
      asked.current++;
      if (views.cancel(keepSelection) || section.cancel(keepSelection)) return true;
      if (now.drag) patch({ drag: null });
      else if (now.text) patch({ text: null });
      else if (now.picks.length > 0 || now.draft) patch({ picks: [], draft: null });
      // A right click leaves the tool and the selection as they are.
      else if (keepSelection) return false;
      else if (now.tool) patch({ tool: null, target: null });
      else if (now.selection) patch({ selection: null });
      else return false;
      return true;
    },
    [now.drag, now.text, now.picks, now.draft, now.tool, now.selection, patch, section, views],
  );

  const toggleTool = useCallback(
    (tool: "dim" | "sight" | "section" | "detail") => {
      asked.current++;
      controller.closeMenu();
      views.stop();
      if (tool === "section" || tool === "detail") {
        patch({ tool: null, picks: [], draft: null, drag: null, text: null, selection: null, target: null });
        return section.toggle(tool);
      }
      section.stop();
      // Chosen a pictorial view and then "Maß": say at once why nothing can be picked there.
      if (tool === "dim" && now.tool !== tool && now.selection?.kind === "view" && without.has(now.selection.id)) explainBlocked();
      patch({ tool: now.tool === tool ? null : tool, picks: [], draft: null, drag: null, text: null, selection: null, target: null });
    },
    [controller, now.tool, now.selection, without, explainBlocked, patch, section, views],
  );

  /** Everything that was begun ends when a view tool starts. */
  const forView = (run: () => void) => {
    asked.current++;
    section.stop();
    patch({ tool: null, picks: [], draft: null, drag: null, text: null, target: null });
    run();
  };
  const halfSection = () => {
    const straight = (sheet?.views ?? []).filter((v) => v.kind === "section" && !v.off && v.cut?.legs.length === 1);
    const chosen = selection && "id" in selection ? straight.find((v) => v.id === selection.id) : undefined;
    const there = chosen ?? straight.find((v) => !v.cut?.half) ?? straight[0];
    const open = (id: string) => {
      choose({ kind: "view", id });
      if (!sheet?.views.find((v) => v.id === id)?.cut?.half) views.half(id, true);
    };
    if (there) return forView(() => open(there.id));
    forView(() => {
      views.stop();
      choose(null);
      section.toggle(
        "section",
        (id) => {
          choose({ kind: "view", id });
          show({ text: t("main.drawingEdit.section.placed.section"), tone: "info" });
        },
        true,
      );
    });
  };

  const selectionName = useMemo((): string | null => {
    if (now.text) return now.text.kind === "note" ? t("main.drawingEdit.name.note") : t(`main.drawingEdit.field.${now.text.field}`);
    if (!selection || !sheet) return null;
    if (selection.kind === "dimension") {
      const value = base?.dimensions.get(selection.id)?.text;
      return value ? t("main.drawingEdit.name.dimension", { value }) : null;
    }
    if (selection.kind === "view" || selection.kind === "cutLine" || selection.kind === "detailCircle") {
      const view = sheet.views.find((v) => v.id === selection.id);
      return view ? viewTitle(t, view, base) : null;
    }
    if (selection.kind === "brokenOut") return t("main.drawingEdit.views.brokenOut", { view: ((v) => (v ? viewTitle(t, v) : ""))(sheet.views.find((v) => v.id === selection.view)) });
    if (selection.kind === "hatch") return input?.answers.bodies[selection.entry]?.name ?? null;
    return t(selection.kind === "sight" ? "main.drawing.sheet.sightEdge" : "main.drawing.sheet.grain");
  }, [now.text, selection, sheet, base, input, t]);

  const hint = useMemo((): string | null => {
    if (now.tool === "sight") return t("main.drawingEdit.hint.sight");
    if (now.tool === "reattach") {
      const old = sheet?.dimensions.find((d) => d.id === now.target);
      if (old?.b !== undefined && old.a.kind !== "vertex" && !(input && keepsOrigin(old, input.answers))) return t(now.picks.length === 0 ? "main.drawingEdit.hint.reattachFirst" : "main.drawingEdit.hint.second");
      return t(now.picks.length === 0 ? "main.drawingEdit.hint.reattachOne" : "main.drawingEdit.hint.second");
    }
    if (now.tool !== "dim") return null;
    if (now.draft) return t(now.picks.length < 2 ? "main.drawingEdit.hint.placeOrSecond" : "main.drawingEdit.hint.place");
    return t(now.picks.length === 0 ? "main.drawingWorkspace.small.dimHint" : "main.drawingEdit.hint.second");
  }, [now.tool, now.draft, now.picks, now.target, sheet, input, t]);

  const picked = useMemo(() => {
    const keys = new Set(now.picks.map((p) => p.key));
    if (now.tool === "sight" && sheet && input) {
      for (const edge of edges) {
        const view = sheet.views.find((v) => v.id === edge.view);
        const entry = input.answers.bodies[edge.entry];
        if (!edge.outline && entry && view?.sight.some((line) => line.edge === edge.name && line.at.body === entry.body && (line.at.path ?? []).join("/") === entry.path.join("/"))) keys.add(edge.key);
      }
    }
    return keys;
  }, [now.picks, now.tool, sheet, input, edges]);

  return {
    scene: section.scene ?? views.scene ?? scene,
    section,
    views: {
      ...views,
      start: (tool, view) => forView(() => {
        choose(null);
        views.start(tool, view);
      }),
      pickDepth: (view, index) => forView(() => views.pickDepth(view, index)),
      redraw: (view, index) => forView(() => views.redraw(view, index)),
      pickAxis: (id) => forView(() => views.pickAxis(id)),
    },
    halfSection,
    endTools: () => forView(views.stop),
    finish: section.canFinish ? section.finish : views.canFinish ? views.finish : null,
    input,
    ready,
    selection,
    select: (next) => {
      if (next && selection && sameSelection(next, selection)) return patch({ text: null });
      patch({ selection: next, text: null });
    },
    selectionName,
    tool: section.tool ?? views.tool ?? now.tool,
    toggleTool,
    edges,
    picked,
    pickEdge,
    blocked,
    explainBlocked,
    placing: now.draft !== null,
    draftChoice,
    chooseDraft,
    alikeCount: (d) => (d.kind === "chamfer" && d.a.kind === "face" ? (model.drawings?.alikeChamfers(d.a.at.body, d.a.face).length ?? 0) : 0),
    pointDraft,
    placeDraft,
    nudgeDraft,
    hint: section.hint ?? views.hint ?? hint,
    cancel,
    dragging: now.drag !== null || section.dragging || views.dragging,
    dragDimension,
    dragView,
    endDrag,
    abortDrag: () => patch({ drag: null }),
    nudge,
    remove,
    runCommand,
    setTexts: (id, texts) => void run("drawing.dimension.set", { dimension: id, ...texts }),
    confirmDimension: (id) => void run("drawing.dimension.confirm", { dimension: id }),
    reattach: (id) => {
      if (without.has(sheet?.dimensions.find((d) => d.id === id)?.view ?? "")) return explainBlocked();
      asked.current++;
      section.stop();
      views.stop();
      patch({ tool: "reattach", target: id, picks: [], draft: null, text: null });
    },
    viewSwitch,
    toggleViewOfKind,
    toggleGrain,
    rotateGrain,
    text: now.text,
    editText: (text) => {
      if (text) {
        section.stop();
        views.stop();
      }
      patch({ text, ...(text ? { selection: null, tool: null, picks: [], draft: null } : {}) });
    },
    addNote: () => {
      section.stop();
      views.stop();
      if (sheet) patch({ text: { kind: "note", index: sheet.notes.length }, selection: null, tool: null, picks: [], draft: null });
    },
    textValue,
    commitText,
  };
}

const isMeasured = (chamfer: PickedChamfer | ChamferRefusal | null): chamfer is PickedChamfer => chamfer !== null && typeof chamfer !== "string";

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** A view without lines (not calculated) has its box all the same, for the dimensions it keeps. */
function boxAsPaper(scene: SheetScene, view: string): PaperView | null {
  const box = scene.views.get(view);
  return box ? paperView({ minU: 0, minV: 0, maxU: box.width, maxV: box.height }, box.x, box.y, 1) : null;
}

/** Whether the number of a dimension stands beyond its arrows, because it does not fit between them. */
function outside(geometry: Extract<NonNullable<ReturnType<typeof readDimension>["geometry"]>, { kind: "linear" }>, view: PaperView, box: { x: number; y: number; width: number; height: number }, horizontal: boolean): boolean {
  const a = view.at(geometry.a.u, geometry.a.v), b = view.at(geometry.b.u, geometry.b.v);
  const at = horizontal ? box.x + box.width / 2 : box.y + box.height / 2;
  const ends = horizontal ? [a.x, b.x] : [a.y, b.y];
  return at < Math.min(...ends) || at > Math.max(...ends);
}

/** View by view, from the top of the sheet down and from left to right: the order the keyboard walks the edges in. */
function sortedEdges(edges: readonly PaperEdge[]): PaperEdge[] {
  return edges
    .map((edge) => ({ edge, at: edgeMiddle(edge) }))
    .sort((a, b) => a.edge.view.localeCompare(b.edge.view) || a.at.y - b.at.y || a.at.x - b.at.x)
    .map((e) => e.edge);
}

// An open sketch on a sheet of a drawing. It is edited by the sketch editor of the timeline, which knows sketches as steps of a document: so the editor gets a document of its
// own that lives in memory only and holds nothing but this sketch. Every finished change is written into the drawing at once, which keeps the drawing right to save at any
// time, and all of them together are one undo step of it.
//
// The step stays open as an undo group of the document for as long as the sketch is (DocumentStore.grouping). Undo and redo inside the sketch are those of its own document
// and reach back to its opening. An undo, a redo or a load of the document itself ends the group; the sketch is lost then: it writes nothing any more and has to be let go.
import { ROOT_COMPONENT } from "../document/components.ts";
import { createEmptyDocument } from "../document/create.ts";
import { projectedOfRefs, sheetSketchProblems, storedSketch } from "../document/drawing-sketch.ts";
import { drawingReferenceCount, referenceCount } from "../document/drawings.ts";
import { numberDimensions } from "../document/parameter-names.ts";
import { DocumentStore, type UndoGroup } from "../document/store.ts";
import type { DrawingSheet, DrawingSheetSketch, DrawingSketchRef, HalfCubeDocument, SketchData } from "../document/types.ts";
import {
  MAX_DRAWING_ANCHORS,
  MAX_DRAWING_PAPER_MM,
  MAX_DRAWING_REFERENCES,
  MAX_DRAWING_SKETCH_CONSTRAINTS,
  MAX_DRAWING_SKETCH_GEOMETRY,
  MAX_MODEL_EXTENT_MM,
  type Problem,
  type SketchSolveResult,
} from "../engine/generated/protocol.ts";
import type { SketchAnswer } from "../drawing/types.ts";
import { sketchFeature } from "./doc-edit.ts";
import type { SketchEditor } from "./editors.ts";
import type { EngineLink } from "./engine-link.ts";
import { SketchEditorImpl } from "./sketch-editor.ts";
import { SketchHistory } from "./sketch-history.ts";
import { applySolved } from "./sketch-view.ts";

export interface SheetSketchPlace {
  drawing: string;
  sheet: string;
  /** Of a sketch that is there. Absent: a new one, which is in the drawing from its first change on. */
  id?: string;
  /** Of a new one that lies on a view: which. Absent: it lies on the paper. */
  view?: string;
}

export interface SheetSketchOptions {
  /** The edges and corners of the view that can be used, each by the name it gets when the sketch is tied to it. */
  edges?: readonly DrawingSketchRef[];
  /** The view has so many edges and corners that none are offered: this many. */
  edgesLeftOut?: number;
  /** Of a sketch that is there: how it lies on the part as it is now. It is opened like that, and stored like that with its first change. Absent: as it is stored. */
  now?: Pick<SketchAnswer, "state" | "sketch" | "refs" | "gone">;
  /** What the sketch is called where a sketch is named (the notice of a long solve). */
  name?: string;
}

export interface OpenSheetSketch {
  /** Where it lies; `id` is also what its editor and its own document call it, so it is never the id of a step of the timeline. */
  readonly place: {
    readonly drawing: string;
    readonly sheet: string;
    readonly id: string;
    /** The view it lies on: its coordinates are mm of the part in that picture. Absent: it lies on the paper. */
    readonly view?: string;
    /** The view has this many edges and corners, more than can be offered: only those the sketch is tied to already can be used. */
    readonly edgesLeftOut?: number;
  };
  /** The document the editor works on. */
  readonly store: DocumentStore;
  readonly editor: SketchEditor;
  readonly history: SketchHistory;
  /** The document was undone, redone or replaced under the sketch: nothing of it reaches the drawing any more, and it has to be closed. */
  readonly lost: boolean;
  /** Ends the writing at once: what was done so far is one undo step of the drawing, or none when nothing is different. Safe to call again. The editor is not finished by it. */
  close(): void;
  /** Lets the edits that are running end, finishes the editor and closes. */
  finish(): Promise<void>;
}

const EMPTY: SketchData = { points: [], lines: [], circles: [], constraints: [] };

export const sketchOnSheet = (doc: HalfCubeDocument, place: Pick<SheetSketchPlace, "drawing" | "sheet">, id: string): DrawingSheetSketch | undefined =>
  doc.drawings?.find((d) => d.id === place.drawing)?.sheets.find((s) => s.id === place.sheet)?.sketches?.find((x) => x.id === id);

/** The sheet with these sketches; an empty list is not stored. */
export function withSketches(sheet: DrawingSheet, sketches: DrawingSheetSketch[]): DrawingSheet {
  const { sketches: _before, ...rest } = sheet;
  return sketches.length ? { ...rest, sketches } : rest;
}

const MAX_COUNTED = 1e12;

/** A document with this sketch on the plane xy and nothing else, in the units and the format of the document it belongs to. x and y of the sheet are its u and v. */
function sketchDocument(id: string, name: string, sketch: SketchData, of: Pick<HalfCubeDocument, "format" | "settings">): HalfCubeDocument {
  const numbers = [id, ...[sketch.points, sketch.lines, sketch.circles, sketch.arcs ?? [], sketch.constraints].flat().map((x) => x.id)].map((x) => Number(/(\d+)$/.exec(x)?.[1] ?? 0));
  // New ids go on after the highest one. A number no counter ever reaches stands in a file that was made by hand, and no new id can meet it.
  const highest = numbers.reduce((most, n) => (n < MAX_COUNTED ? Math.max(most, n) : most), 0);
  return numberDimensions({
    ...createEmptyDocument({ rootName: "", documentId: "sheet-sketch" }),
    format: of.format,
    settings: of.settings,
    nextId: highest + 1,
    timeline: [{ id, type: "sketch", name, component: ROOT_COMPONENT, visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch }],
  });
}

// ------------------------------------------------------------------------------------------------ what a sheet takes

/**
 * Why a sheet cannot store the sketch, or null: as a problem of the solver, so that an edit that leads there is refused like one that cannot be solved. The values say which
 * words it is told with (model/problem-variants.ts).
 */
function refusalOf(entry: DrawingSheetSketch): Problem | null {
  const { sketch } = entry, reach = entry.view === undefined ? MAX_DRAWING_PAPER_MM : MAX_MODEL_EXTENT_MM;
  const elements = sketch.points.length + sketch.lines.length + sketch.circles.length + (sketch.arcs?.length ?? 0);
  if (elements > MAX_DRAWING_SKETCH_GEOMETRY) return { code: "sketch_unsupported", message: `${elements} points and curves; at most ${MAX_DRAWING_SKETCH_GEOMETRY} are allowed.`, values: { sheetElements: elements, allowed: MAX_DRAWING_SKETCH_GEOMETRY } };
  const constraints = sketch.constraints.length;
  if (constraints > MAX_DRAWING_SKETCH_CONSTRAINTS) return { code: "sketch_unsupported", message: `${constraints} constraints; at most ${MAX_DRAWING_SKETCH_CONSTRAINTS} are allowed.`, values: { sheetConstraints: constraints, allowed: MAX_DRAWING_SKETCH_CONSTRAINTS } };
  const extent = [...sketch.points.flatMap((p) => [p.x, p.y]), ...sketch.circles.map((c) => c.radius)].reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  if (extent > reach) return { code: "extent_exceeded", message: `The sketch reaches ${extent} mm far; at most ${reach} are allowed.`, values: { sheet: 1, extent, allowed: reach } };
  if (sketch.constraints.some((c) => "value" in c && c.value.expression !== undefined)) return { code: "sketch_unsupported", message: "A dimension of a sketch on a sheet has a plain number and no formula.", values: { sheetFormula: 1 } };
  // Without a point there is no sketch, and nothing is stored.
  const [other] = sketch.points.length === 0 ? [] : sheetSketchProblems(entry, "sketch");
  return other === undefined ? null : { code: "sketch_unsupported", message: `A sheet cannot have this: ${other}`, values: { sheet: 1 } };
}

/** The same for what the rest of the sheet and of the drawing leaves room for: `entry` instead of what the sheet has of this sketch now. */
function noRoomFor(entry: DrawingSheetSketch, doc: HalfCubeDocument, place: Pick<SheetSketchPlace, "drawing" | "sheet">): Problem | null {
  const drawing = doc.drawings?.find((d) => d.id === place.drawing), sheet = drawing?.sheets.find((s) => s.id === place.sheet);
  const more = (entry.refs?.length ?? 0) - (sheet?.sketches?.find((x) => x.id === entry.id)?.refs?.length ?? 0);
  if (!drawing || !sheet || more <= 0) return null;
  const full = (name: "sheetReferences" | "drawingReferences", count: number, allowed: number): Problem | null =>
    count <= allowed ? null : { code: "sketch_unsupported", message: `${count} references to the model; at most ${allowed} are allowed.`, values: { [name]: count, allowed } };
  return full("sheetReferences", referenceCount(sheet) + more, MAX_DRAWING_ANCHORS) ?? full("drawingReferences", drawingReferenceCount(drawing) + more, MAX_DRAWING_REFERENCES);
}

/** What the solver reads of a sketch: all but where its numbers stand. */
const solvedPart = ({ points, lines, circles, arcs, constraints }: SketchData): string =>
  JSON.stringify([points, lines, circles, arcs ?? [], constraints.map((c) => ("label" in c ? { ...c, label: null } : c))]);

const REFUSED: Omit<SketchSolveResult, "status" | "problem"> = {
  type: "sketchSolveResult", replyTo: null, dof: 0, points: [], circles: [], entities: {}, constraints: {}, conflicting: [], redundant: [], partiallyRedundant: [], reference: {}, profiles: [], freedom: [], timeMs: 0,
  frame: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
};
/** The id of a request that was answered here and never sent. */
const NOT_SENT = -1;

/**
 * The engine as the editor of a sketch on a sheet sees it: it is never asked for regions, and a sketch the sheet could not store is answered as not solved. The editor then
 * keeps the sketch it had and says why, and neither document ever holds one that cannot be written into the other.
 */
function sheetLink(link: EngineLink, refusalFor: (sketch: SketchData) => Problem | null): EngineLink {
  const refused = (problem: Problem): SketchSolveResult => ({ ...REFUSED, status: "failed", problem });
  return {
    ...link,
    request: ((command, options) => {
      if (command.type !== "sketch.solve") return link.request(command, options);
      const early = refusalFor(command.sketch);
      if (early) return { id: NOT_SENT, reply: Promise.resolve({ message: refused(early), payload: null }) };
      const handle = link.request({ ...command, profiles: false }, options);
      const reply = handle.reply.then((r) => {
        const m = r.message as SketchSolveResult;
        // Only solving says where a new value or a pulled point moves the rest.
        const late = m.status === "solved" ? refusalFor(applySolved(command.sketch, m)) : null;
        return late ? { ...r, message: refused(late) } : r;
      });
      return { ...handle, reply };
    }) as EngineLink["request"],
    cancel: (id) => {
      if (id !== NOT_SENT) link.cancel(id);
    },
  };
}

// ------------------------------------------------------------------------------------------------ opening

/**
 * Opens a sketch of a sheet, or a new one. The document is not changed by it. Null when the document changed, or somebody else began a step, while the engine was asked:
 * nothing is open then. Rejects when the engine cannot answer, and for a sketch that is not there.
 */
export async function openSheetSketch(main: DocumentStore, link: EngineLink, at: SheetSketchPlace, options: SheetSketchOptions = {}): Promise<OpenSheetSketch | null> {
  const opened = main.getSnapshot();
  const sheet = opened.drawings?.find((d) => d.id === at.drawing)?.sheets.find((s) => s.id === at.sheet);
  const position = at.id === undefined ? -1 : (sheet?.sketches?.findIndex((x) => x.id === at.id) ?? -1);
  if (!sheet || (at.id !== undefined && position < 0)) throw new Error(`The document has no ${sheet ? `sketch "${at.id}" on this sheet` : `sheet "${at.sheet}"`}.`);
  const was = position < 0 ? undefined : sheet.sketches![position]!;
  const id = was?.id ?? main.newId("z"), view = was ? was.view : at.view, now = was && options.now, { edgesLeftOut } = options;
  const place: OpenSheetSketch["place"] = { drawing: at.drawing, sheet: at.sheet, id, ...(view === undefined ? {} : { view }), ...(edgesLeftOut === undefined ? {} : { edgesLeftOut }) };
  const tied = now?.refs ?? was?.refs ?? [];
  const known = [...tied, ...(options.edges ?? []).filter((e) => !tied.some((r) => r.id === e.id))];
  // What is gone stays known, so that the sketch can be stored until its constraints are deleted, and is nothing to hold on to.
  const there = known.filter((r) => !now?.gone.has(r.id));

  const start = now?.sketch ?? was?.sketch ?? EMPTY;
  // Opened without holding on to its edges: until an edit was solved, they stay stored in the places the sketch was solved for last.
  const unsolved = now && now.state !== "ok" ? solvedPart(storedSketch(start)) : null;
  /** The sketch of the editor as the sheet stores it, with the edges and corners it uses. */
  const entryOf = (edited: SketchData): DrawingSheetSketch => {
    const sketch = storedSketch(edited), names = new Set(sketch.constraints.flatMap((c) => c.refs));
    const before = unsolved !== null && solvedPart(sketch) === unsolved ? was?.refs : undefined;
    const refs = known.filter((r) => names.has(r.id) || names.has(r.id.replace("@edge:", "@center:"))).map((r) => before?.find((b) => b.id === r.id) ?? r);
    const { refs: _refs, ...look }: DrawingSheetSketch = was ?? { id, sketch, ...(at.view === undefined ? {} : { view: at.view }) };
    return { ...look, sketch, ...(refs.length ? { refs } : {}) };
  };

  const refusalFor = (sketch: SketchData): Problem | null => {
    const entry = entryOf(sketch);
    return refusalOf(entry) ?? noRoomFor(entry, main.getSnapshot(), place);
  };
  const store = new DocumentStore(sketchDocument(id, options.name ?? "", start, opened));
  const editor = await SketchEditorImpl.open({ link: sheetLink(link, refusalFor), store }, id, () => undefined, there.length ? { projected: projectedOfRefs(there) } : {});
  if (main.getSnapshot() !== opened || main.grouping) {
    await editor.finish();
    return null;
  }

  const history = new SketchHistory(store);
  const before = JSON.stringify(storedSketch(start));
  let group: UndoGroup = main.beginGroup(), closed = false, writing = false;
  /** Something else was changed in the document meanwhile and is part of the same step: it must not be taken back with the sketch. */
  let shared = false;

  /** Puts the sketch where it stands on the sheet, also one that was gone for a while; null takes it away. */
  const put = (entry: DrawingSheetSketch | null): void => {
    const changed = (s: DrawingSheet): DrawingSheet => {
      const list = s.sketches ?? [], there = list.findIndex((x) => x.id === id);
      const others = list.filter((x) => x.id !== id), here = there >= 0 ? there : position >= 0 ? position : others.length;
      return withSketches(s, entry ? [...others.slice(0, here), entry, ...others.slice(here)] : others);
    };
    main.commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => (d.id !== place.drawing ? d : { ...d, sheets: d.sheets.map((s) => (s.id === place.sheet ? changed(s) : s)) })) }));
  };
  const write = (): void => {
    if (closed || !group.open) return;
    const entry = entryOf(sketchFeature(store.getSnapshot(), id)!.sketch), same = JSON.stringify(entry.sketch) === before;
    writing = true;
    try {
      if (same && !shared) {
        // Everything is as it was: the step of the drawing goes, and what could be redone before can be again.
        group.cancel();
        group = main.beginGroup();
      } else put(same ? (was ?? null) : entry.sketch.points.length === 0 ? null : entry);
    } finally {
      writing = false;
    }
  };
  const offs = [store.subscribe(write), main.subscribe(() => void (shared ||= !writing))];
  const close = (): void => {
    if (closed) return;
    closed = true;
    for (const off of offs) off();
    history.dispose();
    group.close();
  };
  return {
    place,
    store,
    editor,
    history,
    get lost() {
      return !closed && !writing && !group.open;
    },
    close,
    finish: async () => {
      try {
        await editor.finish();
      } finally {
        close();
      }
    },
  };
}

// What the ring menu holds in each context, and what choosing an entry does.
//
// Nothing here is a command of its own: a field of the body ring is the toolbar's own tool (its view: label, icon, the reason it cannot be used,
// the call that starts it like its button does), a field of the sketch ring is a sketch tool, the centre is the repeat key's decision, and the rows of
// the lists call what the context menu of a body and the sketch palette call. The last row of every list, in every context, is "Alle Befehle suchen" with the key S: it opens the
// command search (search/) at the place of the ring. So the ring never disagrees with the toolbar about what is possible.
// Pure (no React, no DOM): the window gives it plain values and functions and gets a ring and the way to run an entry back.
import type { Translate } from "../../../i18n/core.ts";
import { SEARCH_COMMAND, sketchCommandId } from "../../../keys/key-commands.ts";
import { keyLabelOf } from "../../../keys/keymap-runtime.ts";
import { lockedReason } from "../../../platform-limits.ts";
import { MEASURE } from "../../../steps/measure/tool.ts";
import { PRESS_PULL } from "../../../steps/press-pull/tool.ts";
import type { LineType } from "../../../model/sketch-linetype.ts";
import type { LineTypeChoice } from "../../sketch/line-type-model.ts";
import { drawToolOf } from "../../sketch/draw-registry.ts";
import type { ToolId } from "../../sketch/tool.ts";
import type { RepeatPeek } from "../repeat-last-model.ts";
import type { ToolView } from "../toolbar-types.ts";
import type { MaterialDialogKind } from "../MaterialMenuEntries.tsx";
import type { Point, RingContent, RingField, RingRow, RingTarget } from "./ring-model.ts";

/** The tools of the body ring, clockwise from the top (the ids of the toolbar's tools). */
export const BODY_FIELD_IDS: readonly string[] = ["extrude", "sketch", PRESS_PULL, "fillet", "hole", MEASURE];
/** The tools of the sketch ring, clockwise from the top (the ids of the sketch tools). */
export const SKETCH_FIELD_IDS: readonly Exclude<ToolId, "select">[] = ["line", "rectangle", "circle", "dimension", "trim", "coincident"];

/** A ring and the way to run one of its entries. */
export interface RingBuild {
  content: RingContent;
  /** Runs the entry. `list` is where the list stands (an entry that opens a menu of its own opens it there). Never called for an entry that is unavailable. */
  run: (target: RingTarget, where: { ring: Point; list: Point }) => void;
}

/** The row that ends every list: it opens the command search at the ring (the key S does the same at the pointer). */
function searchRow(t: Translate, separator: boolean): RingRow {
  return { id: "search", glyph: "search", label: t("main.search.ringEntry"), keys: keyLabelOf(SEARCH_COMMAND) || undefined, unavailable: null, separator };
}

/** The centre of the ring from what the repeat key would do now. */
export function repeatEntry(t: Translate, peek: RepeatPeek): RingContent["repeat"] {
  if (peek.ready) return { label: peek.label, unavailable: null };
  const name = peek.label ?? "";
  const reason =
    peek.why === "nothing"
      ? t("main.ring.repeatNothing")
      : peek.why === "busy"
        ? t("main.ring.repeatBusy")
        : peek.why === "already"
          ? t("main.ring.repeatAlready", { name })
          : t("main.ring.repeatUnavailable", { name });
  return { label: peek.label, unavailable: reason };
}

// ---------------------------------------------------------------------------------------------------------------------
// The body ring

export interface BodyRingInput {
  t: Translate;
  /** The tools of the body tab as the toolbar shows them now (toolViews). */
  views: readonly ToolView[];
  repeat: RepeatPeek;
  /** The body, component or bodies under the pointer, or null (empty space: the ring has no list). */
  target: { name: string; kind: string; transparency: string } | null;
  /** Why the list cannot be used now (a command owns the view); null: it can. */
  listReason: string | null;
  /** The rectangle a tool that opens a menu under its button gets as its anchor: here, the point of the ring. */
  anchorAt: (at: Point) => DOMRect;
  actions: {
    /** Opens the slider of the context menu of the thing under the pointer at the place. */
    transparency: (at: Point) => void;
    /** Opens the material or the appearance dialog for the thing under the pointer. */
    dialog: (kind: MaterialDialogKind) => void;
    repeat: () => void;
    /** Opens the command search at the ring's place. */
    search: (at: Point) => void;
  };
}

export function buildBodyRing({ t, views, repeat, target, listReason, anchorAt, actions }: BodyRingInput): RingBuild {
  const tools: { view: ToolView; field: RingField }[] = [];
  for (const id of BODY_FIELD_IDS) {
    const view = views.find((candidate) => candidate.id === id);
    if (!view) continue;
    tools.push({ view, field: { id, glyph: view.glyph, label: view.label, keys: view.key, unavailable: view.state.unavailable ?? (view.state.run ? null : t("main.toolbar.notYet")) } });
  }
  const rows: RingRow[] = [
    ...(target
      ? [
          { id: "transparency", glyph: "dropletHalf", label: t("main.transparency.entry"), value: target.transparency, submenu: true, unavailable: listReason } satisfies RingRow,
          { id: "material", glyph: "fnMaterial", label: t("steps.appearance.menu.material"), unavailable: lockedReason("bodyTool", "material") ?? listReason, separator: true } satisfies RingRow,
          { id: "appearance", glyph: "fnAppearance", label: t("steps.appearance.menu.appearance"), unavailable: lockedReason("bodyTool", "appearance") ?? listReason } satisfies RingRow,
        ]
      : []),
    searchRow(t, target !== null),
  ];
  const content: RingContent = { context: "body", fields: tools.map((tool) => tool.field), head: target ? { name: target.name, kind: target.kind } : null, rows, repeat: repeatEntry(t, repeat) };
  return {
    content,
    run(chosen, where) {
      if (chosen.kind === "centre") return actions.repeat();
      if (chosen.kind === "field") {
        // The click of the tool's own button; a tool that opens a menu under it gets the ring's place as its anchor.
        void tools[chosen.index]?.view.state.run?.(anchorAt(where.ring));
        return;
      }
      if (chosen.kind !== "row") return;
      if (chosen.id === "search") actions.search(where.ring);
      else if (chosen.id === "transparency") actions.transparency(where.list);
      else if (chosen.id === "material") actions.dialog("material");
      else if (chosen.id === "appearance") actions.dialog("appearance");
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The sketch ring

export interface SketchRingInput {
  t: Translate;
  /** The open sketch's tools; null while the sketch is not ready. */
  session: { setTool: (id: ToolId) => void } | null;
  repeat: RepeatPeek;
  /** The elements of the selection that have a line type, or null when there are none. */
  lineType: LineTypeChoice | null;
  /** Why "Rückgängig" does nothing now; null: it can. */
  undoReason: string | null;
  actions: {
    finish: () => void;
    lineType: (ids: string[], type: LineType) => void;
    align: () => void;
    undo: () => void;
    repeat: () => void;
    /** Opens the command search at the ring's place. */
    search: (at: Point) => void;
  };
}

export function buildSketchRing({ t, session, repeat, lineType, undoReason, actions }: SketchRingInput): RingBuild {
  const off = session === null ? t("main.toolbar.engineNotReady") : null;
  const fields: RingField[] = [];
  for (const id of SKETCH_FIELD_IDS) {
    const module = drawToolOf(id);
    if (!module) continue;
    fields.push({ id, glyph: module.glyph, label: t(`sketch.tools.${id}`), keys: keyLabelOf(sketchCommandId(id)) || undefined, unavailable: off });
  }
  const construction = lineType?.current === "construction";
  const rows: RingRow[] = [
    { id: "finish", glyph: "check", label: t("main.toolbar.finishSketch"), unavailable: null },
    {
      id: "construction",
      glyph: "circleDashed",
      label: construction ? t("main.ring.constructionOff") : t("main.ring.construction"),
      unavailable: lineType === null ? t("main.ring.constructionNone") : null,
    },
    { id: "align", glyph: "focusCentered", label: t("main.ring.align"), unavailable: null },
    { id: "undo", glyph: "undo", label: t("main.title.undo"), keys: t("main.ring.undoKeys"), unavailable: undoReason },
    searchRow(t, true),
  ];
  return {
    content: { context: "sketch", fields, head: null, rows, repeat: repeatEntry(t, repeat) },
    run(chosen, where) {
      if (chosen.kind === "centre") return actions.repeat();
      if (chosen.kind === "field") {
        const field = fields[chosen.index];
        // The tool is chosen like its key or its button chooses it; a line in progress is given up by that, as it is by any other tool change.
        if (field && session) session.setTool(field.id as ToolId);
        return;
      }
      if (chosen.kind !== "row") return;
      if (chosen.id === "search") actions.search(where.ring);
      else if (chosen.id === "finish") actions.finish();
      else if (chosen.id === "construction" && lineType) actions.lineType(lineType.ids, construction ? "normal" : "construction");
      else if (chosen.id === "align") actions.align();
      else if (chosen.id === "undo") actions.undo();
    },
  };
}

// What lies over the sheet to work on it: the places that can be clicked, dragged and reached with the keyboard (views, dimensions, fields of the title block,
// notes, the signs for seen edges and grain) and, while a tool picks them, the edges. It draws only what shows hover, focus and the choice; the sheet itself is
// drawn underneath (SheetSvg.tsx). Same coordinates as the sheet, millimetres of paper.
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DrawingDimension } from "../../../../document/types.ts";
import type { FlatPoint, SceneBox, SceneMark, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { sheetPath } from "../sheet-paths.ts";
import { SectionHits } from "../section/SectionHits.tsx";
import { BrokenOutHits } from "../views/ViewHits.tsx";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import { TITLE_FIELDS, type DrawingEdit, type EditSelection, type TitleField } from "./use-drawing-edit.ts";
import { arrowWay, bodyEdgeOf, edgeShape, type PaperEdge, type PickContext } from "./sheet-geometry.ts";

/** How wide the invisible line is that takes the pointer, in pixels. */
const HIT = 10;
/** A view is taken a little beyond its outline, in mm of paper. */
const VIEW_PAD = 1.2;
/** Above less: there its name stands, whose letters reach down to 1 mm over the view. */
const VIEW_PAD_TOP = 0.4;
const CHOSEN_FILL = "rgb(31 117 174 / 0.13)";

type Hit =
  | { readonly kind: "paper" }
  | { readonly kind: "view"; readonly id: string }
  | { readonly kind: "dimension"; readonly id: string }
  | { readonly kind: "title"; readonly field: TitleField }
  | { readonly kind: "logo" }
  | { readonly kind: "note"; readonly index: number }
  | { readonly kind: "sign"; readonly selection: EditSelection }
  | { readonly kind: "edge"; readonly edge: PaperEdge }
  | { readonly kind: "draft" }
  /** A view a tool can pick nothing in. */
  | { readonly kind: "blocked" };

const frameClass =
  "cursor-pointer fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";

/** The box of a text mark as it lies on the paper. */
function textBox(mark: Extract<SceneMark, { kind: "text" }>, width: number): SceneBox {
  const start = mark.anchor === "start" ? 0 : mark.anchor === "middle" ? width / 2 : width;
  return mark.upright ? { x: mark.at.x - mark.height, y: mark.at.y + start - width, width: mark.height * 1.3, height: width } : { x: mark.at.x - start, y: mark.at.y - mark.height, width, height: mark.height * 1.3 };
}

interface Outline {
  readonly path: string;
  readonly box: SceneBox | undefined;
}

/** The lines of every dimension and sign of the scene, to be taken by the pointer. */
function outlinesOf(scene: SheetScene): { dimensions: Map<string, Outline>; signs: Map<string, { path: string; selection: EditSelection }> } {
  const dimensions = new Map<string, { path: string; box: SceneBox | undefined }>();
  const signs = new Map<string, { path: string; selection: EditSelection }>();
  for (const mark of scene.marks) {
    const owner = mark.owner;
    if (mark.kind !== "stroke") continue;
    if (owner.kind === "dimension") {
      const at = dimensions.get(owner.id) ?? { path: "", box: scene.dimensions.get(owner.id)?.box };
      at.path += sheetPath(mark.curves).d;
      dimensions.set(owner.id, at);
    } else if (owner.kind === "view" && owner.sign) {
      const sign = owner.sign;
      const selection: EditSelection = sign.kind === "grain" ? { kind: "grain", view: owner.id } : { kind: "sight", view: owner.id, entry: sign.entry, name: sign.name };
      const key = sign.kind === "grain" ? `grain:${owner.id}` : `sight:${owner.id}:${sign.entry}:${sign.name}`;
      signs.set(key, { path: (signs.get(key)?.path ?? "") + sheetPath(mark.curves).d, selection });
    }
  }
  return { dimensions, signs };
}

export interface SheetEditLayerProps {
  t: Translate;
  edit: DrawingEdit;
  /** The sheet as it is drawn below, so that the frames fit what is seen. */
  scene: SheetScene;
  /** Pixels per mm of paper. */
  k: number;
  /** Panning or zooming with the left button is on: nothing on the sheet is taken. */
  off: boolean;
  input: SheetInput;
  /** For the names of the edges. */
  pick: Pick<PickContext, "shown" | "bodies">;
  viewName: (id: string) => string;
  dimensions: readonly DrawingDimension[];
  /** The logo of the title block was chosen: its window is asked for. */
  onLogo: () => void;
}

export function SheetEditLayer({ t, edit, scene, k, off, input, pick, viewName, dimensions, onLogo }: SheetEditLayerProps) {
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ pointer: number; hit: Hit; x: number; y: number; moving: boolean } | null>(null);
  const [roving, setRoving] = useState(0);
  const tool = edit.tool;
  const outlines = useMemo(() => outlinesOf(scene), [scene]);
  const wide = HIT / k;
  const { measure } = input;

  const notes = useMemo(
    () =>
      scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "note" ? [{ index: Number(m.owner.id), text: m.text, box: textBox(m, measure(m.text, m.height, m.bold)) }] : [])),
    [scene, measure],
  );

  const at = (event: { clientX: number; clientY: number }): FlatPoint => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
  };

  const take = (hit: Hit, pointer: FlatPoint | null) => {
    if (hit.kind === "paper" || hit.kind === "draft") {
      if (edit.placing) edit.placeDraft(pointer ?? undefined);
    } else if (hit.kind === "edge") edit.pickEdge(hit.edge);
    else if (hit.kind === "blocked") edit.explainBlocked();
    else if (hit.kind === "view") edit.select({ kind: "view", id: hit.id });
    else if (hit.kind === "dimension") edit.select({ kind: "dimension", id: hit.id });
    else if (hit.kind === "sign") edit.select(hit.selection);
    else if (hit.kind === "title") edit.editText({ kind: "title", field: hit.field });
    else if (hit.kind === "logo") onLogo();
    else edit.editText({ kind: "note", index: hit.index });
  };

  const hits = new Map<string, Hit>();
  const hit = (id: string, value: Hit) => {
    hits.set(id, value);
    return { "data-hit": id };
  };
  const hitOf = (target: EventTarget): Hit | null => {
    const id = (target as Element).closest?.("[data-hit]")?.getAttribute("data-hit");
    return id ? (hits.get(id) ?? null) : null;
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const value = hitOf(event.target);
    if (!value) return;
    // The table below would take the press for moving the sheet.
    event.stopPropagation();
    event.preventDefault();
    (event.target as Element).closest<SVGElement>("[tabindex]")?.focus({ preventScroll: true });
    press.current = { pointer: event.pointerId, hit: value, x: event.clientX, y: event.clientY, moving: false };
    svg.current!.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const p = press.current;
    if (!p) {
      if (edit.placing) edit.pointDraft(at(event));
      return;
    }
    if (p.pointer !== event.pointerId) return;
    if (p.hit.kind !== "view" && p.hit.kind !== "dimension") return;
    if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
    p.moving = true;
    const delta = { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k };
    if (p.hit.kind === "view") edit.dragView(p.hit.id, delta);
    else edit.dragDimension(p.hit.id, delta, at(event));
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const p = press.current;
    if (!p || p.pointer !== event.pointerId) return;
    press.current = null;
    if (p.moving) edit.endDrag();
    else take(p.hit, at(event));
  };
  const onPointerCancel = () => {
    if (press.current?.moving) edit.abortDrag();
    press.current = null;
  };

  /** Keys on one of the things: choose with Enter or space; the arrows and Delete act once it is chosen. */
  const keys = (value: Hit, chosen: boolean) => (event: KeyboardEvent<SVGElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      take(value, null);
    } else if (chosen && arrowWay(event.key) && edit.nudge(event.key, event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const selected = edit.selection;
  const isChosen = (kind: "view" | "dimension", id: string) => selected?.kind === kind && selected.id === id;
  const pad = (box: SceneBox, by: number) => ({ x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by });
  const framed = (box: SceneBox) => ({ x: box.x - VIEW_PAD, y: box.y - VIEW_PAD_TOP, width: box.width + 2 * VIEW_PAD, height: box.height + VIEW_PAD_TOP + VIEW_PAD });
  const events = off ? "none" : "all";
  const lines = off ? "none" : "stroke";

  const edgeLabel = (edge: PaperEdge, index: number) => {
    const shape = edge.cut ? "cut" : edge.outline ? "outline" : edgeShape(edge, bodyEdgeOf(edge, pick)?.curve);
    return t(`main.drawingEdit.edge.${shape}`, { number: index + 1, view: viewName(edge.view) });
  };
  const rove = (index: number) => (event: KeyboardEvent<SVGElement>) => {
    const way = arrowWay(event.key);
    if (way) {
      event.preventDefault();
      event.stopPropagation();
      const next = (index + (way.x + way.y > 0 ? 1 : -1) + edit.edges.length) % edit.edges.length;
      setRoving(next);
      svg.current?.querySelector<SVGElement>(`[data-edge="${next}"]`)?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      const edge = edit.edges[index]!;
      // Enter on an edge that is picked already places the dimension where it hangs.
      if (event.key === "Enter" && edit.placing && edit.picked.has(edge.key)) edit.placeDraft();
      else edit.pickEdge(edge);
    }
  };

  const draftBox = edit.placing ? scene.dimensions.get("draft")?.box : undefined;
  const active = Math.min(roving, Math.max(0, edit.edges.length - 1));

  return (
    <svg
      ref={svg}
      data-testid="sheet-edit"
      width={scene.width * k}
      height={scene.height * k}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      role="group"
      aria-label={t("main.drawingEdit.layer")}
      className="absolute top-0 left-0 overflow-visible select-none"
      style={{ pointerEvents: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {edit.placing ? <rect x={0} y={0} width={scene.width} height={scene.height} fill="transparent" style={{ pointerEvents: events }} {...hit("paper", { kind: "paper" })} /> : null}

      {/* While a dimension hangs on the pointer a click places it, also here. */}
      {edit.placing
        ? null
        : edit.blocked.map((id) => {
            const box = scene.views.get(id);
            return box ? <rect key={id} {...pad(box, VIEW_PAD)} {...hit(`blocked:${id}`, { kind: "blocked" })} data-testid="sheet-view-blocked" fill="transparent" className="cursor-not-allowed" style={{ pointerEvents: events }} /> : null;
          })}

      {tool
        ? null
        : [...scene.views].map(([id, box]) => {
            const chosen = isChosen("view", id);
            const value: Hit = { kind: "view", id };
            return (
              <rect
                key={id}
                {...framed(box)}
                {...hit(`view:${id}`, value)}
                tabIndex={0}
                role="button"
                aria-label={viewName(id)}
                aria-pressed={chosen}
                data-testid={`sheet-view-${id}`}
                onKeyDown={keys(value, chosen)}
                className={frameClass}
                strokeWidth={1.5}
                style={{ pointerEvents: events, ...(chosen ? { stroke: SHEET_COLOURS.chosen, fill: "rgb(31 117 174 / 0.05)" } : {}) }}
              />
            );
          })}

      {tool ? null : <BrokenOutHits t={t} edit={edit} scene={scene} k={k} off={off} viewName={viewName} />}
      {tool ? null : <SectionHits t={t} edit={edit} scene={scene} input={input} k={k} off={off} viewName={viewName} />}

      {tool
        ? null
        : TITLE_FIELDS.map((field) => {
            const box = scene.fields.get(field);
            if (!box) return null;
            const value: Hit = { kind: "title", field };
            const editing = edit.text?.kind === "title" && edit.text.field === field;
            return (
              <rect
                key={field}
                {...box}
                {...hit(`title:${field}`, value)}
                tabIndex={0}
                role="button"
                aria-label={t("main.drawingEdit.field.change", { name: t(`main.drawingEdit.field.${field}`) })}
                data-testid={`sheet-field-${field}`}
                onKeyDown={keys(value, false)}
                className={frameClass}
                strokeWidth={1.5}
                style={{ pointerEvents: events, ...(editing ? { fill: CHOSEN_FILL } : {}) }}
              />
            );
          })}

      {!tool && scene.fields.has("logo") ? (
        <rect
          {...scene.fields.get("logo")!}
          {...hit("logo", { kind: "logo" })}
          tabIndex={0}
          role="button"
          aria-label={t("main.drawingOutput.menu.logo")}
          data-testid="sheet-field-logo"
          onKeyDown={keys({ kind: "logo" }, false)}
          className={frameClass}
          strokeWidth={1.5}
          style={{ pointerEvents: events }}
        />
      ) : null}

      {tool
        ? null
        : notes.map((note) => {
            const value: Hit = { kind: "note", index: note.index };
            return (
              <rect
                key={note.index}
                {...pad(note.box, 0.6)}
                {...hit(`note:${note.index}`, value)}
                tabIndex={0}
                role="button"
                aria-label={t("main.drawingEdit.field.change", { name: t("main.drawingEdit.name.noteText", { text: note.text }) })}
                data-testid={`sheet-note-${note.index}`}
                onKeyDown={keys(value, false)}
                className={frameClass}
                strokeWidth={1.5}
                style={{ pointerEvents: events }}
              />
            );
          })}

      {tool
        ? null
        : [...outlines.signs].map(([key, sign]) => {
            const value: Hit = { kind: "sign", selection: sign.selection };
            const chosen = JSON.stringify(selected) === JSON.stringify(sign.selection);
            return (
              <g
                key={key}
                {...hit(key, value)}
                tabIndex={0}
                role="button"
                aria-label={t(sign.selection.kind === "grain" ? "main.drawing.sheet.grain" : "main.drawing.sheet.sightEdge")}
                aria-pressed={chosen}
                data-testid={`sheet-sign-${sign.selection.kind}`}
                onKeyDown={keys(value, chosen)}
                className="group cursor-pointer outline-none"
              >
                <path
                  d={sign.path}
                  fill="none"
                  strokeLinecap="round"
                  strokeWidth={wide * 0.8}
                  className="stroke-transparent group-hover:stroke-[rgb(31_117_174/0.25)] group-focus-visible:stroke-[rgb(31_117_174/0.55)]"
                  style={chosen ? { stroke: "rgb(31 117 174 / 0.35)" } : undefined}
                />
                <path d={sign.path} fill="none" stroke="transparent" strokeWidth={wide * 1.2} style={{ pointerEvents: lines }} />
              </g>
            );
          })}

      {tool
        ? null
        : dimensions.map((d) => {
            const outline = outlines.dimensions.get(d.id);
            if (!outline) return null;
            const chosen = isChosen("dimension", d.id);
            const value: Hit = { kind: "dimension", id: d.id };
            const found = scene.dimensions.get(d.id);
            return (
              <g
                key={d.id}
                {...hit(`dimension:${d.id}`, value)}
                tabIndex={0}
                role="button"
                aria-label={t("main.drawingEdit.name.dimension", { value: found?.text ?? "" })}
                aria-pressed={chosen}
                data-testid={`sheet-dimension-${d.id}`}
                data-state={found?.state}
                onKeyDown={keys(value, chosen)}
                className="group cursor-pointer outline-none"
              >
                <path d={outline.path} fill="none" stroke="transparent" strokeWidth={wide} style={{ pointerEvents: lines }} />
                {outline.box ? (
                  <rect
                    {...pad(outline.box, 0.8)}
                    rx={0.8}
                    strokeWidth={1.5}
                    className="fill-transparent stroke-transparent [vector-effect:non-scaling-stroke] group-hover:stroke-[rgb(31_117_174/0.45)] group-focus-visible:stroke-[#1f75ae] group-focus-visible:[stroke-width:2.5]"
                    // The box of a changed or lost value is drawn by the sheet; only the frame says that it is chosen.
                    style={{ pointerEvents: events, ...(chosen ? { fill: found?.state === "changed" || found?.state === "lost" ? "transparent" : CHOSEN_FILL, stroke: SHEET_COLOURS.chosen } : {}) }}
                  />
                ) : null}
              </g>
            );
          })}

      {tool
        ? edit.edges.map((edge, index) => {
            const d = sheetPath(edge.curves).d;
            const picked = edit.picked.has(edge.key);
            return (
              <g
                key={edge.key}
                {...hit(`edge:${edge.key}`, { kind: "edge", edge })}
                data-edge={index}
                data-testid="sheet-edge"
                data-view={edge.view}
                data-name={edge.name}
                data-cut={edge.cut}
                tabIndex={index === active ? 0 : -1}
                role="button"
                aria-label={edgeLabel(edge, index)}
                aria-pressed={picked}
                onFocus={() => setRoving(index)}
                onKeyDown={rove(index)}
                className="group cursor-pointer outline-none"
              >
                <path
                  d={d}
                  fill="none"
                  strokeLinecap="round"
                  strokeWidth={3.5 / k}
                  className="stroke-transparent group-hover:stroke-[rgb(31_117_174/0.55)] group-focus-visible:stroke-[#1f75ae] group-focus-visible:[stroke-width:6px] group-focus-visible:[vector-effect:non-scaling-stroke]"
                  style={picked ? { stroke: SHEET_COLOURS.chosen } : undefined}
                />
                <path d={d} fill="none" stroke="transparent" strokeWidth={wide} style={{ pointerEvents: lines }} />
              </g>
            );
          })
        : null}

      {draftBox ? (
        <rect
          {...pad(draftBox, 0.8)}
          {...hit("draft", { kind: "draft" })}
          tabIndex={0}
          role="button"
          aria-label={t("main.drawingEdit.draft")}
          data-testid="sheet-draft"
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              edit.placeDraft();
            } else if (edit.nudgeDraft(event.key, event.shiftKey)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          rx={0.8}
          strokeWidth={1.5}
          className="cursor-pointer fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]"
          style={{ pointerEvents: events }}
        />
      ) : null}
    </svg>
  );
}

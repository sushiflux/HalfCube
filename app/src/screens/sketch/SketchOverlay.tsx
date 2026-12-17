// The HTML on top of the sketch in the 3D view: the value texts of the dimensions (double-click edits), the constraint
// symbols, the text that follows the pointer while a dimension is placed, the value fields of the shape being drawn and
// the field that edits a dimension (both are the shared ValueField). The layer draws the geometry, the measuring lines and
// arrowheads of the live values included, and tells where each text sits; this file only puts the text there. Two
// looks, chosen in the settings dialog: "dimension" (the value is calm text on its dimension line, the field that is typed
// into a light surface with an accent line) and "tag" (filled labels with a leader line to the geometry). Everything is an
// overlay (absolute, no layout space), so showing, hiding or resizing a field moves nothing else.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { liveLengthText, unitLabelOf } from "../../document/display.ts";
import type { ConstraintKind, DocumentSettings } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { fieldErrorText, quantityErrorText, type SketchView } from "../../model/index.ts";
import type { FieldLook } from "../../prefs/settings.ts";
import { mousePressOf } from "../../keys/mouse-input.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { FIELD_SIZE, ValueField } from "../../ui/ValueField.tsx";
import { OFFSET_GLYPH_SUFFIX } from "../../viewport/sketch/anchors.ts";
import type { SketchLayer, SketchLayerOptions } from "../../viewport/sketch/types.ts";
import { constraintGlyph } from "../main/timeline-model.ts";
import { BADGE_CORNER_CLASSES, badgeClasses, badgeLabel, badgeLook, constraintIdOfAnchor, hotIds, isLitByHover, symbolsOperable, type BadgeLook } from "./constraint-badge.ts";
import { clampSpot, messageSpot, placeFields, type FieldSpot, type Size } from "./field-layout.ts";
import { dimensionName } from "../../document/parameter-names.ts";
import { describeElement, dimensionLabelName, dimensionText, dimensionValueText } from "./describe.ts";
import { formatLive } from "./geometry.ts";
import type { DimEditState, SessionState, SketchSession } from "./session.ts";

function useLayerVersion(layer: SketchLayer): number {
  const version = useRef(0);
  return useSyncExternalStore(
    (listener) =>
      layer.subscribe(() => {
        version.current += 1;
        listener();
      }),
    () => version.current,
  );
}

/**
 * The pointer events of the number of a dimension while the select tool is active: a press on it, moving and releasing are what a press, a move and a
 * release on the dimension are in the view (the select tool drags the dimension, select-tool.ts), with the number as what was pressed whatever lies
 * under it. The button keeps the pointer (its click and double-click still select and edit). Other tools, other buttons, a combination that moves the view (keys/mouse-input.ts) and Shift
 * (add to the selection) leave it alone.
 */
function numberPointer(session: SketchSession, id: string, tool: string) {
  const rel = (e: ReactPointerEvent<HTMLElement>) => {
    const r = (e.currentTarget.closest("[data-testid='sketch-overlay']") ?? e.currentTarget).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return {
    onPointerDown(e: ReactPointerEvent<HTMLElement>): void {
      if (tool !== "select" || e.button !== 0 || e.shiftKey || mousePressOf(e.nativeEvent) !== null) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = rel(e);
      void session.pointerDown(p.x, p.y, false, e.ctrlKey, { kind: "dimension", id });
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>): void {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const p = rel(e);
      session.pointerMove(p.x, p.y, false, e.ctrlKey);
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>): void {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.currentTarget.releasePointerCapture(e.pointerId);
      const p = rel(e);
      void session.pointerUp(p.x, p.y, false, e.ctrlKey);
    },
    onPointerCancel(e: ReactPointerEvent<HTMLElement>): void {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.currentTarget.releasePointerCapture(e.pointerId);
      session.cancelOpen();
    },
  };
}

/** The value of a dimension: calm text in the colour of the view (it hides the line under the digits), no box and no frame. */
const dimText =
  "absolute -translate-x-1/2 -translate-y-1/2 rounded-sm bg-viewport px-1.5 text-[13px] font-medium leading-[22px] whitespace-nowrap tabular-nums";

export interface SketchOverlayProps {
  layer: SketchLayer;
  session: SketchSession;
  view: SketchView;
  state: SessionState;
  options: SketchLayerOptions;
  decimalComma: boolean;
  /** The document settings: the unit and decimals of every length shown here. */
  settings: DocumentSettings;
  look: FieldLook;
}

export function SketchOverlay({ layer, session, view, state, options, decimalComma, settings, look }: SketchOverlayProps) {
  const { t } = useI18n();
  useLayerVersion(layer);
  const [box, boxRef] = useBox();
  const selected = new Set(state.selection);
  const editingId = state.dimEdit?.id ?? null;
  const dimensions = new Map(view.dimensions.map((d) => [d.id, d]));
  const dimName = (id: string): string => {
    const d = dimensions.get(id);
    return d ? `${dimensionLabelName(t, d)} ${t(`sketch.dim.${d.kind}`)} ${dimensionText(d.kind, d.driving ? d.value.value : (d.measured ?? d.value.value), decimalComma, !d.driving, settings)}` : t("sketch.element.dimension");
  };
  const dimAnchors = layer.dimensionAnchors();
  // The layer names the offset dimensions with one more anchor each (the id of the dimension and a suffix): their number carries the symbol.
  const withSymbol = new Set(dimAnchors.filter((a) => a.id.endsWith(OFFSET_GLYPH_SUFFIX)).map((a) => a.id.slice(0, -OFFSET_GLYPH_SUFFIX.length)));
  return (
    <div ref={boxRef} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="sketch-overlay" aria-label={t("sketch.overlay.label")}>
      {options.showDimensions
        ? dimAnchors.map((a) => {
            const d = dimensions.get(a.id);
            if (!d || a.id === editingId) return null;
            const reference = !d.driving;
            const bad = d.state !== "ok";
            // The tooltip names the dimension: its automatic name and its value, "d3 · 40 mm".
            // A dimension with a formula shows it behind its value ("d1 · 20 mm = d0 / 2").
            const valueText = dimensionValueText(d, decimalComma, settings);
            const tip = t("sketch.dim.tip", { name: dimensionLabelName(t, d), value: d.value.expression !== undefined ? `${valueText} = ${d.value.expression}` : valueText });
            return (
              <span key={a.id} className="pointer-events-none absolute flex size-0" style={{ left: a.x, top: a.y }}>
              <Tip label={tip} className="after:mt-3">
              <button
                type="button"
                data-overlay=""
                data-dimension-number={state.tool === "select" ? undefined : ""}
                data-testid={`dim-${a.id}`}
                data-name={dimensionName(d)}
                data-reference={reference || undefined}
                aria-label={t("sketch.dim.edit", { name: dimName(a.id) })}
                aria-pressed={selected.has(a.id)}
                {...numberPointer(session, a.id, state.tool)}
                onClick={() => session.select([a.id])}
                onDoubleClick={() => session.editDimension(a.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "F2") {
                    e.preventDefault();
                    session.editDimension(a.id);
                  }
                }}
                className={cx(
                  dimText,
                  "pointer-events-auto cursor-pointer",
                  // A reference dimension only measures: the muted token (contrast pair t16 against the view) and the brackets of
                  // its text, no frame. A selected one carries the accent line on its bottom edge.
                  bad ? "text-error" : reference ? "text-muted" : "text-dim-text",
                  selected.has(a.id) && "after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-selection",
                )}
              >
                {dimensionText(d.kind, reference ? (d.measured ?? d.value.value) : d.value.value, decimalComma, reference, settings)}
                {withSymbol.has(a.id) ? (
                  // Right of the number at a fixed gap from its end, inside the button: hover, click and double-click act as on the number,
                  // and being absolute it moves nothing when it appears.
                  <span data-testid={`dim-symbol-${a.id}`} className="absolute top-1/2 left-full ml-1 grid size-[18px] -translate-y-1/2 place-items-center text-constraint">
                    <Glyph name="conOffset" size={18} />
                  </span>
                ) : null}
              </button>
              </Tip>
              </span>
            );
          })
        : null}
      <ConstraintSymbols layer={layer} session={session} view={view} show={options.showConstraints} operable={symbolsOperable(state.tool)} selected={selected} decimalComma={decimalComma} settings={settings} />
      {state.ghost ? <Ghost layer={layer} state={state} decimalComma={decimalComma} settings={settings} look={look} /> : null}
      {state.typed ? <DrawFields layer={layer} session={session} typed={state.typed} box={box} decimalComma={decimalComma} settings={settings} look={look} /> : null}
      {state.dimEdit ? (
        <DimBox
          key={`${state.dimEdit.id ?? "new"}:${state.dimEdit.at.join(",")}`}
          layer={layer}
          session={session}
          edit={state.dimEdit}
          settings={settings}
          decimalComma={decimalComma}
          look={look}
          anchor={editingId ? (dimAnchors.find((a) => a.id === editingId) ?? null) : null}
          box={box}
        />
      ) : null}
    </div>
  );
}

/**
 * The constraint symbols at the geometry: one button per anchor the layer places, drawn two-tone (the identifying part of the glyph in
 * the constraint accent, which a notice or an error replaces on the button itself) with the state also told by the rim (constraint-badge.ts). A click
 * selects the constraint (Delete removes it, the session's key handling), there is no menu (the right button belongs to the view).
 * Hover goes both ways: the pointer (or the keyboard) on a symbol lights what it is about in the view (the layer's setRelated), and the pointer on a curve
 * or a point lights the symbols about it with a darker rim (the layer's hoveredId). Nothing here takes layout space.
 * The symbols are for selecting: while any other tool is active (drawing, dimensioning, constraining, modifying) they stay visible but let the pointer and the
 * clicks through to the geometry under them, and both highlights are off (see symbolsOperable).
 */
function ConstraintSymbols({
  layer,
  session,
  view,
  show,
  operable,
  selected,
  decimalComma,
  settings,
}: {
  layer: SketchLayer;
  session: SketchSession;
  view: SketchView;
  show: boolean;
  /** False while a tool other than selecting is active: the symbols are then only drawn. */
  operable: boolean;
  selected: ReadonlySet<string>;
  decimalComma: boolean;
  settings: DocumentSettings;
}) {
  const { t } = useI18n();
  // The anchor id of the symbol the pointer or the keyboard is on.
  const [on, setOn] = useState<string | null>(null);
  const release = useCallback((id: string) => setOn((cur) => (cur === id ? null : cur)), []);
  const anchors = show ? layer.constraintAnchors() : [];
  const constraints = new Map(view.constraints.map((c) => [c.id, c]));
  // A tool takes over: the symbol the pointer was on is forgotten at once (no leave event comes for a symbol that stops taking the pointer).
  const [wasOperable, setWasOperable] = useState(operable);
  if (wasOperable !== operable) {
    setWasOperable(operable);
    if (!operable) setOn(null);
  }
  const onConstraint = operable && on !== null && anchors.some((a) => a.id === on) ? constraints.get(constraintIdOfAnchor(on)) : undefined;
  // What the symbol is about, as one string so the effect below runs only when the list changes.
  const relatedKey = onConstraint ? onConstraint.refs.join("\u0000") : "";
  useEffect(() => {
    layer.setRelated?.(relatedKey === "" ? [] : relatedKey.split("\u0000"));
  }, [layer, relatedKey]);
  useEffect(() => () => layer.setRelated?.([]), [layer]);
  if (!show) return null;
  const hot = operable ? hotIds(layer.hoveredId?.() ?? null, view) : hotIds(null, view);
  return (
    <>
      {anchors.map((a) => {
        const id = constraintIdOfAnchor(a.id);
        const c = constraints.get(id);
        if (!c) return null;
        const look = badgeLook(c.state);
        const lit = isLitByHover(c, hot);
        return (
          <ConstraintSymbol
            key={a.id}
            anchor={a}
            kind={c.kind}
            look={look}
            lit={lit}
            operable={operable}
            selected={selected.has(id)}
            label={badgeLabel(t, describeElement(t, view, id, decimalComma, settings), c.state)}
            onSelect={() => session.select([id])}
            onEnter={() => setOn(a.id)}
            release={release}
          />
        );
      })}
    </>
  );
}

/**
 * One symbol. When it goes away while the pointer or the keyboard is on it (it is deleted, hidden, or the sketch changes under the pointer) no leave event
 * comes, so its cleanup lets the parent forget it, and the highlight in the view goes with it.
 */
function ConstraintSymbol({
  anchor,
  kind,
  look,
  lit,
  operable,
  selected,
  label,
  onSelect,
  onEnter,
  release,
}: {
  anchor: { id: string; x: number; y: number };
  kind: ConstraintKind;
  look: BadgeLook;
  lit: boolean;
  operable: boolean;
  selected: boolean;
  label: string;
  onSelect: () => void;
  onEnter: () => void;
  /** Lets the parent forget this symbol (by its anchor id); stable, so the cleanup below runs only when the symbol goes away. */
  release: (id: string) => void;
}) {
  const anchorId = anchor.id;
  useEffect(() => () => release(anchorId), [release, anchorId]);
  return (
    <button
      type="button"
      data-overlay=""
      data-testid={`constraint-${anchor.id}`}
      data-kind={kind}
      data-state={look}
      data-lit={lit || undefined}
      aria-label={label}
      aria-pressed={selected}
      // Not operable: no pointer (the geometry under it gets the hover and the clicks) and out of the tab order.
      data-operable={operable}
      tabIndex={operable ? undefined : -1}
      onClick={onSelect}
      onPointerEnter={onEnter}
      onPointerLeave={() => release(anchorId)}
      onFocus={onEnter}
      onBlur={() => release(anchorId)}
      style={{ left: anchor.x, top: anchor.y }}
      className={badgeClasses(look, selected, lit, operable)}
    >
      <Glyph name={constraintGlyph[kind] ?? "cFix"} size={18} />
      {look === "conflict" ? <span aria-hidden="true" data-testid="constraint-corner" className={BADGE_CORNER_CLASSES} /> : null}
    </button>
  );
}

function Ghost({ layer, state, decimalComma, settings, look }: { layer: SketchLayer; state: SessionState; decimalComma: boolean; settings: DocumentSettings; look: FieldLook }) {
  const g = state.ghost;
  if (!g) return null;
  const at = layer.toScreen(g.at[0], g.at[1]);
  return (
    <span
      aria-hidden="true"
      data-testid="dimension-ghost"
      data-look={look}
      style={{ left: at.x, top: at.y, ...(look === "tag" ? { height: FIELD_SIZE.tag.h } : {}) }}
      className={
        // The dimension that is placed follows the pointer: calm text on its line, or a grey label.
        look === "tag"
          ? "absolute flex -translate-x-1/2 -translate-y-1/2 items-center rounded-ctl bg-muted px-2.5 text-[13.5px] font-semibold whitespace-nowrap text-surface tabular-nums shadow-card"
          : cx(dimText, "text-[14px] text-fg")
      }
    >
      {dimensionText(g.dimKind, g.value, decimalComma, false, settings)}
    </span>
  );
}

/**
 * The sign before the number of a field that is not told by its unit alone: the diameter, and the two angles of the move tool (the direction of the shift,
 * the turn about the base point). Signs, not words, so they read the same in both languages; the accessible name of the field names it in words.
 */
const FIELD_SIGN: Readonly<Record<string, string | undefined>> = { diameter: "Ø", moveDirection: "∠", moveTurn: "↻" };

/** The width of the message under a value field and the room it may need; it wraps, so the height is a generous guess for the placement only. */
const MESSAGE: Size = { w: 260, h: 96 };

/** The size of the overlay's own box, kept up to date while the view is resized. */
function useBox(): [Size, (el: HTMLElement | null) => void] {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [size, setEl];
}

/**
 * The message under a value field: it wraps inside its own width, lies over the sketch (no layout space, so nothing moves
 * when it comes or goes) and flips to the other side near the view's edge. Dimension look: plain text in the view's colour;
 * tag look: a light card with the accent line of an error on its left edge.
 */
function Message({ children, id, spot, box, look }: { children: string; id: string; spot: FieldSpot; box: Size; look: FieldLook }) {
  const place = messageSpot(spot, FIELD_SIZE[look], box, MESSAGE);
  return (
    <div
      id={id}
      role="alert"
      data-look={look}
      style={place}
      className={cx(
        "pointer-events-none absolute w-[260px] text-[12px] leading-[1.4] font-medium text-error",
        look === "dimension" ? "rounded-sm bg-viewport px-2 py-1" : "overflow-hidden rounded-ctl bg-surface py-1.5 pr-2.5 pl-3.5 shadow-card",
      )}
    >
      {look === "tag" ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[2px] bg-error" /> : null}
      {children}
    </div>
  );
}

/**
 * Keeps the keyboard in the active field while typing is open. A field that still follows the pointer is selected, so the
 * next character replaces its value; a typed one gets the cursor behind its text. When typing ends the field lets go of
 * the focus, so the sketch keys (tool letters, Esc, Delete) work again.
 */
function useFocusField(typing: boolean, active: string, shown: readonly string[], locked: boolean) {
  const refs = useRef(new Map<string, HTMLInputElement>());
  const last = useRef<string | null>(null);
  const key = shown.join("\u0000");
  useEffect(() => {
    if (!typing) {
      last.current = null;
      for (const el of refs.current.values()) if (document.activeElement === el) el.blur();
      return;
    }
    const el = refs.current.get(active);
    if (!el) return;
    if (document.activeElement !== el) el.focus();
    if (!locked) {
      el.select();
    } else if (last.current !== active) {
      const end = el.value.length;
      el.setSelectionRange(end, end);
    }
    last.current = active;
  }, [typing, active, key, locked]);
  return refs;
}

/**
 * The value fields of the shape being drawn: from the first point on, one field per value, showing the current value
 * while the pointer moves. Look "dimension": the field sits on the dimension line the layer draws for it; look "tag":
 * beside its geometry with a leader line. A typed character overwrites the active field and locks that value; the others
 * keep following the pointer. The fields ignore the pointer (a click beside or under one is a click in the sketch).
 */
function DrawFields({
  layer,
  session,
  typed,
  box,
  decimalComma,
  settings,
  look,
}: {
  layer: SketchLayer;
  session: SketchSession;
  typed: NonNullable<SessionState["typed"]>;
  box: Size;
  decimalComma: boolean;
  settings: DocumentSettings;
  look: FieldLook;
}) {
  const { t } = useI18n();
  const size = FIELD_SIZE[look];
  // What follows the pointer is shown in the document unit; what the user typed stays exactly as typed.
  // A count is a whole number: no unit, no conversion, no decimals. A factor is a number without a unit, shown behind a "×".
  const shown = typed.fields.map((f) => (f.locked ? f.text : f.kind === "count" ? String(Math.round(f.live)) : f.kind === "angle" || f.kind === "factor" ? formatLive(f.live, decimalComma) : liveLengthText(f.live, settings, decimalComma)));
  const activeField = typed.fields.find((f) => f.id === typed.active);
  const refs = useFocusField(typed.typing, typed.active, shown, activeField?.locked ?? false);
  // A field that is emptied by hand shows its live value again (it follows the pointer, or its start value, until something is typed); the
  // value is selected then, so the next character replaces it instead of being added to it.
  const emptied = useRef(false);
  useEffect(() => {
    if (!emptied.current) return;
    emptied.current = false;
    const el = refs.current.get(typed.active);
    if (el && document.activeElement === el && !(activeField?.locked ?? false)) el.select();
  });
  const anchors = look === "dimension" ? layer.liveAnchors() : [];
  const spots: FieldSpot[] =
    look === "dimension"
      ? typed.fields.map((f) => {
          const a = anchors.find((x) => x.id === f.id);
          return a ? clampSpot({ x: a.x, y: a.y }, box, size, 6) : { x: Number.NaN, y: Number.NaN };
        })
      : placeFields(
          typed.fields.map((f) => {
            const from = layer.toScreen(f.at[0], f.at[1]);
            const to = layer.toScreen(f.at[0] + f.away[0], f.at[1] + f.away[1]);
            return { x: from.x, y: from.y, dx: to.x - from.x, dy: to.y - from.y, either: f.either };
          }),
          box,
          size,
        );
  // A text that does not read as a value (error) or a value the tool cannot use (note: its refusal code with the numbers it names) is the same to
  // the eye: the field is red, aria-invalid and the message (one place, reserved over the sketch) says why.
  const failing = typed.fields.findIndex((f) => f.error || f.note);
  const failed = failing >= 0 ? typed.fields[failing] : undefined;
  const failedText = failed?.error ? fieldErrorText(t, failed.error, failed.kind, decimalComma) : failed?.note ? t(`sketch.reject.invalidCode.${failed.note.code}`, failed.note.params) : null;
  return (
    <div data-testid="typed-fields" data-look={look} data-typing={typed.typing || undefined} className="pointer-events-none absolute inset-0">
      {look === "tag" ? (
        // The thin leader line from each label to the point of the geometry it measures.
        <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
          {typed.fields.map((f, i) => {
            const spot = spots[i]!;
            const from = layer.toScreen(f.at[0], f.at[1]);
            const colour = f.error || f.note ? "stroke-error fill-error" : f.id === typed.active ? "stroke-primary fill-primary" : "stroke-muted fill-muted";
            return (
              <g key={f.id} data-testid={`leader-${f.id}`} className={colour}>
                <line x1={from.x} y1={from.y} x2={spot.x} y2={spot.y} strokeWidth={1} />
                <circle cx={from.x} cy={from.y} r={3} strokeWidth={0} />
              </g>
            );
          })}
        </svg>
      ) : null}
      {typed.fields.map((f, i) => {
        const spot = spots[i]!;
        // A value without a place yet (the layer has not drawn its dimension): nothing to show.
        if (!Number.isFinite(spot.x) || !Number.isFinite(spot.y)) return null;
        const active = f.id === typed.active;
        return (
          <div key={f.id} style={{ left: spot.x - size.w / 2, top: spot.y - size.h / 2, width: size.w }} className="absolute">
            <ValueField
              data-testid={`typed-${f.id}`}
              inputRef={(el) => {
                if (el) refs.current.set(f.id, el);
                else refs.current.delete(f.id);
              }}
              label={t(`sketch.typed.${f.id as "length"}`)}
              unit={f.kind === "count" || f.kind === "factor" ? "" : f.kind === "angle" ? "°" : unitLabelOf(settings)}
              {...(FIELD_SIGN[f.id] !== undefined ? { prefix: FIELD_SIGN[f.id] } : f.kind === "factor" ? { prefix: "×" } : {})}
              look={look}
              value={shown[i]!}
              active={active}
              invalid={f.error !== null || f.note !== null}
              changed={f.changed}
              readOnly={!typed.typing}
              tabIndex={-1}
              aria-describedby={f.error || f.note ? "typed-error" : undefined}
              onChange={(text) => {
                if (text === "") emptied.current = true;
                session.setTyped(f.id, text);
              }}
              onFocus={() => session.focusTyped(f.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void session.commitTyped();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  session.escape();
                } else if (e.key === "Tab" && typed.fields.length > 1) {
                  e.preventDefault();
                  session.nextTyped();
                }
              }}
            />
          </div>
        );
      })}
      {failedText !== null && Number.isFinite(spots[failing]!.x) ? (
        <Message id="typed-error" spot={spots[failing]!} box={box} look={look}>
          {failedText}
        </Message>
      ) : null}
    </div>
  );
}

function DimBox({
  layer,
  session,
  edit,
  anchor,
  box,
  settings,
  decimalComma,
  look,
}: {
  layer: SketchLayer;
  session: SketchSession;
  edit: DimEditState;
  anchor: { x: number; y: number } | null;
  box: Size;
  settings: DocumentSettings;
  decimalComma: boolean;
  look: FieldLook;
}) {
  const { t } = useI18n();
  const at = anchor ?? layer.toScreen(edit.at[0], edit.at[1]);
  const first = useRef(true);
  const name = t(`sketch.dim.${edit.dimKind}`);
  // With the names of the document the box also takes a formula; its size is the one of every value field.
  const names = session.dimNames();
  const size = FIELD_SIZE[look];
  const spot = clampSpot(at, box, size, 6);
  return (
    <>
      <div data-overlay="" data-testid="dim-box" style={{ left: spot.x - size.w / 2, top: spot.y - size.h / 2, width: size.w }} className="pointer-events-auto absolute">
        <ValueField
          data-testid="dim-input"
          inputRef={(el) => {
            // Focused once when the box opens, the whole value selected so typing replaces it.
            if (el && first.current) {
              first.current = false;
              el.focus();
              el.select();
            }
          }}
          label={t("sketch.overlay.inputLabel", { name })}
          unit={edit.unit === "deg" ? "°" : unitLabelOf(settings)}
          {...(edit.dimKind === "diameter" ? { prefix: "Ø" } : edit.dimKind === "radius" ? { prefix: "R" } : {})}
          look={look}
          value={edit.text}
          active
          invalid={edit.error !== null}
          {...(names ? { names } : {})}
          aria-describedby={edit.error ? "dim-error" : undefined}
          onChange={(text) => session.setDimText(text)}
          onBlur={() => session.cancelDimEdit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void session.commitDimEdit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              session.cancelDimEdit();
            }
          }}
        />
      </div>
      {edit.error ? (
        <Message id="dim-error" spot={spot} box={box} look={look}>
          {quantityErrorText(t, edit.error, edit.quantity, decimalComma)}
        </Message>
      ) : null}
    </>
  );
}

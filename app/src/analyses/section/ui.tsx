// The properties of a section entry (what is cut, the plane, its distance, the side that is hidden, the closed cut, the exact area) and what lies over the 3D
// view while it is selected: the frame of the plane with its two arrows (solid towards the shown side, hollow towards the hidden side) and, only while one of them is
// in use, the value at its tip. Dragging only moves the picture; letting go stores the value as one undo step, and only then the engine is asked for the area. Esc or the
// right button during a drag puts the plane back.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { measuredNumber } from "../../document/measured.ts";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import { unitLabelOf } from "../../document/display.ts";
import { useT } from "../../i18n/runtime.ts";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import { cameraBasis } from "../../viewport/camera.ts";
import { add, scale, type Vec3 } from "../../viewport/math.ts";
import { SECTION_ARROW_PX, sectionCentre, sectionSign, settledOffset } from "../../viewport/section-handle.ts";
import type { SectionHandle, SectionSide, Viewport } from "../../viewport/types.ts";
import { planeOfRef } from "../common/geometry.ts";
import { numberText, readNumber, type NumberRule } from "../common/number-field.ts";
import { BodiesTargetRow, GeomRow, NumberRow, Row } from "../common/rows.tsx";
import { defineAnalysisUi, type AnalysisActiveProps, type AnalysisRowsProps } from "../ui-types.ts";
import { draggedOffset, handleOf, type SectionFacts } from "./content.ts";

type Props = AnalysisRowsProps<"section">;

const OFFSET: NumberRule = { kind: "length", min: -MAX_MODEL_EXTENT_MM, max: MAX_MODEL_EXTENT_MM };

const SectionTarget = (props: Props) => <BodiesTargetRow {...props} choices={["component", "all"]} />;

function SectionSettings(props: Props) {
  const t = useT();
  const { entry, onSettings, onPreview } = props;
  return (
    <>
      <GeomRow props={props} label={t("main.analysis.section.plane")} value={entry.plane} found={planeOfRef(props, entry.plane) !== null} pick="plane" freeText={t("main.analysis.section.freePlane")} />
      <NumberRow
        props={props}
        label={t("main.analysis.section.offset")}
        rule={OFFSET}
        value={entry.offset}
        testId="analysis-section-offset"
        onValue={(offset) => void onSettings({ offset })}
        onTyping={(offset) => onPreview(offset === null ? null : { offset })}
      />
      <Row label="">
        <Checkbox checked={entry.flip} onChange={(flip) => void onSettings({ flip })} label={t("main.analysis.section.flip")} tone="text" data-testid="analysis-section-flip" />
      </Row>
      <Row label="">
        <Checkbox checked={entry.showCap} onChange={(showCap) => void onSettings({ showCap })} label={t("main.analysis.section.showCap")} tone="text" data-testid="analysis-section-cap" />
      </Row>
    </>
  );
}

/** The exact area of the cut, of each body and together. The block keeps the height of three lines, so nothing moves while a value is being computed. */
function SectionArea({ status, doc, decimalComma }: Props) {
  const t = useT();
  const facts = status.facts as SectionFacts | undefined;
  const unit = `${unitLabelOf(doc.settings)}²`;
  const text = (mm2: number): string => measuredNumber("area", mm2, { settings: doc.settings, decimalComma });
  const line = (key: string, label: string, value: string, strong = false) => (
    <div key={key} data-testid="analysis-section-area-row" className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-2 text-[12px] leading-[18px]">
      <span className="truncate text-muted">{label}</span>
      <span className={strong ? "mono text-right font-semibold" : "mono text-right font-medium"}>{value}</span>
      <span className="min-w-[28px] text-[11px] text-muted">{value === "–" ? "" : unit}</span>
    </div>
  );
  const note = !facts ? t("main.analysis.section.areaNone") : facts.state === "computing" ? t("main.analysis.section.areaComputing") : facts.state === "failed" ? t("main.analysis.section.areaFailed") : facts.areas.length === 0 ? t("main.analysis.section.areaMissed") : null;
  return (
    <div className="border-t border-line px-3.5 pt-2 pb-1.5" data-testid="analysis-section-area" data-state={facts?.state ?? "none"}>
      <div className="mb-1 text-[12px] font-semibold">{t("main.analysis.section.area")}</div>
      <div className="min-h-[54px]">
        {note !== null || !facts ? (
          <div className="text-[12px] leading-[18px] text-muted">{note}</div>
        ) : (
          <>
            {facts.areas.map((a) => line(a.body, a.pieces > 1 ? t("main.analysis.section.areaPieces", { name: a.name, count: a.pieces }) : a.name, a.failed ? "–" : text(a.area), facts.areas.length === 1))}
            {facts.areas.length > 1 ? line("total", t("main.analysis.section.areaTotal"), text(facts.total), true) : null}
            {facts.areas.some((a) => a.failed) ? <div className="text-[11.5px] leading-[16px] text-muted">{t("main.analysis.section.areaPartly")}</div> : null}
          </>
        )}
      </div>
    </div>
  );
}

/** How far beyond the tip of the arrow the middle of the value field lies, CSS px. */
const FIELD_GAP_PX = { x: 70, y: 24 };
/** The middle of the field stays this far inside the view (half its size and a little more), CSS px. */
const FIELD_INSET_PX = { x: 64, y: 22 };

/** How long the field stays after the pointer has left the arrow, so the pointer can get from the arrow to the field (ms). */
const LINGER_MS = 700;

/** Where the value field stands (client px): beyond the tip of the arrow in use, on the side it points to, and inside its view. Null while the arrow is not in the picture. */
function fieldPlace(viewport: Viewport, h: SectionHandle, side: SectionSide): { x: number; y: number } | null {
  const box = viewport.sectionBox();
  const centre = sectionCentre(h);
  const from = box && viewport.worldToClient(centre);
  if (!from || from.x < box.left || from.x > box.right || from.y < box.top || from.y > box.bottom) return null;
  const right = cameraBasis(viewport.getView()).right;
  // The size of a pixel at the plane, measured there: a step of a thousandth of the frame to the side.
  const step = Math.max(h.half[0], h.half[1]) / 1000;
  const beside = viewport.worldToClient(add(centre, scale(right, step)));
  if (!beside) return null;
  const pxPerMm = Math.hypot(beside.x - from.x, beside.y - from.y) / step;
  const tip = pxPerMm > 0 ? viewport.worldToClient(add(centre, scale(h.normal, (sectionSign(h, side) * SECTION_ARROW_PX.length) / pxPerMm)) satisfies Vec3) : null;
  if (!tip) return null;
  const dx = tip.x - from.x, dy = tip.y - from.y;
  const length = Math.hypot(dx, dy);
  // An arrow that points at the eye has no side on the screen: the field stands above the middle of the plane then.
  const at = length < 8 ? { x: from.x, y: from.y - FIELD_GAP_PX.y } : { x: tip.x + (dx / length) * FIELD_GAP_PX.x, y: tip.y + (dy / length) * FIELD_GAP_PX.y };
  const inside = (value: number, low: number, high: number, inset: number) => Math.min(Math.max(value, low + inset), Math.max(low + inset, high - inset));
  return { x: inside(at.x, box.left, box.right, FIELD_INSET_PX.x), y: inside(at.y, box.top, box.bottom, FIELD_INSET_PX.y) };
}

/**
 * The frame and the arrow at an offset. Its size and place do not depend on the offset, so a drag does not go through the bodies again. There is no plane to
 * move while a dialog previews a step: the bodies that are shown are not the document's then.
 */
function useHandle(doc: Props["doc"], view: Props["view"], entry: Props["entry"], activePlace: string | undefined, offset: number): SectionHandle | null {
  const still = useMemo(() => (view.purpose === "preview" ? null : handleOf({ doc, view, ...(activePlace === undefined ? {} : { activePlace }) }, entry)), [doc, view, entry, activePlace]);
  return useMemo(() => still && { ...still, offset }, [still, offset]);
}

function SectionActive(props: AnalysisActiveProps<"section">) {
  const t = useT();
  const { entry, doc, view, viewport, decimalComma, onSettings, onPreview } = props;
  const layer = useRef<HTMLDivElement>(null);
  /** The offset that is being dragged (or just let go and not stored yet); null: the document's. */
  const [dragged, setDragged] = useState<number | null>(null);
  /** The text being typed into the field in the view; null: it shows the offset. */
  const [typed, setTyped] = useState<string | null>(null);
  /** The arrow in use: under the pointer or dragged (the field belongs to it), and whether the pointer is on it or on the field. The field is only there while one is in use. */
  const [side, setSide] = useState<SectionSide>("hidden");
  const [near, setNear] = useState(false);
  const linger = useRef(0);
  const keep = useCallback((next?: SectionSide) => {
    window.clearTimeout(linger.current);
    if (next) setSide(next);
    setNear(true);
  }, []);
  const release = useCallback(() => {
    window.clearTimeout(linger.current);
    linger.current = window.setTimeout(() => setNear(false), LINGER_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(linger.current), []);
  const world = { settings: doc.settings, decimalComma };
  const read = typed === null ? null : readNumber(t, OFFSET, typed, world);
  const offset = dragged ?? (read?.ok ? read.value : entry.offset);

  const handle = useHandle(doc, view, entry, props.activePlace, offset);
  const latest = useRef({ handle, entry, settings: doc.settings, side });
  useEffect(() => {
    latest.current = { handle, entry, settings: doc.settings, side };
  });

  useEffect(() => viewport.setSectionHandle(handle), [viewport, handle]);
  useEffect(() => () => viewport.setSectionHandle(null), [viewport]);

  const store = useCallback(
    async (next: number) => {
      // Nothing changed: no undo step, and the picture goes back to the document's.
      const outcome = next === latest.current.entry.offset ? null : await onSettings({ offset: next });
      if (outcome !== "done") onPreview(null);
      setDragged(null);
    },
    [onSettings, onPreview],
  );

  // The drag is told to the callbacks of this render's entry: an edit of the entry from elsewhere ends the preview by itself.
  useEffect(
    () =>
      viewport.on("sectionHandle", (value, phase, arrow) => {
        // A click on the arrow and a drag that comes back to its start keep the offset as it is stored.
        const next = settledOffset(value, latest.current.entry.offset, (mm) => draggedOffset(mm, latest.current.settings));
        if (phase === "cancel") {
          setDragged(null);
          onPreview(null);
          return;
        }
        if (phase === "start") {
          setTyped(null);
          keep(arrow);
          return;
        }
        setDragged(next);
        onPreview({ offset: next });
        if (phase === "end") void store(next);
      }),
    [viewport, onPreview, store, keep],
  );
  useEffect(() => viewport.on("sectionArrow", (arrow) => (arrow ? keep(arrow) : release())), [viewport, keep, release]);

  // ---- the value at the tip of the arrow ------------------------------------------------------------------------------------------
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);
  const put = useCallback(() => {
    const el = layer.current;
    const h = latest.current.handle;
    const at = el && h ? fieldPlace(viewport, h, latest.current.side) : null;
    const box = el?.getBoundingClientRect();
    const next = at && box ? { x: Math.round(at.x - box.left), y: Math.round(at.y - box.top) } : null;
    setPlace((old) => (old?.x === next?.x && old?.y === next?.y ? old : next));
  }, [viewport]);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const off = viewport.on("view", put);
    const observer = new ResizeObserver(put);
    observer.observe(el);
    return () => {
      off();
      observer.disconnect();
    };
  }, [viewport, put]);
  useEffect(() => put(), [put, handle, side]);

  const shown = numberText(OFFSET, offset, world);
  const finish = () => {
    if (read?.ok && typed !== numberText(OFFSET, entry.offset, world)) void store(read.value);
    else onPreview(null);
    setTyped(null);
  };
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="section-layer" data-placed={place !== null}>
      {handle && place && (near || dragged !== null || typed !== null) ? (
        <div
          data-overlay=""
          data-testid="section-value"
          data-side={side}
          className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: place.x, top: place.y }}
          onPointerEnter={() => keep()}
          onPointerLeave={release}
        >
          <ValueField
            value={typed ?? shown}
            unit={unitLabelOf(doc.settings)}
            label={t("main.analysis.section.offset")}
            active={typed !== null}
            invalid={read?.ok === false}
            title={read?.ok === false ? read.message : undefined}
            onChange={(text) => {
              setTyped(text);
              const next = readNumber(t, OFFSET, text, world);
              onPreview(next.ok ? { offset: next.value } : null);
            }}
            onFocus={(event) => {
              setTyped(shown);
              event.currentTarget.select();
            }}
            onBlur={() => typed !== null && finish()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setTyped(null);
                onPreview(null);
                // Left without a text being typed, so nothing is stored (onBlur).
                requestAnimationFrame(() => layer.current?.querySelector("input")?.blur());
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export default defineAnalysisUi<"section">({ kind: "section", Target: SectionTarget, Settings: SectionSettings, More: SectionArea, Active: SectionActive });

// The ring menu as it is drawn (roadmap 1.3, E138, mockup variant 2 "Sechs Symbole, Liste unten"): a ring of icon fields with a repeat button in its centre,
// the name of the field under the pointer on a tag under the ring, and the list of the context below that. It is drawn into the page's body at window
// coordinates and takes no layout space. Everything about when it opens, what the pointer and the keys do is in use-ring-menu.tsx; this file only
// draws what it is given and reports where the pointer is and what was clicked.
//
// Colours only from the theme tokens. The ring floats over the 3D view, so its fields are opaque surface with a muted outline; the field under the
// pointer (or the key) takes the primary tint, the primary outline and a 3 px primary arc at its outer edge. An entry that cannot be used stays in
// place, paler, and says why on the tag (a field) or in its own row (a list entry); it is never a browser tooltip.
import { forwardRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../../i18n/runtime.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { KeyCap } from "../../../ui/KeyCap.tsx";
import { RING_GAP_DEG, RING_INNER_PX, RING_LIST_WIDTH_PX, RING_OUTER_PX, listHeight, sameTarget, sectorCentreDeg, type Point, type RingContent, type RingPlace, type RingRow, type RingTarget } from "./ring-model.ts";

const R = RING_OUTER_PX + 4;
const ICON_PX = 24;

const rad = (deg: number) => (deg * Math.PI) / 180;
const pt = (r: number, deg: number): [number, number] => [r * Math.cos(rad(deg)), r * Math.sin(rad(deg))];
const f1 = (n: number) => Math.round(n * 10) / 10;

/** The outline of one field of the ring: from the inner to the outer radius between two angles (0 at the right, clockwise). */
function sectorPath(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = pt(r0, a0);
  const [x1, y1] = pt(r1, a0);
  const [x2, y2] = pt(r1, a1);
  const [x3, y3] = pt(r0, a1);
  return `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}A${r1} ${r1} 0 0 1 ${f1(x2)} ${f1(y2)}L${f1(x3)} ${f1(y3)}A${r0} ${r0} 0 0 0 ${f1(x0)} ${f1(y0)}Z`;
}

const itemId = (target: RingTarget): string => (target.kind === "field" ? `ring-field-${target.index}` : target.kind === "centre" ? "ring-centre" : target.kind === "row" ? `ring-row-${target.id}` : "ring-none");

export interface RingMenuProps {
  content: RingContent;
  place: RingPlace;
  /** The entry under the pointer or the key; null: none. */
  active: RingTarget | null;
  /** The right button is still down: the pointer is followed from outside (use-ring-menu.tsx), so the drawing takes no hover of its own. */
  held: boolean;
  onHover: (target: RingTarget | null) => void;
  onChoose: (target: RingTarget) => void;
}

/** The ring itself, with the root that holds the focus while it is open. */
export const RingMenu = forwardRef<HTMLDivElement, RingMenuProps>(function RingMenu({ content, place, active, held, onHover, onChoose }, root) {
  const t = useT();
  const { centre, list } = place;
  const count = content.fields.length;
  const step = 360 / count;
  const on = (target: RingTarget) => sameTarget(active, target);
  const hover = (target: RingTarget) => (held ? undefined : () => onHover(target));
  const leave = held ? undefined : () => onHover(null);
  const activeField = active?.kind === "field" ? (content.fields[active.index] ?? null) : null;
  const tagReason = active?.kind === "centre" ? content.repeat.unavailable : (activeField?.unavailable ?? null);
  const listName = content.head ? t("main.ring.listLabel", { name: content.head.name }) : t("main.ring.listLabelSketch");

  return createPortal(
    <div
      ref={root}
      role="menu"
      tabIndex={-1}
      aria-label={t("main.ring.label")}
      aria-activedescendant={active && active.kind !== "none" ? itemId(active) : undefined}
      data-testid="ring-menu"
      data-context={content.context}
      data-held={held ? "" : undefined}
      onContextMenu={(event) => event.preventDefault()}
      // The root only carries the focus and the roles; it takes no pointer, so a click beside the ring reaches the view (and closes the ring).
      className="pointer-events-none fixed inset-0 z-[90] text-fg outline-none"
    >
      <svg
        data-testid="ring-svg"
        width={2 * R}
        height={2 * R}
        viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`}
        style={{ position: "absolute", left: centre.x - R, top: centre.y - R, overflow: "visible", filter: "drop-shadow(0 5px 12px rgba(8, 20, 32, 0.18))", pointerEvents: "none" }}
      >
        {content.fields.map((field, k) => {
          const target: RingTarget = { kind: "field", index: k };
          const hot = on(target);
          const c = -90 + sectorCentreDeg(k, count);
          const a0 = c - step / 2 + RING_GAP_DEG / 2;
          const a1 = c + step / 2 - RING_GAP_DEG / 2;
          const [ix, iy] = pt((RING_INNER_PX + RING_OUTER_PX) / 2, c);
          const [ax0, ay0] = pt(RING_OUTER_PX - 1.5, a0 + 1.4);
          const [ax1, ay1] = pt(RING_OUTER_PX - 1.5, a1 - 1.4);
          const unavailable = field.unavailable !== null;
          return (
            <g key={field.id}>
              <path
                id={itemId(target)}
                role="menuitem"
                aria-label={unavailable ? t("main.ring.unavailableName", { name: field.label, reason: field.unavailable ?? "" }) : field.label}
                aria-disabled={unavailable || undefined}
                data-testid={`ring-field-${field.id}`}
                data-active={hot ? "" : undefined}
                data-unavailable={unavailable ? "" : undefined}
                d={sectorPath(RING_INNER_PX, RING_OUTER_PX, a0, a1)}
                onPointerEnter={hover(target)}
                onPointerLeave={leave}
                onClick={() => onChoose(target)}
                style={{ fill: `var(--c-${hot ? "primary-soft" : "surface"})`, stroke: `var(--c-${hot ? "primary" : "line-strong"})`, strokeWidth: 1, pointerEvents: "all", cursor: unavailable ? "default" : "pointer" }}
              />
              {hot ? <path d={`M${f1(ax0)} ${f1(ay0)}A${RING_OUTER_PX - 1.5} ${RING_OUTER_PX - 1.5} 0 0 1 ${f1(ax1)} ${f1(ay1)}`} style={{ fill: "none", stroke: "var(--c-primary)", strokeWidth: 3, pointerEvents: "none" }} /> : null}
              <Glyph name={field.glyph} size={ICON_PX} x={f1(ix - ICON_PX / 2)} y={f1(iy - ICON_PX / 2)} style={{ color: `var(--c-${hot ? "primary" : "muted"})`, opacity: unavailable ? 0.5 : 1, pointerEvents: "none" }} />
            </g>
          );
        })}
        <circle r={RING_OUTER_PX + 0.5} style={{ fill: "none", stroke: "var(--c-muted)", pointerEvents: "none" }} />
        <circle
          id={itemId({ kind: "centre" })}
          role="menuitem"
          aria-label={content.repeat.unavailable !== null ? t("main.ring.unavailableName", { name: t("main.ring.centre"), reason: content.repeat.unavailable }) : t("main.ring.centre")}
          aria-disabled={content.repeat.unavailable !== null || undefined}
          data-testid="ring-centre"
          data-active={on({ kind: "centre" }) ? "" : undefined}
          data-unavailable={content.repeat.unavailable !== null ? "" : undefined}
          r={RING_INNER_PX - 1}
          onPointerEnter={hover({ kind: "centre" })}
          onPointerLeave={leave}
          onClick={() => onChoose({ kind: "centre" })}
          style={{ fill: `var(--c-${on({ kind: "centre" }) ? "primary-soft" : "surface"})`, stroke: `var(--c-${on({ kind: "centre" }) ? "primary" : "line-strong"})`, pointerEvents: "all", cursor: content.repeat.unavailable !== null ? "default" : "pointer" }}
        />
        <Glyph name="repeat" size={22} x={-11} y={-11} style={{ color: `var(--c-${on({ kind: "centre" }) ? "primary" : "muted"})`, opacity: content.repeat.unavailable !== null ? 0.5 : 1, pointerEvents: "none" }} />
      </svg>

      {/* The name of the field under the pointer (and why it cannot be used, in full). It lies over the top of the list, which nobody reads while the pointer is on the ring. */}
      {active && active.kind !== "row" && active.kind !== "none" ? (
        <div
          data-testid="ring-tag"
          role="status"
          style={{ left: centre.x, top: centre.y + R + 6, maxWidth: RING_LIST_WIDTH_PX + 30 }}
          className="absolute z-[2] w-max -translate-x-1/2 rounded-ctl border border-primary bg-surface px-2.5 py-1 text-[13px] font-semibold shadow-dialog"
        >
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="text-[17px] text-primary">
              <Glyph name={active.kind === "centre" ? "repeat" : (activeField?.glyph ?? "repeat")} />
            </span>
            <span data-testid="ring-tag-name">{active.kind === "centre" ? t("main.ring.centre") : (activeField?.label ?? "")}</span>
            {active.kind !== "centre" && activeField?.keys ? <KeyCap data-testid="ring-tag-key">{activeField.keys}</KeyCap> : null}
            {active.kind === "centre" && content.repeat.label !== null ? <span className="font-medium text-muted">{content.repeat.label}</span> : null}
          </span>
          {tagReason !== null ? (
            <span data-testid="ring-tag-reason" className="mt-0.5 block text-[12px] leading-[1.35] font-medium whitespace-normal text-muted">
              {tagReason}
            </span>
          ) : active.kind === "centre" ? (
            <span className="mt-0.5 block text-[12px] leading-[1.35] font-medium text-muted">{t("main.ring.centreKey")}</span>
          ) : null}
        </div>
      ) : null}

      {list ? (
        <div
          data-testid="ring-list"
          role="group"
          aria-label={listName}
          style={{ left: list.left, top: list.top, width: RING_LIST_WIDTH_PX, minHeight: listHeight(content) }}
          className="pointer-events-auto absolute z-[1] overflow-hidden rounded-ctl border border-muted bg-surface py-1 text-[13px] font-medium shadow-dialog"
        >
          {content.head ? (
            <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-1 text-[11.5px] font-semibold text-muted">
              <b className="min-w-0 font-semibold text-fg" data-testid="ring-list-name">
                {content.head.name}
              </b>
              <span>{content.head.kind}</span>
            </div>
          ) : null}
          {content.rows.map((row) => (
            <Row key={row.id} row={row} hot={on({ kind: "row", id: row.id })} held={held} onHover={onHover} onChoose={onChoose} />
          ))}
        </div>
      ) : null}
    </div>,
    document.body,
  );
});

function Row({ row, hot, held, onHover, onChoose }: { row: RingRow; hot: boolean; held: boolean; onHover: (target: RingTarget | null) => void; onChoose: (target: RingTarget) => void }) {
  const t = useT();
  const target: RingTarget = { kind: "row", id: row.id };
  const unavailable = row.unavailable !== null;
  return (
    <>
      {row.separator ? <div role="separator" className="my-1 h-px bg-line" /> : null}
      <button
        type="button"
        id={itemId(target)}
        role="menuitem"
        tabIndex={-1}
        aria-haspopup={row.submenu ? "menu" : undefined}
        aria-disabled={unavailable || undefined}
        aria-label={unavailable ? t("main.ring.unavailableName", { name: row.label, reason: row.unavailable ?? "" }) : undefined}
        data-ring-row={row.id}
        data-testid={`ring-row-${row.id}`}
        data-active={hot ? "" : undefined}
        data-unavailable={unavailable ? "" : undefined}
        onPointerEnter={held ? undefined : () => onHover(target)}
        onPointerLeave={held ? undefined : () => onHover(null)}
        onClick={() => onChoose(target)}
        className={cx(
          "relative flex w-full items-center gap-2.5 px-3 py-1 text-left",
          unavailable ? "min-h-[52px] cursor-default items-start" : "min-h-8 cursor-pointer",
          hot ? "bg-primary-soft font-semibold" : "",
        )}
      >
        {hot ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
        <span aria-hidden="true" className={cx("mt-px text-[18px]", hot ? "text-primary" : "text-muted", unavailable && "opacity-60")}>
          <Glyph name={row.glyph} />
        </span>
        <span className={cx("min-w-0 flex-1", unavailable && "text-muted")}>
          {row.label}
          {unavailable ? <small className="block text-[11.5px] leading-[1.3] font-normal whitespace-normal text-muted">{row.unavailable}</small> : null}
        </span>
        {row.value ? <span className="mono text-xs font-semibold text-muted">{row.value}</span> : null}
        {row.keys ? <KeyCap>{row.keys}</KeyCap> : null}
        {row.submenu ? (
          <span aria-hidden="true" className="text-[15px] text-muted">
            <Glyph name="chevronRight" />
          </span>
        ) : null}
      </button>
    </>
  );
}

/** What a quick stroke shows while the right button moves: a thin line from where it went down and, at the pointer, the name of the entry it would take. */
export function RingStroke({ from, to, glyph, label, reason }: { from: Point; to: Point; glyph: RingContent["fields"][number]["glyph"]; label: string; reason: string | null }) {
  const left = Math.min(to.x + 14, window.innerWidth - 290);
  const place: CSSProperties = { left: Math.max(8, left), top: Math.min(to.y + 12, window.innerHeight - 60) };
  return createPortal(
    <div data-testid="ring-stroke" className="pointer-events-none fixed inset-0 z-[90] text-fg">
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ stroke: "var(--c-primary)", strokeWidth: 2, strokeLinecap: "round" }} />
      </svg>
      <div style={{ ...place, maxWidth: 270 }} className="absolute w-max rounded-ctl border border-primary bg-surface px-2.5 py-1 text-[13px] font-semibold shadow-dialog">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="text-[17px] text-primary">
            <Glyph name={glyph} />
          </span>
          <span data-testid="ring-stroke-name">{label}</span>
        </span>
        {reason !== null ? <span className="mt-0.5 block text-[12px] leading-[1.35] font-medium whitespace-normal text-muted">{reason}</span> : null}
      </div>
    </div>,
    document.body,
  );
}

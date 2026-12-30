// Over the sheet: the tables of holes and the signs at changed places. A click chooses one (in a table also the row), a drag moves it, the arrow keys move the chosen
// one, and its small card says what can be done. Rows of a table that changed or whose hole is gone are tinted like a dimension in that state.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DrawingSheet } from "../../../../document/types.ts";
import { revisionMarkPoint } from "../../../../drawing/revision-marks.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { SceneBox, SheetScene } from "../../../../drawing/types.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import { barButton, barLink, barSeparator, FloatBar } from "../small/FloatBar.tsx";
import type { ByHand } from "../by-hand/use-by-hand.ts";
import { RowPicker } from "./RowPicker.tsx";

const ACCENT = "#1f75ae";
/** The arrows move a chosen thing by this much, with Shift by ten times as much, in mm of paper. */
const KEY_STEP = 1;
/** A sign is small: this much room around it takes the click too, and keeps the outline of the choice off its sides, in mm of paper. */
const SIGN_ROOM = 1;
const roomed = (box: SceneBox): SceneBox => ({ x: box.x - SIGN_ROOM, y: box.y - SIGN_ROOM, width: box.width + 2 * SIGN_ROOM, height: box.height + 2 * SIGN_ROOM });
const hitClass = "fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";

export interface SheetThingsProps {
  byHand: ByHand;
  scene: SheetScene;
  sheet: DrawingSheet;
  /** Pixels per mm of paper. */
  k: number;
  /** Panning, zooming or a tool is on: nothing here is taken. */
  off: boolean;
}

type Kind = "holeTable" | "revisionMark";

interface Drag {
  readonly pointer: number;
  readonly kind: Kind;
  readonly id: string;
  readonly row: number | undefined;
  readonly x: number;
  readonly y: number;
  readonly moving: boolean;
  readonly by: FlatPoint;
}

export function SheetThings({ byHand, scene, sheet, k, off }: SheetThingsProps) {
  const t = useT();
  const press = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const tables = [...(scene.holeTables ?? [])];
  const signs = [...(scene.revisionMarks ?? [])];
  if (!tables.length && !signs.length) return null;
  const { choice, tool } = byHand;
  const events = off || tool ? "none" : "all";

  /** The numbers at the holes: a click on one chooses its row. */
  const numbers = scene.marks.flatMap((m) => {
    if (m.kind !== "stroke" || m.owner.kind !== "holeTable" || m.owner.number === undefined) return [];
    const circle = m.curves[0];
    return circle?.kind === "circle" ? [{ id: m.owner.id, number: m.owner.number, centre: circle.center, r: circle.radius }] : [];
  });
  const stateOf = (id: string, number: number) => scene.holeTables?.get(id)?.rows.find((r) => r.number === number)?.state;

  const move = (kind: Kind, id: string, by: FlatPoint) => {
    if (kind === "holeTable") {
      const own = sheet.holeTables?.find((x) => x.id === id);
      if (own) void byHand.run("drawing.holeTable.move", { table: id, to: { x: own.place.x + by.x, y: own.place.y + by.y } });
    } else {
      const own = sheet.revisionMarks?.find((x) => x.id === id);
      const at = own && revisionMarkPoint(own, scene.views);
      if (at) void byHand.run("drawing.revisionMark.set", { mark: id, at: { x: at.x + by.x, y: at.y + by.y } });
    }
  };

  const handlers = (kind: Kind, id: string, row?: number) => ({
    onPointerDown: (event: PointerEvent<SVGElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      press.current = { pointer: event.pointerId, kind, id, row, x: event.clientX, y: event.clientY, moving: false, by: { x: 0, y: 0 } };
    },
    onPointerMove: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
      press.current = { ...p, moving: true, by: { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k } };
      setDrag(press.current);
    },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      event.stopPropagation();
      press.current = null;
      setDrag(null);
      byHand.choose({ kind: p.kind, id: p.id, ...(p.moving || p.row === undefined ? {} : { row: p.row }) });
      if (p.moving) move(p.kind, p.id, p.by);
    },
    onPointerCancel: () => {
      press.current = null;
      setDrag(null);
    },
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const chosen = choice?.kind === kind && choice.id === id;
      const way = arrowWay(event.key);
      if (event.key === "Enter" || event.key === " ") byHand.choose({ kind, id, ...(row === undefined ? {} : { row }) });
      else if (way && chosen) {
        const step = event.shiftKey ? 10 * KEY_STEP : KEY_STEP;
        move(kind, id, { x: way.x * step, y: way.y * step });
      } else return;
      event.preventDefault();
      event.stopPropagation();
    },
  });

  const hit = (kind: Kind, id: string, label: string, testId: string, row?: number) => ({
    tabIndex: off || tool ? -1 : 0,
    role: "button",
    "aria-label": label,
    "aria-pressed": choice?.kind === kind && choice.id === id && choice.row === row,
    "data-testid": testId,
    className: cx(hitClass, "cursor-pointer"),
    style: { pointerEvents: events } as const,
    ...handlers(kind, id, row),
  });

  const shifted = (box: SceneBox): SceneBox => (drag ? { ...box, x: box.x + drag.by.x, y: box.y + drag.by.y } : box);
  const boxOf = (kind: Kind, id: string): SceneBox | undefined => {
    if (kind === "holeTable") return scene.holeTables?.get(id)?.box;
    const sign = scene.revisionMarks?.get(id);
    return sign && roomed(sign.box);
  };
  const chosen = choice?.kind === "holeTable" || choice?.kind === "revisionMark" ? { kind: choice.kind, id: choice.id, row: choice.row } : null;
  const chosenBox = chosen ? boxOf(chosen.kind, chosen.id) : undefined;
  const chosenRow = chosen?.kind === "holeTable" && chosen.row !== undefined ? scene.holeTables?.get(chosen.id)?.rows.find((r) => r.number === chosen.row) : undefined;
  const dragBox = drag ? boxOf(drag.kind, drag.id) : undefined;
  const view = { width: scene.width * k, height: scene.height * k, viewBox: `0 0 ${scene.width} ${scene.height}`, className: "absolute top-0 left-0 overflow-visible select-none" };

  // Below the ink, so that the text of a tinted row stays as black as it is.
  const tint = (state: string | undefined) =>
    state === "changed" || state === "lost" ? { fill: state === "changed" ? SHEET_COLOURS.changedFill : SHEET_COLOURS.lostFill, stroke: state === "changed" ? SHEET_COLOURS.changed : SHEET_COLOURS.lost, strokeWidth: 0.3, ...(state === "lost" ? { strokeDasharray: "1.4 0.8" } : {}) } : null;

  return (
    <>
      <svg {...view} aria-hidden="true" style={{ pointerEvents: "none", mixBlendMode: "multiply" }}>
        {tables.flatMap(([id, table]) =>
          table.rows.flatMap((row) => {
            const paint = tint(row.state);
            return paint ? [<rect key={`${id}:${row.number}`} data-testid="sheet-hole-row-state" data-state={row.state} {...row.box} {...paint} />] : [];
          }),
        )}
        {numbers.flatMap((n) => {
          const paint = tint(stateOf(n.id, n.number));
          return paint ? [<circle key={`${n.id}:${n.number}`} cx={n.centre.x} cy={n.centre.y} r={n.r} {...paint} />] : [];
        })}
      </svg>
      <svg {...view} style={{ pointerEvents: "none" }} role="group" aria-label={t("main.drawingSheetSetup.name.layer")}>
        {tables.map(([id, table]) => (
          <g key={id}>
            <rect {...table.box} {...hit("holeTable", id, t("main.drawingSheetSetup.name.holeTable"), "sheet-hand-holeTable")} />
            {table.rows.map((row) => (
              <rect key={row.number} {...row.box} {...hit("holeTable", id, t("main.drawingSheetSetup.name.holeRow", { number: row.number }), "sheet-hand-holeRow", row.number)} />
            ))}
          </g>
        ))}
        {numbers.map((n) => (
          <circle key={`${n.id}:${n.number}`} cx={n.centre.x} cy={n.centre.y} r={n.r} {...hit("holeTable", n.id, t("main.drawingSheetSetup.name.holeRow", { number: n.number }), "sheet-hand-holeNumber", n.number)} tabIndex={-1} />
        ))}
        {signs.map(([id, sign]) => (
          <rect key={id} {...roomed(sign.box)} {...hit("revisionMark", id, t("main.drawingSheetSetup.name.revisionMark"), "sheet-hand-revisionMark")} />
        ))}
        {chosenBox ? <rect data-testid="sheet-thing-chosen" {...shifted(chosenBox)} fill="none" stroke={ACCENT} strokeWidth={1.5 / k} strokeDasharray={drag ? `${6 / k} ${4 / k}` : undefined} pointerEvents="none" /> : null}
        {chosenRow && !drag ? <rect {...chosenRow.box} fill="rgb(31 117 174 / 0.16)" pointerEvents="none" /> : null}
        {dragBox && !chosen ? <rect {...shifted(dragBox)} fill="none" stroke={ACCENT} strokeWidth={1.5 / k} strokeDasharray={`${6 / k} ${4 / k}`} pointerEvents="none" /> : null}
      </svg>
      {!tool && !drag && chosen && chosenBox ? (
        // The card lies in the table, which would pan or zoom with its presses and keys. The shortcuts of the window, such as undo, still go through.
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
          }}
        >
          <FloatBar
            key={chosen.id}
            box={chosenBox}
            place={{ x: 0, y: 0, k }}
            size={{ width: scene.width * k, height: scene.height * k }}
            label={t(`main.drawingSheetSetup.name.${chosen.kind}`)}
            testId="sheet-hand-bar"
            beside={chosen.kind === "holeTable"}
          >
            <b className="font-semibold">{t(`main.drawingSheetSetup.name.${chosen.kind}`)}</b>
            {chosen.kind === "holeTable" ? <TableActions byHand={byHand} scene={scene} id={chosen.id} row={chosen.row} /> : <MarkActions byHand={byHand} sheet={sheet} id={chosen.id} />}
            {barSeparator}
            <button
              type="button"
              aria-label={t(chosen.kind === "holeTable" ? "main.drawingSheetSetup.table.delete" : "main.drawingSheetSetup.mark.delete")}
              data-testid="sheet-hand-delete"
              onClick={() => byHand.remove(true)}
              className={cx(barButton, "text-destructive hover:bg-surface-2")}
            >
              <Glyph name="trash" />
            </button>
          </FloatBar>
        </div>
      ) : null}
    </>
  );
}

/** What the card of a table offers: the chosen row can be accepted or taken out; without one, all changed rows can be accepted. */
function TableActions({ byHand, scene, id, row }: { byHand: ByHand; scene: SheetScene; id: string; row: number | undefined }) {
  const t = useT();
  const w = "main.drawingSheetSetup.table";
  const table = scene.holeTables?.get(id);
  if (!table) return null;
  const own = row === undefined ? undefined : table.rows.find((r) => r.number === row);
  const changed = table.rows.filter((r) => r.state === "changed").length;
  const lost = table.rows.filter((r) => r.state === "lost").length;
  const link = (label: string, testId: string, action: () => void) => (
    <button type="button" data-testid={testId} onClick={action} className={barLink}>
      {label}
    </button>
  );
  const accept = () => void byHand.run("drawing.holeTable.confirm", { table: id, ...(own ? { number: own.number } : {}) });
  if (own) {
    return (
      <>
        <span className={own.state === "lost" ? "text-destructive" : "text-muted"}>
          {t(own.state === "changed" ? `${w}.rowChanged` : own.state === "lost" ? `${w}.rowLost` : `${w}.row`, { number: own.number })}
        </span>
        {own.state === "changed" ? link(t(`${w}.accept`), "sheet-hole-accept", accept) : null}
        {link(t(`${w}.removeRow`), "sheet-hole-remove", () => {
          byHand.choose({ kind: "holeTable", id });
          void byHand.run("drawing.holeTable.removeRow", { table: id, number: own.number });
        })}
      </>
    );
  }
  if (lost > 0 && !table.origin) return <span className="text-destructive">{t(`${w}.originLost`)}</span>;
  if (!changed && !lost) return <span className="text-muted">{t(`${w}.drag`)}</span>;
  return (
    <>
      {changed ? <span className="text-muted">{t(changed === 1 ? `${w}.changedOne` : `${w}.changedMany`, { count: changed })}</span> : null}
      {changed ? link(t(`${w}.accept`), "sheet-hole-accept", accept) : null}
      {lost ? <span className="text-destructive">{t(lost === 1 ? `${w}.lostOne` : `${w}.lostMany`, { count: lost })}</span> : null}
    </>
  );
}

function MarkActions({ byHand, sheet, id }: { byHand: ByHand; sheet: DrawingSheet; id: string }) {
  const { rows } = byHand.coordinates;
  const own = sheet.revisionMarks?.find((m) => m.id === id);
  const row = rows.findIndex((r) => r.id === own?.revision);
  return <RowPicker rows={rows} row={row} onChange={(next) => void byHand.run("drawing.revisionMark.set", { mark: id, row: next })} />;
}

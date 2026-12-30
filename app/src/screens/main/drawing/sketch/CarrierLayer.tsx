// The one click that begins a sketch: on a view it goes on that view, beside it on the paper. A frame with a name shows before the click which of the two it will be; a view
// that cannot carry a sketch gets no frame, and the hint of the sheet says why. With the keyboard the arrows go through the paper and the views, and Enter begins.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { DrawingSheet } from "../../../../document/types.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import { useT } from "../../../../i18n/runtime.ts";
import type { ByHand } from "../by-hand/use-by-hand.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";
import { carrierAt, carriersOf, keptClear, tagSpot, type Carrier } from "./carriers.ts";
import { placeWords } from "./sketch-names.ts";

/** The height of the name at the frame, in pixels. */
const TAG_HEIGHT = 24;

export function CarrierLayer({ byHand, scene, sheet, k, off }: { byHand: ByHand; scene: SheetScene; sheet: DrawingSheet; k: number; off: boolean }) {
  const t = useT();
  const area = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState<Carrier | null>(null);
  const [width, setWidth] = useState(0);
  const all = useMemo(() => carriersOf(sheet, scene), [sheet, scene]);
  const taken = useMemo(() => keptClear(scene), [scene]);
  useEffect(() => area.current?.focus({ preventScroll: true }), []);
  const words = over ? placeWords(t, sheet, over.view, scene).tag : "";
  useEffect(() => {
    if (words) setWidth(tag.current?.offsetWidth ?? 0);
  }, [words]);

  const at = (e: { clientX: number; clientY: number }) => {
    const rect = area.current!.getBoundingClientRect();
    return carrierAt({ x: (e.clientX - rect.left) / k, y: (e.clientY - rect.top) / k }, sheet, scene);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const way = arrowWay(event.key);
    if (way) {
      const here = over ? all.findIndex((c) => c.view === over.view) : -1;
      const next = here < 0 ? 0 : (here + (way.x + way.y > 0 ? 1 : -1) + all.length) % all.length;
      setOver(all[next]!);
      byHand.setRefused(null);
    } else if ((event.key === "Enter" || event.key === " ") && over) byHand.startSketch(over.view);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const spot = over ? tagSpot(over, { width: width / k, height: TAG_HEIGHT / k }, scene, taken) : null;
  return (
    <div
      ref={area}
      role="group"
      tabIndex={0}
      aria-label={t("main.drawingSheetSketch.pick.canvas")}
      data-testid="sheet-sketch-pick"
      data-carrier={over ? (over.view ?? "paper") : undefined}
      className="absolute inset-0 cursor-pointer outline-none select-none"
      style={{ pointerEvents: off ? "none" : undefined }}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        const { carrier, refused } = at(e);
        setOver((now) => (now?.view === carrier.view ? now : carrier));
        byHand.setRefused(refused ?? null);
      }}
      onPointerLeave={() => {
        setOver(null);
        byHand.setRefused(null);
      }}
      // The middle button and the keys that move the sheet still reach the table.
      onPointerDown={(e) => e.button === 0 && !e.ctrlKey && !e.altKey && !e.shiftKey && e.stopPropagation()}
      onClick={(e) => byHand.startSketch(at(e).carrier.view)}
    >
      {over && spot ? (
        <>
          <div
            data-testid="sheet-sketch-carrier"
            className="pointer-events-none absolute border-[1.5px]"
            style={{ left: over.box.x * k, top: over.box.y * k, width: over.box.width * k, height: over.box.height * k, borderColor: SHEET_COLOURS.chosen, background: "rgb(31 117 174 / 0.06)" }}
          />
          <span
            ref={tag}
            role="status"
            data-testid="sheet-sketch-tag"
            className="pointer-events-none absolute flex items-center px-2 text-[12.5px] font-semibold whitespace-nowrap"
            style={{ left: spot.x * k, top: spot.y * k, height: TAG_HEIGHT, background: SHEET_COLOURS.chosen, color: "#ffffff", visibility: width === 0 ? "hidden" : undefined }}
          >
            {words}
          </span>
        </>
      ) : null}
    </div>
  );
}

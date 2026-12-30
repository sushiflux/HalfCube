// What the output window shows of the drawing: a sheet as it goes into the file (with the pages it is shared out on, when it is printed in tiles), or the lines of
// one view for the outline. The paper is white in every theme.
import { useEffect, useMemo, useRef, useState } from "react";
import type { DrawingSheet } from "../../../../document/types.ts";
import { planTiles, tileArea, tileSheet, type TilePaper } from "../../../../drawing/tiles.ts";
import type { MeasureText, SceneStroke, SheetScene } from "../../../../drawing/types.ts";
import { SheetSvg } from "../SheetSvg.tsx";
import { sheetPath } from "../sheet-paths.ts";
import { loadSheetPens, type SheetPens } from "../sheet-pens.ts";
import { paperScene } from "./pdf-export.ts";
import { fitsOn } from "./output-model.ts";
import type { Picture, Shade } from "./output-write.ts";

function useRoom() {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setRoom({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { box, room };
}

const NONE: ReadonlySet<string> = new Set();
const frame = "grid h-full min-h-0 place-items-center overflow-hidden rounded-ctl bg-bg";

export interface SheetPreviewProps {
  scene: SheetScene;
  sheet: DrawingSheet;
  picture: Picture;
  /** Stays the same function while the pictures do. */
  shade: Shade;
  label: string;
  /** Shows how the sheet is shared out over pages of this paper. */
  tiles?: { readonly paper: TilePaper; readonly measure: MeasureText } | undefined;
}

export function SheetPreview({ scene, sheet, picture, shade, label, tiles }: SheetPreviewProps) {
  const [pens, setPens] = useState<SheetPens | null>(null);
  useEffect(() => {
    let gone = false;
    loadSheetPens().then(
      (next) => {
        if (!gone) setPens(next);
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);
  const addresses = useMemo(() => {
    const made = new Map<string, string>();
    for (const mark of scene.marks) {
      if (mark.kind !== "image") continue;
      const bytes = picture(mark.picture.checksum);
      if (bytes) made.set(mark.picture.checksum, URL.createObjectURL(new Blob([bytes.slice()])));
    }
    return made;
  }, [scene, picture]);
  useEffect(() => () => addresses.forEach((url) => URL.revokeObjectURL(url)), [addresses]);

  // As large as the room of the window allows, in the shape of the paper.
  const { box, room } = useRoom();
  const factor = room ? Math.min((room.width - 24) / scene.width, (room.height - 16) / scene.height) : 0;
  const shown = useMemo(() => paperScene(scene), [scene]);
  const views = useMemo(() => new Map(sheet.dimensions.map((d) => [d.id, d.view])), [sheet]);
  const grid = useMemo(() => {
    if (!tiles || fitsOn(scene, tiles.paper)) return null;
    const plan = planTiles(scene.width, scene.height, tiles.paper);
    // Only the pages something is on; named as they are printed.
    const present = new Set(tileSheet(scene, tiles.paper, tiles.measure, shade).names);
    const pages: { x: number; y: number; width: number; height: number; name: string }[] = [];
    for (let row = 0; row < plan.rows; row++) {
      for (let column = 0; column < plan.columns; column++) {
        const name = `${String.fromCharCode(65 + (row % 26))}${column + 1}`;
        if (present.has(name)) pages.push({ ...tileArea(plan, column, row), name });
      }
    }
    return pages;
  }, [scene, tiles, shade]);

  return (
    <div ref={box} className={frame} data-testid="output-preview">
      {pens && factor > 0 ? (
        <div className="relative shadow-dialog" style={{ width: scene.width * factor, height: scene.height * factor, background: "#fff" }} data-testid="output-paper">
          <SheetSvg
            scene={shown}
            pens={pens}
            width={scene.width * factor}
            height={scene.height * factor}
            stale={NONE}
            viewOfDimension={views}
            dimensionNote={() => undefined}
            picture={(checksum) => addresses.get(checksum)}
            shade={shade}
            label={label}
          />
          {grid ? (
            <svg className="pointer-events-none absolute inset-0 overflow-hidden" width={scene.width * factor} height={scene.height * factor} viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true" data-testid="output-tiles">
              {grid.map((page) => (
                <g key={page.name}>
                  <rect x={page.x} y={page.y} width={page.width} height={page.height} fill="#1f75ae" fillOpacity={0.05} stroke="#1f75ae" strokeWidth={1.5 / factor} />
                  {(() => {
                    // The middle of what of the page lies on the sheet.
                    const cx = (Math.max(0, page.x) + Math.min(scene.width, page.x + page.width)) / 2;
                    const cy = (Math.max(0, page.y) + Math.min(scene.height, page.y + page.height)) / 2;
                    return (
                      <>
                        <circle cx={cx} cy={cy} r={11 / factor} fill="#1f75ae" />
                        <text x={cx} y={cy + 4 / factor} fontSize={11 / factor} fontWeight={600} fill="#fff" textAnchor="middle">
                          {page.name}
                        </text>
                      </>
                    );
                  })()}
                </g>
              ))}
            </svg>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function OutlinePreview({ strokes, label }: { strokes: readonly SceneStroke[]; label: string }) {
  const drawn = useRef<SVGGElement>(null);
  const [view, setView] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const { box, room } = useRoom();
  useEffect(() => {
    const box = drawn.current?.getBBox();
    setView(box && box.width + box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null);
  }, [strokes]);
  const pad = view ? Math.max(view.width, view.height) * 0.06 + 1 : 0;
  const factor = view && room ? Math.min((room.width - 24) / (view.width + 2 * pad), (room.height - 16) / (view.height + 2 * pad)) : 0;
  return (
    <div ref={box} className={frame} data-testid="output-preview">
      <svg
        role="img"
        aria-label={label}
        className="shadow-dialog"
        style={{ background: "#fff", color: "#000" }}
        width={view ? (view.width + 2 * pad) * factor : 0}
        height={view ? (view.height + 2 * pad) * factor : 0}
        viewBox={view ? `${view.x - pad} ${view.y - pad} ${view.width + 2 * pad} ${view.height + 2 * pad}` : "0 0 1 1"}
      >
        <g ref={drawn}>
          {strokes.map((mark, i) => (
            <path key={i} d={sheetPath(mark.curves).d} fill="none" stroke="currentColor" strokeWidth={1.2 / (factor || 1)} strokeLinecap="round" strokeDasharray={mark.dash?.length ? mark.dash.join(" ") : undefined} />
          ))}
        </g>
      </svg>
    </div>
  );
}

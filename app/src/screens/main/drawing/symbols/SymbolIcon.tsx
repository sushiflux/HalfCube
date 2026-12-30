// The signs as small pictures for the menu and the card, drawn from the same lines as on the sheet.
import { toleranceSign, datumTriangle, surfaceSign, DATUM_HEIGHT, type Glyph as SignLines, type ToleranceSign } from "../../../../drawing/symbols/glyphs.ts";
import type { DrawingSurfaceSymbol } from "../../../../engine/generated/protocol.ts";
import { boxCurves, lineCurve } from "../../../../drawing/marks.ts";
import { sheetPath } from "../sheet-paths.ts";

/** A sign of the sheet, `view` being the piece of it in mm that is shown. */
function Picture({ lines, view, size }: { lines: SignLines; view: readonly [number, number, number, number]; size: number }) {
  // As thick on the screen as the lines of the other small icons, however large the piece that is shown.
  const stroke = (1.4 * view[3]) / size;
  return (
    <svg width={(size * view[2]) / view[3]} height={size} viewBox={view.join(" ")} aria-hidden="true" focusable="false" className="flex-none overflow-visible">
      <path d={sheetPath(lines.curves).d} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
      {lines.fills.map((points, i) => (
        <path key={i} d={`M${points.map((p) => `${p.x} ${p.y}`).join("L")}Z`} fill="currentColor" />
      ))}
    </svg>
  );
}

export const ToleranceIcon = ({ sign, size = 18 }: { sign: ToleranceSign; size?: number }) => <Picture lines={toleranceSign(sign, 0, 0)} view={[-3, -3, 6, 6]} size={size} />;

export function DatumIcon({ size = 20 }: { size?: number }) {
  const triangle = datumTriangle({ x: 0, y: 8 }, { x: 0, y: -1 });
  const curves = [lineCurve(0, 8 - DATUM_HEIGHT, 0, 3), ...boxCurves({ x: -3, y: -3, width: 6, height: 6 })];
  return <Picture lines={{ curves, fills: [triangle.points] }} view={[-5.5, -3.5, 11, 12]} size={size} />;
}

export const SurfaceIcon = ({ symbol, size = 18 }: { symbol: Pick<DrawingSurfaceSymbol, "process" | "older">; size?: number }) => (
  <Picture lines={{ curves: surfaceSign(0, 0, symbol, 2), fills: [] }} view={[-3.5, -11.5, 13, 12]} size={size} />
);

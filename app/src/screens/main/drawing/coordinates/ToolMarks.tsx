// What the tools that count from an origin, the pitch circle and the sign at a changed place show on the sheet while they are on: what can be clicked, what has been
// taken and how the result would look. Drawn inside the overlay, in mm of paper; the paper is white in every theme, so the colours are fixed.
import type { FlatPoint } from "../../../../drawing/curves.ts";
import { targetAt, type Target } from "./pick.ts";
import type { CoordinateTool, CoordinateTools } from "./use-coordinates.ts";

const ACCENT = "#1f75ae";
const SOFT = "rgb(31 117 174 / 0.16)";
const BAD = "#c0392b";

export interface ToolMarksProps {
  tool: CoordinateTool;
  tools: CoordinateTools;
  targets: readonly Target[];
  /** Where the pointer is, in mm of paper. */
  cursor: FlatPoint | null;
  /** How far from a thing a click still takes it, in mm of paper. */
  reach: number;
  /** Pixels per mm of paper. */
  k: number;
}

function Shape({ target, k, fill, stroke, width }: { target: Target; k: number; fill?: string; stroke: string; width: number }) {
  if (target.kind === "circle") return <circle cx={target.x} cy={target.y} r={target.r} fill={fill ?? "none"} stroke={stroke} strokeWidth={width / k} />;
  if (target.kind === "corner") return <circle cx={target.x} cy={target.y} r={5 / k} fill={fill ?? "#ffffff"} stroke={stroke} strokeWidth={width / k} />;
  return <path d={`M${target.from!.x} ${target.from!.y}L${target.to!.x} ${target.to!.y}`} fill="none" stroke={stroke} strokeWidth={(width + 1) / k} strokeLinecap="round" />;
}

export function ToolMarks({ tool, tools, targets, cursor, reach, k }: ToolMarksProps) {
  if (tool === "mark") {
    const row = tools.rows[tools.row];
    if (!row || !cursor) return null;
    // The sign as it will stand: its middle is that of its corners.
    const side = 9.24, high = (side * Math.sqrt(3)) / 2;
    return (
      <g data-testid="sheet-mark-preview" opacity={0.7} pointerEvents="none">
        <path d={`M${cursor.x} ${cursor.y - (2 * high) / 3}L${cursor.x + side / 2} ${cursor.y + high / 3}L${cursor.x - side / 2} ${cursor.y + high / 3}Z`} fill="#ffffff" fillOpacity={0.8} stroke={ACCENT} strokeWidth={1.5 / k} />
        <text x={cursor.x} y={cursor.y + high / 3 - 1.12} textAnchor="middle" fontSize={3.5} fontFamily="Geist, system-ui, sans-serif" fill={ACCENT}>
          {row.mark}
        </text>
      </g>
    );
  }
  const usable = targets.filter((x) => tools.wanted(x));
  const over = cursor ? targetAt(usable, cursor, reach) : undefined;
  const taken = new Map(tools.holes.map((h) => [h.key, h]));
  const circle = tools.pitch?.circle;
  const choosingOrigin = tool === "ordinate" && !tools.originDone;
  return (
    <g pointerEvents="none">
      {choosingOrigin
        ? usable.filter((x) => x.kind === "corner").map((x) => <circle key={x.key} data-testid="sheet-coordinate-corner" cx={x.x} cy={x.y} r={4 / k} fill="#ffffff" stroke={ACCENT} strokeWidth={1.5 / k} />)
        : null}
      {!choosingOrigin
        ? usable.filter((x) => !taken.has(x.key)).map((x) => <circle key={x.key} data-testid="sheet-coordinate-hole" cx={x.x} cy={x.y} r={2.5 / k} fill={ACCENT} />)
        : null}
      {tools.origin.map((x) =>
        x.kind === "upright" || x.kind === "level" ? (
          <Shape key={x.key} target={x} k={k} stroke={tools.wrong === x.key ? BAD : ACCENT} width={2} />
        ) : (
          <g key={x.key} data-testid="sheet-coordinate-origin">
            <circle cx={x.x} cy={x.y} r={5 / k} fill={tools.wrong === x.key ? BAD : ACCENT} />
          </g>
        ),
      )}
      {tools.holes.map((x) => {
        const colour = tools.wrong === x.key ? BAD : ACCENT;
        return (
          <g key={x.key} data-testid="sheet-coordinate-picked">
            <circle cx={x.x} cy={x.y} r={x.r} fill={SOFT} stroke={colour} strokeWidth={2 / k} />
            <circle cx={x.x} cy={x.y} r={3 / k} fill={colour} />
          </g>
        );
      })}
      {circle ? (
        <circle data-testid="sheet-pitch-preview" data-refused={tools.pitch?.refusal ? "" : undefined} cx={circle.x} cy={circle.y} r={circle.r} fill="none" stroke={tools.pitch?.refusal ? BAD : ACCENT} strokeWidth={1.5 / k} strokeDasharray={`${8 / k} ${4 / k} ${2 / k} ${4 / k}`} />
      ) : null}
      {over && !taken.has(over.key) ? <Shape target={over} k={k} stroke={ACCENT} width={2} {...(over.kind === "circle" ? { fill: SOFT } : {})} /> : null}
    </g>
  );
}

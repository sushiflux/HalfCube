// The sample scenes of the settings page "Darstellung → Linien": a stepped body on the ground grid with the origin axes, an
// origin plane, a construction plane, a 3D curve, a selected face, a hovered face and edge and an error edge; next to it a sketch with every sketch line type. Both are
// drawn with the line values of the edited theme and mode on that mode's view colour, the chosen line type at full strength and the others dimmed.
// The scenes are part of the dialog; the work area has no settings.
import type { ReactNode } from "react";
import type { LineStyleId } from "../../prefs/line-styles-schema.ts";
import type { LineValues } from "../../theme/line-styles.ts";

export interface PreviewLook {
  values: Readonly<Record<LineStyleId, LineValues>>;
  background: string;
  faces: { top: string; left: string; right: string };
}

const dashArray = (pattern: string): string | undefined => (pattern === "" ? undefined : pattern.trim().split(/[\s,]+/).join(","));

/** The props of a line element drawn in a line type's values (stroke, width, dash). */
function stroke(v: LineValues): { stroke: string; strokeWidth: number; strokeDasharray?: string } {
  const dash = dashArray(v.pattern);
  return { stroke: v.colour, strokeWidth: v.weight ?? 1, ...(dash ? { strokeDasharray: dash } : {}) };
}

/** The opacity of a part: full for the chosen line type (and when nothing is chosen), dimmed for the others. */
const dim = (chosen: LineStyleId | null, id: LineStyleId): number => (chosen === null || chosen === id ? 1 : 0.3);

type V3 = readonly [number, number, number];

export function Scene3d({ look, chosen, width, height, label }: { look: PreviewLook; chosen: LineStyleId | null; width: number; height: number; label: string }) {
  const v = look.values;
  const raw = (x: number, y: number, z: number): [number, number] => [(x + y) * 0.866, (x - y) * 0.5 - z];
  const ext = ([[-8, -8, 0], [84, -8, 0], [-8, 60, 0], [84, 60, 0], [0, 0, 42], [60, 58, 34]] as const).map((p) => raw(p[0], p[1], p[2]));
  const xs = ext.map((p) => p[0]);
  const ys = ext.map((p) => p[1]);
  const k = Math.min((width - 24) / (Math.max(...xs) - Math.min(...xs)), (height - 24) / (Math.max(...ys) - Math.min(...ys)));
  const ox = width / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k;
  const oy = height / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k;
  const P = (p: V3): [number, number] => {
    const r = raw(p[0], p[1], p[2]);
    return [ox + r[0] * k, oy + r[1] * k];
  };
  const pts = (list: readonly V3[]): string => list.map((p) => P(p).map((n) => n.toFixed(1)).join(",")).join(" ");
  let key = 0;
  const line = (a: V3, b: V3, id: LineStyleId, cap: "butt" | "round" = "butt") => {
    const [x1, y1] = P(a);
    const [x2, y2] = P(b);
    return <line key={key++} data-lt={id} x1={x1} y1={y1} x2={x2} y2={y2} strokeLinecap={cap} opacity={dim(chosen, id)} {...stroke(v[id])} />;
  };
  const fillOf = (id: LineStyleId): number => (v[id].opacity ?? 0) / 100;
  const parts: ReactNode[] = [];
  for (let x = -8; x <= 80; x += 8) parts.push(line([x, -8, 0], [x, 56, 0], x % 16 === 0 ? "gridMajor" : "gridMinor"));
  for (let y = -8; y <= 56; y += 8) parts.push(line([-8, y, 0], [80, y, 0], y % 16 === 0 ? "gridMajor" : "gridMinor"));
  parts.push(
    <polygon key={key++} data-lt="plane" points={pts([[0, 0, 0], [16, 0, 0], [16, 16, 0], [0, 16, 0]])} fill={v.plane.colour} fillOpacity={fillOf("plane")} opacity={dim(chosen, "plane")} {...stroke(v.plane)} />,
    <polygon key={key++} data-lt="datum" points={pts([[24, 58, 0], [72, 58, 0], [72, 58, 34], [24, 58, 34]])} fill={v.datum.colour} fillOpacity={fillOf("datum")} opacity={dim(chosen, "datum")} {...stroke(v.datum)} />,
  );
  parts.push(line([0, 0, 0], [84, 0, 0], "axisX"), line([0, 0, 0], [0, 60, 0], "axisY"), line([0, 0, 0], [0, 0, 42], "axisZ"));
  // Hidden edges lie behind the faces.
  parts.push(line([22, 14, 0], [22, 50, 0], "hiddenEdge"), line([22, 50, 0], [76, 50, 0], "hiddenEdge"), line([22, 50, 0], [22, 50, 30], "hiddenEdge"));
  const face = (list: readonly V3[], fill: string) => <polygon key={key++} points={pts(list)} fill={fill} stroke="none" />;
  parts.push(
    face([[22, 14, 0], [76, 14, 0], [76, 14, 14], [52, 14, 14], [52, 14, 30], [22, 14, 30]], look.faces.left),
    face([[76, 14, 0], [76, 50, 0], [76, 50, 14], [76, 14, 14]], look.faces.right),
    face([[52, 14, 14], [76, 14, 14], [76, 50, 14], [52, 50, 14]], look.faces.top),
    face([[52, 14, 14], [52, 50, 14], [52, 50, 30], [52, 14, 30]], look.faces.right),
    face([[22, 14, 30], [52, 14, 30], [52, 50, 30], [22, 50, 30]], look.faces.top),
  );
  for (let i = 1; i <= 3; i++) parts.push(line([76, 14 + i * 9, 0], [76, 14 + i * 9, 14], "isocurveU"));
  for (let i = 1; i <= 2; i++) parts.push(line([76, 14, i * 4.67], [76, 50, i * 4.67], "isocurveV"));
  parts.push(
    <polygon key={key++} data-lt="selection" points={pts([[22, 14, 30], [52, 14, 30], [52, 50, 30], [22, 50, 30]])} fill={v.selection.colour} fillOpacity={fillOf("selection")} strokeLinejoin="round" opacity={dim(chosen, "selection")} {...stroke(v.selection)} />,
    <polygon key={key++} data-lt="hover" points={pts([[76, 14, 0], [76, 50, 0], [76, 50, 14], [76, 14, 14]])} fill={v.hover.colour} fillOpacity={fillOf("hover")} stroke="none" opacity={dim(chosen, "hover")} />,
  );
  for (const [a, b] of [
    [[76, 14, 14], [76, 50, 14]],
    [[52, 14, 14], [52, 14, 30]],
    [[52, 14, 14], [52, 50, 14]],
    [[52, 14, 30], [52, 50, 30]],
    [[22, 14, 30], [52, 14, 30]],
  ] as const)
    parts.push(line(a, b, "bodyEdge", "round"));
  parts.push(line([76, 14, 0], [76, 14, 14], "hover", "round"), line([76, 14, 14], [52, 14, 14], "error", "round"));
  parts.push(
    <polygon
      key={key++}
      data-lt="silhouette"
      points={pts([[22, 14, 0], [76, 14, 0], [76, 50, 0], [76, 50, 14], [52, 50, 14], [52, 50, 30], [22, 50, 30], [22, 14, 30]])}
      fill="none"
      strokeLinejoin="round"
      opacity={dim(chosen, "silhouette")}
      {...stroke(v.silhouette)}
    />,
  );
  // A 3D curve rising out of the ground beside the body, on a halo of the view colour as in the 3D view.
  const curve = pts(Array.from({ length: 13 }, (_, i): V3 => [4 + i * 1.4, 44 - i * 1.2, 26 * Math.sin((i / 12) * (Math.PI / 2))]));
  parts.push(
    <polyline key={key++} points={curve} fill="none" stroke={look.background} strokeWidth={(v.curve3d.weight ?? 1) + 2.4} strokeLinecap="round" strokeLinejoin="round" opacity={dim(chosen, "curve3d")} />,
    <polyline key={key++} data-lt="curve3d" points={curve} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={dim(chosen, "curve3d")} {...stroke(v.curve3d)} />,
  );
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} data-testid="lines-preview-3d" className="block h-full w-full">
      <rect width={width} height={height} fill={look.background} />
      {parts}
    </svg>
  );
}

export function SceneSketch({ look, chosen, width, height, label, valueText }: { look: PreviewLook; chosen: LineStyleId | null; width: number; height: number; label: string; valueText: string }) {
  const v = look.values;
  const sx = width / 300;
  const sy = height / 190;
  const X = (x: number) => x * sx;
  const Y = (y: number) => y * sy;
  const ln = (x1: number, y1: number, x2: number, y2: number, id: LineStyleId) => (
    <line data-lt={id} x1={X(x1)} y1={Y(y1)} x2={X(x2)} y2={Y(y2)} opacity={dim(chosen, id)} {...stroke(v[id])} />
  );
  const symbol = (cx: number, cy: number) => (
    <g data-lt="constraint" opacity={dim(chosen, "constraint")}>
      <rect x={X(cx) - 7} y={Y(cy) - 7} width={14} height={14} fill="none" stroke={v.constraint.colour} strokeWidth={v.constraint.weight ?? 1} />
      <line x1={X(cx) - 4} x2={X(cx) + 4} y1={Y(cy)} y2={Y(cy)} stroke={v.constraint.colour} strokeWidth={v.constraint.weight ?? 1} />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={label} data-testid="lines-preview-sketch" className="block h-full w-full">
      <rect width={width} height={height} fill={look.background} />
      <rect data-lt="profileFill" x={X(56)} y={Y(44)} width={X(150)} height={Y(84)} fill={v.profileFill.colour} fillOpacity={(v.profileFill.opacity ?? 0) / 100} opacity={dim(chosen, "profileFill")} />
      {ln(40, 24, 280, 24, "projected")}
      <rect data-lt="sketchFull" x={X(56)} y={Y(44)} width={X(150)} height={Y(84)} fill="none" opacity={dim(chosen, "sketchFull")} {...stroke(v.sketchFull)} />
      {ln(56, 44, 206, 128, "construction")}
      <circle data-lt="sketchUnder" cx={X(244)} cy={Y(86)} r={X(28)} fill="none" opacity={dim(chosen, "sketchUnder")} {...stroke(v.sketchUnder)} />
      {ln(212, 86, 292, 86, "centre")}
      {ln(226, 132, 288, 160, "sketchOver")}
      {ln(56, 150, 206, 150, "dimLine")}
      {ln(56, 144, 56, 156, "dimLine")}
      {ln(206, 144, 206, 156, "dimLine")}
      <text data-lt="dimText" x={X(131)} y={Y(168)} textAnchor="middle" fontFamily="Geist Mono, ui-monospace, monospace" fontSize={12} fill={v.dimText.colour} opacity={dim(chosen, "dimText")}>
        {valueText}
      </text>
      {symbol(131, 34)}
      {symbol(46, 86)}
    </svg>
  );
}

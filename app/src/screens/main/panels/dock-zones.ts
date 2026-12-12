// Where the groups of the side columns are, which zone lies under the pointer while a panel is dragged, and the symbols of the drop preview
// (mockup "Bereiche", variant 4 "Mischung", owner's choice E66): the compass shows every place there is (a cross with "above", "as a tab" and
// "below" in each group, the one under the pointer strong, the others pale; a symbol at each free window edge), but the hit areas are the large
// zones (the upper and lower quarter of a group, its middle and header, a 72 px band at a free edge). Entering a zone lights the matching arm;
// an arm can be hit directly too, with the same result. An edge with a column has no symbol (the column's cross covers it), so no symbol ever
// points at a place other than the one it shows. Nothing opens while dragging (no layout menu, patent row "Bereiche andocken").
// Pure: work-area pixels in, zones and rectangles out.
import { columnWidth, placePanel, type AreaSize, type DropZone, type PanelId, type PanelLayout, type Side } from "./panel-layout.ts";

/** Height of a panel's header or tab row. */
export const HEAD_HEIGHT = 38;
/** The band at a free window edge that docks into a new column. */
export const EDGE_BAND = 72;
/** Side of a compass symbol, and the gap between the symbols of a cross. */
export const ARM_SIZE = 38;
const ARM_GAP = 6;
/** How far around a symbol the pointer still hits it. */
const ARM_PAD = 4;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GroupBox extends Rect {
  side: Side;
  index: number;
  tabs: readonly PanelId[];
  active: PanelId;
}

export interface Geometry {
  columns: Partial<Record<Side, Rect>>;
  groups: GroupBox[];
}

/** Where the columns and their groups are for an arrangement (groups of one column share its height equally, as the window draws them). */
export function geometryOf(layout: PanelLayout, area: AreaSize, windowWidth: number): Geometry {
  const columns: Partial<Record<Side, Rect>> = {};
  const groups: GroupBox[] = [];
  for (const side of ["left", "right"] as const) {
    const list = layout[side];
    if (list.length === 0) continue;
    const w = columnWidth(layout, side, windowWidth, area.w);
    const x = side === "left" ? 0 : area.w - w;
    columns[side] = { x, y: 0, w, h: area.h };
    list.forEach((g, index) => groups.push({ side, index, tabs: g.tabs, active: g.active, x, y: (index * area.h) / list.length, w, h: area.h / list.length }));
  }
  return { columns, groups };
}

export type ArmGlyph = "left" | "right" | "top" | "bottom" | "tab";

/** One compass symbol: what it shows, where it is, the zone it stands for, whether it belongs to the group under the pointer (or a free edge). */
export interface Arm extends Rect {
  glyph: ArmGlyph;
  zone: DropZone;
  strong: boolean;
}

/** What is under the pointer: the zone ("none" = the panel stays where it is), the compass and the lit symbol. */
export interface DropHit {
  zone: DropZone | { kind: "none" };
  arms: Arm[];
  /** Index into `arms` of the symbol that matches the zone, or -1. */
  hot: number;
}

const inside = (r: Rect, x: number, y: number, pad = 0) => x >= r.x - pad && x < r.x + r.w + pad && y >= r.y - pad && y < r.y + r.h + pad;

/** The first panel of a group other than the one being dragged: the group's name in a zone. */
const anchorOf = (g: GroupBox, dragged: PanelId): PanelId => g.tabs.find((t) => t !== dragged) ?? g.tabs[0]!;

const sameZone = (a: DropHit["zone"], b: DropZone): boolean => {
  if (a.kind !== b.kind) return false;
  if (a.kind === "newcol" && b.kind === "newcol") return a.side === b.side;
  if ((a.kind === "before" || a.kind === "after" || a.kind === "tab") && (b.kind === "before" || b.kind === "after" || b.kind === "tab")) return a.anchor === b.anchor;
  return false;
};

/** The compass for a dragged panel: a symbol at each free edge, a cross in each group that is not the panel's own single group. */
export function armsFor(geometry: Geometry, area: AreaSize, dragged: PanelId, pointer: { x: number; y: number }): Arm[] {
  const arms: Arm[] = [];
  for (const side of ["left", "right"] as const) {
    if (geometry.columns[side]) continue;
    arms.push({ glyph: side, strong: true, x: side === "left" ? 8 : area.w - 8 - ARM_SIZE, y: area.h / 2 - ARM_SIZE / 2, w: ARM_SIZE, h: ARM_SIZE, zone: { kind: "newcol", side } });
  }
  const under = geometry.groups.find((g) => inside(g, pointer.x, pointer.y));
  for (const g of geometry.groups) {
    if (g.tabs.length === 1 && g.tabs[0] === dragged) continue;
    const own = g.tabs.includes(dragged);
    const anchor = anchorOf(g, dragged);
    const cx = g.x + g.w / 2 - ARM_SIZE / 2;
    const cy = g.y + g.h / 2 - ARM_SIZE / 2;
    const strong = g === under;
    arms.push({ glyph: "top", strong, x: cx, y: cy - ARM_SIZE - ARM_GAP, w: ARM_SIZE, h: ARM_SIZE, zone: { kind: "before", anchor } });
    if (!own) arms.push({ glyph: "tab", strong, x: cx, y: cy, w: ARM_SIZE, h: ARM_SIZE, zone: { kind: "tab", anchor } });
    arms.push({ glyph: "bottom", strong, x: cx, y: cy + ARM_SIZE + ARM_GAP, w: ARM_SIZE, h: ARM_SIZE, zone: { kind: "after", anchor } });
  }
  return arms;
}

/** The large zone under the pointer (variant 1's zones), without the symbols. `floatRect` is where the panel would float. */
function zoneUnder(geometry: Geometry, area: AreaSize, dragged: PanelId, p: { x: number; y: number }, floatRect: Rect): DropHit["zone"] {
  for (const g of geometry.groups) {
    if (!inside(g, p.x, p.y)) continue;
    const own = g.tabs.includes(dragged);
    if (own && g.tabs.length === 1) return { kind: "none" };
    const dy = p.y - g.y;
    const share = dy / g.h;
    const anchor = anchorOf(g, dragged);
    if (dy < HEAD_HEIGHT || (share >= 0.25 && share <= 0.75)) return own ? { kind: "none" } : { kind: "tab", anchor };
    return { kind: share < 0.25 ? "before" : "after", anchor };
  }
  if (p.x < EDGE_BAND && !geometry.columns.left) return { kind: "newcol", side: "left" };
  if (p.x >= area.w - EDGE_BAND && !geometry.columns.right) return { kind: "newcol", side: "right" };
  return { kind: "float", rect: floatRect };
}

/** The zone and the compass for the pointer at `p` (work-area pixels) while `dragged` is dragged. */
export function hitTest(layout: PanelLayout, area: AreaSize, windowWidth: number, dragged: PanelId, p: { x: number; y: number }, floatRect: Rect): DropHit {
  const geometry = geometryOf(layout, area, windowWidth);
  const arms = armsFor(geometry, area, dragged, p);
  const onArm = arms.find((a) => inside(a, p.x, p.y, ARM_PAD));
  const zone: DropHit["zone"] = onArm ? onArm.zone : zoneUnder(geometry, area, dragged, p, floatRect);
  return { zone, arms, hot: arms.findIndex((a) => sameZone(zone, a.zone)) };
}

/** Where and how large the panel lands for a docking zone (the ghost rectangle), or null for floating and "none". */
export function previewRect(layout: PanelLayout, area: AreaSize, windowWidth: number, dragged: PanelId, zone: DropHit["zone"]): (Rect & { tabs: boolean }) | null {
  if (zone.kind === "none" || zone.kind === "float" || zone.kind === "home") return null;
  const after = placePanel(layout, dragged, zone);
  const box = geometryOf(after, area, windowWidth).groups.find((g) => g.tabs.includes(dragged));
  return box ? { x: box.x, y: box.y, w: box.w, h: box.h, tabs: box.tabs.length > 1 } : null;
}

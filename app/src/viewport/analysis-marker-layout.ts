// Where the marks at points and their text cards lie on the screen, as plain functions (no three.js, no DOM), so they are tested in Node. analysis-marker.ts
// draws what is decided here.
//
// A mark keeps its size in CSS pixels at every zoom and in both projections: its quad is as many millimetres wide as it is pixels wide times the
// millimetres per pixel at its depth. The quad faces the camera. A card with text stands beside the mark, up and to the right, and turns to the
// other side when it would leave the view.
import { worldPerPixelAt, type Lens, type ViewState } from "./camera.ts";
import { dot, sub, type Vec3 } from "./math.ts";
import type { CameraAxes } from "./analysis-math.ts";
import type { AnalysisMarker, ScreenBox } from "./types.ts";

/** The shapes a mark can have. */
export type MarkShape = "quartered" | "ring";

/** What a mark looks like, in CSS pixels. */
export interface MarkSpec {
  shape: MarkShape;
  /** The diameter of the mark itself. */
  diameterPx: number;
  /** The diameter of the dotted ring around the mark of a whole (several bodies together); 0: none. */
  dottedRingPx: number;
  /** Which of the marks lies over which: a larger number is drawn later. */
  order: number;
}

/** The camera of a frame as the layout needs it. */
export interface LayoutCamera extends CameraAxes {
  eye: Vec3;
  view: ViewState;
  lens: Lens;
}

/**
 * The look of a mark. A centre of mass is a circle in four quarters; the one of several bodies together is larger and has a dotted ring around it; a
 * centre that stands alone is as large as the whole. Where two bodies touch is a plain ring, small, so it never reads as a centre.
 */
export function markSpec(marker: Pick<AnalysisMarker, "look" | "prominent">): MarkSpec {
  switch (marker.look) {
    case "centerOfMassTotal":
      return { shape: "quartered", diameterPx: 28, dottedRingPx: 42, order: 52 };
    case "centerOfMass":
      return marker.prominent ? { shape: "quartered", diameterPx: 24, dottedRingPx: 0, order: 52 } : { shape: "quartered", diameterPx: 16, dottedRingPx: 0, order: 50 };
    case "touching":
      return { shape: "ring", diameterPx: 10, dottedRingPx: 0, order: marker.prominent ? 52 : 50 };
  }
}

/** The space a mark needs on its canvas: the largest of its parts plus the halo around it. */
export const markCanvasPx = (spec: MarkSpec): number => Math.ceil(Math.max(spec.diameterPx + 6, spec.dottedRingPx + 4));

/** How far the card stands from the point, beyond the mark's own radius (CSS px). */
export const CARD_GAP_PX = 8;
/** The card keeps this far from the edge of the view. */
export const CARD_EDGE_PX = 8;

/** What the camera sees of a point: how far in front of it, the millimetres one pixel is there, and where on the screen (CSS px from the top left). */
export interface PointOnScreen {
  depth: number;
  /** mm per CSS pixel at that depth. */
  wpp: number;
  x: number;
  y: number;
}

/** The point on the screen, or null when it is behind the camera (or on its plane). */
export function pointOnScreen(camera: LayoutCamera, point: Vec3): PointOnScreen | null {
  const rel = sub(point, camera.eye);
  const depth = dot(rel, camera.forward);
  if (!(depth > 1e-9)) return null;
  const wpp = worldPerPixelAt(camera.view, camera.lens, depth);
  if (!(wpp > 0) || !Number.isFinite(wpp)) return null;
  return { depth, wpp, x: camera.lens.width / 2 + dot(rel, camera.right) / wpp, y: camera.lens.height / 2 - dot(rel, camera.up) / wpp };
}

/** A quad that faces the camera: its centre in the world, its size in mm, and the order it is drawn in. */
export interface Quad {
  centre: Vec3;
  width: number;
  height: number;
}

export interface MarkerLayout {
  mark: Quad;
  /** Absent: the marker has no text, or its card does not fit at all. */
  card?: Quad;
  /** The card on the screen. */
  cardBox?: ScreenBox;
  /** The side of the point the card is on. */
  cardSide?: { right: boolean; above: boolean };
  /** Where the point is on the screen. */
  screen: PointOnScreen;
}

const along = (origin: Vec3, right: Vec3, up: Vec3, dx: number, dy: number): Vec3 => [origin[0] + right[0] * dx + up[0] * dy, origin[1] + right[1] * dx + up[1] * dy, origin[2] + right[2] * dx + up[2] * dy];

/**
 * The quads of one marker: its mark centred on the point and, when it has text, the card of `cardPx` size beside it. The card is up and to the right of the
 * point; it moves to the left of it when it would cross the right edge of the view and below it when it would cross the top. Null: the point is not in front
 * of the camera.
 */
export function layoutMarker(camera: LayoutCamera, marker: AnalysisMarker, cardPx: { width: number; height: number } | null): MarkerLayout | null {
  const screen = pointOnScreen(camera, marker.point);
  if (!screen) return null;
  const spec = markSpec(marker);
  const canvas = markCanvasPx(spec);
  const { wpp } = screen;
  const layout: MarkerLayout = { mark: { centre: marker.point, width: canvas * wpp, height: canvas * wpp }, screen };
  if (cardPx && marker.text.length > 0) {
    // The card stands clear of the mark and of its dotted ring.
    const reach = Math.max(spec.diameterPx, spec.dottedRingPx) / 2 + CARD_GAP_PX;
    const { lens } = camera;
    const right = screen.x + reach + cardPx.width + CARD_EDGE_PX <= lens.width || screen.x - reach - cardPx.width - CARD_EDGE_PX < 0;
    const above = !(screen.y - reach - cardPx.height - CARD_EDGE_PX < 0 && screen.y + reach + cardPx.height + CARD_EDGE_PX <= lens.height);
    // dx, dy: from the point to the centre of the card, in pixels, up positive.
    const dx = (right ? 1 : -1) * (reach + cardPx.width / 2);
    const dy = (above ? 1 : -1) * (reach + cardPx.height / 2);
    layout.card = { centre: along(marker.point, camera.right, camera.up, dx * wpp, dy * wpp), width: cardPx.width * wpp, height: cardPx.height * wpp };
    layout.cardBox = { left: screen.x + dx - cardPx.width / 2, top: screen.y - dy - cardPx.height / 2, right: screen.x + dx + cardPx.width / 2, bottom: screen.y - dy + cardPx.height / 2 };
    layout.cardSide = { right, above };
  }
  return layout;
}

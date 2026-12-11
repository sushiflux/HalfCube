// The marks at points of the analysis view: the centre of mass of one body and of several together, and the places where two bodies touch.
//
// What a kind gives (AnalysisContent.markers, one AnalysisMarker per mark):
//   key        names the mark; a mark with the same key, look, point, text and prominence as before is the same object and is not drawn again,
//   look       "centerOfMass" (one body), "centerOfMassTotal" (bodies together, larger, a dotted ring around it) or "touching" (a small plain ring),
//   point      world mm; the mark is drawn over bodies, so a centre inside a body is seen,
//   text       lines of a card beside the mark, already in the language of the window and the number format of the document; empty: no card,
//   prominent  drawn larger and over the others (the centre of a single body; the mark that stands out).
// A kind that needs another shape adds a look in markSpec (analysis-marker-layout.ts) and a branch in paintMark here; nothing else changes.
//
// What is drawn: a quad that faces the camera per mark and per card, painted once on a canvas texture and kept at its size in CSS pixels at every zoom.
// The colours are the theme's text, muted-text and view colours (ViewportStyle.analysis.marker). Where it lies and how large is decided in
// analysis-marker-layout.ts (tested); the textures are made here and only when the content, the theme or the language of the text changes.
import * as THREE from "three/webgpu";
import { paintCanvas } from "./analysis-paint.ts";
import { placeHidden, type AnalysisFrame, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { layoutMarker, markCanvasPx, markSpec, type MarkSpec, type Quad } from "./analysis-marker-layout.ts";
import type { MarkerStyle } from "./analysis-style.ts";
import type { AnalysisMarker, ScreenBox } from "./types.ts";

/** A painted canvas as a texture, with its size in CSS pixels. */
interface Painted {
  texture: THREE.Texture | null;
  material: THREE.MeshBasicMaterial;
  width: number;
  height: number;
}

interface Item {
  marker: AnalysisMarker;
  mark: THREE.Mesh;
  card: THREE.Mesh | null;
  cardPx: { width: number; height: number } | null;
}

const MARK_ORDER_CARD = 54;
const FONT = "Geist, system-ui, sans-serif";
const CARD_PAD_X = 8;
const CARD_PAD_Y = 6;
const CARD_LINE_PX = 16;

function materialOf(texture: THREE.Texture | null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
}

const withAlpha = (ctx: CanvasRenderingContext2D, alpha: number, draw: () => void): void => {
  const before = ctx.globalAlpha;
  ctx.globalAlpha = alpha;
  draw();
  ctx.globalAlpha = before;
};

/** A mark painted at the centre of a canvas of `size` CSS pixels. */
function paintMark(ctx: CanvasRenderingContext2D, spec: MarkSpec, size: number, colours: MarkerStyle): void {
  const x = size / 2, y = size / 2, r = spec.diameterPx / 2;
  if (spec.shape === "ring") {
    // A plain ring on a halo in the view colour.
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.lineWidth = 4.4;
    ctx.strokeStyle = colours.ground;
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = colours.ink;
    ctx.stroke();
    return;
  }
  // The circle in four quarters, filled alternately in the view colour and in the text colour, with a ring in the text colour and a halo around it.
  withAlpha(ctx, 0.9, () => {
    ctx.beginPath();
    ctx.arc(x, y, r + 2.2, 0, Math.PI * 2);
    ctx.fillStyle = colours.ground;
    ctx.fill();
  });
  for (let q = 0; q < 4; q++) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, -Math.PI / 2 + (q * Math.PI) / 2, (q * Math.PI) / 2);
    ctx.closePath();
    ctx.fillStyle = q % 2 === 0 ? colours.ground : colours.ink;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = colours.ink;
  ctx.stroke();
  if (spec.dottedRingPx > 0) {
    // The ring of a whole: dotted, in the text colour, over a thin halo so it reads over bodies too.
    ctx.beginPath();
    ctx.arc(x, y, spec.dottedRingPx / 2, 0, Math.PI * 2);
    ctx.setLineDash([]);
    ctx.lineWidth = 3.4;
    withAlpha(ctx, 0.7, () => {
      ctx.strokeStyle = colours.ground;
      ctx.stroke();
    });
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = colours.ink;
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** The size in CSS pixels a card with these lines needs, measured with the font it is painted in. */
function cardSize(lines: readonly string[]): { width: number; height: number } {
  let widest = 0;
  if (typeof document !== "undefined") {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      lines.forEach((line, i) => {
        ctx.font = `${i === 0 ? 700 : 500} ${i === 0 ? 12 : 11.5}px ${FONT}`;
        widest = Math.max(widest, ctx.measureText(line).width);
      });
    }
  }
  // Without a canvas the width is an estimate of the same order, so the layout can still be computed.
  if (widest === 0) widest = Math.max(0, ...lines.map((l) => l.length * 6.5));
  return { width: Math.ceil(widest + 2 * CARD_PAD_X), height: lines.length * CARD_LINE_PX + 2 * CARD_PAD_Y - 2 };
}

function paintCard(ctx: CanvasRenderingContext2D, lines: readonly string[], size: { width: number; height: number }, colours: MarkerStyle): void {
  withAlpha(ctx, 0.94, () => {
    ctx.fillStyle = colours.ground;
    ctx.fillRect(0, 0, size.width, size.height);
  });
  ctx.lineWidth = 1;
  ctx.strokeStyle = colours.ink;
  ctx.strokeRect(0.5, 0.5, size.width - 1, size.height - 1);
  ctx.textBaseline = "alphabetic";
  lines.forEach((line, i) => {
    ctx.font = `${i === 0 ? 700 : 500} ${i === 0 ? 12 : 11.5}px ${FONT}`;
    ctx.fillStyle = i === 0 ? colours.ink : colours.muted;
    ctx.fillText(line, CARD_PAD_X, CARD_PAD_Y + 10 + i * CARD_LINE_PX);
  });
}

export function createMarkersPart(host: AnalysisHost): AnalysisPart<AnalysisMarker> {
  const group = new THREE.Group();
  const quad = new THREE.PlaneGeometry(1, 1);
  let items: Item[] = [];
  let content: readonly AnalysisMarker[] = [];
  let frame: AnalysisFrame | null = null;
  let boxes: ScreenBox[] = [];
  // The painted marks by shape and size, and the cards by their lines; both are made again when the theme changes.
  const marks = new Map<string, Painted>();
  const cards = new Map<string, Painted>();

  const colours = (): MarkerStyle => host.style().analysis.marker;

  function markPainted(marker: AnalysisMarker): { painted: Painted; spec: MarkSpec } {
    const spec = markSpec(marker);
    const key = `${spec.shape}:${spec.diameterPx}:${spec.dottedRingPx}`;
    let painted = marks.get(key);
    if (!painted) {
      const size = markCanvasPx(spec);
      const texture = paintCanvas(size, size, host.pixelRatio(), (ctx) => paintMark(ctx, spec, size, colours()));
      painted = { texture, material: materialOf(texture), width: size, height: size };
      marks.set(key, painted);
    }
    return { painted, spec };
  }

  function cardPainted(lines: readonly string[]): Painted {
    const key = lines.join("\n");
    let painted = cards.get(key);
    if (!painted) {
      const size = cardSize(lines);
      const texture = paintCanvas(size.width, size.height, host.pixelRatio(), (ctx) => paintCard(ctx, lines, size, colours()));
      painted = { texture, material: materialOf(texture), width: size.width, height: size.height };
      cards.set(key, painted);
    }
    return painted;
  }

  const release = (cache: Map<string, Painted>): void => {
    for (const p of cache.values()) {
      p.texture?.dispose();
      p.material.dispose();
    }
    cache.clear();
  };

  function clearItems(): void {
    for (const item of items) {
      item.mark.removeFromParent();
      item.card?.removeFromParent();
    }
    items = [];
  }

  function build(): void {
    clearItems();
    // The textures that no mark of this content uses any more are let go.
    const markKeys = new Set<string>();
    const cardKeys = new Set<string>();
    for (const marker of content) {
      const spec = markSpec(marker);
      markKeys.add(`${spec.shape}:${spec.diameterPx}:${spec.dottedRingPx}`);
      if (marker.text.length > 0) cardKeys.add(marker.text.join("\n"));
    }
    for (const [cache, keep] of [[marks, markKeys], [cards, cardKeys]] as const) {
      for (const [key, p] of [...cache]) {
        if (keep.has(key)) continue;
        p.texture?.dispose();
        p.material.dispose();
        cache.delete(key);
      }
    }
    for (const marker of content) {
      const { painted, spec } = markPainted(marker);
      const mark = new THREE.Mesh(quad, painted.material);
      mark.renderOrder = spec.order;
      mark.frustumCulled = false;
      mark.visible = false;
      group.add(mark);
      let card: THREE.Mesh | null = null;
      let cardPx: Item["cardPx"] = null;
      if (marker.text.length > 0) {
        const p = cardPainted(marker.text);
        card = new THREE.Mesh(quad, p.material);
        card.renderOrder = MARK_ORDER_CARD;
        card.frustumCulled = false;
        card.visible = false;
        group.add(card);
        cardPx = { width: p.width, height: p.height };
      }
      items.push({ marker, mark, card, cardPx });
    }
  }

  const orientation = new THREE.Quaternion();
  const basis = new THREE.Matrix4();
  const place = (mesh: THREE.Mesh, q: Quad): void => {
    mesh.position.set(q.centre[0], q.centre[1], q.centre[2]);
    mesh.quaternion.copy(orientation);
    mesh.scale.set(q.width, q.height, 1);
    mesh.visible = true;
  };

  function updateFrame(next: AnalysisFrame): void {
    frame = next;
    boxes = [];
    if (items.length === 0) return;
    const right = new THREE.Vector3(...next.right);
    const up = new THREE.Vector3(...next.up);
    const back = new THREE.Vector3(-next.forward[0], -next.forward[1], -next.forward[2]);
    orientation.setFromRotationMatrix(basis.makeBasis(right, up, back));
    for (const item of items) {
      const layout = placeHidden(host, item.marker.point, item.marker.bodies) ? null : layoutMarker(next, item.marker, item.cardPx);
      if (!layout) {
        item.mark.visible = false;
        if (item.card) item.card.visible = false;
        continue;
      }
      place(item.mark, layout.mark);
      if (layout.cardBox) boxes.push(layout.cardBox);
      if (item.card && layout.card) place(item.card, layout.card);
      else if (item.card) item.card.visible = false;
    }
  }

  return {
    group,
    set(next) {
      content = next;
      build();
      if (frame) updateFrame(frame);
    },
    restyle() {
      // The theme changed: every texture is painted again with its colours.
      release(marks);
      release(cards);
      build();
      if (frame) updateFrame(frame);
    },
    bodiesChanged: () => undefined,
    // Which marks a section hides is looked at in every frame.
    shownChanged: () => undefined,
    updateFrame,
    cards: () => boxes,
    info(): Readonly<Record<string, number>> {
      if (items.length === 0) return {};
      return { marks: items.length, shown: items.filter((i) => i.mark.visible).length, cards: items.filter((i) => i.card).length, textures: marks.size + cards.size };
    },
    dispose() {
      clearItems();
      release(marks);
      release(cards);
      quad.dispose();
      group.removeFromParent();
    },
  };
}

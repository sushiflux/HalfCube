// Draws the text of an animation into a picture of a video, as the 3D view shows it. The page itself lays the card out, unseen: so the lines break where they break in
// the view, and font, colours and shadow are those of the theme at that moment. Only then it is drawn, once for every text; the pictures get it with its opacity.
import type { TextShown } from "../../../animation/index.ts";
import { TEXT_BOTTOM, TEXT_CARD_CLASS, TEXT_ROOM_CLASS } from "./text-look.ts";

/** One shadow of a computed box-shadow, CSS px. */
export interface BoxShadow {
  readonly color: string;
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly spread: number;
}

/** The outer shadows of a computed `box-shadow` ("rgba(0, 0, 0, 0.06) 0px 1px 2px 0px, ..."): the colour is always first and the lengths are in px. */
export function boxShadowsOf(value: string): BoxShadow[] {
  // Split at the commas between shadows, not at those within a colour.
  return value.split(/,(?![^(]*\))/).flatMap((one) => {
    const match = /^\s*(.*?)\s*(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px\s*(inset)?\s*$/.exec(one);
    if (!match || match[6] !== undefined) return [];
    const [x, y, blur, spread] = [match[2], match[3], match[4], match[5]].map(Number) as [number, number, number, number];
    return x === 0 && y === 0 && blur === 0 && spread === 0 ? [] : [{ color: match[1]!, x, y, blur, spread }];
  });
}

interface Card {
  readonly canvas: OffscreenCanvas;
  readonly x: number;
  readonly y: number;
}

interface Line {
  text: string;
  left: number;
  top: number;
}

/** The lines as the page broke them, each with the place where it begins. */
function linesOf(text: Text): Line[] {
  const lines: Line[] = [];
  const range = document.createRange();
  let at = 0;
  for (const char of text.data) {
    range.setStart(text, at);
    range.setEnd(text, (at += char.length));
    const box = range.getClientRects()[0];
    // A line break has no box, or one without a width at the end of its line.
    if (!box || char === "\n") continue;
    const line = lines.at(-1);
    if (line && Math.abs(line.top - box.top) < 1) line.text += char;
    else lines.push({ text: char, left: box.left, top: box.top });
  }
  return lines;
}

export class TextPainter {
  private readonly width: number;
  private readonly height: number;
  /** Pixels of the picture per CSS px of the view. */
  private readonly scale: number;
  private readonly cards = new Map<string, Card>();

  /** The size of the picture, and how high the view it shows is in CSS px. */
  constructor(width: number, height: number, viewHeight: number) {
    this.width = width;
    this.height = height;
    this.scale = height / viewHeight;
  }

  draw(context: OffscreenCanvasRenderingContext2D, text: TextShown | null): void {
    if (!text || text.opacity <= 0 || text.text === "") return;
    let card = this.cards.get(text.text);
    if (!card) this.cards.set(text.text, (card = this.paint(text.text)));
    context.globalAlpha = Math.min(1, text.opacity);
    context.drawImage(card.canvas, card.x, card.y);
    context.globalAlpha = 1;
  }

  private paint(words: string): Card {
    const { scale } = this;
    // Laid out in a view of this size that lies over the page and is not seen.
    const room = document.createElement("div");
    room.setAttribute("aria-hidden", "true");
    room.style.cssText = `position:fixed;left:0;top:0;width:${this.width / scale}px;height:${this.height / scale}px;visibility:hidden;pointer-events:none;contain:strict`;
    const row = document.createElement("div");
    row.className = TEXT_ROOM_CLASS;
    row.style.cssText = `position:absolute;left:0;right:0;bottom:${TEXT_BOTTOM}px`;
    const card = document.createElement("p");
    card.className = TEXT_CARD_CLASS;
    card.textContent = words;
    row.append(card);
    room.append(row);
    document.body.append(room);
    try {
      const style = getComputedStyle(card);
      const origin = room.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const shadows = boxShadowsOf(style.boxShadow);
      const reach = Math.ceil(Math.max(0, ...shadows.map((s) => s.blur * 2 + Math.abs(s.spread) + Math.max(Math.abs(s.x), Math.abs(s.y)))) * scale) + 1;
      // The edges of the card stand on whole pixels, as the page has them.
      const left = Math.round((box.left - origin.left) * scale), top = Math.round((box.top - origin.top) * scale);
      const width = Math.round((box.right - origin.left) * scale) - left, height = Math.round((box.bottom - origin.top) * scale) - top;
      const canvas = new OffscreenCanvas(width + 2 * reach, height + 2 * reach);
      const c = canvas.getContext("2d")!;
      const radius = Number.parseFloat(style.borderTopLeftRadius) * scale || 0;
      const fillCard = (grow: number, color: string): void => {
        c.fillStyle = color;
        c.beginPath();
        c.roundRect(reach - grow, reach - grow, width + 2 * grow, height + 2 * grow, Math.max(0, radius + grow));
        c.fill();
      };
      for (const s of shadows) {
        c.shadowColor = s.color;
        c.shadowOffsetX = s.x * scale;
        c.shadowOffsetY = s.y * scale;
        c.shadowBlur = s.blur * scale;
        fillCard(s.spread * scale, style.backgroundColor);
      }
      c.shadowColor = "transparent";
      fillCard(0, style.backgroundColor);
      c.setTransform(scale, 0, 0, scale, reach - left - origin.left * scale, reach - top - origin.top * scale);
      c.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      if (style.letterSpacing !== "normal") c.letterSpacing = style.letterSpacing;
      c.fillStyle = style.color;
      const ascent = c.measureText("x").fontBoundingBoxAscent;
      const text = card.firstChild;
      for (const line of text instanceof Text ? linesOf(text) : []) c.fillText(line.text, line.left, line.top + ascent);
      return { canvas, x: left - reach, y: top - reach };
    } finally {
      room.remove();
    }
  }
}

/** Loads the font of the card for these texts, so the first picture has it already. */
export async function loadTextFont(texts: readonly string[]): Promise<void> {
  const words = texts.join("");
  if (words === "") return;
  await document.fonts.load(`600 17px ${getComputedStyle(document.body).fontFamily}`, words);
}

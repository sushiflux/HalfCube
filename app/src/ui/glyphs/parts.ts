// Symbols of parts that are put in several times (Tabler Icons: copy, copy-plus, clipboard, box-multiple, unlink, eye-dotted): copy and paste, an independent
// copy, all equal parts, a part cut off from the equal ones, and the eye of equal parts of which only some are shown.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    partCopy: true;
    partCopyPlus: true;
    partPaste: true;
    partsEqual: true;
    unlink: true;
    eyeDotted: true;
  }
}

const line = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;
const drawn = <T extends string>(d: T) => [{ t: "path", a: { ...line, d } }] as const;

const SHEETS =
  "M7 9.667A2.667 2.667 0 0 1 9.667 7h8.666A2.667 2.667 0 0 1 21 9.667v8.666A2.667 2.667 0 0 1 18.333 21H9.667A2.667 2.667 0 0 1 7 18.333zM4.012 16.737A2.005 2.005 0 0 1 3 15V5c0-1.1.9-2 2-2h10c.75 0 1.158.385 1.5 1";
const UNLINK = "M9 15l6-6M11 6l.463-.536a5 5 0 0 1 7.071 7.072L18 13M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0a4.972 4.972 0 0 1 0-7.071L6 11M17 22v-2M20 17h2M2 7h2M7 2v2";

const parts = {
  partCopy: drawn(SHEETS),
  partCopyPlus: drawn(`${SHEETS}M11 14h6M14 11v6`),
  partPaste: drawn("M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 0 4h-2a2 2 0 0 1-2-2"),
  partsEqual: drawn("M7 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM17 17v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2"),
  unlink: drawn(UNLINK),
  eyeDotted: drawn("M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0M21 12h.01M3 12h.01M5 15h.01M5 9h.01M19 15h.01M12 18h.01M12 6h.01M8 17h.01M8 7h.01M16 17h.01M16 7h.01M19 9h.01"),
} as const satisfies GlyphSet;

export default parts;

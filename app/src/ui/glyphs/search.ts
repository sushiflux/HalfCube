// Symbols of the command search that no tool of the toolbar owns. Tabler Icons (MIT, tabler.io/icons): "search" (the magnifier of the search field)
// "world" (the net), "history" (a clock with a back arrow: the command was used recently), "device-floppy", "file-export" and "file-import" (the menu entries Speichern, Exportieren and Importieren). General UI symbols in the same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    search: true;
    globe: true;
    history: true;
    deviceFloppy: true;
    fileExport: true;
    fileImport: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const search = {
  search: [{ t: "path", a: { ...common, d: "M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0m18 11l-6-6" } }],
  globe: [{ t: "path", a: { ...common, d: "M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0m.6-3h16.8M3.6 15h16.8M11.5 3a17 17 0 0 0 0 18m1-18a17 17 0 0 1 0 18" } }],
  deviceFloppy: [{ t: "path", a: { ...common, d: "M6 4h10l4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2m6 10a2 2 0 1 0 0 4a2 2 0 0 0 0-4m2-10v4H8V4" } }],
  fileExport: [{ t: "path", a: { ...common, d: "M14 3v4a1 1 0 0 0 1 1h4m-7.5 13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v5m-5 6h7m-3-3l3 3l-3 3" } }],
  fileImport: [{ t: "path", a: { ...common, d: "M14 3v4a1 1 0 0 0 1 1h4M5 13V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2h-5.5M2 19h7m-3-3l3 3l-3 3" } }],
  history: [{ t: "path", a: { ...common, d: "M12 8v4l2 2M3.05 11a9 9 0 1 1 .5 4m-.5 5v-5h5" } }],
} as const satisfies GlyphSet;

export default search;

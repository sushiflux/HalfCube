// Symbols of the timeline's playback bar and of grouped steps: play, pause, to the start, to the end, one step back, one step on, and the stack of a group
// (general interface symbols, Tabler outlines in the 24 px grid with stroke 2 like the rest of the general set).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    playerPlay: true;
    playerPause: true;
    playerSkipBack: true;
    playerSkipForward: true;
    playerStepBack: true;
    playerStepForward: true;
    stepGroup: true;
  }
}

const line = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;
const one = (d: string) => [{ t: "g", a: line, c: [{ t: "path", a: { d } }] }] as const;

const timeline = {
  playerPlay: one("M7 4v16l13-8z"),
  playerPause: one("M6 6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zm8 0a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1z"),
  playerSkipBack: one("M20 5v14L8 12zM4 5v14"),
  playerSkipForward: one("M4 5v14l12-7zm16 0v14"),
  playerStepBack: one("M21 5v14l-8-7zM10 5v14l-8-7z"),
  playerStepForward: one("M3 5v14l8-7zm11 0v14l8-7z"),
  stepGroup: one("m12 6l-8 4l8 4l8-4zm-8 8l8 4l8-4"),
} as const satisfies GlyphSet;

export default timeline;

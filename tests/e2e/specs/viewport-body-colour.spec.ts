// In the real program (demo page ?demo=viewport): the colour a user picks for a body comes out close to itself on a well lit face. Measures
// white, mid grey, black, saturated red, green, blue and yellow, and the default body colour, on the faces that point up, to the front and to
// the side, in light and dark mode, with the base look (everything off) and the three graphics levels, with WebGPU and with WebGL2.
// The table is written to the file named in HALFCUBE_COLOUR_TABLE (when set) before anything is checked.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import { BASE_GRAPHICS, graphicsForQuality, type GraphicsOptions } from "../../../app/src/viewport/graphics.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, hexToRgb, meanColour, pixelAt, type Rgb } from "../support/png.ts";
import { backendOf, demo, idle, setViewAndProjection, shootHost } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
type V3 = [number, number, number];
type Mode = "light" | "dark";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");

/** The look levels measured: the base look (everything off, "low") and the three graphics levels. */
const levels: readonly [string, GraphicsOptions][] = [
  ["low", { ...BASE_GRAPHICS }],
  ["standard", graphicsForQuality("standard")],
  ["high", graphicsForQuality("high")],
  ["maximum", graphicsForQuality("maximum")],
];

/** What a user can pick; "default" is a body without a colour of its own (the theme's body colour). */
const colours: readonly [string, string | undefined][] = [
  ["white", "#ffffff"],
  ["grey", "#808080"],
  ["black", "#000000"],
  ["red", "#ff0000"],
  ["green", "#00ff00"],
  ["blue", "#0000ff"],
  ["yellow", "#ffff00"],
  ["default", undefined],
];

const box = { min: [-40, -25, 0] as V3, max: [40, 25, 20] as V3 };
// The top, the front (-Y) and the right (+X) face of the box, seen from the front right above.
const faces: readonly [string, V3][] = [["top", [0, 0, 20]], ["front", [-10, -25, 10]], ["side", [40, 0, 10]]];
const view: ViewState = { target: [0, 0, 10], azimuth: 0.6, elevation: 0.5, distance: 220 };

/** Hue in degrees (0 .. 360) of a colour, or null for a grey. */
function hueOf([r, g, b]: Rgb): number | null {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 6) return null;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

interface Row {
  backend: string;
  mode: Mode;
  level: string;
  colour: string;
  picked: string;
  faces: Record<string, [number, number, number]>;
  background: [number, number, number];
}

async function waitRest(app: AppUnderTest, options: GraphicsOptions): Promise<void> {
  const { page } = app;
  await idle(page);
  if (options.restSamples <= 0 && !options.ambientOcclusion) return;
  await page.waitForFunction(
    (need) => {
      const i = (window as unknown as { __viewportDemo: { restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number } } }).__viewportDemo.restInfo();
      return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= need);
    },
    Math.min(16, options.restSamples || 1),
    { timeout: 60_000, polling: 100 },
  );
  await page.waitForTimeout(150);
}

for (const renderer of renderers) {
  test(`a picked body colour comes out close to itself on well lit faces, white clearly white (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(600_000);
    const { page } = app;
    const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", display: "shaded" });
    if (renderer === "webgl2") q.set("renderer", "webgl2");
    await app.open(`?${q.toString()}`);
    await page.waitForFunction(() => (window as unknown as { __viewportDemo?: unknown }).__viewportDemo !== undefined, undefined, { timeout: 60_000 });
    await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo.viewport;
      v.setGridVisible(false);
      v.setOriginVisible(false);
      v.setSketches([]);
      v.setPreview(null);
    });
    const backend = await backendOf(page);
    const rows: Row[] = [];
    for (const mode of ["light", "dark"] as const) {
      await demo<void>(page, "setTheme", ["praezision", mode]);
      await idle(page);
      await setViewAndProjection(page, view);
      for (const [level, options] of levels) {
        await demo<void>(page, "viewport.setGraphics", [options]);
        for (const [name, hex] of colours) {
          await demo<void>(page, "setBoxes", [[{ id: "box", min: box.min, max: box.max, ...(hex ? { color: hex } : {}) }]]);
          await waitRest(app, options);
          const shot = await shootHost(page);
          const got: Row["faces"] = {};
          for (const [face, p] of faces) {
            const c = await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [p]);
            if (!c) throw new Error(`The point of the ${face} face is not on the screen.`);
            const at = shot.at(c);
            got[face] = meanColour(shot.image, at.x, at.y, 1).map(Math.round) as [number, number, number];
          }
          rows.push({ backend, mode, level, colour: name, picked: hex ?? "default", faces: got, background: [...pixelAt(shot.image, 4, Math.floor(shot.image.height / 2))] as [number, number, number] });
        }
      }
    }
    const file = process.env["HALFCUBE_COLOUR_TABLE"];
    if (file) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file.replace(/\.json$/, `-${renderer}.json`), `${JSON.stringify(rows, null, 1)}\n`);
    }
    test.info().annotations.push({ type: `white top face (${backend})`, description: rows.filter((r) => r.colour === "white").map((r) => `${r.mode} ${r.level} ${r.faces["top"]!.join(",")}`).join(" | ") });

    const tokens = getTheme("praezision").tokens;
    const lightView = hexToRgb(tokens.light.viewport);
    const rowOf = (mode: Mode, level: string, colour: string) => rows.find((r) => r.mode === mode && r.level === level && r.colour === colour)!;
    for (const r of rows) {
      const where = `${r.backend} ${r.mode} ${r.level} ${r.colour}`;
      const top = r.faces["top"]!, front = r.faces["front"]!, side = r.faces["side"]!;
      // The base look has no roll-off of bright light: its white top face may reach pure white.
      const roll = r.level !== "low";
      expect(colourDistance(r.background, hexToRgb(tokens[r.mode].viewport)), `${where}: the view colour is untouched`).toBeLessThanOrEqual(1);
      if (r.colour === "white") {
        // White is clearly white on the top face, and the three faces of the box stay apart from each other.
        expect(Math.min(...top), `${where}: top face`).toBeGreaterThanOrEqual(235);
        expect(Math.max(...top), `${where}: top face does not burn out`).toBeLessThanOrEqual(roll ? 245 : 255);
        expect(top[0] - front[0], `${where}: top and front face apart`).toBeGreaterThanOrEqual(roll ? 6 : 10);
        expect(front[0] - side[0], `${where}: front and side face apart`).toBeGreaterThanOrEqual(15);
        // The body is told from the light view colour by its faces in the shade (its top face is as bright as the view colour).
        if (r.mode === "light") expect(colourDistance(side, lightView), `${where}: the side face against the view colour`).toBeGreaterThanOrEqual(25);
      }
      if (r.colour === "grey" && roll) expect(Math.abs(top[0] - 128), `${where}: a mid grey comes out as picked`).toBeLessThanOrEqual(8);
      if (r.colour === "black") expect(Math.max(...top, ...front, ...side), `${where}: black stays dark`).toBeLessThanOrEqual(40);
      if (r.colour === "default") {
        const picked = hexToRgb(tokens[r.mode].faceLeft);
        expect(colourDistance(top, picked), `${where}: the default colour on the top face`).toBeLessThanOrEqual(12);
      }
      if (r.colour === "red" || r.colour === "green" || r.colour === "blue" || r.colour === "yellow") {
        const hue = hueOf(hexToRgb(r.picked));
        for (const [face, c] of Object.entries(r.faces)) {
          const h = hueOf(c);
          expect(h, `${where} ${face}: still a colour`).not.toBeNull();
          expect(Math.abs(((h! - hue! + 540) % 360) - 180), `${where} ${face}: hue kept (${h?.toFixed(0)} against ${hue})`).toBeLessThanOrEqual(4);
        }
        expect(Math.max(...top), `${where}: strongest channel of the top face`).toBeGreaterThanOrEqual(225);
        expect(Math.max(...top), `${where}: strongest channel does not burn out`).toBeLessThanOrEqual(roll ? 245 : 255);
      }
    }
    // The environment light of High and Maximum matches the brightness of Standard on the bodies' faces (it changes shading on curved faces).
    for (const mode of ["light", "dark"] as const) {
      for (const colour of ["white", "grey", "default"]) {
        const standard = rowOf(mode, "standard", colour), high = rowOf(mode, "high", colour), maximum = rowOf(mode, "maximum", colour);
        for (const face of ["top", "front", "side"]) {
          expect(colourDistance(high.faces[face]!, standard.faces[face]!), `${backend} ${mode} ${colour} ${face}: High against Standard`).toBeLessThanOrEqual(8);
          expect(colourDistance(maximum.faces[face]!, high.faces[face]!), `${backend} ${mode} ${colour} ${face}: Maximum against High`).toBeLessThanOrEqual(4);
        }
      }
    }
    // Seen from a second place the three faces of a white body are still apart.
    await demo<void>(page, "setTheme", ["praezision", "light"]);
    await demo<void>(page, "viewport.setGraphics", [graphicsForQuality("standard")]);
    await demo<void>(page, "setBoxes", [[{ id: "box", min: box.min, max: box.max, color: "#ffffff" }]]);
    const secondView: ViewState = { target: [0, 0, 10], azimuth: 0.8, elevation: 0.6, distance: 220 };
    await setViewAndProjection(page, secondView);
    await waitRest(app, graphicsForQuality("standard"));
    const shot = await shootHost(page);
    const seen: number[] = [];
    for (const [, p] of faces) {
      const c = (await demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [p]))!;
      const at = shot.at(c);
      seen.push(Math.round(meanColour(shot.image, at.x, at.y, 1)[0]));
    }
    test.info().annotations.push({ type: `white from a second place (${backend})`, description: `top, front, side ${seen.join(", ")}` });
    expect(seen[0]! - seen[1]!, "second view: top against front").toBeGreaterThanOrEqual(6);
    expect(seen[1]! - seen[2]!, "second view: front against side").toBeGreaterThanOrEqual(8);
  });
}

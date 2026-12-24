// Makes the picture on the first page of the welcome screen (app/src/screens/welcome/pictures): one model, one camera, cut by a line at 45 degrees; on the
// left a photograph of the 3D view of the running program, on the right the picture the picture program calculates. Run it again when the model, the look of
// the 3D view, the moods in app/src/render/light.ts or the picture program change:
//
//   node scripts/render/welcome-picture.ts --model <project.hcube> --engine <halfcube-engine.exe> --program <halfcube-render.exe> --bundle <folder>
//        [--samples 1024] [--noise 0.004] [--only light,dark] [--work <folder>] [--out <folder>] [--png]
//
// --bundle: the program with desktop/ and web/, built with the test hooks (npm run test:e2e builds one).
// The answers of the engine, the photographs and the calculated pictures are kept in the work folder; delete them there to make them anew.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { constants, setPriority } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { RenderSetup } from "../../app/src/document/types.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram } from "../../app/src/render/generated/protocol.ts";
import { encodePng } from "../../app/src/render/png.ts";
import { length, scale, type Vec3 } from "../../app/src/viewport/math.ts";
import type { CameraPose } from "../../app/src/viewport/types.ts";
import { NativeTransport } from "../../desktop/src/native-transport.ts";
import { compose, type Sheet } from "./welcome-compose.ts";
import { openModel, type WelcomeScene } from "./welcome-model.ts";
import { photographView, type ViewPhotos } from "./welcome-view.ts";

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const needed = (name: string): string => {
  const value = option(name);
  if (!value) throw new Error(`--${name} is missing.`);
  return resolve(value);
};
const work = resolve(option("work") ?? "_build/welcome-picture/work");
const out = resolve(option("out") ?? fileURLToPath(new URL("../../app/src/screens/welcome/pictures", import.meta.url)));
/** Of the picture program, for the last picture; a draft does with 32. */
const samples = Number(option("samples") ?? 1024), noise = Number(option("noise") ?? 0.004);

/** Twice the size it is shown at, so it stays sharp on a scaled display. */
const SIZE = { width: 880, height: 960 };
const RAD = Math.PI / 180;

/** A little above the middle, so the lid is seen from the side; one pose for both halves. */
const FOV = 28 * RAD;
/** The point the camera looks at and the direction towards the eye, as a pose with this many millimetres from top to bottom at the target. */
function poseFrom(target: Vec3, from: Vec3, height: number, fovY: number): CameraPose {
  const back = scale(from, height / 2 / Math.tan(fovY / 2) / length(from));
  return { eye: [target[0] + back[0], target[1] + back[1], target[2] + back[2]], target, up: [0, 0, 1], projection: "perspective", orthoHeight: height };
}
const pose = poseFrom([-45, -230, 233], [-0.86, -1, 0.1], 670, FOV);

/** The light of each look of the program. The dark one is turned, or its lamps show as hard strips in the panes, and set cooler to keep the side neutral. */
const LIGHTS: Record<"light" | "dark", Partial<RenderSetup>> = {
  light: { mood: "studio", brightness: -20, shadow: 40, direction: 0, warmth: 0, mirror: false, transparent: true, blur: 0, focalLength: undefined },
  dark: { mood: "dark", brightness: 0, shadow: 50, direction: -40, warmth: -50, mirror: false, transparent: true, blur: 0, focalLength: undefined },
};

/** A lamp under the lid, as a case like this has one. */
const INSIDE = { light: { r: 6.8, g: 6.9, b: 7.1 }, dark: { r: 4.4, g: 4.9, b: 5.6 } };

/** The scene with that lamp; it hangs under the middle of the open space behind the glass. */
function lit(scene: WelcomeScene, look: "light" | "dark", toScene: (p: Vec3) => Vec3): WelcomeScene {
  const { message } = scene;
  const [x, y, z] = toScene([-100, -230, 402]);
  const lamp = { center: { x, y, z }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, width: 0.14, height: 0.34, radiance: INSIDE[look] };
  return { ...scene, message: { ...message, light: { ...message.light, lamps: [...message.light.lamps, lamp] } } };
}

async function calculate(scene: WelcomeScene): Promise<Buffer> {
  const transport = new NativeTransport({ exe: needed("program"), what: "render" });
  let answer: ((message: FromProgram, payload: Uint8Array) => void) | null = null;
  transport.onMessage = (header, payload) => answer?.(readFromProgram(JSON.parse(header), payload?.byteLength ?? 0), new Uint8Array(payload ?? new ArrayBuffer(0)));
  const until = (wanted: FromProgram["type"]): Promise<Uint8Array> =>
    new Promise((done, failed) => {
      transport.onExit = (info) => failed(new Error(info.message));
      answer = (message, payload) => {
        if (message.type === wanted) done(payload);
        else if (message.type === "error") failed(new Error(`${message.code}: ${message.message}`));
      };
    });
  await transport.start();
  try {
    if (transport.pid) setPriority(transport.pid, constants.priority.PRIORITY_LOW);
    const ready = until("ready");
    transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
    await ready;
    const taken = until("sceneReady");
    transport.send(JSON.stringify(scene.message), scene.payload);
    await taken;
    const done = until("result");
    transport.send(JSON.stringify({ type: "render", job: 1, scene: scene.message.scene, size: SIZE, samples, noiseThreshold: noise, seconds: 0, denoise: true }), null);
    const pixels = await done;
    return Buffer.from(await encodePng(SIZE.width, SIZE.height, pixels.subarray(0, SIZE.width * SIZE.height * 4)));
  } finally {
    transport.onExit = null;
    transport.kill();
  }
}

async function photographs(look: "light" | "dark"): Promise<ViewPhotos> {
  const path = (ground: string, on: string): string => join(work, `view-${look}-${ground}-${on}.png`);
  const pairs = (["whole", "bare"] as const).flatMap((ground) => (["black", "white"] as const).map((on) => ({ ground, on, file: path(ground, on) })));
  if (!pairs.every((p) => existsSync(p.file))) {
    const photos = await photographView({ bundle: needed("bundle"), engine: needed("engine"), file: needed("model"), look, pose, fovY: FOV, size: SIZE });
    for (const { ground, on, file } of pairs) writeFileSync(file, photos[ground][on]);
  }
  const read = (ground: "whole" | "bare"): ViewPhotos["whole"] => ({ black: readFileSync(path(ground, "black")), white: readFileSync(path(ground, "white")) });
  return { whole: read("whole"), bare: read("bare") };
}

const model = await openModel(needed("model"), needed("engine"), work);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const look of ["light", "dark"] as const) {
    if (option("only") && !option("only")!.split(",").includes(look)) continue;
    const kept = join(work, `${look}-${samples}.png`);
    if (!existsSync(kept)) {
      const began = Date.now();
      writeFileSync(kept, await calculate(lit(model.scene(pose, LIGHTS[look], 1, FOV), look, model.toScene)));
      console.log(`${look}: calculated in ${Math.round((Date.now() - began) / 1000)} s`);
    }
    // The model always as the light look shows it: on a white case the pale edges of the dark look would hardly be seen. The grid has the look of the picture.
    const view: ViewPhotos = { whole: (await photographs(look)).whole, bare: (await photographs("light")).bare };
    const sheet: Sheet = { ...SIZE, look, picture: readFileSync(kept), view };
    const files = await compose(browser, sheet);
    writeFileSync(join(out, `${look}.webp`), files.webp);
    if (process.argv.includes("--png")) writeFileSync(join(work, `${look}-sheet.png`), files.png);
    console.log(`${look}.webp  ${(files.webp.byteLength / 1024).toFixed(0)} KiB`);
  }
} finally {
  await browser.close();
}

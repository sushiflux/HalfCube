// A height-adjustable desk built by hand, the way a person builds it: only the mouse and the keyboard, no command interface and no hook that changes the document. Five
// parameters, 58 steps of the timeline: construction planes at heights given by formulas, rounded rectangles drawn with the rectangle tool and the sketch tool "Fillet",
// distances from the origin made by clicking the origin and a line and typing a formula, circles with their diameter typed, an offset ring for the walls of the three
// nested tubes of each leg, extrusions in the dialog (one side, flipped, join, cut, several areas chosen with Shift), fillets of edges chosen with Shift, a cable tray
// drawn as a closed outline, bodies renamed in the browser and given their appearance. After the tubes the height is changed to 1290 and back (the tubes slide into
// each other). At the end the fifteen bodies are compared with the numbers the same desk has when it is made by a script (volume and bounding box of each) at the height
// 740, 640 and 1290 and at the limits of the width and of the depth: no step may turn red.
// The folder named by HALFCUBE_E2E_STEP_SHOTS (if set) gets one picture per step.
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodies, modelSettled } from "../support/block5.ts";
import { at, chooseTool, click, openMain, readView } from "../support/sketch-drive.ts";
import type { V3 } from "../support/block4.ts";
import {
  addParameters,
  bodyIds,
  drawRectangle,
  expectFullyDefined,
  expectStepsOk,
  finishSketch,
  lookOf,
  newBodyAfter,
  offsetPlane,
  renameBody,
  setParameter,
  setShown,
  startSketch,
  stepShot,
  frameFrom,
} from "../support/hand-build.ts";
import * as K from "../support/hand-build-desk.ts";

/** What the script-made desk has for each body: volume in mm3, then the corners of its bounding box (min x, y, z, max x, y, z) in mm. */
type Facts = readonly [number, number, number, number, number, number, number];
const ORDER = [
  "Tischplatte",
  "Füße",
  "Stellfüße",
  "Säulen unten",
  "Säulen Mitte",
  "Säulen oben",
  "Tischrahmen",
  "Plattenschrauben",
  "Motoren",
  "Steuerung",
  "Handschalter",
  "Handschalter Tasten",
  "Kabelwanne",
  "Kabelwanne Schrauben",
  "Kabeldurchlass",
] as const;
type Name = (typeof ORDER)[number];

const REFERENCE: Record<string, Record<Name, Facts>> = {
  h740: {
    "Tischplatte": [31888822.062, -800, -400, 715, 800, 400, 740],
    "Füße": [2656321.517, -560, -350, 10, 560, 350, 34],
    "Stellfüße": [50265.482, -540, -335, 0, 540, 335, 10],
    "Säulen unten": [1011547.686, -555, -50, 34, 555, 50, 569],
    "Säulen Mitte": [936819.444, -552, -47, 94, 552, 47, 621],
    "Säulen oben": [726783.471, -549, -44, 154, 549, 44, 675],
    "Tischrahmen": [5262000, -580, -330, 675, 580, 160, 715],
    "Plattenschrauben": [796.394, -526.5, -311.5, 682, 526.5, -298.5, 685],
    "Motoren": [1438401.553, -478, -42, 613, 478, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 600, -398, 698, 730, -348, 715],
    "Handschalter Tasten": [546.265, 610, -399, 703, 714, -398, 710],
    "Kabelwanne": [526935.218, -440, 202, 633, 440, 358, 715],
    "Kabelwanne Schrauben": [636.173, -404.5, 205.5, 710.5, 404.5, 354.5, 713],
    "Kabeldurchlass": [28013.451, -43, 237, 718, 43, 323, 743],
  },
  h640: {
    "Tischplatte": [31888822.062, -800, -400, 615, 800, 400, 640],
    "Füße": [2656321.517, -560, -350, 10, 560, 350, 34],
    "Stellfüße": [50265.482, -540, -335, 0, 540, 335, 10],
    "Säulen unten": [1011547.686, -555, -50, 34, 555, 50, 569],
    "Säulen Mitte": [936819.444, -552, -47, 44, 552, 47, 571],
    "Säulen oben": [726783.471, -549, -44, 54, 549, 44, 575],
    "Tischrahmen": [5262000, -580, -330, 575, 580, 160, 615],
    "Plattenschrauben": [796.394, -526.5, -311.5, 582, 526.5, -298.5, 585],
    "Motoren": [1438401.553, -478, -42, 513, 478, 42, 575],
    "Steuerung": [840422.229, -130, -60, 579, 130, 30, 615],
    "Handschalter": [108660.638, 600, -398, 598, 730, -348, 615],
    "Handschalter Tasten": [546.265, 610, -399, 603, 714, -398, 610],
    "Kabelwanne": [526935.218, -440, 202, 533, 440, 358, 615],
    "Kabelwanne Schrauben": [636.173, -404.5, 205.5, 610.5, 404.5, 354.5, 613],
    "Kabeldurchlass": [28013.451, -43, 237, 618, 43, 323, 643],
  },
  h1290: {
    "Tischplatte": [31888822.062, -800, -400, 1265, 800, 400, 1290],
    "Füße": [2656321.517, -560, -350, 10, 560, 350, 34],
    "Stellfüße": [50265.482, -540, -335, 0, 540, 335, 10],
    "Säulen unten": [1011547.686, -555, -50, 34, 555, 50, 569],
    "Säulen Mitte": [936819.444, -552, -47, 369, 552, 47, 896],
    "Säulen oben": [726783.471, -549, -44, 704, 549, 44, 1225],
    "Tischrahmen": [5262000, -580, -330, 1225, 580, 160, 1265],
    "Plattenschrauben": [796.394, -526.5, -311.5, 1232, 526.5, -298.5, 1235],
    "Motoren": [1438401.553, -478, -42, 1163, 478, 42, 1225],
    "Steuerung": [840422.229, -130, -60, 1229, 130, 30, 1265],
    "Handschalter": [108660.638, 600, -398, 1248, 730, -348, 1265],
    "Handschalter Tasten": [546.265, 610, -399, 1253, 714, -398, 1260],
    "Kabelwanne": [526935.218, -440, 202, 1183, 440, 358, 1265],
    "Kabelwanne Schrauben": [636.173, -404.5, 205.5, 1260.5, 404.5, 354.5, 1263],
    "Kabeldurchlass": [28013.451, -43, 237, 1268, 43, 323, 1293],
  },
  b1200: {
    "Tischplatte": [23890968.081, -600, -400, 715, 600, 400, 740],
    "Füße": [2656321.517, -360, -350, 10, 360, 350, 34],
    "Stellfüße": [50265.482, -340, -335, 0, 340, 335, 10],
    "Säulen unten": [1011547.686, -355, -50, 34, 355, 50, 569],
    "Säulen Mitte": [936819.444, -352, -47, 94, 352, 47, 621],
    "Säulen oben": [726783.471, -349, -44, 154, 349, 44, 675],
    "Tischrahmen": [4302000, -380, -330, 675, 380, 160, 715],
    "Plattenschrauben": [796.394, -326.5, -311.5, 682, 326.5, -298.5, 685],
    "Motoren": [1438401.553, -278, -42, 613, 278, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 400, -398, 698, 530, -348, 715],
    "Handschalter Tasten": [546.265, 410, -399, 703, 514, -398, 710],
    "Kabelwanne": [278255.574, -240, 202, 633, 240, 358, 715],
    "Kabelwanne Schrauben": [636.173, -204.5, 205.5, 710.5, 204.5, 354.5, 713],
    "Kabeldurchlass": [28013.451, -43, 237, 718, 43, 323, 743],
  },
  b2000: {
    "Tischplatte": [39886676.044, -1000, -400, 715, 1000, 400, 740],
    "Füße": [2656321.517, -760, -350, 10, 760, 350, 34],
    "Stellfüße": [50265.482, -740, -335, 0, 740, 335, 10],
    "Säulen unten": [1011547.686, -755, -50, 34, 755, 50, 569],
    "Säulen Mitte": [936819.444, -752, -47, 94, 752, 47, 621],
    "Säulen oben": [726783.471, -749, -44, 154, 749, 44, 675],
    "Tischrahmen": [6222000, -780, -330, 675, 780, 160, 715],
    "Plattenschrauben": [796.394, -726.5, -311.5, 682, 726.5, -298.5, 685],
    "Motoren": [1438401.553, -678, -42, 613, 678, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 800, -398, 698, 930, -348, 715],
    "Handschalter Tasten": [546.265, 810, -399, 703, 914, -398, 710],
    "Kabelwanne": [775614.863, -640, 202, 633, 640, 358, 715],
    "Kabelwanne Schrauben": [636.173, -604.5, 205.5, 710.5, 604.5, 354.5, 713],
    "Kabeldurchlass": [28013.451, -43, 237, 718, 43, 323, 743],
  },
  t700: {
    "Tischplatte": [27889358.567, -800, -350, 715, 800, 350, 740],
    "Füße": [2275411.783, -560, -300, 10, 560, 300, 34],
    "Stellfüße": [50265.482, -540, -285, 0, 540, 285, 10],
    "Säulen unten": [1011547.686, -555, -50, 34, 555, 50, 569],
    "Säulen Mitte": [936819.444, -552, -47, 94, 552, 47, 621],
    "Säulen oben": [726783.471, -549, -44, 154, 549, 44, 675],
    "Tischrahmen": [4992000, -580, -280, 675, 580, 120, 715],
    "Plattenschrauben": [796.394, -526.5, -261.5, 682, 526.5, -248.5, 685],
    "Motoren": [1438401.553, -478, -42, 613, 478, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 600, -348, 698, 730, -298, 715],
    "Handschalter Tasten": [546.265, 610, -349, 703, 714, -348, 710],
    "Kabelwanne": [526935.218, -440, 152, 633, 440, 308, 715],
    "Kabelwanne Schrauben": [636.173, -404.5, 155.5, 710.5, 404.5, 304.5, 713],
    "Kabeldurchlass": [28013.451, -43, 187, 718, 43, 273, 743],
  },
  t900: {
    "Tischplatte": [35888285.558, -800, -450, 715, 800, 450, 740],
    "Füße": [3037231.25, -560, -400, 10, 560, 400, 34],
    "Stellfüße": [50265.482, -540, -385, 0, 540, 385, 10],
    "Säulen unten": [1011547.686, -555, -50, 34, 555, 50, 569],
    "Säulen Mitte": [936819.444, -552, -47, 94, 552, 47, 621],
    "Säulen oben": [726783.471, -549, -44, 154, 549, 44, 675],
    "Tischrahmen": [5562000, -580, -380, 675, 580, 210, 715],
    "Plattenschrauben": [796.394, -526.5, -361.5, 682, 526.5, -348.5, 685],
    "Motoren": [1438401.553, -478, -42, 613, 478, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 600, -448, 698, 730, -398, 715],
    "Handschalter Tasten": [546.265, 610, -449, 703, 714, -448, 710],
    "Kabelwanne": [526935.218, -440, 252, 633, 440, 408, 715],
    "Kabelwanne Schrauben": [636.173, -404.5, 255.5, 710.5, 404.5, 404.5, 713],
    "Kabeldurchlass": [28013.451, -43, 287, 718, 43, 373, 743],
  },
  b1200t700: {
    "Tischplatte": [20891504.585, -600, -350, 715, 600, 350, 740],
    "Füße": [2275411.783, -360, -300, 10, 360, 300, 34],
    "Stellfüße": [50265.482, -340, -285, 0, 340, 285, 10],
    "Säulen unten": [1011547.686, -355, -50, 34, 355, 50, 569],
    "Säulen Mitte": [936819.444, -352, -47, 94, 352, 47, 621],
    "Säulen oben": [726783.471, -349, -44, 154, 349, 44, 675],
    "Tischrahmen": [4032000, -380, -280, 675, 380, 120, 715],
    "Plattenschrauben": [796.394, -326.5, -261.5, 682, 326.5, -248.5, 685],
    "Motoren": [1438401.553, -278, -42, 613, 278, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 400, -348, 698, 530, -298, 715],
    "Handschalter Tasten": [546.265, 410, -349, 703, 514, -348, 710],
    "Kabelwanne": [278255.574, -240, 152, 633, 240, 308, 715],
    "Kabelwanne Schrauben": [636.173, -204.5, 155.5, 710.5, 204.5, 304.5, 713],
    "Kabeldurchlass": [28013.451, -43, 187, 718, 43, 273, 743],
  },
  b2000t900: {
    "Tischplatte": [44886139.539, -1000, -450, 715, 1000, 450, 740],
    "Füße": [3037231.25, -760, -400, 10, 760, 400, 34],
    "Stellfüße": [50265.482, -740, -385, 0, 740, 385, 10],
    "Säulen unten": [1011547.686, -755, -50, 34, 755, 50, 569],
    "Säulen Mitte": [936819.444, -752, -47, 94, 752, 47, 621],
    "Säulen oben": [726783.471, -749, -44, 154, 749, 44, 675],
    "Tischrahmen": [6522000, -780, -380, 675, 780, 210, 715],
    "Plattenschrauben": [796.394, -726.5, -361.5, 682, 726.5, -348.5, 685],
    "Motoren": [1438401.553, -678, -42, 613, 678, 42, 675],
    "Steuerung": [840422.229, -130, -60, 679, 130, 30, 715],
    "Handschalter": [108660.638, 800, -448, 698, 930, -398, 715],
    "Handschalter Tasten": [546.265, 810, -449, 703, 914, -448, 710],
    "Kabelwanne": [775614.863, -640, 252, 633, 640, 408, 715],
    "Kabelwanne Schrauben": [636.173, -604.5, 255.5, 710.5, 604.5, 404.5, 713],
    "Kabeldurchlass": [28013.451, -43, 287, 718, 43, 373, 743],
  },
};

/** Drawn circles and typed sizes are exact; the dimensions leave some millionths of a millimetre of the solver: volumes agree to a ten thousandth part. */
const VOLUME_TOLERANCE = 1e-4;

/** The ids of the bodies by the names they were given in the browser tree. */
async function idsByName(page: Page): Promise<Record<string, string>> {
  return (await K.namedIds(page)).bodies;
}

/** Compares the fifteen bodies with the reference of one setting (polls until the model has settled): the volume to a ten thousandth part, the corners to a hundredth of a millimetre. */
async function expectDesk(page: Page, setting: string): Promise<void> {
  const want = REFERENCE[setting]!;
  const ids = await idsByName(page);
  await expect
    .poll(
      async () => {
        await modelSettled(page);
        const shown = await bodies(page);
        const problems: string[] = [];
        if (shown.length !== ORDER.length) problems.push(`${shown.length} bodies`);
        for (const name of ORDER) {
          const b = shown.find((x) => x.id === ids[name]);
          if (!b) {
            problems.push(`${name} is missing`);
            continue;
          }
          const w = want[name];
          if (Math.abs(b.volume - w[0]) > VOLUME_TOLERANCE * w[0]) problems.push(`${name}: volume ${b.volume} instead of ${w[0]}`);
          const c = [b.bbox.min.x, b.bbox.min.y, b.bbox.min.z, b.bbox.max.x, b.bbox.max.y, b.bbox.max.z];
          c.forEach((v, i) => {
            if (Math.abs(v - w[i + 1]!) > 0.006) problems.push(`${name}: corner ${i} is ${v} instead of ${w[i + 1]}`);
          });
        }
        return problems;
      },
      { message: `${setting}: the desk matches the script-made desk`, timeout: 40_000, intervals: [300, 500, 1000] },
    )
    .toEqual([]);
}

/** One body now: volume to a ten thousandth part. */
async function expectVolumeNow(page: Page, name: string, volume: number, step: string): Promise<void> {
  const ids = await idsByName(page);
  await expect
    .poll(
      async () => {
        await modelSettled(page);
        return (await bodies(page)).find((b) => b.id === ids[name])?.volume ?? -1;
      },
      { message: `${step}: volume of ${name}` },
    )
    .toBeCloseTo(volume, -Math.floor(Math.log10(volume * VOLUME_TOLERANCE)));
}

/** The camera for a picture: the points in the frame, seen from the direction, that far away. */
async function look(page: Page, points: readonly V3[], from: V3, distance: number): Promise<void> {
  await frameFrom(page, points, from, distance);
}

const ALL: readonly V3[] = [[-800, -400, 0], [800, 400, 740]];
const FRONT_LEFT_ABOVE: V3 = [0.55, -1, 0.7];
const FRONT_LEFT_BELOW: V3 = [0.55, -1, -0.7];

test.afterEach(async ({ app }, info) => {
  // A picture of the window where a failure happened (next to the step pictures when a folder is named).
  const folder = process.env.HALFCUBE_E2E_STEP_SHOTS;
  if (folder && info.status !== info.expectedStatus) await app.page.screenshot({ path: join(folder, "fehler.png") });
});

test("a height-adjustable desk built by hand with the mouse and the keyboard", async ({ app }) => {
  test.setTimeout(60 * 60_000);
  const page = app.page;
  await openMain(app, "lang=de");
  let picture = 0;
  /** A picture after the step with this number of the timeline. */
  const shot = async (name: string): Promise<void> => {
    picture = await page.locator("[data-testid^='timeline-step-']").count();
    await stepShot(page, picture, name.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss"));
  };
  const L = "Breite / 2 - 280 mm";
  /** The window "Parameter ändern" opened for a picture (it floats over the view and does not block it) and closed again. */
  const parametersShot = async (number: number, name: string): Promise<void> => {
    await page.getByTestId("toolgroup-modify-menu").click();
    await page.getByTestId("toolmenu-parameters").click();
    await expect(page.getByTestId("parameters-dialog")).toBeVisible();
    await stepShot(page, number, name);
    // The table is short: a second picture shows its last rows.
    const moved = await page.getByTestId("param-table-area").evaluate((area) => {
      let did = false;
      for (const el of [area, ...Array.from(area.querySelectorAll<HTMLElement>("*"))]) {
        if (el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== "visible") {
          el.scrollTop = el.scrollHeight;
          did = true;
        }
      }
      return did;
    });
    if (moved) await stepShot(page, number, `${name}-unten`);
    await page.getByTestId("param-close").click();
    await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);
  };
  /** A construction plane (offset of an origin plane) with its picture. */
  const plane = async (origin: "xy" | "xz" | "yz", distance: string, name: string): Promise<string> => {
    const made = await offsetPlane(page, origin, distance, name);
    await shot(name.toLowerCase().replace(/ /g, "-"));
    return made;
  };
  const id = {} as Record<Name, string>;

  // A. Parameters ---------------------------------------------------------------------------------------------------------------------------------------
  await test.step("0 Parameter", async () => {
    await addParameters(page, [
      ["Breite", "1600 mm"],
      ["Tiefe", "800 mm"],
      ["Höhe", "740 mm"],
      ["Plattenunterkante", "Höhe - 25 mm"],
      ["Hub", "Höhe - 640 mm"],
    ]);
    await page.getByTestId("tree-row-origin").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("tree-row-plane:xy")).toBeVisible();
    await parametersShot(0, "parameter");
  });

  // B. The top ------------------------------------------------------------------------------------------------------------------------------------------
  await test.step("1-4 Tischplatte", async () => {
    const planeTop = await plane("xy", "Plattenunterkante", "Ebene Plattenunterkante");
    await startSketch(page, { datum: planeTop });
    K.forgetView();
    await K.roundedRectangle(page, -800, -400, 800, 400, 10);
    await K.distancesToLines(page, [-900, -500, 900, 500], [
      { axis: "y", at: -400, mid: 0, text: "Tiefe / 2" },
      { axis: "y", at: 400, mid: 0, text: "Tiefe / 2" },
      { axis: "x", at: -800, mid: 0, text: "Breite / 2" },
      { axis: "x", at: 800, mid: 0, text: "Breite / 2" },
    ]);
    await expectFullyDefined(page);
    await finishSketch(page);
    await shot("skizze-tischplatte");
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[0, 0, 715]], from: [0.2, -0.3, 1], distance: "25", operation: "new" });
    id["Tischplatte"] = await newBodyAfter(page, before);
    await renameBody(page, id["Tischplatte"], "Tischplatte");
    await look(page, ALL, FRONT_LEFT_ABOVE, 4800);
    await shot("tischplatte");
    await K.filletEdges(page, "2.5", [
      { at: [0, -400, 740], from: [0.3, -0.6, 1] },
      { at: [0, -400, 715], from: [0.3, -0.6, -1] },
    ]);
    await lookOf(page, id["Tischplatte"], "beech");
    await look(page, ALL, FRONT_LEFT_ABOVE, 4800);
    await shot("tischplatte-rundung");
    await expectVolumeNow(page, "Tischplatte", 31985033.337, "4 Tischplatte Rundung");
  });

  // C. The legs: three tubes inside each other, from the top one to the bottom one (a sketch that is drawn stays pickable when it is hidden, so the areas of the
  // lower tubes are chosen from below before their own sketches exist) -------------------------------------------------------------------------------------
  const tube = async (name: Name, planeText: string, planeName: string, a: number, b: number, r: number, wall: string, z: number): Promise<void> => {
    const plane = await offsetPlane(page, "xy", planeText, planeName);
    await shot(planeName.toLowerCase().replace(/ /g, "-"));
    await startSketch(page, { datum: plane });
    K.forgetView();
    // The wall: the same shape once more, smaller by the wall on every side. It is drawn inside first (a wall of 2.5 mm is too thin to click) and the distances put it in its place.
    const t = Number(wall);
    const inset = r + 6; // the corner of the inner shape stays clear of the centres of the outer corner arcs (a point near them would snap onto them)
    for (const c of [-520, 520]) await K.roundedRectangle(page, c - a, -b, c + a, b, r);
    for (const c of [-520, 520]) await K.roundedRectangle(page, c - (a - inset), -(b - inset), c + (a - inset), b - inset, Math.max(r - t, 0.5));
    const items: K.LineDistance[] = [];
    for (const c of [-520, 520]) {
      const zoom = [c - a - 10, -b - 10, c + a + 10, b + 10] as const;
      const sign = (side: number): string => (c < 0 ? (side < 0 ? "+" : "-") : side < 0 ? "-" : "+");
      for (const [half, up, drawn] of [[a, b, 0], [a - t, b - t, inset]] as const) {
        const hx = drawn === 0 ? a : a - inset;
        const hy = drawn === 0 ? b : b - inset;
        items.push({ axis: "y", at: -hy, mid: c, text: String(up), zoom });
        items.push({ axis: "y", at: hy, mid: c, text: String(up), zoom });
        items.push({ axis: "x", at: c - hx, mid: 0, text: `${L} ${sign(-1)} ${half} mm`, zoom });
        items.push({ axis: "x", at: c + hx, mid: 0, text: `${L} ${sign(1)} ${half} mm`, zoom });
      }
    }
    await K.distancesToLines(page, [-650, -130, 650, 130], items);
    await expectFullyDefined(page);
    await K.zoomTo(page, [-650, -130, 650, 130]);
    await shot(`skizze-${name.toLowerCase().replace(/ /g, "-")}`);
    await finishSketch(page);
    const before = await bodyIds(page);
    const y = b - Number(wall) / 2;
    await K.extrudeAreas(page, { areas: [[-520, y, z], [520, y, z]], from: [0.2, -0.3, -1], viewDistance: 3200, distance: name === "Säulen oben" ? "521" : name === "Säulen Mitte" ? "527" : "535", operation: "new" });
    id[name] = await newBodyAfter(page, before);
    await renameBody(page, id[name], name);
  };
  await test.step("5-7 Säulen oben", async () => {
    await tube("Säulen oben", "Hub + 54 mm", "Ebene Säulen oben", 29, 44, 3, "2.5", 154);
    await lookOf(page, id["Säulen oben"], "aluminium");
    await look(page, [[-555, -50, 154], [555, 50, 675]], FRONT_LEFT_BELOW, 2600);
    await shot("saeulen-oben");
    await expectVolumeNow(page, "Säulen oben", 726783.471, "7 Säulen oben");
  });
  await test.step("8-10 Säulen Mitte", async () => {
    await tube("Säulen Mitte", "Hub / 2 + 44 mm", "Ebene Säulen Mitte", 32, 47, 6, "3", 94);
    await lookOf(page, id["Säulen Mitte"], "zinc");
    await look(page, [[-555, -50, 94], [555, 50, 675]], FRONT_LEFT_BELOW, 2600);
    await shot("saeulen-mitte");
    await expectVolumeNow(page, "Säulen Mitte", 936819.444, "10 Säulen Mitte");
  });
  await test.step("11-13 Säulen unten", async () => {
    await tube("Säulen unten", "34", "Ebene Säulen unten", 35, 50, 9, "3", 34);
    await lookOf(page, id["Säulen unten"], "steel");
    await look(page, [[-555, -50, 34], [555, 50, 675]], FRONT_LEFT_BELOW, 2600);
    await shot("saeulen-unten");
    await expectVolumeNow(page, "Säulen unten", 1011547.686, "13 Säulen unten");
  });
  await test.step("Prüfpunkt: Höhe 1290 und zurück", async () => {
    await setParameter(page, "Höhe", "1290 mm");
    await parametersShot(13, "parameter-hoehe-1290");
    await expect
      .poll(async () => {
        await modelSettled(page);
        const ids = await idsByName(page);
        const z = async (n: Name): Promise<number[]> => {
          const b = (await bodies(page)).find((x) => x.id === ids[n]);
          return b ? [Math.round(b.bbox.min.z * 100) / 100, Math.round(b.bbox.max.z * 100) / 100] : [];
        };
        return [await z("Säulen oben"), await z("Säulen Mitte"), await z("Säulen unten"), await z("Tischplatte")];
      })
      .toEqual([[704, 1225], [369, 896], [34, 569], [1265, 1290]]);
    await look(page, [[-800, -400, 0], [800, 400, 1290]], [0.55, -1, 0.15], 6400);
    await shot("pruefpunkt-hoehe-1290");
    await setParameter(page, "Höhe", "740 mm");
    await expect
      .poll(async () => {
        await modelSettled(page);
        const ids = await idsByName(page);
        const b = (await bodies(page)).find((x) => x.id === ids["Säulen oben"]);
        return b ? Math.round(b.bbox.min.z * 100) / 100 : -1;
      })
      .toBe(154);
  });

  // D. The feet --------------------------------------------------------------------------------------------------------------------------------------------
  await test.step("14-17 Füße", async () => {
    const planeFuesse = await plane("xy", "10", "Ebene Füße");
    await startSketch(page, { datum: planeFuesse });
    K.forgetView();
    await K.roundedRectangle(page, -560, -350, -480, 350, 14);
    await K.roundedRectangle(page, 480, -350, 560, 350, 14);
    await K.distancesToLines(page, [-650, -380, 650, 380], [
      { axis: "y", at: -350, mid: -520, text: "Tiefe / 2 - 50 mm" },
      { axis: "y", at: 350, mid: -520, text: "Tiefe / 2 - 50 mm" },
      { axis: "x", at: -560, mid: 0, text: `${L} + 40 mm` },
      { axis: "x", at: -480, mid: 0, text: `${L} - 40 mm` },
      { axis: "y", at: -350, mid: 520, text: "Tiefe / 2 - 50 mm" },
      { axis: "y", at: 350, mid: 520, text: "Tiefe / 2 - 50 mm" },
      { axis: "x", at: 480, mid: 0, text: `${L} - 40 mm` },
      { axis: "x", at: 560, mid: 0, text: `${L} + 40 mm` },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-fuesse");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-520, 0, 10], [520, 0, 10]], from: [0.2, -0.3, -1], viewDistance: 3200, distance: "24", operation: "new" });
    id["Füße"] = await newBodyAfter(page, before);
    await renameBody(page, id["Füße"], "Füße");
    await K.filletEdges(page, "6", [
      { at: [-520, -350, 34], from: [0.3, -0.6, 1] },
      { at: [520, -350, 34], from: [0.3, -0.6, 1] },
    ]);
    await lookOf(page, id["Füße"], "steel");
    await look(page, [[-560, -350, 0], [560, 350, 160]], FRONT_LEFT_ABOVE, 3200);
    await shot("fuesse");
    await expectVolumeNow(page, "Füße", 2656321.517, "17 Füße");
  });
  await test.step("18-19 Stellfüße", async () => {
    await startSketch(page, { plane: "xy" });
    K.forgetView();
    const w = [-650, -380, 650, 380] as const;
    const cs = [await K.typedCircle(page, -520, -315, 40, w), await K.typedCircle(page, -520, 315, 40), await K.typedCircle(page, 520, -315, 40), await K.typedCircle(page, 520, 315, 40)];
    for (const c of cs) {
      await K.distanceToCentre(page, w, c, "x", L);
      await K.distanceToCentre(page, w, c, "y", "Tiefe / 2 - 85 mm");
    }
    await expectFullyDefined(page);
    await shot("skizze-stellfuesse");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-520, -315, 0], [520, -315, 0], [-520, 315, 0], [520, 315, 0]], from: [0.2, -0.3, -1], viewDistance: 3200, distance: "10", operation: "new" });
    id["Stellfüße"] = await newBodyAfter(page, before);
    await renameBody(page, id["Stellfüße"], "Stellfüße");
    await lookOf(page, id["Stellfüße"], "rubberblack");
    await look(page, [[-560, -350, 0], [560, 350, 160]], FRONT_LEFT_BELOW, 3200);
    await shot("stellfuesse");
    await expectVolumeNow(page, "Stellfüße", 50265.482, "19 Stellfüße");
  });

  // E. The frame under the top, with its arms, the screws and the motors --------------------------------------------------------------------------------------
  await test.step("20-22 Tischrahmen", async () => {
    const planeRahmen = await plane("xy", "Plattenunterkante - 40 mm", "Ebene Rahmen");
    await startSketch(page, { datum: planeRahmen });
    K.forgetView();
    await K.zoomTo(page, [-720, -180, 720, 180]);
    await drawRectangle(page, [-580, -120], [580, 120]);
    await drawRectangle(page, [-460, -90], [460, 90]);
    await K.distancesToLines(page, [-700, -170, 700, 170], [
      { axis: "y", at: -120, mid: 0, text: "120" },
      { axis: "y", at: 120, mid: 0, text: "120" },
      { axis: "x", at: -580, mid: 0, text: `${L} + 60 mm` },
      { axis: "x", at: 580, mid: 0, text: `${L} + 60 mm` },
      { axis: "y", at: -90, mid: 0, text: "90" },
      { axis: "y", at: 90, mid: 0, text: "90" },
      { axis: "x", at: -460, mid: 0, text: `${L} - 60 mm` },
      { axis: "x", at: 460, mid: 0, text: `${L} - 60 mm` },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-tischrahmen");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-520, 105, 675]], from: [-1, -0.3, -0.35], viewDistance: 3200, distance: "40", operation: "new" });
    id["Tischrahmen"] = await newBodyAfter(page, before);
    await renameBody(page, id["Tischrahmen"], "Tischrahmen");
    await lookOf(page, id["Tischrahmen"], "steel");
    await look(page, [[-580, -120, 600], [580, 120, 740]], FRONT_LEFT_BELOW, 3400);
    await shot("tischrahmen");
  });
  await test.step("23-25 Ausleger", async () => {
    await plane("xy", "Plattenunterkante - 30 mm", "Ebene Ausleger");
    const { steps, bodies: named } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Ausleger"]! });
    K.forgetView();
    await K.zoomTo(page, [-650, -380, 650, 380]);
    await drawRectangle(page, [-545, -330], [-495, -115]);
    await drawRectangle(page, [-545, 115], [-495, 160]);
    await drawRectangle(page, [495, -330], [545, -115]);
    await drawRectangle(page, [495, 115], [545, 160]);
    const z1 = [-610, -350, -430, -95] as const;
    const z2 = [-610, 95, -430, 180] as const;
    const z3 = [430, -350, 610, -95] as const;
    const z4 = [430, 95, 610, 180] as const;
    const it = (axis: "x" | "y", at: number, mid: number, text: string, zoom: readonly [number, number, number, number]) => ({ axis, at, mid, text, zoom });
    await K.distancesToLines(page, [-650, -380, 650, 380], [
      it("y", -330, -520, "Tiefe / 2 - 70 mm", z1), it("y", -115, -520, "115", z1), it("x", -545, -222, `${L} + 25 mm`, z1), it("x", -495, -222, `${L} - 25 mm`, z1),
      it("y", 115, -520, "115", z2), it("y", 160, -520, "Tiefe / 2 - 240 mm", z2), it("x", -545, 137, `${L} + 25 mm`, z2), it("x", -495, 137, `${L} - 25 mm`, z2),
      it("y", -330, 520, "Tiefe / 2 - 70 mm", z3), it("y", -115, 520, "115", z3), it("x", 495, -222, `${L} - 25 mm`, z3), it("x", 545, -222, `${L} + 25 mm`, z3),
      it("y", 115, 520, "115", z4), it("y", 160, 520, "Tiefe / 2 - 240 mm", z4), it("x", 495, 137, `${L} - 25 mm`, z4), it("x", 545, 137, `${L} + 25 mm`, z4),
    ]);
    await expectFullyDefined(page);
    await K.zoomTo(page, [-650, -380, 650, 380]);
    await shot("skizze-ausleger");
    await finishSketch(page);
    await K.extrudeAreas(page, {
      areas: [[-520, -200, 685], [-520, 140, 685], [520, -200, 685], [520, 140, 685]],
      from: [-1, -0.3, -0.35],
      viewDistance: 3200,
      distance: "30",
      operation: "join",
      target: named["Tischrahmen"],
    });
    await look(page, [[-580, -330, 600], [580, 160, 740]], FRONT_LEFT_BELOW, 3400);
    await shot("ausleger");
    await expectVolumeNow(page, "Tischrahmen", 5262000, "25 Ausleger");
  });
  await test.step("26-27 Plattenschrauben", async () => {
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Ausleger"]! });
    K.forgetView();
    const w = [-650, -380, 650, 380] as const;
    const cs = [await K.typedCircle(page, -520, -305, 13, w), await K.typedCircle(page, 520, -305, 13)];
    for (const c of cs) {
      await K.distanceToCentre(page, w, c, "x", L);
      await K.distanceToCentre(page, w, c, "y", "Tiefe / 2 - 95 mm");
    }
    await expectFullyDefined(page);
    await shot("skizze-plattenschrauben");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-520, -305, 685], [520, -305, 685]], from: [-1, -0.3, -0.35], viewDistance: 3200, distance: "3", flip: true, operation: "new" });
    id["Plattenschrauben"] = await newBodyAfter(page, before);
    await renameBody(page, id["Plattenschrauben"], "Plattenschrauben");
    await lookOf(page, id["Plattenschrauben"], "stainless");
    await look(page, [[-545, -330, 640], [-495, -280, 700]], FRONT_LEFT_BELOW, 700);
    await shot("plattenschrauben");
    await expectVolumeNow(page, "Plattenschrauben", 796.394, "27 Plattenschrauben");
  });
  await test.step("28-30 Motoren", async () => {
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Rahmen"]! });
    K.forgetView();
    await K.roundedRectangle(page, -478, -42, -338, 42, 12);
    await K.roundedRectangle(page, 338, -42, 478, 42, 12);
    await K.distancesToLines(page, [-560, -100, 560, 100], [
      { axis: "y", at: -42, mid: -408, text: "42" },
      { axis: "y", at: 42, mid: -408, text: "42" },
      { axis: "x", at: -478, mid: 0, text: `${L} - 42 mm` },
      { axis: "x", at: -338, mid: 0, text: `${L} - 182 mm` },
      { axis: "y", at: -42, mid: 408, text: "42" },
      { axis: "y", at: 42, mid: 408, text: "42" },
      { axis: "x", at: 338, mid: 0, text: `${L} - 182 mm` },
      { axis: "x", at: 478, mid: 0, text: `${L} - 42 mm` },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-motoren");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-408, 0, 675], [408, 0, 675]], from: [0, -0.2, -1], viewDistance: 3200, distance: "62", flip: true, operation: "new" });
    id["Motoren"] = await newBodyAfter(page, before);
    await renameBody(page, id["Motoren"], "Motoren");
    await K.filletEdges(page, "5", [
      { at: [-408, -42, 613], from: [0.2, -1, -0.6] },
      { at: [408, -42, 613], from: [0.2, -1, -0.6] },
    ]);
    await lookOf(page, id["Motoren"], "plasticdarkgrey");
    await look(page, [[-480, -42, 600], [480, 42, 700]], FRONT_LEFT_BELOW, 2200);
    await shot("motoren");
    await expectVolumeNow(page, "Motoren", 1438401.553, "30 Motoren");
  });
  await test.step("31-32 Steuerung", async () => {
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Plattenunterkante"]! });
    K.forgetView();
    await K.roundedRectangle(page, -130, -60, 130, 30, 8);
    await K.distancesToLines(page, [-170, -100, 170, 70], [
      { axis: "y", at: -60, mid: 0, text: "60" },
      { axis: "y", at: 30, mid: 0, text: "30" },
      { axis: "x", at: -130, mid: 0, text: "130" },
      { axis: "x", at: 130, mid: 0, text: "130" },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-steuerung");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { distance: "36", flip: true, operation: "new" });
    id["Steuerung"] = await newBodyAfter(page, before);
    await renameBody(page, id["Steuerung"], "Steuerung");
    await lookOf(page, id["Steuerung"], "plasticdarkgrey");
    await look(page, [[-130, -60, 650], [130, 30, 740]], FRONT_LEFT_BELOW, 1800);
    await shot("steuerung");
    await expectVolumeNow(page, "Steuerung", 840422.229, "32 Steuerung");
  });
  await test.step("33-35 Handschalter", async () => {
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Plattenunterkante"]! });
    K.forgetView();
    await K.roundedRectangle(page, 600, -398, 730, -348, 9);
    await K.distancesToLines(page, [-60, -440, 790, 40], [
      { axis: "y", at: -398, mid: 665, text: "Tiefe / 2 - 2 mm" },
      { axis: "y", at: -348, mid: 665, text: "Tiefe / 2 - 52 mm" },
      { axis: "x", at: 600, mid: -373, text: "Breite / 2 - 200 mm" },
      { axis: "x", at: 730, mid: -373, text: "Breite / 2 - 70 mm" },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-handschalter");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { distance: "17", flip: true, operation: "new" });
    id["Handschalter"] = await newBodyAfter(page, before);
    await renameBody(page, id["Handschalter"], "Handschalter");
    await K.filletEdges(page, "3", [{ at: [665, -398, 698], from: [0.2, -1, -0.4] }]);
    await lookOf(page, id["Handschalter"], "plasticdarkgrey");
    await look(page, [[600, -398, 690], [730, -348, 720]], [0.4, -1, -0.5], 900);
    await shot("handschalter");
    await expectVolumeNow(page, "Handschalter", 108660.638, "35 Handschalter");
  });
  await test.step("36-38 Handschalter Tasten", async () => {
    await plane("xz", "Tiefe / 2 - 2 mm", "Ebene Handschalter vorn");
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Handschalter vorn"]! });
    K.forgetView();
    const xs = [[610, 630], [638, 658], [666, 686], [694, 714]] as const;
    for (const [a, b] of xs) await K.roundedRectangle(page, a, 703, b, 710, 2);
    const items: K.LineDistance[] = [];
    for (const [a, b] of xs) {
      const zoom = [a - 12, 694, b + 12, 719] as const;
      const mid = (a + b) / 2;
      items.push({ axis: "y", at: 703, mid, text: "Plattenunterkante - 12 mm", zoom });
      items.push({ axis: "y", at: 710, mid, text: "Plattenunterkante - 5 mm", zoom });
      items.push({ axis: "x", at: a, mid: 706, text: `Breite / 2 - ${800 - a} mm`, zoom });
      items.push({ axis: "x", at: b, mid: 706, text: `Breite / 2 - ${800 - b} mm`, zoom });
    }
    await K.distancesToLines(page, [-60, -40, 780, 740], items);
    await expectFullyDefined(page);
    await K.zoomTo(page, [590, 690, 740, 725]);
    await shot("skizze-tasten");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[620, -398, 706.5], [648, -398, 706.5], [676, -398, 706.5], [704, -398, 706.5]], from: [0, -1, 0.05], viewDistance: 400, distance: "1", operation: "new" });
    id["Handschalter Tasten"] = await newBodyAfter(page, before);
    await renameBody(page, id["Handschalter Tasten"], "Handschalter Tasten");
    await lookOf(page, id["Handschalter Tasten"], "acrylic");
    await look(page, [[600, -399, 690], [730, -348, 720]], [0.2, -1, -0.1], 800);
    await shot("tasten");
    await expectVolumeNow(page, "Handschalter Tasten", 546.265, "38 Tasten");
  });

  // F. The cable tray and the cable outlet -------------------------------------------------------------------------------------------------------------------
  await test.step("39-41 Kabelwanne", async () => {
    await plane("yz", "Breite / 2 - 360 mm", "Ebene Kabelwanne");
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Kabelwanne"]! });
    K.forgetView();
    const zoom = [190, 620, 370, 725] as const;
    await K.zoomTo(page, zoom);
    // The outline is drawn with thick walls first; the distances move the lines to the real places (a wall of 2 mm cannot be clicked).
    const pts = [[202, 719], [221, 719], [221, 641], [339, 641], [339, 719], [358, 719], [358, 707], [345, 707], [345, 629], [215, 629], [215, 707], [202, 707]] as const;
    await chooseTool(page, "line");
    for (const [u, v] of pts) await click(page, await at(page, u, v));
    await click(page, await at(page, 202, 719));
    await expect.poll(async () => (await readView(page)).lines.length).toBe(12);
    await page.keyboard.press("Escape");
    const it = (axis: "x" | "y", at: number, mid: number, text: string, z: readonly [number, number, number, number] = zoom): K.LineDistance => ({ axis, at, mid, text, zoom: z });
    await K.distancesToLines(page, [-60, -40, 420, 760], [
      it("y", 719, 210, "Plattenunterkante"), it("y", 719, 350, "Plattenunterkante"), it("y", 641, 280, "Plattenunterkante - 80 mm"),
      it("y", 707, 350, "Plattenunterkante - 2 mm"), it("y", 707, 208, "Plattenunterkante - 2 mm"), it("y", 629, 280, "Plattenunterkante - 82 mm"),
      it("x", 221, 680, "Tiefe / 2 - 179 mm"), it("x", 339, 680, "Tiefe / 2 - 61 mm"),
      it("x", 358, 714, "Tiefe / 2 - 42 mm", [346, 704, 370, 724]), it("x", 345, 673, "Tiefe / 2 - 59 mm"),
      it("x", 215, 673, "Tiefe / 2 - 181 mm"), it("x", 202, 714, "Tiefe / 2 - 198 mm", [190, 704, 214, 724]),
    ]);
    // The closing line did not get its "vertical" yet: the line on the left end.
    await K.zoomTo(page, [190, 704, 214, 724]);
    const left = await K.lineNear(page, "x", 202, 714);
    await K.makeVertical(page, left);
    await expectFullyDefined(page);
    for (const [u, v, r] of [[221, 715, 4], [221, 635, 2], [339, 635, 2], [339, 715, 4], [341, 713, 2], [341, 633, 4], [219, 633, 4], [219, 713, 2]] as const) {
      await K.zoomTo(page, [u - 9, v - 6, u + 9, v + 6]);
      await K.roundCorner(page, u, v, r);
    }
    await expectFullyDefined(page);
    await K.zoomTo(page, zoom);
    await shot("skizze-kabelwanne");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { distance: "Breite - 720 mm", flip: true, operation: "new" });
    id["Kabelwanne"] = await newBodyAfter(page, before);
    await renameBody(page, id["Kabelwanne"], "Kabelwanne");
    await lookOf(page, id["Kabelwanne"], "steel");
    await look(page, [[-440, 202, 633], [440, 358, 715]], [0.3, 0.8, -0.6], 2400);
    await shot("kabelwanne");
    await expectVolumeNow(page, "Kabelwanne", 547095.218, "41 Kabelwanne");
  });
  await test.step("42-44 Schlitze", async () => {
    await plane("xy", "Plattenunterkante - 82 mm", "Ebene Wannenboden");
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Wannenboden"]! });
    K.forgetView();
    const wide = [-260, -60, 260, 380] as const;
    await K.zoomTo(page, wide);
    const slots = [-194, -149, -104, 76, 121, 166];
    for (const a of slots) await K.typedRectangleHere(page, a, 250, a + 28, 310);
    const items: K.LineDistance[] = [];
    for (const a of slots) {
      items.push({ axis: "x", at: a, mid: 280, text: String(Math.abs(a)) });
      items.push({ axis: "y", at: 250, mid: a + 14, text: "Tiefe / 2 - 150 mm" });
    }
    await K.distancesToLines(page, wide, items);
    await expectFullyDefined(page);
    await shot("skizze-schlitze");
    await finishSketch(page);
    const names = await idsByName(page);
    await K.extrudeAreas(page, { areas: [-180, -135, -90, 90, 135, 180].map((x) => [x, 280, 633] as V3), from: [0, -0.2, -1], viewDistance: 1300, distance: "4", operation: "cut", target: names["Kabelwanne"] });
    await look(page, [[-440, 202, 633], [440, 358, 715]], [0.3, 0.8, -0.6], 2400);
    await shot("schlitze");
    await expectVolumeNow(page, "Kabelwanne", 526935.218, "44 Schlitze");
  });
  await test.step("45-47 Wannenschrauben", async () => {
    await plane("xy", "Plattenunterkante - 2 mm", "Ebene Wannenschrauben");
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Wannenschrauben"]! });
    K.forgetView();
    const w = [-460, -60, 460, 400] as const;
    const cs = [await K.typedCircle(page, -400, 210, 9, w), await K.typedCircle(page, -400, 350, 9), await K.typedCircle(page, 400, 210, 9), await K.typedCircle(page, 400, 350, 9)];
    const ys = ["Tiefe / 2 - 190 mm", "Tiefe / 2 - 50 mm", "Tiefe / 2 - 190 mm", "Tiefe / 2 - 50 mm"];
    for (let i = 0; i < 4; i++) {
      await K.distanceToCentre(page, w, cs[i]!, "x", "Breite / 2 - 400 mm");
      await K.distanceToCentre(page, w, cs[i]!, "y", ys[i]!);
    }
    await expectFullyDefined(page);
    await shot("skizze-wannenschrauben");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { areas: [[-400, 210, 713], [-400, 350, 713], [400, 210, 713], [400, 350, 713]], from: [0, 0.0001, -1], viewDistance: 2900, distance: "2.5", flip: true, operation: "new" });
    id["Kabelwanne Schrauben"] = await newBodyAfter(page, before);
    await renameBody(page, id["Kabelwanne Schrauben"], "Kabelwanne Schrauben");
    await lookOf(page, id["Kabelwanne Schrauben"], "stainless");
    await look(page, [[-440, 202, 633], [440, 358, 715]], [0.3, 0.8, -0.6], 2400);
    await shot("wannenschrauben");
    await expectVolumeNow(page, "Kabelwanne Schrauben", 636.173, "47 Wannenschrauben");
  });
  await test.step("48-49 Bohrung in der Platte", async () => {
    const { steps, bodies: named } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Plattenunterkante"]! });
    K.forgetView();
    const w = [-140, -60, 140, 340] as const;
    const c = await K.typedCircle(page, 0, 280, 70, w);
    await K.distanceToCentre(page, w, c, "x", "0");
    await K.distanceToCentre(page, w, c, "y", "Tiefe / 2 - 120 mm");
    await expectFullyDefined(page);
    await shot("skizze-bohrung");
    await finishSketch(page);
    await K.extrudeAreas(page, { distance: "25", operation: "cut", target: named["Tischplatte"] });
    await look(page, [[-100, 220, 700], [100, 340, 745]], [0.3, -1, 0.7], 1100);
    await shot("bohrung");
    await expectVolumeNow(page, "Tischplatte", 31888822.062, "49 Bohrung");
  });
  await test.step("50-53 Kabeldurchlass Deckel", async () => {
    await plane("xy", "Plattenunterkante + 25 mm", "Ebene Kabeldurchlass");
    const { steps } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Kabeldurchlass"]! });
    K.forgetView();
    const w = [-140, -60, 140, 340] as const;
    const c = await K.typedCircle(page, 0, 280, 86, w);
    await K.distanceToCentre(page, w, c, "x", "0");
    await K.distanceToCentre(page, w, c, "y", "Tiefe / 2 - 120 mm");
    await expectFullyDefined(page);
    await shot("skizze-kabeldurchlass");
    await finishSketch(page);
    const before = await bodyIds(page);
    await K.extrudeAreas(page, { distance: "3", operation: "new" });
    id["Kabeldurchlass"] = await newBodyAfter(page, before);
    await renameBody(page, id["Kabeldurchlass"], "Kabeldurchlass");
    await K.filletEdges(page, "1", [{ at: [43, 280, 743], from: [0.3, -0.6, 1] }]);
    await lookOf(page, id["Kabeldurchlass"], "plasticdarkgrey");
    await look(page, [[-100, 220, 700], [100, 340, 745]], [0.3, -1, 0.7], 1100);
    await shot("kabeldurchlass");
  });
  await test.step("54-55 Kabeldurchlass Hülse", async () => {
    const { steps, bodies: named } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Kabeldurchlass"]! });
    K.forgetView();
    const w = [-140, -60, 140, 340] as const;
    const a = await K.typedCircle(page, 0, 280, 70, w);
    await K.distanceToCentre(page, w, a, "x", "0");
    await K.distanceToCentre(page, w, a, "y", "Tiefe / 2 - 120 mm");
    await K.typedCircle(page, 0, 280, 64);
    await expectFullyDefined(page);
    await shot("skizze-huelse");
    await finishSketch(page);
    // The cover hides the ring: it is switched off for the click and on again.
    await setShown(page, "body", named["Kabeldurchlass"]!, false);
    await K.extrudeAreas(page, { areas: [[0, 313.5, 740]], from: [0.2, -0.3, 1], viewDistance: 300, distance: "22", flip: true, operation: "join", target: named["Kabeldurchlass"] });
    await setShown(page, "body", named["Kabeldurchlass"]!, true);
    await look(page, [[-100, 220, 700], [100, 340, 745]], [0.3, -1, -0.7], 1100);
    await shot("huelse");
  });
  await test.step("56-58 Kabeldurchlass Öffnung", async () => {
    await plane("xy", "Plattenunterkante + 24 mm", "Ebene Öffnung");
    const { steps, bodies: named } = await K.namedIds(page);
    await startSketch(page, { datum: steps["Ebene Öffnung"]! });
    K.forgetView();
    await K.roundedRectangle(page, -24, 282, 24, 306, 9);
    const z = [-36, 270, 36, 318] as const;
    await K.distancesToLines(page, [-100, -40, 100, 330], [
      { axis: "y", at: 282, mid: 0, text: "Tiefe / 2 - 118 mm", zoom: z },
      { axis: "y", at: 306, mid: 0, text: "Tiefe / 2 - 94 mm", zoom: z },
      { axis: "x", at: -24, mid: 294, text: "24", zoom: z },
      { axis: "x", at: 24, mid: 294, text: "24", zoom: z },
    ]);
    await expectFullyDefined(page);
    await shot("skizze-oeffnung");
    await finishSketch(page);
    await K.extrudeAreas(page, { distance: "6", operation: "cut", target: named["Kabeldurchlass"] });
    await look(page, [[-100, 220, 700], [100, 340, 745]], [0.3, -1, 0.7], 1100);
    await shot("oeffnung");
    await expectVolumeNow(page, "Kabeldurchlass", 28013.451, "58 Öffnung");
  });

  // G. The whole desk -----------------------------------------------------------------------------------------------------------------------------------------
  await test.step("Gesamter Tisch bei verschiedenen Maßen", async () => {
    expect(await expectStepsOk(page), "the timeline has the 58 steps and none is red").toBe(58);
    await look(page, ALL, FRONT_LEFT_ABOVE, 4800);
    await stepShot(page, 59, "fertig");
    await expectDesk(page, "h740");
    const settings: [string, [string, string][]][] = [
      ["h640", [["Höhe", "640 mm"]]],
      ["h1290", [["Höhe", "1290 mm"]]],
      ["h740", [["Höhe", "740 mm"]]],
      ["b1200", [["Breite", "1200 mm"]]],
      ["b2000", [["Breite", "2000 mm"]]],
      ["h740", [["Breite", "1600 mm"]]],
      ["t700", [["Tiefe", "700 mm"]]],
      ["t900", [["Tiefe", "900 mm"]]],
      ["h740", [["Tiefe", "800 mm"]]],
      ["b1200t700", [["Breite", "1200 mm"], ["Tiefe", "700 mm"]]],
      ["b2000t900", [["Breite", "2000 mm"], ["Tiefe", "900 mm"]]],
    ];
    for (const [key, changes] of settings) {
      for (const [name, value] of changes) await setParameter(page, name, value);
      await expectDesk(page, key);
      expect(await expectStepsOk(page), `${key}: no step is red`).toBe(58);
      if (key === "h1290") {
        await look(page, [[-800, -400, 0], [800, 400, 1290]], [0.55, -1, 0.15], 6400);
        await stepShot(page, 60, "hoehe-1290");
      }
    }
    expect(app.errors).toEqual([]);
  });
});

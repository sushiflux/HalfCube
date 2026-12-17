// A desk monitor built by hand, the way a person builds it: only the mouse and the keyboard, no command interface and no hook that changes the document. Six parameters
// (diagonal, height above the table, frame, picture width, height and middle), a construction plane, eleven sketches drawn with the rectangle and circle tools and
// dimensioned from the origin by clicking the origin, the line (or the centre) and a place for the label and typing the formula, eight extrusions in the dialog (one
// side, two sides, start offset, join, cut, several areas chosen with Shift), five fillets of edges chosen with Shift in the view, bodies renamed in the browser and given
// their appearance. At the end the seven bodies are compared with the numbers the same monitor has when it is made by a script (number of bodies, volume and bounding box
// of each), then the diagonal is changed to 34 in and the comparison is made again, then the other diagonals and heights: no step may turn red.
// The folder named by HALFCUBE_E2E_STEP_SHOTS (if set) gets one picture per step.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodies, modelSettled } from "../support/block5.ts";
import { openMain, readView } from "../support/sketch-drive.ts";
import {
  addParameters,
  bodyIds,
  dimensionCentre,
  dimensionRectangle,
  drawCircle,
  drawRectangle,
  expectDiameter,
  expectFullyDefined,
  expectStepsOk,
  extrude,
  fillet,
  finishSketch,
  lookOf,
  newBodyAfter,
  offsetPlane,
  renameBody,
  setParameter,
  setShown,
  startSketch,
  stepShot,
  viewBox,
} from "../support/hand-build.ts";

/** What the script-made monitor has for each body: volume in mm3, then the corners of its bounding box (min x, y, z, max x, y, z) in mm. */
type Facts = readonly [number, number, number, number, number, number, number];
type Monitor = Record<"gehaeuse" | "glas" | "hell" | "blau" | "fuss" | "schrauben" | "fuesse", Facts>;

const REFERENCE: Record<string, Monitor> = {
  d24: {
    hell: [24360.753, -125.6562, -28.3, 150, 245.6562, -28, 408.8633],
    blau: [6989.308, -245.6562, -28.3, 150, -155.6562, -28, 408.8633],
    fuss: [648059.71, -125, -95, 2, 125, 95, 319.4316],
    schrauben: [636.173, -24.5, 24, 249.9316, 24.5, 26.5, 308.9316],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [2937115.743, -272.6562, -28, 123, 272.6562, 10, 435.8633],
    glas: [254063.625, -265.6562, -28, 130, 265.6562, -26.4, 428.8633],
  },
  d27: {
    hell: [33602.29, -158.8633, -28.3, 150, 278.8633, -28, 446.2212],
    blau: [7997.971, -278.8633, -28.3, 150, -188.8633, -28, 446.2212],
    fuss: [664796.052, -125, -95, 2, 125, 95, 338.1106],
    schrauben: [636.173, -24.5, 24, 268.6106, 24.5, 26.5, 327.6106],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [3480468.838, -305.8633, -28, 123, 305.8633, 10, 473.2212],
    glas: [321549.276, -298.8633, -28, 130, 298.8633, -26.4, 466.2212],
  },
  d32: {
    hell: [52312.972, -214.2083, -28.3, 150, 334.2083, -28, 508.4843],
    blau: [9679.077, -334.2083, -28.3, 150, -244.2083, -28, 508.4843],
    fuss: [692689.956, -125, -95, 2, 125, 95, 369.2422],
    schrauben: [636.173, -24.5, 24, 299.7422, 24.5, 26.5, 358.7422],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [4522792.962, -361.2083, -28, 123, 361.2083, 10, 535.4843],
    glas: [451668.667, -354.2083, -28, 130, 354.2083, -26.4, 528.4843],
  },
  d34: {
    hell: [60955.087, -236.3463, -28.3, 150, 356.3463, -28, 533.3896],
    blau: [10351.519, -356.3463, -28.3, 150, -266.3463, -28, 533.3896],
    fuss: [703847.517, -125, -95, 2, 125, 95, 381.6948],
    schrauben: [636.173, -24.5, 24, 312.1948, 24.5, 26.5, 371.1948],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [4987580.083, -383.3463, -28, 123, 383.3463, 10, 560.3896],
    glas: [509891.581, -376.3463, -28, 130, 376.3463, -26.4, 553.3896],
  },
  h90: {
    hell: [33602.29, -158.8633, -28.3, 110, 278.8633, -28, 406.2212],
    blau: [7997.971, -278.8633, -28.3, 110, -188.8633, -28, 406.2212],
    fuss: [628956.052, -125, -95, 2, 125, 95, 298.1106],
    schrauben: [636.173, -24.5, 24, 228.6106, 24.5, 26.5, 287.6106],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [3480468.838, -305.8633, -28, 83, 305.8633, 10, 433.2212],
    glas: [321549.276, -298.8633, -28, 90, 298.8633, -26.4, 426.2212],
  },
  h220: {
    hell: [33602.29, -158.8633, -28.3, 240, 278.8633, -28, 536.2212],
    blau: [7997.971, -278.8633, -28.3, 240, -188.8633, -28, 536.2212],
    fuss: [745436.052, -125, -95, 2, 125, 95, 428.1106],
    schrauben: [636.173, -24.5, 24, 358.6106, 24.5, 26.5, 417.6106],
    fuesse: [2035.752, -114, -84, 0, 114, 84, 2],
    gehaeuse: [3480468.838, -305.8633, -28, 213, 305.8633, 10, 563.2212],
    glas: [321549.276, -298.8633, -28, 220, 298.8633, -26.4, 556.2212],
  },
};

const NAMES = { gehaeuse: "Gehäuse", glas: "Displayglas", hell: "Bildinhalt hell", blau: "Bildinhalt blau", fuss: "Standfuß", schrauben: "Schrauben", fuesse: "Gummifüße" } as const;

/**
 * The size of a circle comes from the two clicks that draw it and is not typed here, so a drawn circle is as exact as a click can place it: some ten
 * thousandths of a millimetre. Volumes therefore agree to a ten thousandth part.
 */
const VOLUME_TOLERANCE = 1e-4;

/** Compares the seven bodies with the reference of one setting: the volume to a ten thousandth part, the corners to a hundredth of a millimetre. */
async function expectMonitor(page: Page, ids: Record<keyof Monitor, string>, setting: string): Promise<void> {
  await modelSettled(page);
  const shown = await bodies(page);
  expect(shown, `${setting}: the number of bodies`).toHaveLength(7);
  const want = REFERENCE[setting]!;
  for (const key of Object.keys(ids) as (keyof Monitor)[]) {
    const body = shown.find((b) => b.id === ids[key]);
    expect(body, `${setting}: the body ${NAMES[key]}`).toBeDefined();
    const [volume, ...box] = want[key];
    expect(Math.abs(body!.volume / volume - 1), `${setting}: volume of ${NAMES[key]} is ${body!.volume}, the script has ${volume}`).toBeLessThan(VOLUME_TOLERANCE);
    const got = [body!.bbox.min.x, body!.bbox.min.y, body!.bbox.min.z, body!.bbox.max.x, body!.bbox.max.y, body!.bbox.max.z];
    got.forEach((value, i) => expect(value, `${setting}: corner ${i} of ${NAMES[key]}`).toBeCloseTo(box[i]!, 2));
  }
}

/** The volume of one body after the step that makes it, to a ten thousandth part. */
async function expectVolumeNow(page: Page, id: string, volume: number, step: string): Promise<void> {
  await modelSettled(page);
  const body = (await bodies(page)).find((b) => b.id === id);
  expect(body, `${step}: the body`).toBeDefined();
  expect(Math.abs(body!.volume / volume - 1), `${step}: its volume is ${body!.volume}, expected ${volume}`).toBeLessThan(VOLUME_TOLERANCE);
}

test("the monitor is built by hand and has the numbers of the script-made one, also with 34 in", async ({ app }) => {
  test.setTimeout(30 * 60_000);
  await openMain(app, "lang=de");
  const page = app.page;
  const shot = (n: number, name: string) => stepShot(page, n, name);

  await test.step("Parameter", async () => {
    await addParameters(page, [
      ["Bildschirmdiagonale", "27 in"],
      ["Bodenabstand", "130 mm"],
      ["Rand", "7 mm"],
      ["Bildbreite", "Bildschirmdiagonale * 16 / sqrt(337)"],
      ["Bildhöhe", "Bildschirmdiagonale * 9 / sqrt(337)"],
      ["Bildmitte", "Bodenabstand + Bildhöhe / 2"],
    ]);
    // The origin in the browser is folded: its rows (the planes) appear after a click on its arrow.
    await page.getByTestId("tree-row-origin").locator("button").first().click();
    await expect(page.getByTestId("tree-row-plane:xz")).toBeVisible();
    await shot(0, "parameter");
  });

  // A. The housing
  let front = "";
  await test.step("1 Ebene Vorderseite", async () => {
    front = await offsetPlane(page, "xz", "28", "Ebene Vorderseite");
    await shot(1, "ebene-vorderseite");
  });

  const ids = {} as Record<keyof Monitor, string>;
  await test.step("2 Skizze Gehäuse", async () => {
    await startSketch(page, { datum: front });
    await viewBox(page, -340, -20, 340, 500);
    await drawRectangle(page, [-306, 123], [306, 473]);
    await dimensionRectangle(page, [-400, -10, 400, 600], {
      bottom: { text: "Bodenabstand - Rand", label: { at: [-60, 60] } },
      top: { text: "Bodenabstand + Bildhöhe + Rand", label: { at: [60, 495] } },
      left: { text: "Bildbreite / 2 + Rand", label: { at: [-330, 300], lock: "y" } },
      right: { text: "Bildbreite / 2 + Rand", label: { at: [330, 300], lock: "y" } },
    });
    await expectFullyDefined(page);
    await shot(2, "skizze-gehaeuse");
    await finishSketch(page);
  });

  await test.step("3 Gehäuse", async () => {
    const before = await bodyIds(page);
    await extrude(page, { distance: "14", flip: true, operation: "new" });
    ids.gehaeuse = await newBodyAfter(page, before);
    await renameBody(page, ids.gehaeuse, NAMES.gehaeuse);
    await lookOf(page, ids.gehaeuse, "plasticdarkgrey");
    await expectVolumeNow(page, ids.gehaeuse, 2999353.9026, "3 Gehäuse");
    await shot(3, "gehaeuse");
  });

  await test.step("4 Gehäuse Ecken runden", async () => {
    const W = 305.86325168;
    const y = -21;
    await fillet(page, "8", [
      { at: [W, y, 473.22115814], from: [0.6, -1, 0.6] },
      { at: [-W, y, 473.22115814], from: [-0.6, -1, 0.6] },
      { at: [W, y, 123], from: [0.6, -1, -0.6] },
      { at: [-W, y, 123], from: [-0.6, -1, -0.6] },
    ]);
    await expectVolumeNow(page, ids.gehaeuse, 2998584.7696, "4 Gehäuse Ecken runden");
    await shot(4, "gehaeuse-ecken-runden");
  });

  // B. The electronics box on the back
  await test.step("5 Skizze Elektronikkasten", async () => {
    await setShown(page, "body", ids.gehaeuse, false);
    await startSketch(page, { plane: "xz" });
    await viewBox(page, -150, -20, 150, 380);
    await drawRectangle(page, [-120, 228], [120, 368]);
    await dimensionRectangle(page, [-400, -50, 400, 600], {
      bottom: { text: "Bildmitte - 70 mm", label: { at: [-60, 100] } },
      top: { text: "Bildmitte + 70 mm", label: { at: [60, 392] } },
      left: { text: "120", label: { at: [-160, 120], lock: "y" } },
      right: { text: "120", label: { at: [160, 140], lock: "y" } },
    });
    await expectFullyDefined(page);
    await shot(5, "skizze-elektronikkasten");
    await finishSketch(page);
    await setShown(page, "body", ids.gehaeuse, true);
  });

  await test.step("6 Elektronikkasten", async () => {
    await extrude(page, { distance: "14", distance2: "10", operation: "join", target: ids.gehaeuse });
    await expectVolumeNow(page, ids.gehaeuse, 3804984.7696, "6 Elektronikkasten");
    await shot(6, "elektronikkasten");
  });

  await test.step("7 Elektronikkasten Ecken runden", async () => {
    const y = 2;
    await fillet(page, "12", [
      { at: [120, y, 368.11057907], from: [0.6, 1, 0.6] },
      { at: [-120, y, 368.11057907], from: [-0.6, 1, 0.6] },
      { at: [120, y, 228.11057907], from: [0.6, 1, -0.6] },
      { at: [-120, y, 228.11057907], from: [-0.6, 1, -0.6] },
    ]);
    await expectVolumeNow(page, ids.gehaeuse, 3802018.1056, "7 Elektronikkasten Ecken runden");
    await shot(7, "elektronikkasten-ecken-runden");
  });

  // C. The picture
  await test.step("8 Skizze Displayglas", async () => {
    await startSketch(page, { datum: front });
    await viewBox(page, -340, -20, 340, 500);
    await drawRectangle(page, [-299, 130], [299, 466]);
    await dimensionRectangle(page, [-400, -10, 400, 600], {
      bottom: { text: "Bodenabstand", label: { at: [-60, 60] } },
      top: { text: "Bodenabstand + Bildhöhe", label: { at: [60, 495] } },
      left: { text: "Bildbreite / 2", label: { at: [-330, 300], lock: "y" } },
      right: { text: "Bildbreite / 2", label: { at: [330, 300], lock: "y" } },
    });
    await expectFullyDefined(page);
    await shot(8, "skizze-displayglas");
    await finishSketch(page);
  });

  await test.step("9 Displayglas Vertiefung", async () => {
    await extrude(page, { distance: "1,6", flip: true, operation: "cut", target: ids.gehaeuse });
    await expectVolumeNow(page, ids.gehaeuse, 3480468.8383, "9 Displayglas Vertiefung");
    await shot(9, "displayglas-vertiefung");
  });

  await test.step("10 Displayglas", async () => {
    // The sketch is hidden since the cut has used it, and the tool still offers its area (the areas of hidden sketches can be chosen).
    const before = await bodyIds(page);
    await extrude(page, { areas: [[0, -28, 298]], from: [0, -1, 0], distance: "1,6", flip: true, operation: "new" });
    ids.glas = await newBodyAfter(page, before);
    await renameBody(page, ids.glas, NAMES.glas);
    await lookOf(page, ids.glas, "glass");
    await expectVolumeNow(page, ids.glas, 321549.2755, "10 Displayglas");
    await shot(10, "displayglas");
  });

  await test.step("11 Skizze Bildinhalt", async () => {
    await startSketch(page, { datum: front });
    await viewBox(page, -320, -20, 320, 480);
    const rects = {
      leiste: [[-278.86, 150], [-188.86, 446.22]],
      titel: [[-158.86, 406.22], [278.86, 446.22]],
      links: [[-158.86, 150], [-10, 376.22]],
      rechts: [[10, 150], [278.86, 376.22]],
    } as const;
    for (const r of Object.values(rects)) await drawRectangle(page, r[0], r[1]);
    const around = (r: readonly [readonly [number, number], readonly [number, number]]) => [r[0][0] - 4, r[0][1] - 4, r[1][0] + 4, r[1][1] + 4] as const;
    // The label of a horizontal distance (left or right line) keeps a row of its own; the one of a vertical distance (lower or upper line) sits at the middle of its line.
    const lanes = { leiste: { left: 170, right: 192 }, titel: { left: 214, right: 236 }, links: { left: 258, right: 280 }, rechts: { left: 302, right: 324 } };
    const text = {
      leiste: { left: "Bildbreite / 2 - 20 mm", right: "Bildbreite / 2 - 110 mm", bottom: "Bodenabstand + 20 mm", top: "Bodenabstand + Bildhöhe - 20 mm" },
      titel: { left: "Bildbreite / 2 - 140 mm", right: "Bildbreite / 2 - 20 mm", bottom: "Bodenabstand + Bildhöhe - 60 mm", top: "Bodenabstand + Bildhöhe - 20 mm" },
      links: { left: "Bildbreite / 2 - 140 mm", right: "10", bottom: "Bodenabstand + 20 mm", top: "Bodenabstand + Bildhöhe - 90 mm" },
      rechts: { left: "10", right: "Bildbreite / 2 - 20 mm", bottom: "Bodenabstand + 20 mm", top: "Bodenabstand + Bildhöhe - 90 mm" },
    };
    const vertical = { leiste: { bottom: [-233, 122], top: [-233, 474] }, titel: { bottom: [60, 392], top: [60, 474] }, links: { bottom: [-84, 122], top: [-84, 402] }, rechts: { bottom: [144, 122], top: [144, 402] } } as const;
    for (const name of ["leiste", "titel", "links", "rechts"] as const) {
      const r = rects[name];
      for (const side of ["left", "right", "bottom", "top"] as const) {
        const label = side === "left" ? { at: [r[0][0] - 45, lanes[name].left], lock: "y" as const } : side === "right" ? { at: [r[1][0] + 45, lanes[name].right], lock: "y" as const } : { at: vertical[name][side] };
        await dimensionRectangle(page, around(r), { [side]: { text: text[name][side], label } }, [side]);
      }
    }
    await expectFullyDefined(page);
    expect((await readView(page)).dimensions, "a dimension for each of the 16 lines").toHaveLength(16);
    await shot(11, "skizze-bildinhalt");
    await finishSketch(page);
  });

  await test.step("12 Bildinhalt hell", async () => {
    const before = await bodyIds(page);
    await extrude(page, { areas: [[60, -28, 426], [-84, -28, 260], [144, -28, 260]], from: [0, -1, 0], distance: "0,3", operation: "new" });
    ids.hell = await newBodyAfter(page, before);
    await renameBody(page, ids.hell, NAMES.hell);
    await lookOf(page, ids.hell, "plasticwhite");
    await expectVolumeNow(page, ids.hell, 33602.2915, "12 Bildinhalt hell");
    await shot(12, "bildinhalt-hell");
  });

  await test.step("13 Bildinhalt blau", async () => {
    const before = await bodyIds(page);
    await extrude(page, { areas: [[-233, -28, 300]], from: [0, -1, 0], distance: "0,3", operation: "new" });
    ids.blau = await newBodyAfter(page, before);
    await renameBody(page, ids.blau, NAMES.blau);
    await lookOf(page, ids.blau, "plasticblue");
    await expectVolumeNow(page, ids.blau, 7997.9713, "13 Bildinhalt blau");
    await shot(13, "bildinhalt-blau");
  });

  // D. The foot
  await test.step("14 Skizze Standfuß", async () => {
    await startSketch(page, { plane: "xy" });
    await viewBox(page, -150, -120, 150, 120);
    await drawRectangle(page, [-125, -95], [125, 95]);
    await dimensionRectangle(page, [-400, -400, 400, 400], {
      bottom: { text: "95", label: { at: [-60, -110] } },
      top: { text: "95", label: { at: [-60, 110] } },
      left: { text: "125", label: { at: [-150, -40], lock: "y" } },
      right: { text: "125", label: { at: [150, 40], lock: "y" } },
    });
    await expectFullyDefined(page);
    await shot(14, "skizze-standfuss");
    await finishSketch(page);
  });

  await test.step("15 Standfuß", async () => {
    const before = await bodyIds(page);
    await extrude(page, { distance: "8", startOffset: "2", operation: "new" });
    ids.fuss = await newBodyAfter(page, before);
    await renameBody(page, ids.fuss, NAMES.fuss);
    await lookOf(page, ids.fuss, "plasticdarkgrey");
    await expectVolumeNow(page, ids.fuss, 380000, "15 Standfuß");
    await shot(15, "standfuss");
  });

  await test.step("16 Standfuß Ecken runden", async () => {
    await fillet(page, "16", [
      { at: [125, 95, 6], from: [1, 1, 0.4] },
      { at: [-125, 95, 6], from: [-1, 1, 0.4] },
      { at: [125, -95, 6], from: [1, -1, 0.4] },
      { at: [-125, -95, 6], from: [-1, -1, 0.4] },
    ]);
    await expectVolumeNow(page, ids.fuss, 378241.98, "16 Standfuß Ecken runden");
    await shot(16, "standfuss-ecken-runden");
  });

  await test.step("17 Skizze Säule", async () => {
    await setShown(page, "body", ids.fuss, false);
    await startSketch(page, { plane: "xy" });
    await viewBox(page, -150, -20, 150, 40);
    await drawRectangle(page, [-32, 10], [32, 24]);
    await dimensionRectangle(page, [-400, -30, 400, 60], {
      bottom: { text: "10", label: { at: [-70, 10] } },
      top: { text: "24", label: { at: [70, 32] } },
      left: { text: "32", label: { at: [-90, -8], lock: "y" } },
      right: { text: "32", label: { at: [90, 17], lock: "y" } },
    });
    await expectFullyDefined(page);
    await shot(17, "skizze-saeule");
    await finishSketch(page);
    await setShown(page, "body", ids.fuss, true);
  });

  await test.step("18 Säule", async () => {
    await extrude(page, { distance: "Bildmitte + 30 mm", startOffset: "10", operation: "join", target: ids.fuss });
    await expectVolumeNow(page, ids.fuss, 672229.33, "18 Säule");
    await shot(18, "saeule");
  });

  /** The bodies in front of the plane XZ: housing, glass and the two picture bodies. */
  const frontBodies = () => [ids.gehaeuse, ids.glas, ids.hell, ids.blau];

  await test.step("19 Skizze Kabelöffnung", async () => {
    // The bodies in front of the plane XZ (housing, glass, picture) hide the sketch in the view: they are hidden while the sketch is drawn.
    for (const id of frontBodies()) await setShown(page, "body", id, false);
    await startSketch(page, { plane: "xz" });
    await viewBox(page, -60, -10, 60, 110);
    const circle = await drawCircle(page, [0, 55], 13);
    await expectDiameter(page, circle, 26);
    // The centre has to lie on the vertical axis: no constraint tool takes the axis, so its distance from the origin is given in both directions (55 up, 0 across).
    await dimensionCentre(page, circle, "y", "55", { at: [40, 80] });
    await dimensionCentre(page, circle, "x", "0", { at: [15, 100] });
    await expectFullyDefined(page);
    await shot(19, "skizze-kabeloeffnung");
    await finishSketch(page);
  });

  await test.step("20 Kabelöffnung", async () => {
    await extrude(page, { distance: "24", flip: true, operation: "cut", target: ids.fuss });
    await expectVolumeNow(page, ids.fuss, 664796.33, "20 Kabelöffnung");
    for (const id of frontBodies()) await setShown(page, "body", id, true);
    await shot(20, "kabeloeffnung");
  });

  // E. Screws and rubber feet
  await test.step("21 Skizze Schrauben", async () => {
    for (const id of frontBodies()) await setShown(page, "body", id, false);
    await startSketch(page, { plane: "xz" });
    await viewBox(page, -90, -60, 90, 375);
    const c = [
      await drawCircle(page, [-20, 273.11], 4.5),
      await drawCircle(page, [20, 273.11], 4.5),
      await drawCircle(page, [-20, 323.11], 4.5),
      await drawCircle(page, [20, 323.11], 4.5),
    ];
    for (const id of c) await expectDiameter(page, id, 9);
    await dimensionCentre(page, c[0]!, "x", "20", { at: [-10, -12] });
    await dimensionCentre(page, c[0]!, "y", "Bildmitte - 25 mm", { at: [-50, 150] });
    await dimensionCentre(page, c[1]!, "x", "20", { at: [10, -12] });
    await dimensionCentre(page, c[1]!, "y", "Bildmitte - 25 mm", { at: [50, 150] });
    await dimensionCentre(page, c[2]!, "x", "20", { at: [-10, -30] });
    await dimensionCentre(page, c[2]!, "y", "Bildmitte + 25 mm", { at: [-75, 200] });
    await dimensionCentre(page, c[3]!, "x", "20", { at: [10, -30] });
    await dimensionCentre(page, c[3]!, "y", "Bildmitte + 25 mm", { at: [75, 200] });
    await expectFullyDefined(page);
    await shot(21, "skizze-schrauben");
    await finishSketch(page);
  });

  await test.step("22 Schrauben", async () => {
    // Seen from the back, with the foot and the column hidden, the four small areas are the first thing in the way of a click (the larger sketches lie in front when seen from the front).
    await setShown(page, "body", ids.fuss, false);
    const before = await bodyIds(page);
    await extrude(page, {
      areas: [[-20, 0, 273.11], [20, 0, 273.11], [-20, 0, 323.11], [20, 0, 323.11]],
      from: [0, 1, 0],
      distance: "2,5",
      flip: true,
      // The start offset is measured along the direction of the sketch (towards the front), not along the extrusion that was turned round: back is a minus.
      startOffset: "-24",
      operation: "new",
    });
    ids.schrauben = await newBodyAfter(page, before);
    await renameBody(page, ids.schrauben, NAMES.schrauben);
    await lookOf(page, ids.schrauben, "stainless");
    await expectVolumeNow(page, ids.schrauben, 636.1722, "22 Schrauben");
    await shot(22, "schrauben");
  });

  await test.step("23 Skizze Gummifüße", async () => {
    await startSketch(page, { plane: "xy" });
    await viewBox(page, -140, -100, 140, 100);
    const c = [
      await drawCircle(page, [-105, -75], 9),
      await drawCircle(page, [105, -75], 9),
      await drawCircle(page, [105, 75], 9),
      await drawCircle(page, [-105, 75], 9),
    ];
    for (const id of c) await expectDiameter(page, id, 18);
    await dimensionCentre(page, c[0]!, "x", "105", { at: [-50, -90] });
    await dimensionCentre(page, c[0]!, "y", "75", { at: [-125, -40] });
    await dimensionCentre(page, c[1]!, "x", "105", { at: [50, -90] });
    await dimensionCentre(page, c[1]!, "y", "75", { at: [125, -40] });
    await dimensionCentre(page, c[2]!, "x", "105", { at: [50, 90] });
    await dimensionCentre(page, c[2]!, "y", "75", { at: [125, 40] });
    await dimensionCentre(page, c[3]!, "x", "105", { at: [-50, 90] });
    await dimensionCentre(page, c[3]!, "y", "75", { at: [-125, 40] });
    await expectFullyDefined(page);
    await shot(23, "skizze-gummifuesse");
    await finishSketch(page);
  });

  await test.step("24 Gummifüße", async () => {
    const before = await bodyIds(page);
    await extrude(page, { areas: [[-105, -75, 0], [105, -75, 0], [105, 75, 0], [-105, 75, 0]], from: [0, 0, 1], distance: "2", operation: "new" });
    ids.fuesse = await newBodyAfter(page, before);
    await renameBody(page, ids.fuesse, NAMES.fuesse);
    await lookOf(page, ids.fuesse, "rubberblack");
    for (const id of [...frontBodies(), ids.fuss]) await setShown(page, "body", id, true);
    await expectVolumeNow(page, ids.fuesse, 2035.7527, "24 Gummifüße");
    await shot(24, "gummifuesse");
  });

  await test.step("Vergleich mit dem Monitor aus dem Skript: 27 in", async () => {
    expect(await expectStepsOk(page), "the timeline has 24 steps").toBe(24);
    await expectMonitor(page, ids, "d27");
  });

  await test.step("Parameter ändern: 34 in", async () => {
    await setParameter(page, "Bildschirmdiagonale", "34 in");
    expect(await expectStepsOk(page)).toBe(24);
    await expectMonitor(page, ids, "d34");
    await shot(25, "34-zoll");
  });

  for (const [parameter, value, setting] of [
    ["Bildschirmdiagonale", "24 in", "d24"],
    ["Bildschirmdiagonale", "32 in", "d32"],
    ["Bodenabstand", "90 mm", "h90"],
    ["Bodenabstand", "220 mm", "h220"],
  ] as const) {
    await test.step(`Parameter ändern: ${parameter} ${value}`, async () => {
      // The other of the two parameters goes back to its value of the first setting, so each case differs from the base case in one parameter only.
      await setParameter(page, "Bildschirmdiagonale", parameter === "Bildschirmdiagonale" ? value : "27 in");
      await setParameter(page, "Bodenabstand", parameter === "Bodenabstand" ? value : "130 mm");
      expect(await expectStepsOk(page)).toBe(24);
      await expectMonitor(page, ids, setting);
    });
  }
});

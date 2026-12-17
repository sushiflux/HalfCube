// Loft and sweep operated like a user does: the function is started from its menu, the areas and the path are clicked in the 3D view, the values are typed,
// OK is pressed, and what comes out is checked (the step, the body count, the volume against a value calculated by hand). One undo takes the step back, and
// the project is saved and opened again once. The sketches and planes before the tool under test are made through the program's own commands; the tool
// itself is only ever driven through its dialog.
import { expect, test } from "../support/files.ts";
import { clickWorld, must, openMain, snapshot } from "../support/block4.ts";
import { confirm, expectBodies, expectVolume, frameAll, lastStep, levelPlane, openDialog, saveAndReopen, sketchOf, sketchWith, undoStep, worldOf } from "../support/mouse-ways.ts";

// A frustum of a pyramid: a square of 20 mm below, a square of 10 mm 30 mm above it: h / 3 * (A1 + A2 + sqrt(A1 * A2)).
const FRUSTUM = (30 / 3) * (400 + 100 + Math.sqrt(400 * 100));

test("loft of two sections: both areas clicked, ruled, OK; the volume is the frustum's, undo takes it back, save and open brings it again", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const low = await sketchOf(page, { plane: "xy" }, [{ rect: [-10, -10, 10, 10] }]);
  const level = await levelPlane(page, "xy", 30);
  const high = await sketchOf(page, { constructionPlane: level }, [{ rect: [-5, -5, 5, 5] }]);

  await openDialog(page, "create", "loft", "loft");
  await frameAll(page, [[6, 6, 0], [3, 3, 30]]);
  // Nothing is chosen: OK is off. The first click takes the lower area, the second the upper one, in this order.
  await expect(page.getByTestId("loft-ok")).toBeDisabled();
  await clickWorld(page, [6, 6, 0], "profile");
  await expect(page.getByTestId("loft-sections")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("loft-ok")).toBeDisabled();
  await clickWorld(page, [3, 3, 30], "profile");
  await page.getByTestId("loft-ruled").click();
  await expect(page.getByTestId("loft-ruled")).toBeChecked();
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { type: string; ruled: boolean; sections: { profile: { sketch: string } }[] };
  expect(step.type).toBe("loft");
  expect(step.ruled).toBe(true);
  expect(step.sections.map((s) => s.profile.sketch)).toEqual([low, high]);
  const [body] = await expectBodies(page, 1);
  await expectVolume(page, body!.id, FRUSTUM);
  expect(body!.bbox.min.z).toBeCloseTo(0, 6);
  expect(body!.bbox.max.z).toBeCloseTo(30, 6);

  await undoStep(page);
  await expectBodies(page, 0);

  // Redo, then save: the loft is the same after opening the file.
  await page.getByTestId("redo").click();
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, FRUSTUM);
  await saveAndReopen(page, files, "loft.hcube", 1);
  const [reopened] = await expectBodies(page, 1);
  await expectVolume(page, reopened!.id, FRUSTUM);
  expect(app.errors).toEqual([]);
});

test("loft of three sections picked in order: ruled, the prism and the frustum on it make the volume calculated by hand", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const bottom = await sketchOf(page, { plane: "xy" }, [{ rect: [-10, -10, 10, 10] }]);
  const middle = await levelPlane(page, "xy", 20);
  const mid = await sketchOf(page, { constructionPlane: middle }, [{ rect: [-10, -10, 10, 10] }]);
  const top = await levelPlane(page, "xy", 40);
  const last = await sketchOf(page, { constructionPlane: top }, [{ rect: [-5, -5, 5, 5] }]);

  await openDialog(page, "create", "loft", "loft");
  // The squares lie above each other: the points are on the front part of each one, where the squares above do not cover it in the view.
  const points: [number, number, number][] = [[4, -6, 0], [4, -6, 20], [3, -3, 40]];
  await frameAll(page, points);
  for (const point of points) await clickWorld(page, point, "profile");
  await page.getByTestId("loft-ruled").click();
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { sections: { profile: { sketch: string } }[] };
  expect(step.sections.map((s) => s.profile.sketch)).toEqual([bottom, mid, last]);
  const [body] = await expectBodies(page, 1);
  // 20 x 20 x 20 prism, then a frustum of height 20 from 20 x 20 to 10 x 10.
  await expectVolume(page, body!.id, 8000 + (20 / 3) * (400 + 100 + 200));
  expect(body!.bbox.max.z).toBeCloseTo(40, 6);
  expect(app.errors).toEqual([]);
});

test("loft with a guide rail: the rail is a line clicked in the view; the faces follow it and the volume is the frustum's", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ rect: [-10, -10, 10, 10] }]);
  const level = await levelPlane(page, "xy", 30);
  await sketchOf(page, { constructionPlane: level }, [{ rect: [-5, -5, 5, 5] }]);
  // The rail runs on the front plane from the middle of the right edge of the lower square to the middle of the right edge of the upper one.
  const rail = await sketchWith(page, { plane: "xz" }, [{ line: [10, 0, 5, 30] }]);
  const from = worldOf(rail.frame, 10, 0);
  const to = worldOf(rail.frame, 5, 30);
  expect(from, "the rail starts at the lower square").toEqual([10, 0, 0]);
  expect(to, "the rail ends at the upper square").toEqual([5, 0, 30]);

  await openDialog(page, "create", "loft", "loft");
  const onRail = worldOf(rail.frame, 7.5, 15);
  await frameAll(page, [[6, 6, 0], [3, 3, 30], onRail]);
  await clickWorld(page, [6, 6, 0], "profile");
  await clickWorld(page, [3, 3, 30], "profile");
  // A rail is not a section: with no guide chosen a click on it is refused, with the guide "Rails" it becomes the rail.
  await expect(page.getByTestId("loft-rail1")).toHaveCount(0);
  await page.getByTestId("loft-guide-rails").click();
  await expect(page.getByTestId("loft-guide-rails")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("loft-ok")).toBeDisabled();
  await clickWorld(page, onRail, "sketch");
  await expect(page.getByTestId("loft-rail1")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { guide: string; rails: unknown[][] };
  expect(step.guide).toBe("rails");
  expect(step.rails).toHaveLength(1);
  const [body] = await expectBodies(page, 1);
  await expectVolume(page, body!.id, FRUSTUM, 1e-4);
  expect(app.errors).toEqual([]);
});

test("sweep along a path: the area and the path are clicked, a twist of 90 degrees is typed; the volume is area times length, the body is turned", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // A rectangle of 10 x 4 mm standing on the ground around (30, 4); the path rises from its middle on a plane through x = 30.
  const profile = await sketchOf(page, { plane: "xy" }, [{ rect: [25, 2, 35, 6] }]);
  const wall = await levelPlane(page, "yz", 30);
  const path = await sketchWith(page, { constructionPlane: wall }, [{ line: [4, 0, 4, 40] }]);
  expect(worldOf(path.frame, 4, 0), "the path starts in the middle of the area").toEqual([30, 4, 0]);
  expect(worldOf(path.frame, 4, 40)).toEqual([30, 4, 40]);

  await openDialog(page, "create", "sweep", "sweep");
  const onPath = worldOf(path.frame, 4, 25);
  await frameAll(page, [[27, 3, 0], onPath]);
  await expect(page.getByTestId("sweep-ok")).toBeDisabled();
  await clickWorld(page, [27, 3, 0], "profile");
  await expect(page.getByTestId("sweep-profiles")).toHaveAttribute("data-chosen", "true");
  await clickWorld(page, onPath, "sketch");
  await expect(page.getByTestId("sweep-path")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("sweep-twist").fill("90");
  await confirm(page, "sweep");

  const step = (await lastStep(page)) as { type: string; twist: { value: number }; profiles: { sketch: string }[] };
  expect(step.type).toBe("sweep");
  expect(step.twist.value).toBe(90);
  expect(step.profiles.map((p) => p.sketch)).toEqual([profile]);
  const [body] = await expectBodies(page, 1);
  // A twist turns the section, it does not change its area: 10 x 4 mm over 40 mm.
  await expectVolume(page, body!.id, 10 * 4 * 40, 1e-4);
  // The section turns about the path by 0 to 90 degrees. Its half-width in x is 5 cos(a) + 2 sin(a), in y it is 5 sin(a) + 2 cos(a); both are largest at the
  // half-diagonal sqrt(5^2 + 2^2) of the rectangle (a is 21.8 and 68.2 degrees, both inside the turn), around the middle (30, 4) of the area.
  const reach = Math.sqrt(29);
  expect(body!.bbox.min.x).toBeCloseTo(30 - reach, 3);
  expect(body!.bbox.max.x).toBeCloseTo(30 + reach, 3);
  expect(body!.bbox.min.y).toBeCloseTo(4 - reach, 3);
  expect(body!.bbox.max.y).toBeCloseTo(4 + reach, 3);
  expect(body!.bbox.max.z).toBeCloseTo(40, 3);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await expectBodies(page, 1);
  await saveAndReopen(page, files, "sweep.hcube", 1);
  const [reopened] = await expectBodies(page, 1);
  await expectVolume(page, reopened!.id, 10 * 4 * 40, 1e-4);
  expect(((await lastStep(page)) as { twist: { value: number } }).twist.value).toBe(90);
  expect(app.errors).toEqual([]);
});

test("sweep of a round area along a path without twist: the volume is the cylinder's, and the twist stays 0", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ circle: [30, 4, 10] }]);
  const wall = await levelPlane(page, "yz", 30);
  const path = await sketchWith(page, { constructionPlane: wall }, [{ line: [4, 0, 4, 40] }]);
  await openDialog(page, "create", "sweep", "sweep");
  const onPath = worldOf(path.frame, 4, 25);
  await frameAll(page, [[30, 6, 0], onPath]);
  await clickWorld(page, [30, 6, 0], "profile");
  await clickWorld(page, onPath, "sketch");
  await confirm(page, "sweep");
  const [body] = await expectBodies(page, 1);
  await expectVolume(page, body!.id, Math.PI * 25 * 40, 1e-4);
  const step = (await lastStep(page)) as { twist?: { value: number } };
  expect(step.twist?.value ?? 0).toBe(0);
  expect(app.errors).toEqual([]);
});

test("loft along a centre line: the guide is chosen, the line clicked in the view; the sections follow it and the volume is the frustum's; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // Both squares are centred at x = 10; the centre line stands on the front plane through their centres, so the body is the straight frustum.
  await sketchOf(page, { plane: "xy" }, [{ rect: [0, -10, 20, 10] }]);
  const level = await levelPlane(page, "xy", 30);
  await sketchOf(page, { constructionPlane: level }, [{ rect: [5, -5, 15, 5] }]);
  const line = await sketchWith(page, { plane: "xz" }, [{ line: [10, 0, 10, 30] }]);
  const middle = worldOf(line.frame, 10, 15);
  expect(middle, "the line stands at x = 10 on the front plane").toEqual([10, 0, 15]);

  await openDialog(page, "create", "loft", "loft");
  const points: [number, number, number][] = [[4, -6, 0], [7, -3, 30], middle];
  await frameAll(page, points);
  await clickWorld(page, points[0]!, "profile");
  await clickWorld(page, points[1]!, "profile");
  // A loft along a centre line has smooth faces: "Straight between the sections" stays off.
  await page.getByTestId("loft-guide-centreLine").click();
  await expect(page.getByTestId("loft-guide-centreLine")).toHaveAttribute("aria-checked", "true");
  // Without the line the dialog cannot be confirmed.
  await expect(page.getByTestId("loft-ok")).toBeDisabled();
  await clickWorld(page, middle, "sketch");
  await expect(page.getByTestId("loft-centre-line")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { guide: string; centreLine: unknown[]; sections: unknown[] };
  expect(step.guide).toBe("centreLine");
  expect(step.centreLine).toHaveLength(1);
  expect(step.sections).toHaveLength(2);
  const [body] = await expectBodies(page, 1);
  await expectVolume(page, body!.id, FRUSTUM, 1e-4);
  expect(body!.bbox.min.z).toBeCloseTo(0, 4);
  expect(body!.bbox.max.z).toBeCloseTo(30, 4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await expectBodies(page, 1);
  await saveAndReopen(page, files, "loft-centre.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, FRUSTUM, 1e-4);
  expect(((await lastStep(page)) as { guide: string }).guide).toBe("centreLine");
  expect(app.errors).toEqual([]);
});

test("loft with start points: the start of the upper square is set by a click on its outline; the square is turned against the lower one and the volume is two thirds of the prism", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const lower = await sketchWith(page, { plane: "xy" }, [{ rect: [-10, -10, 10, 10] }]);
  const level = await levelPlane(page, "xy", 30);
  const upper = await sketchWith(page, { constructionPlane: level }, [{ rect: [-10, -10, 10, 10] }]);
  // The corners of each outline, in the order the document stores them (a line goes from its first point to its second).
  const doc = await snapshot(page);
  const outline = (id: string) => {
    const sketch = (doc.timeline.find((f) => f.id === id) as unknown as { sketch: { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[] } }).sketch;
    return sketch.lines.map((l) => ({ id: l.id, from: sketch.points.find((p) => p.id === l.p1)!, to: sketch.points.find((p) => p.id === l.p2)! }));
  };
  const lowerLines = outline(lower.id);
  const upperLines = outline(upper.id);
  expect(lowerLines).toHaveLength(4);
  expect(upperLines).toHaveLength(4);

  await openDialog(page, "create", "loft", "loft");
  // The middle of each outline line, in the world (the squares share their corners in the view, so the lines are told apart by where they are).
  const middleOf = (frame: typeof lower.frame, line: (typeof lowerLines)[number]) => worldOf(frame, (line.from.x + line.to.x) / 2, (line.from.y + line.to.y) / 2);
  const startOf = lowerLines[0]!;
  await frameAll(page, [[4, -6, 0], [4, -6, 30], middleOf(lower.frame, startOf), ...upperLines.map((l) => middleOf(upper.frame, l))]);
  await clickWorld(page, [4, -6, 0], "profile");
  await clickWorld(page, [4, -6, 30], "profile");
  await page.getByTestId("loft-ruled").click();
  await expect(page.getByTestId("loft-starts")).not.toHaveAttribute("data-chosen", "true");
  // The start of the lower square is the start of its first line; the start of the upper square is the start of the line whose start lies a quarter turn on.
  const quarter = upperLines.find((l) => Math.abs(l.from.x - upperLines[0]!.from.x) + Math.abs(l.from.y - upperLines[0]!.from.y) > 1e-6 && Math.abs(l.from.x - upperLines[0]!.to.x) + Math.abs(l.from.y - upperLines[0]!.to.y) < 1e-6)!;
  await clickWorld(page, middleOf(lower.frame, startOf), "sketch");
  await clickWorld(page, middleOf(upper.frame, quarter), "sketch");
  await expect(page.getByTestId("loft-starts")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { sections: { start?: unknown }[] };
  expect(JSON.stringify(step.sections)).toContain(quarter.id);
  const [body] = await expectBodies(page, 1);
  // A section turned a quarter turn against the other, joined corner to corner by straight lines: the cross-section at the part t of the height is a square
  // of 20 mm times sqrt((1 - t)^2 + t^2), so the volume is 30 * 400 * (1/3 + 1/3).
  await expectVolume(page, body!.id, (2 / 3) * 30 * 400, 1e-4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "loft-start.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, (2 / 3) * 30 * 400, 1e-4);
  expect(app.errors).toEqual([]);
});

test("a closed loft: three profiles on planes turned by 120 degrees about the vertical axis are clicked, Close is ticked; the ring has the volume calculated by hand", async ({ app, files }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  // Three planes through the vertical axis, each with a rectangle of 10 x 10 mm at 20 to 30 mm from the axis.
  const profiles: { id: string; frame: Awaited<ReturnType<typeof sketchWith>>["frame"] }[] = [];
  for (const angle of [0, 120, 240]) {
    const plane = await must(page, "constructionPlane.create", {
      kind: "angle",
      plane: { kind: "originPlane", plane: "xz" },
      axis: { kind: "originAxis", axis: "z" },
      angle: { value: angle, unit: "deg" },
    });
    await expect(page.getByTestId(`timeline-step-${plane.feature as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
    profiles.push(await sketchWith(page, { constructionPlane: plane.feature as string }, [{ rect: [20, 0, 30, 10] }]));
  }
  await openDialog(page, "create", "loft", "loft");
  const points = profiles.map((p) => worldOf(p.frame, 25, 5));
  await frameAll(page, points);
  for (const p of points) await clickWorld(page, p, "profile");
  await page.getByTestId("loft-ruled").click();
  await page.getByTestId("loft-closed").click();
  await expect(page.getByTestId("loft-closed")).toBeChecked();
  await confirm(page, "loft");

  const step = (await lastStep(page)) as { closed: boolean; sections: unknown[] };
  expect(step.closed).toBe(true);
  expect(step.sections).toHaveLength(3);
  const [ring] = await expectBodies(page, 1);
  // Each of the three pieces is a prism 10 mm high on the four-sided area between the rays 120 degrees apart: half of (30^2 - 20^2) times sin 120 degrees.
  await expectVolume(page, ring!.id, 3 * 0.5 * (900 - 400) * Math.sin((120 * Math.PI) / 180) * 10, 1e-4);
  expect(ring!.bbox.min.z).toBeCloseTo(0, 4);
  expect(ring!.bbox.max.z).toBeCloseTo(10, 4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "loft-closed.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, 3 * 0.5 * (900 - 400) * Math.sin((120 * Math.PI) / 180) * 10, 1e-4);
  expect(app.errors).toEqual([]);
});

test("sweep with the direction kept: a path of two straight pieces; the area keeps its direction, so each piece is a slanted prism of area times the rise", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ rect: [25, 2, 35, 6] }]);
  const wall = await levelPlane(page, "yz", 30);
  // First 40 mm straight up, then 20 mm sideways and 20 mm up.
  const path = await sketchWith(page, { constructionPlane: wall }, [{ line: [4, 0, 4, 40] }, { line: [4, 40, 24, 60] }]);
  expect(worldOf(path.frame, 4, 0)).toEqual([30, 4, 0]);
  expect(worldOf(path.frame, 24, 60)).toEqual([30, 24, 60]);

  await openDialog(page, "create", "sweep", "sweep");
  const first = worldOf(path.frame, 4, 25);
  const second = worldOf(path.frame, 14, 50);
  await frameAll(page, [[27.5, 4, 0], first, second]);
  await clickWorld(page, [27.5, 4, 0], "profile");
  await clickWorld(page, first, "sketch");
  await clickWorld(page, second, "sketch");
  await expect(page.getByTestId("sweep-path")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("sweep-orientation-fixed").click();
  await expect(page.getByTestId("sweep-orientation-fixed")).toHaveAttribute("aria-checked", "true");
  await confirm(page, "sweep");

  const step = (await lastStep(page)) as { orientation: string; path: unknown[] };
  expect(step.orientation).toBe("fixed");
  const [body] = await expectBodies(page, 1);
  // The area of 10 x 4 mm moves without turning: its way along the vertical is 40 + 20 mm and the volume is area times that way.
  await expectVolume(page, body!.id, 40 * 60, 1e-4);
  expect(body!.bbox.min.z).toBeCloseTo(0, 4);
  expect(body!.bbox.max.z).toBeCloseTo(60, 4);
  expect(body!.bbox.max.y).toBeCloseTo(26, 4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "sweep-fixed.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, 40 * 60, 1e-4);
  expect(((await lastStep(page)) as { orientation: string }).orientation).toBe("fixed");
  expect(app.errors).toEqual([]);
});

test("sweep with a scale: the area ends half as large; the volume follows the square of the shrinking size", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ rect: [25, 2, 35, 6] }]);
  const wall = await levelPlane(page, "yz", 30);
  const path = await sketchWith(page, { constructionPlane: wall }, [{ line: [4, 0, 4, 40] }]);
  await openDialog(page, "create", "sweep", "sweep");
  const onPath = worldOf(path.frame, 4, 25);
  await frameAll(page, [[27, 3, 0], onPath]);
  await clickWorld(page, [27, 3, 0], "profile");
  await clickWorld(page, onPath, "sketch");
  await page.getByTestId("sweep-scale").fill("0.5");
  await confirm(page, "sweep");

  const step = (await lastStep(page)) as { scale: { value: number } };
  expect(step.scale.value).toBe(0.5);
  const [body] = await expectBodies(page, 1);
  // The size shrinks evenly from 1 to 0.5, so the area from A to A / 4: the volume is A * L * (1 + 0.5 + 0.25) / 3.
  await expectVolume(page, body!.id, 40 * 40 * ((1 + 0.5 + 0.25) / 3), 1e-4);
  expect(app.errors).toEqual([]);
});

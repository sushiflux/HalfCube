// Sphere, thicken and web operated like a user does: started from the menu "Create", the plane, the faces and the curves clicked in the 3D view, the
// sizes typed, OK pressed; then the step, the body count and the volume against a value calculated by hand, one undo, and the project saved and opened
// again. The bodies and sketches before the tool under test are made through the program's own commands.
import { expect, test } from "../support/files.ts";
import { box, bodyShown, clickWorld, must, openMain } from "../support/block4.ts";
import { setFilters } from "../support/block5.ts";
import { confirm, expectBodies, expectVolume, frameAll, lastStep, levelPlane, openDialog, saveAndReopen, sketchWith, undoStep, worldOf } from "../support/mouse-ways.ts";

test("sphere: the plane of the origin is clicked, the diameter typed; the volume is the sphere's, its centre lies on the plane, undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  await openDialog(page, "create", "sphere", "sphere");
  await frameAll(page, [[2, 2, 0], [20, 0, 0]]);
  await expect(page.getByTestId("sphere-ok")).toBeDisabled();
  await clickWorld(page, [2, 2, 0], "plane");
  await expect(page.getByTestId("sphere-plane")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("sphere-diameter").fill("30");
  await confirm(page, "sphere");

  const step = (await lastStep(page)) as { type: string; diameter: { value: number } };
  expect(step.type).toBe("sphere");
  expect(step.diameter.value).toBe(30);
  const [ball] = await expectBodies(page, 1);
  await expectVolume(page, ball!.id, (Math.PI * 30 ** 3) / 6);
  // The centre of the sphere is on the plane: it reaches a radius below it and a radius above it.
  expect(ball!.bbox.min.z).toBeCloseTo(-15, 4);
  expect(ball!.bbox.max.z).toBeCloseTo(15, 4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await expectBodies(page, 1);
  await saveAndReopen(page, files, "sphere.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, (Math.PI * 30 ** 3) / 6);
  expect(app.errors).toEqual([]);
});

test("sphere on a face: the top face of a body is clicked as the plane; its centre lies on that face", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await openDialog(page, "create", "sphere", "sphere");
  await frameAll(page, [[30, 20, 10], [10, 10, 10]]);
  await clickWorld(page, [30, 20, 10], "face");
  await expect(page.getByTestId("sphere-plane")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("sphere-diameter").fill("12");
  await confirm(page, "sphere");
  const all = await expectBodies(page, 2);
  const ball = all.find((b) => b.id !== plate.body)!;
  await expectVolume(page, ball.id, (Math.PI * 12 ** 3) / 6);
  expect(ball.bbox.min.z).toBeCloseTo(4, 4);
  expect(ball.bbox.max.z).toBeCloseTo(16, 4);
  expect(app.errors).toEqual([]);
});

test("thicken: the top face of a plate is clicked, 4 mm outward, a new body; the volume is face area times thickness; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 40, d: 30, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await openDialog(page, "create", "thicken", "thicken");
  await frameAll(page, [[8, 6, 10], [-8, -6, 10]]);
  await expect(page.getByTestId("thicken-ok")).toBeDisabled();
  await clickWorld(page, [8, 6, 10], "face");
  await expect(page.getByTestId("thicken-faces")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("thicken-thickness").fill("4");
  await expect(page.getByTestId("thicken-side-outside")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("thicken-new-body").click();
  await confirm(page, "thicken");

  const step = (await lastStep(page)) as { type: string; side: string; thickness: { value: number } };
  expect(step).toMatchObject({ type: "thicken", side: "outside", thickness: { value: 4 } });
  const all = await expectBodies(page, 2);
  const slab = all.find((b) => b.id !== plate.body)!;
  await expectVolume(page, slab.id, 40 * 30 * 4);
  await expectVolume(page, plate.body, 40 * 30 * 10);
  // The wall grows outward, along the normal of the top face.
  expect(slab.bbox.min.z).toBeCloseTo(10, 4);
  expect(slab.bbox.max.z).toBeCloseTo(14, 4);

  await undoStep(page);
  await expectBodies(page, 1);
  await page.getByTestId("redo").click();
  await expectBodies(page, 2);
  await saveAndReopen(page, files, "thicken.hcube", 2);
  await expectBodies(page, 2);
  await expectVolume(page, plate.body, 40 * 30 * 10);
  expect(app.errors).toEqual([]);
});

test("thicken to both sides and joined: the wall of 6 mm sits half in the body, half above it; one body is left", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 40, d: 30, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await openDialog(page, "create", "thicken", "thicken");
  await frameAll(page, [[8, 6, 10], [-8, -6, 10]]);
  await clickWorld(page, [8, 6, 10], "face");
  await page.getByTestId("thicken-thickness").fill("6");
  await page.getByTestId("thicken-side-both").click();
  await page.getByTestId("thicken-join").click();
  await page.getByTestId(`thicken-target-${plate.body}`).click();
  await confirm(page, "thicken");
  const [one] = await expectBodies(page, 1);
  // Three mm of the wall lie inside the plate, three mm stand above it.
  await expectVolume(page, one!.id, 40 * 30 * 10 + 40 * 30 * 3);
  expect(one!.bbox.max.z).toBeCloseTo(13, 4);
  expect(app.errors).toEqual([]);
});

test("web: two lines of a sketch on the plate are clicked, a thickness and a depth typed; each line grows a wall, the walls join the plate", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await must(page, "sketch.create", { face: { body: plate.body, face: `${plate.feature}:top` } });
  await must(page, "sketch.line.add", { start: { x: 10, y: 10 }, end: { x: 50, y: 10 } });
  await must(page, "sketch.line.add", { start: { x: 10, y: 30 }, end: { x: 50, y: 30 } });
  await must(page, "sketch.finish", {});

  await openDialog(page, "create", "web", "web");
  await frameAll(page, [[30, 10, 10], [30, 30, 10]]);
  await clickWorld(page, [30, 10, 10], "sketch");
  await clickWorld(page, [30, 30, 10], "sketch");
  await expect(page.getByTestId("web-curves")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("web-direction-normal").click();
  await page.getByTestId("web-thickness").fill("2");
  await page.getByTestId("web-depth-on").click();
  await page.getByTestId("web-depth").fill("5");
  await confirm(page, "web");

  const step = (await lastStep(page)) as { type: string; thickness: { value: number }; depth: { value: number }; curves: unknown[] };
  expect(step).toMatchObject({ type: "web", thickness: { value: 2 }, depth: { value: 5 } });
  expect(step.curves).toHaveLength(2);
  const [one] = await expectBodies(page, 1);
  // Two walls of 40 x 2 x 5 mm stand on the plate; the plate keeps its own volume.
  await expectVolume(page, one!.id, 60 * 40 * 10 + 2 * (40 * 2 * 5));
  expect(one!.bbox.max.z).toBeCloseTo(15, 4);

  await undoStep(page);
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, 60 * 40 * 10);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "web.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, 60 * 40 * 10 + 2 * (40 * 2 * 5));
  expect(app.errors).toEqual([]);
});

// The filter of the view is not part of any of these: the picks of a dialog take what the dialog asks for, whatever the selection filter says.
test("thicken with the selection filter on bodies only: the dialog still takes the face that is clicked", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 40, d: 30, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await setFilters(page, ["body"]);
  await openDialog(page, "create", "thicken", "thicken");
  await frameAll(page, [[8, 6, 10], [-8, -6, 10]]);
  await clickWorld(page, [8, 6, 10], "face");
  await expect(page.getByTestId("thicken-faces")).toHaveAttribute("data-chosen", "true");
  expect(app.errors).toEqual([]);
});

test("thicken to the inside as a cut: the top face is clicked, 4 mm inward, cut from the plate; the top slab is gone; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 40, d: 30, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await openDialog(page, "create", "thicken", "thicken");
  await frameAll(page, [[8, 6, 10], [-8, -6, 10]]);
  await clickWorld(page, [8, 6, 10], "face");
  await page.getByTestId("thicken-thickness").fill("4");
  await page.getByTestId("thicken-side-inside").click();
  await expect(page.getByTestId("thicken-side-inside")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("thicken-cut").click();
  await page.getByTestId(`thicken-target-${plate.body}`).click();
  await confirm(page, "thicken");

  const step = (await lastStep(page)) as { type: string; side: string; operation: string };
  expect(step).toMatchObject({ type: "thicken", side: "inside", operation: "cut" });
  const [left] = await expectBodies(page, 1);
  // The wall of 4 mm under the face is cut away: 6 mm of the plate stay.
  await expectVolume(page, left!.id, 40 * 30 * 6);
  expect(left!.bbox.max.z).toBeCloseTo(6, 4);

  await undoStep(page);
  await expectVolume(page, plate.body, 40 * 30 * 10);
  await page.getByTestId("redo").click();
  await expectVolume(page, plate.body, 40 * 30 * 6);
  await saveAndReopen(page, files, "thicken-cut.hcube", 1);
  await expectVolume(page, plate.body, 40 * 30 * 6);
  expect(app.errors).toEqual([]);
});

test("thicken to the inside as a new body: the slab of 4 mm under the face is a body of its own that lies inside the plate", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 40, d: 30, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await openDialog(page, "create", "thicken", "thicken");
  await frameAll(page, [[8, 6, 10], [-8, -6, 10]]);
  await clickWorld(page, [8, 6, 10], "face");
  await page.getByTestId("thicken-thickness").fill("4");
  await page.getByTestId("thicken-side-inside").click();
  await confirm(page, "thicken");
  const all = await expectBodies(page, 2);
  const slab = all.find((b) => b.id !== plate.body)!;
  await expectVolume(page, slab.id, 40 * 30 * 4);
  expect(slab.bbox.min.z).toBeCloseTo(6, 4);
  expect(slab.bbox.max.z).toBeCloseTo(10, 4);
  expect(app.errors).toEqual([]);
});

test("web in the sketch plane: a sloping line between the wall and the floor of an angle bracket is clicked; the wall fills the corner and is joined; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // An angle bracket: a floor 60 x 5 mm and a wall 5 x 40 mm in section, 40 mm deep.
  const outline = [[0, 0, 60, 0], [60, 0, 60, 5], [60, 5, 5, 5], [5, 5, 5, 40], [5, 40, 0, 40], [0, 40, 0, 0]] as const;
  const section = await sketchWith(page, { plane: "xz" }, outline.map((line) => ({ line })));
  await must(page, "extrude.create", { sketch: section.id, distance: { value: 40, unit: "mm" }, operation: "newBody" });
  const [bracket] = await expectBodies(page, 1);
  await expectVolume(page, bracket!.id, (60 * 5 + 5 * 35) * 40);
  // The plane of the web lies through the middle of the bracket's depth.
  const middle = (bracket!.bbox.min.y + bracket!.bbox.max.y) / 2;
  const level = await levelPlane(page, "xz", -middle);
  // The line runs from the wall (5 mm from the end, 25 mm up) to the floor (25 mm along, on its top): a triangle of 20 x 20 mm with the corner.
  const line = await sketchWith(page, { constructionPlane: level }, [{ line: [5, 25, 25, 5] }]);
  expect(worldOf(line.frame, 5, 25)[1], "the plane stands in the middle of the depth").toBeCloseTo(middle, 6);

  await openDialog(page, "create", "web", "web");
  const onLine = worldOf(line.frame, 15, 15);
  await frameAll(page, [onLine, worldOf(line.frame, 5, 25), worldOf(line.frame, 25, 5)]);
  await clickWorld(page, onLine, "sketch");
  await expect(page.getByTestId("web-curves")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("web-direction-inPlane").click();
  await expect(page.getByTestId("web-direction-inPlane")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("web-thickness").fill("2");
  await confirm(page, "web");

  const step = (await lastStep(page)) as { type: string; direction: string };
  expect(step).toMatchObject({ type: "web", direction: "inPlane" });
  const [one] = await expectBodies(page, 1);
  // The web is the triangle between the line, the wall and the floor (20 x 20 mm, half of it), 2 mm thick, joined to the bracket.
  await expectVolume(page, one!.id, (60 * 5 + 5 * 35) * 40 + 0.5 * 20 * 20 * 2, 1e-4);

  await undoStep(page);
  await expectVolume(page, bracket!.id, (60 * 5 + 5 * 35) * 40);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "web-plane.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, (60 * 5 + 5 * 35) * 40 + 0.5 * 20 * 20 * 2, 1e-4);
  expect(app.errors).toEqual([]);
});

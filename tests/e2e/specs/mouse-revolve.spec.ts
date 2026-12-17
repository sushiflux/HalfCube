// Revolve around a line of a sketch and around a construction axis, operated like a user does: the toolbar's button, the area and the axis clicked in
// the 3D view, OK pressed; then the step, the body and its volume against a value calculated by hand (Pappus: area times the way of its centre), one undo,
// and the project saved and opened again. The origin axes are covered by block4-gaps. The sketches and bodies before the tool under test are made
// through the program's own commands.
import { expect, test } from "../support/files.ts";
import { box, bodyShown, clickWorld, must, openMain, shown } from "../support/block4.ts";
import { scanFor } from "../support/block5.ts";
import { confirm, expectBodies, expectVolume, frameAll, lastStep, saveAndReopen, sketchOf, sketchWith, undoStep, worldOf } from "../support/mouse-ways.ts";

test("revolve around a line of the sketch: the area and then the line are clicked; the ring has the volume calculated by hand; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // The area is a rectangle of 10 x 30 mm at 10 to 20 mm from the Y axis; the line to turn around is a second line of the same sketch, 20 mm left of the area's edge.
  const sketch = await sketchOf(page, { plane: "xy" }, [{ rect: [10, 0, 20, 30] }, { line: [-10, -5, -10, 35] }]);
  await page.getByTestId("tool-revolve").click();
  await expect(page.getByTestId("revolve-dialog")).toBeVisible({ timeout: 30_000 });
  await frameAll(page, [[15, 15, 0], [-10, 15, 0]]);
  await expect(page.getByTestId("revolve-ok")).toBeDisabled();
  await clickWorld(page, [15, 15, 0], "profile");
  await expect(page.getByTestId("revolve-profiles")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("revolve-ok")).toBeDisabled();
  await clickWorld(page, [-10, 15, 0], "sketch");
  await expect(page.getByTestId("revolve-axis")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "revolve");

  const step = (await lastStep(page)) as { type: string; axis: { kind: string; sketch?: string } };
  expect(step.type).toBe("revolve");
  expect(step.axis).toMatchObject({ kind: "sketchCurve", sketch });
  const [ring] = await expectBodies(page, 1);
  // The area turns once around: pi * (R^2 - r^2) * h with the radii 20 + 10 = 30 mm and 20 mm (the distances of its edges from the line) and the height 30 mm.
  await expectVolume(page, ring!.id, Math.PI * (30 ** 2 - 20 ** 2) * 30);
  expect(ring!.bbox.min.x).toBeCloseTo(-40, 3);
  expect(ring!.bbox.max.x).toBeCloseTo(20, 3);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await expectBodies(page, 1);
  await saveAndReopen(page, files, "revolve-line.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, Math.PI * (30 ** 2 - 20 ** 2) * 30);
  expect(app.errors).toEqual([]);
});

test("revolve around a construction axis: the axis is made from a round body, then clicked in the view; the ring has the volume calculated by hand", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // A pole of 4 mm across standing at x = -10; its axis is a construction axis, which the area on the front plane is turned around.
  const pole = await must(page, "cylinder.create", { plane: "xy", diameter: { value: 4, unit: "mm" }, height: { value: 20, unit: "mm" }, centerX: -10, centerY: 0 });
  await bodyShown(page, pole.body as string);
  const side = (await shown(page)).find((b) => b.id === pole.body)!.faces.find((n) => n.includes(":side"));
  expect(side, "the pole has a round face").toBeDefined();
  const made = await must(page, "constructionAxis.create", { face: { body: pole.body, face: side } });
  await expect(page.getByTestId(`timeline-step-${made.feature as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  const profile = await sketchWith(page, { plane: "xz" }, [{ rect: [10, 0, 20, 10] }]);
  const middle = worldOf(profile.frame, 15, 5);
  expect(middle, "the area stands on the front plane").toEqual([15, 0, 5]);

  await page.getByTestId("tool-revolve").click();
  await expect(page.getByTestId("revolve-dialog")).toBeVisible({ timeout: 30_000 });
  await frameAll(page, [middle, [-10, 0, 10], [-10, 0, 50]]);
  await clickWorld(page, middle, "profile");
  // The axis is drawn along the pole and beyond it; the first point above the pole where a click finds it is clicked.
  const onAxis = await scanFor(page, "construction", [30, 35, 40, 45, 50, 25].map((z): [number, number, number] => [-10, 0, z]));
  await clickWorld(page, onAxis, "construction");
  await expect(page.getByTestId("revolve-axis")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("revolve-axis")).toContainText(/axis/i);
  await confirm(page, "revolve");

  const step = (await lastStep(page)) as { type: string; axis: { kind: string; step?: string } };
  expect(step.type).toBe("revolve");
  expect(step.axis).toMatchObject({ kind: "construction", step: made.feature });
  const all = await expectBodies(page, 2);
  const ring = all.find((b) => b.id !== pole.body)!;
  // Radii 20 and 30 mm (the distances of the area's edges from the axis at x = -10), 10 mm high.
  await expectVolume(page, ring.id, Math.PI * (30 ** 2 - 20 ** 2) * 10);
  expect(ring.bbox.min.z).toBeCloseTo(0, 4);
  expect(ring.bbox.max.z).toBeCloseTo(10, 4);

  await undoStep(page);
  await expectBodies(page, 1);
  await page.getByTestId("redo").click();
  await expectBodies(page, 2);
  await saveAndReopen(page, files, "revolve-axis.hcube", 2);
  const reopened = (await expectBodies(page, 2)).find((b) => b.id !== pole.body)!;
  await expectVolume(page, reopened.id, Math.PI * (30 ** 2 - 20 ** 2) * 10);
  expect(app.errors).toEqual([]);
});

test("revolve around an edge of a body: the area and then the vertical edge of a post are clicked; the ring has the volume calculated by hand; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // A post of 4 x 4 mm, 20 mm high; its edge at x = -8, y = 0 lies in the front plane, where the area is.
  const post = await box(page, { w: 4, d: 4, h: 20, x: -10, y: 2 });
  await bodyShown(page, post.body);
  const profile = await sketchWith(page, { plane: "xz" }, [{ rect: [10, 0, 20, 10] }]);
  const middle = worldOf(profile.frame, 15, 5);
  expect(middle).toEqual([15, 0, 5]);

  await page.getByTestId("tool-revolve").click();
  await expect(page.getByTestId("revolve-dialog")).toBeVisible({ timeout: 30_000 });
  const onEdge: [number, number, number] = [-8, 0, 14];
  await frameAll(page, [middle, onEdge, [-8, 0, 2]]);
  await clickWorld(page, middle, "profile");
  await expect(page.getByTestId("revolve-ok")).toBeDisabled();
  await clickWorld(page, onEdge, "edge");
  await expect(page.getByTestId("revolve-axis")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "revolve");

  const step = (await lastStep(page)) as { type: string; axis: { kind: string } };
  expect(step.type).toBe("revolve");
  expect(step.axis.kind).toBe("bodyEdge");
  const all = await expectBodies(page, 2);
  const ring = all.find((b) => b.id !== post.body)!;
  // The edge is the axis: the area is 18 to 28 mm from it and 10 mm high.
  await expectVolume(page, ring.id, Math.PI * (28 ** 2 - 18 ** 2) * 10, 1e-4);
  expect(ring.bbox.min.x).toBeCloseTo(-36, 3);
  expect(ring.bbox.max.x).toBeCloseTo(20, 3);

  await undoStep(page);
  await expectBodies(page, 1);
  await page.getByTestId("redo").click();
  await expectBodies(page, 2);
  await saveAndReopen(page, files, "revolve-edge.hcube", 2);
  const reopened = (await expectBodies(page, 2)).find((b) => b.id !== post.body)!;
  await expectVolume(page, reopened.id, Math.PI * (28 ** 2 - 18 ** 2) * 10, 1e-4);
  expect(app.errors).toEqual([]);
});

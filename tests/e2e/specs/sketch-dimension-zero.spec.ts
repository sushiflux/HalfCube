// The dimension tool between two points that lie exactly above each other: the horizontal distance is 0, and that is a dimension like any other (it keeps
// the two aligned). It is placed, its value box opens, and a value typed there moves the circle.
import { expect, test } from "../support/fixtures.ts";
import * as K from "../support/hand-build-desk.ts";
import { chooseTool, click, at, command, openSketch, readView, sessionState } from "../support/sketch-drive.ts";

for (const typed of ["0", "15"]) {
  test(`a circle exactly above the origin takes a horizontal distance: 0 is placed, ${typed} typed`, async ({ app }) => {
    const page = await openSketch(app);
    const promptOf = async (): Promise<string> => (await sessionState(page)).prompt;
    await command(page, "sketch.circle.add", { center: { x: 0, y: 200 }, diameter: "40 mm" });
    K.forgetView();
    await K.zoomTo(page, [-140, -60, 140, 340]);
    const v = await readView(page);
    const circle = v.circles[0]!;
    expect(v.points.find((p) => p.id === circle.center)!.x, "the centre lies exactly above the origin").toBe(0);

    await chooseTool(page, "dimension");
    const origin = await at(page, 0, 0);
    await click(page, origin);
    await expect.poll(promptOf).toBe("dimensionSecond");
    await click(page, await at(page, 0, 200));
    await expect.poll(promptOf).toBe("dimensionPlace");
    await click(page, { x: origin.x, y: origin.y + 60 });

    const input = page.getByTestId("dim-input");
    await expect(input).toBeVisible();
    await expect(input).toHaveValue("0");
    expect((await sessionState(page)).notice).toBeNull();
    await input.fill(typed);
    await input.press("Enter");
    await expect(page.getByTestId("dim-box")).toHaveCount(0);
    const after = await readView(page);
    expect(after.dimensions.at(-1)).toMatchObject({ kind: "distanceX", driving: true, value: { value: Number(typed) } });
    expect(after.points.find((p) => p.id === circle.center)!.x).toBeCloseTo(Number(typed), 6);
    expect(after.dof).toBe(1);
  });
}

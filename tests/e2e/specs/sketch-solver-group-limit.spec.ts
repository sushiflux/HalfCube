// The message of a sketch edit the engine refuses because the connected group the solver would have to solve is too large (limit_exceeded,
// what solverGroup, HC-SKETCH-SOLVER-GROUP): two fit point splines of 160 points each are drawn through the real engine (each is a group of
// size 800, below the limit of 1500), then the user joins their ends with the Coincident tool, which would make one group of size 1598. The dialog
// says so in German and English, the sketch stays exactly as it was, and the program stays usable (another shape can still be drawn).
// Real mouse for the constraint, commands for the two splines. Runs in the Electron program (native engine).
import { expect, test } from "../support/fixtures.ts";
import { command, openSketch } from "../support/sketch-drive.ts";
import { chooseConstraint, ofKind, pickPoint, refusalText, type Lang } from "../support/sketch-constraints.ts";
import { closeRefusal, fingerprint, readSketch, refusalDialog } from "../support/sketch-modify.ts";

const LANGS: readonly Lang[] = ["en", "de"];

const words = {
  en: { title: "The sketch would be too large for the solver", lead: "The change was not applied, the sketch stays unchanged.", size: "its size would be 1,598, at most 1,500 are allowed" },
  de: { title: "Die Skizze wäre für den Löser zu groß", lead: "Die Änderung wurde nicht übernommen, die Skizze bleibt unverändert.", size: "Ihre Größe wäre 1.598, erlaubt sind höchstens 1.500" },
} as const;

/**
 * 159 fit points of a gentle wave 4 mm apart (100 to 700 mm from the origin) plus one end point 30 mm from it that is easy to click.
 * side -1: runs from the far end to its end point at x = -30; side 1: starts at its end point at x = 30 and runs outwards.
 */
function wave(side: 1 | -1): { x: number; y: number }[] {
  const n = 159;
  const far = Array.from({ length: n }, (_, i) => ({ x: side * (700 - (600 * i) / (n - 1)), y: 20 * Math.sin(i / 5) }));
  const near = { x: side * 30, y: side * 40 };
  return side === -1 ? [...far, near] : [near, ...far.reverse()];
}

for (const lang of LANGS) {
  test(`joining two splines into a group beyond the solver limit is refused with HC-SKETCH-SOLVER-GROUP, nothing changes, the sketch stays usable (${lang})`, async ({ app }) => {
    test.setTimeout(180_000);
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    // The first spline ends (last fit point) at x = -30, the second starts (first fit point) at x = 30.
    await command(page, "sketch.spline.add", { kind: "fit", points: wave(-1) });
    await command(page, "sketch.spline.add", { kind: "fit", points: wave(1) });
    const before = await readSketch(page);
    expect(before.splines).toHaveLength(2);
    expect(before.status).toBe("solved");
    const [a, b] = before.splines;
    const endOfA = a!.fit![a!.fit!.length - 1]!.point;
    const startOfB = b!.fit![0]!.point;
    expect(before.points.find((p) => p.id === endOfA)!.x).toBeCloseTo(-30, 3);
    expect(before.points.find((p) => p.id === startOfB)!.x).toBeCloseTo(30, 3);
    const kept = fingerprint(before);

    await chooseConstraint(page, "coincident");
    await pickPoint(page, endOfA);
    await pickPoint(page, startOfB);

    const dialog = refusalDialog(page);
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toHaveAttribute("data-code", "HC-SKETCH-SOLVER-GROUP");
    const text = await refusalText(page);
    expect(text).toContain(w.title);
    expect(text).toContain(w.lead);
    expect(text).toContain(w.size);
    expect(text).toContain("HC-SKETCH-SOLVER-GROUP");
    await closeRefusal(page, lang);

    // Nothing was committed.
    const after = await readSketch(page);
    expect(fingerprint(after)).toBe(kept);
    expect(ofKind(after, "coincident")).toHaveLength(0);
    expect(after.status).toBe("solved");

    // The program is still usable: a new line goes in and the engine answers.
    await command(page, "sketch.line.add", { start: { x: -50, y: -100 }, end: { x: 50, y: -100 } });
    await expect.poll(async () => (await readSketch(page)).lines.length).toBe(1);
    expect((await readSketch(page)).status).toBe("solved");
    expect(app.errors).toEqual([]);
  });
}

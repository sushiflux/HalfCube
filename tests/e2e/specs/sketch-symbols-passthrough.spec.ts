// Finding "the constraint symbols swallow the clicks of other tools": the symbols at the geometry are for selecting. While the selecting tool is active they take
// the pointer (hover lights what they are about, a click selects the constraint); while any other tool is active (drawing, dimensioning, constraining, modifying) they stay
// visible but let the pointer and the clicks through to the geometry under them, and their hover highlights are off. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { chooseConstraint, expectCount, ofKind, symbol } from "../support/sketch-constraints.ts";
import { at, chooseTool, click, command, openSketch, pxPerMm, sessionState } from "../support/sketch-drive.ts";
import { lineEnds, place, readSketch } from "../support/sketch-modify.ts";

/** What lies on top at a page point: the symbol button it belongs to (its test id) or the tag of the topmost element. */
const topAt = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    const button = hit?.closest("button[data-testid^='constraint-']");
    return button ? (button.getAttribute("data-testid") ?? "") : (hit?.tagName.toLowerCase() ?? "nothing");
  }, [p.x, p.y] as const);

test("the symbols take the pointer only while the selecting tool is on; under another tool a click on a line under a symbol reaches the line", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  // Line A with a horizontal constraint: its symbol stands beside the line. Line B crosses exactly under the symbol's centre.
  await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -150, y: -40 } });
  const a = (await readSketch(page)).lines[0]!.id;
  await command(page, "sketch.constraint.add", { kind: "horizontal", refs: [a] });
  const horizontal = ofKind(await expectCount(page, "horizontal", 1), "horizontal")[0]!.id;
  const sym = symbol(page, horizontal);
  await expect(sym).toBeVisible();
  const box = (await sym.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const s0 = await readSketch(page);
  const [[au, av], [bu]] = lineEnds(s0, a);
  const mid = await at(page, (au + bu) / 2, av);
  const ppm = await pxPerMm(page);
  const u = (au + bu) / 2 + (centre.x - mid.x) / ppm;
  const v = av - (centre.y - mid.y) / ppm;
  await command(page, "sketch.line.add", { start: { x: u, y: v - 25 }, end: { x: u, y: v + 25 } });
  const b = (await readSketch(page)).lines.find((l) => l.id !== a)!.id;

  // Selecting: the symbol is on top and takes the pointer; a click selects its constraint.
  await expect(sym).toHaveAttribute("data-operable", "true");
  expect(await topAt(page, centre)).toBe(`constraint-${horizontal}`);
  await click(page, centre);
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([horizontal]);
  await page.keyboard.press("Escape");

  // Every other tool: the symbol stays visible, takes nothing (the element under the point is not a symbol), is out of the tab order and lights nothing.
  const tools: [string, () => Promise<void>][] = [
    ["line", () => chooseTool(page, "line")],
    ["dimension", () => chooseTool(page, "dimension")],
    ["trim", () => chooseTool(page, "trim")],
    ["offset", () => chooseTool(page, "offset")],
    ["tangent", () => chooseConstraint(page, "tangent")],
    ["coincident", () => chooseConstraint(page, "coincident")],
  ];
  for (const [id, choose] of tools) {
    await choose();
    await expect(sym, `the symbol stays visible under ${id}`).toBeVisible();
    await expect(sym).toHaveAttribute("data-operable", "false");
    await expect(sym).toHaveAttribute("tabindex", "-1");
    expect(await topAt(page, centre), `what lies at the symbol's place under ${id}`).not.toBe(`constraint-${horizontal}`);
    await page.mouse.move(centre.x, centre.y, { steps: 3 });
    await expect(sym).not.toHaveAttribute("data-lit", "true");
    await page.keyboard.press("Escape");
  }

  // The line tool: a click on line B under the symbol starts a line there (a swallowed click would start nothing and select the constraint instead).
  await chooseTool(page, "line");
  await click(page, centre);
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(true);
  expect((await sessionState(page)).selection).toEqual([]);
  const away = await at(page, u - 40, v + 10);
  await click(page, away);
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(3);
  const s = await readSketch(page);
  const created = s.lines.find((l) => l.id !== a && l.id !== b)!;
  const [startU, startV] = place(s, created.p1);
  expect(Math.hypot(startU - u, startV - v), "the new line starts where the click was, on line B under the symbol (mm)").toBeLessThan(0.3);
  // The line tool goes on with the next line from the end of this one; Esc ends that chain, a second Esc leaves the tool.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");

  // Back to selecting: the symbol takes the pointer again and a click selects it.
  await expect(sym).toHaveAttribute("data-operable", "true");
  await expect(sym).not.toHaveAttribute("tabindex", "-1");
  expect(await topAt(page, centre)).toBe(`constraint-${horizontal}`);
  await click(page, centre);
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([horizontal]);
  expect(app.errors).toEqual([]);
});

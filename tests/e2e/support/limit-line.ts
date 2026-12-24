// The text row under a value field ("min. … · max. … · Face 1 limits"): checks that it is never cut and that its room holds every line it can show.
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";

/** Every visible limit row of the open dialog: the pieces (also of the invisible reserved lines) lie inside the row, and none hides part of its text. */
export async function limitLinesFit(page: Page, dialog: string, at: string): Promise<void> {
  const faults = await page.getByTestId(`${dialog}-dialog`).evaluate((root) => {
    const out: string[] = [];
    let rows = 0;
    for (const line of root.querySelectorAll<HTMLElement>("[data-kind='limit'] [data-testid$='-line']")) {
      if (getComputedStyle(line).visibility === "hidden") continue;
      rows++;
      const room = line.parentElement!;
      const box = room.getBoundingClientRect();
      const copies = room.querySelectorAll<HTMLElement>("[data-limit-reserve]");
      if (copies.length === 0) out.push("no reserved lines");
      for (const one of [line, ...copies]) {
        for (const piece of one.querySelectorAll<HTMLElement>(":scope > span > *")) {
          const text = (piece.getAttribute("data-reserve") ?? piece.textContent ?? "").trim();
          const r = piece.getBoundingClientRect();
          if (r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5 || r.top < box.top - 0.5) out.push(`outside the row: ${text}`);
          if (piece.scrollWidth > piece.clientWidth + 1 && getComputedStyle(piece).overflow !== "visible") out.push(`cut: ${text}`);
        }
      }
    }
    if (rows === 0) out.push("no limit row");
    return out;
  });
  expect(faults, at).toEqual([]);
}

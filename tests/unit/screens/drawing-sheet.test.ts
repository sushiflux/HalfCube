// The sheet on the screen: where the paper lies on the table and how it is zoomed, the curves of a stroke as SVG, the address of an open drawing.
import { describe, expect, it } from "vitest";
import { sheetPath } from "../../../app/src/screens/main/drawing/sheet-paths.ts";
import { fitPlacement, MAX_ZOOM, panPlacement, zoomPlacement } from "../../../app/src/screens/main/drawing/sheet-view.ts";
import { parseUrlState } from "../../../app/src/screens/main/url-state.ts";

const table = { width: 1000, height: 700 };
const paper = { width: 420, height: 297 };

describe("the paper on the table", () => {
  it("fits whole and centred", () => {
    const fit = fitPlacement(table, paper);
    expect(paper.width * fit.k).toBeLessThanOrEqual(table.width);
    expect(paper.height * fit.k).toBeLessThanOrEqual(table.height);
    expect(fit.x + (paper.width * fit.k) / 2).toBeCloseTo(table.width / 2);
  });

  it("zooms about the pointer, snaps back to the whole sheet and stops at its limits", () => {
    const fit = fitPlacement(table, paper);
    const at = { x: 300, y: 200 };
    const larger = zoomPlacement(fit, 2, at, table, paper)!;
    // The point of the paper under the pointer stays there.
    expect((at.x - larger.x) / larger.k).toBeCloseTo((at.x - fit.x) / fit.k);
    expect((at.y - larger.y) / larger.k).toBeCloseTo((at.y - fit.y) / fit.k);
    expect(zoomPlacement(larger, 0.5, at, table, paper)).toBeNull();
    expect(zoomPlacement(fit, 1000, at, table, paper)!.k).toBeCloseTo(fit.k * MAX_ZOOM);
  });

  it("cannot be moved off the table", () => {
    const far = panPlacement(fitPlacement(table, paper), 1e6, -1e6, table, paper);
    expect(far.x).toBeLessThan(table.width);
    expect(far.y + paper.height * far.k).toBeGreaterThan(0);
  });
});

describe("the curves of a stroke", () => {
  it("become path data, joined where one goes on from the other, and a point becomes a dot", () => {
    const line = (x1: number, y1: number, x2: number, y2: number) => ({ kind: "line" as const, start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
    const path = sheetPath([line(0, 0, 10, 0), line(10, 0, 10, 5), { kind: "point", at: { x: 3, y: 3 } }]);
    expect(path.d).toMatch(/^M0 0L10 0L10 5/);
    expect(path.dots).toHaveLength(1);
  });
});

describe("the address of a drawing", () => {
  it("keeps the workspace and the open drawing", () => {
    expect(parseUrlState("?screen=main&workspace=drawing&drawing=z12")).toEqual({ screen: "main", workspace: "drawing", drawing: "z12" });
    expect(parseUrlState("?drawing=../x")).toEqual({});
  });
});

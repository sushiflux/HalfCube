// Where the rollback marker lies in the row (it takes no room of its own) and when the track pages on to keep it in view.
import { describe, expect, it } from "vitest";
import { MARKER_EDGE, markerCentre, scrollForMarker, type MarkerItem } from "../../../app/src/screens/main/timeline-marker-model.ts";

const GAP = 12;
/** Three steps of 40 px in a row with a gap of 12: positions 0, 1, 2 stand in front of them, 3 after the last. */
const row: MarkerItem[] = [
  { gapBefore: 0, first: 0, last: 1, inGroup: false, left: 8, right: 48 },
  { gapBefore: 1, first: 1, last: 2, inGroup: false, left: 60, right: 100 },
  { gapBefore: 2, first: 2, last: 3, inGroup: false, left: 112, right: 152 },
];

describe("markerCentre", () => {
  it("lies in the middle of the space between two steps", () => {
    expect(markerCentre(row, 1, GAP)).toBe(54);
    expect(markerCentre(row, 2, GAP)).toBe(106);
  });
  it("lies half a gap before the first step and half a gap after the last", () => {
    expect(markerCentre(row, 0, GAP)).toBe(2);
    expect(markerCentre(row, 3, GAP)).toBe(158);
  });
  it("does not depend on where the marker is: the items are never asked to move", () => {
    const before = JSON.stringify(row);
    for (let p = 0; p <= 3; p++) markerCentre(row, p, GAP);
    expect(JSON.stringify(row)).toBe(before);
  });
  it("lies on the line between two touching steps inside an unfolded group", () => {
    const grouped: MarkerItem[] = [
      { gapBefore: 0, first: 0, last: 1, inGroup: false, left: 8, right: 48 },
      { gapBefore: 1, first: 1, last: 2, inGroup: true, left: 80, right: 120 },
      { gapBefore: 2, first: 2, last: 3, inGroup: true, left: 120, right: 160 },
    ];
    expect(markerCentre(grouped, 2, GAP)).toBe(120);
  });
  it("lies behind a folded group's strip when the marker stands inside it", () => {
    const folded: MarkerItem[] = [
      { gapBefore: 0, first: 0, last: 1, inGroup: false, left: 8, right: 48 },
      { gapBefore: 1, first: 1, last: 4, inGroup: false, left: 60, right: 200 },
    ];
    expect(markerCentre(folded, 2, GAP)).toBe(206);
    expect(markerCentre(folded, 3, GAP)).toBe(206);
  });
  it("is nothing for an empty row", () => {
    expect(markerCentre([], 0, GAP)).toBeNull();
  });
});

describe("scrollForMarker", () => {
  it("leaves the track alone while the marker is in view", () => {
    expect(scrollForMarker(300, 0, 800, 5000)).toBeNull();
    expect(scrollForMarker(100 + MARKER_EDGE, 100, 800, 5000)).toBeNull();
  });
  it("pages on when the marker reaches the right edge, so it stands at the left edge then", () => {
    const next = scrollForMarker(800 - MARKER_EDGE + 1, 0, 800, 5000)!;
    expect(next).toBeGreaterThan(700);
    expect(800 - MARKER_EDGE + 1 - next).toBe(MARKER_EDGE);
  });
  it("pages back when the marker reaches the left edge", () => {
    const next = scrollForMarker(1000, 1000, 800, 5000)!;
    expect(next).toBeLessThan(1000 - 700);
    expect(1000 - next).toBe(800 - MARKER_EDGE);
  });
  it("stays within the content", () => {
    expect(scrollForMarker(4990, 0, 800, 5000)).toBe(4200);
    expect(scrollForMarker(5, 2000, 800, 5000)).toBe(0);
    expect(scrollForMarker(790, 0, 800, 600)).toBe(0);
  });
});

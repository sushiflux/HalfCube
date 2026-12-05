// Where the value fields of a rectangular pattern stand against the places of the pattern (screens/sketch/pattern-fields.ts): no field lies on a
// place (the user could not see or click it), and no two fields lie on each other, for every direction of the row.
import { describe, expect, it } from "vitest";
import { rectangularLiveFields } from "../../../app/src/screens/sketch/pattern-fields.ts";
import { liveDimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";

const PX_PER_MM = 3;
/** A field's half size, px, plus the room a click on a place's marker needs around it (the marker is hit within 12 px). */
const HALF_W = 56;
const HALF_H = 13;
const MARKER_PX = 12;

function layout(directionDeg: number, count1 = 4, count2 = 3, spacing = 22) {
  const base: [number, number] = [0, 0];
  const fields = rectangularLiveFields({ count1, count2, direction1Deg: directionDeg, spacing1Mm: spacing, spacing2Mm: spacing }, base, directionDeg);
  const labels = fields.map((f) => ({ id: f.id, at: liveDimensionGraphic(f.id, f.dim, 1 / PX_PER_MM, false).label }));
  const r = (directionDeg * Math.PI) / 180;
  const along: [number, number] = [Math.cos(r), Math.sin(r)];
  const across: [number, number] = [-along[1], along[0]];
  const places: [number, number][] = [];
  for (let j = 0; j < count2; j++) for (let i = 0; i < count1; i++) places.push([along[0] * spacing * i + across[0] * spacing * j, along[1] * spacing * i + across[1] * spacing * j]);
  return { labels, places };
}

describe("the fields of a rectangular pattern", () => {
  for (const direction of [0, 30, 45, 90, 135, 180, 225, 270, 315]) {
    it(`stand clear of every place and of each other, row at ${direction} degrees`, () => {
      const { labels, places } = layout(direction);
      for (const l of labels) {
        for (const p of places) {
          const dx = Math.abs(l.at[0] - p[0]) * PX_PER_MM;
          const dy = Math.abs(l.at[1] - p[1]) * PX_PER_MM;
          const covers = dx < HALF_W + MARKER_PX && dy < HALF_H + MARKER_PX;
          expect(covers, `${l.id} covers the place at ${p[0].toFixed(1)}, ${p[1].toFixed(1)}`).toBe(false);
        }
      }
      for (let a = 0; a < labels.length; a++) {
        for (let b = a + 1; b < labels.length; b++) {
          const dx = Math.abs(labels[a]!.at[0] - labels[b]!.at[0]) * PX_PER_MM;
          const dy = Math.abs(labels[a]!.at[1] - labels[b]!.at[1]) * PX_PER_MM;
          expect(dx < 2 * HALF_W && dy < 2 * HALF_H, `${labels[a]!.id} lies on ${labels[b]!.id}`).toBe(false);
        }
      }
    });
  }
});

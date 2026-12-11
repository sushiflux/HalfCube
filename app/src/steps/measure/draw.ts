// What the view draws for a state of the measure tool: the foot points and angle of two things, or the place of one (a corner, a centre). Pure:
// the numbers are the engine's, the texts the formatted ones, so the chip on the line says what the palette says.
import type { MeasureDrawInput } from "../../viewport/measure-view.ts";
import { angleText, lengthText, type MeasureFormat } from "./format.ts";
import type { MeasureState } from "./session.ts";

/** The pair and the places to draw; nothing while no answer for what is picked is shown. */
export function drawingOf(f: MeasureFormat, state: MeasureState): Pick<MeasureDrawInput, "pair" | "places"> {
  const result = state.result;
  if (result.kind !== "ready") return { places: [] };
  const answer = result.answer;
  const pair = answer.pair;
  if (state.subjects.length === 2 && pair?.distance !== undefined && pair.from && pair.to) {
    const angle = pair.angleAt && pair.angleDeg !== undefined ? { apex: pair.angleAt.apex, a: pair.angleAt.a, b: pair.angleAt.b, text: angleText(f, pair.angleDeg) } : undefined;
    return { pair: { from: pair.from, to: pair.to, text: lengthText(f, pair.distance), ...(angle ? { angle } : {}) }, places: [] };
  }
  if (state.subjects.length === 1) {
    const place = answer.a.point ?? answer.a.center;
    return { places: place ? [place] : [] };
  }
  return { places: [] };
}

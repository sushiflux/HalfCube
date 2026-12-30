// The stored sections of the engine (tests/fixtures/drawing/*-sections.json): they have the shape of the protocol, belong to the documents and bodies of the ordinary
// views, and hold what they say they show.
import { describe, expect, it } from "vitest";
import type { FlatCurve } from "../../../app/src/drawing/curves.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { SECTION_MODELS, sectionAnswer, sectionAnswers } from "../../fixtures/drawing/section-answers.ts";
import { commandProblems, engineMessageProblems } from "../engine/helpers/schema.ts";

/** The corners a border goes through, each once, for borders of straight lines and arcs. */
const corners = (border: readonly FlatCurve[]) =>
  new Set(border.flatMap((c) => ("start" in c ? [c.start, c.end] : [])).map((p) => `${Math.round(p.x * 100) / 100 + 0} ${Math.round(p.y * 100) / 100 + 0}`));

describe.each(SECTION_MODELS)("%s", (model) => {
  it("its sections have the shape of the protocol and belong to the shown bodies", () => {
    const views = drawingAnswers(model).requests.views;
    for (const s of sectionAnswers(model)) {
      expect([s.name, commandProblems({ id: 1, ...s.request }), engineMessageProblems({ ...s.answer.message, replyTo: 1 })]).toEqual([s.name, [], []]);
      expect([s.name, s.request.bodies, s.request.at]).toEqual([s.name, views.bodies, views.at]);
      expect([s.name, s.lines.trust, s.lines.leftOut]).toEqual([s.name, "exact", []]);
    }
  });

  it("every border closes: a corner is the end of an even number of its curves", () => {
    for (const s of sectionAnswers(model))
      for (const { border } of [...s.lines.areas, ...s.lines.covers]) {
        const ends = border.flatMap((c) => ("start" in c ? [c.start, c.end] : []));
        const open = ends.filter((p) => ends.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-3).length % 2 !== 0);
        expect([s.name, open]).toEqual([s.name, []]);
      }
  });

  it("no body that stays whole is hatched, and only such a body covers", () => {
    for (const s of sectionAnswers(model)) {
      const whole = new Set(s.request.whole ?? []);
      expect([s.name, s.lines.areas.filter((a) => whole.has(a.entry)), s.lines.covers.filter((a) => !whole.has(a.entry))]).toEqual([s.name, [], []]);
    }
  });
});

it("the corner of a cabinet is a valid document with answers in the shape of the protocol", () => {
  const { document, requests, answers } = drawingAnswers("cabinet-corner");
  expect(documentProblems(document)).toEqual([]);
  for (const request of Object.values(requests)) expect(commandProblems({ id: 1, ...request })).toEqual([]);
  for (const message of [answers.views.message, answers.anchors]) expect(engineMessageProblems({ ...message, replyTo: 1 })).toEqual([]);
});

it("the corner of a cabinet has a dowel that is left whole and one that is cut, and a cut that steps", () => {
  const along = sectionAnswer("cabinet-corner", "along a dowel").lines, cut = sectionAnswer("cabinet-corner", "everything cut").lines, stepped = sectionAnswer("cabinet-corner", "stepped").lines;
  expect([along.areas.map((a) => a.entry), along.covers.map((a) => a.entry)]).toEqual([[0, 1], [2]]);
  expect([cut.areas.map((a) => a.entry), cut.covers.map((a) => a.entry)]).toEqual([[0, 1, 2], []]);
  // The bottom in three pieces, one for each part of the cut, and no line between them.
  expect(stepped.areas.map((a) => a.entry)).toEqual([0, 1, 1, 1]);
  expect(stepped.areas.map((a) => corners(a.border))).toContainEqual(new Set(["60 0", "130 0", "130 19", "60 19"]));
  expect(stepped.lines.filter((l) => l.class === "cut" && l.curve.kind === "line" && l.curve.start.x === 60 && l.curve.end.x === 60)).toEqual([]);
});

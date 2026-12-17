// A damaged or hostile file can break the document's rules a million times: the check stops after MAX_DOCUMENT_PROBLEMS, so it answers at once. And the
// shortcut for the kinds of a step (a step is checked only against its own kind) changes no message.
import { expect, it } from "vitest";
import { documentProblems, MAX_DOCUMENT_PROBLEMS } from "../../../app/src/document/validate.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

it("lists at most MAX_DOCUMENT_PROBLEMS violations, the first ones, whatever the number", () => {
  const doc = { ...document(rectangle(3)), timeline: Array.from({ length: 300_000 }, () => ({})) };
  const problems = documentProblems(doc);
  expect(problems).toHaveLength(MAX_DOCUMENT_PROBLEMS);
  expect(problems[0]).toContain("document.timeline[0]");
});

it("a value far beyond the model's size in every step is listed at most as often", () => {
  const base = document(rectangle(3));
  const step = { id: "f9", type: "extrude", name: "E", component: "root", distance: { value: 1e12, unit: "mm" } };
  const problems = documentProblems({ ...base, timeline: Array.from({ length: 5000 }, () => step) });
  expect(problems.length).toBeGreaterThan(0);
  expect(problems.length).toBeLessThanOrEqual(MAX_DOCUMENT_PROBLEMS);
});

it("a step of a known kind is told what is wrong with that kind, one of an unknown kind what kinds there are", () => {
  const base = document(rectangle(3));
  const sketch = base.timeline[0]!;
  expect(documentProblems({ ...base, timeline: [{ ...sketch, name: 5 }] })).toEqual([expect.stringContaining("document.timeline[0].name")]);
  expect(documentProblems({ ...base, timeline: [{ ...sketch, type: "bogus" }] })[0]).toContain("document.timeline[0]");
});

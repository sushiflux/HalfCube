// One id, one thing: the ids of components, occurrences, joints, animations and their moves, lamps, light groups, drawings with their sheets, views, dimensions, numbers, notes, centre lines, shapes, pictures, symbols, hole tables, revision marks, rows of changes and parts, bodies, steps, materials and appearances are used once in the whole document, whatever they name. The engine refuses a
// document that uses one twice (it counts the elements of sketches in the same set), so the app says it at the same place and in the same words instead of leaving it
// to the first rebuild. The elements of a sketch are not checked here: they are numbered by the sketch editor, and hand-made sketches (tests, scripts) often
// number each sketch from 1, which only the engine's own check at the first rebuild turns down. Pure, tolerant of what the schema allows; for a document that matches it.
import type { HalfCubeDocument } from "./types.ts";

/** What an id belongs to; materials and appearances are checked against each other by materialsProblems already, so a collision of those two is reported there. */
type IdOwner = "component" | "occurrence" | "joint" | "animation" | "move" | "body" | "step" | "group" | "lamp" | "lightGroup" | "drawing" | "sheet" | "view" | "dimension" | "balloon" | "callout" | "centre" | "shape" | "picture" | "symbol" | "holeTable" | "revisionMark" | "sheetSketch" | "revision" | "part" | "material" | "appearance";

/** A collision of two ids as a line for the list of problems. */
export const idCollisionText = (path: string, id: string, first: string): string => `${path} uses the id "${id}", which is already used elsewhere in the document (${first}).`;

/**
 * The places that use an id a second time. The first place to use an id is the one that is named as the other holder (the order of the engine's check: components,
 * occurrences, joints, animations with their moves, drawings with what is on them, appearances, materials, bodies, steps); the collision of a material with an appearance is left to materialsProblems.
 */
export function idProblems(doc: HalfCubeDocument): string[] {
  const out: string[] = [];
  const seen = new Map<string, { path: string; owner: IdOwner }>();
  const claim = (id: string, path: string, owner: IdOwner): void => {
    if (id === "") {
      out.push(`${path} has an empty id.`);
      return;
    }
    const first = seen.get(id);
    if (first === undefined) {
      seen.set(id, { path, owner });
      return;
    }
    const listed = (kind: IdOwner): boolean => kind === "material" || kind === "appearance";
    if (!(listed(first.owner) && listed(owner))) out.push(idCollisionText(path, id, first.path));
  };
  doc.components.forEach((c, i) => claim(c.id, `document.components[${i}]`, "component"));
  (doc.occurrences ?? []).forEach((o, i) => claim(o.id, `document.occurrences[${i}]`, "occurrence"));
  (doc.joints ?? []).forEach((j, i) => claim(j.id, `document.joints[${i}]`, "joint"));
  (doc.animations ?? []).forEach((a, i) => {
    claim(a.id, `document.animations[${i}]`, "animation");
    a.moves.forEach((m, k) => claim(m.id, `document.animations[${i}].moves[${k}]`, "move"));
  });
  (doc.drawings ?? []).forEach((d, i) => {
    const path = `document.drawings[${i}]`;
    claim(d.id, path, "drawing");
    d.sheets.forEach((s, k) => {
      const at = `${path}.sheets[${k}]`;
      claim(s.id, at, "sheet");
      s.views.forEach((v, n) => claim(v.id, `${at}.views[${n}]`, "view"));
      s.dimensions.forEach((x, n) => claim(x.id, `${at}.dimensions[${n}]`, "dimension"));
      (s.balloons ?? []).forEach((b, n) => claim(b.id, `${at}.balloons[${n}]`, "balloon"));
      (s.callouts ?? []).forEach((c, n) => claim(c.id, `${at}.callouts[${n}]`, "callout"));
      (s.centres ?? []).forEach((c, n) => claim(c.id, `${at}.centres[${n}]`, "centre"));
      (s.shapes ?? []).forEach((x, n) => claim(x.id, `${at}.shapes[${n}]`, "shape"));
      (s.pictures ?? []).forEach((p, n) => claim(p.id, `${at}.pictures[${n}]`, "picture"));
      (s.symbols ?? []).forEach((x, n) => claim(x.id, `${at}.symbols[${n}]`, "symbol"));
      (s.holeTables ?? []).forEach((t, n) => claim(t.id, `${at}.holeTables[${n}]`, "holeTable"));
      (s.revisionMarks ?? []).forEach((m, n) => claim(m.id, `${at}.revisionMarks[${n}]`, "revisionMark"));
      // What is in the sketch is numbered in the sketch alone: nothing outside of it names a part of it.
      (s.sketches ?? []).forEach((x, n) => claim(x.id, `${at}.sketches[${n}]`, "sheetSketch"));
    });
    (d.parts ?? []).forEach((p, k) => claim(p.id, `${path}.parts[${k}]`, "part"));
    (d.revisions ?? []).forEach((r, k) => {
      if (r.id !== undefined) claim(r.id, `${path}.revisions[${k}]`, "revision");
    });
  });
  (doc.appearances ?? []).forEach((a, i) => claim(a.id, `document.appearances[${i}]`, "appearance"));
  (doc.materials ?? []).forEach((m, i) => claim(m.id, `document.materials[${i}]`, "material"));
  doc.components.forEach((c, ci) => c.bodies.forEach((b, bi) => claim(b.id, `document.components[${ci}].bodies[${bi}]`, "body")));
  doc.timeline.forEach((step, i) => claim(step.id, `document.timeline[${i}]`, "step"));
  (doc.stepGroups ?? []).forEach((g, i) => claim(g.id, `document.stepGroups[${i}]`, "group"));
  (doc.lamps ?? []).forEach((l, i) => claim(l.id, `document.lamps[${i}]`, "lamp"));
  (doc.lightGroups ?? []).forEach((g, i) => claim(g.id, `document.lightGroups[${i}]`, "lightGroup"));
  return out;
}

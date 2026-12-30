// A document with a linked part, put together the way the program does it: a project file is inserted as one component, gets a space of its own and a link. The part has
// one of everything that can belong to a part, and the document around it has things of its own to show that those stay free.
import { sha256 } from "./digest.ts";
import { withAnimations } from "../../../app/src/document/animations.ts";
import { withCurrentFormat, createEmptyDocument } from "../../../app/src/document/create.ts";
import { linksOf, partMark, withLinks } from "../../../app/src/document/links.ts";
import { giveOwnSpace } from "../../../app/src/document/occurrences.ts";
import type { Feature, FileLink, HalfCubeDocument, Joint, Parameter, Quantity } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { document as boxDocument, mmQ, rectangle } from "../engine/cases.ts";

const parameter = (id: string, name: string, value: number, expression: string): Parameter => ({ id, name, value: mmQ(value), expression });
const formula = (value: number, expression: string): Quantity => ({ ...mmQ(value), expression });
const box = (id: string, body: string, component: string, x: number): Feature =>
  ({ id, type: "box", name: `Quader ${id}`, component, plane: { kind: "originPlane", plane: "xy" }, center: { x, y: 0 }, width: mmQ(10), depth: mmQ(20), height: mmQ(5), operation: "newBody", body });
const top = (body: string, step: string) => ({ kind: "bodyFace", face: { body, face: `${step}:end` } }) as const;
const joint = (id: string, name: string, a: Joint["a"], b: Joint["b"]): Joint => ({ id, name, in: "root", kind: "slider", a, b, moves: "b", values: [5] });

/**
 * The project file "Bein": the sketch f1 with the length d1 = Breite, the extrusion f2 (body b1, height Hoehe), the plane f11, the component h3 "Innen" with the box f12 (b2) in
 * a space of its own at i5, and the box f13 (b3) beside it; the slider j6 between b3 and Innen, the parameters q7 Breite and q8 Hoehe = Breite / 2 and q9 Rest that nothing uses, the material x9 with
 * the appearance y9, the group g10 of the first two steps and the set w10.
 */
export function partFile(): HalfCubeDocument {
  const base = boxDocument(rectangle(3));
  const [sketch, extrude] = base.timeline as [Extract<Feature, { type: "sketch" }>, Extract<Feature, { type: "extrude" }>];
  return projectToInsert(
    withCurrentFormat({
      ...base,
      documentId: "doc-bein",
      parameters: [parameter("q7", "Breite", 60, "60 mm"), parameter("q8", "Hoehe", 30, "Breite / 2"), parameter("q9", "Rest", 3, "3 mm")],
      components: [
        { id: "root", name: "Bein", bodies: [{ ...base.components[0]!.bodies[0]!, material: "x9", faceAppearances: [{ face: "f2:end", appearance: "y9" }] }, { id: "b3", name: "Klotz", createdBy: "f13", visible: true }] },
        { id: "h3", name: "Innen", bodies: [{ id: "b2", name: "Stift", createdBy: "f12", visible: true }] },
      ],
      occurrences: [{ id: "i5", component: "h3", in: "root" }],
      timeline: [
        { ...sketch, sketch: { ...sketch.sketch, constraints: sketch.sketch.constraints.map((c) => (c.id === "d1" ? { ...c, value: formula(60, "Breite") } : c)) } },
        { ...extrude, distance: formula(30, "Hoehe") },
        { id: "f11", type: "constructionPlane", name: "Ebene", component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mmQ(5) } },
        box("f12", "b2", "h3", 0),
        box("f13", "b3", "root", 90),
      ],
      joints: [joint("j6", "Schiene", { path: [], ref: top("b3", "f13") }, { path: ["i5"], ref: top("b2", "f12") })],
      stepGroups: [{ id: "g10", name: "Grundform", steps: ["f1", "f2"] }],
      materials: [{ id: "x9", name: "Eiche", density: 0.7, source: "custom", appearance: "y9" }],
      appearances: [{ id: "y9", name: "Holz", baseColor: "#8A5A2B", metalness: 0, roughness: 0.6, source: "custom" }],
      selectionSets: [{ id: "w10", name: "Oben", members: [{ kind: "face", body: "b1", face: "f2:end" }] }],
    }),
  );
}

/** The same file with the lamp z14 on Innen in the light group z15. */
export const litPartFile = (): HalfCubeDocument =>
  withCurrentFormat({
    ...partFile(),
    lamps: [{ id: "z14", name: "Licht", kind: "bulb", in: "h3", color: "#ffffff", strength: 5, size: 2, seat: { path: [], body: "b2", face: "f12:top", at: { x: 0, y: 0, z: 5 }, normal: { x: 0, y: 0, z: 1 }, middle: { x: 0, y: 0, z: 5 } } }],
    lightGroups: [{ id: "z15", name: "Lichter", members: [{ kind: "lamp", lamp: "z14" }] }],
  });

/**
 * The file with joints of its own that name nothing of the part on one side: j21 holds Innen on the plane xz of the origin instead of j6, and j22 stood on a face of a
 * body that is gone ("Bezug fehlt"). Both mean the space of the file, so they have to stay in the part when it is linked.
 */
export function partFileWithOriginJoint(): HalfCubeDocument {
  const file = partFile();
  const inner: Joint["b"] = { path: ["i5"], ref: { kind: "bodyFace", face: { body: "b2", face: "f12:top" } } };
  return {
    ...file,
    joints: [joint("j21", "Am Ursprung", { path: [], ref: { kind: "originPlane", plane: "xz" } }, inner), joint("j22", "Lose", { path: [], ref: top("b77", "f77") }, inner)],
  };
}

/**
 * The document around it: the component h1 "Platte" with the box f2 (b2) at i3, the boxes f4 (b4, with the material x7) and f8 (b8) of the document itself, the parameter q5 "Abstand", the appearance
 * y7, and an empty component h6 "Baugruppe".
 */
export function hostDocument(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Tisch", documentId: "doc-tisch" });
  return projectToInsert(
    withCurrentFormat({
      ...base,
      nextId: 40,
      parameters: [parameter("q5", "Abstand", 12, "12 mm")],
      components: [
        { ...base.components[0]!, bodies: [{ id: "b4", name: "Boden", createdBy: "f4", visible: true, material: "x7" }, { id: "b8", name: "Leiste", createdBy: "f8", visible: true }] },
        { id: "h1", name: "Platte", bodies: [{ id: "b2", name: "Brett", createdBy: "f2", visible: true }] },
        { id: "h6", name: "Baugruppe", bodies: [] },
      ],
      occurrences: [{ id: "i3", component: "h1", in: "root" }],
      timeline: [box("f2", "b2", "h1", 0), box("f4", "b4", "root", 200), box("f8", "b8", "root", 230)],
      materials: [{ id: "x7", name: "Stahl", density: 7.85, source: "custom" }],
      appearances: [{ id: "y7", name: "Rot", baseColor: "#C03020", metalness: 0, roughness: 0.5, source: "custom" }],
    }),
  );
}

export interface Linked {
  doc: HalfCubeDocument;
  /** The component of the part. */
  part: string;
  /** Its two places. */
  places: [string, string];
  /** The id a thing of the file has in the document: id("f2"). */
  id: (inFile: string) => string;
}

/** `file` put into `doc` as a linked part "Bein" with one place. */
export function linkInto(doc: HalfCubeDocument, file: HalfCubeDocument, name = "Bein"): { doc: HalfCubeDocument; component: string; place: string } {
  const plan = planInsertProject(doc, file, { name, parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  const place = `i${plan.doc.nextId}`;
  const own = giveOwnSpace({ ...plan.doc, nextId: plan.doc.nextId + 1 }, plan.component, place);
  if (!own.ok) throw new Error(JSON.stringify(own));
  // The joints of the file mean its own space, which is the one the part has now, so they stay as they came.
  const joints = plan.doc.joints === undefined ? {} : { joints: plan.doc.joints };
  const link: FileLink = { component: plan.component, document: file.documentId, digest: sha256(file.documentId), file: `${name}.hcube`, counter: file.nextId };
  return { doc: withLinks({ ...own.doc, ...joints }, [link, ...linksOf(own.doc)]), component: plan.component, place };
}

/**
 * The host with the file as a linked part at two places, a joint j900 of the document that holds it on the plate, and the animation z910 with a move of that joint.
 */
export function linkedDocument(file: HalfCubeDocument = partFile(), host: HalfCubeDocument = hostDocument()): Linked {
  const put = linkInto(host, file);
  const mark = partMark(put.component)!;
  const id = (inFile: string): string => `${inFile[0]}${mark}${inFile.slice(1)}`;
  const second = `i${put.doc.nextId}`;
  const more: HalfCubeDocument = {
    ...put.doc,
    nextId: 1000,
    occurrences: [...put.doc.occurrences!, { id: second, component: put.component, in: "root", place: { move: { x: 300, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }],
    joints: [...(put.doc.joints ?? []), joint("j900", "Halter", { path: ["i3"], ref: top("b2", "f2") }, { path: [put.place], ref: top(id("b1"), id("f2")) })],
  };
  const doc = withAnimations(more, [{ id: "z910", name: "Aufbau", moves: [{ id: "z911", kind: "joint", joint: "j900", index: 0, unit: "mm", to: 40, start: 0, duration: 1000 }] }]);
  const problems = documentProblems(doc);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { doc, part: put.component, places: [put.place, second], id };
}

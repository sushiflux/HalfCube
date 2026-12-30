// Every command of the program with parameters that aim at a linked part (linked-document.ts): what linked-part.test.ts runs once as the user does, and once with the
// question before the command left out, so that only the lock of the document store stands between the command and the part. A command that is missing here fails the test.
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { projectToInsert } from "../../../app/src/files/insert-project.ts";
import { KIND_SAMPLES, sampleStep } from "../kinds/samples.ts";
import { linkedDocument, litPartFile, partFile, type Linked } from "./linked-document.ts";

/**
 * - "locked": it would change the part, so it is refused, and the reason is the part.
 * - "free": it may run on the part. What it changes belongs to the document.
 * - "own": it takes nothing of a part (the text says what it is about), so there is nothing to refuse.
 */
export type Outcome = "locked" | "free" | "own";

export interface CommandCase {
  command: string;
  outcome: Outcome;
  /** What this case does, where one command has several. */
  about?: string;
  /** The parameters; none for a command that is not run here. */
  params?: (l: Linked) => object;
  /** The document it runs on; the one of linked-document.ts without it. */
  document?: () => Linked;
  /** A command that has to run before: one that opens a sketch, or makes what this one is about. */
  first?: readonly [string, object];
  /** Needs an engine with geometry or a part of the window: only the question before is tested. */
  askOnly?: true;
  /** Something else says no before the document store is asked, when the question before is left out: a rule that holds for every part with a space of its own, for example. */
  earlier?: true;
}

const face = (l: Linked) => ({ body: l.id("b1"), face: l.id("f2") + ":end" });
const side = (l: Linked) => ({ body: l.id("b1"), face: `${l.id("f2")}:side:${l.id("l1")}` });
const edge = (l: Linked) => ({ body: l.id("b1"), edge: `${l.id("f2")}:end:${l.id("l1")}` });
const region = (l: Linked) => ({ sketch: l.id("f1"), region: ["l1", "l2", "l3", "l4"].map(l.id).join(",") });
const plane = { kind: "originPlane", plane: "xy" };
const corner = (l: Linked) => ({ body: l.id("b1"), vertex: `${l.id("f2")}:end:${l.id("p1")}` });

const locked = (command: string, params: CommandCase["params"], more: Partial<CommandCase> = {}): CommandCase => ({ command, outcome: "locked", params: params!, ...more });
const free = (command: string, params: CommandCase["params"], more: Partial<CommandCase> = {}): CommandCase => ({ command, outcome: "free", params: params!, ...more });
const own = (about: string, ...commands: string[]): CommandCase[] => commands.map((command) => ({ command, outcome: "own", about }));

/** The part is the sample document of a step kind, and what is edited is its step of that kind. */
type Kind = keyof typeof KIND_SAMPLES;
const sample = (kind: Kind) => (): Linked => linkedDocument(projectToInsert(withCurrentFormat({ ...KIND_SAMPLES[kind](), documentId: "doc-bein" })));
/** The part with a lamp and a light group. */
const lit = (): Linked => linkedDocument(litPartFile());
const edit = (kind: Kind, change: object): CommandCase => locked(`${kind}.edit`, (l) => ({ feature: l.id(sampleStep(kind).id), ...change }), { document: sample(kind) });

const EDITS: CommandCase[] = [
  edit("extrude", { distance: "17 mm" }),
  edit("revolve", { angle: "45°" }),
  edit("sweep", { twist: "10°" }),
  edit("loft", { ruled: true }),
  edit("rib", { thickness: "3 mm" }),
  edit("web", { thickness: "3 mm" }),
  edit("emboss", { depth: "2 mm" }),
  edit("hole", { diameter: "6 mm" }),
  edit("thread", { full: false, length: "4 mm" }),
  edit("box", { width: "17 mm" }),
  edit("cylinder", { height: "17 mm" }),
  edit("sphere", { diameter: "17 mm" }),
  edit("torus", { minorDiameter: "7 mm" }),
  edit("coil", { height: "40 mm" }),
  edit("pipe", { sectionSize: "5 mm" }),
  edit("pattern", { count1: "4" }),
  edit("mirror", { plane: { kind: "originPlane", plane: "xz" } }),
  edit("meshImport", { x: "5 mm" }),
  edit("thicken", { thickness: "2 mm" }),
  edit("constructionPlane", { distance: "8 mm" }),
  edit("coordinateSystem", { flipX: true }),
  edit("shell", { thickness: "2 mm" }),
  edit("draft", { angle: "7°" }),
  edit("scale", { factor: 3 }),
  edit("combine", { operation: "cut" }),
  edit("offsetFace", { distance: "3 mm" }),
  edit("replaceFace", { target: { kind: "originPlane", plane: "xz" } }),
  edit("splitBody", { extendTool: true }),
  edit("move", { x: "20 mm" }),
  edit("align", { flip: true }),
  locked("fillet.edit", (l) => ({ feature: l.id("f10"), sets: [{ edges: [edge(l)], radius: "2 mm" }] }), { document: sample("fillet") }),
  locked("chamfer.edit", (l) => ({ feature: l.id("f10"), sets: [{ edges: [edge(l)], kind: "equal", distance: "2 mm" }] }), { document: sample("chamfer") }),
  locked("constructionAxis.edit", (l) => ({ feature: l.id("f10"), edge: { ...edge(l), edge: `${l.id("f2")}:end:${l.id("l2")}` } }), { document: sample("constructionAxis") }),
  locked("constructionPoint.edit", (l) => ({ feature: l.id("f10"), vertex: { body: l.id("b1"), vertex: `${l.id("f2")}:end:${l.id("p2")}` } }), { document: sample("constructionPoint") }),
  locked("curve3d.edit", (l) => ({ feature: l.id("f10"), second: { kind: "originPlane", plane: "yz" } }), { document: sample("curve3d") }),
  locked("splitFace.edit", (l) => ({ feature: l.id("f10"), tool: { kind: "plane", plane: { kind: "originPlane", plane: "yz" } } }), { document: sample("splitFace") }),
  locked("splitSilhouette.edit", (l) => ({ feature: l.id("f10"), direction: { kind: "originPlane", plane: "xz" } }), { document: sample("splitSilhouette") }),
  locked("remove.edit", (l) => ({ feature: l.id("f10"), bodies: ["b4"] }), { document: sample("remove"), earlier: true }),
];

// A step that works on the part is a step in it or one that changes it. No step outside can reach into it either: the part has a space of its own.
const MADE: CommandCase[] = ([
  locked("extrude.create", (l) => ({ ...region(l), distance: "5 mm", operation: "newBody" })),
  locked("extrude.create", (l) => ({ face: face(l), distance: "5 mm", operation: "join" }), { about: "from a face" }),
  locked("revolve.create", (l) => ({ profiles: [region(l)], axis: { kind: "originAxis", axis: "y" }, operation: "newBody" })),
  locked("sweep.create", (l) => ({ profiles: [region(l)], path: [{ kind: "bodyEdge", edge: edge(l) }], operation: "newBody" })),
  locked("loft.create", (l) => ({ sections: [{ profile: region(l) }, { point: { kind: "originPoint" } }], operation: "newBody" })),
  locked("rib.create", (l) => ({ edges: [edge(l)], body: l.id("b1"), thickness: "2 mm" })),
  locked("web.create", (l) => ({ edges: [edge(l)], body: l.id("b1"), thickness: "2 mm" })),
  locked("emboss.create", (l) => ({ profiles: [region(l)], faces: [face(l)], depth: "1 mm" })),
  locked("hole.create", (l) => ({ points: [{ sketch: l.id("f1"), point: l.id("p1") }], body: l.id("b1"), diameter: "5 mm", throughAll: true })),
  locked("thread.create", (l) => ({ body: l.id("b1"), face: `${l.id("f2")}:end`, size: "M6", internal: false })),
  locked("box.create", (l) => ({ plane: "xy", width: "5 mm", depth: "5 mm", height: "50 mm", operation: "cut", targets: [l.id("b1")] })),
  locked("cylinder.create", (l) => ({ plane: "xy", diameter: "5 mm", height: "50 mm", operation: "cut", targets: [l.id("b1")] })),
  locked("sphere.create", (l) => ({ plane: "xy", diameter: "5 mm", operation: "cut", targets: [l.id("b1")] })),
  locked("torus.create", (l) => ({ plane: "xy", majorDiameter: "30 mm", minorDiameter: "5 mm", operation: "cut", targets: [l.id("b1")] })),
  locked("coil.create", (l) => ({ plane: "xy", diameter: "20 mm", height: "30 mm", revolutions: 4, operation: "cut", targets: [l.id("b1")] })),
  locked("pipe.create", (l) => ({ path: [{ kind: "bodyEdge", edge: edge(l) }], sectionSize: "4 mm", operation: "newBody" })),
  locked("pattern.create", (l) => ({ source: "bodies", objects: [l.id("b1")], direction1: { kind: "originAxis", axis: "x" }, count1: 3, spacing1: "80 mm" })),
  locked("mirror.create", (l) => ({ source: "bodies", objects: [l.id("b1")], plane: { kind: "originPlane", plane: "yz" } })),
  locked("thicken.create", (l) => ({ faces: [face(l)], thickness: "1 mm", operation: "newBody" })),
  locked("constructionPlane.create", (l) => ({ kind: "offset", plane: { kind: "bodyFace", face: face(l) }, distance: "5 mm" })),
  locked("constructionAxis.create", (l) => ({ edge: edge(l) })),
  locked("constructionPoint.create", (l) => ({ vertex: corner(l) })),
  locked("coordinateSystem.create", (l) => ({ kind: "axes", origin: { kind: "bodyVertex", vertex: corner(l) }, xAxis: { kind: "originAxis", axis: "x" }, second: "z", secondAxis: { kind: "originAxis", axis: "z" } })),
  locked("curve3d.create", (l) => ({ kind: "intersection", first: { kind: "bodyFace", face: face(l) }, second: { kind: "originPlane", plane: "xz" } })),
  locked("fillet.create", (l) => ({ sets: [{ edges: [edge(l)], radius: "1 mm" }] })),
  locked("chamfer.create", (l) => ({ sets: [{ edges: [edge(l)], kind: "equal", distance: "1 mm" }] })),
  locked("shell.create", (l) => ({ body: l.id("b1"), openFaces: [face(l)], thickness: "1 mm" })),
  locked("draft.create", (l) => ({ faces: [side(l)], neutral: plane, pull: plane, angle: "5°" })),
  locked("scale.create", (l) => ({ bodies: [l.id("b1")], point: { kind: "originPoint" }, factor: 2 })),
  locked("combine.create", (l) => ({ target: "b4", tools: [l.id("b1")] })),
  locked("offsetFace.create", (l) => ({ faces: [face(l)], distance: "2 mm" })),
  locked("replaceFace.create", (l) => ({ faces: [face(l)], target: plane })),
  locked("splitFace.create", (l) => ({ faces: [face(l)], tool: { kind: "plane", plane: { kind: "originPlane", plane: "xz" } } })),
  locked("splitBody.create", (l) => ({ body: l.id("b1"), tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "xz" } }] })),
  locked("splitSilhouette.create", (l) => ({ faces: [side(l)], direction: plane })),
  locked("move.create", (l) => ({ objects: [l.id("b1")], kind: "translate", x: "10 mm" })),
  locked("align.create", (l) => ({ objects: [l.id("b1")], from: plane, to: { kind: "originPlane", plane: "xz" } })),
  locked("remove.create", (l) => ({ bodies: [l.id("b1")] })),
] as CommandCase[]).map((c) => (["pattern.create", "mirror.create"].includes(c.command) ? c : { ...c, earlier: true as const }));

const SKETCH: CommandCase[] = [
  locked("sketch.create", (l) => ({ face: face(l) }), { earlier: true }),
  locked("sketch.edit", (l) => ({ sketch: l.id("f1") }), { earlier: true }),
  locked("sketch.setPlane", (l) => ({ sketch: l.id("f1"), plane: "xz" })),
  locked("sketch.project", (l) => ({ sources: [{ body: l.id("b1"), edge: edge(l).edge }] }), { first: ["sketch.create", { plane: "xy" }], askOnly: true }),
  locked("sketch.intersect", (l) => ({ sources: [{ body: l.id("b1"), face: face(l).face }] }), { first: ["sketch.create", { plane: "xy" }], askOnly: true }),
  free("sketch.setVisible", (l) => ({ sketch: l.id("f1"), visible: false })),
  // The commands inside a sketch work on the one that is open, and the sketch of a part cannot be opened (sketch.edit above).
  ...own(
    "works in the open sketch",
    ...["arc", "centerline", "circle", "circle2p", "circle3p", "circleTan", "conic", "constraint", "dimension", "ellipse", "line", "lineMidpoint", "point", "polygon", "rectangle", "rectangle3p", "rectangleCenter", "slot", "spline", "text"].map((x) => `sketch.${x}.add`),
    ...["blend", "break", "chamfer", "copy", "extend", "fillet", "move", "offset", "patternEdit", "scale", "splineClose", "trim"].map((x) => `sketch.${x}.modify`),
    ...["autoConstrain", "curveCuts", "dimension.set", "element.linetype", "finish", "projection.remove", "projection.unlink", "remove"].map((x) => `sketch.${x}`),
  ),
];

const PARTS: CommandCase[] = [
  // The part as a whole belongs to the document.
  free("component.rename", (l) => ({ component: l.part, name: "Vorderbein" })),
  free("component.setColor", (l) => ({ component: l.part, color: 5 })),
  free("component.setVisible", (l) => ({ components: [l.part, l.id("h3")], visible: false })),
  free("component.delete", (l) => ({ component: l.part })),
  free("occurrence.insert", (l) => ({ component: l.part, in: "root", move: { x: 0, y: 200, z: 0 } })),
  free("occurrence.insert", (l) => ({ component: l.part, in: "h6", move: { x: 0, y: 200, z: 0 } }), { about: "in an assembly" }),
  free("occurrence.copy", (l) => ({ component: l.part, from: l.places[0] })),
  free("occurrence.makeIndependent", (l) => ({ occurrence: l.places[0] })),
  free("occurrence.move", (l) => ({ occurrence: l.places[1], move: { x: 0, y: 50, z: 0 } })),
  free("occurrence.place", (l) => ({ parts: [{ occurrence: l.places[1], move: { x: 0, y: 50, z: 0 } }] })),
  free("occurrence.rename", (l) => ({ occurrence: l.places[0], name: "Vorn links" })),
  free("occurrence.setFixed", (l) => ({ occurrence: l.places[0], fixed: true })),
  free("occurrence.setVisible", (l) => ({ occurrences: [l.places[0], l.id("i5")], visible: false })),
  free("occurrence.delete", (l) => ({ occurrence: l.places[1] })),
  // Its content does not, and it stays the part of its file.
  locked("component.rename", (l) => ({ component: l.id("h3"), name: "Anders" }), { about: "inside" }),
  locked("component.setColor", (l) => ({ component: l.id("h3"), color: 5 }), { about: "inside" }),
  locked("component.delete", (l) => ({ component: l.id("h3") }), { about: "inside" }),
  locked("component.setParent", (l) => ({ component: "h6", parent: l.part }), { about: "into the part" }),
  locked("component.create", (l) => ({ name: "Neu", parent: l.part })),
  locked("component.create", (l) => ({ name: "Neu", bodies: [l.id("b1")] }), { about: "with its bodies" }),
  locked("component.activate", (l) => ({ component: l.part }), { earlier: true }),
  locked("component.moveBodies", (l) => ({ bodies: [l.id("b3")], component: "h6" })),
  locked("component.moveBodies", (l) => ({ bodies: ["b4"], component: l.part }), { about: "into the part" }),
  locked("component.dissolve", (l) => ({ component: l.part }), { earlier: true }),
  locked("component.fromGroup", (l) => ({ group: l.id("g10") })),
  locked("occurrence.insert", (l) => ({ component: "h1", in: l.part, move: { x: 0, y: 0, z: 0 } }), { about: "into the part" }),
  locked("occurrence.insert", (l) => ({ component: l.id("h3"), in: "root", move: { x: 0, y: 0, z: 0 } }), { about: "a component of the part" }),
  locked("occurrence.copy", (l) => ({ component: l.id("h3"), from: l.id("i5") }), { about: "inside", earlier: true }),
  locked("occurrence.makeIndependent", (l) => ({ occurrence: l.id("i5") }), { about: "inside", earlier: true }),
  locked("occurrence.move", (l) => ({ occurrence: l.id("i5"), move: { x: 1, y: 0, z: 0 } }), { about: "inside" }),
  locked("occurrence.place", (l) => ({ parts: [{ occurrence: l.id("i5"), move: { x: 1, y: 0, z: 0 } }] }), { about: "inside" }),
  locked("occurrence.rename", (l) => ({ occurrence: l.id("i5"), name: "Anders" }), { about: "inside" }),
  locked("occurrence.setFixed", (l) => ({ occurrence: l.id("i5"), fixed: true }), { about: "inside" }),
  locked("occurrence.delete", (l) => ({ occurrence: l.id("i5") }), { about: "inside", earlier: true }),
  locked("occurrence.putBack", (l) => ({ component: l.part }), { document: once }),
  locked("occurrence.together", (l) => ({ component: l.part }), { earlier: true }),
];

const BODIES: CommandCase[] = [
  free("body.setVisible", (l) => ({ bodies: [l.id("b1")], visible: false })),
  free("body.setTransparency", (l) => ({ bodies: [l.id("b1")], value: 50 })),
  free("construction.setVisible", (l) => ({ steps: [l.id("f11")], visible: false })),
  locked("body.rename", (l) => ({ body: l.id("b1"), name: "Anders" })),
  locked("body.delete", (l) => ({ bodies: [l.id("b1")] })),
  locked("body.setMaterial", (l) => ({ bodies: [l.id("b1")], material: "x7" })),
  locked("body.setMaterial", (l) => ({ components: [l.part], material: "x7" }), { about: "for the whole part" }),
  locked("body.setAppearance", (l) => ({ bodies: [l.id("b1")], appearance: "y7" })),
  locked("body.setAppearance", (l) => ({ bodies: [l.id("b1")], faces: [`${l.id("f2")}:end`], appearance: "y7" }), { about: "for a face" }),
  locked("body.setSurface", (l) => ({ bodies: [l.id("b1")], none: true })),
  locked("body.setSurface", (l) => ({ bodies: [l.id("b1")], faces: [`${l.id("f2")}:end`], appearance: "y7" }), { about: "for a face" }),
  locked("body.setGlow", (l) => ({ bodies: [l.id("b1")], on: true })),
  locked("body.setGlow", (l) => ({ bodies: [l.id("b1")], faces: [`${l.id("f2")}:end`], on: true }), { about: "for a face" }),
  locked("appearance.delete", (l) => ({ appearance: l.id("y9") })),
  free("appearance.delete", () => ({ appearance: "y7" }), { about: "one of the document" }),
  // A look of the part on something else is a copy of it.
  free("body.setMaterial", (l) => ({ bodies: ["b2"], material: l.id("x9") }), { about: "the material of the part on another body" }),
  free("body.setAppearance", (l) => ({ bodies: ["b2"], appearance: l.id("y9") }), { about: "the appearance of the part on another body" }),
  free("body.setSurface", (l) => ({ bodies: ["b2"], appearance: l.id("y9") }), { about: "the appearance of the part on another body" }),
];

const JOINTS: CommandCase[] = [
  free("joint.create", (l) => ({ kind: "rigid", a: { path: ["i3"], ref: { kind: "bodyFace", face: { body: "b2", face: "f2:start" } } }, b: { path: [l.places[1]], ref: { kind: "bodyFace", face: face(l) } } }), { askOnly: true }),
  free("joint.move", () => ({ joint: "j900", values: [12] })),
  free("joint.rename", () => ({ joint: "j900", name: "Schlitten" })),
  free("joint.setSuppressed", () => ({ joints: ["j900"], suppressed: true })),
  free("joint.setVisible", (l) => ({ joints: ["j900", l.id("j6")], visible: false })),
  free("joint.setLimits", () => ({ joint: "j900", limits: [{ min: 0, max: 50 }] })),
  free("joint.toRest", () => ({ joints: ["j900"] })),
  free("joint.delete", () => ({ joints: ["j900"] })),
  locked("joint.move", (l) => ({ joint: l.id("j6"), values: [12] }), { about: "inside" }),
  locked("joint.rename", (l) => ({ joint: l.id("j6"), name: "Anders" }), { about: "inside" }),
  locked("joint.setSuppressed", (l) => ({ joints: [l.id("j6")], suppressed: true }), { about: "inside" }),
  locked("joint.setLimits", (l) => ({ joint: l.id("j6"), limits: [{ min: 0, max: 50 }] }), { about: "inside" }),
  locked("joint.toRest", (l) => ({ joints: [l.id("j6")] }), { about: "inside" }),
  locked("joint.link", (l) => ({ joint: l.id("j6"), follows: "j900", ratio: 1 })),
  locked("joint.delete", (l) => ({ joints: [l.id("j6")] }), { about: "inside" }),
];

const SHOWN: CommandCase[] = [
  free("explode.setOffsets", (l) => ({ occurrences: [{ occurrence: l.places[0], offset: { x: 0, y: 0, z: 30 } }, { occurrence: l.id("i5"), offset: { x: 0, y: 0, z: 9 } }], bodies: [{ body: l.id("b3"), offset: { x: 5, y: 0, z: 0 } }] })),
  free("explode.reset", () => ({})),
  free("animation.create", (l) => ({ name: "Zerlegen", moves: [{ kind: "place", target: l.places[0], offset: { x: 0, y: 0, z: 40 }, start: 0, duration: 1000 }, { kind: "joint", target: l.id("j6"), to: 20, start: 0, duration: 1000 }] })),
  free("animation.addMoves", (l) => ({ id: "z910", moves: [{ kind: "fade", target: l.places[0], hidden: true, start: 0, duration: 500 }] })),
  free("animation.editMoves", (l) => ({ id: "z910", add: [{ kind: "place", target: l.id("i5"), offset: { x: 0, y: 0, z: 40 }, start: 0, duration: 1000 }] })),
  free("animation.retargetMove", (l) => ({ move: "z911", target: l.id("j6") })),
  ...own("is about pictures of the document", "render.start", "render.cancel", "render.setLight", "render.loadLight", "render.removeLight", "render.setGround", "render.setCamera", "render.image.list", "render.image.delete"),
  ...own("is about films on this PC", "film.start", "film.pause", "film.resume"),
  ...own("belongs to the animation", "animation.changeMove", "animation.delete", "animation.deleteMove", "animation.duplicate", "animation.rename", "animation.setStartView"),
  free("analysis.add", (l) => ({ kind: "zebra", target: { kind: "component", component: l.part } })),
  free("analysis.setTarget", (l) => ({ id: "a1000", target: { kind: "component", component: l.id("h3") } }), { first: ["analysis.add", { kind: "zebra", target: { kind: "allBodies" } }] }),
  ...own("belongs to the analysis", "analysis.delete", "analysis.rename", "analysis.setSettings", "analysis.setVisible"),
  free("view.isolate", (l) => ({ kind: "component", id: l.part }), { askOnly: true }),
  ...own("belongs to the view", "view.endIsolation", "view.recall", "view.recallById", "view.add", "view.assignKey", "view.clearStart", "view.delete", "view.rename", "view.save", "view.setStart", "view.update", "origin.setHidden"),
  free("selectionSet.create", (l) => ({ name: "Beine", members: [{ kind: "face", body: l.id("b1"), name: `${l.id("f2")}:end` }] })),
  free("selectionSet.select", (l) => ({ id: l.id("w10") }), { askOnly: true }),
  locked("selectionSet.rename", (l) => ({ id: l.id("w10"), name: "Anders" })),
  locked("selectionSet.replace", (l) => ({ id: l.id("w10"), members: [{ kind: "body", body: "b4" }] })),
  locked("selectionSet.delete", (l) => ({ id: l.id("w10") })),
  // Without an engine there is no face to put a lamp on.
  free("lamp.create", (l) => ({ kind: "bulb", seat: { ...face(l), point: { x: 0, y: 0, z: 30 } } }), { askOnly: true }),
  free("lamp.setTarget", (l) => ({ lamp: "z900", target: { body: l.id("b1"), point: { x: 0, y: 0, z: 30 } } }), { askOnly: true }),
  free("lamp.setSeat", (l) => ({ lamp: "z900", seat: { ...face(l), point: { x: 0, y: 0, z: 30 } } }), { askOnly: true }),
  locked("lamp.set", (l) => ({ lamps: [l.id("z14")], strength: 9 }), { document: lit }),
  locked("lamp.rename", (l) => ({ lamp: l.id("z14"), name: "Anders" }), { document: lit }),
  locked("lamp.delete", (l) => ({ lamps: [l.id("z14")] }), { document: lit }),
  locked("light.set", (l) => ({ members: [{ kind: "component", component: l.part }], on: false }), { document: lit }),
  free("lightGroup.create", (l) => ({ name: "Licht", members: [{ kind: "component", component: l.part }] })),
  free("lightGroup.add", (l) => ({ group: "z900", members: [{ kind: "body", body: l.id("b1") }] }), { askOnly: true }),
  free("lightGroup.remove", (l) => ({ members: [{ kind: "body", body: l.id("b1") }] })),
  locked("lightGroup.remove", (l) => ({ members: [{ kind: "lamp", lamp: l.id("z14") }] }), { document: lit, about: "out of a group of the part", earlier: true }),
  locked("lightGroup.rename", (l) => ({ group: l.id("z15"), name: "Anders" }), { document: lit }),
  locked("lightGroup.delete", (l) => ({ group: l.id("z15") }), { document: lit }),
  locked("lightGroup.set", (l) => ({ group: l.id("z15"), on: false }), { document: lit }),
  locked("lightGroup.setColor", (l) => ({ group: l.id("z15"), color: "#ff0000" }), { document: lit }),
  locked("lightGroup.setGradient", (l) => ({ group: l.id("z15"), gradient: { colors: ["#ff0000", "#0000ff"] } }), { document: lit }),
];

const STEPS: CommandCase[] = [
  free("timeline.move", (l) => ({ steps: ["f1", "f2", "f11", "f12", "f13"].map(l.id), before: "f4" }), { about: "the whole part" }),
  free("timeline.group", (l) => ({ steps: ["f1", "f2", "f11", "f12", "f13"].map(l.id), name: "Beinschritte" }), { about: "the whole part", document: ungrouped }),
  free("timeline.rollTo", (l) => ({ before: l.id("f1") }), { about: "in front of the part" }),
  locked("timeline.rollTo", (l) => ({ before: l.id("f12") })),
  locked("timeline.move", (l) => ({ steps: [l.id("f13")], before: l.id("f12") })),
  locked("timeline.move", (l) => ({ steps: ["f4"], before: l.id("f12") }), { about: "a step of the document between those of the part" }),
  locked("timeline.group", (l) => ({ steps: [l.id("f12"), l.id("f13")], name: "Halb" })),
  locked("timeline.delete", (l) => ({ steps: [l.id("f13")] })),
  locked("timeline.rename", (l) => ({ step: l.id("f2"), name: "Anders" })),
  locked("timeline.renameGroup", (l) => ({ group: l.id("g10"), name: "Anders" })),
  locked("timeline.setSuppressed", (l) => ({ steps: [l.id("f13")], suppressed: true })),
  locked("timeline.ungroup", (l) => ({ group: l.id("g10") })),
];

const PARAMETERS: CommandCase[] = [
  locked("parameter.set", (l) => ({ id: l.id("q7"), value: "70 mm" })),
  locked("parameter.set", () => ({ id: "q5", value: "Breite / 3" }), { about: "with a name of the part" }),
  locked("parameter.add", () => ({ name: "Neu", value: "Hoehe * 2" })),
  locked("parameter.rename", (l) => ({ id: l.id("q7"), name: "Laenge" })),
  locked("parameter.comment", (l) => ({ id: l.id("q7"), comment: "Notiz" })),
  locked("parameter.favorite", (l) => ({ id: l.id("q7"), favorite: true })),
  locked("parameter.remove", (l) => ({ id: l.id("q9") })),
  locked("parameter.setModelValue", (l) => ({ slot: `field:${l.id("f2")}/distance`, value: "7 mm" })),
  locked("parameters.apply", (l) => ({ changes: [{ target: "parameter", id: l.id("q7"), value: "70 mm" }] })),
  locked("parameters.importCsv", () => ({ csv: "Name;Value\nBreite;70 mm\n", dryRun: false })),
  ...own("only reads or opens a dialog", "parameters.exportCsv", "parameters.open"),
];

const REST: CommandCase[] = [
  free("clipboard.copy", (l) => ({ component: l.part, place: l.places[0] }), { askOnly: true }),
  free("export.open", (l) => ({ format: "stl", bodies: [l.id("b1")] }), { askOnly: true }),
  free("export.run", (l) => ({ format: "stl", bodies: [l.id("b1")] }), { askOnly: true }),
  free("print.run", (l) => ({ bodies: [l.id("b1")] }), { askOnly: true }),
  // They change the part on purpose, each for the part as a whole (tests/unit/commands/link-commands.test.ts runs them).
  free("linkedPart.takeOver", (l) => ({ component: l.part }), { askOnly: true }),
  free("linkedPart.detach", (l) => ({ component: l.part }), { askOnly: true }),
  free("linkedPart.openFile", (l) => ({ component: l.part }), { askOnly: true }),
  // A drawing points at the part and changes nothing of it (tests/unit/commands/drawing-commands.test.ts runs them with an engine).
  free("drawing.create", (l) => ({ body: l.id("b1") }), { askOnly: true }),
  free("drawing.view.set", (l) => ({ id: "z1", view: "z2", omitted: [{ kind: "body", at: { body: l.id("b1") } }] }), { askOnly: true }),
  free("drawing.setSight", (l) => ({ id: "z1", view: "z2", sight: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }] }), { askOnly: true }),
  free("drawing.dimension.add", (l) => ({ id: "z1", view: "z2", kind: "distance", a: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, place: { kind: "row", side: "below" } }), { askOnly: true }),
  free("drawing.dimension.reattach", (l) => ({ id: "z1", dimension: "z2", a: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }), { askOnly: true }),
  free("drawing.dimension.angle", (l) => ({ id: "z1", view: "z2", a: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, b: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, radius: 12 }), { askOnly: true }),
  free("drawing.dimension.thickness", (l) => ({ id: "z1", view: "z2", at: { body: l.id("b1") }, face: "f", spot: { u: 0, v: 0 } }), { askOnly: true }),
  free("drawing.view.section", (l) => ({ id: "z1", view: "z2", points: [{ u: 0, v: 0 }, { u: 9, v: 0 }], holds: [{ leg: 0, to: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }] }), { askOnly: true }),
  free("drawing.view.editSection", (l) => ({ id: "z1", view: "z2", holds: [{ leg: 0, to: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }] }), { askOnly: true }),
  free("drawing.view.detail", (l) => ({ id: "z1", view: "z2", centre: { u: 0, v: 0 }, radius: 5, hold: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }), { askOnly: true }),
  free("drawing.view.editDetail", (l) => ({ id: "z1", view: "z2", hold: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }), { askOnly: true }),
  free("drawing.whole", (l) => ({ id: "z1", body: { body: l.id("b1") }, whole: true }), { askOnly: true }),
  free("drawing.sheet.add", (l) => ({ id: "z1", body: l.id("b1") }), { askOnly: true }),
  free("drawing.callout.add", (l) => ({ id: "z1", view: "z2", spot: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, share: 0.5, text: "x", to: { x: 9, y: -9 } }), { askOnly: true }),
  free("drawing.callout.edit", (l) => ({ id: "z1", callout: "z2", spot: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }), { askOnly: true }),
  free("drawing.dimension.setTolerance", (l) => ({ id: "z1", dimension: "z2", tolerance: { kind: "fit", code: l.part } }), { askOnly: true }),
  free("drawing.dimension.addChain", (l) => ({ id: "z1", view: "z2", refs: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }], axis: "horizontal", place: { kind: "row", side: "below", row: 0 } }), { askOnly: true }),
  free("drawing.dimension.addBaseline", (l) => ({ id: "z1", view: "z2", refs: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }], axis: "horizontal", place: { kind: "row", side: "below", row: 0 } }), { askOnly: true }),
  free("drawing.dimension.addOrdinate", (l) => ({ id: "z1", view: "z2", origin: [{ kind: "vertex", at: { body: l.id("b1") }, vertex: "v1" }], refs: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }] }), { askOnly: true }),
  free("drawing.holeTable.add", (l) => ({ id: "z1", view: "z2", origin: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }], refs: [{ kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }] }), { askOnly: true }),
  free("drawing.dimension.addChamfer", (l) => ({ id: "z1", view: "z2", at: { body: l.id("b1") }, face: face(l).face }), { askOnly: true }),
  free("drawing.view.addAuxiliary", (l) => ({ id: "z1", view: "z2", at: { body: l.id("b1") }, face: face(l).face }), { askOnly: true }),
  free("drawing.view.setHalf", (l) => ({ id: "z1", view: "z2", half: { to: { kind: "face", at: { body: l.id("b1") }, face: face(l).face } } }), { askOnly: true }),
  free("drawing.view.addBrokenOut", (l) => ({ id: "z1", view: "z2", outline: [{ u: 0, v: 0 }, { u: 9, v: 0 }, { u: 9, v: 9 }], depthTo: { kind: "face", at: { body: l.id("b1") }, face: face(l).face } }), { askOnly: true }),
  free("drawing.view.editBrokenOut", (l) => ({ id: "z1", view: "z2", index: 0, depthTo: { kind: "face", at: { body: l.id("b1") }, face: face(l).face } }), { askOnly: true }),
  free("drawing.view.setExplode", (l) => ({ id: "z1", view: "z2", explode: { noGuide: [{ body: l.id("b1") }] } }), { askOnly: true }),
  free("drawing.centre.add", (l) => ({ id: "z1", view: "z2", a: { kind: "face", at: { body: l.id("b1") }, face: face(l).face } }), { askOnly: true }),
  free("drawing.symbol.add", (l) => ({ id: "z1", view: "z2", kind: "datum", letter: "A", spot: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge }, share: 0.5, to: { x: 9, y: 9 } }), { askOnly: true }),
  free("drawing.symbol.set", (l) => ({ id: "z1", symbol: "z2", spot: { kind: "edge", at: { body: l.id("b1") }, edge: edge(l).edge } }), { askOnly: true }),
  ...own("belongs to the drawing", "drawing.symbol.confirm", "drawing.symbol.delete", "drawing.dimension.copyTolerance", "drawing.view.removeBrokenOut", "drawing.view.addExploded", "drawing.view.setBreaks", "drawing.centre.delete", "drawing.shape.add", "drawing.shape.set", "drawing.shape.delete", "drawing.sketch.create", "drawing.sketch.edit", "drawing.sketch.set", "drawing.sketch.delete", "drawing.picture.add", "drawing.picture.set", "drawing.picture.delete", "drawing.revision.add", "drawing.revision.set", "drawing.revision.delete", "drawing.holeTable.move", "drawing.holeTable.confirm", "drawing.holeTable.removeRow", "drawing.holeTable.delete", "drawing.revisionMark.add", "drawing.revisionMark.set", "drawing.revisionMark.delete", "drawing.sheet.addExploded", "drawing.view.shorten", "drawing.sheet.remove", "drawing.sheet.rename", "drawing.sheet.move", "drawing.parts.make", "drawing.parts.accept", "drawing.parts.edit", "drawing.balloon.add", "drawing.balloon.move", "drawing.balloon.delete", "drawing.callout.delete", "drawing.rename", "drawing.delete", "drawing.setWay", "drawing.setPaper", "drawing.setScale", "drawing.setGrain", "drawing.setTitle", "drawing.setLogo", "drawing.view.add", "drawing.view.remove", "drawing.view.move", "drawing.dimension.move", "drawing.dimension.set", "drawing.dimension.delete", "drawing.dimension.confirm", "drawing.dimension.renew"),
  ...own("puts another part in", "linkedPart.insert"),
  ...own("looks at the files of all parts", "linkedPart.look"),
  ...own("belongs to the program or the document as a whole", "appearance.open", "brokenReferences.open", "clipboard.paste", "document.new", "document.open", "document.save", "document.saveAs", "document.setMassUnit", "document.setUnits", "drawing.setProjection", "edit.undo", "edit.redo", "import.open", "material.open", "meshImport.create", "model.recomputeAll", "print.open"),
];

/** The part at one place that is not moved, so it could be put back into the space around it. */
function once(): Linked {
  const l = linkedDocument();
  return { ...l, doc: { ...l.doc, occurrences: l.doc.occurrences!.filter((o) => o.id !== l.places[1]) } };
}
/** The part with no group of its own. */
function ungrouped(): Linked {
  const { stepGroups: _groups, ...file } = partFile();
  return linkedDocument(file);
}

export const COMMAND_CASES: readonly CommandCase[] = [...EDITS, ...MADE, ...SKETCH, ...PARTS, ...BODIES, ...JOINTS, ...SHOWN, ...STEPS, ...PARAMETERS, ...REST];

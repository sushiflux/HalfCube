// The tool "Verbinden" without React: what a click is as a point of a connection, which part moves, the steps of its small window, the connection the two points
// ask for, the parts the preview moves, the name of a new connection, the folder of the connections in the browser and where their signs stand in the view.
import { describe, expect, it } from "vitest";
import type { JointFrames } from "../../../app/src/assembly/joint-frames.ts";
import type { JointState } from "../../../app/src/assembly/apply-joints.ts";
import { uniqueName } from "../../../app/src/commands/builtin-joint.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { drawSign } from "../../../app/src/screens/main/JointSigns.tsx";
import { jointSigns } from "../../../app/src/screens/main/joint-signs.ts";
import { buildTree, expandedFor, JOINTS_FOLDER_ID, jointRowId, rowMenuOf, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { jointPick, pairOf, pathBelow, type JointPickWorld, type JointPoint } from "../../../app/src/steps/joint/pick.ts";
import { JointToolSession, requestOf, samePreview, stepOf } from "../../../app/src/steps/joint/session.ts";
import { noteText, refusalText } from "../../../app/src/steps/joint/texts.ts";
import { hasParts, movedPlaces } from "../../../app/src/steps/joint/ui.tsx";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { body, cabinet, cabinetView, HINGE_1, SLIDE_L } from "../assembly/joint-scene.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);

/** The cabinet (body b5 of the root), the door Halter at i1 and the drawer Deckel at i5, worked on at the top. */
function world(over: Partial<JointPickWorld> = {}): JointPickWorld {
  const doc = cabinet([]);
  return { bodies: cabinetView().bodies, doc, component: "root", place: "", ...over };
}
const edge = (bodyId: string, edgeId = 0) => ({ kind: "edge" as const, bodyId, edgeId });
const face = (bodyId: string, faceId = 0) => ({ kind: "face" as const, bodyId, faceId });
const ok = (pick: ReturnType<typeof jointPick>): JointPoint => {
  if (!pick.ok) throw new Error(`refused: ${pick.refusal}`);
  return pick.point;
};

describe("a click as a point of a connection", () => {
  it("the way of a click below the place worked at", () => {
    expect(pathBelow("i1", "")).toEqual(["i1"]);
    expect(pathBelow("", "")).toEqual([]);
    expect(pathBelow("i3/i2", "i3")).toEqual(["i2"]);
    expect(pathBelow("i3", "i3")).toEqual([]);
    expect(pathBelow("i4/i2", "i3")).toBeNull();
    expect(pathBelow("i33", "i3")).toBeNull();
  });

  it("an edge of the door is a point on the door's part, named as the browser names it, and free to move", () => {
    const point = ok(jointPick(edge("b1"), "i1", world()));
    expect(point).toMatchObject({ part: "i1", fixed: false, what: "edge", path: "i1", side: { path: ["i1"], ref: { kind: "bodyEdge", edge: { body: "b1", edge: "f1:hinge1" } } } });
    expect(point.partName).toMatch(/^Halter/);
  });

  it("a face of the cabinet's own body is a point of the space itself, which never moves", () => {
    const point = ok(jointPick(face("b5"), "", world()));
    expect(point).toMatchObject({ part: null, fixed: true, what: "face", partName: "Dokument", side: { path: [], ref: { kind: "bodyFace" } } });
  });

  it("a held part is fixed; a click below the part names the part, not what is inside it", () => {
    const point = ok(jointPick(edge("b1"), "i3/i2", world()));
    expect(point.part).toBe("i3");
    expect(point.side.path).toEqual(["i3", "i2"]);
  });

  it("refuses what lies outside the active component, and what a connection cannot sit on", () => {
    expect(jointPick(edge("b1"), "i1", world({ place: "i3", component: "h3" }))).toEqual({ ok: false, refusal: "outside" });
    const free = body("b9", "f9", [{ name: "f9:free", surface: "bspline" }], [{ name: "f9:curve", from: [0, 0, 0], to: [1, 1, 0], curve: "bspline" as never }]);
    const w = world({ bodies: [...cabinetView().bodies, free] });
    expect(jointPick(face("b9"), "i1", w)).toEqual({ ok: false, refusal: "unsuitable" });
    expect(jointPick(edge("b9"), "i1", w)).toEqual({ ok: false, refusal: "unsuitable" });
    const mesh = { ...cabinetView().bodies[0]!, id: "b8", kind: "mesh" } as BodyView;
    expect(jointPick(face("b8"), "i1", world({ bodies: [mesh] }))).toEqual({ ok: false, refusal: "unsuitable" });
    expect(jointPick({ kind: "plane", plane: "xy" } as never, "i1", world())).toEqual({ ok: false, refusal: "unsuitable" });
  });

  it("the first point moves; when its part is held the other one comes to it; never two points on one part or two held parts", () => {
    const door = ok(jointPick(edge("b1"), "i1", world()));
    const drawer = ok(jointPick(face("b4"), "i5", world()));
    const cabinetPoint = ok(jointPick(face("b5"), "", world()));
    expect(pairOf(door, cabinetPoint)).toEqual({ ok: true, moves: "b" });
    expect(pairOf(cabinetPoint, door)).toEqual({ ok: true, moves: "a" });
    expect(pairOf(door, door)).toEqual({ ok: false, refusal: "samePart" });
    expect(pairOf(door, drawer)).toEqual({ ok: true, moves: "b" });
    expect(pairOf({ ...door, fixed: true }, cabinetPoint)).toEqual({ ok: false, refusal: "bothFixed" });
  });
});

describe("the steps of the window", () => {
  const door = () => ok(jointPick(edge("b1"), "i1", world()));
  const cabinetPoint = () => ok(jointPick(face("b5"), "", world()));
  const name = (moving: string, staying: string) => t("steps.joint.name", { moving, target: staying });

  it("the kind first (Fest by default), then the point that moves, then the point it goes to; a refused click says why and keeps the step", () => {
    const s = new JointToolSession();
    s.begin();
    expect(s.getState()).toMatchObject({ active: true, kind: "rigid", moving: null, target: null });
    s.setKind("revolute");
    s.click({ ok: false, refusal: "outside" });
    expect(s.getState().note).toBe("outside");
    expect(stepOf(s.getState())).toBe(1);
    s.click({ ok: true, point: door() });
    expect(stepOf(s.getState())).toBe(2);
    expect(s.getState().note).toBeNull();
    s.click({ ok: true, point: door() });
    expect(s.getState().note).toBe("samePart");
    expect(noteText(t, "samePart")).toBe("Wähl den zweiten Punkt an einem anderen Teil.");
    s.click({ ok: true, point: cabinetPoint() });
    expect(stepOf(s.getState())).toBe(3);
    expect(s.getState().preview).toEqual({ state: "computing" });
  });

  it("Tab and Wie gebaut only with both points, each asking for a new preview; an answer for an older state is dropped", () => {
    const s = new JointToolSession();
    s.begin();
    s.flip();
    s.toggleAsBuilt();
    expect(s.getState()).toMatchObject({ flip: false, asBuilt: false });
    s.click({ ok: true, point: door() });
    s.click({ ok: true, point: cabinetPoint() });
    const asked = s.getState();
    s.flip();
    expect(s.getState().flip).toBe(true);
    expect(samePreview(asked, s.getState())).toBe(false);
    expect(s.previewDone(asked, { state: "ready" })).toBe(false);
    expect(s.getState().preview).toEqual({ state: "computing" });
    expect(s.previewDone(s.getState(), { state: "ready" })).toBe(true);
    s.toggleAsBuilt();
    expect(s.getState()).toMatchObject({ asBuilt: true, preview: { state: "computing" } });
    s.setBusy(true);
    s.flip();
    expect(s.getState().flip).toBe(true);
    s.end();
    expect(s.getState().active).toBe(false);
  });

  it("the connection the points ask for: b on the part that moves, a where it goes, named moving – staying", () => {
    const s = new JointToolSession();
    s.begin();
    s.setKind("revolute");
    s.click({ ok: true, point: door() });
    expect(requestOf(s.getState(), "root", name)).toBeNull();
    s.click({ ok: true, point: cabinetPoint() });
    s.flip();
    const asked = requestOf(s.getState(), "root", name)!;
    expect(asked).toMatchObject({ in: "root", kind: "revolute", moves: "b", flip: true, a: { path: [] }, b: { path: ["i1"] } });
    expect(asked.name).toMatch(/^Halter.* – Dokument$/);
    expect(asked).not.toHaveProperty("asBuilt");
  });

  it("a held first part stays and the other one comes to it: the name begins with the part that moves", () => {
    const s = new JointToolSession();
    s.begin();
    s.click({ ok: true, point: cabinetPoint() });
    s.click({ ok: true, point: door() });
    const asked = requestOf(s.getState(), "root", name)!;
    expect(asked).toMatchObject({ moves: "a", a: { path: ["i1"] }, b: { path: [] } });
    expect(asked.name).toMatch(/^Halter.* – Dokument$/);
  });

  it("refusals of the command in the words of the window", () => {
    expect(refusalText(t, { reason: "lost", side: "a", why: "missing" } as never, () => "Korpus · Fläche")).toBe("Der Punkt „Korpus · Fläche“ ist im Modell nicht mehr zu finden. Wähl ihn neu.");
    expect(refusalText(t, { reason: "changed" } as never, () => "")).toBe("Das Dokument hat sich währenddessen geändert. Klick noch einmal auf „Verbinden“.");
  });
});

describe("before and after", () => {
  it("the tool needs a part in the active component", () => {
    expect(hasParts(cabinet([]), "root")).toBe(true);
    const { occurrences: _none, ...bare } = cabinet([]);
    expect(hasParts(bare as HalfCubeDocument, "root")).toBe(false);
  });

  it("the preview moves only the places that lie elsewhere, a part with everything in it", () => {
    const now = cabinet([]);
    const turned = { move: { x: 5, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } };
    const planned = { ...now, occurrences: now.occurrences!.map((o) => (o.id === "i3" ? { ...o, place: turned } : o)) };
    expect([...movedPlaces(now, planned).keys()].sort()).toEqual(["i3", "i3/i2"]);
    expect(movedPlaces(now, now).size).toBe(0);
  });

  it("a new name gets a number when the folder has it already", () => {
    const doc = { joints: [{ ...HINGE_1, name: "Tür – Korpus" }, { ...SLIDE_L, name: "Tür – Korpus 2" }] };
    expect(uniqueName(doc, "root", "Tür – Korpus")).toBe("Tür – Korpus 3");
    expect(uniqueName(doc, "root", "Schublade – Korpus")).toBe("Schublade – Korpus");
    expect(uniqueName(doc, "h3", "Tür – Korpus")).toBe("Tür – Korpus");
  });
});

describe("the folder of the connections in the browser", () => {
  const text: TreeText = {
    origin: "Ursprung",
    planes: { xy: "XY", xz: "XZ", yz: "YZ" },
    axes: { x: "X", y: "Y", z: "Z" },
    sketches: "Skizzen",
    bodies: "Körper",
    construction: "Konstruktion",
    joints: {
      folder: "Verbindungen",
      kinds: { rigid: "Fest", revolute: "Drehen", slider: "Schieben", cylindrical: "Zylinder", pinSlot: "Stift im Schlitz", planar: "Eben", ball: "Kugel" },
      trouble: { lost: "Bezug fehlt", conflicting: "Passt nicht", skipped: "Passt nicht" },
    },
  };
  const rows = (doc: HalfCubeDocument, expanded: string[], states?: Map<string, JointState>) =>
    buildTree({ doc, steps: [], expanded: new Set([...expandedFor(doc, "root"), ...expanded]), text, ...(states ? { jointStates: states } : {}) });

  it("folded it shows the count; open, a row for each with the symbol of its kind only, or what is wrong with it", () => {
    const doc = cabinet([HINGE_1, SLIDE_L]);
    const folded = rows(doc, []).find((r) => r.id === JOINTS_FOLDER_ID)!;
    expect(folded).toMatchObject({ kind: "folder", label: "Verbindungen", count: 2, expanded: false });
    const states = new Map<string, JointState>([[SLIDE_L.id, { state: "lostReference", sides: [{ side: "a", reason: "missing" }] }]]);
    const open = rows(doc, [JOINTS_FOLDER_ID], states).filter((r) => r.kind === "joint");
    expect(open.map((r) => [r.id, r.label, r.detail, r.jointTrouble])).toEqual([
      [jointRowId(HINGE_1.id), HINGE_1.name, undefined, undefined],
      [jointRowId(SLIDE_L.id), SLIDE_L.name, "Bezug fehlt", "lost"],
    ]);
    expect(rows(doc, [JOINTS_FOLDER_ID]).find((r) => r.id === JOINTS_FOLDER_ID)).not.toHaveProperty("count");
    expect(rowMenuOf(open[0]!)).toBe("joint");
  });

  it("no folder without connections", () => {
    expect(rows(cabinet([]), []).some((r) => r.id === JOINTS_FOLDER_ID)).toBe(false);
  });
});

describe("the signs in the view", () => {
  const frame = (origin: Vec3, z: Vec3 = [0, 0, 1], x: Vec3 = [1, 0, 0]) => ({ state: "ok" as const, frame: { origin, z, x }, local: { origin, z, x }, xDerived: false });

  it("stands at the point the other part comes to, in the coordinates of the document; on the other point when that one is lost; none for a hidden place", () => {
    const doc = cabinet([HINGE_1, SLIDE_L]);
    const frames = new Map<string, JointFrames>([
      [HINGE_1.id, { a: frame([1, 2, 3]), b: frame([0, 0, 0]) }],
      [SLIDE_L.id, { a: { state: "lost", reason: "missing" } as never, b: frame([0, 0, 5]) }],
    ]);
    const signs = jointSigns(doc, frames, new Map(), "");
    expect(signs.map((s) => [s.id, s.kind, s.origin, s.place])).toEqual([
      [HINGE_1.id, "revolute", [1, 2, 3], ""],
      [SLIDE_L.id, "slider", [0, 0, 5], ""],
    ]);
    expect(jointSigns(doc, new Map(), new Map(), "")).toEqual([]);
  });

  it("a quiet short axis; the clear sign has the whole axis, and the arc for a turn", () => {
    const sign = { id: "j1", name: "Tür – Korpus", kind: "revolute" as const, component: "root", place: "", origin: [0, 0, 0] as Vec3, z: [0, 0, 1] as Vec3, x: [1, 0, 0] as Vec3 };
    // A plain projection: 2 pixels per millimetre, z up the screen.
    const project = (p: Vec3) => ({ x: 100 + 2 * p[0] + p[1], y: 100 - 2 * p[2] - p[1] });
    const drawn = drawSign(sign, project)!;
    expect(drawn.at).toEqual({ x: 100, y: 100 });
    expect(drawn.short).toBe("M100.0 118.0L100.0 82.0");
    expect(drawn.full.startsWith("M100.0 156.0L100.0 44.0")).toBe(true);
    expect(drawn.full.length).toBeGreaterThan(100);
    expect(drawSign({ ...sign, kind: "rigid" }, project)!.full).toBe("");
    expect(drawSign(sign, () => null)).toBeNull();
  });
});

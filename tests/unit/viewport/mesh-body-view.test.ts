// What the view does for bodies made of the triangles of a mesh file: the fine lines of their triangles (analysis-mesh-lines.ts), the numbers of their face
// groups (analysis-groups.ts), no outline for a very large mesh (silhouette.ts), and the mark in the data of the body (view-bridge.ts).
import { describe, expect, it } from "vitest";
import type { BodyView } from "../../../app/src/model/index.ts";
import { bodyData } from "../../../app/src/screens/main/view-bridge.ts";
import { GROUP_SERIES, groupColours } from "../../../app/src/theme/group-colours.ts";
import { createNumbersPart, directionOf, DISC_RADIUS_PX, GroupTable, layoutNumbers, numberPlaces, numberTriangles, placeOfNumber } from "../../../app/src/viewport/analysis-groups.ts";
import { pointOnScreen, type LayoutCamera } from "../../../app/src/viewport/analysis-marker-layout.ts";
import { cornerWeights, createMeshLinesPart, linedBodies, MAX_LINED_TRIANGLES, ownCorners } from "../../../app/src/viewport/analysis-mesh-lines.ts";
import type { AnalysisHost } from "../../../app/src/viewport/analysis-part.ts";
import { cameraBasis, DEFAULT_FOV_Y, withProjection, type ViewState } from "../../../app/src/viewport/camera.ts";
import { MAX_OUTLINED_MESH_TRIANGLES, silhouetteCandidates } from "../../../app/src/viewport/silhouette.ts";
import type { CutPlane } from "../../../app/src/viewport/section-clip.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { AnalysisNumber, BodyData } from "../../../app/src/viewport/types.ts";
import { boxTriangles } from "../model/mesh-fixture.ts";

/** A mesh body as the engine sends it: no triangle shares a corner with another. */
function meshBody(id: string, over: Partial<BodyData> = {}): BodyData {
  const positions = Float32Array.from(boxTriangles(10, 20, 30).flat(2));
  const corners = positions.length / 3;
  return { id, positions, normals: new Float32Array(positions.length), indices: Uint32Array.from({ length: corners }, (_, i) => i), faceIds: new Uint32Array(corners / 3), mesh: true, ...over };
}

function cameraOf(distance: number, projection: "perspective" | "orthographic" = "perspective"): LayoutCamera {
  const view: ViewState = withProjection({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance }, projection);
  const b = cameraBasis(view);
  return { eye: b.eye, right: b.right, up: b.up, forward: b.forward, view, lens: { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 } };
}

function hostOf(bodies: BodyData[]): AnalysisHost & { list: BodyData[]; plane: CutPlane | null; cutBodies: string[]; ratio: number } {
  const host = {
    list: bodies,
    combStyles: () => { throw new Error("not used"); },
    reversedDepth: () => false,
    bodyIndex: (id: string) => host.list.findIndex((b) => b.id === id),
    style: () => styleFromTheme("praezision", "light"),
    bodies: () => host.list,
    plane: null as CutPlane | null,
    cutBodies: [] as string[],
    ratio: 1,
    cut: () => host.plane,
    isCut: (id: string) => host.plane !== null && host.cutBodies.includes(id),
    faceOpacity: () => 1,
    pixelRatio: () => host.ratio,
  };
  return host;
}

describe("the lines of the triangles", () => {
  it("know each corner of a triangle by its own weight", () => {
    expect(Array.from(cornerWeights(1))).toEqual([255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0]);
    expect(cornerWeights(3)).toHaveLength(36);
  });

  it("use the corners of the body as they are, and write shared ones out", () => {
    const body = meshBody("b1");
    expect(ownCorners(body)).toBe(body.positions);
    const shared = ownCorners({ positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), indices: Uint32Array.from([0, 1, 2, 2, 1, 3]) });
    expect(Array.from(shared)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0]);
  });

  it("are drawn for mesh bodies only, and not for one beyond the limit", () => {
    const { mesh: _mesh, ...solid } = meshBody("b2");
    const huge = meshBody("b3", { indices: { length: 3 * (MAX_LINED_TRIANGLES + 1) } as unknown as Uint32Array });
    expect(linedBodies([meshBody("b1"), solid, huge, meshBody("b4", { indices: new Uint32Array(0) })]).map((b) => b.id)).toEqual(["b1"]);
  });

  it("follow the bodies: the same triangles keep their drawing, a body that goes takes its own along", () => {
    const a = meshBody("a"), b = meshBody("b");
    const host = hostOf([a, b]);
    const part = createMeshLinesPart(host);
    part.bodiesChanged();
    expect(part.info()).toEqual({ bodies: 2, devicePixels: 1, triangles: 24 });
    const [first] = part.group.children;
    // Another record of the same body, for example with another transparency.
    host.list = [{ ...a }];
    part.bodiesChanged();
    expect(part.group.children).toEqual([first]);
    host.list = [];
    part.bodiesChanged();
    expect([part.info(), part.group.children.length]).toEqual([{}, 0]);
    host.list = [b];
    part.bodiesChanged();
    part.restyle();
    part.dispose();
    expect(part.group.children).toHaveLength(0);
  });
});

describe("the lines of the triangles under a section and on another monitor", () => {
  it("are cut with their own body only", () => {
    const host = hostOf([meshBody("a"), meshBody("b")]);
    const part = createMeshLinesPart(host);
    part.bodiesChanged();
    const [ofA, ofB] = part.group.children;
    host.plane = { point: [0, 0, 5], normal: [0, 0, 1] };
    host.cutBodies = ["a"];
    part.shownChanged();
    expect([part.group.children, part.cutGroup!.children]).toEqual([[ofB], [ofA]]);
    // The other body of the same triangles that comes later goes where it belongs at once.
    host.list = [meshBody("a")];
    part.bodiesChanged();
    expect([part.group.children.length, part.cutGroup!.children.length]).toEqual([0, 1]);
    part.dispose();
  });

  it("keep their width in CSS pixels when the pixels of the view change", () => {
    const host = hostOf([meshBody("a")]);
    host.ratio = 1.5;
    const part = createMeshLinesPart(host);
    part.bodiesChanged();
    expect(part.info()).toMatchObject({ devicePixels: 1.5 });
    host.ratio = 3;
    part.shownChanged();
    expect(part.info()).toMatchObject({ devicePixels: 3 });
    part.dispose();
  });
});

describe("the places of a number", () => {
  // A ball of triangles: from every side it shows about half of them.
  const ball = (() => {
    const at = (i: number, j: number): [number, number, number] => {
      const a = (i / 24) * 2 * Math.PI, b = (j / 12 - 0.5) * Math.PI;
      return [10 * Math.cos(b) * Math.cos(a), 10 * Math.cos(b) * Math.sin(a), 10 * Math.sin(b)];
    };
    const out: number[] = [];
    for (let i = 0; i < 24; i++) for (let j = 0; j < 12; j++) {
      out.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1));
      out.push(...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
    }
    return Float32Array.from(out);
  })();
  const indices = Uint32Array.from({ length: ball.length / 3 }, (_, i) => i);
  const places = numberPlaces(ball, indices, new Uint32Array(indices.length / 3), new Set([0])).get(0)!;
  const fromSide = (azimuth: number, elevation: number): LayoutCamera => {
    const view: ViewState = { target: [0, 0, 0], azimuth, elevation, distance: 200 };
    const b = cameraBasis(view);
    return { eye: b.eye, right: b.right, up: b.up, forward: b.forward, view, lens: { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 } };
  };
  const number: AnalysisNumber = { key: "n", number: 1, colour: 0, bodyId: "a", point: places[0]!.point, normal: places[0]!.normal };

  it("are one for each way a group faces", () => {
    expect(places).toHaveLength(14);
    for (const p of places) {
      expect(Math.hypot(...p.normal)).toBeCloseTo(1, 6);
      expect(p.point[0] * p.normal[0] + p.point[1] * p.normal[1] + p.point[2] * p.normal[2]).toBeGreaterThan(8);
    }
    expect(new Set(places.map((p) => directionOf(...p.normal))).size).toBe(14);
    const flat = meshBody("b");
    // The two triangles of one side of a box are one group: one way, one place. A group nobody asks for has none.
    const groups = Uint32Array.from({ length: flat.indices.length / 3 }, (_, t) => Math.floor(t / 2));
    const found = numberPlaces(flat.positions, flat.indices, groups, new Set([0, 2]));
    expect([...found].map(([g, p]) => [g, p.length])).toEqual([[0, 1], [2, 1]]);
  });

  it("let the number of a ball be seen from everywhere; with the first place alone it is gone from the other side", () => {
    let alone = 0;
    for (let azimuth = 0; azimuth < 6.2; azimuth += 0.5) for (const elevation of [-1.2, -0.4, 0.3, 1.1]) {
      const camera = fromSide(azimuth, elevation);
      expect(layoutNumbers(camera, [{ ...number, others: places }])[0]).not.toBeNull();
      if (layoutNumbers(camera, [number])[0]) alone++;
    }
    expect(alone).toBeLessThan(40);
  });

  it("that a section hides with their body do not count", () => {
    const part = createNumbersPart(Object.assign(hostOf([]), { plane: { point: [0, 0, 0], normal: [0, 0, 1] } satisfies CutPlane, cutBodies: ["a"] }));
    const top = places.reduce((a, b) => (b.normal[2] > a.normal[2] ? b : a));
    const shown = (n: AnalysisNumber) => {
      part.set([n]);
      part.updateFrame(fromSide(0.4, 0.9));
      return part.info().shown;
    };
    expect(shown({ ...number, ...top })).toBe(0);
    expect(shown({ ...number, ...top, bodyId: "b" })).toBe(1);
    // Another place of the group below the plane is taken instead.
    const other = { ...number, ...top, others: places };
    expect(shown(other)).toBe(1);
    expect(placeOfNumber(fromSide(0.4, 0.9), other)).toBe(other);
    expect(placeOfNumber(fromSide(0.4, 0.9), other, (p) => p.point[2] >= 0)!.point[2]).toBeLessThan(0);
    part.dispose();
  });

  it("hidden by a section leave the number on the rest of a flat face, as long as there is one", () => {
    // The top of a box of 40 x 40 mm, two triangles: the middles of both lie within 7 mm of the centre.
    const top = Float32Array.from([-20, -20, 0, 20, -20, 0, 20, 20, 0, -20, -20, 0, 20, 20, 0, -20, 20, 0]);
    const corners = Uint32Array.from([0, 1, 2, 3, 4, 5]), groups = new Uint32Array(2), wanted = new Set([0]);
    const [first] = numberPlaces(top, corners, groups, wanted).get(0)!;
    const triangles = numberTriangles(top, corners, groups, wanted).get(0)!;
    expect(triangles).toHaveLength(2);
    let asked = 0;
    const flat: AnalysisNumber = { ...number, ...first!, others: [first!], triangles: () => (asked++, triangles) };
    const host = Object.assign(hostOf([]), { plane: null as CutPlane | null, cutBodies: ["a"] });
    const part = createNumbersPart(host);
    part.set([flat]);
    part.updateFrame(fromSide(0.4, 1.2));
    expect([part.info().shown, asked], "nobody looks for triangles without a section").toEqual([1, 0]);
    const at = (normal: CutPlane["normal"], offset: number) => {
      host.plane = { point: [normal[0] * offset, normal[1] * offset, normal[2] * offset], normal };
      part.updateFrame(fromSide(0.4, 1.2));
      const disc = part.group.children[0]!;
      return disc.visible ? disc.position : null;
    };
    for (const normal of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] as const) {
      for (const offset of [15, 0, -10, -18]) {
        const place = at(normal, offset);
        expect(place, `${normal.join(" ")} at ${offset}`).not.toBeNull();
        // The disc stands a little towards the eye, so only the order of size counts: it is on the side that is left.
        expect(place!.x * normal[0] + place!.y * normal[1]).toBeLessThan(offset + 3);
      }
      expect(at(normal, -20)).toBeNull();
    }
    // Only the body that is cut: the same plane leaves the number of another body at its first place.
    host.cutBodies = [];
    expect(at([0, 1, 0], -20)).not.toBeNull();
    part.dispose();
  });
});

describe("the numbers of the groups", () => {
  // The camera stands at -Y and looks along +Y, so a face with the normal -Y looks at it.
  const number = (n: number, x: number, over: Partial<AnalysisNumber> = {}): AnalysisNumber => ({ key: `n${n}`, number: n, colour: (n - 1) % 8, point: [x, 0, 0], normal: [0, -1, 0], ...over });

  it.each(["perspective", "orthographic"] as const)("keep their size on the screen at every distance (%s)", (projection) => {
    for (const distance of [50, 500]) {
      const camera = cameraOf(distance, projection);
      const [quad] = layoutNumbers(camera, [number(1, 0)]);
      expect(quad!.width / pointOnScreen(camera, quad!.centre)!.wpp).toBeCloseTo(26, 6);
      // Moved towards the eye, so it stays where it is on the screen.
      expect(pointOnScreen(camera, quad!.centre)!.x).toBeCloseTo(500, 6);
      expect(quad!.centre[1]).toBeLessThan(0);
    }
  });

  it("are not shown on a face that looks away or is seen edge-on, behind the camera or outside the view", () => {
    const camera = cameraOf(100);
    const shown = layoutNumbers(camera, [number(1, 0, { normal: [0, 1, 0] }), number(2, 0, { normal: [1, 0, 0] }), number(3, 0, { point: [0, -300, 0] }), number(4, 5000)]);
    expect(shown).toEqual([null, null, null, null]);
  });

  it("give way to the number of a larger group", () => {
    const camera = cameraOf(100);
    const { wpp } = pointOnScreen(camera, [0, 0, 0])!;
    const shown = layoutNumbers(camera, [number(1, 0), number(2, DISC_RADIUS_PX * wpp), number(3, 30 * wpp)]);
    expect(shown.map((q) => q !== null)).toEqual([true, false, true]);
  });

  it("are held and let go by the part", () => {
    const part = createNumbersPart(hostOf([]));
    part.set([number(1, 0), number(2, 20, { normal: [0, 1, 0] })]);
    part.updateFrame(cameraOf(100));
    expect(part.info()).toEqual({ numbers: 2, shown: 1 });
    part.restyle();
    expect(part.info()).toEqual({ numbers: 2, shown: 1 });
    part.set([]);
    expect([part.info(), part.group.children.length]).toEqual([{}, 0]);
    part.dispose();
  });

  it("take the colours of another theme in place", () => {
    const table = new GroupTable(groupColours("praezision", "light"));
    const before = Array.from(table.texture.image.data as Uint8Array);
    expect(table.count).toBe(GROUP_SERIES.length);
    table.recolour(groupColours("praezision", "dark"));
    expect(Array.from(table.texture.image.data as Uint8Array)).not.toEqual(before);
    expect((table.texture.image.data as Uint8Array)).toHaveLength(before.length);
  });
});

describe("the outline", () => {
  it("is found for a mesh body, and left out for one that is too large", () => {
    const small = meshBody("b1");
    expect(silhouetteCandidates(small).positions.length).toBeGreaterThan(0);
    const huge = meshBody("b1", { indices: { length: 3 * (MAX_OUTLINED_MESH_TRIANGLES + 1) } as unknown as Uint32Array });
    expect(silhouetteCandidates(huge).positions).toHaveLength(0);
  });
});

describe("the data of a body", () => {
  it("says that it is a mesh", () => {
    const { positions, normals, indices, faceIds } = meshBody("b1");
    const body = (kind: string) => ({ id: "b1", kind, faces: [], edges: [], vertices: [], mesh: { positions, normals, indices, triangleFace: faceIds, edgePoints: new Float32Array(0) } }) as unknown as BodyView;
    expect(bodyData(body("mesh")).mesh).toBe(true);
    expect("mesh" in bodyData(body("solid"))).toBe(false);
  });
});

// The scene of a picture: the camera is congruent with the 3D view, a snapshot does not follow what is built afterwards, hidden bodies are missing, places
// are instances, looks per face, everything in metres about the middle.
import { describe, expect, it, vi } from "vitest";
import { applyPlacement } from "../../../app/src/assembly/placement.ts";
import { withRenderSetup, DEFAULT_RENDER_SETUP, RENDER_MOODS } from "../../../app/src/document/render-setup.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { fovOfFocalLength, pictureFrame, projectToPicture, renderCamera, toScene, VIEW_FOCAL_LENGTH } from "../../../app/src/render/camera.ts";
import { lightOf, linearColor } from "../../../app/src/render/light.ts";
import { checkScene } from "../../../app/src/render/check.ts";
import { glowBoost, glowBoosts, type GlowingPart } from "../../../app/src/render/glow-light.ts";
import { buildScene, fetchFineMeshes, picturesIn, sceneBounds, takeSnapshot, type FineMeshes, type SceneSnapshot } from "../../../app/src/render/scene.ts";
import { DEFAULT_FOV_Y, defaultView, poseOfView, withProjection, withRoll, worldToScreen, type Lens, type Projection, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { drawn } from "../../fixtures/surfaces/patterns.ts";
import { seamlessPixels } from "../../../app/src/materials/surface-pixels.ts";
import { boxView, docWith, modelView } from "./helpers.ts";

const lens: Lens = { width: 1600, height: 900, fovY: DEFAULT_FOV_Y };
const VIEWS: [string, ViewState][] = [
  ["home", { ...defaultView(), target: [10, 20, 30], distance: 400 }],
  ["from below, near", { ...defaultView(), azimuth: 2.5, elevation: -0.7, distance: 90 }],
  ["straight down", { ...defaultView(), elevation: Math.PI / 2, distance: 300 }],
  ["tilted, far from the origin", withRoll({ ...defaultView(), target: [40_000, -12_000, 900], azimuth: -1.1, elevation: 0.2, distance: 700 }, 0.6)],
];
const POINTS: Vec3[] = [[0, 0, 0], [35, -20, 12], [-28, 31, 40], [3, 4, -35], [60, 60, 5]];

describe("the camera is congruent with the 3D view", () => {
  describe.each(["perspective", "orthographic"] as Projection[])("%s", (projection) => {
    it.each(VIEWS)("%s: every point lies where the view shows it, to a hundredth of a pixel", (_name, base) => {
      const view = withProjection(base, projection);
      const center: Vec3 = [base.target[0] + 5, base.target[1] - 9, base.target[2] + 2];
      const camera = renderCamera(poseOfView(view, lens), DEFAULT_RENDER_SETUP, { center, radius: 80 });
      let compared = 0;
      for (const p of POINTS) {
        const world: Vec3 = [base.target[0] + p[0], base.target[1] + p[1], base.target[2] + p[2]];
        const seen = worldToScreen(view, lens, world);
        const drawn = projectToPicture(camera, toScene(world, center));
        if (!seen || !drawn) continue;
        expect(((drawn[0] / (lens.width / lens.height) + 1) / 2) * lens.width).toBeCloseTo(seen.x, 2);
        expect(((1 - drawn[1]) / 2) * lens.height).toBeCloseTo(seen.y, 2);
        compared++;
      }
      expect(compared).toBe(POINTS.length);
    });
  });

  it("another shape shows the same height; the frame of the 3D view has its corners at the corners of the picture", () => {
    for (const projection of ["perspective", "orthographic"] as const) {
      const pose = poseOfView(withProjection(VIEWS[0]![1], projection), lens);
      const camera = renderCamera(pose, DEFAULT_RENDER_SETUP, { center: [0, 0, 0], radius: 50 });
      const corners = pictureFrame(pose, 4, 5).map((p) => projectToPicture(camera, toScene(p, [0, 0, 0]))!);
      [[-0.8, -1], [0.8, -1], [0.8, 1], [-0.8, 1]].forEach(([x, y], i) => {
        expect(corners[i]![0]).toBeCloseTo(x!, 9);
        expect(corners[i]![1]).toBeCloseTo(y!, 9);
      });
    }
  });

  it("another lens keeps the size of what is looked at and moves the eye", () => {
    const pose = poseOfView(VIEWS[0]![1], lens);
    const ball = { center: [0, 0, 0] as Vec3, radius: 50 };
    const as = (focalLength?: number) => renderCamera(pose, { blur: 0, ...(focalLength ? { focalLength } : {}) }, ball);
    const beside: Vec3 = pictureFrame(pose, 1, 1)[1];
    for (const mm of [24, 50, 135]) expect(projectToPicture(as(mm), toScene(beside, ball.center))![0]).toBeCloseTo(1, 9);
    expect(as(135).focus).toBeGreaterThan(as(24).focus * 4);
    expect(as(VIEW_FOCAL_LENGTH).focus).toBeCloseTo(as().focus, 12);
    expect(fovOfFocalLength(50)).toBeCloseTo(0.4711, 3);
  });

  it("blur is a lens of some width in perspective and nothing in orthographic", () => {
    const ball = { center: [0, 0, 0] as Vec3, radius: 50 };
    const pose = poseOfView(VIEWS[0]![1], lens);
    expect(renderCamera(pose, { blur: 100 }, ball).aperture).toBeCloseTo(0.4 * 0.04, 9);
    expect(renderCamera(pose, { blur: 0 }, ball).aperture).toBe(0);
    expect(renderCamera({ ...pose, projection: "orthographic" }, { blur: 100 }, ball).aperture).toBe(0);
  });
});

const pose = poseOfView(VIEWS[0]![1], lens);
const snap = (...args: Parameters<typeof takeSnapshot>): SceneSnapshot => takeSnapshot(...args)!;
const floatsAt = (payload: ArrayBuffer, at: { offset: number; byteLength: number }) => new Float32Array(payload, at.offset, at.byteLength / 4);
const uintsAt = (payload: ArrayBuffer, at: { offset: number; byteLength: number }) => new Uint32Array(payload, at.offset, at.byteLength / 4);
const none: FineMeshes = new Map();

describe("the scene", () => {
  const two = modelView(boxView("b1", [0, 0, 0], [40, 40, 20]), boxView("b2", [100, 0, 0], [20, 20, 20]));

  it("is in metres about the middle of what is shown", () => {
    const s = snap(docWith([{ id: "b1" }, { id: "b2" }]), two, pose);
    expect(sceneBounds(s)).toMatchObject({ center: [60, 20, 10], bottom: 0 });
    const { message, payload } = buildScene(s, none, 3);
    expect(message).toMatchObject({ type: "scene", scene: 3, ground: { z: -0.01 } });
    // The first body in the scene: its own points and its place together.
    const m = message.instances[0]!.matrix, p = floatsAt(payload, message.meshes[0]!.positions);
    const xs = Array.from({ length: p.length / 3 }, (_, i) => m[0]! * p[i * 3]! + m[1]! * p[i * 3 + 1]! + m[2]! * p[i * 3 + 2]! + m[3]!);
    expect(Math.min(...xs)).toBeCloseTo(-0.06, 7);
    expect(Math.max(...xs)).toBeCloseTo(-0.02, 7);
  });

  it("leaves hidden bodies out, and is nothing when none is left", () => {
    expect(buildScene(snap(docWith([{ id: "b1", visible: false }, { id: "b2" }]), two, pose), none, 1).message.meshes).toHaveLength(1);
    expect(takeSnapshot(docWith([{ id: "b1", visible: false }, { id: "b2", visible: false }]), two, pose)).toBeNull();
    expect(takeSnapshot(docWith([]), modelView(), pose)).toBeNull();
  });

  it("has a body once and its places as instances, each exactly where the view puts it", () => {
    const turn = [0, 0, Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)];
    const places = [{ body: "b1" }, { body: "b1", at: { move: [200, -50, 7], turn } }].map((p) => p as SceneSnapshot["places"][number]);
    const s = snap(docWith([{ id: "b1" }, { id: "b2" }]), two, pose, places);
    const { message, payload } = buildScene(s, none, 1);
    expect(message.meshes).toHaveLength(1);
    expect(message.instances.map((i) => i.mesh)).toEqual([0, 0]);
    const { center } = sceneBounds(s);
    const p = floatsAt(payload, message.meshes[0]!.positions);
    const m = message.instances[1]!.matrix;
    const original = two.bodies[0]!.mesh.positions;
    for (let i = 0; i < p.length; i += 3) {
      const wanted = toScene(applyPlacement(places[1]!.at!, [original[i]!, original[i + 1]!, original[i + 2]!]), center);
      for (let r = 0; r < 3; r++) expect(m[r * 4]! * p[i]! + m[r * 4 + 1]! * p[i + 1]! + m[r * 4 + 2]! * p[i + 2]! + m[r * 4 + 3]!).toBeCloseTo(wanted[r]!, 6);
    }
  });

  it("keeps its precision far away from the origin", () => {
    const far = modelView(boxView("b1", [400_000, 0, 0], [0.5, 0.5, 0.5]));
    const { message, payload } = buildScene(snap(docWith([{ id: "b1" }]), far, pose), none, 1);
    const p = floatsAt(payload, message.meshes[0]!.positions);
    expect(Math.max(...p) - Math.min(...p)).toBeCloseTo(0.0005, 7);
    expect(Math.abs(message.instances[0]!.matrix[3]!)).toBeLessThan(0.001);
  });

  it("clear glass takes its colour with its thickness and is smooth; what the user made see-through has the colour he sees", () => {
    const appearance = (id: string, over: object) => ({ id, name: id, baseColor: "#808080", metalness: 0, roughness: 0.15, source: "custom" as const, ...over });
    const lookOf = (over: object, transparency?: number) => {
      const doc = docWith([{ id: "b1", appearance: "a", ...(transparency === undefined ? {} : { transparency }) }, { id: "b2" }], { appearances: [appearance("a", over)] });
      return buildScene(snap(doc, two, pose), none, 1).message.looks[0]!;
    };
    const grey = linearColor("#808080").r;
    const glass = lookOf({ source: "library", libraryId: "glass" });
    expect(glass).toMatchObject({ transmission: 1, ior: 1.5, roughness: 0, depth: 0.05, opacity: 1 });
    expect(glass.color.r).toBeCloseTo(grey, 6);
    // A see-through body of it is clearer still.
    expect(lookOf({ source: "library", libraryId: "glass" }, 50).depth).toBeCloseTo(0.1, 9);
    const cover = lookOf({}, 50);
    expect(cover).toMatchObject({ transmission: 1, roughness: 0 });
    expect(cover.depth).toBeUndefined();
    expect(cover.color.r).toBeCloseTo((1 + grey) / 2, 6);
    // Frosted stays frosted, and a solid glossy plastic is no glass.
    expect(lookOf({ source: "library", libraryId: "glass", roughness: 0.6 }).roughness).toBeCloseTo(0.5, 9);
    expect(lookOf({})).toMatchObject({ transmission: 0, roughness: 0.15 });
  });

  it("gives every face its own look, each different one once", () => {
    const appearance = (id: string, baseColor: string, metalness = 0) => ({ id, name: id, baseColor, metalness, roughness: 0.4, source: "custom" as const });
    const doc = docWith(
      [{ id: "b1", appearance: "y1", faceAppearances: [{ face: "f1:side0", appearance: "y2" }] }, { id: "b2", appearance: "y1" }],
      { appearances: [appearance("y1", "#ff0000"), appearance("y2", "#00ff00", 1)] },
    );
    const { message, payload } = buildScene(snap(doc, two, pose), none, 1);
    expect(message.looks).toEqual([
      expect.objectContaining({ color: { r: 1, g: 0, b: 0 }, metalness: 0, roughness: 0.4, opacity: 1 }),
      expect.objectContaining({ color: { r: 0, g: 1, b: 0 }, metalness: 1 }),
    ]);
    expect([...uintsAt(payload, message.meshes[0]!.triangleLooks!)]).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(message.meshes[1]).toMatchObject({ look: 0 });
    expect(message.meshes[1]!.triangleLooks).toBeUndefined();
  });

  it("lets a see-through body be partly not there", () => {
    const { message } = buildScene(snap(docWith([{ id: "b1", transparency: 70 }, { id: "b2" }]), two, pose), none, 1);
    expect(message.looks).toHaveLength(2);
    expect(message.looks[0]!.opacity).toBeCloseTo(0.3, 6);
    expect(message.looks[1]!.opacity).toBe(1);
  });
});

describe("the snapshot", () => {
  it("does not follow what is built, hidden, moved or lit afterwards", () => {
    const store = new DocumentStore(docWith([{ id: "b1" }, { id: "b2" }]));
    const view = modelView(boxView("b1", [0, 0, 0], [40, 40, 20]), boxView("b2", [100, 0, 0], [20, 20, 20]));
    const live = { ...pose, eye: [...pose.eye] as [number, number, number], target: [...pose.target] as [number, number, number] };
    const s = snap(store.getSnapshot(), view, live);
    const before = buildScene(s, none, 1);
    store.commit((d) => withRenderSetup(d, { ...DEFAULT_RENDER_SETUP, mood: "dark" }));
    store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, visible: false, transparency: 50 })) })) }));
    (view as { bodies: unknown[] }).bodies = [boxView("b1", [0, 0, 0], [1, 1, 1])];
    live.eye[0] += 500;
    live.target[2] -= 500;
    const after = buildScene(s, none, 1);
    expect(after.message).toEqual(before.message);
    expect(Buffer.from(after.payload).equals(Buffer.from(before.payload))).toBe(true);
  });

  const answer = (meshKey: string) => {
    const payload = new ArrayBuffer(96);
    new Float32Array(payload, 0, 9).set([0, 0, 0, 10, 0, 0, 0, 10, 0]);
    new Float32Array(payload, 36, 9).set([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    new Uint32Array(payload, 72, 3).set([0, 1, 2]);
    const at = (offset: number, byteLength: number) => ({ offset, byteLength });
    return { message: { meshKey, triangleCount: 1, vertexCount: 3, origin: { x: 0, y: 0, z: 0 }, positions: at(0, 36), normals: at(36, 36), indices: at(72, 12), triangleFace: at(84, 4) }, payload };
  };

  it("takes fine meshes of its own bodies only: one of a newer state is left, the display mesh stands in for it", async () => {
    const s = snap(docWith([{ id: "b1" }, { id: "b2" }]), modelView(boxView("b1", [0, 0, 0], [40, 40, 20]), boxView("b2", [100, 0, 0], [20, 20, 20])), pose);
    const request = vi.fn<(c: { body: string }) => Promise<ReturnType<typeof answer>>>((c) => Promise.resolve(answer(c.body === "b1" ? "b1-key" : "newer")));
    const fine = await fetchFineMeshes(s, { request } as never, none);
    expect([...fine.keys()]).toEqual(["b1-key"]);
    expect(buildScene(s, fine, 1).message.meshes.map((m) => m.triangleCount)).toEqual([1, 12]);
    // The next picture asks only for what it does not have.
    await fetchFineMeshes(s, { request } as never, fine);
    expect(request.mock.calls.map(([c]) => c.body)).toEqual(["b1", "b2", "b2"]);
  });

  it("goes on with the display mesh when the body is gone, and says when the engine failed", async () => {
    const s = snap(docWith([{ id: "b1" }]), modelView(boxView("b1", [0, 0, 0], [40, 40, 20])), pose);
    const refusal = (code: string) => ({ request: () => Promise.reject(new EngineCommandError({ type: "error", replyTo: 1, code, message: code } as never, 1)) }) as never;
    expect((await fetchFineMeshes(s, refusal("unknown_body"), none)).size).toBe(0);
    await expect(fetchFineMeshes(s, refusal("kernel_failed"), none)).rejects.toThrow("kernel_failed");
    const stop = new AbortController();
    stop.abort();
    await expect(fetchFineMeshes(s, refusal("unknown_body"), none, { signal: stop.signal })).rejects.toThrow("abort");
  });
});

describe("the light", () => {
  const of = (over: object = {}) => lightOf({ ...DEFAULT_RENDER_SETUP, ...over }, 0.1, -0.02);

  it("is four different moods whose lamps shine at the bodies from above the ground", () => {
    const seen = new Set<string>();
    for (const mood of ["studio", "window", "evening", "dark"]) {
      const { light, ground } = of({ mood });
      seen.add(JSON.stringify(light));
      expect(light.lamps.length).toBeGreaterThan(0);
      for (const { center: c, right: r, up: u } of light.lamps) {
        expect(c.z).toBeGreaterThan(ground.z);
        const out = [r.y * u.z - r.z * u.y, r.z * u.x - r.x * u.z, r.x * u.y - r.y * u.x];
        expect(out[0]! * c.x + out[1]! * c.y + out[2]! * c.z).toBeGreaterThan(0);
      }
    }
    expect(seen.size).toBe(4);
  });

  it("turns, gets brighter, softer without more light, and warmer", () => {
    const [plain] = of().light.lamps;
    const turned = of({ direction: 90 }).light.lamps[0]!;
    expect([turned.center.x, turned.center.y]).toEqual([expect.closeTo(-plain!.center.y, 9), expect.closeTo(plain!.center.x, 9)]);
    expect(of({ brightness: 60 }).light.lamps[0]!.radiance.g).toBeCloseTo(plain!.radiance.g * 2, 9);
    const soft = of({ shadow: 100 }).light.lamps[0]!;
    expect(soft.width).toBeGreaterThan(plain!.width * 2);
    expect(soft.width * soft.height * soft.radiance.g).toBeCloseTo(plain!.width * plain!.height * plain!.radiance.g, 9);
    const warm = of({ warmth: 100 }).light.lamps[0]!.radiance;
    expect(warm.r).toBeGreaterThan(plain!.radiance.r);
    expect(warm.b).toBeLessThan(plain!.radiance.b);
  });

  it("mirrors in every mood when it is wanted and in none by itself", () => {
    for (const mood of RENDER_MOODS) {
      expect(of({ mood }).ground.mirror).toBe(false);
      // A smoother ground would show a mirror image without being asked for one.
      expect(of({ mood }).ground.roughness).toBeGreaterThanOrEqual(0.3);
      expect(of({ mood, mirror: true }).ground).toMatchObject({ mirror: true, roughness: 0.15 });
    }
  });

  it("mirrors only where there is a ground", () => {
    expect(of({ mirror: true }).ground).toMatchObject({ mirror: true, transparent: false });
    expect(of({ mirror: true, transparent: true }).ground).toMatchObject({ mirror: false, transparent: true });
    expect(linearColor("#ffffff")).toEqual({ r: 1, g: 1, b: 1 });
  });
});

describe("the light of a glowing part", () => {
  it("a large surface keeps what is set, a small one gives off as much light as a surface of the reference size, at most a hundred times brighter", () => {
    expect(glowBoost(1_000_000, 1000)).toBe(1);
    expect(glowBoost(500_000, 1000)).toBe(1);
    expect(glowBoost(25_000, 1000)).toBe(20);
    expect(glowBoost(1, 1000)).toBe(100);
    expect(glowBoost(0, 1000)).toBe(100);
    // The same lamp in another size looks the same.
    expect(glowBoost(250, 100)).toBe(glowBoost(25_000, 1000));
  });

  const diode = (key: string, x: number): GlowingPart => ({ key, area: 150, min: [x, 0, 0], max: [x + 5, 5, 5] });

  it("parts that lie close together are one lamp and share its light: sixty diodes of a strip do not light sixty times as much", () => {
    const strip = Array.from({ length: 60 }, (_, i) => diode(`b${i}`, i * 16));
    const boosts = glowBoosts(strip, 600);
    expect(new Set(boosts.values())).toEqual(new Set([glowBoost(60 * 150, 600)]));
    expect(boosts.get("b0")! * 60 * 150).toBeCloseTo(glowBoost(150 * 60, 600) * 150 * 60, 6);
  });

  it("lamps far from each other do not touch each other", () => {
    const boosts = glowBoosts([diode("a", 0), diode("b", 1000)], 600);
    expect(boosts.get("a")).toBe(glowBoost(150, 600));
    expect(boosts.get("b")).toBe(glowBoost(150, 600));
  });

  it("a part standing in two lamps takes the smaller boost", () => {
    const boosts = glowBoosts([diode("a", 0), diode("b", 10), diode("a", 2000)], 600);
    expect(boosts.get("a")).toBe(glowBoost(300, 600));
  });
});

describe("pictures on surfaces", () => {
  const at = (checksum: string) => ({ checksum: checksum.repeat(64), type: "png" as const, width: 4, height: 2, bytes: 100 });
  const wood = { color: at("a"), roughness: at("b"), height: at("a"), tileWidth: 200, tileHeight: 100, rotation: 30, relief: 0.5 };
  const doc = docWith([{ id: "b1", appearance: "y1" }, { id: "b2", faceAppearances: [{ face: "f1:side0", appearance: "y2" }] }], {
    appearances: [
      { id: "y1", name: "Holz", baseColor: "#a07040", metalness: 0, roughness: 0.6, source: "custom", texture: wood, clearcoat: 0.5 },
      { id: "y2", name: "Lampe", baseColor: "#ffffff", metalness: 0, roughness: 0.6, source: "custom", glow: { color: "#ff0000", strength: 3 } },
      { id: "y3", name: "Unbenutzt", baseColor: "#ffffff", metalness: 0, roughness: 0.6, source: "custom", texture: { ...wood, color: at("c") } },
    ],
  });
  const pixels = drawn(4, 2, (x, y) => [Math.round(x * 200), Math.round(y * 200), 7]);
  const s = snap(doc, modelView(boxView("b1", [10, 20, 30], [40, 60, 80]), boxView("b2", [100, 0, 0], [10, 10, 10])), pose);

  it("asks only for those that are shown", () => {
    expect([...picturesIn(s)].sort()).toEqual(["a".repeat(64), "b".repeat(64)]);
  });

  it("go to the picture program as raw pixels, each use once, in metres, with the place of the mesh in its body", () => {
    const { message, payload } = buildScene(s, none, 1, new Map([["a".repeat(64), pixels], ["b".repeat(64), pixels]]));
    expect(message.textures.map((t) => [t.kind, t.width, t.height, t.pixels.byteLength])).toEqual([["color", 4, 2, 32], ["value", 4, 2, 8], ["value", 4, 2, 8]]);
    const { offset, byteLength } = message.textures[0]!.pixels;
    expect([...new Uint8Array(payload, offset, byteLength)]).toEqual([...pixels.rgba]);
    const wooden = message.looks[message.meshes[0]!.look]!;
    expect(wooden).toMatchObject({ surface: { color: 0, roughness: 1, height: 2, tileWidth: 0.2, tileHeight: 0.1, rotation: 30, relief: 0.0005 }, coat: { weight: 0.5 } });
    expect(message.meshes[0]!.origin).toEqual({ x: 0.03, y: 0.05, z: 0.07 });
    expect(message.meshes[1]).not.toHaveProperty("origin");
    // One side of the small box glows (100 mm²): small beside the scene, so it is made brighter.
    const boost = glowBoost(100, sceneBounds(s).radius);
    expect(boost).toBeGreaterThan(1);
    const { glow } = message.looks.find((l) => l.glow)!;
    expect(glow!.r).toBeCloseTo(3 * boost, 6);
    expect(glow).toMatchObject({ g: 0, b: 0 });
  });

  it("too many pixels are refused before anything is made of them", () => {
    const touched = vi.fn<() => Uint8Array>(() => new Uint8Array(4)), large = { width: 4096, height: 4096, get rgba() { return touched(); } };
    const names = Array.from({ length: 9 }, (_, i) => String(i));
    const crowded = docWith([{ id: "b1", appearance: "y0", faceAppearances: names.slice(1).map((n) => ({ face: `f1:side${n}`, appearance: `y${n}` })) }], {
      appearances: names.map((n) => ({ id: `y${n}`, name: n, baseColor: "#ffffff", metalness: 0, roughness: 0.6, source: "custom", texture: { color: at(n), tileWidth: 1, tileHeight: 1, rotation: 0 } })),
    });
    const view = boxView("b1", [0, 0, 0], [10, 10, 10]), faces = names.slice(1).map((n, i) => ({ ...view.faces[0]!, faceId: i, name: `f1:side${n}` }));
    expect(() => buildScene(snap(crowded, modelView({ ...view, faces }), pose), none, 1, new Map(names.map((n) => [n.repeat(64), large])))).toThrow(/scene\.textures.*pixels together/);
    expect(touched).not.toHaveBeenCalled();
  });

  it("the strength goes along and lowers the height, at none the pictures stay away; without edges the pixels are other ones", () => {
    const pictures = new Map([["a".repeat(64), pixels], ["b".repeat(64), pixels]]);
    const lookWith = (over: object) => {
      const { message, payload } = buildScene(snap({ ...doc, appearances: doc.appearances!.map((a) => (a.id === "y1" ? { ...a, texture: { ...wood, ...over } } : a)) }, modelView(boxView("b1", [10, 20, 30], [40, 60, 80])), pose), none, 1, pictures);
      return { look: message.looks[message.meshes[0]!.look]!, message, payload };
    };
    expect(lookWith({}).look.surface).toMatchObject({ strength: 1, relief: 0.0005 });
    expect(lookWith({ strength: 0.5 }).look.surface).toMatchObject({ strength: 0.5, relief: 0.00025 });
    const gone = lookWith({ strength: 0 });
    expect([gone.look.surface, gone.message.textures.length]).toEqual([undefined, 0]);
    const { message, payload } = lookWith({ seamless: true }), { offset, byteLength } = message.textures[0]!.pixels;
    expect([...new Uint8Array(payload, offset, byteLength)]).toEqual([...seamlessPixels(pixels).rgba]);
  });

  it("one that is not there leaves the plain value of its surface", () => {
    const { message } = buildScene(s, none, 1, new Map([["b".repeat(64), pixels]]));
    expect(message.looks[message.meshes[0]!.look]!.surface).toMatchObject({ roughness: 0, relief: 0 });
    expect(message.looks[message.meshes[0]!.look]!.surface).not.toHaveProperty("color");
    expect(buildScene(s, none, 1).message.textures).toEqual([]);
  });

  it("the sums are checked: bytes, kinds, pixels", () => {
    const { message } = buildScene(s, none, 1, new Map([["a".repeat(64), pixels], ["b".repeat(64), pixels]]));
    const broken = (change: (m: typeof message) => unknown) => () => {
      const m = structuredClone(message);
      change(m);
      checkScene(m);
    };
    expect(broken(() => 0)).not.toThrow();
    expect(broken((m) => (m.textures[0]!.width = 5))).toThrow(/bytes instead of/);
    expect(broken((m) => (m.looks[m.meshes[0]!.look]!.surface!.color = 1))).toThrow(/of the kind color/);
    expect(broken((m) => (m.looks[m.meshes[0]!.look]!.surface!.height = 9))).toThrow(/of the kind value/);
    expect(broken((m) => (m.textures = Array.from({ length: 9 }, () => ({ width: 4096, height: 4096, kind: "value" as const, pixels: { offset: 0, byteLength: 4096 * 4096 } }))))).toThrow(/pixels together/);
  });
});

// The shaders of the 3D view as three.js makes them, without a graphics card: a body is drawn by its own material and, for its shadow, by one of three.js that takes over
// the colour of the body's. Every one of them has to be made in every order; a shader that cannot be made is replaced by a plain one and told as an error.
import { describe, expect, it } from "vitest";
import { lights, uniform } from "three/tsl";
import * as THREE from "three/webgpu";
import { BodyBatches } from "../../../app/src/viewport/three-batch.ts";
import { BodyMaterial, type ToneUniforms } from "../../../app/src/viewport/three-body-material.ts";
import { makeRoomUniforms } from "../../../app/src/viewport/three-glass.ts";
import { disposeGlassShadowLight, makeGlassShadowLight } from "../../../app/src/viewport/three-glass-shadow.ts";
import type { SurfaceMaps } from "../../../app/src/viewport/three-surface.ts";
import { PhotoSurroundings } from "../../../app/src/viewport/three-surroundings.ts";

interface Built { fragmentShader: string; updateNodes: { isMaterialReferenceNode?: boolean; updateReference(state: object): unknown; update(state: object): void }[]; build(): void }
interface Inside {
  backend: { createNodeBuilder(object: THREE.Object3D, renderer: unknown): Built };
  _getShadowNodes(material: THREE.Material): { colorNode: THREE.Node | null };
}

const canvas = { addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined, style: {}, width: 1, height: 1 };
const renderer = new THREE.WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement });
// What a builder asks the graphics card about.
Object.assign(renderer, { hasFeature: () => false, hasCompatibility: () => true, _bindings: undefined });
const inside = renderer as unknown as Inside;

const tone: ToneUniforms = { enabled: uniform(1), exposure: uniform(1) };
// Without a light no shader would ask which way a surface faces, and that is what the slope is for.
const room = makeRoomUniforms(), lightsNode = lights([new THREE.HemisphereLight()]);
const dot = (): THREE.DataTexture => new THREE.DataTexture(new Uint8Array(4), 1, 1);
const maps = (change: Partial<SurfaceMaps> = {}): SurfaceMaps => ({ color: dot(), roughness: dot(), slope: dot(), tiling: { cos: 1, sin: 0, across: 1, up: 1 }, relief: 1, strength: 1, ...change });
function bodyMaterial(surface: SurfaceMaps | null): BodyMaterial {
  const m = new BodyMaterial(tone, room, lightsNode, { color: "#808080" });
  m.setSurface(surface, 0, null);
  return m;
}

function shaderOf(material: THREE.Material, geometry: THREE.BufferGeometry = new THREE.BoxGeometry()): Built {
  const builder = inside.backend.createNodeBuilder(new THREE.Mesh(geometry, material), renderer);
  Object.assign(builder, { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), material, lightsNode, fogNode: null, environmentNode: null, clippingContext: null });
  builder.build();
  return builder;
}
/** The material the shadow of a body is drawn with, as Renderer.renderObject puts it together. */
function shadowOf(material: THREE.Material): THREE.NodeMaterial {
  const m = Object.assign(new THREE.NodeMaterial(), { isShadowPassMaterial: true });
  const { colorNode } = inside._getShadowNodes(material);
  if (colorNode) m.colorNode = colorNode as typeof m.colorNode;
  return m;
}
/** What drawing does to the nodes of a shader: they read the material that is drawn. */
const draw = (shader: Built, material: THREE.Material): void => {
  for (const n of shader.updateNodes) {
    if (!n.isMaterialReferenceNode) continue;
    n.updateReference({ material });
    n.update({ material });
  }
};
const picturesIn = ({ fragmentShader }: Built): number => fragmentShader.match(/: texture_2d<f32>/g)?.length ?? 0;
/** What the light of a body reads in any case (a table of three.js). */
const ALWAYS = picturesIn(shaderOf(bodyMaterial(null)));

describe("the shaders of a body with pictures", () => {
  it("its shadow needs none of the pictures, whatever was made or drawn before", () => {
    const material = bodyMaterial(maps()), shadow = shadowOf(material);
    expect(picturesIn(shaderOf(shadow)), "before the body itself").toBe(0);
    const seen = shaderOf(material);
    expect(picturesIn(seen)).toBe(ALWAYS + 3);
    draw(seen, material);
    const thrown = shaderOf(shadow);
    expect(picturesIn(thrown), "after it").toBe(0);
    draw(thrown, shadow);
    expect(picturesIn(shaderOf(bodyMaterial(maps()))), "another body after the shadow").toBe(ALWAYS + 3);
  });

  it("a body that lost its pictures leaves nothing behind for the next one", () => {
    const material = bodyMaterial(maps());
    draw(shaderOf(material), material);
    material.setSurface(null, 0, null);
    expect(picturesIn(shaderOf(material))).toBe(ALWAYS);
    expect(picturesIn(shaderOf(shadowOf(material)))).toBe(0);
    for (const [surface, pictures] of [[maps({ roughness: null, slope: null }), 1], [maps({ color: null }), 2], [maps({ color: null, roughness: null }), 1]] as const) {
      const next = bodyMaterial(surface);
      expect(picturesIn(shaderOf(next))).toBe(ALWAYS + pictures);
      expect(picturesIn(shaderOf(shadowOf(next)))).toBe(0);
    }
  });

  it("the same for bodies in a chunk", () => {
    const chunkOf = (surface: SurfaceMaps | null): THREE.Mesh<THREE.BufferGeometry, BodyMaterial> => {
      const batches = new BodyBatches<{ id: number }>({ tone, room, lights: lightsNode, parameters: {}, lineOrder: 1, hiddenLineOrder: 0 });
      const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
      batches.want([0, 1, 2].map((id) => ({
        body: { id },
        bounds: { min: [0, 0, 0], max: [1, 1, 0] },
        mesh: { positions, normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]), materials: [bodyMaterial(surface)], slotOf: null, shape: [positions], cut: false },
        edges: null,
        outlines: null,
      })));
      batches.build(Infinity);
      return batches.group.children.find((c): c is THREE.Mesh<THREE.BufferGeometry, BodyMaterial> => (c as Partial<THREE.Mesh>).geometry?.getAttribute("hcRow") !== undefined)!;
    };
    const plain = chunkOf(null), pictured = chunkOf(maps());
    const seen = (c: typeof plain): number => picturesIn(shaderOf(c.material, c.geometry)), thrown = (c: typeof plain): number => picturesIn(shaderOf(shadowOf(c.material), c.geometry));
    expect(seen(pictured)).toBe(seen(plain) + 3);
    expect(thrown(pictured)).toBeLessThanOrEqual(thrown(plain));
  });
});

describe("the light of the sky", () => {
  it("is spread over a body and not mirrored in it", () => {
    const { fragmentShader } = shaderOf(bodyMaterial(null));
    expect(fragmentShader).toMatch(/\birradiance = \( irradiance \+/);
    expect(fragmentShader).not.toMatch(/\bradiance = \( radiance \+/);
  });
});

describe("the shadow of glass", () => {
  it("has a colour in its map, which holds how much light is taken away", () => {
    const light = makeGlassShadowLight();
    const node = (light.shadow as unknown as { shadowNode: { setupRenderTarget(shadow: THREE.LightShadow, builder: object): { shadowMap: THREE.RenderTarget } } }).shadowNode;
    const { shadowMap } = node.setupRenderTarget(light.shadow, { renderer, createRenderTarget: (width: number, height: number, options: object) => new THREE.RenderTarget(width, height, options) });
    expect(shadowMap.textures).toHaveLength(1);
    expect(shadowMap.texture.format).toBe(THREE.RGBAFormat);
    shadowMap.dispose();
    disposeGlassShadowLight(light);
  });
});

describe("the background of a picture of one's own", () => {
  it("reads the picture itself and nothing of the material it is drawn with", () => {
    const photo = new PhotoSurroundings({ width: 2, height: 1, data: new Uint16Array(8) });
    const background = (): THREE.NodeMaterial => Object.assign(new THREE.NodeMaterial(), { colorNode: photo.background });
    const first = shaderOf(background());
    expect(picturesIn(first)).toBe(1);
    expect(first.updateNodes.filter((n) => n.isMaterialReferenceNode && !["opacity"].includes((n as unknown as { property: string }).property))).toEqual([]);
    // After the light of another picture and after a lost graphics card.
    photo.forgetDevice();
    expect(picturesIn(shaderOf(background()))).toBe(1);
    photo.dispose();
  });
});

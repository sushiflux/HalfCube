// The light shadow a body of glass throws on the ground. Glass takes little light away, so it must not be in the shadow map of the solid bodies, where every body is
// as dark as the next. It has a map of its own, from the same light: not the depth but the share of the light that is taken away, summed up over the surfaces the
// light passes. The ground takes both maps together. The second map and its light exist only while there is glass; without it the ground is drawn as if this file
// were not there.
import * as THREE from "three/webgpu";
import { attribute, float, mix, reference, texture, uniform, vec2, vec4 } from "three/tsl";
import type { GlassShadow } from "./glass.ts";
import { EDGE_ATTRIBUTE } from "./three-glass.ts";

type FloatNode = THREE.Node<"float">;
type Vec2Node = THREE.Node<"vec2">;

/** Where a mesh keeps the shadow it throws as glass; a mesh without it is not in the map. */
const SHADOW_KEY = "hcGlassShadow";

/** Makes a mesh throw the shadow of glass (null: not any more). Its geometry needs the cut edges (EDGE_ATTRIBUTE). */
export function setGlassCaster(mesh: THREE.Mesh, shadow: GlassShadow | null): void {
  if (shadow) mesh.userData[SHADOW_KEY] = shadow;
  else delete mesh.userData[SHADOW_KEY];
}

const shadowOf = (object: THREE.Object3D): GlassShadow | undefined => object.userData[SHADOW_KEY] as GlassShadow | undefined;

/** What the shadow filter of three.js's ShadowNode hands over (its types leave the method out). */
interface FilterInputs {
  shadowTexture: THREE.Texture;
  shadowCoord: THREE.Node<"vec3">;
  shadow: THREE.DirectionalLightShadow;
}

/** The soft edge: nine samples in a square, the middle ones counting more. */
const TAPS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y, share: ((2 - Math.abs(x)) * (2 - Math.abs(y))) / 16 })));

class GlassShadowNode extends THREE.ShadowNode {
  private material: THREE.NodeMaterial | null = null;

  override getShadowMaterial(): THREE.NodeMaterial {
    if (this.material) return this.material;
    const m = new THREE.NodeMaterial();
    // One program for all bodies: what differs is read from the mesh being drawn.
    const value = (key: keyof GlassShadow): FloatNode => uniform(0).onObjectUpdate(({ object }) => (object ? (shadowOf(object)?.[key] ?? 0) : 0));
    m.colorNode = vec4(0, 0, 0, mix(value("face"), value("edge"), attribute<"float">(EDGE_ATTRIBUTE, "float")));
    (m as unknown as { isShadowPassMaterial: boolean }).isShadowPassMaterial = true;
    m.name = "GlassShadowMaterial";
    m.fog = false;
    m.depthTest = false;
    m.depthWrite = false;
    m.forceSinglePass = true;
    // Two surfaces that take a and b away take 1 - (1 - a)(1 - b) together.
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.material = m;
    return m;
  }

  override disposeShadowMaterial(): void {
    this.material?.dispose();
    this.material = null;
  }

  override getShadowRenderObjectFunction(renderer: THREE.Renderer): ReturnType<THREE.ShadowNode["getShadowRenderObjectFunction"]> {
    return (object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId) => {
      if (shadowOf(object)) renderer.renderObject(object, scene, camera, geometry, material, group as unknown as Parameters<THREE.Renderer["renderObject"]>[5], lightsNode, clippingContext, passId);
    };
  }

  /** The map of this light is its colour: three.js gives a shadow map none unless the shadows of the whole view let coloured light through. */
  setupRenderTarget(shadow: THREE.DirectionalLightShadow, builder: unknown): { shadowMap: THREE.RenderTarget; depthTexture: THREE.DepthTexture } {
    const { width, height } = shadow.mapSize, depthTexture = new THREE.DepthTexture(width, height);
    const shadowMap = (builder as { createRenderTarget: (w: number, h: number, options: object) => THREE.RenderTarget }).createRenderTarget(width, height, { count: 1, depthTexture });
    shadowMap.texture.name = "Glass shadow";
    return { shadowMap, depthTexture };
  }

  /** The light that is left at a place of the ground. Nothing that receives the shadow lies before the glass, so no depth is compared. */
  setupShadowFilter(_builder: unknown, { shadowTexture, shadowCoord, shadow }: FilterInputs): FloatNode {
    const size = reference("mapSize", "vec2", shadow) as unknown as Vec2Node, radius = reference("radius", "float", shadow) as unknown as FloatNode;
    const step = vec2(radius).div(size) as unknown as Vec2Node;
    let taken = float(0) as unknown as FloatNode;
    for (const t of TAPS) taken = taken.add(texture(shadowTexture, shadowCoord.xy.add(step.mul(vec2(t.x, t.y)))).a.mul(t.share));
    const inside = shadowCoord.x.greaterThanEqual(0).and(shadowCoord.x.lessThanEqual(1)).and(shadowCoord.y.greaterThanEqual(0)).and(shadowCoord.y.lessThanEqual(1));
    return inside.select(float(1).sub(taken), float(1));
  }
}

/** A second light like the one of the ground shadow, for bodies of glass alone. */
export function makeGlassShadowLight(): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight(new THREE.Color().setScalar(1), 1);
  light.castShadow = true;
  light.shadow.autoUpdate = false;
  light.shadow.bias = 0;
  light.shadow.normalBias = 0;
  (light.shadow as THREE.DirectionalLightShadow & { shadowNode?: THREE.Node }).shadowNode = new GlassShadowNode(light, null);
  return light;
}

/** Frees the light and its map. */
export function disposeGlassShadowLight(light: THREE.DirectionalLight): void {
  (light.shadow as THREE.DirectionalLightShadow & { shadowNode?: THREE.Node }).shadowNode?.dispose();
  light.shadow.dispose();
  light.dispose();
}

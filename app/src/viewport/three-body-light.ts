// The light of body surfaces (three-body-material.ts): three.js's physically based lighting model with the soft light and the ambient occlusion in the form the looks
// and the themes are tuned to. Three things differ from three.js's own terms:
//  - the light of the sky (HemisphereLight) is spread over a body and not mirrored in it: what a surface mirrors is its environment alone;
//  - the light a rough surface scatters more than once comes from all of the environment and not from the mirrored direction;
//  - ambient occlusion darkens by its plain value, light and metallic surfaces as much as dark ones.
import * as THREE from "three/webgpu";
import { diffuseColor, diffuseContribution, metalness, mix, normalView, positionViewDirection, roughness, specularColorBlended, specularF90 } from "three/tsl";

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;
type Vec3Var = Vec3Node & { addAssign(v: Vec3Node): void; mulAssign(v: FloatNode): void; assign(v: Vec3Node): void; toVar(): Vec3Var };

interface LightContext {
  irradiance: Vec3Var;
  radiance: Vec3Node;
  ambientOcclusion: FloatNode;
  reflectedLight: { indirectDiffuse: Vec3Var; indirectSpecular: Vec3Var };
  lightingModel: unknown;
}
const contextOf = (builder: THREE.NodeBuilder): LightContext => (builder as unknown as { context: LightContext }).context;

/** What PhysicalLightingModel works out for its own terms and this model reads (PhysicalLightingModel.start). */
interface Shared {
  /** The scale and the bias of the mirrored light at this angle and roughness. */
  dfg: THREE.Node<"vec2">;
  /** The share of the light that mirroring takes from a surface that is not metallic, scattered once and more often. */
  totalScatteringDielectric: Vec3Node;
  computeMultiscattering(specularF90: FloatNode, f0: Vec3Node): Vec3Node;
  clearcoatSpecularIndirect: Vec3Var | null;
}

export class BodyLightingModel extends THREE.PhysicalLightingModel {
  /** The part of the irradiance that comes from the environment; null: the surface has none. */
  environmentIrradiance: Vec3Node | null = null;

  /** Called for the light of the sky. */
  override indirectRadiance(): void {}

  override indirectDiffuse(builder: THREE.NodeBuilder): void {
    const { irradiance, ambientOcclusion, reflectedLight } = contextOf(builder);
    const { totalScatteringDielectric } = this as unknown as Shared;
    const light = irradiance.mul(ambientOcclusion).mul(diffuseContribution).mul(1 / Math.PI) as unknown as Vec3Node;
    reflectedLight.indirectDiffuse.addAssign(light.mul(totalScatteringDielectric.oneMinus()) as unknown as Vec3Node);
  }

  override indirectSpecular(builder: THREE.NodeBuilder): void {
    super.indirectSpecular(builder);
    if (!this.environmentIrradiance) return;
    // super took all of the scattered light from the mirrored direction; the part scattered more than once changes to the light from everywhere.
    const { radiance, reflectedLight } = contextOf(builder);
    const shared = this as unknown as Shared;
    const all = mix(shared.totalScatteringDielectric, shared.computeMultiscattering(specularF90, diffuseColor.rgb), metalness) as unknown as Vec3Node;
    const once = specularColorBlended.mul(shared.dfg.x).add(specularF90.mul(shared.dfg.y)) as unknown as Vec3Node;
    reflectedLight.indirectSpecular.addAssign(all.sub(once).mul(this.environmentIrradiance.mul(1 / Math.PI).sub(radiance)) as unknown as Vec3Node);
  }

  /** The occlusion of the mirrored light (the diffuse light has its own in indirectDiffuse): by the angle and the roughness, as in three.js; a clear coat takes the plain value. */
  override ambientOcclusion(builder: THREE.NodeBuilder): void {
    const { ambientOcclusion: ao, reflectedLight } = contextOf(builder);
    (this as unknown as Shared).clearcoatSpecularIndirect?.mulAssign(ao);
    const facing = normalView.dot(positionViewDirection).clamp();
    const sharpness = roughness.mul(-16).oneMinus().negate().exp2();
    reflectedLight.indirectSpecular.mulAssign(ao.sub(facing.add(ao).pow(sharpness).oneMinus()).clamp() as unknown as FloatNode);
  }
}

/** The environment of a body: as three.js, and the lighting model learns how much of the soft light came from it, whatever the order of the lights. */
export class BodyEnvironmentNode extends THREE.EnvironmentNode {
  static get type(): string {
    return "BodyEnvironmentNode";
  }

  override setup(builder: THREE.NodeBuilder): undefined {
    const { irradiance, lightingModel } = contextOf(builder);
    const before = irradiance.toVar();
    super.setup(builder);
    (lightingModel as BodyLightingModel).environmentIrradiance = (irradiance.sub(before) as unknown as Vec3Var).toVar();
    return undefined;
  }
}

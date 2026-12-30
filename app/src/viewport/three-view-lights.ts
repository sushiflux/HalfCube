// Draws the lamps (view-lights.ts) on the bodies. One node goes through a list of numbers, so another number of lamps or a moved one makes no new shader; only the
// first lamp and the end of the last one do. Without lamps the node is not part of any material.
import * as THREE from "three/webgpu";
import { float, int, Loop, positionView, renderGroup, select, smoothstep, uniform, uniformArray, vec3 } from "three/tsl";
import { MAX_VIEW_LIGHTS, type ViewLight } from "./view-lights.ts";

const SHAPES = { ball: 0, cone: 1, flat: 2 } as const;

interface LightingContext {
  positionView?: THREE.Node<"vec3">;
  lightingModel: { direct(input: object, builder: unknown): void };
  reflectedLight: { directDiffuse: THREE.Node<"vec3">; directSpecular: THREE.Node<"vec3"> };
}

/** Among the lights of a material (THREE.LightsNode.setLights). */
export class ViewLightsNode extends THREE.Node {
  static get type(): string {
    return "ViewLightsNode";
  }

  private lights: readonly ViewLight[] = [];
  /** Where the eye is in the world: the view draws everything relative to it (render-origin.ts). */
  private readonly eye: () => { x: number; y: number; z: number };
  // Position and spread; direction and shape; light and the edge of the cone; where the cone is whole.
  private readonly places = Array.from({ length: MAX_VIEW_LIGHTS }, () => new THREE.Vector4());
  private readonly directions = Array.from({ length: MAX_VIEW_LIGHTS }, () => new THREE.Vector4());
  private readonly colours = Array.from({ length: MAX_VIEW_LIGHTS }, () => new THREE.Vector4());
  private readonly wholes = Array.from({ length: MAX_VIEW_LIGHTS }, () => new THREE.Vector4());
  private readonly placeNode = uniformArray(this.places, "vec4").setGroup(renderGroup);
  private readonly directionNode = uniformArray(this.directions, "vec4").setGroup(renderGroup);
  private readonly colourNode = uniformArray(this.colours, "vec4").setGroup(renderGroup);
  private readonly wholeNode = uniformArray(this.wholes, "vec4").setGroup(renderGroup);
  private readonly count = uniform(0, "int").setGroup(renderGroup);

  constructor(eye: () => { x: number; y: number; z: number }) {
    super("void");
    this.eye = eye;
    this.updateType = THREE.NodeUpdateType.RENDER;
  }

  override isCacheable(): boolean {
    return false;
  }

  set(lights: readonly ViewLight[]): void {
    this.lights = lights.slice(0, MAX_VIEW_LIGHTS);
  }

  override update({ camera }: THREE.NodeFrame): undefined {
    if (!camera) return;
    const { x, y, z } = this.eye(), point = new THREE.Vector3();
    this.count.value = this.lights.length;
    this.lights.forEach((light, i) => {
      point.set(light.position[0] - x, light.position[1] - y, light.position[2] - z).applyMatrix4(camera.matrixWorldInverse);
      this.places[i]!.set(point.x, point.y, point.z, light.spread);
      point.set(...light.direction).transformDirection(camera.matrixWorldInverse);
      this.directions[i]!.set(point.x, point.y, point.z, SHAPES[light.shape]);
      this.colours[i]!.set(...light.intensity, light.edge);
      this.wholes[i]!.x = light.whole;
    });
    return undefined;
  }

  override setup(builder: THREE.NodeBuilder): undefined {
    const { lightingModel, reflectedLight, ...context } = (builder as unknown as { context: LightingContext }).context;
    const surface = context.positionView ?? positionView;
    const diffuse = vec3(0).toVar(), specular = vec3(0).toVar();
    Loop({ start: int(0), end: this.count, type: "int" }, ({ i }) => {
      const at = (list: THREE.Node): THREE.Node<"vec4"> => (list as THREE.UniformArrayNode<"vec4">).element(i);
      const place = at(this.placeNode), aim = at(this.directionNode), colour = at(this.colourNode), whole = at(this.wholeNode).x;
      const way = place.xyz.sub(surface).toVar(), lightDirection = way.normalize().toVar();
      const ahead = lightDirection.dot(aim.xyz).negate().toVar(), shape = aim.w;
      const part = select(shape.lessThan(0.5), float(1), select(shape.lessThan(1.5), smoothstep(colour.w, whole, ahead), ahead.max(0)));
      const lightColor = colour.xyz.mul(part).div(way.dot(way).add(place.w).max(1e-9)).toVar();
      lightingModel.direct({ lightDirection, lightColor, lightNode: { light: {}, shadowNode: null }, reflectedLight: { directDiffuse: diffuse, directSpecular: specular } }, builder);
    });
    (reflectedLight.directDiffuse as unknown as { addAssign(v: unknown): void }).addAssign(diffuse);
    (reflectedLight.directSpecular as unknown as { addAssign(v: unknown): void }).addAssign(specular);
    return undefined;
  }
}

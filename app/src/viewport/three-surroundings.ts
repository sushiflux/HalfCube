// A picture of the surroundings in the 3D view (PictureLook.photo): it lights the bodies and is mirrored in them, softened as three.js does it for any environment, and
// it is seen behind them. The view is not the rendered picture: a small sun gives no sharp shadow here.
//
// The picture is seen as a perspective camera sees it, also in an orthographic view: all lines of sight are parallel there, so the whole background would be one point
// of the picture. A rendered picture does the same (render/src/surroundings.cpp).
import * as THREE from "three/webgpu";
import { equirectUV, float, max, min, mix, screenUV, select, texture, uniform, vec3, vec4 } from "three/tsl";
import { quatAxisAngle, quatMultiply, quatRotate, type Quat } from "./rotation.ts";
import type { PicturePhoto } from "./types.ts";

type Vec3Node = THREE.Node<"vec3">;

/** three.js has the middle of such a picture towards +X, its right half towards +Z and its top towards +Y; here they are +Y, +X and +Z. */
const AXES: Quat = [0.5, 0.5, 0.5, 0.5];

/** How the axes three.js has for a picture lie in the view. `sky`: how the document lies in it. */
export const photoTurn = (rotation: number, sky: Quat): Quat => quatMultiply(sky, quatMultiply(quatAxisAngle([0, 0, 1], rotation), AXES));

/** The turn that undoes this one. */
const back = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];

/** `toned` of render/tone.ts on the GPU: the whole curve of a rendered picture, so what is seen of the photo has the colours it has there. */
function tonedNode(rgb: Vec3Node): Vec3Node {
  const start = 0.8 - 0.04, d = 1 - start;
  const low = min(rgb.x, min(rgb.y, rgb.z));
  const c = rgb.sub(select(low.lessThan(0.08), low.sub(low.mul(low).mul(6.25)), float(0.04)));
  const peak = max(c.x, max(c.y, c.z));
  const pressed = float(1).sub(float(d * d).div(peak.add(d - start)));
  const white = float(1).sub(float(1).div(peak.sub(pressed).mul(0.15).add(1)));
  return select(peak.lessThan(start), c, mix(c.mul(pressed.div(max(peak, 1e-6))), vec3(pressed, pressed, pressed), white)) as Vec3Node;
}

export class PhotoSurroundings {
  private readonly source: THREE.DataTexture;
  private target: THREE.RenderTarget | null = null;
  /** The directions of the view in the axes of the picture: ahead, and from the middle of the canvas to its right and upper edge. */
  private readonly ahead = uniform(new THREE.Vector3());
  private readonly right = uniform(new THREE.Vector3());
  private readonly up = uniform(new THREE.Vector3());
  private readonly strength = uniform(1);
  private turn: Quat = AXES;
  /** What is seen behind the bodies, for Scene.backgroundNode. */
  readonly background: THREE.Node;

  constructor({ width, height, data }: Pick<PicturePhoto, "width" | "height" | "data">) {
    this.source = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
    this.source.mapping = THREE.EquirectangularReflectionMapping;
    this.source.minFilter = this.source.magFilter = THREE.LinearFilter;
    this.source.wrapS = THREE.RepeatWrapping;
    this.source.needsUpdate = true;
    const across = screenUV.x.mul(2).sub(1), upwards = float(1).sub(screenUV.y.mul(2));
    const direction = this.ahead.add(this.right.mul(across)).add(this.up.mul(upwards)).normalize();
    const light = texture(this.source, (equirectUV as unknown as (d: Vec3Node) => THREE.Node<"vec2">)(direction)).level(float(0)).rgb.mul(this.strength) as unknown as Vec3Node;
    this.background = vec4(tonedNode(light), 1);
  }

  /** The light of the picture for the materials, made once; null when it could not be made. */
  environment(renderer: THREE.WebGPURenderer): THREE.Texture | null {
    if (this.target) return this.target.texture;
    const pmrem = new THREE.PMREMGenerator(renderer);
    try {
      this.target = pmrem.fromEquirectangular(this.source);
      return this.target.texture;
    } catch (error) {
      console.warn(`3D view: the light of the picture could not be made (${error instanceof Error ? error.message : String(error)}); the bodies stay dark.`);
      return null;
    } finally {
      pmrem.dispose();
    }
  }

  set(strength: number, turn: Quat): void {
    this.strength.value = strength;
    this.turn = turn;
  }

  /** Before every frame: `camera` is how the camera is turned (it looks along its -Z), `halfWidth` and `halfHeight` reach to the edges of the canvas one unit ahead. */
  look(camera: Quat, halfWidth: number, halfHeight: number): void {
    const into = quatMultiply(back(this.turn), camera);
    this.ahead.value.set(...quatRotate(into, [0, 0, -1]));
    this.right.value.set(...quatRotate(into, [1, 0, 0])).multiplyScalar(halfWidth);
    this.up.value.set(...quatRotate(into, [0, 1, 0])).multiplyScalar(halfHeight);
  }

  /** The renderer was lost and there is another one: what was made on the old one is gone. */
  forgetDevice(): void {
    this.target = null;
    this.source.needsUpdate = true;
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.source.dispose();
  }
}

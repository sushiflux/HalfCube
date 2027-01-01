// The pictures of a surface in the 3D view: their textures on the graphics card, and the shader nodes that lay them on a body (materials/box-projection.ts).
//
// There is one set of nodes for all bodies that are drawn alone and one for the chunks of a view. They read the textures from the material that is being drawn,
// and the numbers from it or from the table of the chunks, so surfaces with the same kinds of pictures share one shader, whatever the pictures and sizes are. A material without pictures does not use them:
// its shader is the one it would have without this file.
import * as THREE from "three/webgpu";
import { faceDirection, materialColor, materialReference, materialRoughness, mix, modelViewMatrix, normalGeometry, positionGeometry, vec3, vec4 } from "three/tsl";
import type { SurfaceTexture } from "../document/types.ts";
import { boxSides, boxSlope, tilingOf, type Arithmetic, type BoxSide, type Tiling, type Triple } from "../materials/box-projection.ts";
import { nextTurn, PORTION_MS, workUntil, type Portioned } from "../materials/portions.ts";
import { brightnessWork, pixelsFor, slopesWork, type SurfacePixels, type SurfacePixelSource } from "../materials/surface-pixels.ts";

type FloatNode = THREE.Node<"float">;
type Vec3Node = THREE.Node<"vec3">;
type Vec4Node = THREE.Node<"vec4">;
type Kind = "color" | "roughness" | "slope";

/** Names of the properties of a material the nodes read (BodyMaterial.setSurface). */
const MAPS: Readonly<Record<Kind, string>> = { color: "hcColorMap", roughness: "hcRoughnessMap", slope: "hcSlopeMap" };

export interface SurfaceValues {
  hcColorMap: THREE.Texture | null;
  hcRoughnessMap: THREE.Texture | null;
  hcSlopeMap: THREE.Texture | null;
  /** Cosine and sine of the turn, tiles per mm across and up. */
  hcTiling: THREE.Vector4;
  /** The relief in mm at the present strength. */
  hcRelief: number;
  /** How much of the pictures shows over the plain colour and roughness. */
  hcStrength: number;
  /** Where the origin of the vertices lies in the coordinates of the body. */
  hcAnchor: THREE.Vector3;
}

export const plainSurface = (): SurfaceValues => ({ hcColorMap: null, hcRoughnessMap: null, hcSlopeMap: null, hcTiling: new THREE.Vector4(1, 0, 1, 1), hcRelief: 0, hcStrength: 1, hcAnchor: new THREE.Vector3() });

/** What the material of a look with pictures shows; textures that are not there yet are null. */
export interface SurfaceMaps {
  color: THREE.Texture | null;
  roughness: THREE.Texture | null;
  slope: THREE.Texture | null;
  tiling: Tiling<number>;
  relief: number;
  strength: number;
}

/** three.js makes the program of a material again when one of its numbers becomes zero, so a strength that is pushed to 0 stops just above it. */
const NEARLY_NONE = 1e-6;

const NODES: Arithmetic<FloatNode> = {
  num: (v) => vec3(v, 0, 0).x,
  add: (a, b) => a.add(b),
  sub: (a, b) => a.sub(b),
  mul: (a, b) => a.mul(b),
  div: (a, b) => a.div(b),
  max: (a, b) => a.max(b),
  abs: (a) => a.abs(),
  sign: (a) => a.sign(),
};

/** Where a shader finds the surface it draws. */
export interface SurfacePlace {
  /** The point in the coordinates of the body, and its smooth normal there (any length). */
  point: Vec3Node;
  normal: Vec3Node;
  /** A direction of the body in the coordinates of the mesh that is drawn. */
  toMesh: (direction: Vec3Node) => Vec3Node;
  /** SurfaceValues.hcTiling, hcRelief and hcStrength of the surface. */
  tiling: Vec4Node;
  relief: FloatNode;
  strength: FloatNode;
  /** The colour and the roughness under the pictures. */
  plainColor: Vec4Node;
  plainRoughness: FloatNode;
}

/**
 * The colour of a surface with pictures. For the shadow of a body three.js puts the colour of its material into a material of its own, to know how opaque the body
 * is, and that one has no pictures to read: the shader could not be made. A surface with pictures is opaque, so the shadow needs nothing of them.
 */
class PicturedColour extends THREE.Node<"vec4"> {
  private readonly seen: Vec4Node;

  constructor(seen: Vec4Node) {
    super("vec4");
    this.seen = seen;
  }

  override setup({ material }: THREE.NodeBuilder): Vec4Node {
    return (material as { isShadowPassMaterial?: boolean }).isShadowPassMaterial === true ? vec4(0, 0, 0, 1) : this.seen;
  }
}

/** The nodes that show the pictures of the material being drawn. */
export class SurfaceNodes {
  readonly color: Vec4Node;
  readonly roughness: FloatNode;
  /** How the height rises on the surface, in the coordinates of the eye. */
  private readonly slope: Vec3Node;

  constructor({ point, normal, toMesh, tiling: lies, relief, strength, plainColor, plainRoughness }: SurfacePlace) {
    const parts = (v: Vec3Node): Triple<FloatNode> => [v.x, v.y, v.z];
    const tiling = { cos: lies.x, sin: lies.y, across: lies.z, up: lies.w } as unknown as Tiling<FloatNode>;
    const n = parts(normal);
    const sides = boxSides(NODES, parts(point), n, tiling);
    // One reference for all sides of a kind: each reference takes a place for a picture of its own in the shader, and a graphics card has few of them.
    const picture = (kind: Kind): { sample: (at: unknown) => Vec4Node } => materialReference(MAPS[kind], "texture") as unknown as { sample: (at: unknown) => Vec4Node };
    const pictures = { color: picture("color"), roughness: picture("roughness"), slope: picture("slope") };
    const lookup = (kind: Kind, side: BoxSide<FloatNode>): Vec4Node => {
      // The uppermost row of a picture comes first, so the place in the texture runs down.
      const at = vec3(side.u, side.v.negate(), 0).xy;
      return pictures[kind].sample(at);
    };
    const blended = (kind: Kind): Vec4Node => {
      const [x, y, z] = sides.map((s) => lookup(kind, s).mul(s.weight));
      return x!.add(y!).add(z!);
    };
    this.color = new PicturedColour(vec4(mix(plainColor.xyz, blended("color").xyz, strength), 1));
    this.roughness = mix(plainRoughness, blended("roughness").x, strength);
    const slopes = sides.map((s) => {
      const v = lookup("slope", s);
      return [v.x, v.y] as unknown as readonly [FloatNode, FloatNode];
    }) as unknown as Triple<readonly [FloatNode, FloatNode]>;
    const rise = boxSlope(NODES, slopes, sides, n, tiling);
    const inMesh = toMesh(vec3(rise[0], rise[1], rise[2]).mul(relief));
    this.slope = modelViewMatrix.mul(vec4(inMesh, 0)).xyz;
  }

  /** The normal of the surface (in the coordinates of the eye) as the height tilts it. */
  tilted(normal: Vec3Node): Vec3Node {
    // The normal of the back of a face is turned round, and the height rises the other way there.
    const rise = this.slope.mul(faceDirection);
    return normal.sub(rise.sub(normal.mul(normal.dot(rise)))).normalize();
  }
}

let alone: SurfaceNodes | null = null;

/** For a body that is drawn alone: its vertices are its own, only their origin was moved. */
export function nodesAlone(): SurfaceNodes {
  return (alone ??= new SurfaceNodes({
    point: (positionGeometry as unknown as Vec3Node).add(materialReference("hcAnchor", "vec3") as unknown as Vec3Node),
    normal: normalGeometry,
    toMesh: (d) => d,
    tiling: materialReference("hcTiling", "vec4") as unknown as Vec4Node,
    relief: materialReference("hcRelief", "float") as unknown as FloatNode,
    strength: materialReference("hcStrength", "float") as unknown as FloatNode,
    plainColor: vec4(materialColor as unknown as Vec3Node, 1),
    plainRoughness: materialRoughness,
  }));
}

/**
 * The textures of the pictures of one view. A picture is on the graphics card once per use (as a colour, a roughness, a slope), however many surfaces show it. A small
 * one is there at once; a large one is made in portions, one picture after the other, while the view goes on.
 */
export class SurfaceTextures {
  private source: SurfacePixelSource | null = null;
  private off: (() => void) | null = null;
  private readonly textures = new Map<string, THREE.DataTexture>();
  private readonly used = new Set<string>();
  private readonly changed: () => void;
  /** Whether a picture was asked for that was not there. */
  private waits = false;
  /** Textures that are being made, the first one now. */
  private readonly making = new Map<string, Portioned<THREE.DataTexture>>();
  /** Textures that could not be made, because the memory for them is not there: the surface shows its plain values. */
  private readonly failed = new Set<string>();
  /** When the present portion began, and whether the next one is on its way. */
  private portion = -Infinity;
  private coming = false;
  private readonly idle: (() => void)[] = [];

  /** `changed`: a picture that was asked for may be there now. */
  constructor(changed: () => void) {
    this.changed = changed;
  }

  setSource(source: SurfacePixelSource | null): void {
    if (source === this.source) return;
    this.off?.();
    this.source = source;
    this.failed.clear();
    this.off = source?.onReady(() => {
      if (this.waits) this.changed();
    }) ?? null;
    this.changed();
  }

  /** The textures of a look; those that are not there yet are null, and `changed` is called when there are new ones. */
  mapsOf(t: SurfaceTexture): SurfaceMaps {
    const strength = Math.max(t.strength ?? 1, NEARLY_NONE);
    return {
      color: t.color ? this.texture("color", t.color.checksum, t) : null,
      roughness: t.roughness ? this.texture("roughness", t.roughness.checksum, t) : null,
      slope: t.height && t.relief ? this.texture("slope", t.height.checksum, t) : null,
      tiling: tilingOf(t),
      relief: (t.relief ?? 0) * strength,
      strength,
    };
  }

  /** Whether textures are being made: the view will change when they are ready. */
  get busy(): boolean {
    return this.making.size > 0;
  }

  /** Whether everything that was asked for is there. */
  get complete(): boolean {
    return !this.waits;
  }

  /** Resolves when every picture that was asked for is there or cannot be had. */
  async settled(): Promise<void> {
    while (this.waits) {
      await this.source?.settled();
      // What has been decoded was asked for again before that promise was resolved, so its texture is in the making now.
      if (!this.busy) return;
      await new Promise<void>((resolve) => this.idle.push(resolve));
    }
  }

  /** Around a pass that asks for everything the view shows: what it did not ask for is freed. */
  begin(): void {
    this.used.clear();
    this.waits = false;
  }

  end(): void {
    for (const [key, texture] of this.textures) {
      if (this.used.has(key)) continue;
      texture.dispose();
      this.textures.delete(key);
    }
    for (const key of this.making.keys()) if (!this.used.has(key)) this.making.delete(key);
    this.tellIdle();
  }

  private texture(kind: Kind, checksum: string, t: Pick<SurfaceTexture, "seamless">): THREE.Texture | null {
    const key = keyOf(kind, checksum, t.seamless ?? false);
    this.used.add(key);
    const known = this.textures.get(key);
    if (known) return known;
    if (this.failed.has(key)) return null;
    if (!this.making.has(key)) {
      const pixels = this.source?.get(checksum) ?? null;
      if (pixels) this.making.set(key, textureWork(kind, t, pixels));
    }
    const made = this.atOnce(key);
    if (made) return made;
    this.waits = true;
    // Until it is ready the same picture with or without its edges is nearer to it than none.
    const other = keyOf(kind, checksum, !t.seamless), standIn = this.textures.get(other);
    if (!standIn) return null;
    this.used.add(other);
    return standIn;
  }

  /** The texture when it is the next one and what is left of this portion is enough for it. */
  private atOnce(key: string): THREE.DataTexture | null {
    const work = this.making.get(key);
    if (!work) return null;
    const now = performance.now();
    if (!this.coming && now >= this.portion + 2 * PORTION_MS) this.portion = now;
    if (this.making.keys().next().value === key && now < this.portion + PORTION_MS && this.work(key, work)) return this.textures.get(key) ?? null;
    this.goOn();
    return null;
  }

  /** Works on a texture until this portion is over; whether nothing is left to do for it. */
  private work(key: string, work: Portioned<THREE.DataTexture>): boolean {
    try {
      const step = workUntil(work, this.portion + PORTION_MS);
      if (!step.done) return false;
      this.textures.set(key, step.value);
    } catch (error) {
      this.failed.add(key);
      console.warn(`Textur ${key} nicht erstellt: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.making.delete(key);
    return true;
  }

  private goOn(): void {
    if (this.coming || !this.busy) return;
    this.coming = true;
    nextTurn(() => {
      this.coming = false;
      this.portion = performance.now();
      const [next] = this.making;
      // One at a time: giving a large one to the graphics card takes a while too.
      if (next && this.work(...next)) this.changed();
      this.goOn();
      this.tellIdle();
    });
  }

  private tellIdle(): void {
    if (!this.busy) for (const resolve of this.idle.splice(0)) resolve();
  }

  dispose(): void {
    this.waits = false;
    this.making.clear();
    this.tellIdle();
    this.off?.();
    this.off = null;
    for (const t of this.textures.values()) t.dispose();
    this.textures.clear();
  }
}

const keyOf = (kind: Kind, checksum: string, seamless: boolean): string => `${kind}:${seamless ? "seamless:" : ""}${checksum}`;

function* textureWork(kind: Kind, surface: Pick<SurfaceTexture, "seamless">, source: SurfacePixels): Portioned<THREE.DataTexture> {
  const pixels = yield* pixelsFor(surface, source), { width, height, rgba } = pixels;
  const t =
    kind === "color"
      ? new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat, THREE.UnsignedByteType)
      : kind === "roughness"
        ? new THREE.DataTexture(yield* brightnessWork(pixels), width, height, THREE.RedFormat, THREE.UnsignedByteType)
        : new THREE.DataTexture(yield* slopesWork(pixels, new Uint16Array(width * height * 2), (v) => THREE.DataUtils.toHalfFloat(v)), width, height, THREE.RGFormat, THREE.HalfFloatType);
  if (kind === "color") t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

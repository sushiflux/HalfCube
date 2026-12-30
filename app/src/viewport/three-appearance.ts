// The appearance of bodies in the 3D view: which of a body's faces are drawn with which material, and how a material takes the values of a look
// (colour, metalness, roughness). The colour, metalness and roughness are plain values of the body material, read by the shader at draw time, so
// a body with an appearance runs the same shader as one without: no shader is made per colour and changing a value recompiles nothing. The one
// exception is a metallic look, which needs something to reflect: it gets a generated studio (materials/look-environment.ts, the same values the
// picture of a ball in the appearance dialog reads) as its own environment, made once for the view the first time a look needs it. It is not the
// environment of the graphics option, so a body without an appearance does not change with it.
//
// The pure parts (the groups of faces, the slots of the looks) are tested in Node; the material parts need a renderer and are covered by the
// view's own tests.
import * as THREE from "three/webgpu";
import { lookKey, type AppearanceLook, type BodyViewLook } from "../materials/appearance.ts";
import { lookEnvironmentPixels } from "../materials/look-environment.ts";
import type { BodyMaterial } from "./three-body-material.ts";
import type { SurfaceTextures } from "./three-surface.ts";

/** A run of triangles drawn with one material: the start and the count are in index entries (three per triangle), as BufferGeometry.addGroup wants. */
export interface FaceGroup {
  start: number;
  count: number;
  /** The index in the material list of the mesh. */
  slot: number;
}

/**
 * The groups of a body's triangles by material slot: every run of neighbouring triangles with the same slot is one group, so a body whose faces
 * all have the slot 0 is one group and a body with a painted face in the middle is three. `faceIds` holds the engine's face index of every
 * triangle; `slotOfFace` answers which slot a face is drawn with (slot 0 is the body's own material). The groups cover every triangle once, in order.
 */
export function faceGroups(faceIds: ArrayLike<number>, slotOfFace: (faceId: number) => number): FaceGroup[] {
  const groups: FaceGroup[] = [];
  let start = 0;
  let slot = -1;
  for (let t = 0; t < faceIds.length; t++) {
    const s = slotOfFace(faceIds[t]!);
    if (s === slot) continue;
    if (slot >= 0) groups.push({ start: start * 3, count: (t - start) * 3, slot });
    start = t;
    slot = s;
  }
  if (slot >= 0) groups.push({ start: start * 3, count: (faceIds.length - start) * 3, slot });
  return groups;
}

/** The materials a body needs: one per different look (slot 0 is the body's own look or the theme's), and which slot each face with a look of its own uses. */
export interface LookSlots {
  /** The look of every slot but the first (whose look is the body's own, `body` of the input, or null for the theme); equal looks share a slot. */
  extras: AppearanceLook[];
  /** The slot of a face with a look of its own; a face that is not in the map is drawn with slot 0. */
  slotOfFace: ReadonlyMap<number, number>;
}

/** Gives every distinct look of the faces a slot after the body's own (slot 0); a face whose look equals the body's own stays on slot 0. */
export function lookSlots(look: BodyViewLook): LookSlots {
  const extras: AppearanceLook[] = [];
  const bySlot = new Map<string, number>();
  const slotOfFace = new Map<number, number>();
  const bodyKey = look.body ? lookKey(look.body) : null;
  for (const [face, faceLook] of look.faces) {
    const key = lookKey(faceLook);
    if (key === bodyKey) continue;
    let slot = bySlot.get(key);
    if (slot === undefined) {
      extras.push(faceLook);
      slot = extras.length;
      bySlot.set(key, slot);
    }
    slotOfFace.set(face, slot);
  }
  return { extras, slotOfFace };
}

/** The groups of a body for a set of slots: undefined when every triangle is drawn with slot 0 (the mesh then keeps its one material and needs no groups). */
export function groupsFor(faceIds: ArrayLike<number>, slots: LookSlots): FaceGroup[] | undefined {
  if (slots.slotOfFace.size === 0) return undefined;
  return faceGroups(faceIds, (face) => slots.slotOfFace.get(face) ?? 0);
}

/** Puts the groups on the geometry (replacing the ones it had); undefined clears them. */
export function setGroups(geometry: THREE.BufferGeometry, groups: readonly FaceGroup[] | undefined): void {
  geometry.clearGroups();
  if (groups) for (const g of groups) geometry.addGroup(g.start, g.count, g.slot);
}

/** Half-float bits of a float array (what a texture of type HalfFloat holds). */
function toHalfFloat(values: Float32Array): Uint16Array {
  const out = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = THREE.DataUtils.toHalfFloat(values[i]!);
  return out;
}

/** What a material takes besides the look: the values the view's lighting gives a body that has no appearance. */
export interface LookDefaults {
  /** The theme's body colour. */
  color: string;
  /** The theme's roughness (style.lighting.roughness). */
  roughness: number;
  /** How strongly the theme's environment light shines (style.lighting.environment): the part of a reflection a non-metallic look keeps. */
  environment: number;
}

/**
 * The strength of the reflected environment for a look: the theme's soft environment for a surface that is not metallic, the full strength for a
 * metal. In between it follows the metalness, so a slider moves smoothly.
 */
export function environmentStrength(metalness: number, base: number): number {
  return base + (1 - base) * Math.min(1, Math.max(0, metalness));
}

/** Size of the picture the studio is baked into before it is filtered (twice as wide as high). */
const STUDIO_HEIGHT = 512;

/** The environment a metallic look reflects: the generated studio filtered once, shared by every material of one view. */
export class LookEnvironment {
  private target: THREE.RenderTarget | null = null;
  private failed = false;

  /** The environment texture, made on first use; null when it could not be made (the look then keeps its colour and loses the reflection). */
  texture(renderer: THREE.WebGPURenderer): THREE.Texture | null {
    if (this.target) return this.target.texture;
    if (this.failed) return null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const source = new THREE.DataTexture(toHalfFloat(lookEnvironmentPixels(STUDIO_HEIGHT * 2, STUDIO_HEIGHT)), STUDIO_HEIGHT * 2, STUDIO_HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
    source.mapping = THREE.EquirectangularReflectionMapping;
    source.minFilter = THREE.LinearFilter;
    source.magFilter = THREE.LinearFilter;
    source.needsUpdate = true;
    try {
      this.target = pmrem.fromEquirectangular(source);
      return this.target.texture;
    } catch (error) {
      this.failed = true;
      console.warn(`3D view: the environment of metallic surfaces could not be made (${error instanceof Error ? error.message : String(error)}); they keep their colour without the reflection.`);
      return null;
    } finally {
      source.dispose();
      pmrem.dispose();
    }
  }

  /** Forgets the texture (after the renderer was lost and made again, `dispose` false: the old device is gone): the next use makes it again. */
  reset(dispose = true): void {
    if (dispose) this.target?.dispose();
    this.target = null;
    this.failed = false;
  }

  dispose(): void {
    this.reset();
  }
}

/**
 * Gives a body material the values of a look (null: the theme's colour, the theme's roughness, not metallic). Only values change; the environment is
 * switched on for a metallic or coated look (and off again for a look that is neither). That, and a kind of picture or a coat that comes or goes, makes the
 * shader of that material again.
 */
export function paintMaterial(material: BodyMaterial, look: AppearanceLook | null, defaults: LookDefaults, environment: LookEnvironment, renderer: THREE.WebGPURenderer | null, textures: SurfaceTextures): void {
  const metalness = look?.metalness ?? 0;
  material.color.set(look?.color ?? defaults.color);
  material.metalness = metalness;
  material.roughness = look?.roughness ?? defaults.roughness;
  const coat = look?.clearcoat ?? 0;
  material.setSurface(look?.texture ? textures.mapsOf(look.texture) : null, coat, look?.glow ?? null);
  // A clear coat has to mirror something too.
  const wantEnvironment = (metalness > 0 || coat > 0) && renderer !== null;
  const texture = wantEnvironment ? environment.texture(renderer) : null;
  if (texture) {
    material.envMapIntensity = environmentStrength(metalness, defaults.environment);
    // The studio is built with Y up and the view has Z up: its ceiling lights come from above.
    material.envMapRotation.set(Math.PI / 2, 0, 0);
  }
  if (material.envMap !== texture) {
    material.envMap = texture;
    material.needsUpdate = true;
  }
}

// The depth slot of a material (depth.ts, depthBias) applied in its vertex shader: the clip-space depth that three.js computes is
// replaced by z * scale + w * add. Works for every node material that draws with the standard model-view-projection.
//
// The two values are read from the material being drawn (materialReference), not held in uniform nodes: three.js shares one compiled
// node program between materials whose node graphs look the same, and a uniform node baked into that program would give every body
// the slot of the first one (seen in the coplanar e2e test: the faces of two bodies still fought).
import type * as THREE from "three/webgpu";
import { materialReference, modelViewProjection, vec4 } from "three/tsl";
import { depthBias } from "./depth.ts";

/** The material properties that hold the two values. */
export const DEPTH_SLOT_SCALE = "hcDepthScale";
export const DEPTH_SLOT_ADD = "hcDepthAdd";
const SCALE = DEPTH_SLOT_SCALE, ADD = DEPTH_SLOT_ADD;

type Biased = THREE.NodeMaterial & { [SCALE]?: number; [ADD]?: number };

/**
 * The one vertex node of every material in a depth slot. It must be the same node object for all of them: three.js tells node programs
 * apart by the ids of the nodes they are made of (Node.customCacheKey), so a graph built anew per material gave every body its own
 * program, built on the main thread at the first frame of each body (about 4 ms each).
 */
let slotVertex: THREE.Node<"vec4"> | null = null;

function depthSlotVertex(): THREE.Node<"vec4"> {
  if (slotVertex) return slotVertex;
  const clip = modelViewProjection as unknown as THREE.Node<"vec4">;
  const scale = materialReference(SCALE, "float") as unknown as THREE.Node<"float">;
  const add = materialReference(ADD, "float") as unknown as THREE.Node<"float">;
  slotVertex = vec4(clip.x, clip.y, clip.z.mul(scale).add(clip.w.mul(add)), clip.w);
  return slotVertex;
}

/** Puts the material into this depth slot (0 = unchanged); calling it again only changes the two values (no shader rebuild). */
export function setDepthSlot(material: THREE.NodeMaterial, slot: number, reversed: boolean): void {
  const m = material as Biased;
  const b = depthBias(slot, reversed);
  const first = m[SCALE] === undefined;
  m[SCALE] = b.scale;
  m[ADD] = b.add;
  if (!first) return;
  material.vertexNode = depthSlotVertex();
}


// The material of shaded bodies and of a command's preview: three.js's standard (physically based) surface, lit only by the
// view's own sky and key light (never by the ground-shadow light, so a body's colour does not change when shadows are switched on),
// with the tone curve of graphics.ts applied to its lit colour. The tone curve lives here and not in the renderer's output pass:
// WebGPURenderer tone-maps the whole frame there (Renderer.js `needsFrameBufferTarget`, NodeManager.js `renderOutput`), which would
// change the theme colours of lines, grid, fills and the background as well.
import * as THREE from "three/webgpu";
import { float, max, mix, select, uniform, vec3, vec4 } from "three/tsl";
import { TONE_DESATURATION, TONE_KNEE } from "./graphics.ts";

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;

/** Uniforms shared by every body material of one viewport: one switch and one exposure for all bodies. */
export interface ToneUniforms {
  /** 1 = the tone curve is applied, 0 = the lit colour passes unchanged (exposure included). */
  enabled: THREE.UniformNode<"float", number>;
  exposure: THREE.UniformNode<"float", number>;
}

export function makeToneUniforms(): ToneUniforms {
  return { enabled: uniform(0), exposure: uniform(1) };
}

/** toneCurve of graphics.ts on the GPU (same formula; both branches are evaluated and the right one selected). */
function toneCurveNode(rgb: Vec3Node, exposure: FloatNode): Vec3Node {
  const c = rgb.mul(exposure);
  const peak = max(c.x, max(c.y, c.z));
  const d = float(1 - TONE_KNEE);
  const newPeak = float(1).sub(d.mul(d).div(peak.add(d).sub(TONE_KNEE)));
  const s = newPeak.div(max(peak, 1e-6));
  const g = float(1).sub(float(1).div(float(TONE_DESATURATION).mul(peak.sub(newPeak)).add(1)));
  const mapped = mix(c.mul(s), vec3(newPeak, newPeak, newPeak), g);
  return select(peak.lessThan(TONE_KNEE), c, mapped) as Vec3Node;
}

export class BodyMaterial extends THREE.MeshStandardNodeMaterial {
  private readonly tone: ToneUniforms;

  constructor(tone: ToneUniforms, lightsNode: THREE.LightsNode, parameters: THREE.MeshStandardNodeMaterialParameters) {
    super(parameters);
    this.tone = tone;
    this.lightsNode = lightsNode;
  }

  override setupOutput(builder: THREE.NodeBuilder, outputNode: THREE.Node<"vec4">): THREE.Node {
    const rgb = outputNode.xyz as Vec3Node;
    const toned = select(this.tone.enabled.greaterThan(0.5), toneCurveNode(rgb, this.tone.exposure), rgb) as Vec3Node;
    return super.setupOutput(builder, vec4(toned, outputNode.w));
  }
}

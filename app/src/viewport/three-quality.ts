// The rest pipeline of the 3D view: the view is drawn into its own MSAA 4x target and shown from there, so that at rest
// the frames can be averaged into a rest image (accumulation.ts) and ambient occlusion and reflections can be added.
//
// A moving frame is drawn straight to the screen as without this pipeline (with the same renderer context as the rest frames, see
// renderScene). One rest frame, at the full render resolution every time:
//  1. only for the effects: a depth and normal pass of the opaque bodies (and, for reflections, the ground) without MSAA; the
//     normal target's alpha holds how strongly the surface reflects;
//  2. the scene into the MSAA 4x target; with ambient occlusion on, the soft light of every lit body is multiplied by GTAO's result
//     (three.js GTAONode, computed from pass 1 inside this pass), at the theme's strength and only at rest;
//  3. reflections (three.js SSRNode, mirror mode) traced from this frame's own depth, normals and colours: never from an earlier
//     frame and never through motion vectors; mixed in by the share of graphics.ts, reflectionWeight;
//  4. the running average: acc = mix(acc, frame, 1 / (k + 1)), equal weights for every sample (sample 0 has weight 1);
//  5. output of the running average to the screen with the renderer's colour conversion.
// Every colour, strength and reach comes from the theme's lighting values; this file only wires them.
import * as THREE from "three/webgpu";
import { builtinAOContext, dot, Fn, float, getViewPosition, materialReference, mix, mrt, normalView, normalize, reflect, screenUV, select, texture, textureSize, uniform, uv, vec2, vec3, vec4 } from "three/tsl";
import GTAONode from "three/addons/tsl/display/GTAONode.js";
import SSRNode from "three/addons/tsl/display/SSRNode.js";

/** The layer of the depth and normal pass: opaque shaded bodies and the reflecting ground stand-in. */
export const PREPASS_LAYER = 1;
/** Material property that holds how strongly a surface reflects (read per material in the depth and normal pass). */
export const REFLECT_PROPERTY = "hcReflect";
/** Material property with a node that gives the strength instead: a material that draws many bodies (three-batch.ts). */
export const REFLECT_NODE = "hcReflectNode";

type Vec4Node = THREE.Node<"vec4">;
type FloatNode = THREE.Node<"float">;
type Camera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

/**
 * When three.js computes an effect again: for every render of the scene. Its own setting, once per frame, counts the animation frames of the browser: several samples
 * drawn between two of them (a single picture) would share the occlusion and the reflections of the first one, or have those of the picture before.
 */
const EVERY_SAMPLE = "render";

/** Where GTAO begins to look for what hides the light, as a share of its radius. */
const AO_START = 1 / 16;

/**
 * The depth of the view as GTAO reads it. GTAO looks for what hides the light from a place along lines that begin right next to it; there, at the contour of a curved
 * or sharp-edged body, lies the splinter of a pixel of a face seen edge-on, and it would draw a dark rim around the body. So the places nearer than `start` pixels
 * are given as empty, which GTAO passes over.
 */
function occlusionDepth(map: THREE.DepthTexture, reversed: boolean, start: FloatNode): THREE.TextureNode {
  const depth = texture(map), empty = float(reversed ? 0 : 1);
  const sample = (at: THREE.Node<"vec2">): Vec4Node => {
    const pixels = at.sub(uv()).mul(vec2(textureSize(depth, 0))).length();
    return vec4(select(pixels.greaterThan(0).and(pixels.lessThan(start)), empty, texture(map, at).x));
  };
  return Object.assign(depth, { sample });
}

/** GTAO that draws only while the view is at rest and takes its rotation of the sampling directions from the rest sample index. */
class RestGTAONode extends GTAONode {
  active = false;
  restSample = 0;
  private readonly origin = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private readonly projectionInverse = new THREE.Matrix4();

  constructor(...of: ConstructorParameters<typeof GTAONode>) {
    super(...of);
    this.updateBeforeType = EVERY_SAMPLE;
  }

  /**
   * In the parallel projection: puts the origin GTAO measures depths from at the zoom distance, where the eye of the perspective is; the camera stands `setback` mm
   * behind it (camera.ts, orthographicDepthRange). GTAO lifts every point towards the eye by a share of its depth, and from that far the lift would change the
   * occlusion near the bodies.
   */
  measureFrom(camera: Camera, setback: number): void {
    if (!(camera instanceof THREE.OrthographicCamera)) return;
    const own = this as unknown as Record<"_cameraProjectionMatrix" | "_cameraProjectionMatrixInverse", { value: THREE.Matrix4 }>;
    own._cameraProjectionMatrix.value = this.projection.copy(camera.projectionMatrix).multiply(this.origin.makeTranslation(0, 0, -setback));
    own._cameraProjectionMatrixInverse.value = this.projectionInverse.copy(this.projection).invert();
  }

  override updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    // Off (camera moving): the old result stays in the target and is multiplied away (strength 0), nothing is drawn.
    // False leaves the frame unmarked (NodeFrame.updateBeforeNode), so a pass with occlusion later in the same frame still computes it.
    if (!this.active) return false;
    // GTAO varies its directions by frame number for temporal filtering; the rest sample index makes that deterministic, so the
    // equal-weight average of the rest frames smooths its noise the same way every time.
    return super.updateBefore({ renderer: frame.renderer, frameId: this.restSample } as unknown as THREE.NodeFrame);
  }
}

/**
 * SSR that draws only while the view is at rest (each rest frame traces its own reflections), as a plain mirror: without a roughness node SSRNode blurs nothing. Its
 * result is the mirrored colour times how much of it is there, and that share in the alpha.
 */
class RestSSRNode extends SSRNode {
  active = false;

  constructor(colour: THREE.Node, depth: THREE.Node, normal: THREE.Node<"vec3">, camera: Camera) {
    super(colour as never, depth as never, normal, { camera, reflectNonMetals: true });
    this.updateBeforeType = EVERY_SAMPLE;
  }

  override updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    return this.active ? super.updateBefore(frame) : undefined;
  }
}

/** The effects of one camera (the shaders bake its projection type in). */
interface CameraEffects {
  camera: Camera;
  ao: RestGTAONode;
  /** occlusionDepth, start. */
  aoStart: THREE.UniformNode<"float", number>;
  /** The renderer's context plus "multiply the soft light by the occlusion" (built for the renderer's context it was made from). */
  aoContext: THREE.ContextNode<unknown> | null;
  aoBase: THREE.ContextNode<unknown> | null;
  ssr: RestSSRNode | null;
  /** The accumulation quad of this camera: with or without the reflection composite. */
  accumulate: Map<boolean, THREE.QuadMesh>;
}

/** What one frame of the pipeline does. */
export interface PipelineFrame {
  camera: Camera;
  /** "motion" draws straight to the screen without effects; "rest" one more sample; "present" only shows the current image again. */
  kind: "motion" | "rest" | "present";
  /** The zoom distance, in mm. */
  viewDistance: number;
  /** How far the camera stands behind the zoom distance, in mm (0 in the perspective). */
  setback: number;
  weight: number;
  sample: number;
  ambientOcclusion: boolean;
  reflections: boolean;
  /** GTAO and SSR values for this frame (mm and shares), from the theme. */
  aoStrength: number;
  aoRadiusMm: number;
  reflectionReachMm: number;
  /** The sample only counts towards the running average; the canvas stays as it is. */
  unseen?: boolean;
}

export interface PipelineStats {
  /** Passes drawn in the last frame (tests): prepass, ao, scene, ssr, accumulate, output. */
  last: { prepass: boolean; ao: boolean; scene: boolean; ssr: boolean; accumulate: boolean };
}

export class RestPipeline {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly sceneTarget: THREE.RenderTarget;
  private readonly preTarget: THREE.RenderTarget;
  private readonly acc: THREE.RenderTarget[];
  private current = 0;
  private readonly prepassMrt: THREE.MRTNode;
  private readonly effects = new Map<Camera, CameraEffects>();
  private readonly prevTex: THREE.TextureNode;
  private readonly weight = uniform(1);
  private readonly aoMix = uniform(0);
  private readonly ssrOn = uniform(0);
  /** The running average the output shows. */
  private readonly shownTex: THREE.TextureNode;
  private readonly output: THREE.RenderPipeline;
  private readonly size = new THREE.Vector2();
  readonly stats: PipelineStats = { last: { prepass: false, ao: false, scene: false, ssr: false, accumulate: false } };

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.scene = scene;
    const half = { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: false } as const;
    // The same kind of target the renderer draws the screen through: half float, MSAA 4x, depth (a float depth when reversed).
    this.sceneTarget = new THREE.RenderTarget(1, 1, { ...half, samples: 4, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.preTarget = new THREE.RenderTarget(1, 1, { ...half, samples: 0, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.preTarget.depthTexture = new THREE.DepthTexture(1, 1, renderer.reversedDepthBuffer ? THREE.FloatType : THREE.UnsignedIntType);
    // MRTNode matches its outputs to the target's textures by name (MRTNode.setup, getTextureIndex): without the name "output" the
    // fragment shader of the pass gets an empty output struct, which neither WGSL nor GLSL compiles.
    this.preTarget.texture.name = "output";
    // Two accumulation buffers: the running average and the next one.
    this.acc = [0, 1].map(() => new THREE.RenderTarget(1, 1, { ...half, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    const own = materialReference(REFLECT_PROPERTY, "float") as unknown as FloatNode;
    const strengthOf = Fn((builder: { material: unknown }) => (builder.material as Record<string, FloatNode | undefined>)[REFLECT_NODE] ?? own) as unknown as () => FloatNode;
    const reflectStrength = strengthOf();
    this.prepassMrt = mrt({ output: vec4(normalView, reflectStrength) });
    this.prevTex = texture(this.acc[0]!.texture);
    this.shownTex = texture(this.acc[0]!.texture);
    // The alpha of the screen stays 1 (the grid blends with colour factors only).
    this.output = new THREE.RenderPipeline(renderer, vec4(this.shownTex.xyz, 1));
  }

  private effectsFor(camera: Camera): CameraEffects {
    let e = this.effects.get(camera);
    if (e) return e;
    const aoStart = uniform(0);
    const depth = occlusionDepth(this.preTarget.depthTexture!, this.renderer.reversedDepthBuffer, aoStart);
    const normals = texture(this.preTarget.texture);
    const ao = new RestGTAONode(depth, normals, camera);
    ao.useTemporalFiltering = true;
    e = { camera, ao, aoStart, aoContext: null, aoBase: null, ssr: null, accumulate: new Map() };
    this.effects.set(camera, e);
    return e;
  }

  private ssrFor(e: CameraEffects): RestSSRNode {
    if (e.ssr) return e.ssr;
    const normals = texture(this.preTarget.texture);
    // SSRNode samples the normal node at other points too, so it gets the texture itself (it reads .rgb of it).
    const ssr = new RestSSRNode(texture(this.sceneTarget.texture), texture(this.preTarget.depthTexture!), normals as unknown as THREE.Node<"vec3">, e.camera);
    e.ssr = ssr;
    return ssr;
  }

  /** The accumulation quad: the running average of this frame into the other buffer. */
  private accumulateFor(e: CameraEffects, reflections: boolean): THREE.QuadMesh {
    let quad = e.accumulate.get(reflections);
    if (quad) return quad;
    const sceneColour = texture(this.sceneTarget.texture);
    let frame: Vec4Node = sceneColour;
    if (reflections) {
      const ssr = this.ssrFor(e);
      const hit = ssr.getTextureNode() as unknown as Vec4Node;
      // SSRNode gives the mirrored colour with its fade towards the reach in the alpha; how strongly the surface mirrors at this angle is added here (graphics.ts,
      // reflectionWeight). The surface fades by the same share, so a reflection can darken as well as brighten.
      const pre = texture(this.preTarget.texture);
      const d = texture(this.preTarget.depthTexture!).x as unknown as FloatNode;
      const viewPos = getViewPosition(uv(), d, uniform(e.camera.projectionMatrixInverse));
      const incident = e.camera instanceof THREE.PerspectiveCamera ? normalize(viewPos) : vec3(0, 0, -1);
      const strength = pre.w.mul(dot(incident, reflect(incident, normalize(pre.xyz))).add(1).div(2));
      const w = select(hit.w.greaterThan(0), strength, float(0)) as unknown as FloatNode;
      const mixed = vec4(sceneColour.xyz.mul(float(1).sub(w.mul(hit.w))).add(hit.xyz.mul(w)), sceneColour.w);
      frame = select(this.ssrOn.greaterThan(0.5), mixed, sceneColour);
    }
    const material = new THREE.NodeMaterial();
    material.name = "Rest image";
    material.fragmentNode = mix(this.prevTex, frame, this.weight);
    quad = new THREE.QuadMesh(material);
    quad.name = "Rest image";
    e.accumulate.set(reflections, quad);
    return quad;
  }

  /** The renderer's own context plus the occlusion of the soft light (made again when the renderer's context changes). */
  private aoContextFor(e: CameraEffects): THREE.ContextNode<unknown> {
    const base = this.renderer.contextNode;
    if (e.aoContext && e.aoBase === base) return e.aoContext;
    const occlusion = mix(float(1), e.ao.getTextureNode().sample(screenUV).x, this.aoMix);
    e.aoContext = builtinAOContext(occlusion, base);
    e.aoBase = base;
    return e.aoContext;
  }

  private resize(): void {
    const s = this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.floor(s.x)), h = Math.max(1, Math.floor(s.y));
    if (this.sceneTarget.width === w && this.sceneTarget.height === h) return;
    this.sceneTarget.setSize(w, h);
    this.preTarget.setSize(w, h);
    for (const t of this.acc) t.setSize(w, h);
  }

  /**
   * Draws one frame of the pipeline; the camera's projection already carries the sub-pixel shift of this sample.
   * A moving frame goes straight to the screen, exactly as without the pipeline (MSAA 4x, no effects), so orbiting costs nothing
   * extra. A rest frame shows the running average of the rest samples alone.
   */
  render(f: PipelineFrame): void {
    const r = this.renderer;
    const last = this.stats.last;
    last.prepass = last.ao = last.scene = last.ssr = last.accumulate = false;
    if (f.kind === "motion") {
      this.renderScene(f, false);
      last.scene = true;
      return;
    }
    this.resize();
    if (f.kind === "rest") {
      const e = this.effectsFor(f.camera);
      const ao = f.ambientOcclusion;
      const ssr = f.reflections;
      const target = r.getRenderTarget();
      if (ao || ssr) this.renderPrepass(f.camera);
      last.prepass = ao || ssr;

      e.ao.restSample = f.sample;
      e.ao.radius.value = f.aoRadiusMm;
      e.ao.thickness.value = f.aoRadiusMm;
      e.ao.measureFrom(f.camera, f.setback);
      // A length at the target of the view in pixels: the second column of the projection, over the distance in the perspective.
      const pixelsPerMm = ((f.camera.projectionMatrix.elements[5] / (f.camera instanceof THREE.OrthographicCamera ? 1 : f.viewDistance)) * this.sceneTarget.height) / 2;
      e.aoStart.value = AO_START * f.aoRadiusMm * pixelsPerMm;
      last.ao = ao;

      r.setRenderTarget(this.sceneTarget);
      this.renderScene(f, ao);
      last.scene = true;

      if (ssr) {
        const node = this.ssrFor(e);
        node.active = true;
        node.maxDistance.value = f.reflectionReachMm;
        node.thickness.value = f.reflectionReachMm * 0.05;
      }
      this.ssrOn.value = ssr ? 1 : 0;
      last.ssr = ssr;

      // The running average of the previous one and this frame.
      const next = 1 - this.current;
      this.accumulateInto(this.accumulateFor(e, ssr), next, f.weight);
      this.current = next;
      r.setRenderTarget(target);
      last.accumulate = true;
    }
    if (f.unseen) return;
    this.shownTex.value = this.acc[this.current]!.texture;
    this.output.render();
  }

  /**
   * The scene with the renderer's context of this pipeline: while ambient occlusion is on, every pass of the scene (moving frames and the
   * rest samples) is drawn with the occlusion context, at strength 0 and without computing GTAO where the frame
   * takes none. The moving frames and the rest samples share their render objects (the screen target and the MSAA target have the same
   * attachments, three.js RenderContexts), and a render object is built again whenever the renderer's context differs from the one it
   * was built with (RenderObject.getDynamicCacheKey): switching the context between the moving and the resting frames rebuilt the shader
   * of every object at the first frame of each, about half a second with a hundred bodies.
   */
  private renderScene(f: PipelineFrame, withOcclusion: boolean): void {
    const r = this.renderer;
    if (!f.ambientOcclusion) {
      r.render(this.scene, f.camera);
      return;
    }
    const e = this.effectsFor(f.camera);
    e.ao.active = withOcclusion;
    this.aoMix.value = withOcclusion ? f.aoStrength : 0;
    const context = r.contextNode;
    r.contextNode = this.aoContextFor(e);
    try {
      r.render(this.scene, f.camera);
    } finally {
      r.contextNode = context;
      e.ao.active = false;
    }
  }

  /** acc[into] = mix(acc[current], scene colour, weight). */
  private accumulateInto(quad: THREE.QuadMesh, into: number, weight: number): void {
    const r = this.renderer;
    this.prevTex.value = this.acc[this.current]!.texture;
    this.weight.value = weight;
    r.setRenderTarget(this.acc[into]!);
    quad.render(r);
  }

  /** Depth and normals (and the reflection strength) of the prepass layer, without MSAA and without the background. */
  private renderPrepass(camera: Camera): void {
    const r = this.renderer;
    const target = r.getRenderTarget();
    const mrtBefore = r.getMRT();
    const { background, backgroundNode } = this.scene;
    const mask = camera.layers.mask;
    this.scene.background = null;
    this.scene.backgroundNode = null;
    camera.layers.set(PREPASS_LAYER);
    r.setRenderTarget(this.preTarget);
    r.setMRT(this.prepassMrt);
    r.render(this.scene, camera);
    r.setMRT(mrtBefore);
    r.setRenderTarget(target);
    camera.layers.mask = mask;
    this.scene.background = background;
    this.scene.backgroundNode = backgroundNode;
  }

  dispose(): void {
    for (const e of this.effects.values()) {
      e.ao.dispose();
      e.ssr?.dispose();
      for (const q of e.accumulate.values()) (q.material as THREE.NodeMaterial).dispose();
    }
    this.effects.clear();
    this.sceneTarget.dispose();
    this.preTarget.dispose();
    for (const t of this.acc) t.dispose();
    this.output.dispose();
  }
}

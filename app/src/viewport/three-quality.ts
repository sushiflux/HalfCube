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
//     frame and never through motion vectors; mixed in by the share SSRNode weighs them with (graphics.ts, reflectionWeight);
//  4. the running average: acc = mix(acc, frame, 1 / (k + 1)), equal weights for every sample (sample 0 has weight 1);
//  5. output to the screen with the renderer's colour conversion, faded from the last moving frame over the first rest frames.
// Every colour, strength and reach comes from the theme's lighting values; this file only wires them.
import * as THREE from "three/webgpu";
import { builtinAOContext, dot, Fn, float, getViewPosition, materialReference, max, mix, mrt, normalView, normalize, reflect, screenUV, select, texture, uniform, uv, vec3, vec4 } from "three/tsl";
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

/** GTAO that draws only while the view is at rest and takes its rotation of the sampling directions from the rest sample index. */
class RestGTAONode extends GTAONode {
  active = false;
  sample = 0;

  override updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    // Off (camera moving, the held picture): the old result stays in the target and is multiplied away (strength 0), nothing is drawn.
    // False leaves the frame unmarked (NodeFrame.updateBeforeNode), so a pass with occlusion later in the same frame still computes it.
    if (!this.active) return false;
    // GTAO varies its directions by frame number for temporal filtering; the rest sample index makes that deterministic, so the
    // equal-weight average of the rest frames smooths its noise the same way every time.
    return super.updateBefore({ renderer: frame.renderer, frameId: this.sample } as unknown as THREE.NodeFrame);
  }
}

/**
 * SSR that draws only while the view is at rest (each rest frame traces its own reflections), as a plain mirror: no roughness blur,
 * and never fed with an earlier frame. SSRNode's shader reads `float(roughnessNode)` (a null node does not compile), so it gets a
 * constant 0; with a roughness node SSRNode would also blur into five mip levels every frame, which a mirror does not need, so the
 * blur passes are skipped and the unblurred texture is used.
 */
class RestSSRNode extends SSRNode {
  active = false;

  constructor(colour: THREE.Node, depth: THREE.Node, normal: THREE.Node<"vec3">, camera: Camera, metalness: FloatNode) {
    super(colour as never, depth as never, normal, { camera, metalnessNode: metalness, roughnessNode: float(0), reflectNonMetals: true });
  }

  override updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    if (!this.active) return undefined;
    // SSRNode.updateBefore renders one blur pass per mip level of its blur target after the reflections; with no levels listed it
    // renders none. (The roughness node must stay set: the reflection shader is compiled lazily inside this very call.)
    const blur = (this as unknown as { _blurRenderTarget: THREE.RenderTarget })._blurRenderTarget.texture;
    const mipmaps = blur.mipmaps;
    blur.mipmaps = [];
    try {
      return super.updateBefore(frame);
    } finally {
      blur.mipmaps = mipmaps;
    }
  }

  /** The traced reflections of this frame, unblurred. */
  override getTextureNode(): THREE.TextureNode {
    return (this as unknown as { _textureNode: THREE.TextureNode })._textureNode;
  }

  /**
   * SSRNode can fold in an earlier frame's reflections reprojected through a velocity buffer (setHistory). The rest pipeline never
   * does that: every frame's reflections come from that frame's own depth, normals and colours alone.
   */
  override setHistory(): this {
    throw new Error("The rest pipeline computes reflections from the current frame only; SSR history is not used.");
  }
}

/** The effects of one camera (the shaders bake its projection type in). */
interface CameraEffects {
  camera: Camera;
  ao: RestGTAONode;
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
  weight: number;
  fade: number;
  /** The fade starts from the last moving frame (rest sample 0 after moving frames). */
  holdPrevious: boolean;
  sample: number;
  ambientOcclusion: boolean;
  reflections: boolean;
  /** GTAO and SSR values for this frame (mm and shares), from the theme. */
  aoStrength: number;
  aoRadiusMm: number;
  reflectionReachMm: number;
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
  private held = -1;
  private readonly prepassMrt: THREE.MRTNode;
  private readonly effects = new Map<Camera, CameraEffects>();
  private readonly prevTex: THREE.TextureNode;
  private readonly weight = uniform(1);
  private readonly fade = uniform(1);
  private readonly aoMix = uniform(0);
  private readonly ssrOn = uniform(0);
  /** Which accumulation buffer the output fades from and which it shows (indices into acc). */
  private readonly heldIndex = uniform(0);
  private readonly currentIndex = uniform(0);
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
    // Three accumulation buffers: the last moving frame (held for the fade), the running average and the next one.
    this.acc = [0, 1, 2].map(() => new THREE.RenderTarget(1, 1, { ...half, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    const own = materialReference(REFLECT_PROPERTY, "float") as unknown as FloatNode;
    const strengthOf = Fn((builder: { material: unknown }) => (builder.material as Record<string, FloatNode | undefined>)[REFLECT_NODE] ?? own) as unknown as () => FloatNode;
    const reflectStrength = strengthOf();
    this.prepassMrt = mrt({ output: vec4(normalView, reflectStrength) });
    this.prevTex = texture(this.acc[0]!.texture);
    // The output binds each buffer once and picks by index. (Two texture nodes made from the same texture are merged into one
    // binding when the shader is built, NodeBuilder by getUniformHash, so swapping their values could never show two buffers.)
    const buffers = this.acc.map((t) => texture(t.texture));
    const pick = (index: FloatNode) => select(index.lessThan(0.5), buffers[0]!, select(index.lessThan(1.5), buffers[1]!, buffers[2]));
    // The alpha of the screen stays 1 (the grid blends with colour factors only).
    this.output = new THREE.RenderPipeline(renderer, vec4(mix(pick(this.heldIndex), pick(this.currentIndex), this.fade).xyz, 1));
  }

  private effectsFor(camera: Camera): CameraEffects {
    let e = this.effects.get(camera);
    if (e) return e;
    const depth = texture(this.preTarget.depthTexture!);
    const normals = texture(this.preTarget.texture);
    const ao = new RestGTAONode(depth, normals, camera);
    ao.useTemporalFiltering = true;
    e = { camera, ao, aoContext: null, aoBase: null, ssr: null, accumulate: new Map() };
    this.effects.set(camera, e);
    return e;
  }

  private ssrFor(e: CameraEffects): RestSSRNode {
    if (e.ssr) return e.ssr;
    const normals = texture(this.preTarget.texture);
    // SSRNode samples the normal node at other points too, so it gets the texture itself (it reads .rgb of it).
    const ssr = new RestSSRNode(texture(this.sceneTarget.texture), texture(this.preTarget.depthTexture!), normals as unknown as THREE.Node<"vec3">, e.camera, normals.w);
    e.ssr = ssr;
    return ssr;
  }

  /** The accumulation quad: the running average of this frame into the buffer that is not held and not the previous one. */
  private accumulateFor(e: CameraEffects, reflections: boolean): THREE.QuadMesh {
    let quad = e.accumulate.get(reflections);
    if (quad) return quad;
    const sceneColour = texture(this.sceneTarget.texture);
    let frame: Vec4Node = sceneColour;
    if (reflections) {
      const ssr = this.ssrFor(e);
      const hit = ssr.getTextureNode() as unknown as Vec4Node;
      // The share SSRNode weighed the reflection with, reconstructed at this pixel (graphics.ts, reflectionWeight): the surface fades
      // by the same share, so a reflection can darken as well as brighten.
      const pre = texture(this.preTarget.texture);
      const d = texture(this.preTarget.depthTexture!).x as unknown as FloatNode;
      const viewPos = getViewPosition(uv(), d, uniform(e.camera.projectionMatrixInverse));
      const n = normalize(pre.xyz);
      const incident = e.camera instanceof THREE.PerspectiveCamera ? normalize(viewPos) : vec3(0, 0, -1);
      const r = reflect(incident, n);
      const fresnel = dot(incident, r).add(1).div(2);
      const planeDistance = hit.w.mul(max(dot(r, n), 0));
      const ratio = max(float(1).sub(planeDistance.div(ssr.maxDistance)), 0);
      const w = select(hit.w.greaterThan(0), pre.w.mul(fresnel).mul(ratio).mul(ratio).min(1), float(0)) as unknown as FloatNode;
      const mixed = vec4(sceneColour.xyz.mul(float(1).sub(w)).add(hit.xyz), sceneColour.w);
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
   * extra. The first rest frame after moving frames first draws that same plain picture into a buffer of its own (the camera has
   * not moved since): the source the display fades from while ambient occlusion and reflections come in.
   */
  render(f: PipelineFrame): void {
    const r = this.renderer;
    const last = this.stats.last;
    last.prepass = last.ao = last.scene = last.ssr = last.accumulate = false;
    if (f.kind === "motion") {
      this.held = -1;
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

      if (f.sample === 0) this.held = -1;
      if (f.holdPrevious && (ao || ssr)) {
        // The picture of the last moving frame: no shift (sample 0), no effects, weight 1.
        r.setRenderTarget(this.sceneTarget);
        this.renderScene(f, false);
        this.held = this.nextBuffer();
        this.accumulateInto(this.accumulateFor(e, false), this.held, 1);
      }

      e.ao.sample = f.sample;
      e.ao.radius.value = f.aoRadiusMm;
      e.ao.thickness.value = f.aoRadiusMm;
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

      // The running average into a buffer that is neither the held one nor the previous average.
      const next = this.nextBuffer();
      this.accumulateInto(this.accumulateFor(e, ssr), next, f.weight);
      this.current = next;
      r.setRenderTarget(target);
      last.accumulate = true;
    }
    const fading = this.held >= 0 && f.kind === "rest" && f.fade < 1;
    this.heldIndex.value = fading ? this.held : this.current;
    this.currentIndex.value = this.current;
    this.fade.value = fading ? f.fade : 1;
    this.output.render();
  }

  /**
   * The scene with the renderer's context of this pipeline: while ambient occlusion is on, every pass of the scene (moving frames, the
   * held picture and the rest samples) is drawn with the occlusion context, at strength 0 and without computing GTAO where the frame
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

  /** The accumulation buffer after the current one that is not held. */
  private nextBuffer(): number {
    let next = (this.current + 1) % 3;
    if (next === this.held) next = (next + 1) % 3;
    return next;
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
    const background = this.scene.background;
    const mask = camera.layers.mask;
    this.scene.background = null;
    camera.layers.set(PREPASS_LAYER);
    r.setRenderTarget(this.preTarget);
    r.setMRT(this.prepassMrt);
    r.render(this.scene, camera);
    r.setMRT(mrtBefore);
    r.setRenderTarget(target);
    camera.layers.mask = mask;
    this.scene.background = background;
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

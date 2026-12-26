import * as THREE from 'three';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { settings, type Quality } from '../settings';
import { GradeEffect } from './grade';
import { environmentTexture, HANGAR_LOOK, lookFor, type Look } from './looks';

/** Something painted straight onto the finished frame (the menu's orange). */
export interface Overlay { render(renderer: THREE.WebGLRenderer): void }

export interface QualityProfile {
  bloom: boolean; scale: number; dynamicLights: number; debris: boolean; particles: number; maxDpr: number;
  /** shadow map size for the one shadow-casting light (0 = no shadows) */
  shadows: number;
  /** screen-space ambient occlusion (half resolution, depth-aware upsample) */
  ao: boolean;
  /** ambient dust drifting around the camera */
  dust: boolean;
}

/**
 * Default has to hold 60 FPS on a 2019 integrated GPU at 1080p (design doc §0.2), so shadows and AO are High
 * only; the grade, dust and the particle shaders cost next to nothing and run everywhere but Low.
 */
export const QUALITY: Record<Quality, QualityProfile> = {
  low: { bloom: false, scale: 0.75, dynamicLights: 2, debris: false, particles: 0.5, maxDpr: 1, shadows: 0, ao: false, dust: false },
  default: { bloom: true, scale: 1, dynamicLights: 4, debris: true, particles: 1, maxDpr: 1.5, shadows: 0, ao: false, dust: true },
  high: { bloom: true, scale: 1, dynamicLights: 4, debris: true, particles: 1.5, maxDpr: 2, shadows: 1024, ao: true, dust: true },
};

/** What a headset flies with, whatever the page is set to: only the parts that aren't about the composer count (vr/). */
export const HEADSET: QualityProfile = { bloom: false, scale: 1, dynamicLights: 4, debris: true, particles: 0.7, maxDpr: 1, shadows: 0, ao: false, dust: true };

/**
 * The canvas needs no multisampling: the composer draws off screen and SMAA finishes the frame. A headset has no
 * composer (vr/), so its buffers do, and three decides that from the canvas's `antialias` attribute, read once when
 * it is built. Answer yes to that one read and leave the canvas as it is.
 */
function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const own = canvas as { getContext?: unknown };
  let gl: { getContextAttributes?: unknown } | null = null;
  own.getContext = (type: '2d', attributes?: CanvasRenderingContext2DSettings) => {
    const context = HTMLCanvasElement.prototype.getContext.call(canvas, type, attributes);
    if (context) {
      gl = context as { getContextAttributes?: unknown };
      const actual = (context as unknown as WebGL2RenderingContext).getContextAttributes();
      gl.getContextAttributes = () => ({ ...actual, antialias: true });
    }
    return context;
  };
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
  } finally {
    // both overrides sit on the instances, so deleting them uncovers the real methods
    delete own.getContext;
    if (gl) delete (gl as { getContextAttributes?: unknown }).getContextAttributes;
  }
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private renderPass: RenderPass;
  private composer: EffectComposer;
  private aoPass: N8AOPostPass;
  private bloomPass: EffectPass;
  private plainPass: EffectPass;
  private bloom: BloomEffect;
  private grades = [new GradeEffect(), new GradeEffect()];
  private environments = new Map<Look, THREE.Texture>();
  look: Look = HANGAR_LOOK;
  /** drawn over everything, after grading; null = nothing */
  overlay: Overlay | null = null;
  quality: Quality = 'default';
  profile: QualityProfile = QUALITY.default;
  private qualityListeners = new Set<(p: QualityProfile) => void>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.info.autoReset = false;
    // Stays on at every tier: low quality just has no shadow-casting light, so toggling quality never
    // flips this flag (which would force every material to recompile).
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2500);
    this.scene.background = new THREE.Color(0x020306);

    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Ambient occlusion from the depth buffer (normals reconstructed, no second geometry pass). Corners,
    // floor contact under props and crevices in the rock darken, so props stop looking pasted on.
    this.aoPass = new N8AOPostPass(this.scene, this.camera, 512, 512);
    // Additive effects never write depth, so AO only darkens them a little where they overlap walls. Auto-detecting
    // transparency would traverse the whole scene and re-render every transparent object each frame.
    this.aoPass.autoDetectTransparency = false;
    this.aoPass.configuration.transparencyAware = false;
    // world-space radius sized for these rooms: props are meters across, halls hundreds
    this.aoPass.configuration.aoRadius = 10;
    this.aoPass.configuration.distanceFalloff = 1;
    this.aoPass.configuration.intensity = 3;
    this.aoPass.configuration.color = new THREE.Color(0x05070c);
    this.aoPass.configuration.gammaCorrection = false;
    // 16 samples at half resolution with a depth-aware upsample: close to full-res quality at a quarter of the cost
    this.aoPass.setQualityMode('Medium');
    this.aoPass.configuration.halfRes = true;
    this.composer.addPass(this.aoPass);

    // Only real light sources pass the threshold, and the halo stays tight: glow should sit on a lamp or an
    // engine, not wash the wall behind it.
    this.bloom = new BloomEffect({ intensity: 0.82, luminanceThreshold: 1.0, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.62 });
    this.bloomPass = new EffectPass(this.camera, this.bloom, this.grades[0]!);
    this.plainPass = new EffectPass(this.camera, this.grades[1]!);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.plainPass);
    const finish = new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM }));
    // the darks are long, smooth gradients; without dithering 8 bits show them as rings
    (finish.fullscreenMaterial as THREE.Material).dithering = true;
    this.composer.addPass(finish);
    this.setQuality(settings.quality === 'auto' ? 'default' : settings.quality);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Called with the new profile whenever the quality tier changes. */
  onQuality(fn: (p: QualityProfile) => void): void { this.qualityListeners.add(fn); }

  setQuality(q: Quality): void {
    this.quality = q;
    this.profile = QUALITY[q];
    this.bloomPass.enabled = this.profile.bloom;
    this.plainPass.enabled = !this.profile.bloom;
    this.aoPass.enabled = this.profile.ao;
    this.resize();
    for (const l of this.qualityListeners) l(this.profile);
  }

  /** Reflections for a look, built the first time it is asked for. */
  environment(look: Look): THREE.Texture {
    let t = this.environments.get(look);
    if (!t) { t = environmentTexture(this.renderer, look); this.environments.set(look, t); }
    return t;
  }

  /** Light and grade the main scene for a map. */
  setArenaLook(arenaId: string): Look {
    const look = lookFor(arenaId);
    this.look = look;
    this.scene.environment = this.environment(look);
    this.scene.environmentIntensity = look.env.intensity;
    return look;
  }

  /** True while a headset is showing frames. three owns the drawing buffer then, and `renderXr` replaces `render`. */
  get presenting(): boolean { return this.renderer.xr.isPresenting; }

  resize(): void {
    if (this.presenting) return; // called again when the session ends
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.profile.maxDpr) * this.profile.scale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Horizontal FOV in degrees → vertical for the current aspect. */
  setHorizontalFov(deg: number): void {
    const v = 2 * Math.atan(Math.tan((deg * Math.PI) / 360) / this.camera.aspect) * (180 / Math.PI);
    if (Math.abs(v - this.camera.fov) > 0.01) {
      this.camera.fov = v;
      this.camera.updateProjectionMatrix();
    }
  }

  render(dt: number, view?: { scene: THREE.Scene; camera: THREE.PerspectiveCamera }): void {
    this.renderPass.mainScene = view?.scene ?? this.scene;
    this.renderPass.mainCamera = view?.camera ?? this.camera;
    this.aoPass.enabled = !view && this.profile.ao;
    for (const g of this.grades) g.setLook(view ? HANGAR_LOOK : this.look);
    this.renderer.info.reset();
    this.composer.render(dt);
    this.overlay?.render(this.renderer);
  }

  /** Straight into the headset's buffers, both eyes. The grade runs inside the materials there (vr/grade.ts). */
  renderXr(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.renderer.info.reset();
    this.renderer.render(scene, camera);
  }

  get drawCalls(): number { return this.renderer.info.render.calls; }
  get triangles(): number { return this.renderer.info.render.triangles; }
}

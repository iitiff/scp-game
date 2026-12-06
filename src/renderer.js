// =============================================================
// Renderer：低解析度 PS1 風格 3D 渲染、手電筒與燈光池
// =============================================================
import * as THREE from 'three';
import { QUALITY } from './config.js';

export class Renderer {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.gl.setPixelRatio(1);
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(settings.fov || 72, 1, 0.05, 60);
    this.camera.rotation.order = 'YXZ';
    this.jitterU = { value: new THREE.Vector3(320, 240, settings.jitter ? 1 : 0) };
    // 手電筒
    this.flashlight = new THREE.SpotLight(0xfff0d0, 0, 24, 0.5, 0.55, 1.1);
    this.flashlight.position.set(0.15, -0.15, 0);
    this.flashTarget = new THREE.Object3D(); this.flashTarget.position.set(0, -0.05, -1);
    this.camera.add(this.flashlight, this.flashTarget); this.flashlight.target = this.flashTarget;
    // 特殊燈（誘餌光源、重力場等）
    this.special = new THREE.PointLight(0xff40ff, 0, 14, 1.2);
    // 心理效果用的玩家周圍微光
    this.selfLight = new THREE.PointLight(0x8090a0, 0.35, 5, 1.5);
    this.camera.add(this.selfLight);
    this.pool = [];
    this.applyQuality();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  get quality() {
    let q = this.settings.quality;
    if (q === 'auto') q = (matchMedia('(pointer: coarse)').matches || window.innerWidth < 900) ? 'low' : 'medium';
    return QUALITY[q] || QUALITY.medium;
  }
  get fogFar() { return this.quality.fogFar; }

  applyQuality() {
    const q = this.quality;
    for (const l of this.pool) l.parent && l.parent.remove(l);
    this.pool = [];
    for (let i = 0; i < q.lights; i++) this.pool.push(new THREE.PointLight(0xffffff, 0, 11, 1.25));
    this.jitterU.value.z = this.settings.jitter ? 1 : 0;
    this.camera.fov = this.settings.fov || 72; this.camera.updateProjectionMatrix();
    if (this.scene) this.attach(this.scene);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const s = this.quality.scale;
    this.gl.setSize(Math.max(160, Math.floor(w * s)), Math.max(120, Math.floor(h * s)), false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.jitterU.value.x = Math.floor(w * s * 0.5); this.jitterU.value.y = Math.floor(h * s * 0.5);
  }

  // PS1 頂點抖動（可在設定中關閉）
  ps1(mat) {
    const U = this.jitterU;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uJitter = U;
      sh.vertexShader = 'uniform vec3 uJitter;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nif (uJitter.z > 0.5) { vec2 g = uJitter.xy; gl_Position.xy = floor(gl_Position.xy / gl_Position.w * g + 0.5) / g * gl_Position.w; }');
    };
    mat.customProgramCacheKey = () => 'ps1';
    return mat;
  }

  attach(scene) {
    this.scene = scene;
    scene.add(this.camera, this.special);
    for (const l of this.pool) scene.add(l);
  }

  // 依玩家位置把燈光池指派給最近的開啟燈具
  updateLights(world, px, pz, t) {
    const cand = [];
    for (const lamp of world.lamps) {
      if (!lamp.on) continue;
      const dx = lamp.x - px, dz = lamp.z - pz; const d2 = dx * dx + dz * dz;
      if (d2 < 30 * 30) cand.push([d2, lamp]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < this.pool.length; i++) {
      const L = this.pool[i]; const c = cand[i];
      if (!c) { L.intensity = 0; continue; }
      const lamp = c[1];
      L.position.set(lamp.x, 2.75, lamp.z);
      L.color.copy(lamp.color);
      let k = lamp.flick ?? 1;
      if (lamp.alarm) k = 0.4 + 0.6 * Math.max(0, Math.sin(t * 4 + lamp.cx));
      L.intensity = 5.5 * k;
    }
  }

  render() { if (this.scene) this.gl.render(this.scene, this.camera); }
}

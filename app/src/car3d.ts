import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type Body = 'truck' | 'suv' | 'sedan' | 'van';
export type ZoneState = { level: number; flagged: boolean; recalled: boolean; label?: string };

// where each zone sits, as a fraction of the car's bounding box (x: -1 left .. 1 right, y: 0 floor .. 1 roof, z: -1 rear .. 1 front)
const ANCHORS: Record<string, [number, number, number][]> = {
  airbags: [[0.28, 0.62, 0.22]],
  belts_seats: [[0.28, 0.55, -0.05], [-0.28, 0.55, -0.05]],
  brakes: [], wheels_tires: [], suspension: [],
  steering: [[0.3, 0.6, 0.32]],
  engine: [[0, 0.55, 0.78]],
  powertrain: [[0, 0.18, 0.15]],
  fuel_battery: [[0, 0.18, -0.45]],
  electrical: [[0, 0.68, 0.3]],
  lights: [[0.7, 0.45, 0.98], [-0.7, 0.45, 0.98], [0.7, 0.5, -0.98], [-0.7, 0.5, -0.98]],
  visibility: [[0, 0.8, 0.45]],
  camera: [[0, 0.55, -1.0]],
  driver_assist: [[0, 0.85, 0.4]],
  body: [[1.0, 0.5, 0.0], [-1.0, 0.5, 0.0]],
};

function glowTexture(rgb: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${rgb},0.55)`); gr.addColorStop(0.35, `rgba(${rgb},0.28)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.beginPath(); g.arc(64, 64, 17, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.arc(64, 64, 12.5, 0, Math.PI * 2); g.fillStyle = `rgb(${rgb})`; g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function ringTexture(rgb: string) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = `rgba(${rgb},1)`; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class CarView {
  el: HTMLElement; renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera: THREE.PerspectiveCamera; controls: OrbitControls;
  car?: THREE.Group; body?: Body; box = new THREE.Box3(); wheels: THREE.Vector3[] = [];
  spots = new Map<string, { glows: THREE.Sprite[]; rings: THREE.Sprite[]; state: ZoneState }>();
  labelsEl: HTMLDivElement; labels = new Map<string, HTMLDivElement>();
  tex = { red: glowTexture('229,72,77'), amber: glowTexture('245,158,11'), grey: glowTexture('120,124,130'), ring: ringTexture('229,72,77'), ringGrey: ringTexture('22,24,27') };
  raf = 0; t0 = performance.now(); disposed = false; drops: { s: THREE.Sprite; t: number; to: THREE.Vector3 }[] = [];
  static cache = new Map<string, Promise<THREE.Group>>();

  zoomK = 1;
  constructor(el: HTMLElement, opts: { autoRotate?: boolean; interactive?: boolean; zoom?: number } = {}) {
    this.el = el; this.zoomK = opts.zoom ?? 1;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    el.appendChild(this.renderer.domElement);
    this.labelsEl = document.createElement('div'); this.labelsEl.className = 'car-labels'; el.appendChild(this.labelsEl);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.camera.position.set(5.2, 2.6, 5.6);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.enablePan = false; this.controls.enableZoom = false;
    this.controls.autoRotate = opts.autoRotate ?? true; this.controls.autoRotateSpeed = 0.7;
    this.controls.minPolarAngle = 0.6; this.controls.maxPolarAngle = 1.45;
    this.controls.enabled = opts.interactive ?? true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4cb, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 7, 3); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -4; sun.shadow.camera.right = 4; sun.shadow.camera.top = 4; sun.shadow.camera.bottom = -4; sun.shadow.radius = 6;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-5, 3, -4); this.scene.add(fill);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.12 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    new ResizeObserver(() => this.resize()).observe(el); this.resize();
    const loop = () => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.tick(); };
    loop();
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h;
    const a = w / h; this.camera.fov = 30; this.camera.zoom = this.zoomK * (a < 0.75 ? 0.7 : a < 1.1 ? 0.82 : 1);
    if (a < 1.1) this.camera.setViewOffset(w, h, 0, -h * 0.07, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  static load(body: Body) {
    if (!this.cache.has(body)) this.cache.set(body, new GLTFLoader().loadAsync(`/models/${body}.glb`).then((g) => g.scene));
    return this.cache.get(body)!;
  }

  async setBody(body: Body) {
    if (this.body === body && this.car) return;
    this.body = body;
    const src = await CarView.load(body);
    if (this.disposed || this.body !== body) return;
    if (this.car) this.scene.remove(this.car);
    const car = src.clone(true);
    car.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const m = (o.material as THREE.MeshStandardMaterial).clone();
        m.map = m.map; // keep shading groups
        m.color = new THREE.Color(0xffffff); m.roughness = 0.55; m.metalness = 0.0;
        // desaturate the palette texture into a warm clay look
        m.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
            vec3 src = diffuseColor.rgb;
            float lum = dot(src, vec3(0.299,0.587,0.114));
            bool glass = src.b > src.r + 0.08 && src.b >= src.g;
            vec3 clay = lum < 0.12 ? vec3(0.16,0.17,0.18) : glass ? vec3(0.30,0.33,0.37) : vec3(0.93,0.925,0.91);
            diffuseColor.rgb = clay;`);
        };
        o.material = m;
      }
    });
    car.scale.setScalar(1.25);
    car.rotation.y = 0;
    this.scene.add(car); this.car = car;
    car.updateMatrixWorld(true);
    this.box.setFromObject(car);
    this.wheels = [];
    car.traverse((o) => {
      if (/^wheel-(front|back)-(left|right)$/.test(o.name)) {
        const b = new THREE.Box3().setFromObject(o); const c = new THREE.Vector3(); b.getCenter(c);
        this.wheels.push(c);
      }
    });
    const size = new THREE.Vector3(); this.box.getSize(size);
    const ctr = new THREE.Vector3(); this.box.getCenter(ctr);
    this.controls.target.set(ctr.x, size.y * 0.6, ctr.z);
    const dist = Math.max(size.z, size.x * 2) * 1.95;
    this.camera.position.set(ctr.x + dist * 0.7, size.y * 1.25, ctr.z + dist * 0.72);
    const keep = new Map(this.spots);
    this.clearSpots();
    for (const [z, s] of keep) this.setZone(z, s.state);
  }

  anchor(zone: string): THREE.Vector3[] {
    const b = this.box, s = new THREE.Vector3(); b.getSize(s); const c = new THREE.Vector3(); b.getCenter(c);
    if (zone === 'brakes' || zone === 'wheels_tires' || zone === 'suspension') {
      const off = zone === 'suspension' ? 0.22 : zone === 'brakes' ? 0.02 : -0.02;
      return this.wheels.map((w) => new THREE.Vector3(w.x + Math.sign(w.x - c.x) * s.x * 0.06, w.y + off * s.y, w.z));
    }
    return (ANCHORS[zone] || [[0, 0.5, 0]]).map(([x, y, z]) => new THREE.Vector3(c.x + x * s.x / 2, b.min.y + y * s.y, c.z + z * s.z / 2));
  }

  clearSpots() {
    for (const s of this.spots.values()) { [...s.glows, ...s.rings].forEach((sp) => this.scene.remove(sp)); }
    this.spots.clear();
    this.labels.forEach((l) => l.remove()); this.labels.clear();
  }

  setZones(zs: Record<string, ZoneState>) {
    for (const z of [...this.spots.keys()]) if (!zs[z]) this.removeZone(z);
    for (const [z, s] of Object.entries(zs)) this.setZone(z, s);
  }
  removeZone(z: string) {
    const s = this.spots.get(z); if (!s) return;
    [...s.glows, ...s.rings].forEach((sp) => this.scene.remove(sp)); this.spots.delete(z);
    this.labels.get(z)?.remove(); this.labels.delete(z);
  }
  setZone(zone: string, state: ZoneState): void {
    let s = this.spots.get(zone);
    if (!s) {
      if (!this.car) { this.spots.set(zone, { glows: [], rings: [], state }); return; }
      const pts = this.anchor(zone);
      const glows = pts.map((p) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.grey, depthTest: false, transparent: true })); sp.position.copy(p); sp.renderOrder = 10; this.scene.add(sp); return sp; });
      const rings = pts.map((p) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.ring, depthTest: false, transparent: true, opacity: 0 })); sp.position.copy(p); sp.renderOrder = 11; this.scene.add(sp); return sp; });
      s = { glows, rings, state }; this.spots.set(zone, s);
    }
    if (!s.glows.length && this.car) { this.spots.delete(zone); this.setZone(zone, state); return; }
    s.state = state;
    const tex = state.flagged ? this.tex.red : state.level > 0.35 ? this.tex.amber : this.tex.grey;
    s.glows.forEach((g) => { (g.material as THREE.SpriteMaterial).map = tex; (g.material as THREE.SpriteMaterial).needsUpdate = true; });
    let lab = this.labels.get(zone);
    if (state.label) {
      if (!lab) { lab = document.createElement('div'); lab.className = 'car-label'; this.labelsEl.appendChild(lab); this.labels.set(zone, lab); }
      lab.textContent = state.label; lab.classList.toggle('hot', state.flagged);
    } else if (lab) { lab.remove(); this.labels.delete(zone); }
  }

  drop(zone: string) {
    const s = this.spots.get(zone); if (!s || !s.glows.length) return;
    const to = s.glows[0].position.clone();
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.red, depthTest: false, transparent: true }));
    sp.position.set(to.x, to.y + 2.2, to.z); sp.scale.setScalar(0.32); sp.renderOrder = 12; this.scene.add(sp);
    this.drops.push({ s: sp, t: performance.now(), to });
  }

  tick() {
    const now = performance.now(), t = (now - this.t0) / 1000;
    this.controls.update();
    const sz = new THREE.Vector3(); this.box.getSize(sz); const unit = Math.max(sz.x, 0.8);
    for (const s of this.spots.values()) {
      const lv = Math.max(0.05, Math.min(1, s.state.level));
      const base = unit * (0.14 + 0.3 * Math.sqrt(lv));
      s.glows.forEach((g, i) => { const pulse = s.state.flagged ? 1 + 0.08 * Math.sin(t * 3 + i) : 1; g.scale.setScalar(base * pulse); (g.material as THREE.SpriteMaterial).opacity = 0.75 + 0.25 * Math.sqrt(lv); });
      s.rings.forEach((r, i) => {
        if (!s.state.label) { (r.material as THREE.SpriteMaterial).opacity = 0; return; }
        const ph = ((t * 0.7 + i * 0.13) % 1);
        r.scale.setScalar(base * (0.6 + ph * 1.6));
        (r.material as THREE.SpriteMaterial).opacity = s.state.flagged ? (1 - ph) * 0.8 : 0;
      });
    }
    this.drops = this.drops.filter((d) => {
      const k = Math.min(1, (now - d.t) / 900);
      const e = k * k;
      d.s.position.set(d.to.x, d.to.y + 2.2 * (1 - e), d.to.z);
      if (k >= 1) { this.scene.remove(d.s); const s = [...this.spots.values()].find((x) => x.glows[0]?.position.equals(d.to)); if (s) s.glows.forEach((g) => g.scale.multiplyScalar(1.6)); return false; }
      return true;
    });
    this.renderer.render(this.scene, this.camera);
    // labels follow the first anchor of each zone
    const w = this.el.clientWidth, h = this.el.clientHeight;
    for (const [z, lab] of this.labels) {
      const s = this.spots.get(z); if (!s || !s.glows.length) continue;
      const p = s.glows[0].position.clone().project(this.camera);
      const x = Math.max(4, Math.min(((p.x + 1) / 2) * w, w - lab.offsetWidth - 4)); // keep the whole label inside the view on narrow screens
      lab.style.transform = `translate(${x}px, ${((1 - p.y) / 2) * h}px)`;
    }
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.controls.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove(); this.labelsEl.remove();
  }
}

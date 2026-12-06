import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type LotCar = { m: number; rank: number; mk: string; md: string; yr: string; z: string; hit: [string, string] | null; sl: string | null; body: 'truck' | 'suv' | 'sedan' | 'van' };
export type LotHud = (s: { row: number; done: boolean }) => void;

const BODIES = ['sedan', 'suv', 'truck', 'van'] as const;
const ease = (k: number) => 1 - Math.pow(1 - k, 3);
const smooth = (k: number) => k * k * (3 - 2 * k);

function blobTexture(rgb: string, a0: number) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${rgb},${a0})`); gr.addColorStop(0.5, `rgba(${rgb},${a0 * 0.45})`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bayTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#E3E0D8'; g.fillRect(0, 0, 64, 128);
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 10, 3, 108);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

// One merged, low-poly geometry per body: the Kenney body plus simple wheels (keeps 3,500 cars cheap to draw).
async function carGeometry(body: string) {
  const g = (await new GLTFLoader().loadAsync(`/models/${body}.glb`)).scene;
  g.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = []; let mat: THREE.MeshStandardMaterial | null = null;
  g.traverse((o: any) => {
    if (!o.isMesh) return;
    mat ??= o.material;
    const src = o.geometry as THREE.BufferGeometry;
    if (/^wheel/.test(o.name)) {
      const b = new THREE.Box3().setFromObject(o), c = new THREE.Vector3(), s = new THREE.Vector3(); b.getCenter(c); b.getSize(s);
      const alongZ = s.z < s.x; // a spare wheel on the tailgate faces backwards
      const cy = new THREE.CylinderGeometry(s.y / 2, s.y / 2, alongZ ? s.z : s.x, 10, 1);
      if (alongZ) cy.rotateX(Math.PI / 2); else cy.rotateZ(Math.PI / 2);
      cy.translate(c.x, c.y, c.z);
      const uv0 = [src.attributes.uv.getX(0), src.attributes.uv.getY(0)];
      const uv = cy.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv0[0], uv0[1]);
      parts.push(cy.index ? cy.toNonIndexed() : cy);
    } else {
      const gg = src.clone(); gg.applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
      parts.push(gg.index ? gg.toNonIndexed() : gg);
    }
  });
  const geo = mergeGeometries(parts)!; geo.computeBoundingBox();
  return { geo, map: mat!.map };
}

export class Lot {
  el: HTMLElement; renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600); controls: OrbitControls;
  cars: LotCar[]; months: number; hud: LotHud; raf = 0; disposed = false;
  meshes: { mesh: THREE.InstancedMesh; ids: number[] }[] = []; blobs!: THREE.InstancedMesh; glows!: THREE.InstancedMesh; pick!: THREE.InstancedMesh;
  pos: THREE.Vector3[] = []; sx = 1.8; sz = 3.6; t0 = 0; playing = false; lastRow = -2; settled = false;
  onPick?: (c: LotCar | null, x: number, y: number) => void; onOpen?: (c: LotCar) => void;
  static ROW = 0.38; static FALL = 0.55;

  constructor(el: HTMLElement, cars: LotCar[], months: number, hud: LotHud) {
    this.el = el; this.cars = cars; this.months = months; this.hud = hud;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    el.appendChild(this.renderer.domElement);
    const bg = new THREE.Color('#F7F6F2'); this.scene.background = bg; this.scene.fog = new THREE.Fog(bg, 90, 330);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4cb, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(30, 60, 25); this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5); fill.position.set(-40, 20, -30); this.scene.add(fill);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true; this.controls.autoRotateSpeed = 0.45; this.controls.addEventListener('start', () => { this.controls.autoRotate = false; }); this.controls.maxPolarAngle = 1.35; this.controls.minDistance = 8; this.controls.maxDistance = 260; this.controls.enabled = false;
    new ResizeObserver(() => this.resize()).observe(el); this.resize();
    this.renderer.domElement.addEventListener('pointermove', (e) => this.hover(e));
    this.renderer.domElement.addEventListener('pointerleave', () => this.onPick?.(null, 0, 0));
    this.renderer.domElement.addEventListener('click', (e) => { const c = this.hit(e); if (c && this.settled) this.onOpen?.(c); });
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  async build() {
    const geos = await Promise.all(BODIES.map(carGeometry));
    if (this.disposed) return;
    const bb = geos[1].geo.boundingBox!, size = new THREE.Vector3(); bb.getSize(size);
    const K = 1.0; this.sx = size.x * K * 1.55; this.sz = size.z * K * 1.45;
    const W = this.sx * 100, D = this.sz * this.months;
    this.cars.forEach((c) => this.pos.push(new THREE.Vector3((c.rank - 49.5) * this.sx, 0, -c.m * this.sz)));
    // ground with parking bays
    const tex = bayTexture(); tex.repeat.set(100, this.months);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(-this.sx / 2 + this.sx / 2, 0, -D / 2 + this.sz / 2); this.scene.add(ground);
    const white = new THREE.Color(1, 1, 1), red = new THREE.Color('#E5484D').multiplyScalar(1.05);
    BODIES.forEach((b, bi) => {
      const ids = this.cars.map((c, i) => (c.body === b ? i : -1)).filter((i) => i >= 0);
      if (!ids.length) return;
      const m = new THREE.MeshStandardMaterial({ map: geos[bi].map, roughness: 0.55, metalness: 0 });
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          vec3 src = diffuseColor.rgb; float lum = dot(src, vec3(0.299,0.587,0.114));
          bool glass = src.b > src.r + 0.08 && src.b >= src.g;
          diffuseColor.rgb = lum < 0.12 ? vec3(0.16,0.17,0.18) : glass ? vec3(0.30,0.33,0.37) : vec3(0.93,0.925,0.91);`);
      };
      const mesh = new THREE.InstancedMesh(geos[bi].geo, m, ids.length);
      ids.forEach((id, k) => mesh.setColorAt(k, this.cars[id].hit ? red : white));
      mesh.frustumCulled = false; this.scene.add(mesh); this.meshes.push({ mesh, ids });
    });
    const n = this.cars.length;
    const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: blobTexture('40,38,34', 0.5), transparent: true, depthWrite: false }), n);
    this.glows = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: blobTexture('229,72,77', 0.85), transparent: true, depthWrite: false }), n);
    this.blobs.frustumCulled = this.glows.frustumCulled = false; this.blobs.renderOrder = 1; this.glows.renderOrder = 2;
    this.scene.add(this.blobs, this.glows);
    this.pick = new THREE.InstancedMesh(new THREE.BoxGeometry(size.x, size.y, size.z).translate(0, size.y / 2, 0), new THREE.MeshBasicMaterial({ visible: false }), n);
    this.cars.forEach((_, i) => { const mm = new THREE.Matrix4().setPosition(this.pos[i]); this.pick.setMatrixAt(i, mm); });
    this.pick.computeBoundingSphere(); this.scene.add(this.pick);
    this.layout(-1);
    const loop = () => { if (this.disposed) return; this.raf = requestAnimationFrame(loop); this.tick(); };
    loop();
  }

  // start pose without playing (used when a page asks to hold, e.g. ?hold)
  stage0() { this.t0 = -1; this.layout(0); const c = this.camAt(0); this.camera.position.copy(c.p); this.controls.target.copy(c.t); this.camera.lookAt(c.t); }
  play() { this.controls.autoRotate = false; this.t0 = performance.now(); this.playing = true; this.settled = false; this.controls.enabled = false; this.lastRow = -2; }
  get playTime() { return Lot.ROW * this.months + Lot.FALL + 1.6; }

  // y offset and scale per car at play time t (seconds)
  layout(t: number) {
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const kOf = (i: number) => { const c = this.cars[i]; const st = c.m * Lot.ROW + c.rank * 0.0022; return t < 0 ? 1 : Math.max(0, Math.min(1, (t - st) / Lot.FALL)); };
    for (const { mesh, ids } of this.meshes) {
      ids.forEach((id, k) => {
        const kk = kOf(id);
        if (kk <= 0) { mesh.setMatrixAt(k, hidden); return; }
        p.copy(this.pos[id]); p.y = (1 - ease(kk)) * 7; s.setScalar(1); mat.compose(p, q, s); mesh.setMatrixAt(k, mat);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    const now = t < 0 ? 1e9 : t;
    this.cars.forEach((c, i) => {
      const kk = kOf(i);
      p.copy(this.pos[i]); p.y = 0.02;
      s.set(this.sx * 0.95 * kk, 1, this.sz * 0.8 * kk); mat.compose(p, q, s); this.blobs.setMatrixAt(i, kk > 0 ? mat : hidden);
      if (c.hit && kk >= 1) {
        const since = now - (c.m * Lot.ROW + c.rank * 0.0022 + Lot.FALL);
        const pop = since < 0.5 ? 1 + 0.9 * (1 - since / 0.5) : 1;
        p.y = 0.03; s.set(this.sx * 1.7 * pop, 1, this.sz * 1.05 * pop); mat.compose(p, q, s); this.glows.setMatrixAt(i, mat);
      } else this.glows.setMatrixAt(i, hidden);
    });
    this.blobs.instanceMatrix.needsUpdate = true; this.glows.instanceMatrix.needsUpdate = true;
  }

  camAt(t: number) {
    // a dolly that starts beside the first list's top-ranked cars and pulls up over all of them
    const D = this.sz * this.months, W = this.sx * 100;
    const k = smooth(Math.max(0, Math.min(1, t / (Lot.ROW * this.months + Lot.FALL + 0.6))));
    const P = [new THREE.Vector3(-W * 0.44, 4.5, 9), new THREE.Vector3(-W * 0.22, 24, 30), new THREE.Vector3(W * 0.05, D * 0.5, D * 0.42)];
    const T = [new THREE.Vector3(-W * 0.36, 0.6, -this.sz * 1.5), new THREE.Vector3(-W * 0.08, 0, -D * 0.3), new THREE.Vector3(0, 0, -D * 0.42)];
    const cp = new THREE.CatmullRomCurve3(P), ct = new THREE.CatmullRomCurve3(T);
    return { p: cp.getPoint(k), t: ct.getPoint(k) };
  }

  tick() {
    if (this.playing) {
      const t = (performance.now() - this.t0) / 1000;
      this.layout(t);
      const c = this.camAt(t); this.camera.position.copy(c.p); this.controls.target.copy(c.t); this.camera.lookAt(c.t);
      const row = Math.min(this.months - 1, Math.floor((t - Lot.FALL) / Lot.ROW));
      const done = t >= this.playTime;
      if (row !== this.lastRow || done) { this.lastRow = row; this.hud({ row, done }); }
      if (done) { this.playing = false; this.settled = true; this.controls.enabled = true; this.controls.autoRotate = true; this.layout(-1); }
    } else if (!this.settled && this.t0 === 0) {
      const c = this.camAt(1e9); this.camera.position.copy(c.p); this.controls.target.copy(c.t); this.camera.lookAt(c.t);
    }
    if (this.controls.enabled) this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  ray = new THREE.Raycaster();
  hit(e: PointerEvent | MouseEvent): LotCar | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const h = this.ray.intersectObject(this.pick, false)[0];
    return h && h.instanceId != null ? this.cars[h.instanceId] : null;
  }
  hover(e: PointerEvent) {
    if (!this.settled) return;
    const c = this.hit(e); const r = this.el.getBoundingClientRect();
    this.renderer.domElement.style.cursor = c ? 'pointer' : 'grab';
    this.onPick?.(c, e.clientX - r.left, e.clientY - r.top);
  }

  dispose() { this.disposed = true; cancelAnimationFrame(this.raf); this.controls.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }
}

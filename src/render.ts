// three.js scene: a chrome orb on a neon wireframe track that tilts downhill, under a dusk sky.
import * as THREE from 'three';
import { Track, T, COLS, CELL, ROW, HALF, type Gates } from './track';
import { RAILS, power, type ThemeId } from './powers';
import { PILLAR, PILLAR_H, R, type Sim } from './sim';

const SLOPE = 0.2;          // downhill tilt (radians)
const CHUNK = 16;            // rows per render chunk

export interface Zone { name: string; skyTop: number; skyBottom: number; sun: number; grid: number; pillar: number; fog: number; }
export const ZONES: Zone[] = [
  { name: 'Dusk Canyon', skyTop: 0x1b1340, skyBottom: 0xff7a59, sun: 0xffc46b, grid: 0x2ee6ff, pillar: 0xff3fa4, fog: 0x3a1f4d },
  { name: 'Neon Night', skyTop: 0x05021a, skyBottom: 0x5b1a8c, sun: 0xff5cf0, grid: 0xff3fd2, pillar: 0x38f2ff, fog: 0x1a0a33 },
  { name: 'Aurora Rift', skyTop: 0x021424, skyBottom: 0x0f7a6b, sun: 0x9dffcf, grid: 0x5cffb0, pillar: 0xb68cff, fog: 0x06261f },
  { name: 'Ember Void', skyTop: 0x0a0000, skyBottom: 0x8a1c05, sun: 0xffa040, grid: 0xff6a2a, pillar: 0xffe066, fog: 0x2a0700 },
];
/** In Endless Descent each kind of stretch has its own colours, so you can see where you are. */
export const LOOKS: Record<ThemeId, Zone> = {
  pillars: ZONES[1], broken: ZONES[2], sweepers: ZONES[3],
  tightrope: { name: 'Tightrope', skyTop: 0x020a2e, skyBottom: 0x2f7fe0, sun: 0xeaf6ff, grid: 0xd6ecff, pillar: 0xff5a7a, fog: 0x0a1c4a },
  sparks: { name: 'Spark river', skyTop: 0x1c0a2e, skyBottom: 0xb8791a, sun: 0xfff0a8, grid: 0xffd24a, pillar: 0x5ad1ff, fog: 0x33200a },
};
export const ZONE_METERS = 450;

function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
  g.globalAlpha = 0.35; g.lineWidth = 2; g.beginPath(); g.moveTo(64, 8); g.lineTo(64, 120); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
  world = new THREE.Group();          // tilted track space
  private skyMat: THREE.ShaderMaterial;
  private tileMat: THREE.MeshStandardMaterial;
  private pillarMat: THREE.MeshStandardMaterial;
  private pillarEdge: THREE.LineBasicMaterial;
  private rampMat: THREE.MeshStandardMaterial;
  private gemMat: THREE.MeshStandardMaterial;
  private sweepMat: THREE.MeshStandardMaterial;
  private ball: THREE.Mesh;
  private ballGlow: THREE.Sprite;
  private chunks = new Map<number, { group: THREE.Group; gems: Map<string, THREE.Object3D>; stand: Map<string, number>; blocks?: THREE.InstancedMesh; edges?: THREE.BufferGeometry }>();
  private sweepers = new Map<number, THREE.Mesh>();
  private ridges: THREE.LineSegments[] = [];
  private sunMesh: THREE.Mesh;
  private shards: THREE.Points | null = null;
  private shardVel: THREE.Vector3[] = [];
  private tmp = new THREE.Vector3();
  private finishGate: THREE.Group | null = null;
  private gates = new Map<Gates, THREE.Group>();
  private pulled: THREE.Object3D[] = [];     // sparks on their way to a magnet
  private bubble!: THREE.Mesh;               // the shield
  private hot = new THREE.Color(0xffc23a);    // the orb's stripe while it can smash
  zoneIndex = 0;
  private look = ZONES[0]; private lookFrom = ZONES[0]; private lookT = 1;   // Endless: from one stretch's colours to the next

  constructor(private canvas: HTMLCanvasElement, private track: Track) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.add(this.world);
    this.world.rotation.x = SLOPE;
    const z = ZONES[0];
    this.scene.fog = new THREE.Fog(z.fog, 40, 150);

    // sky dome with a vertical gradient
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(z.skyTop) }, bottom: { value: new THREE.Color(z.skyBottom) }, ground: { value: new THREE.Color(z.fog) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 ground; varying vec3 vP;
        void main(){
          float y = vP.y;
          vec3 sky = mix(bottom, top, pow(clamp(y * 2.2, 0.0, 1.0), 0.7));
          float glow = exp(-abs(y) * 28.0) * 0.6;          // bright band on the horizon
          vec3 below = mix(bottom * 0.35, ground * 0.6, clamp(-y * 4.0, 0.0, 1.0));
          vec3 col = y > 0.0 ? sky : below;
          gl_FragColor = vec4(col + bottom * glow, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), this.skyMat);
    sky.name = 'sky';
    this.scene.add(sky);
    this.sunMesh = new THREE.Mesh(new THREE.CircleGeometry(26, 40), new THREE.MeshBasicMaterial({ color: z.sun, fog: false, transparent: true, opacity: 0.95 }));
    this.scene.add(this.sunMesh);

    // wireframe canyon ridges on both sides
    for (const side of [-1, 1]) {
      const pts: number[] = [];
      const W = 18, D = 40, sx = 7, sz = 8;
      const hgt = (i: number, j: number) => (Math.sin(i * 0.9 + j * 0.37 + side) * 0.5 + 0.5) * (2 + i * 2.4) + Math.sin(j * 1.7 + i) * 1.5;
      for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) {
        const x = side * (14 + i * sx), y = hgt(i, j) - 10, zz = j * sz;
        if (i + 1 < W) pts.push(x, y, zz, side * (14 + (i + 1) * sx), hgt(i + 1, j) - 10, zz);
        if (j + 1 < D) pts.push(x, y, zz, x, hgt(i, j + 1) - 10, zz + sz);
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const ridge = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: z.grid, transparent: true, opacity: 0.35 }));
      this.scene.add(ridge); this.ridges.push(ridge);
    }

    this.scene.add(new THREE.HemisphereLight(0xb8c8ff, 0x301030, 1.1));
    const sun = new THREE.DirectionalLight(0xffd9b0, 2.2); sun.position.set(-20, 30, 40); this.scene.add(sun);

    const tex = gridTexture();
    this.tileMat = new THREE.MeshStandardMaterial({ color: 0x0c0a1e, roughness: 0.55, metalness: 0.2, emissive: new THREE.Color(z.grid), emissiveMap: tex, emissiveIntensity: 1.4 });
    this.pillarMat = new THREE.MeshStandardMaterial({ color: 0x10051a, roughness: 0.3, emissive: new THREE.Color(z.pillar), emissiveIntensity: 0.55 });
    this.pillarEdge = new THREE.LineBasicMaterial({ color: z.pillar });
    this.rampMat = new THREE.MeshStandardMaterial({ color: 0x1a1030, emissive: 0xffe066, emissiveIntensity: 0.9, emissiveMap: tex });
    this.gemMat = new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffc23a, emissiveIntensity: 1.6, metalness: 0.4, roughness: 0.2 });
    this.sweepMat = new THREE.MeshStandardMaterial({ color: 0x220011, emissive: 0xff2a6d, emissiveIntensity: 1.6 });

    // chrome orb with a reflection of the sky
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), this.skyMat.clone()));
    const glowBand = new THREE.Mesh(new THREE.TorusGeometry(8, 0.6, 6, 32), new THREE.MeshBasicMaterial({ color: z.grid }));
    glowBand.rotation.x = Math.PI / 2; glowBand.position.y = -2; envScene.add(glowBand);
    const env = pm.fromScene(envScene, 0.02).texture;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.08, envMap: env, envMapIntensity: 1.4 }));
    // a stripe so rolling is visible
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(R * 1.002, 0.035, 6, 40), new THREE.MeshBasicMaterial({ color: z.grid }));
    stripe.name = 'stripe';
    this.ball.add(stripe);
    this.world.add(this.ball);
    const glowTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
    })();
    this.ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: z.grid, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }));
    this.ballGlow.scale.set(2.6, 1.0, 1);
    this.world.add(this.ballGlow);
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(R * 1.5, 24, 16), new THREE.MeshBasicMaterial({ color: 0x7cc4ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.world.add(this.bubble);
  }

  // three arches side by side, each with a picture and name of what it gives
  private addGates(ga: Gates) {
    const g = new THREE.Group(), w = (HALF * 2) / 3, h = 3.1;
    ga.powers.forEach((id, i) => {
      const p = power(id), arch = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: p.color });
      for (const s of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.16), glow); post.position.set(s * (w / 2 - 0.12), h / 2, 0); arch.add(post); }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.16, 0.16), glow); bar.position.y = h; arch.add(bar);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.4, h), new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false }));
      pane.position.y = h / 2; arch.add(pane);
      const c = document.createElement('canvas'); c.width = 256; c.height = 256; const x = c.getContext('2d')!;
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '118px system-ui, sans-serif'; x.fillStyle = '#fff'; x.fillText(p.icon, 128, 84);
      let size = 50; do x.font = `900 ${size -= 2}px system-ui, sans-serif`; while (x.measureText(p.name).width > 244);
      x.lineWidth = 9; x.lineJoin = 'round'; x.strokeStyle = 'rgba(8,4,24,0.9)'; x.strokeText(p.name, 128, 196); x.fillText(p.name, 128, 196);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false })); sign.scale.set(3.3, 3.3, 1); sign.position.y = h / 2 + 0.2; arch.add(sign);
      arch.position.x = -HALF + w * (i + 0.5); arch.userData = { pane, sign };
      g.add(arch);
    });
    // side rails along the approach
    const len = (RAILS.before + RAILS.after) * ROW, mid = (RAILS.after - RAILS.before) * ROW / 2 - ROW / 2;
    for (const s of [-1, 1]) for (const y of [0.3, 0.75]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, len), new THREE.MeshBasicMaterial({ color: 0xffffff })); rail.position.set(s * (HALF + 0.05), y, mid); g.add(rail); }
    g.position.z = ga.row * ROW + ROW / 2;
    this.world.add(g); this.gates.set(ga, g);
  }
  private dropGates(ga: Gates, g: THREE.Group) {
    this.world.remove(g); this.disposeGroup(g); this.gates.delete(ga);
    g.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; m?.map?.dispose(); m?.dispose(); });
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 74 : 62;
    this.camera.updateProjectionMatrix();
  }

  reset(track: Track) {
    this.track = track;
    for (const c of this.chunks.values()) { this.world.remove(c.group); this.disposeGroup(c.group); }
    this.chunks.clear();
    for (const m of this.sweepers.values()) this.world.remove(m);
    this.sweepers.clear();
    if (this.shards) { this.world.remove(this.shards); this.shards = null; }
    for (const [ga, g] of this.gates) this.dropGates(ga, g);
    this.pulled = [];
    if (this.finishGate) { this.world.remove(this.finishGate); this.finishGate = null; }
    this.ball.visible = true; this.ballGlow.visible = true;
    this.zoneIndex = 0;
    this.look = this.lookFrom = ZONES[0]; this.lookT = 1;
    this.applyZone(ZONES[0], ZONES[0], 1);
  }

  private disposeGroup(g: THREE.Group) {
    g.traverse(o => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
  }

  private buildChunk(ci: number) {
    const group = new THREE.Group();
    const gems = new Map<string, THREE.Object3D>();
    const r0 = ci * CHUNK;
    this.track.ensure(r0 + CHUNK);
    const floors: THREE.Matrix4[] = [], pillars: THREE.Matrix4[] = [], ramps: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const pillarEdges: number[] = [], stand = new Map<string, number>();
    for (let r = r0; r < r0 + CHUNK; r++) {
      const row = this.track.rows[r];
      const zc = r * ROW + ROW / 2;
      row.cells.forEach((t, c) => {
        const xc = -HALF + (c + 0.5) * CELL;
        if (t === T.Floor || t === T.Block) floors.push(m.clone().makeTranslation(xc, -0.2, zc));
        if (t === T.Block) {
          stand.set(`${r}:${c}`, pillars.length);
          pillars.push(m.clone().makeTranslation(xc, PILLAR_H / 2, zc));
          const h = PILLAR / 2, y0 = 0, y1 = PILLAR_H;
          const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
          for (let k = 0; k < 4; k++) {
            const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
            pillarEdges.push(xc + ax, y1, zc + az, xc + bx, y1, zc + bz, xc + ax, y0, zc + az, xc + ax, y1, zc + az);
          }
        }
        if (t === T.Ramp) {
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.atan2(0.9, ROW));
          ramps.push(new THREE.Matrix4().compose(new THREE.Vector3(xc, 0.45 - 0.1, zc), q, new THREE.Vector3(1, 1, 1)));
        }
      });
      for (const c of row.gems) {
        const gem = new THREE.Mesh(this.gemGeo, this.gemMat);
        gem.position.set(-HALF + (c + 0.5) * CELL, row.cells[c] === T.Hole ? 1.6 : 0.75, zc);
        gem.userData.key = `${r}:${c}`;
        group.add(gem); gems.set(`${r}:${c}`, gem);
      }
      if (row.finish) this.addFinish(r * ROW);
    }
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
      return im;
    };
    inst(new THREE.BoxGeometry(CELL * 0.97, 0.4, ROW * 0.97), this.tileMat, floors);
    const blocks = inst(new THREE.BoxGeometry(PILLAR, PILLAR_H, PILLAR), this.pillarMat, pillars);
    let edges: THREE.BufferGeometry | undefined;
    inst(new THREE.BoxGeometry(CELL * 0.92, 0.2, Math.hypot(ROW, 0.9)), this.rampMat, ramps);
    if (pillarEdges.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pillarEdges, 3));
      edges = g;
      group.add(new THREE.LineSegments(g, this.pillarEdge));
    }
    this.world.add(group);
    this.chunks.set(ci, { group, gems, stand, blocks, edges });
  }
  /** A pillar breaks: take it off the track and throw its pieces about. */
  smash(row: number, col: number) {
    const ch = this.chunks.get(Math.floor(row / CHUNK)), i = ch?.stand.get(`${row}:${col}`);
    if (ch?.blocks && i !== undefined) {
      ch.blocks.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); ch.blocks.instanceMatrix.needsUpdate = true;
      const p = ch.edges!.getAttribute('position') as THREE.BufferAttribute, each = 16;   // 4 sides, 2 lines, 2 ends
      for (let k = i * each; k < (i + 1) * each; k++) p.setXYZ(k, 0, -50, 0);
      p.needsUpdate = true;
    }
    this.burst(-HALF + (col + 0.5) * CELL, PILLAR_H / 2, row * ROW + ROW / 2, 60, 0xffc23a, 22);
  }
  private gemGeo = new THREE.OctahedronGeometry(0.32, 0);

  private addFinish(z: number) {
    if (this.finishGate) return;
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const postGeo = new THREE.BoxGeometry(0.3, 5, 0.3);
    for (const s of [-1, 1]) { const p = new THREE.Mesh(postGeo, mat); p.position.set(s * (HALF + 0.3), 2.5, z); g.add(p); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 0.9, 0.4, 0.3), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    bar.position.set(0, 5, z); g.add(bar);
    // checker strip on the floor
    const c = document.createElement('canvas'); c.width = 128; c.height = 16; const x = c.getContext('2d')!;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#fff' : '#111'; x.fillRect(i * 8, j * 8, 8, 8); }
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) }));
    strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.02, z); g.add(strip);
    this.world.add(g); this.finishGate = g;
  }

  collect(key: string, pull = false) {
    const row = Number(key.split(':')[0]);
    const ch = this.chunks.get(Math.floor(row / CHUNK));
    const gem = ch?.gems.get(key);
    if (!gem || !gem.visible) return;
    if (pull && !this.pulled.includes(gem)) this.pulled.push(gem); else if (!pull) gem.visible = false;
  }

  crash(sim: Sim) {
    this.ball.visible = false; this.ballGlow.visible = false;
    this.burst(sim.x, sim.y + R, sim.z, 90, 0xffffff, 0);
  }
  private burst(x: number, y: number, z: number, n: number, color: number, forward: number) {
    if (this.shards) { this.world.remove(this.shards); this.shards.geometry.dispose(); }
    const pos = new Float32Array(n * 3);
    this.shardVel = [];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      this.shardVel.push(new THREE.Vector3((Math.random() - 0.5) * 10, Math.random() * 8, (Math.random() - 0.2) * 10 + forward));
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.shards = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.22, transparent: true }));
    this.world.add(this.shards);
  }

  private applyZone(a: Zone, b: Zone, k: number) {
    const mix = (x: number, y: number) => new THREE.Color(x).lerp(new THREE.Color(y), 1 - k);
    // k = 1 means fully a
    (this.skyMat.uniforms.top.value as THREE.Color).copy(mix(a.skyTop, b.skyTop));
    (this.skyMat.uniforms.bottom.value as THREE.Color).copy(mix(a.skyBottom, b.skyBottom));
    (this.scene.fog as THREE.Fog).color.copy(mix(a.fog, b.fog));
    (this.skyMat.uniforms.ground.value as THREE.Color).copy(mix(a.fog, b.fog));
    (this.sunMesh.material as THREE.MeshBasicMaterial).color.copy(mix(a.sun, b.sun));
    const grid = mix(a.grid, b.grid);
    this.tileMat.emissive.copy(grid);
    for (const r of this.ridges) (r.material as THREE.LineBasicMaterial).color.copy(grid);
    (this.ballGlow.material as THREE.SpriteMaterial).color.copy(grid);
    ((this.ball.getObjectByName('stripe') as THREE.Mesh).material as THREE.MeshBasicMaterial).color.copy(grid);
    const pil = mix(a.pillar, b.pillar);
    this.pillarMat.emissive.copy(pil); this.pillarEdge.color.copy(pil);
  }

  render(sim: Sim, dt: number) {
    const row = Math.floor(sim.z / ROW);
    const ci = Math.floor(row / CHUNK);
    for (let c = ci - 1; c <= ci + 6; c++) if (c >= 0 && !this.chunks.has(c)) this.buildChunk(c);
    for (const [c, ch] of this.chunks) if (c < ci - 1) { this.world.remove(ch.group); this.disposeGroup(ch.group); this.chunks.delete(c); }
    // gems spin
    const spin = sim.time * 3;
    for (const [c, ch] of this.chunks) if (c >= ci - 1 && c <= ci + 3) for (const g of ch.gems.values()) { g.rotation.y = spin; if (g.position.z < sim.z - 1.5 && !this.pulled.includes(g)) g.visible = false; }
    this.pulled = this.pulled.filter(g => {
      g.position.lerp(this.tmp.set(sim.x, sim.y + sim.r, sim.z + sim.speed * dt), Math.min(1, dt * 16));
      if (g.position.distanceTo(this.tmp) > 0.6 && g.parent) return true;
      g.visible = false; return false;
    });
    // sweepers
    for (const s of this.track.sweepers) {
      if (s.row < row - 4 || s.row > row + CHUNK * 6) { const m = this.sweepers.get(s.row); if (m) { this.world.remove(m); this.sweepers.delete(s.row); } continue; }
      let m = this.sweepers.get(s.row);
      if (!m) { m = new THREE.Mesh(new THREE.BoxGeometry(s.width, 0.7, 0.45), this.sweepMat); this.world.add(m); this.sweepers.set(s.row, m); }
      m.position.set(this.track.sweeperX(s, sim.time), 0.45, s.row * ROW + ROW / 2);
    }
    // gates
    for (const ga of this.track.gates) if (!this.gates.has(ga) && ga.row > row - 3 && ga.row < row + CHUNK * 6) this.addGates(ga);
    for (const [ga, g] of this.gates) {
      if (ga.row < row - 6) { this.dropGates(ga, g); continue; }
      g.visible = ga.taken < 0 || sim.z < g.position.z + 1.5;      // out of the camera's way once you're through
      // the one ahead of you lights up; the ones you left fade
      const w = (HALF * 2) / 3, at = Math.max(0, Math.min(2, Math.floor((sim.x + HALF) / w)));
      g.children.slice(0, 3).forEach((a, i) => {
        const m = (a.userData.pane as THREE.Mesh).material as THREE.MeshBasicMaterial;
        m.opacity += ((ga.taken < 0 ? (i === at && ga.row - row < 30 ? 0.5 : 0.2) : 0) - m.opacity) * Math.min(1, dt * 14);
        (a.userData.sign as THREE.Sprite).visible = ga.taken < 0;
      });
    }
    // ball
    this.ball.scale.setScalar(sim.own.smash ? 1.12 : 1);
    this.bubble.visible = this.ball.visible && (sim.own.shield > 0 || sim.safe > 0) && (!sim.safe || Math.sin(sim.time * 40) > 0);
    this.bubble.position.set(sim.x, sim.y + sim.r, sim.z);
    this.ball.position.set(sim.x, sim.y + sim.r, sim.z);
    this.ball.rotation.x += (sim.speed * dt) / R * (sim.outcome === 'running' ? 1 : 0);
    this.ball.rotation.z = -sim.vx * 0.04;
    this.ballGlow.position.set(sim.x, Math.max(0.05, sim.y * 0.2) , sim.z);
    (this.ballGlow.material as THREE.SpriteMaterial).opacity = Math.max(0, 0.6 - sim.y * 0.15);
    if (this.shards) {
      const p = this.shards.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.shardVel.length; i++) {
        const v = this.shardVel[i]; v.y -= 18 * dt;
        p.setXYZ(i, p.getX(i) + v.x * dt, p.getY(i) + v.y * dt, p.getZ(i) + v.z * dt);
      }
      p.needsUpdate = true;
      (this.shards.material as THREE.PointsMaterial).opacity = Math.max(0, (this.shards.material as THREE.PointsMaterial).opacity - dt * 0.6);
    }
    // zone colours drift with distance
    const m = sim.meters;
    const zi = Math.floor(m / ZONE_METERS);
    const into = (m % ZONE_METERS) / ZONE_METERS;
    this.zoneIndex = zi % ZONES.length;
    const past = this.track.gates.filter(g => g.taken >= 0).pop();
    if (past && LOOKS[past.next] !== this.look) { this.lookFrom = this.look; this.look = LOOKS[past.next]; this.lookT = 0; }
    this.lookT = Math.min(1, this.lookT + dt / 0.9);
    if (this.track.endless) this.applyZone(this.look, this.lookFrom, this.lookT);
    else this.applyZone(ZONES[zi % ZONES.length], ZONES[(zi + 1) % ZONES.length], into < 0.85 ? 1 : 1 - (into - 0.85) / 0.15);
    ((this.ball.getObjectByName('stripe') as THREE.Mesh).material as THREE.MeshBasicMaterial).color.lerp(this.hot, sim.own.smash ? 1 : 0);

    // camera follows in world space
    this.world.updateMatrixWorld();
    const b = this.tmp.set(sim.x * 0.6, Math.max(0, sim.y) * 0.5, sim.z).applyMatrix4(this.world.matrixWorld);
    const speedK = Math.min(1, (sim.speed - 12) / 20);
    const camTarget = new THREE.Vector3(b.x, b.y + 4.4 + speedK * 0.6, b.z - 7.8 - speedK * 1.5);
    if (sim.outcome === 'fall') camTarget.y = this.camera.position.y; // stop following down the hole
    this.camera.position.lerp(camTarget, Math.min(1, dt * 8));
    this.camera.lookAt(b.x, b.y - 0.8, b.z + 10);
    this.camera.fov += ((this.camera.aspect < 1 ? 74 : 62) + speedK * 8 - this.camera.fov) * Math.min(1, dt * 2);
    this.camera.updateProjectionMatrix();
    // sky, sun and ridges ride along with the camera
    const sky = this.scene.getObjectByName('sky')!;
    sky.position.copy(this.camera.position);
    this.sunMesh.position.set(this.camera.position.x, this.camera.position.y + 14, this.camera.position.z + 220);
    this.sunMesh.lookAt(this.camera.position);
    for (const r of this.ridges) r.position.set(0, this.camera.position.y - 4, this.camera.position.z - 40 + ((-this.camera.position.z * 0.15) % 8));
    this.renderer.render(this.scene, this.camera);
  }
}

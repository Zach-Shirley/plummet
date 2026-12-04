// Ball physics on the track, in track-local coordinates (x across, y up, z downhill). No rendering.
import { Track, T, ROW, CELL, HALF, type Feature } from './track';

export const R = 0.5;          // ball radius
export const PILLAR = 1.1;     // pillar footprint (cells are 1.6 wide)
export const PILLAR_H = 1.1;
const GRAVITY = 24;
const JUMP_V = 8.6;
const LATERAL = 11;

export interface Course { name: string; brief: string; seed: number; features: Feature[]; meters: number; speed: number; maxSpeed: number; }

export const COURSES: Course[] = [
  { name: 'First Roll', brief: 'Steer around the holes. Grab the sparks.', seed: 101, features: ['holes'], meters: 400, speed: 13, maxSpeed: 16 },
  { name: 'Hop Line', brief: 'The floor drops away. Jump the gaps.', seed: 202, features: ['holes', 'gaps'], meters: 550, speed: 14, maxSpeed: 18 },
  { name: 'Pillar Run', brief: 'Neon pillars. Weave through, or jump over.', seed: 303, features: ['blocks', 'holes'], meters: 650, speed: 15, maxSpeed: 20 },
  { name: 'Sweepers', brief: 'Glowing bars slide across the track. Time it.', seed: 404, features: ['sweepers', 'blocks'], meters: 750, speed: 16, maxSpeed: 21 },
  { name: 'Ramp Rush', brief: 'Hit the ramps to fly over the big gaps.', seed: 505, features: ['ramps', 'gaps', 'narrow'], meters: 850, speed: 16, maxSpeed: 22 },
  { name: 'The Plunge', brief: 'Everything at once, and fast.', seed: 606, features: ['holes', 'gaps', 'blocks', 'sweepers', 'ramps', 'narrow'], meters: 1400, speed: 18, maxSpeed: 28 },
];

export const ENDLESS: Feature[] = ['holes', 'gaps', 'blocks', 'sweepers', 'ramps', 'narrow'];

export type Outcome = 'running' | 'crash' | 'fall' | 'finish';

export class Sim {
  x = 0; y = 0; z = 4;
  vx = 0; vy = 0;
  speed: number;
  maxSpeed: number;
  grounded = true;
  time = 0;
  gems = 0;
  outcome: Outcome = 'running';
  collected = new Set<string>();
  events: ('jump' | 'land' | 'gem' | 'launch' | 'crash' | 'fall' | 'finish')[] = [];
  private coyote = 0;
  private jumpBuffer = 0;
  private wasRamp = false;
  private airTime = 0;

  constructor(public track: Track, speed = 14, maxSpeed = 32, private accel = 0.32) {
    this.speed = speed; this.maxSpeed = maxSpeed;
  }

  get meters() { return Math.floor(this.z / 2); }

  jump() { this.jumpBuffer = 0.14; }

  update(dt: number, steer: number) {
    if (this.outcome !== 'running') {
      if (this.outcome === 'fall') { this.vy -= GRAVITY * dt; this.y += this.vy * dt; this.z += this.speed * 0.5 * dt; }
      return;
    }
    this.time += dt;
    this.speed = Math.min(this.maxSpeed, this.speed + this.accel * dt);
    this.z += this.speed * dt;
    this.track.ensure(Math.floor(this.z / ROW) + 80);

    const target = Math.max(-1, Math.min(1, steer)) * LATERAL;
    this.vx += (target - this.vx) * Math.min(1, dt * 10);
    this.x += this.vx * dt;

    this.jumpBuffer -= dt;
    this.coyote -= dt;
    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      this.vy = JUMP_V; this.grounded = false; this.coyote = 0; this.jumpBuffer = 0;
      this.events.push('jump');
    }

    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    const h = this.track.heightAt(this.x, this.z);
    const onRamp = this.track.cellAt(this.x, this.z) === T.Ramp;
    if (h > -Infinity && this.y <= h && this.y > h - 0.7 && this.vy <= 0.01) {
      if (!this.grounded && this.airTime > 0.15) this.events.push('land');
      this.y = h; this.vy = 0; this.grounded = true; this.coyote = 0.09; this.airTime = 0;
    } else if (h > -Infinity && onRamp && this.y < h && this.y > h - 0.7) {
      this.y = h; this.vy = Math.max(this.vy, 0); this.grounded = true;
    } else {
      if (this.grounded) {
        if (this.wasRamp) { this.vy = 7.5 + this.speed * 0.12; this.events.push('launch'); }
        this.coyote = 0.09;
      }
      this.grounded = false;
      this.airTime += dt;
    }
    this.wasRamp = onRamp && this.grounded;

    // pillars
    if (this.y < PILLAR_H) {
      const pr = Math.floor(this.z / ROW), pc = this.track.colAt(this.x);
      for (let r = pr - 1; r <= pr + 1; r++) for (let c = pc - 1; c <= pc + 1; c++) {
        if (this.track.rows[r]?.cells[c] !== T.Block) continue;
        const px = -HALF + (c + 0.5) * CELL, pz = r * ROW + ROW / 2;
        if (Math.abs(this.x - px) < PILLAR / 2 + R * 0.6 && Math.abs(this.z - pz) < PILLAR / 2 + R * 0.6) return this.end('crash');
      }
    }
    // sweepers
    const row = Math.floor(this.z / ROW);
    for (const s of this.track.sweepers) {
      if (Math.abs(s.row - row) > 1) continue;
      const sz = s.row * ROW + ROW / 2;
      const sx = this.track.sweeperX(s, this.time);
      if (Math.abs(this.z - sz) < 0.3 + R && Math.abs(this.x - sx) < s.width / 2 + R * 0.8 && this.y < 0.85) return this.end('crash');
    }
    // sparks
    for (let r = row - 1; r <= row + 1; r++) {
      const rw = this.track.rows[r];
      if (!rw) continue;
      for (const col of rw.gems) {
        const key = `${r}:${col}`;
        if (this.collected.has(key)) continue;
        const gx = -HALF + (col + 0.5) * CELL, gz = r * ROW + ROW / 2;
        if (Math.abs(this.x - gx) < 0.95 && Math.abs(this.z - gz) < 1.0 && this.y < 2.4) {
          this.collected.add(key); this.gems++; this.events.push('gem');
        }
      }
    }
    if (this.y < -1.2) return this.end('fall');
    if (this.track.length !== undefined && this.z >= this.track.length * ROW) return this.end('finish');
  }

  private end(o: Outcome) {
    this.outcome = o;
    this.events.push(o === 'finish' ? 'finish' : o === 'fall' ? 'fall' : 'crash');
  }

  drain() { const e = this.events; this.events = []; return e; }
}

export function totalGems(track: Track, rows: number) {
  let n = 0;
  for (let i = 0; i < rows; i++) n += track.rows[i]?.gems.length ?? 0;
  return n;
}

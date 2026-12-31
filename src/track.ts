// Track generation and collision queries. No rendering.
import { FIRST_GATE, GATE_EVERY, THEMES, type PowerId, type ThemeId } from './powers';
// The track is a grid: COLS columns across, rows of ROW units along the run (z grows downhill).

export const COLS = 7;
export const CELL = 1.6;          // column width
export const ROW = 2;             // row length
export const HALF = (COLS * CELL) / 2;

export const enum T { Hole = 0, Floor = 1, Block = 2, Ramp = 3 }

export interface Sweeper { row: number; amp: number; speed: number; phase: number; width: number; }
export interface Gates { row: number; powers: PowerId[]; next: ThemeId; taken: number }
export interface Row { cells: T[]; gems: number[]; finish?: boolean; }

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export type Feature = 'holes' | 'gaps' | 'blocks' | 'sweepers' | 'ramps' | 'narrow';

export interface TrackOptions { seed: number; features: Feature[]; length?: number; difficulty?: (row: number) => number; maxSpeed?: number; gates?: (rand: () => number, next: ThemeId) => PowerId[]; }

const full = (): T[] => Array(COLS).fill(T.Floor);

export class Track {
  rows: Row[] = [];
  sweepers: Sweeper[] = [];
  gates: Gates[] = [];
  private rand: () => number;
  private features: Feature[];
  private lastGemCol = 3;
  readonly length?: number;   // in rows, for courses with a finish line
  private diff: (row: number) => number;
  private landing: number;   // floor rows after a full gap, so a jump never lands in the next one

  constructor(private o: TrackOptions) {
    this.rand = rng(o.seed);
    this.features = o.features;
    this.length = o.length;
    this.diff = o.difficulty ?? (r => Math.min(1, r / 900));
    // ramp launches fly longest: about 0.9 s of air at top speed
    this.landing = Math.ceil(((o.maxSpeed ?? 32) * 0.9) / ROW) + 1;
    for (let i = 0; i < 14; i++) this.push(full(), i > 6 && i % 3 === 0 ? [3] : []);
  }

  // the finish row is marked here because the last pattern usually runs past it
  private push(cells: T[], gems: number[] = []) { this.rows.push({ cells, gems, finish: this.rows.length === this.length }); }
  private r(n: number) { return Math.floor(this.rand() * n); }
  private pick<X>(a: X[]) { return a[this.r(a.length)]; }

  /** Only Endless Descent has gates. */
  get endless() { return !!this.o.gates; }

  // Makes sure rows exist up to index n.
  ensure(n: number) {
    while (this.rows.length <= n) this.addPattern();
  }

  private gemTrail(len: number, cells?: (i: number) => T[]) {
    // a wandering line of gems on safe floor
    for (let i = 0; i < len; i++) {
      const c = cells ? cells(i) : full();
      let col = this.lastGemCol + (this.rand() < 0.3 ? (this.rand() < 0.5 ? -1 : 1) : 0);
      col = Math.max(0, Math.min(COLS - 1, col));
      if (c[col] !== T.Floor) { const ok = c.map((v, k) => v === T.Floor ? k : -1).filter(k => k >= 0); col = ok.length ? this.pick(ok) : col; }
      this.lastGemCol = col;
      this.push(c, i % 2 === 0 && c[col] === T.Floor ? [col] : []);
    }
  }

  private addPattern() {
    const at = this.rows.length;
    if (this.length !== undefined && at >= this.length) {
      // run-out after the finish: wide flat floor
      this.push(full());
      return;
    }
    if (this.o.gates && at >= FIRST_GATE + this.gates.length * GATE_EVERY) {
      // three gates side by side on open floor, with room to choose before and to breathe after
      // what comes next is never the same twice running
      const next = this.pick(THEMES.filter(t => t.id !== this.gates[this.gates.length - 1]?.next)).id;
      for (let i = 0; i < 12; i++) this.push(full());
      this.gates.push({ row: this.rows.length, powers: this.o.gates(this.rand, next), next, taken: -1 });
      for (let i = 0; i < 7; i++) this.push(full());
      return;
    }
    const d = this.diff(at);
    const f = this.features;
    const theme = this.gates[this.gates.length - 1]?.next;
    if (theme && this.rand() < 0.8) { this.themed(theme, d); this.gemTrail(Math.max(1, Math.round(4 - d * 3))); return; }
    const options: (() => void)[] = [() => this.gemTrail(4 + this.r(4))];
    if (f.includes('holes')) options.push(() => this.holes(d));
    if (f.includes('gaps')) options.push(() => this.gap(d));
    if (f.includes('blocks')) options.push(() => this.blocks(d), () => this.blocks(d));
    if (f.includes('sweepers')) options.push(() => this.sweeper(d));
    if (f.includes('ramps')) options.push(() => this.ramp(d));
    if (f.includes('narrow')) options.push(() => this.narrow(d));
    this.pick(options)();
    // breathing room shrinks with difficulty
    const rest = Math.max(1, Math.round(4 - d * 3));
    this.gemTrail(rest);
  }

  /** One pattern of the stretch you were told about. */
  private themed(id: ThemeId, d: number) {
    if (id === 'pillars') { this.blocks(d * 0.35); this.gemTrail(2); }
    else if (id === 'broken') this.pick([() => this.gap(d + 0.15), () => this.gap(d + 0.15), () => this.ramp(d), () => this.narrow(d)])();
    else if (id === 'sweepers') { this.sweeper(d * 0.5); this.gemTrail(2); }
    else if (id === 'tightrope') this.pick([() => this.narrow(d), () => this.narrow(d), () => this.holes(d)])();
    else this.river(d);
  }

  /** Sparks from side to side, more than you can reach without a magnet, with a few holes. */
  private river(d: number) {
    const n = 8 + this.r(5);
    for (let i = 0; i < n; i++) {
      const c = full(), mid = 3 + Math.round(2.4 * Math.sin((this.rows.length + i) / 5));
      if (i % 4 === 2) for (let k = 0; k < 1 + Math.round(d); k++) c[this.r(COLS)] = T.Hole;
      this.push(c, i % 2 ? [] : [mid, (mid + 3) % COLS, (mid + 5) % COLS].filter(k => c[k] === T.Floor));
    }
  }

  private holes(d: number) {
    const n = 2 + this.r(3);
    for (let i = 0; i < n; i++) {
      const c = full();
      const count = 1 + this.r(1 + Math.round(d * 3));
      for (let k = 0; k < count; k++) c[this.r(COLS)] = T.Hole;
      if (!c.some(v => v !== T.Hole)) c[this.r(COLS)] = T.Floor;
      this.push(c);
      this.push(full(), [c.findIndex(v => v === T.Floor)].filter(x => x >= 0));
    }
  }

  private gap(d: number) {
    // a full-width gap you must jump: 1 row early on, 2 rows later
    const len = d > 0.5 && this.rand() < 0.5 ? 2 : 1;
    this.push(full()); this.push(full(), [this.lastGemCol]);
    for (let i = 0; i < len; i++) this.push(Array(COLS).fill(T.Hole), i === 0 ? [this.lastGemCol] : []);
    this.gemTrail(this.landing);
  }

  private blocks(d: number) {
    const n = 2 + this.r(2 + Math.round(d * 2));
    let lane = this.lastGemCol;
    this.push(full()); this.push(full());
    for (let i = 0; i < n; i++) {
      const c = full();
      const count = 1 + this.r(2 + Math.round(d * 2));
      for (let k = 0; k < count; k++) c[this.r(COLS)] = T.Block;
      // always leave a lane through, drifting at most one column per pillar row
      lane = Math.max(0, Math.min(COLS - 1, lane + this.r(3) - 1));
      c[lane] = T.Floor;
      if (c.filter(v => v === T.Floor).length < 2) c[lane === 0 ? 1 : lane - 1] = T.Floor;
      const free = c.map((v, k) => v === T.Floor ? k : -1).filter(k => k >= 0);
      this.push(c, this.rand() < 0.5 ? [this.pick(free)] : []);
      this.push(full()); this.push(full()); if (d < 0.5) this.push(full());
    }
  }

  private sweeper(d: number) {
    this.push(full());
    const row = this.rows.length;
    this.push(full());
    this.sweepers.push({ row, amp: HALF - 1.4, speed: 1.2 + d * 1.6 + this.rand() * 0.6, phase: this.rand() * Math.PI * 2, width: 2.6 + d * 1.2 });
    this.push(full(), [this.r(COLS)]);
    this.gemTrail(Math.ceil(this.landing * 0.7));
  }

  private ramp(d: number) {
    const c = full();
    const mid = 1 + this.r(COLS - 2);
    c[mid] = T.Ramp; if (mid + 1 < COLS) c[mid + 1] = T.Ramp;
    this.push(full());
    this.push(c);
    const len = 2 + (d > 0.4 ? 1 : 0);
    for (let i = 0; i < len; i++) this.push(Array(COLS).fill(T.Hole), [mid]);
    this.gemTrail(this.landing);
  }

  private narrow(d: number) {
    const len = 4 + this.r(3 + Math.round(d * 4));
    let col = 1 + this.r(COLS - 2);
    for (let i = 0; i < len; i++) {
      const c: T[] = Array(COLS).fill(T.Hole);
      const w = d > 0.6 ? 2 : 3;
      for (let k = 0; k < w; k++) c[Math.max(0, Math.min(COLS - 1, col - 1 + k))] = T.Floor;
      this.push(c, i % 2 ? [col] : []);
      if (i % 2 === 1 && this.rand() < 0.5) col = Math.max(1, Math.min(COLS - 2, col + (this.rand() < 0.5 ? -1 : 1)));
    }
  }

  // ---- queries ----
  colAt(x: number) { return Math.floor((x + HALF) / CELL); }
  cellAt(x: number, z: number): T {
    const row = Math.floor(z / ROW), col = this.colAt(x);
    if (col < 0 || col >= COLS || row < 0) return T.Hole;
    this.ensure(row);
    return this.rows[row].cells[col];
  }
  // floor height under a point (ramps rise to 0.9 across their row); -Infinity for holes
  heightAt(x: number, z: number): number {
    const t = this.cellAt(x, z);
    if (t === T.Hole) return -Infinity;
    if (t === T.Ramp) return ((z % ROW) / ROW) * 0.9;
    return 0;
  }
  sweeperX(s: Sweeper, time: number) { return Math.sin(time * s.speed + s.phase) * s.amp; }
}

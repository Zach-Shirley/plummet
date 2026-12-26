import { describe, expect, it } from 'vitest';
import { Track, T, COLS, ROW, CELL, HALF } from '../src/track';
import { Sim, COURSES, ENDLESS } from '../src/sim';
import { solve } from './solver';

const colX = (c: number) => -HALF + (c + 0.5) * CELL;

describe('track', () => {
  it('is deterministic for a seed', () => {
    const a = new Track({ seed: 9, features: ENDLESS }); a.ensure(500);
    const b = new Track({ seed: 9, features: ENDLESS }); b.ensure(500);
    expect(a.rows.slice(0, 500)).toEqual(b.rows.slice(0, 500));
  });
  it('never makes a row of all pillars, and starts safe', () => {
    const t = new Track({ seed: 3, features: ENDLESS }); t.ensure(3000);
    for (const r of t.rows) expect(r.cells.some(v => v !== T.Block)).toBe(true);
    for (let i = 0; i < 10; i++) expect(t.rows[i].cells.every(v => v === T.Floor)).toBe(true);
  });
  it('gems sit on floor', () => {
    const t = new Track({ seed: 4, features: ENDLESS }); t.ensure(2000);
    for (const r of t.rows) for (const g of r.gems) expect([T.Floor, T.Hole]).toContain(r.cells[g]);
  });
});

describe('finish gate', () => {
  it('every course marks its gate on the row where the run ends, and endless has none', () => {
    for (const c of COURSES) {
      const rows = Math.round((c.meters * 2) / ROW);
      const t = new Track({ seed: c.seed, features: c.features, length: rows, difficulty: r => Math.min(1, r / rows) * 0.8, maxSpeed: c.maxSpeed });
      t.ensure(rows + 5);
      expect(t.rows.flatMap((r, i) => r.finish ? [i] : []), c.name).toEqual([rows]);
    }
    const e = new Track({ seed: 9, features: ENDLESS }); e.ensure(2000);
    expect(e.rows.some(r => r.finish)).toBe(false);
  });
});

describe('sim', () => {
  it('rolls forward and speeds up', () => {
    const s = new Sim(new Track({ seed: 1, features: [] }), 14, 30);
    for (let i = 0; i < 120; i++) s.update(1 / 60, 0);
    expect(s.z).toBeGreaterThan(15);
    expect(s.speed).toBeGreaterThan(14);
    expect(s.outcome).toBe('running');
  });
  it('falls off the edge', () => {
    const s = new Sim(new Track({ seed: 1, features: [] }), 14, 30);
    for (let i = 0; i < 240 && s.outcome === 'running'; i++) s.update(1 / 60, 1);
    expect(s.outcome).toBe('fall');
  });
  it('jumps', () => {
    const s = new Sim(new Track({ seed: 1, features: [] }), 14, 30);
    s.update(1 / 60, 0); s.jump(); s.update(1 / 60, 0);
    let peak = 0;
    for (let i = 0; i < 60; i++) { s.update(1 / 60, 0); peak = Math.max(peak, s.y); }
    expect(peak).toBeGreaterThan(1.2);
    expect(s.y).toBe(0);
  });
  it('every course can be finished (beam search over the real physics)', () => {
    for (const c of COURSES) {
      const rows = Math.round(c.meters * 2 / ROW);
      const track = new Track({ seed: c.seed, features: c.features, length: rows, difficulty: r => Math.min(1, r / rows) * 0.8, maxSpeed: c.maxSpeed });
      const res = solve(new Sim(track, c.speed, c.maxSpeed, 0.12));
      expect(res.finished, `${c.name} stuck at ${res.meters} m`).toBe(true);
    }
  }, 120000);
  it('endless stays beatable for 3000 m', () => {
    for (const seed of [1, 2]) {
      const track = new Track({ seed, features: ENDLESS, length: 3000, maxSpeed: 32 });
      const res = solve(new Sim(track, 14, 32, 0.32));
      expect(res.finished, `seed ${seed} stuck at ${res.meters} m`).toBe(true);
    }
  }, 120000);
  it('the solver reports a truly impossible track', () => {
    const track = new Track({ seed: 1, features: [], length: 120 });
    track.ensure(130);
    for (let r = 40; r < 52; r++) track.rows[r].cells = Array(COLS).fill(T.Hole); // 24 units: too far to jump
    expect(solve(new Sim(track, 14, 16, 0.1)).finished).toBe(false);
  });
});

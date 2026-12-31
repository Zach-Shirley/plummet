import { describe, expect, it } from 'vitest';
import { Track, T, COLS, ROW, CELL, HALF } from '../src/track';
import { Sim, COURSES, ENDLESS } from '../src/sim';
import { solve } from './solver';
import { FIRST_GATE, GATE_EVERY, POWERS, THEMES, USES, noPowers, offer, theme, type PowerId, type ThemeId } from '../src/powers';

const breathe = () => new Promise(r => setTimeout(r, 5));   // long searches would otherwise block the test runner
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
  it('every course can be finished (beam search over the real physics)', async () => {
    for (const c of COURSES) {
      await breathe();
      const rows = Math.round(c.meters * 2 / ROW);
      const track = new Track({ seed: c.seed, features: c.features, length: rows, difficulty: r => Math.min(1, r / rows) * 0.8, maxSpeed: c.maxSpeed });
      const res = solve(new Sim(track, c.speed, c.maxSpeed, 0.12));
      expect(res.finished, `${c.name} stuck at ${res.meters} m`).toBe(true);
    }
  }, 600000);
  it('endless stays beatable for 3000 m', async () => {
    for (const seed of [1, 2]) {
      await breathe();
      const track = new Track({ seed, features: ENDLESS, length: 3000, maxSpeed: 32 });
      const res = solve(new Sim(track, 14, 32, 0.32));
      expect(res.finished, `seed ${seed} stuck at ${res.meters} m`).toBe(true);
    }
  }, 600000);
  it('the solver reports a truly impossible track', () => {
    const track = new Track({ seed: 1, features: [], length: 120 });
    track.ensure(130);
    for (let r = 40; r < 52; r++) track.rows[r].cells = Array(COLS).fill(T.Hole); // 24 units: too far to jump
    expect(solve(new Sim(track, 14, 16, 0.1)).finished).toBe(false);
  });
});

describe('gates in Endless Descent', () => {
  const flat = (own: Partial<Record<PowerId, number>> = {}) => { const s = new Sim(new Track({ seed: 1, features: [] }), 14, 30); Object.assign(s.own, own); return s; };
  const roll = (s: Sim, secs: number, steer = 0) => { for (let i = 0; i < secs * 60 && s.outcome === 'running'; i++) s.update(1 / 60, steer); };
  it('come first at 150 m, then about every 300 m, on open floor, with three different powers', () => {
    const t = new Track({ seed: 5, features: ENDLESS, gates: r => offer(noPowers(), r) }); t.ensure(2000);
    expect(t.gates.length).toBeGreaterThanOrEqual(6);
    t.gates.forEach((g, i) => {
      expect(g.row - (FIRST_GATE + i * GATE_EVERY)).toBeGreaterThanOrEqual(0); expect(g.row - (FIRST_GATE + i * GATE_EVERY)).toBeLessThan(60);
      expect(new Set(g.powers).size).toBe(3);
      for (let r = g.row - 10; r < g.row + 6; r++) expect(t.rows[r].cells.every(v => v === T.Floor)).toBe(true);
    });
    const c = new Track({ seed: 5, features: ENDLESS }); c.ensure(2000); expect(c.gates.length).toBe(0);
  });
  it('the gate you roll through is the power you get, once', () => {
    for (const [x, i] of [[-4, 0], [0, 1], [4, 2]]) {
      const s = new Sim(new Track({ seed: 5, features: [], gates: () => ['shield', 'magnet', 'glide'] }), 20, 20);
      while (!(s.track.gates[0]?.taken >= 0)) { s.x = x; s.vx = 0; s.update(1 / 60, 0); }
      expect([s.own.shield, s.own.magnet, s.own.glide]).toEqual([0, 1, 2].map(k => k === i ? 1 : 0));
    }
  });
  it('rails keep you on while you choose a gate', () => {
    for (const dir of [-1, 1]) {
      const s = new Sim(new Track({ seed: 5, features: [], gates: () => ['shield', 'magnet', 'glide'] }), 20, 20);
      s.track.ensure(400); const row = s.track.gates[0].row;
      s.z = (row - 11) * ROW; while (s.z < (row + 1) * ROW && s.outcome === 'running') s.update(1 / 60, dir);
      expect(s.outcome).toBe('running'); expect(s.track.gates[0].taken).toBe(dir < 0 ? 0 : 2);
    }
  });
  it('a shield saves you from one fall and one pillar, then it is gone', () => {
    const s = flat({ shield: 1 }); roll(s, 1.2, 1); roll(s, 0.7, -1); expect(s.outcome).toBe('running'); expect(s.own.shield).toBe(0);
    const p = flat({ shield: 1 }); p.track.ensure(40); p.track.rows[12].cells.fill(T.Block); roll(p, 2); expect(p.outcome).toBe('running'); expect(p.own.shield).toBe(0);
    const q = flat(); q.track.ensure(40); q.track.rows[12].cells.fill(T.Block); roll(q, 2); expect(q.outcome).toBe('crash');
  });
  it('double jump goes once more in the air, and only with the power', () => {
    const peak = (d: number) => { const s = flat({ double: d }); let m = 0; for (let i = 0; i < 90; i++) { if ([2, 20, 32].includes(i)) s.jump(); s.update(1 / 60, 0); m = Math.max(m, s.y); } return m; };
    expect(peak(1)).toBeGreaterThan(peak(0) + 0.8); expect(peak(0)).toBeLessThan(1.8);
  });
  it('glide lengthens a jump, slow down lasts until the next gates, and the magnet reaches further', () => {
    const air = (g: number) => { const s = flat({ glide: g }); s.update(1 / 60, 0); s.jump(); let t = 0; do { s.update(1 / 60, 0); t++; } while (!s.grounded); return t; };
    expect(air(1)).toBeGreaterThan(air(0) + 3);
    let n = 0; const s = new Sim(new Track({ seed: 5, features: [], gates: () => (n++ ? ['magnet', 'magnet', 'magnet'] : ['slow', 'slow', 'slow']) }), 20, 32); s.own.shield = 1e6;
    while (s.track.gates[0]?.taken !== 1) s.update(1 / 60, 0);
    const slow = s.speed; roll(s, 3); expect(s.speed).toBeCloseTo(slow, 5); expect(s.calm).toBe(true);
    while (!(s.track.gates[1]?.taken >= 0) && s.outcome === 'running') s.update(1 / 60, 0);
    expect(s.calm).toBe(false); expect(s.speed).toBeCloseTo(slow / 0.7, 1);
    const got = (m: number) => { const q = flat({ magnet: m }); q.track.ensure(60); q.track.rows.forEach(r => { r.gems = []; }); q.track.rows[12].gems = [5]; roll(q, 2); return q.gems; };
    expect(got(0)).toBe(0); expect(got(2)).toBe(1);
  });
  it('never offers a power that is full', () => {
    const own = { ...noPowers(), double: 6, glide: 1, smash: 7, shield: 1 }; let k = 1;
    for (let i = 0; i < 30; i++) for (const id of offer(own, () => (k = (k * 16807) % 2147483647) / 2147483647)) expect(own[id]).toBeLessThan(POWERS.find(p => p.id === id)!.max);
  });
  it('double jumps and smashes are used up, and a smashed pillar gives a spark', () => {
    const s = flat({ smash: 2 }); s.track.ensure(60); for (const k of [12, 16, 20]) s.track.rows[k].cells.fill(T.Block); s.track.rows.forEach(q => { q.gems = []; });
    roll(s, 2.35); expect(s.own.smash).toBe(0); expect(s.gems).toBeGreaterThan(0); expect(s.outcome).toBe('running'); roll(s, 2); expect(s.outcome).toBe('crash');
    const j = flat({ double: 1 }); for (let i = 0; i < 200; i++) { if (i % 25 === 2) j.jump(); j.update(1 / 60, 0); } expect(j.own.double).toBe(0);
    expect(USES.double).toBe(3);
  });
  it('one of the three gates always suits what is next, if you have room for it, and the next stretch is never the same twice running', () => {
    const t = new Track({ seed: 8, features: ENDLESS, gates: (r, n) => offer(noPowers(), r, n) }); t.ensure(6000);
    t.gates.forEach((g, i) => { expect(g.powers.some(p => theme(g.next).suits.includes(p))).toBe(true); expect(new Set(g.powers).size).toBe(3); if (i) expect(g.next).not.toBe(t.gates[i - 1].next); });
    expect(new Set(t.gates.map(g => g.next)).size).toBe(THEMES.length);
  });
  it.each(THEMES.map(q => [q.id, q] as const))('%s can be finished with no powers, early and late, and while slowed down', async (_id, th) => {
    await breathe();
    for (const [seed, speed, d, calm] of [[1, 18, 0.3, false], [2, 30, 1, false], [3, 12.6, 0.3, true], [4, 21, 1, true]] as const) {
      const t = new Track({ seed, features: ENDLESS, length: 200, difficulty: () => d, maxSpeed: 32, gates: () => ['shield', 'magnet', 'glide'] });
      t.gates.push({ row: 0, powers: [], next: th.id as ThemeId, taken: 0 });
      const s = new Sim(t, speed, 32); s.calm = calm; expect(solve(s, 60, 40).finished, `${th.id} ${speed}`).toBe(true);
    }
  }, 120000);
});

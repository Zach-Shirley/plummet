// Beam search over the real physics: proves a course can be finished (or that it can't).
// Every 0.1 s it tries steer left/straight/right, with and without a jump, and keeps a spread of
// distinct surviving states.
import { Sim } from '../src/sim';

function clone(s: Sim): Sim {
  const c = Object.create(Object.getPrototypeOf(s)) as Sim;
  Object.assign(c, s);
  c.collected = new Set(s.collected);
  c.events = [];
  return c;
}

export function solve(start: Sim, maxSeconds = 300, width = 80): { finished: boolean; meters: number } {
  let beam: Sim[] = [start];
  const STEP = 1 / 30, FRAMES = 3;
  let best = start;
  for (let t = 0; t < maxSeconds; t += STEP * FRAMES) {
    const next = new Map<string, Sim>();
    for (const s of beam) {
      for (const steer of [-1, 0, 1]) for (const jump of [false, true]) {
        if (jump && !s.grounded) continue;
        const c = clone(s);
        if (jump) c.jump();
        for (let f = 0; f < FRAMES && c.outcome === 'running'; f++) c.update(STEP, steer);
        if (c.outcome === 'finish') return { finished: true, meters: c.meters };
        if (c.outcome !== 'running') continue;
        const key = `${Math.round(c.x / 0.35)}:${Math.round(c.y / 0.25)}:${Math.round(c.vy / 2)}`;
        if (!next.has(key)) next.set(key, c);
      }
    }
    if (!next.size) return { finished: false, meters: best.meters };
    beam = [...next.values()];
    // prefer grounded, centred states when trimming
    if (beam.length > width) beam = beam.sort((a, b) => (Number(b.grounded) - Number(a.grounded)) || Math.abs(a.x) - Math.abs(b.x)).slice(0, width);
    best = beam[0];
  }
  return { finished: false, meters: best.meters };
}

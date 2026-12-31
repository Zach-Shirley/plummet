// Endless Descent: every so often the track runs through three gates side by side. The one you roll through is yours to keep.
export type PowerId = 'shield' | 'magnet' | 'double' | 'slow' | 'glide' | 'smash';
export type ThemeId = 'pillars' | 'broken' | 'sweepers' | 'tightrope' | 'sparks';
/** What the stretch after the gates is made of. It is named before you choose, so the best power changes from gate to gate. */
export interface Theme { id: ThemeId; icon: string; name: string; suits: PowerId[] }
export const THEMES: Theme[] = [
  { id: 'pillars', icon: '🗼', name: 'Pillar forest', suits: ['smash', 'slow'] },
  { id: 'broken', icon: '🌉', name: 'Broken bridge', suits: ['double', 'glide'] },
  { id: 'sweepers', icon: '🚧', name: 'Sweeper alley', suits: ['slow', 'shield'] },
  { id: 'tightrope', icon: '🪢', name: 'Tightrope', suits: ['slow', 'glide', 'double'] },
  { id: 'sparks', icon: '✨', name: 'Spark river', suits: ['magnet'] },
];
export const theme = (id: ThemeId) => THEMES.find(t => t.id === id)!;
export interface Power { id: PowerId; icon: string; name: string; does: string; color: number; max: number }
export const POWERS: Power[] = [
  { id: 'shield', icon: '🛡️', name: 'Shield', does: 'Saves you once', color: 0x4da3ff, max: 1 },
  { id: 'magnet', icon: '🧲', name: 'Magnet', does: 'Pulls in sparks', color: 0xff4d6d, max: 2 },
  { id: 'double', icon: '⏫', name: 'Double jump', does: '3 extra jumps in the air', color: 0x9b6bff, max: 6 },
  { id: 'slow', icon: '🐢', name: 'Slow down', does: 'Slower until the next gates', color: 0x4cd97b, max: 99 },
  { id: 'glide', icon: '🪂', name: 'Glide', does: 'Float down, for good', color: 0x3fe0e0, max: 1 },
  { id: 'smash', icon: '💥', name: 'Smash', does: 'Break 6 pillars, a spark each', color: 0xffc23a, max: 7 },
];
export const power = (id: PowerId) => POWERS.find(p => p.id === id)!;
export type Owned = Record<PowerId, number>;
export const noPowers = (): Owned => ({ shield: 0, magnet: 0, double: 0, slow: 0, glide: 0, smash: 0 });
export const RAILS = { before: 12, after: 3 };   // rows with side rails around the gates, so choosing can't roll you off
export const FIRST_GATE = 150, GATE_EVERY = 300;   // metres

export const USES: Partial<Record<PowerId, number>> = { double: 3, smash: 6 };   // how many go's one gate gives
/** Three different powers you can still use more of. One of them always suits what comes next. */
export function offer(own: Owned, rand: () => number, next?: ThemeId): PowerId[] {
  const left = POWERS.filter(p => own[p.id] < p.max).map(p => p.id), out: PowerId[] = [];
  const good = next ? left.filter(p => theme(next).suits.includes(p)) : [];
  if (good.length) out.push(...left.splice(left.indexOf(good[Math.floor(rand() * good.length)]), 1));
  while (out.length < 3) out.push(left.length ? left.splice(Math.floor(rand() * left.length), 1)[0] : 'slow');
  if (good.length) { const k = Math.floor(rand() * 3); [out[0], out[k]] = [out[k], out[0]]; }
  return out;
}

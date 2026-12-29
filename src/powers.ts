// Endless Descent: every so often the track runs through three gates side by side. The one you roll through is yours to keep.
export type PowerId = 'shield' | 'magnet' | 'double' | 'slow' | 'glide' | 'small';
export interface Power { id: PowerId; icon: string; name: string; does: string; color: number; max: number }
export const POWERS: Power[] = [
  { id: 'shield', icon: '🛡️', name: 'Shield', does: 'Saves you once', color: 0x4da3ff, max: 2 },
  { id: 'magnet', icon: '🧲', name: 'Magnet', does: 'Pulls in sparks', color: 0xff4d6d, max: 2 },
  { id: 'double', icon: '⏫', name: 'Double jump', does: 'Jump again in the air', color: 0x9b6bff, max: 1 },
  { id: 'slow', icon: '🐢', name: 'Slow down', does: 'A quarter slower, for now', color: 0x4cd97b, max: 99 },
  { id: 'glide', icon: '🪂', name: 'Glide', does: 'Float down after a jump', color: 0x3fe0e0, max: 1 },
  { id: 'small', icon: '🟡', name: 'Small orb', does: 'Easier to squeeze past', color: 0xffc23a, max: 1 },
];
export const power = (id: PowerId) => POWERS.find(p => p.id === id)!;
export type Owned = Record<PowerId, number>;
export const noPowers = (): Owned => ({ shield: 0, magnet: 0, double: 0, slow: 0, glide: 0, small: 0 });
export const RAILS = { before: 12, after: 3 };   // rows with side rails around the gates, so choosing can't roll you off
export const FIRST_GATE = 150, GATE_EVERY = 300;   // metres

/** Three different powers you can still use more of. */
export function offer(own: Owned, rand: () => number): PowerId[] {
  const left = POWERS.filter(p => own[p.id] < p.max).map(p => p.id), out: PowerId[] = [];
  while (out.length < 3) out.push(left.length ? left.splice(Math.floor(rand() * left.length), 1)[0] : 'slow');
  return out;
}

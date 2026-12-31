import './style.css';
import { HALF, ROW, Track, type Gates } from './track';
import { Sim, COURSES, ENDLESS, totalGems, type Course } from './sim';
import { noPowers, offer, power, POWERS, theme } from './powers';
import { View, ZONES, ZONE_METERS } from './render';
import { getPrefs, roll, setMusic, setSfx, sfx, unlock } from './audio';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Mode = { kind: 'endless' } | { kind: 'course'; index: number };

const store = {
  // storage can be blocked by the browser: play on without saving
  num(k: string) { try { return Number(localStorage.getItem(`plummet.${k}`) || 0); } catch { return 0; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`plummet.${k}`, String(v)); } catch { /* not saved */ } },
  get stars(): number[] { try { return JSON.parse(localStorage.getItem('plummet.stars') || '[]'); } catch { return []; } },
};

let mode: Mode = { kind: 'endless' };
let track = new Track({ seed: 1, features: [] });
let sim = new Sim(track, 0, 0, 0);
let view: View;
let running = false, paused = false, ended = false;
let courseRows = 0, courseGems = 0;
let lastZone = 0;
let runBest = 0;
let endTimer = 0;

const canvas = $<HTMLCanvasElement>('scene');
try {
  view = new View(canvas, track);
} catch {
  document.body.innerHTML = '<p style="padding:30px;font:18px system-ui;color:#fff">Plummet needs WebGL, which this browser has turned off.</p>';
  throw new Error('no webgl');
}
function resize() { view.resize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize);
resize();

// ---------- flow ----------
function start(m: Mode) {
  mode = m; ended = false; paused = false; lastZone = 0;
  clearTimeout(endTimer);
  runBest = store.num('best');
  if (m.kind === 'endless') {
    const own = noPowers();
    track = new Track({ seed: Math.floor(Math.random() * 1e9), features: ENDLESS, maxSpeed: 32, gates: (rand, next) => offer(own, rand, next) });
    sim = new Sim(track, 14, 32, 0.32); sim.own = own;
    $('progress').hidden = true;
  } else {
    const c = COURSES[m.index];
    courseRows = Math.round((c.meters * 2) / ROW);
    track = new Track({ seed: c.seed, features: c.features, length: courseRows, difficulty: r => Math.min(1, r / courseRows) * 0.8, maxSpeed: c.maxSpeed });
    track.ensure(courseRows + 5);
    courseGems = totalGems(track, courseRows);
    sim = new Sim(track, c.speed, c.maxSpeed, 0.12);
    $('progress').hidden = false;
  }
  view.reset(track);
  hideAll();
  powers(); choices(null);
  $('hud').hidden = false;
  $('best-pill').hidden = m.kind !== 'endless';
  running = true;
  banner(m.kind === 'endless' ? ZONES[0].name : COURSES[m.index].name);
  sfx('go');
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse || !store.num('seenHow')) { $('touch-hint').textContent = coarse ? 'Drag to steer · Tap to jump' : 'Steer with ← → · Space to jump'; store.set('seenHow', 1); const h = $('touch-hint'); h.hidden = false; h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; }
}

/** The gates coming up, named at the top of the screen, with the one you're lined up with lit. */
let choiceRow = -1;
function choices(ga: Gates | null) {
  const el = $('choices'); el.hidden = !ga; if (!ga) { choiceRow = -1; return; }
  if (choiceRow !== ga.row) { choiceRow = ga.row; const t = theme(ga.next); el.innerHTML = `<p>Choose a gate. Next: ${t.icon} <b>${t.name}</b></p>` + [2, 1, 0].map(i => { const p = power(ga.powers[i]); return `<div style="--c:#${p.color.toString(16).padStart(6, '0')}"><i>${p.icon}</i><b>${p.name}</b><small>${p.does}</small></div>`; }).join(''); }
  const at = Math.max(0, Math.min(2, Math.floor((sim.x + HALF) / (HALF * 2 / 3))));
  el.querySelectorAll('div').forEach((c, k) => c.classList.toggle('on', 2 - k === at));
}
/** The powers you have, as pictures. */
function powers() {
  const list = POWERS.filter(p => (p.id === 'slow' ? sim.calm : sim.own[p.id]));
  $('powers').hidden = !list.length;
  $('powers').innerHTML = list.map(p => `<span title="${p.name}: ${p.does}">${p.icon}${p.id !== 'slow' && sim.own[p.id] > 1 ? `<small>×${sim.own[p.id]}</small>` : ''}</span>`).join('');
}
function banner(text: string, small = '') {
  const b = $('banner'); b.textContent = text; if (small) { const s = document.createElement('small'); s.textContent = small; b.append(s); } b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

function hud() {
  $('dist').textContent = String(sim.meters);
  $('gems').textContent = mode.kind === 'course' ? `${sim.gems}/${courseGems}` : String(sim.gems);
  const score = sim.meters + sim.gems * 25;
  $('best').textContent = String(Math.max(runBest, score));
  $('zone').textContent = ZONES[view.zoneIndex].name;
  if (mode.kind === 'course') $('progress-bar').style.width = `${Math.min(100, (sim.z / (courseRows * ROW)) * 100)}%`;
}

// keeps an endless run's records, however the run ends; true if it beat the best score
function saveBest() {
  if (mode.kind !== 'endless') return false;
  const score = sim.meters + sim.gems * 25;
  const isBest = score > runBest;
  if (isBest) store.set('best', score);
  if (sim.meters > store.num('bestMeters')) store.set('bestMeters', sim.meters);
  return isBest;
}

function finish() {
  ended = true; running = false;
  roll(0, false, false);
  const score = sim.meters + sim.gems * 25;
  if (mode.kind === 'endless') {
    const isBest = saveBest();
    $('end-title').textContent = sim.outcome === 'fall' ? 'Over the edge' : 'Wiped out';
    $('end-text').textContent = `${sim.meters} m and ${sim.gems} sparks · score ${score}`;
    $('end-stars').innerHTML = isBest ? '<span style="font-size:18px;letter-spacing:0">✦ New best score!</span>' : '';
    $('end-primary').textContent = 'Roll again';
    endPrimary = () => start({ kind: 'endless' });
    $('end-secondary').textContent = 'Menu'; endSecondary = openMenu;
  } else {
    const c = COURSES[mode.index];
    const idx = mode.index;
    if (sim.outcome === 'finish') {
      const frac = courseGems ? sim.gems / courseGems : 1;
      const s = frac >= 0.7 ? 3 : frac >= 0.4 ? 2 : 1;
      const all = store.stars; const prevBest = all[idx] || 0; all[idx] = Math.max(prevBest, s); store.set('stars', JSON.stringify(all));
      $('end-title').textContent = 'Course clear!';
      $('end-text').textContent = `${c.name}: ${sim.gems} of ${courseGems} sparks. 2 stars at 40%, 3 stars at 70%.` + (prevBest > s ? ` Your best is still ${'★'.repeat(prevBest)}.` : s > prevBest && prevBest ? ' New best!' : '');
      $('end-stars').innerHTML = '★'.repeat(s) + '<i>' + '★'.repeat(3 - s) + '</i>';
      const next = idx + 1 < COURSES.length;
      $('end-primary').textContent = next ? 'Next course' : 'Back to courses';
      endPrimary = () => next ? start({ kind: 'course', index: idx + 1 }) : openCourses();
    } else {
      $('end-title').textContent = sim.outcome === 'fall' ? 'Over the edge' : 'Wiped out';
      $('end-text').textContent = `${c.name}: you made it ${Math.round((sim.z / (courseRows * ROW)) * 100)}% of the way.`;
      $('end-stars').innerHTML = '';
      $('end-primary').textContent = 'Try again';
      endPrimary = () => start({ kind: 'course', index: idx });
    }
    $('end-secondary').textContent = 'Courses'; endSecondary = openCourses;
  }
  endTimer = window.setTimeout(() => show('end'), sim.outcome === 'finish' ? 900 : 1300);
}

// ---------- overlays ----------
const OVERLAYS = ['menu', 'courses', 'how', 'paused', 'end'];
const anyOpen = () => OVERLAYS.some(o => !$(o).hidden);
function show(id: string) {
  for (const o of OVERLAYS) $(o).hidden = o !== id;
  if (id === 'end' || id === 'paused') (document.activeElement as HTMLElement | null)?.blur();
  else ($(id).querySelector('button') as HTMLElement | null)?.focus();
}
function hideAll() { for (const o of OVERLAYS) $(o).hidden = true; }
let endPrimary = () => {}, endSecondary = () => {};

function syncToggles() {
  const p = getPrefs();
  $('music-btn').setAttribute('aria-pressed', String(p.music)); $('music-btn').textContent = `♪ Music: ${p.music ? 'On' : 'Off'}`;
  $('sfx-btn').setAttribute('aria-pressed', String(p.sfx)); $('sfx-btn').textContent = `🔊 Sound: ${p.sfx ? 'On' : 'Off'}`;
}
function openMenu() {
  running = false; paused = false; roll(0, false, false);
  $('hud').hidden = true; $('progress').hidden = true;
  const total = store.stars.reduce((a, b) => a + (b || 0), 0);
  $('stars-total').textContent = `★ ${total}/${COURSES.length * 3}`;
  const best = store.num('best');
  $('records').textContent = best ? `Best score ${best} · deepest run ${store.num('bestMeters')} m` : '';
  syncToggles();
  show('menu');
}
function openCourses() {
  running = false; roll(0, false, false);
  $('hud').hidden = true; $('progress').hidden = true;
  const grid = $('level-grid'); grid.innerHTML = '';
  const st = store.stars;
  COURSES.forEach((c: Course, i) => {
    const b = document.createElement('button');
    b.className = 'level'; b.type = 'button';
    b.disabled = i > 0 && !st[i - 1] && !st[i];
    const s = st[i] || 0;
    const stars = b.disabled ? `<span class="lock">🔒 Finish course ${i}</span>` : `<span class="st">${'★'.repeat(s)}<i>${'★'.repeat(3 - s)}</i></span>`;
    b.innerHTML = `<b>${i + 1}</b><span>${c.name}</span><em>${c.meters} m · ${c.brief}</em>${stars}`;
    if (b.disabled) b.setAttribute('aria-label', `${c.name}, locked`);
    b.addEventListener('click', () => { unlock(); sfx('click'); start({ kind: 'course', index: i }); });
    grid.appendChild(b);
  });
  show('courses');
}
function pause(on: boolean) {
  if (ended || (!running && on)) return;
  paused = on;
  if (on) { roll(0, false, false); show('paused'); } else { hideAll(); last = performance.now(); }
}

const click = (id: string, fn: () => void) => $(id).addEventListener('click', () => { unlock(); sfx('click'); fn(); });
click('play-endless', () => start({ kind: 'endless' }));
click('play-courses', openCourses);
click('courses-back', openMenu);
click('how-btn', () => show('how'));
click('how-close', () => { store.set('seenHow', 1); openMenu(); });
click('resume', () => pause(false));
click('restart', () => { saveBest(); start(mode); });
click('quit', () => { saveBest(); openMenu(); });
click('pause', () => pause(true));
click('end-primary', () => endPrimary());
click('end-secondary', () => endSecondary());
$('music-btn').addEventListener('click', () => { unlock(); setMusic(!getPrefs().music); syncToggles(); });
$('sfx-btn').addEventListener('click', () => { unlock(); setSfx(!getPrefs().sfx); syncToggles(); sfx('click'); });

// ---------- input ----------
const keys = new Set<string>();
window.addEventListener('keydown', e => {
  unlock();
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
    if (!$('how').hidden) { store.set('seenHow', 1); return openMenu(); }
    if (!$('courses').hidden) return openMenu();
    if (running || paused) pause(!paused);
    return;
  }
  if (anyOpen()) {
    if (e.key === 'Enter' && document.activeElement === document.body) {
      if (!$('end').hidden) { e.preventDefault(); $('end-primary').click(); }
      else if (!$('paused').hidden) { e.preventDefault(); pause(false); }
    }
    return;
  }
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'a', 'd'].includes(k)) { keys.add(k); e.preventDefault(); }
  if ([' ', 'arrowup', 'w'].includes(k)) { e.preventDefault(); if (!e.repeat && running && !paused) sim.jump(); }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { keys.clear(); if (running && !paused) pause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && running && !paused) pause(true); });

// touch / mouse: drag sideways to steer (relative to where you touched), tap to jump
let drag: { id: number; x: number; t: number; moved: boolean } | null = null;
let touchSteer = 0;
canvas.addEventListener('pointerdown', e => {
  unlock();
  if (!running || paused) return;
  // a second finger only jumps, so the first keeps steering
  if (drag && !e.isPrimary) { sim.jump(); return; }
  drag = { id: e.pointerId, x: e.clientX, t: performance.now(), moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x;
  if (Math.abs(dx) > 8) drag.moved = true;
  touchSteer = Math.max(-1, Math.min(1, dx / Math.max(50, window.innerWidth * 0.12)));
});
const endDrag = (e: PointerEvent) => {
  if (!drag || drag.id !== e.pointerId) return;
  if (e.type === 'pointerup' && !drag.moved && performance.now() - drag.t < 300 && running && !paused) sim.jump();
  drag = null; touchSteer = 0;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function steer() {
  let s = touchSteer;
  if (keys.has('arrowleft') || keys.has('a')) s -= 1;
  if (keys.has('arrowright') || keys.has('d')) s += 1;
  // the camera looks downhill along +z, so screen-left is +x
  return -Math.max(-1, Math.min(1, s));
}

// ---------- loop ----------
let last = performance.now();
let idleT = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (running && !paused && !ended) {
    sim.update(dt, steer());
    for (const ev of sim.drain()) {
      if (ev === 'gem') { sfx('gem'); for (const k of sim.collected) view.collect(k, sim.own.magnet > 0); }
      else if (ev === 'gate') { const p = power(sim.lastGate!); sfx('zone'); banner(`${p.icon} ${p.name}`, p.does); powers(); }
      else if (ev === 'saved') { sfx('crash'); banner('Saved!'); powers(); }
      else if (ev === 'double') { sfx('jump'); powers(); }
      else if (ev === 'smash') { sfx('crash'); for (const q of sim.smashed.splice(0)) view.smash(q.row, q.col); powers(); }
      else if (ev === 'crash') { sfx('crash'); view.crash(sim); finish(); }
      else if (ev === 'fall') { sfx('fall'); finish(); }
      else if (ev === 'finish') { sfx('finish'); finish(); }
      else sfx(ev);
    }
    roll(sim.speed, sim.grounded, running);
    const ahead = track.gates.find(g => g.taken < 0), see = Math.max(45, sim.speed * 1.9);   // nearly four seconds to choose, at any speed
    choices(ahead && ahead.row - sim.meters < see ? ahead : null);
    const zi = Math.floor(sim.meters / ZONE_METERS);
    if (zi > lastZone && mode.kind === 'endless') { lastZone = zi; banner(ZONES[zi % ZONES.length].name); sfx('zone'); }
    hud();
  } else if (ended) {
    sim.update(dt, 0);
  } else if (!running) {
    // attract mode behind the menu: a gentle roll down an empty track
    idleT += dt;
    sim.update(dt, Math.sin(idleT * 0.7) * 0.3);
    if (sim.outcome !== 'running' || sim.z > 4000) { track = new Track({ seed: 7, features: [] }); sim = new Sim(track, 12, 12, 0); view.reset(track); }
  }
  view.render(sim, dt);
  requestAnimationFrame(frame);
}

// boot: attract-mode track behind the menu
track = new Track({ seed: 7, features: [] });
sim = new Sim(track, 12, 12, 0);
view.reset(track);
requestAnimationFrame(frame);
openMenu();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}

(window as unknown as Record<string, unknown>).__plummet = {
  get sim() { return sim; },
  get running() { return running; },
  get track() { return track; }, view,
  start: (i?: number) => start(i === undefined ? { kind: 'endless' } : { kind: 'course', index: i }),
};

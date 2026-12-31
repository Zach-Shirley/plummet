# Plummet

**Status: Finished (v1.0, December 2026).** Playable on desktop and phones, installable, plays offline.

Steer a chrome orb down a neon wireframe canyon at dusk. It rolls faster and faster. Dodge pillars, jump gaps and sweeper bars, hit golden ramps to fly over the widest drops, and grab ◆ sparks. The canyon shifts from Dusk Canyon through Neon Night and Aurora Rift to Ember Void as you go deeper.

**Play:** https://plummet-orb.vercel.app · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Plummet: sweeper section](docs/screenshot.png)

## How to play

- **Endless Descent**: as far as you can, for a high score (metres + 25 per spark).
- **Gates** in Endless Descent: at 120 m, then about every 200 m, the track runs through three gates side by side. The one you roll through is yours. Before you choose, the screen names the **next stretch**: a pillar forest, a broken bridge, sweeper alley, a tightrope or a spark river. Each has its own colours.
  - For keeps: spark magnet, glide.
  - Until used: shield (saves you once), double jump (3 extra jumps), smash (breaks 6 pillars, a spark for each).
  - Until the next gates: slow down. It helps in tight places, but jumps get shorter.
- **Courses**: six fixed runs to a finish gate. Each one introduces something new: holes, gaps, pillars, sweepers, ramps, then everything at once. Collect 40% of the sparks for 2 stars and 70% for 3.
- Keyboard: ← → or A / D to steer, Space / ↑ / W to jump, P or Esc to pause.
- Touch: drag left and right to steer, tap to jump.

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5391
npm test
npm run build      # base "/"
BASE_PATH=/play/plummet/ npm run build   # or: npx vite build --base=/play/plummet/
```

On Git Bash for Windows, set `MSYS_NO_PATHCONV=1` before passing `BASE_PATH`.

## How it works

Vite, TypeScript and [three.js](https://threejs.org) (MIT). `src/track.ts` generates the track as a 7-column grid of floor, holes, pillars and ramps, plus moving sweeper bars, from a seed. After any full-width gap it always leaves a full jump-length of floor, so a jump can never land in the next gap. `src/sim.ts` is the ball physics, kept separate from rendering. `src/render.ts` tilts the track downhill and draws instanced neon tiles, a shader sky and wireframe canyon ridges, with a chrome orb that reflects the sky. All music and sound effects are synthesised in code with Web Audio (`src/audio.ts`): an original synthwave loop plus a rolling rumble that follows your speed. `build/pwa-plugin.ts` writes a service worker that precaches the build relative to its own scope.

## Verification

- `npm test`: track determinism, pillar rows always leave a way through, sparks sit on the track, rolling, falling off, and jumping. A **beam-search solver** drives the real physics with every steer and jump choice and proves each of the six courses, plus 3000 m of two endless seeds, can be finished. A matching test shows the solver does report a truly impossible track. The solver found two impossible layouts during development (a jump that always landed in the next gap, and sweepers too close to clear), and both were fixed in the generator.
- Headless Chromium (Playwright, software WebGL): menu, endless run, steering, jumping, a pillar and sweeper section, a ramp section, the 390×844 touch layout, and the service worker under `/play/plummet/`. No console errors.
- A separate AI agent play-tested the live site in a browser.
- Not tested: frame rate on low-end Chromebooks or real phones (software WebGL in the test runs about 9 fps, which says nothing about real GPUs), and how the music sounds on phone speakers.

## Known limitations

- Needs WebGL. Browsers with it turned off see a message instead.
- The three.js bundle is about 145 KB gzipped.
- Scores are stored per device (localStorage). There's no online leaderboard.

## Story

Part of Foundry's Arcade Classics set: quick, original takes on well-known genres for the Foundry Arcade, a hub of browser games aimed at roughly 11 to 13 year olds. Rolling a ball down an endless slope is a familiar idea. Plummet's own pieces are the chrome orb, the dusk-to-void neon canyon, the sweepers and ramps, and the six courses.

## AI assistance and Zach's role

Claude Code (Anthropic) wrote the code, courses, synthesised audio, tests and solver. Zach Shirley chose to build a quick set of original genre games for his arcade, set the rules for originality and publication, and owns the project.

## Attribution

- three.js, MIT License, © three.js authors.
- No other third-party assets. Fonts come from the visitor's own system.

## License

All rights reserved; source is public to read.

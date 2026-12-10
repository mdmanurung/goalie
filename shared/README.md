# Camera Arcade engine (v2)

Each game lives in `games/<id>/` with two files: `index.html` (copy `games/goalie/index.html`, change the title) and `game.js`.
`game.js` imports `runGame` from `../../shared/engine.js` and passes a config. The engine owns the page: canvas, webcam, pose
tracking, menu card, countdown, end card, HUD bar, status pill, sound, gentle effects, Esc (menu), F (full screen), M (mute).
Append `?fps` to a game URL to see render fps and pose inference time.

## Config

```js
runGame({
  id: 'bubble-pop',          // folder name, used for the best-score key
  title: 'Bubble Pop',
  how: 'One or two sentences shown on the menu card.',
  note: '...',               // optional, replaces the default set-up note
  minPlayers: 1,             // camera mode waits for this many people before the countdown
  numPoses: 2,               // max people tracked (1 or 2). Use 2 for every game that can be shared.
  mouse: true,               // set false to hide "Play with mouse"
  start(api) {},             // reset all game state. Called before the 3-2-1 countdown.
  update(api, dt, now) {},   // dt in seconds (max 0.05), now in ms. Runs only during play.
  draw(api, g) {},           // runs during countdown, play and after the round. The canvas is cleared for you.
});
```

## api

- `api.W`, `api.H`: canvas size in CSS pixels (read every frame). `api.g`: 2D context. `api.time`: ms.
- `api.mode`: `'camera'` or `'mouse'`.
- `api.players`: tracked people sorted left to right. Empty in mouse mode. Rebuilt every frame (positions are predicted between camera frames), so never keep a player object across frames; keep `player.id` or `player.index` instead. Each player:
  - `joints`: 33 MediaPipe landmarks `{x, y, v}` in mirrored screen pixels, `v` = visibility 0..1. Names in `J`. "Left" is the person's own left, which is also screen left.
  - `sw`: shoulder width in pixels, the body-size unit. `cx`, `cy`: centre between shoulders. `head`: `{x, y, r, v}`. `hands`: visible hands only, `{x, y, r, side, v}`.
  - `index` (0 = left player, 1 = right player), `color` (mint for player 0, peach for player 1), `id` (stable while tracked).
- `api.hands()`: all visible hands as `{x, y, r, side, player, color}`. In mouse mode it returns the pointer as one hand of player 0. Use it for anything hand-driven.
- `api.pointer`: `{x, y, down}` or null. `api.unit`: average shoulder width (sensible default in mouse mode).
- Drawing helpers:
  - `api.drawCamera(dim = 0.5)`: shows the mirrored webcam behind the canvas with a dusk shade and vignette. The browser composites the video; nothing is copied into the canvas, so call it once per frame and draw on top. Returns false in mouse and practice mode: draw your own background then.
  - `api.layer(key, (g, W, H) => {...})`: draws a static background once into an offscreen canvas and blits it every frame. Use it for every gradient-heavy or detailed static scene.
  - `api.drawHand(hand, color?)`: soft glowing hand marker. `api.drawBuddy(player, color?)`: soft body outline plus hands. Use these instead of custom skeletons so all games share one look.
  - `api.fx.burst(x, y, color, n = 10, size = 5)`, `api.fx.ring(x, y, color, r)`, `api.fx.text(x, y, '+1', color, size)`: gentle particles, rings and floating text. The engine animates and draws them above the game. Colours must be 6-digit hex.
- `api.hud({ Stars: 3, Time: 42 })`: top bar. `api.status('hint')`: pill at the bottom, clear with `''`.
- Sound (soft bell tones through one quiet master): `api.sfx.pop()`, `good()`, `great()`, `bad()` (a soft low note, not a buzzer), `tick()`, `tone(i, dur, vol, when)` plays degree `i` (0..10) of a pentatonic scale so rising streaks can climb the scale, `note(freq, dur, vol, type, when)`.
  For custom music connect to `api.out` (not `api.audio.destination`), so the mute button works. `api.audio` is null until Play is pressed.
- `api.end(score, 'Summary sentence.', stars)`: ends the round, shows the card with 1 to 3 stars. `api.best`: best score.
- Exports: `J`, `BONES`, `PAL`, `PLAYER_COLORS`, `PENTA`, `FONT`, `rand`, `lerp`, `clamp`, `dist`, `ease` (`out`, `inOut`, `back`).

## House style: engaging, calm, well made

The audience is two young children playing with a parent. Aim for the feel of a carefully made small-studio game: quiet, warm, tactile.

Calm
- No fail states that end a round early, no lives, no hearts, no "game over". Rounds are timed (60 to 90 s) or a fixed number of gentle stages, and always end with 1 to 3 stars (1 star for simply playing).
- Mistakes are soft: a low note, the object drifts away, a streak resets. Never subtract points below what was earned in a way a child reads as punishment; never shake the screen; never flash.
- Slow, readable motion. Nothing should cross the screen in under about 1.5 s. Difficulty rises a little and plateaus.
- Few things on screen: usually 3 to 6 active objects, never more than about 10.
- Sound is sparse. Reward actions with `tone()` steps that climb on streaks. No continuous alarms or fast ticking.
- Text is minimal and never urgent. No ALL CAPS, no exclamation spam.

Engaging
- Every touch gives feedback within one frame: a ring or small burst, a tone, a little squash or scale tween (use `ease.back` / `ease.out`) on the object.
- Give objects character: eyes, a small idle wobble or bob (slow sine), anticipation before they move.
- A simple arc inside the round: gentle start, a middle with one new idea, a quiet closing moment before the stars.
- Two-player play is cooperative by default. Reward doing things together (both hands, both players, passing between players). Show each player's contribution in their colour (mint, peach), but score a shared total.

Look
- Palette: `PAL` (night `#16222f`, dusk `#22344a`, cream ink `#f6f1e7`, mint, peach, butter, lilac, sky, rose, leaf, stone). Soft gradients, rounded shapes, thick rounded strokes, no pure black, no neon.
- Canvas text: `` `600 ${px}px ${FONT}` `` (Fredoka). Canvas only, no images, no emoji, no external assets.
- Keep targets away from the outer 6% of the screen and from the HUD bar (top 64 px).

Performance
- Put static scenery in `api.layer`. Do not create gradients per object per frame when a flat fill with one highlight will do; never use `shadowBlur` or `ctx.filter`.
- No per-frame allocation in hot loops beyond small objects; cap arrays; remove dead objects.

Laptop play
- Assume a laptop webcam at 0.8 to 1.5 m: head, shoulders, arms and hands only. Never require hips, knees or feet.
- Hands drop out of tracking often. Large targets, forgiving timing, never punish a missing hand.
- Scale by `player.sw`; place targets within reach: about `cx ± 2.3 * sw` horizontally, from above the head to about `cy + 1.5 * sw`, and between 15% and 85% of screen height.
- The engine pauses `update` when required players are missing.

## Music

The engine plays a soft background tune from the moment the countdown ends until the round ends. Tunes: `skip` (bouncy), `hop` (lively),
`lullaby` (gentle sway), `float` (slow and dreamy). Each game has a default; set `music: 'float'` in the config to choose, or `music: false`
for none. A game can also call `api.music.start(name)` and `api.music.stop(fadeSeconds)` itself, for example to stop the music as a cue.
All tunes are in C, so `api.sfx.tone()` rewards always fit the harmony.

## Whole-body motion (for the active games)

Each player also carries, measured at camera rate from the shoulder line (so it works when only the upper body is visible):
- `p.jumped`: true for exactly one frame when a jump is detected. `p.lift`: height of the shoulders above their resting line, in shoulder widths (negative when crouching). `p.vy`: upward speed in shoulder widths per second.
- `p.ducking`: true while the shoulders are more than 0.4 shoulder widths below the resting line.
- `p.energy`: smoothed speed of nose, elbows and wrists in shoulder widths per second (about 0 still, 1 to 2 waving, 3+ wild).
- `p.lean`: head offset from the shoulder centre in shoulder widths (negative = leaning screen-left). `p.cx` moving is a sidestep.

More helpers: `api.fx.shake(px)` (short screen shake, capped), `api.fx.confetti(x, y, n)`, `api.sfx.hit()`, `api.sfx.whoosh()`, `api.sfx.fanfare()`.
Energetic tunes with a driving beat: `music: 'zoom'` (132 bpm) and `music: 'bounce'` (124 bpm).

Practice mode: open a game with `?sim` and press the first button. A stand-in body is driven by the mouse (hands), Space (jump),
ArrowDown (duck), A/D (sidestep) and 2 (toggle a second player). The game runs exactly as in camera mode (`api.mode === 'camera'`,
`api.drawCamera` returns false). Test with `PORT=88xx SECS=12 [TWO=1] python3 /tmp/simsmoke.py <game>`.

## Active house style (games in the "Get moving" shelf only; overrides the calm rules above)

These games are meant to make children out of breath and are allowed to be exciting.
- Big, fast, physical: jumps, ducks, sidesteps, fast reaches, arm circles. Players stand about 2 m back. Scale everything by `p.sw`.
- Loud feedback: combos with a visible multiplier, score pops, confetti, short screen shake on big moments, `hit`/`whoosh`/`fanfare`, a driving tune.
- A clear energy arc in 60 to 75 s: warm-up, build, a "frenzy" finale in the last 15 s (faster, double points, more colour), then stars.
- Speed ramps are welcome. Still no elimination: a mistake breaks the combo and costs momentum, the round always runs to the end, and both players share one score.
- Bright accents from `PAL` on the dusk background are fine; saturated flashes are not: never flash the whole screen, never strobe.
- Text can be bold and celebratory ("Combo x5", "Frenzy"), still short.
- Safety: nothing may ask a child to run toward the screen or to spin; sideways and vertical movement only.
- `mouse: false` is acceptable for these games; verify with `?sim` practice mode instead. If a mouse mode is cheap, keep it.

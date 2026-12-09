# Camera Arcade engine

Each game lives in `games/<id>/` with two files: `index.html` (copy `games/goalie/index.html`, change the title) and `game.js`.
`game.js` imports `runGame` from `../../shared/engine.js` and passes a config. The engine owns the page: canvas, webcam, pose
tracking, menu card, countdown, game-over card, HUD bar, status pill, sound, Esc (menu) and F (full screen).
`games/goalie/game.js` is the reference implementation.

## Config

```js
runGame({
  id: 'bubble-pop',          // folder name, used for the best-score key
  title: 'Bubble Pop',
  how: 'One or two sentences shown on the menu card.',
  note: '...',               // optional, replaces the default laptop set-up note
  minPlayers: 1,             // camera mode waits for this many people before the countdown
  numPoses: 1,               // max people tracked (1 or 2)
  mouse: true,               // set false to hide "Play with mouse"
  start(api) {},             // reset all game state. Called before the 3-2-1 countdown.
  update(api, dt, now) {},   // dt in seconds (max 0.05), now in ms. Runs only during play.
  draw(api, g) {},           // runs during countdown, play and game over. The canvas is cleared for you.
});
```

## api

- `api.W`, `api.H`: canvas size in CSS pixels (read them every frame, the window can resize). `api.g`: 2D context.
- `api.mode`: `'camera'` or `'mouse'`.
- `api.players`: tracked people, sorted left to right on screen. Empty in mouse mode. Each player:
  - `joints`: 33 MediaPipe pose landmarks as `{x, y, v}` in mirrored screen pixels, `v` is visibility 0..1. Index names in `J` (`J.L_WRIST` etc.).
    "Left" means the person's own left, which also appears on the left of the mirrored screen.
  - `sw`: shoulder width in pixels. Use it as the body-size unit so the game scales with distance from the camera.
  - `cx`, `cy`: centre between the shoulders. `head`: `{x, y, r, v}`. `hands`: visible hands only, each `{x, y, r, side, v}`. `id`: stable while tracked.
- `api.hands()`: all visible hands of all players as `{x, y, r, side, player}`. In mouse mode it returns the pointer as one hand. Use this for anything hand-driven so mouse play works for free.
- `api.pointer`: `{x, y, down}` or null.
- `api.unit`: average shoulder width (or a sensible default in mouse mode).
- `api.drawCamera(dim = 0.45, tint = '8,24,17')`: draws the mirrored webcam as background with a dark overlay. Returns false in mouse mode, in which case draw your own background.
- `api.drawSkeleton(player, color)`: stick figure overlay.
- `api.hud({ Score: 3, Time: 42 })`: top bar. Cheap to call every frame.
- `api.status('text')`: pill at the bottom. The engine also uses it, so only set it for short hints and clear with `''`.
- `api.sfx.pop() / good() / bad() / tick() / beep(f1, f2, dur, type, vol)`. `api.audio` is the AudioContext (null until the player clicks Play) for custom music.
- `api.end(score, 'Summary sentence.')`: ends the round, saves the best score, shows the card. `api.best`: best score so far.
- Helpers exported from the engine: `J`, `BONES`, `rand`, `lerp`, `clamp`, `dist`.

## Rules for laptop play

- Assume a laptop webcam at 0.8 to 1.5 m. Often only head, shoulders, arms and hands are visible. Never require hips, knees or feet.
- Hands leave the frame and lose tracking often. Use large targets, forgiving timing, and never punish a missing hand.
- Scale targets by `player.sw` and place them within reach: roughly `cx ± 2.3 * sw` horizontally, from above the head down to about `cy + 1.5 * sw`.
- Keep targets away from the outer 6% of the screen and from the HUD bar at the top (about 60 px).
- The engine pauses `update` when players are missing in camera mode. Games do not need to handle that.
- Rounds of 60 to 90 seconds. No reading needed to play: big shapes, colours and sounds.

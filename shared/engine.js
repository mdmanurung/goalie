// Camera Arcade shared engine, v2.
// Handles the webcam, on-device pose tracking (MediaPipe), smoothing and prediction, player slots,
// menu and end cards, countdown, HUD, soft sound, gentle effects, keyboard and mouse fallback.
// A game only supplies start / update / draw. See shared/README.md.

const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export const J = { NOSE: 0, L_EAR: 7, R_EAR: 8, L_SHOULDER: 11, R_SHOULDER: 12, L_ELBOW: 13, R_ELBOW: 14,
  L_WRIST: 15, R_WRIST: 16, L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANKLE: 27, R_ANKLE: 28 };
export const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
// Storybook dusk palette shared by every game.
export const PAL = { night: '#16222f', dusk: '#22344a', ink: '#f6f1e7', mint: '#8fd9c4', peach: '#ffb996', butter: '#ffe08a',
  lilac: '#c4b5f5', sky: '#8ec9f0', rose: '#f29ca3', leaf: '#9ccf8a', stone: '#aab3c0' };
export const PLAYER_COLORS = [PAL.mint, PAL.peach];
export const PENTA = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
export const FONT = "Fredoka,'Trebuchet MS',system-ui,sans-serif";
export const rand = (a, b) => a + Math.random() * (b - a);
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const ease = { out: t => 1 - Math.pow(1 - clamp(t, 0, 1), 3), inOut: t => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
  back: t => { t = clamp(t, 0, 1); const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); } };

class OneEuro {
  constructor(mc = 1.4, beta = 0.008, dc = 1) { this.mc = mc; this.beta = beta; this.dc = dc; this.x = null; this.dx = 0; this.t = 0; }
  f(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
    const a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    const d = (x - this.x) / dt; this.dx += a(this.dc) * (d - this.dx);
    this.x += a(this.mc + this.beta * Math.abs(this.dx)) * (x - this.x); return this.x;
  }
}

const CSS = `
:root{color-scheme:dark;--night:${PAL.night};--ink:${PAL.ink};--butter:${PAL.butter};--mint:${PAL.mint};--card:rgba(22,34,47,.92)}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;height:100%;background:var(--night);color:var(--ink);font:500 17px/1.5 ${FONT};overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none}
#ca-cv{position:fixed;inset:0;width:100vw;height:100vh;display:block}
#ca-vid{position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover;transform:scaleX(-1);filter:saturate(.82) contrast(1.04);opacity:0;pointer-events:none;transition:opacity .5s}
#ca-shade{position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .5s}
#ca-vid.on,#ca-shade.on{opacity:1}
.ca-hud{position:fixed;top:0;left:0;right:0;display:flex;gap:16px;align-items:center;justify-content:space-between;padding:10px max(16px,2vw);font-size:24px;font-weight:600;pointer-events:none;text-shadow:0 2px 8px rgba(10,18,28,.7)}
.ca-hud .grp{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.ca-hud .grp span{display:inline-flex;align-items:baseline;background:rgba(22,34,47,.58);border:1.5px solid rgba(246,241,231,.13);border-radius:999px;padding:3px 16px 4px;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);font-variant-numeric:tabular-nums}
.ca-hud small{font-size:13px;font-weight:500;opacity:.8;margin-right:7px}
.ca-tools{display:flex;gap:8px;pointer-events:auto}
.ca-tools button{min-height:36px;font:500 14px ${FONT};padding:0 13px;border-radius:999px;background:rgba(22,34,47,.58);color:var(--ink);border:1.5px solid rgba(246,241,231,.18);cursor:pointer;opacity:.7;transition:opacity .2s,background .2s;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.ca-tools button:hover,.ca-tools button:focus-visible{opacity:1;background:rgba(34,52,74,.85)}
#ca-status{--tx:-50%;position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--card);padding:10px 20px;border-radius:999px;font-size:17px;max-width:92vw;text-align:center;pointer-events:none}
#ca-status:empty{display:none}
#ca-status{border:1.5px solid rgba(246,241,231,.14);animation:ca-rise .3s ease-out}
#ca-fps{position:fixed;left:8px;bottom:8px;font:12px ui-monospace,monospace;background:rgba(0,0,0,.6);padding:4px 8px;border-radius:6px;pointer-events:none}
.ca-card{position:fixed;inset:0;display:grid;place-items:center;padding:16px;background:radial-gradient(ellipse at center,rgba(22,34,47,.45),rgba(22,34,47,.92));overflow:auto}
.ca-card[hidden]{display:none}
@keyframes ca-rise{from{opacity:0;transform:translate(var(--tx,0),14px) scale(.98)}to{opacity:1}}
@keyframes ca-pop{0%{opacity:0;transform:scale(.2) rotate(-25deg)}70%{transform:scale(1.18) rotate(4deg)}100%{opacity:1;transform:none}}
.ca-card{animation:ca-fade .35s ease-out}@keyframes ca-fade{from{opacity:0}}
.ca-panel{animation:ca-rise .45s cubic-bezier(.2,.9,.3,1.2)}
.ca-panel{width:min(500px,100%);background:linear-gradient(rgba(34,52,74,.94),rgba(22,34,47,.95));border:2px solid rgba(246,241,231,.12);border-radius:30px;padding:30px 28px 24px;text-align:center;box-shadow:0 24px 60px rgba(8,14,22,.5),inset 0 1px 0 rgba(246,241,231,.12);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.ca-panel h1{font:600 clamp(36px,6.5vw,52px)/1.08 ${FONT};margin:0 0 8px}
.ca-panel p{margin:6px 0 16px;opacity:.92}
#ca-stars{display:flex;justify-content:center;gap:10px;margin:0 0 10px}#ca-stars:empty{display:none}
#ca-stars svg{width:52px;height:52px;animation:ca-pop .5s cubic-bezier(.2,.9,.3,1.3) both;filter:drop-shadow(0 4px 10px rgba(255,224,138,.25))}
#ca-stars svg:nth-child(2){animation-delay:.18s;transform-origin:center;margin-top:-8px}#ca-stars svg:nth-child(3){animation-delay:.36s}
.ca-btns{display:grid;gap:14px}
.ca-btns button{font:600 18px ${FONT};min-height:54px;border-radius:999px;border:0;cursor:pointer;padding:0 18px;transition:transform .15s,filter .15s,background .15s}
.ca-btns button:hover{transform:translateY(-2px);filter:brightness(1.06)}.ca-btns button:active{transform:translateY(1px) scale(.99)}.ca-btns button:disabled{opacity:.6;cursor:progress}
.ca-pri{box-shadow:0 6px 0 #c9a94e,0 14px 24px rgba(8,14,22,.35)}
.ca-card button:focus-visible,.ca-card a:focus-visible,.ca-tools button:focus-visible{outline:3px solid var(--butter);outline-offset:3px}
.ca-pri{background:var(--butter);color:#2a2413}.ca-sec{background:rgba(246,241,231,.08);color:var(--ink);border:2px solid rgba(246,241,231,.22)!important}
.ca-note{font-size:14.5px;opacity:.78;margin:14px 0 0}
.ca-panel a{color:var(--mint);font-weight:600}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STAR = on => `<svg viewBox="0 0 24 24"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.1 6.3 20.2l1.2-6.4L2.8 9.3l6.4-.8z" fill="${on ? PAL.butter : 'none'}" stroke="${on ? PAL.butter : 'rgba(246,241,231,.35)'}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

export function runGame(cfg) {
  const minPlayers = cfg.minPlayers || 1;
  const numPoses = Math.max(cfg.numPoses || 1, minPlayers);
  const allowMouse = cfg.mouse !== false;

  // ---------- DOM ----------
  const font = document.createElement('link'); font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600&display=swap';
  const style = document.createElement('style'); style.textContent = CSS;
  document.head.append(font, style);
  document.body.insertAdjacentHTML('beforeend', `
    <video id="ca-vid" playsinline muted autoplay></video><div id="ca-shade"></div><canvas id="ca-cv"></canvas>
    <div class="ca-hud"><div class="grp" id="ca-hud"></div>
      <div class="ca-tools"><button id="ca-menu-btn" title="Esc">Menu</button><button id="ca-snd-btn" title="M">Sound on</button><button id="ca-fs-btn" title="F">Full screen</button></div></div>
    <div id="ca-status"></div>
    <div class="ca-card" id="ca-card"><div class="ca-panel">
      <h1>${esc(cfg.title)}</h1><div id="ca-stars"></div><p id="ca-text"></p>
      <div class="ca-btns"><button class="ca-pri" id="ca-cam">Play with camera</button>
      ${allowMouse ? '<button class="ca-sec" id="ca-mouse">Play with mouse</button>' : ''}</div>
      <p class="ca-note" id="ca-note"></p>
      <p class="ca-note"><a href="../../">All games</a></p>
    </div></div>`);
  const $ = id => document.getElementById(id);
  const cv = $('ca-cv'), g = cv.getContext('2d'), video = $('ca-vid');
  const defaultNote = 'Sit or stand about an arm and a half from the screen so the camera sees your head, shoulders and raised hands. Video never leaves this computer.';
  const introText = cfg.how || cfg.tagline || '';
  $('ca-text').textContent = introText; $('ca-note').textContent = cfg.note || defaultNote;
  const showFps = /[?&]fps/.test(location.search); let fpsEl = null;
  if (showFps) { fpsEl = document.createElement('div'); fpsEl.id = 'ca-fps'; document.body.append(fpsEl); }

  let DPR = 1, phase = 'menu', cd = 0, last = performance.now(), lostFor = 0, hudKey = '';
  let lm = null, stream = null, lastVT = -1, tracks = [], nextId = 1, ac = null, master = null, muted = false;
  let detEma = 0, frameNo = 0, fpsEma = 60, layers = {}, shakeAmt = 0, shadeKey = '', camWanted = false, camShown = false, qual = 1, slow = 0; const trails = new Map(), sprites = {};
  let best = 0; try { best = +localStorage.getItem('arcade-best-' + cfg.id) || 0; muted = localStorage.getItem('arcade-muted') === '1'; } catch (e) {}
  const fx = { parts: [], texts: [], rings: [] };

  // ---------- sound: soft, bell-like, routed through one quiet master ----------
  function note(freq, dur = 0.45, vol = 0.1, type = 'sine', when = 0) {
    if (!ac) return; const t = ac.currentTime + when, v = ac.createGain();
    v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.015); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    v.connect(master);
    for (const [mul, type2, amp] of [[1, type, 1], [2, 'triangle', 0.22]]) {
      const o = ac.createOscillator(), og = ac.createGain(); o.type = type2; o.frequency.value = freq * mul; og.gain.value = amp; o.connect(og).connect(v); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  const sfx = {
    note, tone(i, dur = 0.4, vol = 0.1, when = 0) { note(PENTA[clamp(Math.round(i), 0, PENTA.length - 1)], dur, vol, 'sine', when); },
    pop() { sfx.tone(4 + Math.floor(Math.random() * 4), 0.22, 0.09); },
    good() { sfx.tone(4, 0.35, 0.09); sfx.tone(7, 0.5, 0.09, 0.11); },
    great() { sfx.tone(4, 0.3, 0.08); sfx.tone(6, 0.3, 0.08, 0.1); sfx.tone(9, 0.7, 0.09, 0.2); },
    bad() { note(196, 0.32, 0.07, 'sine'); note(174.6, 0.4, 0.06, 'sine', 0.12); },
    tick() { note(660, 0.09, 0.045); },
    hit() { note(PENTA[5 + Math.floor(Math.random() * 3)], 0.18, 0.16, 'triangle'); },
    fanfare() { [4, 5, 7, 9].forEach((d, i) => sfx.tone(d, i === 3 ? 0.8 : 0.22, 0.12, i * 0.11)); },
    whoosh() {
      if (!ac) return; const n = ac.createBufferSource(), b = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const f = ac.createBiquadFilter(), v = ac.createGain(), t = ac.currentTime; n.buffer = b; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.25);
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(0.09, t + 0.08); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); n.connect(f).connect(v).connect(master); n.start(t);
    },
    beep(f1, f2, dur, type = 'sine', vol = 0.16) {
      if (!ac) return; const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime;
      o.type = type === 'square' || type === 'sawtooth' ? 'triangle' : type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(f2, 1), t + dur);
      v.gain.setValueAtTime(vol * 0.5, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(v).connect(master); o.start(t); o.stop(t + dur);
    },
  };

  // ---------- music: small hand-written tunes played by soft plucked voices ----------
  // Each tune is 8 bars of eighth notes (MIDI numbers, 0 = rest) over one chord per bar. All tunes are transposed
  // into C so the reward tones of the games (C pentatonic) always fit the music.
  const SONGS = {
    skip: { bpm: 104, swing: 0.16, tr: 0, perc: true,
      chords: [[48, 4], [45, 3], [41, 4], [43, 4], [48, 4], [45, 3], [41, 4], [48, 4]],
      mel: [[64, 67, 0, 64, 60, 0, 62, 64], [69, 0, 67, 64, 0, 0, 60, 62], [65, 69, 0, 65, 60, 0, 65, 69], [67, 0, 71, 67, 0, 0, 62, 0],
        [64, 67, 0, 64, 60, 0, 62, 64], [69, 0, 72, 69, 0, 0, 67, 64], [65, 0, 64, 62, 0, 60, 62, 64], [60, 0, 64, 0, 60, 0, 0, 0]] },
    lullaby: { bpm: 92, swing: 0.1, tr: -7, perc: true,
      chords: [[43, 4], [40, 3], [48, 4], [50, 4], [43, 4], [40, 3], [48, 4], [43, 4]],
      mel: [[71, 0, 74, 0, 71, 67, 0, 0], [76, 0, 74, 71, 0, 0, 67, 0], [72, 0, 76, 0, 72, 67, 0, 0], [74, 0, 72, 69, 0, 0, 66, 0],
        [71, 0, 74, 0, 79, 0, 74, 0], [76, 0, 74, 71, 0, 67, 71, 0], [72, 71, 69, 0, 67, 0, 69, 0], [67, 0, 0, 0, 71, 0, 67, 0]] },
    hop: { bpm: 112, swing: 0.18, tr: -5, perc: true,
      chords: [[41, 4], [46, 4], [48, 4], [41, 4], [41, 4], [50, 3], [48, 4], [41, 4]],
      mel: [[65, 0, 69, 72, 0, 69, 65, 0], [70, 0, 74, 70, 0, 0, 67, 0], [67, 0, 72, 76, 0, 72, 67, 0], [69, 0, 65, 0, 0, 0, 60, 0],
        [65, 0, 69, 72, 0, 69, 65, 0], [74, 0, 69, 65, 0, 0, 62, 0], [70, 0, 69, 67, 0, 64, 67, 0], [65, 0, 0, 0, 65, 0, 0, 0]] },
    float: { bpm: 84, swing: 0, tr: -2, perc: false,
      chords: [[50, 4], [47, 3], [43, 4], [45, 4], [50, 4], [47, 3], [43, 4], [50, 4]],
      mel: [[66, 0, 0, 69, 0, 0, 74, 0], [71, 0, 0, 69, 0, 0, 66, 0], [67, 0, 0, 71, 0, 0, 74, 0], [73, 0, 0, 69, 0, 0, 64, 0],
        [66, 0, 69, 0, 74, 0, 78, 0], [76, 0, 74, 0, 71, 0, 0, 0], [67, 0, 71, 0, 69, 0, 66, 0], [62, 0, 0, 0, 0, 0, 0, 0]] },
  };
  SONGS.zoom = { bpm: 132, swing: 0.1, tr: 0, perc: true, drive: true,
    chords: [[48, 4], [41, 4], [45, 3], [43, 4], [48, 4], [41, 4], [43, 4], [48, 4]],
    mel: [[72, 0, 72, 76, 0, 72, 79, 0], [77, 0, 77, 81, 0, 77, 72, 0], [76, 0, 76, 72, 0, 69, 72, 0], [74, 0, 71, 74, 79, 0, 74, 0],
      [72, 0, 72, 76, 0, 72, 79, 0], [81, 0, 79, 77, 0, 76, 77, 0], [79, 0, 74, 71, 0, 74, 79, 0], [72, 0, 0, 72, 72, 0, 0, 0]] };
  SONGS.bounce = { bpm: 124, swing: 0.2, tr: 0, perc: true, drive: true,
    chords: [[48, 4], [43, 4], [45, 3], [41, 4], [48, 4], [43, 4], [45, 3], [43, 4]],
    mel: [[67, 0, 72, 0, 76, 72, 0, 67], [67, 0, 71, 0, 74, 71, 0, 67], [69, 0, 72, 0, 76, 72, 0, 69], [69, 0, 72, 0, 77, 0, 76, 74],
      [72, 0, 76, 0, 79, 76, 0, 72], [74, 0, 79, 0, 83, 79, 0, 74], [76, 0, 72, 0, 69, 0, 72, 0], [74, 0, 71, 0, 67, 0, 0, 0]] };
  const DEFAULT_SONG = { 'bubble-pop': 'skip', 'balloon-friends': 'skip', goalie: 'hop', 'statue-garden': 'hop', 'captains-wheel': 'lullaby',
    'bridge-builders': 'lullaby', 'star-weavers': 'float', 'sun-and-rain': 'float' };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const mus = { on: false, timer: null, gain: null, step: 0, next: 0, song: null, noise: null };
  function voice(freq, t, dur, vol, type = 'sine', bright = 0.25) {
    const v = ac.createGain(); v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + dur); v.connect(mus.gain);
    const o = ac.createOscillator(); o.type = type; o.frequency.value = freq; o.connect(v); o.start(t); o.stop(t + dur + 0.03);
    if (bright) { const o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'triangle'; o2.frequency.value = freq * 2; g2.gain.value = bright; o2.connect(g2).connect(v); o2.start(t); o2.stop(t + dur + 0.03); }
  }
  function shake(t, vol) {
    if (!mus.noise) { mus.noise = ac.createBuffer(1, ac.sampleRate * 0.1, ac.sampleRate); const d = mus.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const n = ac.createBufferSource(), hp = ac.createBiquadFilter(), v = ac.createGain(); n.buffer = mus.noise; hp.type = 'highpass'; hp.frequency.value = 6000;
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.045); n.connect(hp).connect(v).connect(mus.gain); n.start(t); n.stop(t + 0.06);
  }
  function scheduleStep(step, t) {
    const s = mus.song, sd = 30 / s.bpm, i = step % 8, bar = Math.floor(step / 8) % 8, pass = Math.floor(step / 64) % 3;
    const tt = t + (i % 2 ? s.swing * sd : 0), [root, third] = s.chords[bar]; let b = root + s.tr; while (b < 43) b += 12;
    // Bass: root on beat one, fifth on beat three, a little pick-up before the next bar.
    if (i === 0) voice(mtof(b), tt, 0.5, 0.11, 'sine', 0.35); else if (i === 4) voice(mtof(b + 7), tt, 0.35, 0.08, 'sine', 0.35); else if (i === 7 && s.swing) voice(mtof(b), tt, 0.16, 0.05, 'sine', 0.35);
    const ch = [0, third, 7].map(k => root + s.tr + 12 + k);
    if (s.swing) { if (i === 2 || i === 6) for (const n of ch) voice(mtof(n), tt, 0.16, 0.022, 'triangle', 0); } // light off-beat chords
    else if (i % 2 === 0) voice(mtof(ch[[0, 1, 2, 1][i / 2]] + 12), tt, 0.9, 0.03, 'sine', 0.1); // slow arpeggio for the dreamy tune
    const m = s.mel[bar][i];
    if (m) { voice(mtof(m + s.tr), tt, 0.42, pass === 2 ? 0.05 : 0.085, 'sine', 0.3); if (pass === 2) voice(mtof(m + s.tr + 12), tt, 0.3, 0.04, 'sine', 0.15); else if (pass === 1 && i === 0) voice(mtof(m + s.tr - (third === 4 ? 8 : 9)), tt, 0.4, 0.035, 'sine', 0.2); }
    if (s.drive) { // driving beat for the active games: kick on the beat, clap-like shake on two and four
      if (i % 4 === 0) { const o = ac.createOscillator(), v = ac.createGain(); o.frequency.setValueAtTime(130, tt); o.frequency.exponentialRampToValueAtTime(45, tt + 0.11); v.gain.setValueAtTime(0.16, tt); v.gain.exponentialRampToValueAtTime(0.0001, tt + 0.14); o.connect(v).connect(mus.gain); o.start(tt); o.stop(tt + 0.16); }
      shake(tt, i === 2 || i === 6 ? 0.05 : i % 2 ? 0.022 : 0.012);
    } else if (s.perc && pass > 0) { shake(tt, i % 2 ? 0.02 : 0.011); if (i === 2 || i === 6) voice(520, tt, 0.05, 0.03, 'sine', 0); }
  }
  const music = {
    start(name) {
      if (!ac || mus.on) return; const key = name || cfg.music || DEFAULT_SONG[cfg.id] || 'skip'; if (!SONGS[key]) return;
      if (!mus.gain) { mus.gain = ac.createGain(); mus.gain.gain.value = 0; mus.gain.connect(master); }
      mus.song = SONGS[key]; mus.step = 0; mus.next = ac.currentTime + 0.1; mus.on = true;
      mus.gain.gain.cancelScheduledValues(ac.currentTime); mus.gain.gain.setTargetAtTime(mus.song.drive ? 0.85 : 0.6, ac.currentTime, 0.25);
      mus.timer = setInterval(() => { while (mus.on && mus.next < ac.currentTime + 0.2) { scheduleStep(mus.step++, mus.next); mus.next += 30 / mus.song.bpm; } }, 50);
    },
    stop(fade = 1.2) { if (!mus.on) return; mus.on = false; clearInterval(mus.timer); mus.gain.gain.cancelScheduledValues(ac.currentTime); mus.gain.gain.setTargetAtTime(0, ac.currentTime, Math.max(fade, 0.05) / 3); },
    get playing() { return mus.on; },
  };
  function audioOn() {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = muted ? 0 : 0.8;
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800; master.connect(lp).connect(ac.destination);
        api.audio = ac; api.out = master;
      } ac.resume();
    } catch (e) { ac = null; }
  }
  function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.8; $('ca-snd-btn').textContent = m ? 'Sound off' : 'Sound on'; try { localStorage.setItem('arcade-muted', m ? '1' : '0'); } catch (e) {} }

  const api = {
    W: 0, H: 0, g, canvas: cv, video, mode: 'mouse', players: [], pointer: null, best, audio: null, out: null, sfx, music, time: 0,
    get phase() { return phase; },
    get muted() { return muted; },
    get unit() { return api.players.length ? api.players.reduce((s, p) => s + p.sw, 0) / api.players.length : Math.min(api.W, api.H) * 0.16; },
    status(t) { const el = $('ca-status'); if (el.textContent !== t) el.textContent = t; },
    hud(obj) {
      const key = JSON.stringify(obj); if (key === hudKey) return; hudKey = key;
      $('ca-hud').innerHTML = Object.entries(obj).map(([k, v]) => `<span><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join('');
    },
    hands() {
      if (api.mode === 'mouse') return api.pointer ? [{ x: api.pointer.x, y: api.pointer.y, r: Math.min(api.W, api.H) * 0.06, side: 'mouse', player: 0, color: PLAYER_COLORS[0] }] : [];
      return api.players.flatMap((p, i) => p.hands.map(h => ({ ...h, player: i, color: p.color })));
    },
    // Draws once into an offscreen canvas and reuses it until the window size changes. Use for static backgrounds.
    layer(key, fn) {
      let c = layers[key];
      if (!c || c._w !== api.W || c._h !== api.H || c._d !== DPR) {
        c = document.createElement('canvas'); c.width = Math.ceil(api.W * DPR); c.height = Math.ceil(api.H * DPR); const cg = c.getContext('2d'); cg.scale(DPR, DPR);
        fn(cg, api.W, api.H); c._w = api.W; c._h = api.H; c._d = DPR; layers[key] = c;
      }
      g.drawImage(c, 0, 0, api.W, api.H);
    },
    // Shows the mirrored webcam behind the canvas. The browser composites the video itself (no per-frame copy
    // into the canvas); a shade layer on top gives the dusk tint with a soft vignette.
    drawCamera(dim = 0.5, tint = '22,34,47') {
      if (api.mode !== 'camera' || sim.on || video.readyState < 2) return false;
      const key = dim + tint; if (key !== shadeKey) { shadeKey = key; $('ca-shade').style.background = `radial-gradient(ellipse at 50% 46%, rgba(${tint},${Math.max(0, dim - 0.12)}) 0%, rgba(${tint},${Math.min(0.96, dim + 0.05)}) 55%, rgba(${tint},${Math.min(0.98, dim + 0.3)}) 100%)`; }
      camWanted = true; return true;
    },
    // Hand marker: a small glow with a slowly turning sparkle and a short comet trail.
    drawHand(h, color = h.color || PAL.mint, scale = 1) {
      const r = h.r * scale, key = (h.pid ?? h.player ?? 0) + h.side; let tr = trails.get(key); if (!tr) trails.set(key, tr = []);
      if (!tr.length || tr[tr.length - 1].t !== api.time) tr.push({ x: h.x, y: h.y, t: api.time });
      while (tr.length && api.time - tr[0].t > 240) tr.shift();
      g.save(); g.fillStyle = color;
      for (let i = 0; i < tr.length - 1; i++) { const k = (i + 1) / tr.length; g.globalAlpha = 0.16 * k; g.beginPath(); g.arc(tr[i].x, tr[i].y, r * 0.55 * k, 0, 7); g.fill(); }
      g.globalAlpha = 1; g.drawImage(glow(color), h.x - r * 1.5, h.y - r * 1.5, r * 3, r * 3);
      const a = api.time / 900 + (h.side === 'left' ? 0 : 0.8), R = r * 0.5; g.translate(h.x, h.y); g.rotate(a); g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath();
      for (let i = 0; i < 8; i++) { const q = i * Math.PI / 4, d = i % 2 ? R * 0.34 : R; g.lineTo(Math.cos(q) * d, Math.sin(q) * d); } g.closePath(); g.fill(); g.restore();
    },
    // Body marker: faint noodle arms and legs, sparkle hands, and a pair of ears that tilt with the head
    // (cat ears for the left player, bunny ears for the right). The player's own picture does the rest.
    drawBuddy(p, color = p.color || PAL.mint, { hands = true } = {}) {
      const P = p.joints, sw = p.sw; g.save(); g.lineCap = 'round'; g.strokeStyle = color; g.fillStyle = color; g.globalAlpha = 0.3; g.lineWidth = Math.max(3, sw * 0.055);
      for (const [a, b, c] of [[11, 13, 15], [12, 14, 16], [23, 25, 27], [24, 26, 28]]) {
        if (P[a].v < 0.4 || P[b].v < 0.4) continue; g.beginPath(); g.moveTo(P[a].x, P[a].y);
        if (P[c].v > 0.4) g.quadraticCurveTo(P[b].x, P[b].y, P[c].x, P[c].y); else g.lineTo(P[b].x, P[b].y); g.stroke();
      }
      for (const i of [11, 12]) if (P[i].v > 0.4) { g.beginPath(); g.arc(P[i].x, P[i].y, sw * 0.06, 0, 7); g.fill(); }
      if (p.head.v > 0.4) {
        const hr = p.head.r, tilt = P[7].v > 0.3 && P[8].v > 0.3 ? clamp(Math.atan2(P[8].y - P[7].y, P[8].x - P[7].x), -0.6, 0.6) : 0, wig = Math.sin(api.time / 500 + p.id) * 0.05;
        g.translate(p.head.x, p.head.y); g.rotate(tilt);
        if (!(stream && !sim.on && video.readyState >= 2)) { // no camera picture: give the buddy a simple face
          g.globalAlpha = 0.16; g.beginPath(); g.arc(0, 0, hr, 0, 7); g.fill(); g.globalAlpha = 0.8; g.fillStyle = PAL.ink;
          for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * hr * 0.32, -hr * 0.08, hr * 0.08, 0, 7); g.fill(); }
          g.strokeStyle = PAL.ink; g.lineWidth = Math.max(2, hr * 0.07); g.beginPath(); g.arc(0, hr * 0.12, hr * 0.3, 0.25, Math.PI - 0.25); g.stroke(); g.fillStyle = color;
        }
        g.globalAlpha = 0.8;
        for (const sx of [-1, 1]) {
          g.save(); g.translate(sx * hr * 0.55, -hr * 0.95); g.rotate(sx * (0.28 + wig));
          if (p.index % 2 === 0) { g.beginPath(); g.moveTo(-hr * 0.3, hr * 0.12); g.quadraticCurveTo(0, -hr * 0.75, hr * 0.3, hr * 0.12); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.moveTo(-hr * 0.14, hr * 0.06); g.quadraticCurveTo(0, -hr * 0.4, hr * 0.14, hr * 0.06); g.closePath(); g.fill(); }
          else { g.beginPath(); g.ellipse(0, -hr * 0.35, hr * 0.17, hr * 0.55, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.ellipse(0, -hr * 0.3, hr * 0.07, hr * 0.36, 0, 0, 7); g.fill(); }
          g.restore(); g.fillStyle = color;
        }
      }
      g.restore(); if (hands) for (const h of p.hands) api.drawHand(h, color);
    },
    drawSkeleton(p, color) { api.drawBuddy(p, color || p.color); },
    fx: {
      burst(x, y, color = PAL.butter, n = 10, size = 5) { for (let i = 0; i < n && fx.parts.length < 160; i++) { const t = rand(0, Math.PI * 2), s = rand(40, 150); fx.parts.push({ x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s - 30, life: rand(0.6, 1.1), max: 1.1, col: color, r: rand(size * 0.5, size) }); } },
      text(x, y, str, color = PAL.ink, size = 34) { if (fx.texts.length < 12) fx.texts.push({ x, y, str: String(str), col: color, size, life: 1.1 }); },
      confetti(x, y, n = 24) { const cols = [PAL.butter, PAL.rose, PAL.mint, PAL.sky, PAL.lilac, PAL.peach]; for (let i = 0; i < n && fx.parts.length < 220; i++) { const t = rand(-Math.PI, 0), sp = rand(180, 520); fx.parts.push({ x, y, vx: Math.cos(t) * sp, vy: Math.sin(t) * sp, life: rand(0.9, 1.6), col: cols[i % cols.length], r: rand(4, 7), heavy: true }); } },
      shake(amount = 8) { shakeAmt = Math.min(Math.max(shakeAmt, amount), 16); },
      ring(x, y, color = PAL.ink, r = 40) { if (fx.rings.length < 20) fx.rings.push({ x, y, col: color, r, life: 0.6 }); },
    },
    end(score, text, stars) {
      if (phase !== 'play') return; phase = 'over';
      if (typeof score === 'number' && score > best) { best = score; api.best = best; try { localStorage.setItem('arcade-best-' + cfg.id, best); } catch (e) {} }
      api.status(''); music.stop(2);
      setTimeout(() => {
        if (phase !== 'over') return; $('ca-text').textContent = `${text || ''} Best so far: ${best}.`.trim();
        $('ca-stars').innerHTML = stars ? [1, 2, 3].map(i => STAR(i <= stars)).join('') : '';
        if (api.mode === 'camera') $('ca-cam').textContent = 'Play again with camera'; else if (allowMouse) $('ca-mouse').textContent = 'Play again with mouse'; $('ca-card').hidden = false; $('ca-cam').focus(); if (stars) sfx.great();
      }, 900);
    },
  };

  function glow(color) {
    let c = sprites[color]; if (c) return c; c = sprites[color] = document.createElement('canvas'); c.width = c.height = 128; const q = c.getContext('2d'), gr = q.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, color + 'dd'); gr.addColorStop(0.35, color + '77'); gr.addColorStop(0.7, color + '22'); gr.addColorStop(1, color + '00'); q.fillStyle = gr; q.fillRect(0, 0, 128, 128); return c;
  }
  function resize() {
    api.W = innerWidth; api.H = innerHeight;
    // Cap the backing store at about 2.6 megapixels so large or high-density screens stay smooth.
    DPR = clamp(Math.min(devicePixelRatio || 1, Math.sqrt(2.6e6 / Math.max(api.W * api.H, 1))) * qual, 0.6, 2);
    cv.width = Math.round(api.W * DPR); cv.height = Math.round(api.H * DPR);
  }
  addEventListener('resize', resize); resize();

  // ---------- camera and pose ----------
  function vmap() { const vw = video.videoWidth || 640, vh = video.videoHeight || 360, s = Math.max(api.W / vw, api.H / vh), w = vw * s, h = vh * s; return { dx: (api.W - w) / 2, dy: (api.H - h) / 2, w, h }; }
  async function loadModel() {
    const m = await import(BASE + '/vision_bundle.mjs');
    const fs = await m.FilesetResolver.forVisionTasks(BASE + '/wasm');
    const o = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numPoses, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { return await m.PoseLandmarker.createFromOptions(fs, o('GPU')); } catch (e) { return await m.PoseLandmarker.createFromOptions(fs, o('CPU')); }
  }
  // Start fetching the pose model while the menu is showing, so Play starts quickly.
  let modelPromise = loadModel().catch(() => null);
  async function initCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API');
    api.status('Starting camera…');
    // The pose model works on a small image, so a modest camera resolution saves time on every frame.
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
    video.srcObject = stream; await video.play();
    api.status('Loading pose model…');
    lm = await modelPromise; if (!lm) { modelPromise = loadModel(); lm = await modelPromise; }
    api.status('');
  }
  function stopCamera() { try { stream?.getTracks().forEach(t => t.stop()); } catch (e) {} stream = null; tracks = []; api.players = []; }
  const mkFilt = () => Array.from({ length: 33 }, () => [new OneEuro(), new OneEuro()]);
  function build(t, now) {
    // Predict a little ahead from each joint's smoothed velocity, so hands stay responsive between camera frames.
    const lead = clamp(now - t.seen, 0, 50) / 1000 * 0.7, cap = t.sw0 * 0.25;
    const P = t.base.map((p, i) => ({ x: p.x + clamp(t.f[i][0].dx * lead, -cap, cap), y: p.y + clamp(t.f[i][1].dx * lead, -cap, cap), v: p.v }));
    const sw = Math.max(dist(P[11], P[12]), 30);
    const hand = (ids, side) => { if (P[ids[0]].v < 0.5) return null; let x = 0, y = 0; for (const i of ids) { x += P[i].x; y += P[i].y; } return { x: x / ids.length, y: y / ids.length, r: sw * 0.32, side, v: P[ids[0]].v, pid: t.id }; };
    return { id: t.id, joints: P, sw, cx: (P[11].x + P[12].x) / 2, cy: (P[11].y + P[12].y) / 2,
      head: { x: P[0].x, y: P[0].y, r: sw * 0.45, v: P[0].v },
      hands: [hand([15, 17, 19, 21], 'left'), hand([16, 18, 20, 22], 'right')].filter(Boolean) };
  }
  function detect(now) {
    if (!lm || !stream || video.readyState < 2 || video.currentTime === lastVT) return;
    lastVT = video.currentTime;
    // If inference is slow on this machine, analyse every second camera frame and let prediction fill the gaps.
    if (detEma > 42 && (frameNo++ & 1)) return;
    const t0 = performance.now(); let r; try { r = lm.detectForVideo(video, now); } catch (e) { return; }
    detEma += (performance.now() - t0 - detEma) * 0.1;
    const m = vmap();
    ingest((r.landmarks || []).map(L => L.map(p => ({ x: m.dx + (1 - p.x) * m.w, y: m.dy + p.y * m.h, v: p.visibility ?? 1 }))), now);
  }
  // Assigns detected bodies to player slots, smooths them, and measures whole-body motion (jump, duck, energy).
  function ingest(list, now) {
    const used = new Set();
    for (const d of list) {
      if (d[11].v < 0.5 && d[12].v < 0.5) continue;
      const cx = (d[11].x + d[12].x) / 2; let bt = null, bd = api.W * 0.3;
      for (const t of tracks) { if (used.has(t)) continue; const dd = Math.abs(t.rawcx - cx); if (dd < bd) { bd = dd; bt = t; } }
      if (!bt) { if (tracks.length >= numPoses) continue; bt = { id: nextId++, f: mkFilt(), base: null, vy: 0, energy: 0, armed: true, jump: false, mt: now }; tracks.push(bt); }
      used.add(bt); bt.rawcx = cx; bt.seen = now;
      const prev = bt.base;
      bt.base = d.map((p, i) => ({ x: bt.f[i][0].f(p.x, now), y: bt.f[i][1].f(p.y, now), v: p.v }));
      const sw = bt.sw0 = Math.max(dist(bt.base[11], bt.base[12]), 30), cy = (bt.base[11].y + bt.base[12].y) / 2, dt = clamp((now - bt.mt) / 1000, 0.005, 0.2); bt.mt = now;
      if (!prev) { bt.by = cy; bt.pcy = cy; }
      bt.vy += ((bt.pcy - cy) / dt / sw - bt.vy) * 0.5; bt.pcy = cy;            // upward speed in shoulder widths per second
      bt.lift = (bt.by - cy) / sw;                                              // height above the resting shoulder line
      bt.by += (cy - bt.by) * Math.min(1, dt / (Math.abs(bt.lift) < 0.15 ? 0.8 : 4)); // resting line follows slowly
      if (bt.armed && bt.lift > 0.2 && bt.vy > 0.6) { bt.jump = true; bt.armed = false; } else if (bt.lift < 0.08) bt.armed = true;
      let e = 0, n = 0; if (prev) for (const i of [0, 13, 14, 15, 16]) if (bt.base[i].v > 0.4 && prev[i].v > 0.4) { e += dist(bt.base[i], prev[i]) / dt / sw; n++; }
      bt.energy += ((n ? e / n : 0) - bt.energy) * Math.min(1, dt / 0.4);
    }
    tracks = tracks.filter(t => now - t.seen < 500);
  }
  // Practice mode (?sim in the address): a stand-in body driven by the mouse and keys, for trying games without a camera.
  const SIM = /[?&]sim/.test(location.search); const sim = { on: false, two: false, jumpAt: -1e9, duck: false, dx: 0, last: 0, keys: {} };
  function simBody(cx, hand, now) {
    const sw = api.H * 0.15, tj = (now - sim.jumpAt) / 450, hop = tj >= 0 && tj <= 1 ? 4 * tj * (1 - tj) * sw * 0.7 : 0;
    const sy = api.H * 0.46 - hop + (sim.duck ? sw * 0.8 : 0), d = Array.from({ length: 33 }, () => ({ x: cx, y: sy, v: 0 }));
    const set = (i, x, y) => { d[i] = { x, y, v: 1 }; }, rw = hand || { x: cx + sw * 1.2, y: sy + sw * 0.9 }, lw = { x: 2 * cx - rw.x, y: rw.y };
    set(0, cx, sy - sw * 0.75); set(11, cx - sw / 2, sy); set(12, cx + sw / 2, sy); set(23, cx - sw * 0.35, sy + sw * 1.5); set(24, cx + sw * 0.35, sy + sw * 1.5);
    set(13, (cx - sw / 2 + lw.x) / 2, (sy + lw.y) / 2 + sw * 0.15); set(14, (cx + sw / 2 + rw.x) / 2, (sy + rw.y) / 2 + sw * 0.15);
    for (const i of [15, 17, 19, 21]) set(i, lw.x, lw.y); for (const i of [16, 18, 20, 22]) set(i, rw.x, rw.y); return d;
  }
  function simStep(now, dt) {
    sim.dx = clamp(sim.dx + ((sim.keys.d ? 1 : 0) - (sim.keys.a ? 1 : 0)) * api.W * 0.6 * dt, -api.W * 0.3, api.W * 0.3);
    if (now - sim.last < 30) return; sim.last = now;
    const c = api.W * (sim.two ? 0.32 : 0.5) + sim.dx, list = [simBody(c, api.pointer, now)];
    if (sim.two) list.push(simBody(api.W * 0.68 + sim.dx, api.pointer ? { x: api.pointer.x + api.W * 0.36, y: api.pointer.y } : null, now));
    ingest(list, now);
  }
  function refreshPlayers(now) {
    api.players = tracks.filter(t => t.base).map(t => { const p = build(t, now); p.lift = t.lift || 0; p.vy = t.vy; p.jumped = t.jump; t.jump = false; p.ducking = (t.lift || 0) < -0.4; p.energy = t.energy; p.lean = (p.head.x - p.cx) / p.sw; return p; }).sort((a, b) => a.cx - b.cx);
    api.players.forEach((p, i) => { p.index = i; p.color = PLAYER_COLORS[i % PLAYER_COLORS.length]; });
  }

  // ---------- gentle effects, drawn above the game ----------
  function stepFx(dt) {
    for (const p of fx.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 1.5 * dt; p.vy = p.vy * (1 - 1.5 * dt) + (p.heavy ? 700 : 60) * dt; p.life -= dt; }
    for (const t of fx.texts) { t.y -= 34 * dt; t.life -= dt; } for (const r of fx.rings) r.life -= dt;
    fx.parts = fx.parts.filter(p => p.life > 0); fx.texts = fx.texts.filter(t => t.life > 0); fx.rings = fx.rings.filter(r => r.life > 0);
  }
  function drawFx() {
    g.save();
    for (const r of fx.rings) { const k = 1 - r.life / 0.6; g.globalAlpha = (1 - k) * 0.7; g.strokeStyle = r.col; g.lineWidth = 4 * (1 - k) + 1; g.beginPath(); g.arc(r.x, r.y, r.r * (0.5 + ease.out(k)), 0, 7); g.stroke(); }
    for (const p of fx.parts) { g.globalAlpha = clamp(p.life / 0.5, 0, 1) * 0.9; g.fillStyle = p.col; if (p.heavy) { g.save(); g.translate(p.x, p.y); g.rotate(p.life * 9); g.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1); g.restore(); } else { g.beginPath(); g.arc(p.x, p.y, p.r * (0.5 + 0.5 * clamp(p.life / 0.5, 0, 1)), 0, 7); g.fill(); } }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const t of fx.texts) { g.globalAlpha = clamp(t.life / 0.4, 0, 1); g.font = `600 ${Math.round(t.size * (0.6 + 0.4 * ease.back((1.1 - t.life) / 0.2)))}px ${FONT}`; g.lineWidth = 5; g.strokeStyle = 'rgba(16,24,34,.55)'; g.strokeText(t.str, t.x, t.y); g.fillStyle = t.col; g.fillText(t.str, t.x, t.y); }
    g.restore();
  }

  // ---------- flow ----------
  function begin(mode) {
    api.mode = mode; if (mode === 'mouse') stopCamera();
    music.stop(0.2); phase = 'count'; cd = 3.2; lostFor = 0; hudKey = ''; fx.parts = []; fx.texts = []; fx.rings = []; $('ca-card').hidden = true; cfg.start(api);
  }
  function toMenu() { phase = 'menu'; music.stop(0.4); api.status(''); $('ca-text').textContent = introText; $('ca-stars').innerHTML = ''; $('ca-cam').textContent = SIM ? 'Practice with mouse and keys' : 'Play with camera'; if (allowMouse) $('ca-mouse').textContent = 'Play with mouse'; $('ca-card').hidden = false; $('ca-cam').focus(); }
  const waitMsg = minPlayers > 1 ? `Waiting for ${minPlayers} players. Stand side by side so the camera sees you both` : 'Move back a little until the camera sees your head, shoulders and hands';

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000, dt = Math.min(0.05, rawDt); last = now; api.time = now;
    if (api.mode === 'camera') { if (sim.on) simStep(now, dt); else detect(now); refreshPlayers(now); }
    g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, api.W, api.H); camWanted = false;
    if (showFps) { fpsEma += (1 / Math.max(rawDt, 1e-3) - fpsEma) * 0.05; fpsEl.textContent = `${fpsEma.toFixed(0)} fps · pose ${detEma.toFixed(0)} ms · ${cv.width}x${cv.height} · quality ${Math.round(qual * 100)}%`; }
    if (phase === 'menu') { // slow drifting lights behind the menu card
      const gr = g.createLinearGradient(0, 0, 0, api.H); gr.addColorStop(0, PAL.night); gr.addColorStop(1, PAL.dusk); g.fillStyle = gr; g.fillRect(0, 0, api.W, api.H);
      const cols = [PAL.mint, PAL.peach, PAL.lilac, PAL.butter, PAL.sky, PAL.rose], m = Math.min(api.W, api.H); g.globalAlpha = 0.3;
      for (let i = 0; i < 6; i++) { const a = now / (9000 + i * 1700) + i * 1.9, R = m * (0.22 + 0.05 * (i % 3)); g.drawImage(glow(cols[i]), api.W * (0.5 + 0.42 * Math.cos(a + i)) - R, api.H * (0.5 + 0.36 * Math.sin(a * 1.3)) - R, R * 2, R * 2); }
      g.globalAlpha = 1; if (camShown) { camShown = false; video.classList.remove('on'); $('ca-shade').classList.remove('on'); } return; }
    const missing = api.mode === 'camera' && api.players.length < minPlayers;
    if (phase === 'count') {
      if (missing) api.status(waitMsg);
      else { api.status(''); const b = Math.ceil(cd); cd -= dt; if (Math.ceil(cd) !== b && cd > 0) sfx.tick(); if (cd <= 0) { phase = 'play'; sfx.tone(7, 0.5, 0.08); if (cfg.music !== false) music.start(); } }
    } else if (phase === 'play') {
      lostFor = missing ? lostFor + dt : 0;
      if (lostFor > 0.6) api.status(minPlayers > 1 ? 'I lost a player. Step back into view' : 'I lost you. Step back into view');
      else { if (!missing) api.status(''); cfg.update(api, dt, now); }
    }
    stepFx(dt);
    if (shakeAmt > 0.3) { g.translate(Math.sin(now / 17) * shakeAmt, Math.cos(now / 13) * shakeAmt * 0.7); shakeAmt *= Math.pow(0.004, dt); } else shakeAmt = 0;
    cfg.draw(api, g); drawFx(); g.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (camWanted !== camShown) { camShown = camWanted; video.classList.toggle('on', camShown); $('ca-shade').classList.toggle('on', camShown); }
    // If frames keep arriving late, render at a lower resolution. Sharpness drops a little; smoothness returns.
    if (phase === 'play') { slow = rawDt > 0.024 ? slow + 1 : Math.max(0, slow - 2); if (slow > 100 && qual > 0.55) { qual -= 0.2; slow = 0; resize(); } }
    if (phase === 'count' && !missing) {
      const n = Math.ceil(cd), k = cd - Math.floor(cd), s = Math.min(api.W, api.H) * 0.2 * (0.9 + 0.1 * ease.out(1 - k));
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(22,34,47,.6)'; g.beginPath(); g.arc(api.W / 2, api.H / 2, s * 0.8, 0, 7); g.fill();
      g.lineCap = 'round'; g.lineWidth = s * 0.06; g.strokeStyle = 'rgba(246,241,231,.14)'; g.beginPath(); g.arc(api.W / 2, api.H / 2, s * 0.8, 0, 7); g.stroke();
      g.strokeStyle = PAL.butter; g.beginPath(); g.arc(api.W / 2, api.H / 2, s * 0.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(1 - cd / 3.2, 0, 1)); g.stroke();
      g.font = `600 ${s}px ${FONT}`; g.fillStyle = PAL.ink; g.fillText(n > 0 ? n : 'Go', api.W / 2, api.H / 2 + s * 0.04);
    }
  }

  // ---------- input ----------
  const pt = e => { api.pointer = { x: e.clientX, y: e.clientY, down: e.buttons > 0 || e.pointerType === 'touch' }; };
  cv.addEventListener('pointerdown', pt); cv.addEventListener('pointermove', pt);
  cv.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') pt(e); else api.pointer = null; });
  const fullscreen = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) {} };
  $('ca-fs-btn').addEventListener('click', fullscreen); $('ca-menu-btn').addEventListener('click', toMenu);
  $('ca-snd-btn').addEventListener('click', () => setMuted(!muted)); setMuted(muted);
  if (SIM) {
    $('ca-cam').textContent = 'Practice with mouse and keys'; $('ca-note').textContent = 'Practice mode: the mouse moves your hands, Space jumps, the down arrow ducks, A and D step sideways, 2 adds a second player.';
    addEventListener('keydown', e => { if (e.key === ' ') { if (performance.now() - sim.jumpAt > 450) sim.jumpAt = performance.now(); e.preventDefault(); } else if (e.key === 'ArrowDown') sim.duck = true; else if (e.key === '2') sim.two = !sim.two; else sim.keys[e.key.toLowerCase()] = true; });
    addEventListener('keyup', e => { if (e.key === 'ArrowDown') sim.duck = false; else sim.keys[e.key.toLowerCase()] = false; });
  }
  addEventListener('keydown', e => { if (e.key === 'Escape') toMenu(); else if (e.key === 'f' || e.key === 'F') fullscreen(); else if (e.key === 'm' || e.key === 'M') setMuted(!muted); });
  if (allowMouse) $('ca-mouse').addEventListener('click', () => { audioOn(); begin('mouse'); });
  $('ca-cam').addEventListener('click', async () => {
    audioOn(); $('ca-cam').disabled = true;
    try { if (SIM) sim.on = true; else if (!stream) await initCamera(); begin('camera'); }
    catch (e) { stopCamera(); api.status(''); $('ca-note').textContent = 'The camera could not start. Check that this site has camera permission in the browser, then try again.' + (allowMouse ? ' Mouse play works without a camera.' : ''); }
    finally { $('ca-cam').disabled = false; }
  });
  $('ca-cam').focus();
  requestAnimationFrame(frame);
  return api;
}

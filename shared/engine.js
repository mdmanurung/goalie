// Camera Arcade shared engine.
// Handles the webcam, on-device pose tracking (MediaPipe), smoothing, player slots,
// menu and game-over cards, countdown, HUD, sound, keyboard and mouse fallback.
// A game only supplies start / update / draw. See shared/README.md.

const BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export const J = { NOSE: 0, L_EAR: 7, R_EAR: 8, L_SHOULDER: 11, R_SHOULDER: 12, L_ELBOW: 13, R_ELBOW: 14,
  L_WRIST: 15, R_WRIST: 16, L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANKLE: 27, R_ANKLE: 28 };
export const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
export const rand = (a, b) => a + Math.random() * (b - a);
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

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
:root{color-scheme:dark;--night:#0b1a14;--ink:#f4f7f2;--lime:#c6ff3d;--coral:#ff6b5a;--card:rgba(9,20,15,.88)}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;height:100%;background:var(--night);color:var(--ink);font:600 16px/1.5 Nunito,system-ui,sans-serif;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none}
#ca-cv{position:fixed;inset:0;width:100vw;height:100vh;display:block}
#ca-vid{position:fixed;width:1px;height:1px;opacity:0;pointer-events:none}
.ca-hud{position:fixed;top:0;left:0;right:0;display:flex;gap:16px;align-items:center;justify-content:space-between;padding:10px max(16px,2vw);font-family:'Lilita One',Nunito,sans-serif;font-size:24px;pointer-events:none;text-shadow:0 2px 6px rgba(0,0,0,.7)}
.ca-hud .grp{display:flex;gap:20px;align-items:center;flex-wrap:wrap}
.ca-hud small{font:800 12px Nunito,sans-serif;opacity:.8;margin-right:6px}
.ca-tools{display:flex;gap:8px;pointer-events:auto}
.ca-tools button{min-height:36px;font:800 13px Nunito,sans-serif;padding:0 12px;border-radius:10px;background:rgba(9,20,15,.6);color:var(--ink);border:1.5px solid rgba(255,255,255,.25);cursor:pointer}
#ca-status{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:var(--card);padding:10px 18px;border-radius:999px;font-size:16px;max-width:92vw;text-align:center;pointer-events:none}
#ca-status:empty{display:none}
.ca-card{position:fixed;inset:0;display:grid;place-items:center;padding:16px;background:radial-gradient(ellipse at center,rgba(11,26,20,.5),rgba(11,26,20,.93));overflow:auto}
.ca-card[hidden]{display:none}
.ca-panel{width:min(500px,100%);background:var(--card);border:2px solid rgba(255,255,255,.14);border-radius:22px;padding:26px 24px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.ca-panel h1{font:400 clamp(38px,7vw,56px)/1.05 'Lilita One',Nunito,sans-serif;margin:0 0 6px}
.ca-panel p{margin:6px 0 16px;opacity:.9}
.ca-btns{display:grid;gap:10px}
.ca-btns button{font:800 17px Nunito,sans-serif;min-height:52px;border-radius:14px;border:0;cursor:pointer;padding:0 18px}
.ca-card button:focus-visible,.ca-card a:focus-visible,.ca-tools button:focus-visible{outline:3px solid var(--lime);outline-offset:3px}
.ca-pri{background:var(--lime);color:#13200a}.ca-sec{background:rgba(255,255,255,.1);color:var(--ink);border:2px solid rgba(255,255,255,.22)!important}
.ca-note{font-size:13.5px;opacity:.78;margin:14px 0 0}
.ca-panel a{color:var(--lime);font-weight:800}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function runGame(cfg) {
  const minPlayers = cfg.minPlayers || 1;
  const numPoses = Math.max(cfg.numPoses || 1, minPlayers);
  const allowMouse = cfg.mouse !== false;

  // ---------- DOM ----------
  const font = document.createElement('link'); font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito:wght@600;800&display=swap';
  const style = document.createElement('style'); style.textContent = CSS;
  document.head.append(font, style);
  document.body.insertAdjacentHTML('beforeend', `
    <canvas id="ca-cv"></canvas><video id="ca-vid" playsinline muted autoplay></video>
    <div class="ca-hud"><div class="grp" id="ca-hud"></div>
      <div class="ca-tools"><button id="ca-menu-btn" title="Esc">Menu</button><button id="ca-fs-btn" title="F">Full screen</button></div></div>
    <div id="ca-status"></div>
    <div class="ca-card" id="ca-card"><div class="ca-panel">
      <h1>${esc(cfg.title)}</h1><p id="ca-text"></p>
      <div class="ca-btns"><button class="ca-pri" id="ca-cam">Play with camera</button>
      ${allowMouse ? '<button class="ca-sec" id="ca-mouse">Play with mouse</button>' : ''}</div>
      <p class="ca-note" id="ca-note"></p>
      <p class="ca-note"><a href="../../">All games</a></p>
    </div></div>`);
  const $ = id => document.getElementById(id);
  const cv = $('ca-cv'), g = cv.getContext('2d'), video = $('ca-vid');
  const defaultNote = 'Laptop play: sit or stand about an arm and a half from the screen so the camera sees your head, shoulders and raised hands. Video never leaves this computer.';
  const introText = cfg.how || cfg.tagline || '';
  $('ca-text').textContent = introText; $('ca-note').textContent = cfg.note || defaultNote;

  let DPR = 1, phase = 'menu', cd = 0, last = performance.now(), lostFor = 0, hudKey = '';
  let lm = null, stream = null, lastVT = -1, tracks = [], nextId = 1, ac = null;
  let best = 0; try { best = +localStorage.getItem('arcade-best-' + cfg.id) || 0; } catch (e) {}

  const api = {
    W: 0, H: 0, g, canvas: cv, video, mode: 'mouse', players: [], pointer: null, best, audio: null,
    get phase() { return phase; },
    get unit() { return api.players.length ? api.players.reduce((s, p) => s + p.sw, 0) / api.players.length : Math.min(api.W, api.H) * 0.16; },
    status(t) { const el = $('ca-status'); if (el.textContent !== t) el.textContent = t; },
    hud(obj) {
      const key = JSON.stringify(obj); if (key === hudKey) return; hudKey = key;
      $('ca-hud').innerHTML = Object.entries(obj).map(([k, v]) => `<span><small>${esc(k)}</small><b>${esc(v)}</b></span>`).join('');
    },
    hands() {
      if (api.mode === 'mouse') return api.pointer ? [{ x: api.pointer.x, y: api.pointer.y, r: Math.min(api.W, api.H) * 0.06, side: 'mouse', player: 0 }] : [];
      return api.players.flatMap((p, i) => p.hands.map(h => ({ ...h, player: i })));
    },
    drawCamera(dim = 0.45, tint = '8,24,17') {
      if (api.mode !== 'camera' || video.readyState < 2) return false;
      const m = vmap(); g.save(); g.translate(api.W, 0); g.scale(-1, 1); g.drawImage(video, api.W - m.dx - m.w, m.dy, m.w, m.h); g.restore();
      if (dim > 0) { g.fillStyle = `rgba(${tint},${dim})`; g.fillRect(0, 0, api.W, api.H); } return true;
    },
    drawSkeleton(p, color = 'rgba(198,255,61,.8)') {
      const P = p.joints; g.save(); g.lineCap = 'round'; g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(4, p.sw * 0.1);
      for (const [a, b] of BONES) if (P[a].v > 0.4 && P[b].v > 0.4) { g.beginPath(); g.moveTo(P[a].x, P[a].y); g.lineTo(P[b].x, P[b].y); g.stroke(); }
      if (p.head.v > 0.4) { g.lineWidth = 3; g.beginPath(); g.arc(p.head.x, p.head.y, p.head.r, 0, 7); g.stroke(); }
      for (const h of p.hands) { g.beginPath(); g.arc(h.x, h.y, h.r * 0.7, 0, 7); g.fill(); } g.restore();
    },
    sfx: {
      beep(f1, f2, dur, type = 'sine', vol = 0.16) {
        if (!ac) return; const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime;
        o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(f2, 1), t + dur);
        v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur);
      },
      good() { api.sfx.beep(520, 1040, 0.16, 'square', 0.09); setTimeout(() => api.sfx.beep(780, 1560, 0.14, 'square', 0.07), 90); },
      bad() { api.sfx.beep(220, 90, 0.45, 'sawtooth', 0.1); },
      pop() { api.sfx.beep(700, 1400, 0.07, 'sine', 0.2); },
      tick() { api.sfx.beep(880, 880, 0.08, 'sine', 0.12); },
    },
    end(score, text) {
      if (phase !== 'play') return; phase = 'over';
      if (typeof score === 'number' && score > best) { best = score; api.best = best; try { localStorage.setItem('arcade-best-' + cfg.id, best); } catch (e) {} }
      api.status('');
      setTimeout(() => { if (phase !== 'over') return; $('ca-text').textContent = `${text || ''} Best so far: ${best}.`.trim(); $('ca-card').hidden = false; $('ca-cam').focus(); }, 800);
    },
  };

  function resize() { DPR = Math.min(devicePixelRatio || 1, 2); api.W = innerWidth; api.H = innerHeight; cv.width = api.W * DPR; cv.height = api.H * DPR; }
  addEventListener('resize', resize); resize();

  // ---------- camera and pose ----------
  function vmap() { const vw = video.videoWidth || 1280, vh = video.videoHeight || 720, s = Math.max(api.W / vw, api.H / vh), w = vw * s, h = vh * s; return { dx: (api.W - w) / 2, dy: (api.H - h) / 2, w, h }; }
  async function initCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API');
    api.status('Starting camera…');
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream; await video.play();
    api.status('Loading pose model…');
    const m = await import(BASE + '/vision_bundle.mjs');
    const fs = await m.FilesetResolver.forVisionTasks(BASE + '/wasm');
    const o = d => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numPoses, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    try { lm = await m.PoseLandmarker.createFromOptions(fs, o('GPU')); } catch (e) { lm = await m.PoseLandmarker.createFromOptions(fs, o('CPU')); }
    api.status('');
  }
  function stopCamera() { try { stream?.getTracks().forEach(t => t.stop()); } catch (e) {} stream = null; lm = null; tracks = []; api.players = []; }
  const mkFilt = () => Array.from({ length: 33 }, () => [new OneEuro(), new OneEuro()]);
  function build(t) {
    const P = t.joints, sw = Math.max(dist(P[11], P[12]), 30);
    const hand = (ids, side) => { if (P[ids[0]].v < 0.5) return null; let x = 0, y = 0; for (const i of ids) { x += P[i].x; y += P[i].y; } return { x: x / ids.length, y: y / ids.length, r: sw * 0.32, side, v: P[ids[0]].v }; };
    return { id: t.id, joints: P, sw, cx: (P[11].x + P[12].x) / 2, cy: (P[11].y + P[12].y) / 2,
      head: { x: P[0].x, y: P[0].y, r: sw * 0.45, v: P[0].v },
      hands: [hand([15, 17, 19, 21], 'left'), hand([16, 18, 20, 22], 'right')].filter(Boolean) };
  }
  function detect(now) {
    if (!lm || video.readyState < 2 || video.currentTime === lastVT) return;
    lastVT = video.currentTime;
    let r; try { r = lm.detectForVideo(video, now); } catch (e) { return; }
    const m = vmap(), used = new Set();
    for (const L of r.landmarks || []) {
      const d = L.map(p => ({ x: m.dx + (1 - p.x) * m.w, y: m.dy + p.y * m.h, v: p.visibility ?? 1 }));
      if (d[11].v < 0.5 && d[12].v < 0.5) continue;
      const cx = (d[11].x + d[12].x) / 2; let bt = null, bd = api.W * 0.3;
      for (const t of tracks) { if (used.has(t)) continue; const dd = Math.abs(t.rawcx - cx); if (dd < bd) { bd = dd; bt = t; } }
      if (!bt) { if (tracks.length >= numPoses) continue; bt = { id: nextId++, f: mkFilt(), joints: null }; tracks.push(bt); }
      used.add(bt); bt.rawcx = cx; bt.seen = now;
      bt.joints = d.map((p, i) => ({ x: bt.f[i][0].f(p.x, now), y: bt.f[i][1].f(p.y, now), v: p.v }));
    }
    tracks = tracks.filter(t => now - t.seen < 500);
    api.players = tracks.filter(t => t.joints).map(build).sort((a, b) => a.cx - b.cx);
  }

  // ---------- flow ----------
  function begin(mode) {
    api.mode = mode; if (mode === 'mouse') { stopCamera(); }
    phase = 'count'; cd = 3.2; lostFor = 0; hudKey = ''; $('ca-card').hidden = true; cfg.start(api);
  }
  function toMenu() { phase = 'menu'; api.status(''); $('ca-text').textContent = introText; $('ca-card').hidden = false; $('ca-cam').focus(); }
  function audioOn() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); api.audio = ac; } catch (e) { ac = null; } }
  const waitMsg = minPlayers > 1 ? `Waiting for ${minPlayers} players. Stand side by side so the camera sees you both` : 'Move back a little until the camera sees your head, shoulders and hands';

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (api.mode === 'camera') detect(now);
    g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, api.W, api.H);
    if (phase === 'menu') { const gr = g.createLinearGradient(0, 0, 0, api.H); gr.addColorStop(0, '#07120d'); gr.addColorStop(1, '#14402c'); g.fillStyle = gr; g.fillRect(0, 0, api.W, api.H); return; }
    const missing = api.mode === 'camera' && api.players.length < minPlayers;
    if (phase === 'count') {
      if (missing) api.status(waitMsg);
      else { api.status(''); const b = Math.ceil(cd); cd -= dt; if (Math.ceil(cd) !== b && cd > 0) api.sfx.tick(); if (cd <= 0) phase = 'play'; }
    } else if (phase === 'play') {
      lostFor = missing ? lostFor + dt : 0;
      if (lostFor > 0.6) api.status(minPlayers > 1 ? 'I lost a player. Step back into view' : 'I lost you. Step back into view');
      else { if (!missing) api.status(''); cfg.update(api, dt, now); }
    }
    cfg.draw(api, g);
    if (phase === 'count' && !missing) {
      const n = Math.ceil(cd); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `${Math.min(api.W, api.H) * 0.3}px 'Lilita One',Nunito,sans-serif`; g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,.45)';
      g.strokeText(n > 0 ? n : 'GO', api.W / 2, api.H * 0.5); g.fillStyle = 'rgba(244,247,242,.95)'; g.fillText(n > 0 ? n : 'GO', api.W / 2, api.H * 0.5);
    }
  }

  // ---------- input ----------
  const pt = e => { api.pointer = { x: e.clientX, y: e.clientY, down: e.buttons > 0 || e.pointerType === 'touch' }; };
  cv.addEventListener('pointerdown', pt); cv.addEventListener('pointermove', pt);
  cv.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') pt(e); else api.pointer = null; });
  const fullscreen = () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) {} };
  $('ca-fs-btn').addEventListener('click', fullscreen); $('ca-menu-btn').addEventListener('click', toMenu);
  addEventListener('keydown', e => { if (e.key === 'Escape') toMenu(); else if (e.key === 'f' || e.key === 'F') fullscreen(); });
  if (allowMouse) $('ca-mouse').addEventListener('click', () => { audioOn(); begin('mouse'); });
  $('ca-cam').addEventListener('click', async () => {
    audioOn(); $('ca-cam').disabled = true;
    try { if (!lm) await initCamera(); begin('camera'); }
    catch (e) { stopCamera(); api.status(''); $('ca-note').textContent = 'The camera could not start. Check that this site has camera permission in the browser, then try again.' + (allowMouse ? ' Mouse play works without a camera.' : ''); }
    finally { $('ca-cam').disabled = false; }
  });
  $('ca-cam').focus();
  requestAnimationFrame(frame);
  return api;
}

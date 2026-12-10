// Animal Parade: six animals cross the parade ground, each asking for one whole-body move. Doing the move fills
// the power meter and runs the animal to the flag. The round ends with a stampede where every movement counts.
import { runGame, PAL, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const N = 6, READY = 2, STAGE = 9, STAMP = 12, CHEER = 1.4, TOP = 64, TAU = Math.PI * 2;
// need: reps that fill the meter for one player. gap: shortest time between two credited reps (ms). per: demo period (s).
const ANIMALS = {
  frog:    { name: 'Frog', cap: 'Hop', heavy: 1, need: 6, gap: 300, per: 0.8, col: PAL.leaf, belly: '#d6efc6', arm: '#7fb56e', bw: 0.64 },
  bird:    { name: 'Bird', cap: 'Flap', need: 8, gap: 200, per: 0.6, col: PAL.sky, belly: '#d9eefb', arm: '#6aaede', bw: 0.5, wing: 1 },
  bear:    { name: 'Bear', cap: 'Stomp', heavy: 1, need: 12, gap: 200, per: 0.7, col: '#c79a6b', belly: '#ecd3b0', arm: '#a87d52', bw: 0.6 },
  monkey:  { name: 'Monkey', cap: 'Reach up', need: 8, gap: 200, per: 0.9, col: '#b9835a', belly: '#f3cfae', arm: '#96683f', bw: 0.46 },
  penguin: { name: 'Penguin', cap: 'Side step', heavy: 1, need: 7, gap: 250, per: 1.0, col: '#4a6289', belly: PAL.ink, arm: '#3b5074', bw: 0.54, wing: 1 },
  gorilla: { name: 'Gorilla', cap: 'Drum', need: 16, gap: 120, per: 0.45, col: '#8d97a8', belly: '#c6ccd8', arm: '#6f7889', bw: 0.66 },
  duck:    { name: 'Duck', cap: 'Duck down', heavy: 1, need: 8, gap: 250, per: 1.0, col: PAL.butter, belly: '#fff3c9', arm: '#efc65c', bw: 0.54, wing: 1 },
};
let S = null;

const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mkHist = () => ({ n: 0, last: -1e9, acc: 0, side: -1, dk: undefined, z: {}, z2: {}, wy: null, tilt: null, w: [0, 1].map(() => ({ x: 0, y: 0, sp: 0, ok: false, zx: {}, zy: {}, up: undefined })) });
const fresh = h => { h.n = 0; h.acc = 0; h.side = -1; h.dk = undefined; h.z = {}; h.z2 = {}; for (const q of h.w) { q.zx = {}; q.zy = {}; q.up = undefined; } };

// Reversal detector: 1 when the value has turned and risen by amp, -1 when it has turned and fallen by amp.
function zig(z, v, amp) {
  if (z.dir === undefined) { z.dir = 0; z.lo = z.hi = v; }
  z.lo = Math.min(z.lo, v); z.hi = Math.max(z.hi, v);
  if (z.dir <= 0 && v - z.lo > amp) { z.dir = 1; z.hi = v; return 1; }
  if (z.dir >= 0 && z.hi - v > amp) { z.dir = -1; z.lo = v; return -1; }
  return 0;
}

function start(api) {
  const heavy = shuffle(['frog', 'bear', 'penguin', 'duck']), light = shuffle(['bird', 'monkey', 'gorilla']), order = [];
  for (let i = 0; i < 3; i++) order.push(light[i], heavy[i]);       // lighter move first, then a heavy one, and so on
  S = { order, i: 0, stage: 'ready', t: 0, meter: 0, show: 0, score: 0, combo: 1, filled: 0, reps: 0, won: false, ph: 0, owe: 0, pop: 9,
    h: [mkHist(), mkHist()], togAt: -1e9, tickAt: 0, over: false, two: false, right: false };
}

// Per-player wrist tracking (height relative to the shoulders, speed in shoulder widths per second) and shoulder tilt.
function sense(p, h, dt) {
  const P = p.joints, sw = p.sw; let wy = 0, n = 0;
  for (let s = 0; s < 2; s++) {
    const w = P[15 + s], q = h.w[s];
    if (w.v < 0.5) { q.ok = false; q.sp = 0; continue; }
    q.sp = q.ok && dt > 0 ? lerp(q.sp, Math.hypot(w.x - q.x, w.y - q.y) / dt / sw, 0.5) : 0;
    q.x = w.x; q.y = w.y; q.ok = true; wy += (w.y - p.cy) / sw; n++;
  }
  h.wy = n ? wy / n : null;
  h.tilt = P[11].v > 0.5 && P[12].v > 0.5 ? (P[11].y - P[12].y) / sw : null;
}

// One detector per animal. Each returns true on the frame a rep should be credited. All of them lean toward giving credit.
const DETECT = {
  frog: p => p.jumped,
  bird: (p, h) => h.wy !== null && zig(h.z, h.wy, 0.45) === 1,          // a down-stroke of the arms
  bear(p, h, dt) {                                                      // bobbing while busy, rocking shoulders, or plain heavy marching
    let r = zig(h.z, p.lift, 0.07) !== 0 && p.energy > 0.7;
    if (h.tilt !== null && zig(h.z2, h.tilt, 0.14) !== 0) r = true;
    h.acc = p.energy > 1.6 ? h.acc + dt : 0; if (h.acc > 0.45) { h.acc = 0; r = true; }
    return r;
  },
  monkey(p, h, dt, now) {                                               // a hand rising above the head, ideally the other hand each time
    let r = false; const line = p.head.y - 0.5 * p.sw;
    for (let s = 0; s < 2; s++) {
      const q = h.w[s]; if (!q.ok) continue;
      if (q.up === undefined) q.up = q.y < line;
      else if (!q.up && q.y < line) { q.up = true; if (s !== h.side || now - h.last > 600) { h.side = s; r = true; } }
      else if (q.up && q.y > line + 0.4 * p.sw) q.up = false;
    }
    return r;
  },
  penguin: (p, h) => { const a = zig(h.z, p.cx, 0.5 * p.sw), b = zig(h.z2, p.lean, 0.4); return a !== 0 || b !== 0; },
  gorilla(p, h) {                                                       // fast hands at chest height: every quick beat (a reversal at speed)
    let r = false;
    for (const q of h.w) {
      if (!q.ok) continue; const rel = (q.y - p.cy) / p.sw, a = zig(q.zx, q.x, 0.28 * p.sw), b = zig(q.zy, q.y, 0.28 * p.sw);
      if ((a !== 0 || b !== 0) && q.sp > 1.5 && rel > -0.7 && rel < 1.4) r = true;
    }
    return r;
  },
  duck(p, h) {                                                          // every crouch and every stand
    const d = h.dk ? p.lift < -0.15 : p.ducking || p.lift < -0.32;
    if (h.dk === undefined) { h.dk = d; return false; }
    if (d !== h.dk) { h.dk = d; return true; } return false;
  },
  stampede(p, h, dt) {                                                  // anything at all
    if (p.energy > 0.6 || Math.abs(p.vy) > 0.8 || p.jumped) h.acc += dt;
    if (h.acc >= 0.6) { h.acc = 0; return true; } return false;
  },
};

function credit(api, p, h, now, stamp, A) {
  if (now - h.last < (stamp ? 100 : A.gap)) return;
  const two = api.players.length > 1, need = (stamp ? 15 : A.need) * (two ? 1.6 : 1), pts = (stamp ? 20 : 10) * S.combo;
  h.last = now; h.n++; S.reps++; S.score += pts; S.meter = Math.min(1, S.meter + 1 / need); S.owe = Math.min(S.owe + 1, 1.5); S.pop = 0;
  api.sfx.hit(); api.fx.ring(p.cx, p.cy, p.color, p.sw * 0.9);
  api.fx.text(p.cx + (h.n % 2 ? 1 : -1) * rand(0.9, 1.3) * p.sw, p.head.y - rand(0, 0.5) * p.sw, '+' + pts, p.color, 28);
  const other = S.h[1 - p.index];
  if (two && now - other.last < 500 && now - S.togAt > 1200) {         // both players moved within the same half second
    S.togAt = now; S.score += 30; S.meter = Math.min(1, S.meter + 1 / need);
    const mx = (api.players[0].cx + api.players[1].cx) / 2, my = (api.players[0].cy + api.players[1].cy) / 2;
    api.fx.burst(mx, my, PAL.butter, 14, 6); api.fx.text(mx, my - api.unit * 0.6, 'Together +30', PAL.butter, 32); api.sfx.good();
  }
}

function goStage(api, stage) {
  S.stage = stage; S.t = 0;
  if (stage === 'ready') {
    S.meter = 0; S.show = 0; S.won = false; api.sfx.whoosh();
    const P = api.players; S.right = P.length > 0 && P.reduce((a, p) => a + p.cx, 0) / P.length < api.W * 0.44;   // the character takes the emptier side
  }
  if (stage === 'go') { S.h.forEach(fresh); S.owe = 0; S.tickAt = 0; api.sfx.tone(7, 0.4, 0.1); }
}

function update(api, dt, now) {
  const { W, H } = api, stamp = S.i >= N, A = stamp ? null : ANIMALS[S.order[S.i]], len = stamp ? STAMP : STAGE;
  if (api.players.length > 1) S.two = true;
  S.t += dt; S.pop += dt; S.show = lerp(S.show, S.meter, 1 - Math.exp(-7 * dt));
  for (const p of api.players) { const h = S.h[p.index]; if (h) sense(p, h, dt); }
  if (S.owe > 0) { const d = dt / 0.32; S.ph += d; S.owe -= d; } else S.ph += dt * 0.4 / (A ? A.per : 0.6);
  let left = 0;
  if (S.stage === 'ready') { left = len; if (S.t >= READY) goStage(api, 'go'); }
  else if (S.stage === 'go') {
    left = len - S.t;
    const det = stamp ? DETECT.stampede : DETECT[S.order[S.i]];
    for (const p of api.players) { const h = S.h[p.index]; if (h && det(p, h, dt, now)) credit(api, p, h, now, stamp, A); }
    if (left <= 3 && Math.ceil(left) !== S.tickAt && left > 0) { S.tickAt = Math.ceil(left); api.sfx.tick(); }
    if (!stamp && S.meter >= 1) {                                       // full power: bonus, combo up, celebration
      const bonus = 100 + Math.ceil(left) * 10; S.score += bonus; S.filled++; S.won = true; S.combo = Math.min(5, S.combo + 1);
      api.sfx.fanfare(); api.fx.shake(8); api.fx.confetti(W * (S.right ? 0.86 : 0.14), H * 0.5, 26); api.fx.confetti(W * 0.88, H * 0.86, 18);
      api.fx.text(W / 2, TOP + 118, 'Full power +' + bonus, PAL.butter, 44); api.fx.text(W / 2, TOP + 170, 'Combo x' + S.combo, PAL.rose, 34);
      goStage(api, 'cheer');
    } else if (left <= 0) {
      if (stamp) { S.won = true; api.sfx.fanfare(); api.fx.shake(10); for (let i = 1; i <= 4; i++) api.fx.confetti(W * i / 5, H * 0.55, 26); }
      else { if (S.combo > 1) api.fx.text(W / 2, TOP + 118, 'Combo lost', PAL.stone, 30); S.combo = 1; api.sfx.good(); }
      goStage(api, 'cheer');
    }
  } else if (S.t >= (S.won ? CHEER : 0.7)) {
    if (stamp) { if (!S.over) { S.over = true; finish(api); } }
    else { S.i++; goStage(api, 'ready'); }
  }
  api.hud({ Score: S.score, Animal: stamp ? 'Stampede' : `${S.i + 1}/${N}`, Time: Math.max(0, Math.ceil(left)) });
}

function finish(api) {
  const f = S.filled, k = S.two ? 1.6 : 1, stars = S.score >= 1500 * k ? 3 : S.score >= 300 * k ? 2 : 1;   // two players score about twice as fast
  api.end(S.score, `${f} of ${N} animals reached the flag at full power, and the parade made ${S.reps} moves.`, stars);
}

// ---------- drawing ----------
const dot = (g, x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const oval = (g, x, y, rx, ry, col, rot = 0) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fill(); };
function label(g, str, x, y, px, col, align = 'center') {
  g.font = `600 ${px}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = Math.max(4, px * 0.16); g.strokeStyle = 'rgba(16,24,34,.6)'; g.strokeText(str, x, y); g.fillStyle = col; g.fillText(str, x, y);
}
function panel(g, x, y, w, h, r, col) { g.fillStyle = col; g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill(); }

// One character, about 1.9 * s tall, centred on (x, y). ph is the phase of its move (one cycle per unit).
function drawAnimal(g, k, x, y, s, ph, pop = 0, cheer = false) {
  const A = ANIMALS[k], m = Math.sin(ph * TAU), c = Math.cos(ph * TAU), up = Math.max(0, m), dn = Math.max(0, -m), bw = A.bw;
  let dx = 0, dy = 0, rot = 0, sq = 1, aL = 0.5, aR = 0.5, fL = 0, fR = 0, fists = null;
  if (cheer) { dy = -Math.abs(m) * 0.3; aL = aR = 2.6; }
  else if (k === 'frog') { dy = -up * 0.5; sq = 1 - dn * 0.2; aL = aR = 0.7 + up * 1.7; fL = fR = up * 0.15; }
  else if (k === 'bird') { aL = aR = 1.6 + m * 0.95; dy = -m * 0.1; }
  else if (k === 'bear') { rot = m * 0.13; fL = up * 0.25; fR = dn * 0.25; aL = 0.5 + dn * 0.9; aR = 0.5 + up * 0.9; }
  else if (k === 'monkey') { aL = 1.7 + m * 1.25; aR = 1.7 - m * 1.25; rot = m * 0.06; }
  else if (k === 'penguin') { dx = m * 0.45; rot = c * 0.15; aL = aR = 0.8; fL = Math.max(0, c) * 0.12; fR = Math.max(0, -c) * 0.12; }
  else if (k === 'gorilla') fists = [[-0.5 + up * 0.32, 0.3 - up * 0.12], [0.5 - dn * 0.32, 0.3 - dn * 0.12]];
  else if (k === 'duck') { dy = up * 0.3; sq = 1 - up * 0.28; aL = aR = 0.6 + up * 0.6; }
  g.save(); g.translate(x + dx * s, y + dy * s); g.rotate(rot); g.scale(s * (1 + pop * 0.12), s * (1 + pop * 0.12));
  g.translate(0, 0.95); g.scale(1 + (1 - sq) * 0.5, sq); g.translate(0, -0.95);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const feet = A.wing ? PAL.peach : A.arm;
  if (k === 'monkey') { g.strokeStyle = A.arm; g.lineWidth = 0.09; g.beginPath(); g.moveTo(0.3, 0.7); g.bezierCurveTo(0.95, 0.75, 0.9, 0.1, 0.62, 0.2); g.stroke(); }
  oval(g, -0.27, 0.9 - fL, 0.2, 0.1, feet); oval(g, 0.27, 0.9 - fR, 0.2, 0.1, feet);
  if (k === 'bear') for (const e of [-1, 1]) { dot(g, e * 0.3, -0.74, 0.15, A.col); dot(g, e * 0.3, -0.74, 0.08, A.belly); }
  if (k === 'monkey') for (const e of [-1, 1]) { dot(g, e * 0.42, -0.44, 0.14, A.col); dot(g, e * 0.42, -0.44, 0.08, A.belly); }
  if (k === 'bird' || k === 'duck') oval(g, 0.03, -0.84, 0.07, 0.13, A.arm, 0.3);
  oval(g, 0, 0.32, bw, 0.56, A.col); oval(g, 0, 0.42, bw * 0.64, 0.4, A.belly);
  if (k === 'frog') { oval(g, 0, -0.3, 0.56, 0.4, A.col); for (const e of [-1, 1]) { dot(g, e * 0.27, -0.64, 0.19, A.col); dot(g, e * 0.27, -0.66, 0.13, PAL.ink); dot(g, e * 0.27, -0.65, 0.065, PAL.night); } }
  else dot(g, 0, -0.42, 0.4, A.col);
  if (k === 'monkey') oval(g, 0, -0.37, 0.29, 0.27, A.belly);
  if (k === 'gorilla') oval(g, 0, -0.34, 0.27, 0.23, A.belly);
  if (k === 'penguin') for (const e of [-1, 1]) dot(g, e * 0.15, -0.42, 0.2, A.belly);
  if (k !== 'frog') for (const e of [-1, 1]) { dot(g, e * 0.16, -0.48, 0.065, PAL.night); dot(g, e * 0.16 - 0.02, -0.5, 0.022, '#ffffff'); }
  g.globalAlpha = k === 'duck' ? 0 : 0.55; for (const e of [-1, 1]) dot(g, e * (k === 'frog' ? 0.38 : 0.28), k === 'frog' ? -0.3 : -0.33, 0.07, PAL.rose); g.globalAlpha = 1;
  g.strokeStyle = PAL.night; g.lineWidth = 0.04;
  if (k === 'bird' || k === 'penguin') { g.fillStyle = k === 'bird' ? PAL.butter : PAL.peach; g.beginPath(); g.moveTo(-0.11, -0.37); g.lineTo(0.11, -0.37); g.lineTo(0, -0.2); g.fill(); }
  else if (k === 'duck') { oval(g, 0, -0.3, 0.2, 0.09, '#f59f68'); g.lineWidth = 0.025; g.beginPath(); g.moveTo(-0.13, -0.3); g.lineTo(0.13, -0.3); g.stroke(); }
  else {
    if (k === 'bear') { oval(g, 0, -0.29, 0.17, 0.13, A.belly); oval(g, 0, -0.35, 0.07, 0.05, PAL.night); }
    if (k === 'gorilla') { g.lineWidth = 0.06; g.beginPath(); g.moveTo(-0.26, -0.58); g.lineTo(0.26, -0.58); g.stroke(); g.lineWidth = 0.04; }
    const w = k === 'frog' ? 0.26 : 0.1, my = k === 'frog' ? -0.36 : k === 'bear' ? -0.3 : -0.3;
    g.beginPath(); g.arc(0, my - w * 0.4, w, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke();
  }
  // arms, wings or drumming fists
  for (const e of [-1, 1]) {
    const a = e < 0 ? aL : aR, sx = e * bw * 0.84, sy = 0.05, L = k === 'monkey' ? 0.72 : A.wing ? 0.56 : 0.5;
    if (fists) {
      const [hx, hy] = fists[e < 0 ? 0 : 1]; g.strokeStyle = A.arm; g.lineWidth = 0.2;
      g.beginPath(); g.moveTo(sx, sy - 0.1); g.quadraticCurveTo(e * (bw + 0.3), 0.5, hx, hy); g.stroke(); dot(g, hx, hy, 0.15, A.arm);
    } else if (A.wing) {
      const vx = e * Math.sin(a), vy = Math.cos(a); oval(g, sx + vx * L / 2, sy + vy * L / 2, L / 2 + 0.06, 0.17, A.arm, Math.atan2(vy, vx));
    } else {
      const hx = sx + e * Math.sin(a) * L, hy = sy + Math.cos(a) * L; g.strokeStyle = A.arm; g.lineWidth = 0.16;
      g.beginPath(); g.moveTo(sx, sy); g.lineTo(hx, hy); g.stroke(); dot(g, hx, hy, 0.11, A.arm);
    }
  }
  g.restore();
}

function scene(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#1c2c44'); gr.addColorStop(0.5, '#34466e'); gr.addColorStop(0.8, '#6e5f8f'); gr.addColorStop(1, '#a8788f');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = PAL.ink;
  for (let i = 0; i < 22; i++) { const a = Math.sin(i * 91.7) * 0.5 + 0.5, b = Math.sin(i * 47.3 + 2) * 0.5 + 0.5; g.globalAlpha = 0.2 + 0.3 * b; g.beginPath(); g.arc(W * (0.04 + 0.92 * a), TOP + H * 0.36 * b, 1.2 + 1.3 * a, 0, 7); g.fill(); }
  g.globalAlpha = 0.25; dot(g, W * 0.78, H * 0.72, H * 0.17, PAL.peach); g.globalAlpha = 1; dot(g, W * 0.78, H * 0.72, H * 0.1, PAL.butter);
  oval(g, W * 0.2, H * 0.92, W * 0.42, H * 0.2, '#2c4a5c'); oval(g, W * 0.82, H * 0.95, W * 0.46, H * 0.22, '#2f5260'); oval(g, W * 0.5, H * 1.02, W * 0.5, H * 0.22, '#376257');
  g.fillStyle = '#2f5a52'; g.fillRect(0, H * 0.84, W, H * 0.16); g.fillStyle = '#3f6f63'; g.fillRect(0, H * 0.84, W, H * 0.012);
  const cols = [PAL.rose, PAL.butter, PAL.mint, PAL.sky, PAL.lilac, PAL.peach];    // two swags of bunting
  for (let row = 0; row < 2; row++) {
    const y0 = TOP + 44 + row * H * 0.055, sag = H * (0.07 + row * 0.03), n = 15 - row * 2, at = u => [W * u, y0 + sag * 4 * u * (1 - u)];
    g.strokeStyle = 'rgba(246,241,231,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y0); g.quadraticCurveTo(W / 2, y0 + sag * 2, W, y0); g.stroke();
    for (let i = 0; i < n; i++) {
      const [x, y] = at((i + 0.5) / n), fw = W * 0.02, fh = H * 0.05; g.globalAlpha = row ? 0.55 : 0.9; g.fillStyle = cols[(i + row * 2) % cols.length];
      g.beginPath(); g.moveTo(x - fw, y); g.lineTo(x + fw, y); g.lineTo(x, y + fh); g.fill();
    }
  }
  g.globalAlpha = 1;
}

function drawTrack(api, g, t, stamp) {
  const { W, H } = api, y = H * 0.905, x0 = W * 0.08, x1 = W * 0.9, s = H * (stamp ? 0.062 : 0.052);
  g.lineCap = 'round'; g.strokeStyle = 'rgba(246,241,231,.4)'; g.lineWidth = 5; g.setLineDash([4, 16]); g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); g.setLineDash([]);
  g.strokeStyle = PAL.ink; g.lineWidth = 4; g.beginPath(); g.moveTo(x1, y); g.lineTo(x1, y - H * 0.13); g.stroke();
  const wv = Math.sin(t * 5) * H * 0.008; g.fillStyle = S.won && S.stage === 'cheer' ? PAL.rose : PAL.butter;
  g.beginPath(); g.moveTo(x1, y - H * 0.13); g.lineTo(x1 + W * 0.045, y - H * 0.105 + wv); g.lineTo(x1, y - H * 0.075); g.fill();
  const run = t * (1.2 + 3 * clamp(Math.abs(S.meter - S.show) * 8, 0, 1) + (S.pop < 0.4 ? 1.5 : 0));
  const gap = s * 1.55, lead = lerp(x0 + s + (stamp ? gap * (N - 1) : 0), x1 - s, S.show), cheer = S.won && S.stage === 'cheer';
  if (stamp) for (let j = N - 1; j >= 0; j--) {                        // the whole parade runs together, in a line behind the leader
    const x = lead - j * gap, hop = Math.abs(Math.sin(t * 9 + j * 1.3)) * s * 0.35 * (S.stage === 'go' ? 1 : 0.3);
    drawAnimal(g, S.order[j], x, y - s * 0.95 - hop, s, t * 1.6 + j * 0.23, 0, cheer);
  } else if (S.stage !== 'ready' || api.phase === 'count') drawAnimal(g, S.order[S.i], lead, y - s * 0.95 - Math.abs(Math.sin(run * 4)) * s * 0.2, s, run, 0, cheer);
}

function drawMeter(api, g, stamp, A) {
  const { W, H } = api, w = W * 0.4, x = W * 0.3, y = TOP + 22, h = 26, k = 1 + 0.25 * (1 - ease.out(S.pop / 0.25)), left = 1 - S.t / (stamp ? STAMP : STAGE);
  panel(g, x - 5, y - 5, w + 10, h + 10, (h + 10) / 2, 'rgba(22,34,47,.75)');
  if (S.show > 0.01) panel(g, x, y - (k - 1) * 4, Math.max(h, w * S.show), h + (k - 1) * 8, h / 2, stamp ? PAL.rose : S.meter >= 1 ? PAL.mint : PAL.butter);
  if (S.stage === 'go') { g.globalAlpha = 0.8; panel(g, x, y + h + 9, Math.max(6, w * clamp(left, 0, 1)), 6, 3, left < 0.34 ? PAL.peach : PAL.ink); g.globalAlpha = 1; }
  label(g, stamp ? 'Stampede' : A.name, x - 14, y + h / 2, 22, PAL.ink, 'right');
  if (stamp) label(g, 'Double points', x + w + 14, y + h / 2, 22, PAL.rose, 'left');
  if (S.combo > 1) label(g, 'Combo x' + S.combo, x + w + 14, y + h / 2 + (stamp ? 28 : 0), 22 + 6 * (k - 1) * 4, PAL.butter, 'left');
}

function draw(api, g) {
  if (!S) return;
  const { W, H } = api, t = api.time / 1000, stamp = S.i >= N, k = S.order[Math.min(S.i, N - 1)], A = ANIMALS[k];
  const counting = api.phase === 'count', ready = S.stage === 'ready' && !counting, pop = 1 - ease.out(S.pop / 0.3);
  if (!api.drawCamera(0.45)) api.layer('animal-parade-bg', scene);
  for (const p of api.players) api.drawBuddy(p);
  drawTrack(api, g, t, stamp);
  if (!ready) {
    if (!counting) drawMeter(api, g, stamp, A);
    if (!stamp) {                                                       // the big character at the side shows the move
      const s = H * (api.players.length > 1 ? 0.145 : 0.175), x0 = Math.max(W * (api.players.length > 1 ? 0.1 : 0.13), s * 1.1), x = S.right ? W - x0 : x0, y = H * 0.47, cheer = S.won && S.stage === 'cheer';
      drawAnimal(g, k, x, y, s, counting ? t / A.per : cheer ? t * 2.4 : S.ph, pop, cheer);
      label(g, cheer ? 'Hooray' : A.cap, x, y + s * 1.42, H * 0.062 * (1 + pop * 0.1), cheer ? PAL.butter : PAL.ink);
    } else label(g, S.stage === 'go' ? 'Move everything' : 'What a parade', W / 2, TOP + 96, H * 0.06 * (1 + pop * 0.08), PAL.ink);
    if (!counting) for (const p of api.players) {                       // each player's own reps, in their colour
      const h = S.h[p.index]; if (!h || p.head.v < 0.4) continue;
      const x = p.cx + p.sw * 0.62, y = Math.max(TOP + 150, p.head.y - p.sw * 0.55), big = api.time - h.last < 200 ? 1.25 : 1;
      dot(g, x, y, 21 * big, 'rgba(22,34,47,.8)'); label(g, String(h.n), x, y + 1, 23 * big, p.color);
    }
  } else {                                                              // get-ready card: a short rest and a preview
    const w = Math.min(W * 0.4, 460), h = H * 0.6, x = (W - w) / 2, y = H * 0.19, a = ease.out(S.t / 0.25);
    g.globalAlpha = a; panel(g, x, y, w, h, 30, 'rgba(22,34,47,.86)');
    label(g, 'Get ready', W / 2, y + h * 0.1, H * 0.036, PAL.stone);
    if (stamp) {
      for (let j = 0; j < N; j++) drawAnimal(g, S.order[j], x + w * (0.17 + (j % 3) * 0.33), y + h * (0.31 + Math.floor(j / 3) * 0.27), h * 0.085, t * 1.6 + j * 0.2);
      label(g, 'Stampede', W / 2, y + h * 0.77, H * 0.075, PAL.rose); label(g, 'Move everything', W / 2, y + h * 0.9, H * 0.036, PAL.ink);
    } else {
      drawAnimal(g, k, W / 2, y + h * 0.44, h * 0.24, S.t / A.per);
      label(g, A.cap, W / 2, y + h * 0.8, H * 0.075, PAL.butter); label(g, `${A.name} · ${S.i + 1} of ${N}`, W / 2, y + h * 0.92, H * 0.03, PAL.ink);
    }
    g.globalAlpha = 1;
  }
}

runGame({
  id: 'animal-parade',
  title: 'Animal Parade',
  how: 'Six animals are on parade and each one needs your move. Hop, flap, stomp and reach to fill the power meter before time runs out, then join the stampede at the end, where every movement counts double.',
  note: 'Stand about two big steps back from the screen and clear the floor around you. One or two players, and grown-ups can play too. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: false, music: 'bounce',
  start, update, draw,
});

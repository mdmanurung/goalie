import { runGame, J, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

// Captain's Wheel: a calm evening river journey to a lantern-lit harbour.
// One player steers with an imaginary wheel. With two players, the left one steers and the right one is the
// lookout, whose raised hand moves a lantern light over the river: stars it touches drift to the boat and count double.
const ROUND = 80, LOCK = 35, DEAD = 4;
const SAIL = 2, SAIL_REST = 4, SAIL_LIFT = 1.12, FIN = 3.2;
const WOOD = { base: '#c99a66', dark: '#7d5a3c', light: '#ecc995' }, LINE = '#2b3b4d';
let S;

// Steering from the tilt of the line between the two wrists. Returns -1..1, or null when a hand is missing.
// Sign reasoning: on a real wheel, turning RIGHT (clockwise) lowers the right hand and raises the left.
// The engine shows the player as in a mirror, so the player's right hand is also the hand on the RIGHT
// of the screen. Screen y grows downward, so "screen-right hand lower" means dy > 0 for the vector from
// the screen-left wrist to the screen-right wrist, which makes atan2(dy, dx) positive. Positive = steer
// right, so the boat always turns toward the side whose hand goes DOWN. The wrists are ordered by their
// screen x here, so crossed arms or a swapped left/right label from the tracker cannot flip the sign.
export function steerFromWrists(a, b) {
  const ok = p => p && p.v > 0.5 && Number.isFinite(p.x) && Number.isFinite(p.y);
  if (!ok(a) || !ok(b)) return null;
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  const deg = Math.atan2(r.y - l.y, r.x - l.x) * 180 / Math.PI, m = Math.abs(deg);
  return m < DEAD ? 0 : Math.sign(deg) * clamp((m - DEAD) / (LOCK - DEAD), 0, 1);
}

// Sizes derived from the window every frame, so resizing keeps the game fair.
function geo(a) {
  const { W, H } = a, bw = clamp(W * 0.06, 40, 84), bank = W * 0.09;
  return { bw, bl: bw * 1.6, bank, by: H * 0.7, vmax: W * 0.4, minX: bank + bw * 0.9, maxX: W - bank - bw * 0.9, rowGap: Math.max(H * 0.5, bw * 4.6), gap: bw * 3.2 };
}
// Slow and nearly constant. Even with the sail open (x1.12) an object needs more than 3 s from the top edge to the boat.
const speed = a => a.H * (0.185 + 0.015 * clamp(S.t / ROUND, 0, 1));
function hud(a) { const left = Math.max(0, Math.ceil(ROUND - S.t)), key = S.stars * 1000 + left; if (key !== S.hudKey) { S.hudKey = key; a.hud({ Stars: S.stars, Time: left }); } }

// One row = a guaranteed clear lane (3.2 boat widths) centred on gx, with rocks and logs only outside it.
// The lane centre may move from the previous row by no more than the boat can cover, at 55% of top lateral
// speed, in the time between rows with the sail open. So every bump is avoidable.
function spawnRow(a) {
  const G = geo(a), { W, H } = a, vTop = speed(a) * SAIL_LIFT;
  const reach = G.vmax * 0.55 * Math.max(0, G.rowGap - G.bw * 1.3 - G.bl) / vTop;
  const lo = G.bank + G.gap / 2 + G.bw * 0.3, hi = Math.max(lo, W - lo);
  const gx = clamp(S.gx + rand(-reach, reach), lo, hi), y = -H * 0.12 - G.rowGap / 2, sr = G.bw * 0.3;
  S.rows++;
  if (Math.random() < 0.75) S.things.push({ k: 'star', x: (S.gx + gx) / 2, y: y + G.rowGap / 2, rx: sr, ry: sr, ph: rand(0, 6) });
  if (S.rows % 5 === 0) S.things.push({ k: 'gate', x: gx, y, rx: G.bw * 1.5, ry: G.bw * 0.3 });
  else {
    const n = S.t > 25 ? 2 : 1, placed = [];
    for (let i = 0, tries = 0; i < n && tries < 30; tries++) {
      const log = Math.random() < 0.4, rx = G.bw * (log ? 1.15 : rand(0.5, 0.62)), ry = log ? G.bw * 0.3 : rx * 0.86;
      const x = rand(G.bank + rx, W - G.bank - rx);
      if (Math.abs(x - gx) < G.gap / 2 + rx || placed.some(p => Math.abs(p.x - x) < p.rx + rx + 8)) continue;
      const o = { k: log ? 'log' : 'rock', x, y, rx, ry, rot: log ? rand(-0.12, 0.12) : 0, ph: rand(0, 6), hitT: 0 };
      placed.push(o); S.things.push(o); i++;
    }
    if (Math.random() < 0.5) S.things.push({ k: 'star', x: gx, y, rx: sr, ry: sr, ph: rand(0, 6) });
  }
  S.gx = gx;
}

// Calm things that drift by along the banks: reeds, lily pads and a duck family. They never touch the boat's lane.
const SCENE = ['reed', 'pad', 'reed', 'duck', 'pad', 'reed', 'pad'];
function spawnScenery(a) {
  const G = geo(a), k = SCENE[S.scn % SCENE.length], side = S.scn % 2; S.scn++;
  const off = k === 'reed' ? G.bank * rand(0.72, 0.95) : G.bank + G.bw * (k === 'duck' ? 0.38 : rand(0.1, 0.45));
  S.scenery.push({ k, side, x: side ? a.W - off : off, y: -a.H * 0.1, ph: rand(0, 6), n: k === 'duck' ? 3 : 2 + Math.floor(rand(0, 2.99)), flower: Math.random() < 0.5 });
}

function readSteer(a, dt) {
  if (a.mode === 'mouse') {
    if (a.pointer) S.steer = lerp(S.steer, clamp((a.pointer.x - a.W / 2) / (a.W * 0.35), -1, 1), 1 - Math.exp(-dt * 10));
    S.lost = 0; return !!a.pointer?.down;
  }
  const p = a.players[0], P = p && p.joints, target = P ? steerFromWrists(P[J.L_WRIST], P[J.R_WRIST]) : null;
  if (target === null) {
    // A lost hand is never punished: keep the heading and let it ease back to straight over about 0.8 s.
    S.lost += dt; S.steer *= Math.exp(-dt * 4); S.raise = 0;
    return false;
  }
  S.lost = 0; S.steer = lerp(S.steer, target, 1 - Math.exp(-dt * 10));
  const sh = Math.min(P[J.L_SHOULDER].y, P[J.R_SHOULDER].y) - 0.3 * p.sw;
  S.raise = P[J.L_WRIST].y < sh && P[J.R_WRIST].y < sh ? S.raise + dt : 0;
  return S.raise > 0.25;
}

// Lookout: the right-hand player's highest hand, measured relative to their own shoulders, is mapped onto the
// river so the whole width is reachable without leaning. A missing hand leaves the lantern where it was, then it dims.
function readLantern(a, dt, G) {
  const { W, H } = a, L = S.lan, p = a.mode === 'camera' && a.players.length >= 2 ? a.players[1] : null;
  let h = null; if (p) for (const q of p.hands) if (!h || q.y < h.y) h = q;
  if (h) {
    const tx = W / 2 + clamp((h.x - p.cx) / (1.9 * p.sw), -1, 1) * (W / 2 - G.bank - G.bw * 0.5);
    const ty = lerp(H * 0.16, H * 0.62, clamp((h.y - (p.cy - 1.5 * p.sw)) / (2.1 * p.sw), 0, 1));
    if (!L.on) { L.x = tx; L.y = ty; L.on = true; } else { const k = 1 - Math.exp(-dt * 8); L.x = lerp(L.x, tx, k); L.y = lerp(L.y, ty, k); }
    L.seen = 0;
  } else L.seen += dt;
  L.a = clamp(L.a + (L.on && L.seen < 0.7 ? dt / 0.3 : -dt / 0.8), 0, 1); if (L.a <= 0) L.on = false;
  S.duo = clamp(S.duo + (p ? dt / 0.4 : -dt / 1.2), 0, 1);
}

function update(a, dt) {
  const G = geo(a), { W, H } = a;
  S.t += dt; S.slow = Math.max(0, S.slow - dt); S.bumpRest = Math.max(0, S.bumpRest - dt); S.sail = Math.max(0, S.sail - dt); S.rest = Math.max(0, S.rest - dt); S.pulse = Math.max(0, S.pulse - dt);
  const fin = S.t >= ROUND;
  if (fin) {
    // Quiet closing moment: the river stills, the boat glides to the quay and the harbour lanterns light one by one.
    S.fin += dt; S.steer *= Math.exp(-dt * 3); S.vx *= Math.exp(-dt * 3); S.x = lerp(S.x, W / 2, 1 - Math.exp(-dt * 1.4));
    const lit = Math.min(5, Math.floor(S.fin / 0.45)); if (lit > S.lit) { S.lit = lit; a.sfx.tone(3 + lit, 0.7, 0.06); }
    if (S.fin >= FIN) {
      const n = S.stars, rating = n >= 24 ? 3 : n >= 8 ? 2 : 1;
      a.end(n, `You sailed home with ${n} star${n === 1 ? '' : 's'}.` + (S.lanStars ? ` The lantern found ${S.lanStars} of them.` : ''), rating);
    }
  } else {
    const want = readSteer(a, dt);
    if (want && S.rest <= 0 && S.sail <= 0) { S.sail = SAIL; S.rest = SAIL + SAIL_REST; a.sfx.tone(5, 0.7, 0.06); a.sfx.tone(7, 0.9, 0.05, 0.16); }
    S.vx = lerp(S.vx, S.steer * G.vmax, 1 - Math.exp(-dt * 5)); S.x += S.vx * dt;
    if (S.x < G.minX) { S.x = G.minX; S.vx = Math.max(S.vx, 0); }   // the banks simply hold the boat
    if (S.x > G.maxX) { S.x = G.maxX; S.vx = Math.min(S.vx, 0); }
  }
  readLantern(a, dt, G);
  S.sailK = clamp(S.sailK + (S.sail > 0 && !fin ? dt / 0.35 : -dt / 0.6), 0, 1);
  const v = speed(a) * (1 + (SAIL_LIFT - 1) * S.sailK) * (1 - 0.5 * ease.inOut(S.slow / 1.4)) * (fin ? Math.max(0, 1 - S.fin / 1.2) : 1);
  S.v = v; S.dist += v * dt; S.rowAt -= v * dt; S.scnAt -= v * dt;
  if (S.rowAt <= 0) { if (ROUND - S.t > 6.5) spawnRow(a); S.rowAt += G.rowGap; }
  if (S.scnAt <= 0) { if (ROUND - S.t > 5.5) spawnScenery(a); S.scnAt += H * 0.38; }
  S.wakeT -= dt; if (S.wakeT <= 0 && v > 10) { S.wakeT = 0.11; if (S.wake.length < 10) S.wake.push({ x: S.x, y: boatY(a, G) + G.bl * 0.45, age: 0 }); }
  for (const w of S.wake) { w.y += v * dt; w.age += dt; } if (S.wake.length && S.wake[0].age > 1) S.wake.shift();
  for (const o of S.scenery) o.y += v * (o.k === 'duck' ? 0.8 : 1) * dt;
  if (S.scenery.length && S.scenery[0].y > H + 90) S.scenery.shift();

  const L = S.lan, lr = G.bw * 1.9, by = boatY(a, G); let drop = false;
  for (const o of S.things) {
    const y0 = o.y; o.y += v * dt;
    const dx = Math.abs(o.x - S.x), dy = Math.abs(o.y - by);
    if (o.k === 'star') {
      if (!o.lit && L.a > 0.5 && o.y < by && Math.hypot(o.x - L.x, o.y - L.y) < lr + o.rx) { o.lit = true; a.sfx.tone(8, 0.25, 0.04); a.fx.ring(o.x, o.y, PAL.peach, o.rx * 1.8); }
      if (o.lit) o.x += (S.x - o.x) * (1 - Math.exp(-dt * 1.4));   // gentle magnet towards the boat
      if (dx < o.rx + G.bw * 0.7 && dy < o.ry + G.bl * 0.55) {
        const pts = o.lit ? 2 : 1, col = o.lit ? PAL.peach : PAL.butter;
        o.gone = true; drop = true; S.stars += pts; S.streak++; S.pulse = 0.3; if (o.lit) S.lanStars += pts;
        a.sfx.tone(Math.min(S.streak + 1, 10), 0.4, 0.085);         // the note climbs while the streak lasts
        a.fx.ring(o.x, o.y, col, o.rx * 1.7); a.fx.burst(o.x, o.y, col, 5, 4); a.fx.text(o.x, o.y - G.bw * 0.5, '+' + pts, col, 26);
      }
    } else if (o.k === 'gate') {
      if (!o.done && y0 < by && o.y >= by) {
        o.done = true;
        if (dx < o.rx) { o.win = true; S.stars += 3; S.pulse = 0.3; a.sfx.good(); a.fx.ring(S.x, by, PAL.mint, G.bw * 1.4); a.fx.text(S.x, by - G.bl * 0.9, '+3', PAL.mint, 30); }
      }
    } else {
      o.hitT = Math.max(0, o.hitT - dt);
      if (!o.hit && !fin && dx < o.rx * 0.9 + G.bw * 0.36 && dy < o.ry * 0.9 + G.bl * 0.4) {
        // A bump only slows the boat and nudges it to the side so it drifts around. The star streak starts again.
        o.hit = true; o.hitT = 1.6; S.streak = 0; S.slow = 1.4; S.vx = Math.sign(S.x - o.x || 1) * G.vmax * 0.35;
        if (S.bumpRest <= 0) { S.bumpRest = 0.8; a.sfx.note(174.6, 0.4, 0.06); const cx = (o.x + S.x) / 2, cy = (o.y + by) / 2; a.fx.ring(cx, cy, PAL.sky, G.bw * 0.7); a.fx.ring(cx, cy, PAL.ink, G.bw * 1.1); a.fx.ring(o.x, o.y, PAL.sky, o.rx * 1.5); }
      }
    }
    if (o.y > H + 120) drop = true;
  }
  if (drop) S.things = S.things.filter(o => o.y <= H + 120 && !o.gone);
  hud(a);
}

// ---------- drawing ----------
const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function star(g, x, y, r, rot = -Math.PI / 2) { g.beginPath(); for (let i = 0; i < 10; i++) { const t = rot + i * Math.PI / 5, q = i % 2 ? r * 0.5 : r; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } g.closePath(); }
const harbourH = a => Math.max(a.H * 0.2, 128);
const harbourK = () => ease.inOut(clamp((S.t - (ROUND - 4.5)) / 4.5, 0, 1));
function boatY(a, G) { return S.fin > 0 ? lerp(G.by, harbourH(a) + G.bl * 1.05, ease.inOut(clamp(S.fin / 2.6, 0, 1))) : G.by; }

// Soft light sprites, drawn once per colour and reused, so no gradient is built per frame.
const glows = {};
function glow(g, x, y, r, col, alpha) {
  let c = glows[col];
  if (!c) { c = glows[col] = document.createElement('canvas'); c.width = c.height = 128; const cg = c.getContext('2d'), gr = cg.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, col + 'cc'); gr.addColorStop(0.45, col + '55'); gr.addColorStop(1, col + '00'); cg.fillStyle = gr; cg.fillRect(0, 0, 128, 128); }
  g.globalAlpha = alpha; g.drawImage(c, x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
}

function waterLayer(g, W, H) {
  const bank = W * 0.09, gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#213f5c'); gr.addColorStop(1, '#2c6680'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = PAL.ink; g.globalAlpha = 0.05; g.lineWidth = 3; g.lineCap = 'round';   // still, faint glints
  for (let i = 0; i < 22; i++) { const x = bank + ((i * 0.618034) % 1) * (W - 2 * bank), y = ((i * 0.3711) % 1) * H, w = 16 + (i % 4) * 8; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 6, x + w, y); g.stroke(); }
  g.globalAlpha = 1;
  for (const s of [0, 1]) {
    const x0 = s ? W - bank : 0, sh = g.createLinearGradient(s ? W - bank * 1.5 : bank * 1.5, 0, s ? W - bank : bank, 0); sh.addColorStop(0, 'rgba(143,217,196,0)'); sh.addColorStop(1, 'rgba(143,217,196,.16)');
    g.fillStyle = sh; g.fillRect(s ? W - bank * 1.5 : bank, 0, bank * 0.5, H);                // shallows
    const bg = g.createLinearGradient(s ? W : 0, 0, s ? W - bank : bank, 0); bg.addColorStop(0, '#22393a'); bg.addColorStop(1, '#2f5348'); g.fillStyle = bg; g.fillRect(x0, 0, bank, H);
    g.fillStyle = '#4c7c66'; g.fillRect(s ? W - bank - 3 : bank - 3, 0, 6, H); g.fillStyle = 'rgba(246,241,231,.22)'; g.fillRect(s ? W - bank - 5 : bank + 3, 0, 2, H);
  }
}

function drawStreaks(a, g, G) {               // a few drifting wave lines, one path, one stroke
  const { W, H } = a, span = H * 1.2;
  g.strokeStyle = PAL.ink; g.globalAlpha = 0.13; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath();
  for (let i = 0; i < 12; i++) {
    const x = G.bank + 30 + ((i * 0.618034 + 0.3) % 1) * (W - 2 * G.bank - 60), y = ((i * 0.3711 % 1) * span + S.dist) % span - H * 0.1, w = 14 + (i % 4) * 7;
    g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 7, x + w, y);
  }
  g.stroke(); g.globalAlpha = 1;
}

function drawDuck(g, x, y, r, big, t) {       // seen from above, swimming upstream with a slow bob
  const b = 1 + Math.sin(t) * 0.05;
  g.strokeStyle = PAL.ink; g.globalAlpha = 0.18; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y + r * 0.2, r * 1.25 * b, r * 1.6 * b, 0, 0, 7); g.stroke(); g.globalAlpha = 1;
  g.fillStyle = big ? '#f3e9d6' : PAL.butter; g.beginPath(); g.ellipse(x, y + r * 0.25, r * 0.78 * b, r * 1.1, 0, 0, 7); g.fill();
  g.fillStyle = big ? '#d9ccb4' : '#e6c468'; g.beginPath(); g.ellipse(x, y + r * 0.5, r * 0.42, r * 0.62, 0, 0, 7); g.fill();
  const hx = x + Math.sin(t * 0.7) * r * 0.08, hy = y - r * 0.72;
  g.fillStyle = PAL.peach; g.beginPath(); g.ellipse(hx, hy - r * 0.5, r * 0.2, r * 0.3, 0, 0, 7); g.fill();
  g.fillStyle = big ? '#f3e9d6' : PAL.butter; disc(g, hx, hy, r * 0.5);
  g.fillStyle = PAL.night; disc(g, hx - r * 0.3, hy - r * 0.14, r * 0.09); disc(g, hx + r * 0.3, hy - r * 0.14, r * 0.09);
}

function drawScenery(g, o, G, now) {
  const u = G.bw;
  if (o.k === 'reed') {
    g.lineCap = 'round';
    for (let i = 0; i < o.n + 2; i++) {
      const bx = o.x + (i - o.n / 2) * u * 0.16, sway = Math.sin(now / 1300 + o.ph + i) * u * 0.07, h = u * (0.75 + ((i * 0.37 + o.ph) % 1) * 0.5), tx = bx + sway + (i - o.n / 2) * u * 0.05;
      g.strokeStyle = i % 2 ? '#6fa377' : PAL.leaf; g.lineWidth = 3.5; g.beginPath(); g.moveTo(bx, o.y); g.quadraticCurveTo(bx, o.y - h * 0.5, tx, o.y - h); g.stroke();
      if (i % 2 === 0) { g.strokeStyle = '#8b6a4a'; g.lineWidth = 7; g.beginPath(); g.moveTo(tx, o.y - h); g.lineTo(lerp(bx, tx, 0.72), o.y - h * 0.74); g.stroke(); }
    }
  } else if (o.k === 'pad') {
    for (let i = 0; i < o.n; i++) {
      const x = o.x + Math.cos(i * 2.4 + o.ph) * u * 0.3 * (i ? 1 : 0), y = o.y + i * u * 0.42 + Math.sin(now / 1100 + o.ph + i) * 2, r = u * (0.26 - i * 0.04), t0 = o.ph + i * 1.7;
      g.fillStyle = i % 2 ? '#6fa377' : '#7fb686'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, t0, t0 + Math.PI * 1.8); g.closePath(); g.fill();
      if (i === 0 && o.flower) { g.fillStyle = PAL.rose; disc(g, x, y, r * 0.42); g.fillStyle = PAL.butter; disc(g, x, y, r * 0.17); }
    }
  } else {
    const dir = o.side ? -1 : 1;
    for (let i = o.n; i >= 0; i--) { const t = now / 520 + o.ph + i * 1.3; drawDuck(g, o.x + Math.sin(now / 900 + o.ph + i) * u * 0.06 - dir * i * u * 0.04, o.y + (i ? u * 0.28 + i * u * 0.5 : 0), i ? u * 0.15 : u * 0.24, !i, t); }
  }
}

function drawEyes(g, r, y, open) {
  g.strokeStyle = LINE; g.fillStyle = LINE; g.lineWidth = Math.max(2, r * 0.07); g.lineCap = 'round';
  for (const s of [-1, 1]) { g.beginPath(); if (open) { g.arc(s * r * 0.3, y, r * 0.08, 0, 7); g.fill(); } else { g.arc(s * r * 0.3, y - r * 0.05, r * 0.12, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); } }
}

function drawThing(g, o, G, now) {
  g.save(); g.translate(o.x, o.y);
  if (o.k === 'rock' || o.k === 'log') {       // slow ripple ring around anything that sits in the water
    const p = 0.5 + 0.5 * Math.sin(now / 700 + o.ph); g.strokeStyle = PAL.ink; g.globalAlpha = 0.14 + 0.1 * p; g.lineWidth = 2.5;
    g.beginPath(); g.ellipse(0, o.ry * 0.12, o.rx * (1.14 + 0.06 * p), o.ry * (1.22 + 0.08 * p), o.rot, 0, 7); g.stroke(); g.globalAlpha = 1;
  }
  if (o.k === 'rock') {
    const sq = o.hitT > 1.3 ? Math.sin((1.6 - o.hitT) / 0.3 * Math.PI) * 0.08 : 0; g.scale(1 + sq, 1 - sq);
    g.beginPath(); g.ellipse(0, 0, o.rx, o.ry, 0, 0, 7); g.fillStyle = '#8f9aa8'; g.fill(); g.lineWidth = 3.5; g.strokeStyle = '#5d6877'; g.stroke();
    g.fillStyle = PAL.stone; g.beginPath(); g.ellipse(-o.rx * 0.2, -o.ry * 0.3, o.rx * 0.55, o.ry * 0.42, -0.3, 0, 7); g.fill();
    g.fillStyle = '#7fb686'; g.beginPath(); g.ellipse(o.rx * 0.3, -o.ry * 0.58, o.rx * 0.36, o.ry * 0.2, 0.35, 0, 7); g.fill();   // moss
    drawEyes(g, o.rx, o.ry * 0.12, o.hitT > 0);   // asleep until bumped
  } else if (o.k === 'log') {
    g.rotate(o.rot); rrect(g, -o.rx, -o.ry, o.rx * 2, o.ry * 2, o.ry * 0.9); g.fillStyle = WOOD.base; g.fill(); g.lineWidth = 3.5; g.strokeStyle = WOOD.dark; g.stroke();
    g.lineWidth = 2; g.globalAlpha = 0.5; g.beginPath(); for (const f of [-0.35, 0.25]) { g.moveTo(-o.rx * 0.6, o.ry * f); g.lineTo(o.rx * 0.45, o.ry * f); } g.stroke(); g.globalAlpha = 1;
    g.fillStyle = WOOD.light; g.beginPath(); g.ellipse(o.rx * 0.8, 0, o.ry * 0.42, o.ry * 0.7, 0, 0, 7); g.fill(); g.stroke();
    g.fillStyle = PAL.leaf; g.beginPath(); g.ellipse(-o.rx * 0.5, -o.ry * 1.05, o.ry * 0.5, o.ry * 0.26, -0.6, 0, 7); g.fill();
  } else if (o.k === 'star') {
    const b = Math.sin(now / 420 + o.ph) * 3, tw = Math.sin(now / 900 + o.ph) * 0.18;
    glow(g, 0, b, o.rx * (o.lit ? 2.9 : 2.2), o.lit ? PAL.peach : PAL.butter, o.lit ? 0.95 : 0.6);
    star(g, 0, b, o.rx, -Math.PI / 2 + tw); g.fillStyle = PAL.butter; g.fill(); g.lineJoin = 'round'; g.lineWidth = 2.5; g.strokeStyle = o.lit ? PAL.peach : '#d9b45a'; g.stroke();
    g.fillStyle = 'rgba(255,255,255,.6)'; disc(g, -o.rx * 0.2, b - o.rx * 0.22, o.rx * 0.14);
  } else {                                     // buoy gate
    const r = G.bw * 0.27, lit = o.win || Math.sin(now / 600 + o.x) > 0;
    if (!o.done || o.win) { g.setLineDash([4, 16]); g.lineCap = 'round'; g.lineWidth = 5; g.strokeStyle = PAL.mint; g.globalAlpha = o.win ? 0.9 : 0.5; g.beginPath(); g.moveTo(-o.rx + r * 1.6, 0); g.lineTo(o.rx - r * 1.6, 0); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
    for (const s of [-1, 1]) {
      const x = s * o.rx, y = Math.sin(now / 650 + s) * 2;
      g.strokeStyle = PAL.ink; g.globalAlpha = 0.2; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, r * 1.45, 0, 7); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = PAL.rose; disc(g, x, y, r); g.lineWidth = 3; g.strokeStyle = '#b86a72'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
      g.fillStyle = PAL.ink; disc(g, x, y, r * 0.6); if (lit) glow(g, x, y, r * 1.6, PAL.butter, 0.8); g.fillStyle = lit ? PAL.butter : '#b9a777'; disc(g, x, y, r * 0.3);
    }
  }
  g.restore();
}

function drawLantern(g, G, now) {             // the lookout's pool of light on the water
  const L = S.lan; if (L.a <= 0.01) return;
  const r = G.bw * 1.9, p = 1 + Math.sin(now / 800) * 0.03;
  glow(g, L.x, L.y, r * 1.5 * p, PAL.butter, 0.5 * L.a); glow(g, L.x, L.y, r * 0.8, PAL.peach, 0.5 * L.a);
  g.strokeStyle = PAL.peach; g.globalAlpha = 0.5 * L.a; g.lineWidth = 2.5; g.setLineDash([3, 12]); g.lineCap = 'round'; g.beginPath(); g.arc(L.x, L.y, r, now / 4000, now / 4000 + 7); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
}

function drawBoat(a, g, G, now) {
  const w = G.bw, l = G.bl, y = boatY(a, G);
  g.fillStyle = PAL.ink;
  for (const k of S.wake) { const f = k.age, sp = w * (0.14 + f * 0.6); g.globalAlpha = 0.3 * (1 - f); disc(g, k.x - sp, k.y, 3 + f * 5); disc(g, k.x + sp, k.y, 3 + f * 5); }
  g.globalAlpha = 1;
  const pu = S.pulse > 0 ? Math.sin((1 - S.pulse / 0.3) * Math.PI) * 0.07 : 0, bob = Math.sin(now / 700) * 0.015;
  g.save(); g.translate(S.x, y); g.rotate(clamp(S.vx / G.vmax, -1, 1) * 0.26 + S.steer * 0.08); g.scale(1 + pu + bob, 1 + pu - bob); g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -l / 2); g.bezierCurveTo(w * 0.6, -l * 0.2, w * 0.5, l * 0.3, w * 0.34, l / 2); g.quadraticCurveTo(0, l * 0.56, -w * 0.34, l / 2); g.bezierCurveTo(-w * 0.5, l * 0.3, -w * 0.6, -l * 0.2, 0, -l / 2); g.closePath();
  g.fillStyle = PAL.ink; g.fill(); g.lineWidth = 3.5; g.strokeStyle = LINE; g.stroke();
  g.beginPath(); g.moveTo(0, -l * 0.36); g.bezierCurveTo(w * 0.36, -l * 0.12, w * 0.32, l * 0.25, w * 0.22, l * 0.4); g.lineTo(-w * 0.22, l * 0.4); g.bezierCurveTo(-w * 0.32, l * 0.25, -w * 0.36, -l * 0.12, 0, -l * 0.36); g.fillStyle = WOOD.base; g.fill();
  // crew: the captain in mint, the lookout in peach when two play
  const duo = S.duo > 0.5, hr = w * 0.15;
  for (const [hx, col] of duo ? [[-w * 0.13, PLAYER_COLORS[0]], [w * 0.13, PLAYER_COLORS[1]]] : [[0, PLAYER_COLORS[0]]]) {
    g.fillStyle = col; disc(g, hx, l * 0.2, hr); g.lineWidth = 2; g.strokeStyle = LINE; g.beginPath(); g.arc(hx, l * 0.2, hr, 0, 7); g.stroke(); g.fillStyle = 'rgba(255,255,255,.45)'; disc(g, hx - hr * 0.3, l * 0.2 - hr * 0.3, hr * 0.3);
  }
  // sail: a furled boom that opens into a soft crescent
  const k = ease.back(S.sailK), sw = w * (0.3 + 0.52 * k), sy = -l * 0.04;
  g.beginPath(); g.moveTo(-sw, sy); g.quadraticCurveTo(0, sy - l * (0.03 + 0.46 * k), sw, sy); g.quadraticCurveTo(0, sy - l * (0.01 + 0.14 * k), -sw, sy); g.closePath();
  g.fillStyle = '#fffaf0'; g.fill(); g.lineWidth = 3; g.strokeStyle = LINE; g.stroke();
  if (k > 0.3) { g.strokeStyle = PAL.mint; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(-sw * 0.5, sy - l * 0.115 * k); g.quadraticCurveTo(0, sy - l * 0.27 * k, sw * 0.5, sy - l * 0.115 * k); g.stroke(); }
  g.fillStyle = S.rest <= 0 && S.fin <= 0 ? PAL.butter : PAL.stone; disc(g, 0, sy, w * 0.07); g.lineWidth = 2; g.strokeStyle = LINE; g.beginPath(); g.arc(0, sy, w * 0.07, 0, 7); g.stroke();
  if (S.duo > 0.05 || S.fin > 0) { glow(g, 0, -l * 0.4, w * 0.5, PAL.butter, Math.max(S.duo, clamp(S.fin, 0, 1))); g.fillStyle = PAL.butter; disc(g, 0, -l * 0.4, w * 0.07); }   // bow lantern
  g.restore();
}

function drawHarbour(a, g, now) {
  const k = harbourK(); if (k <= 0) return;
  const { W } = a, h = harbourH(a), y = lerp(-h - 60, 0, k);
  g.fillStyle = '#3a5a5a'; g.fillRect(0, y, W, h * 0.55);                               // quay wall
  g.fillStyle = WOOD.base; g.fillRect(0, y + h * 0.55, W, h * 0.45); g.fillStyle = WOOD.dark; g.fillRect(0, y + h - 7, W, 7);
  g.strokeStyle = WOOD.dark; g.globalAlpha = 0.4; g.lineWidth = 2; g.beginPath(); for (let x = W * 0.04; x < W; x += W * 0.08) { g.moveTo(x, y + h * 0.55); g.lineTo(x, y + h - 7); } g.stroke(); g.globalAlpha = 1;
  for (let i = 0; i < 5; i++) {
    const x = W * (0.14 + i * 0.18), ly = y + h + 26 + Math.sin(now / 900 + i) * 2, on = i < S.lit;
    g.fillStyle = WOOD.dark; rrect(g, x - 7, y + h * 0.45, 14, h * 0.55 + 6, 5); g.fill();
    g.strokeStyle = PAL.ink; g.globalAlpha = 0.5; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, ly - 12); g.stroke(); g.globalAlpha = 1;
    if (on) glow(g, x, ly, 70, PAL.butter, 0.9);
    rrect(g, x - 10, ly - 13, 20, 26, 8); g.fillStyle = on ? PAL.butter : '#6d7a80'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = LINE; g.stroke();
    if (on) { g.fillStyle = '#fffdf2'; disc(g, x, ly, 4.5); }
  }
  if (S.fin > 1.2) {
    g.globalAlpha = clamp((S.fin - 1.2) / 0.8, 0, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${clamp(a.H * 0.05, 24, 40)}px ${FONT}`;
    g.fillStyle = PAL.ink; g.fillText('Safe in the harbour', W / 2, a.H * 0.86); g.globalAlpha = 1;
  }
}

function pipRect(a) {
  const v = a.video; if (a.mode !== 'camera' || !v || v.readyState < 2 || !v.videoWidth) return null;
  const iw = a.W * 0.2, ih = iw * v.videoHeight / v.videoWidth; return { x: 14, y: a.H - ih - 14, w: iw, h: ih };
}
function drawInset(a, g, R) { // small mirrored picture-in-picture so the players can see their hands are tracked
  const v = a.video, { W, H } = a;
  g.save(); rrect(g, R.x, R.y, R.w, R.h, 14); g.clip(); g.translate(R.x + R.w, R.y); g.scale(-1, 1); g.drawImage(v, 0, 0, R.w, R.h); g.restore();
  // Joints are in full-screen pixels. The engine cover-fits the video to the screen, so undo that fit to land on the inset.
  const s = Math.max(W / v.videoWidth, H / v.videoHeight), fw = v.videoWidth * s, fh = v.videoHeight * s, ox = (W - fw) / 2, oy = (H - fh) / 2;
  const dot = (p, col) => { g.fillStyle = col; g.strokeStyle = LINE; g.lineWidth = 2; g.beginPath(); g.arc(clamp(R.x + (p.x - ox) / fw * R.w, R.x + 6, R.x + R.w - 6), clamp(R.y + (p.y - oy) / fh * R.h, R.y + 6, R.y + R.h - 6), Math.max(6, R.w * 0.035), 0, 7); g.fill(); g.stroke(); };
  const P = a.players[0]?.joints; if (P) for (const i of [J.L_WRIST, J.R_WRIST]) if (P[i].v > 0.5) dot(P[i], PLAYER_COLORS[0]);
  const p2 = a.players[1]; if (p2) { let h = null; for (const q of p2.hands) if (!h || q.y < h.y) h = q; if (h) dot(h, PLAYER_COLORS[1]); }
  rrect(g, R.x, R.y, R.w, R.h, 14); g.lineWidth = 3; g.strokeStyle = 'rgba(246,241,231,.5)'; g.stroke();
}

// Role badges in player colours: wheel (captain, mint) bottom left, lantern (lookout, peach) bottom right when two play.
// In camera mode they sit on the two lower corners of the picture-in-picture, under each player.
function drawRoles(a, g, R) {
  const r = clamp(a.H * 0.04, 20, 32), pad = r + 16;
  const wx = R ? R.x + r + 8 : pad, wy = R ? R.y + R.h - r - 8 : a.H - pad, lx = R ? R.x + R.w - r - 8 : a.W - pad, ly = wy;
  g.save(); g.translate(wx, wy); g.fillStyle = 'rgba(22,34,47,.7)'; disc(g, 0, 0, r + 8);
  g.rotate(S.steer * LOCK * 2 * Math.PI / 180); g.lineCap = 'round'; g.strokeStyle = PLAYER_COLORS[0]; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, r * 0.78, 0, 7); g.stroke();
  g.lineWidth = 3.5; g.beginPath(); for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3; g.moveTo(0, 0); g.lineTo(Math.cos(t) * r, Math.sin(t) * r); } g.stroke();
  g.fillStyle = PAL.ink; disc(g, 0, 0, r * 0.2); disc(g, 0, -r * 0.78, r * 0.13); g.restore();
  if (S.duo > 0.02) {
    const on = S.lan.a > 0.5;
    g.save(); g.globalAlpha = S.duo; g.translate(lx, ly); g.fillStyle = 'rgba(22,34,47,.7)'; disc(g, 0, 0, r + 8);
    if (on) glow(g, 0, r * 0.08, r * 1.1, PAL.butter, 0.9 * S.duo); g.globalAlpha = S.duo;
    g.strokeStyle = PLAYER_COLORS[1]; g.lineWidth = 3.5; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.arc(0, -r * 0.6, r * 0.24, Math.PI, 0); g.stroke();                 // handle
    rrect(g, -r * 0.42, -r * 0.5, r * 0.84, r * 1.12, r * 0.22); g.fillStyle = on ? PAL.butter : 'rgba(246,241,231,.25)'; g.fill(); g.stroke();
    g.fillStyle = PLAYER_COLORS[1]; rrect(g, -r * 0.52, r * 0.58, r * 1.04, r * 0.2, r * 0.1); g.fill();
    g.restore();
  }
}

function hint(a, g, msg) {
  const { W, H } = a, px = clamp(H * 0.03, 16, 22); g.font = `500 ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = g.measureText(msg).width + px * 2.2, h = px * 2.1; rrect(g, W / 2 - w / 2, H * 0.93 - h / 2, w, h, h / 2); g.fillStyle = 'rgba(22,34,47,.82)'; g.fill();
  g.fillStyle = PAL.ink; g.fillText(msg, W / 2, H * 0.93 + 1);
}

function draw(a, g) {
  const G = geo(a), now = a.time || performance.now();
  S.x = clamp(S.x, G.minX, G.maxX);
  a.layer('cw-water', waterLayer);
  drawStreaks(a, g, G);
  for (const o of S.scenery) drawScenery(g, o, G, now);
  drawHarbour(a, g, now);
  for (const o of S.things) drawThing(g, o, G, now);
  drawLantern(g, G, now);
  drawBoat(a, g, G, now);
  const R = pipRect(a); if (R) drawInset(a, g, R);
  drawRoles(a, g, R);
  if (a.phase === 'play' && a.mode === 'camera' && S.lost > 1.5 && S.fin <= 0) hint(a, g, 'Hold the wheel with both hands');
}

if (typeof document !== 'undefined') runGame({
  id: 'captains-wheel', title: "Captain's Wheel", numPoses: 2, minPlayers: 1, mouse: true,
  how: 'Steer the boat down the evening river to the harbour. Collect stars, sail between the buoys, and drift gently around rocks and logs. Lift both hands to open the sail for a soft glide. With two players, the one on the right holds up a hand to shine a lantern: stars in its light float to the boat and count double.',
  note: 'Sit back from the laptop until the camera sees your head, shoulders and both hands. Hold an imaginary steering wheel in front of your chest and tilt it to steer. With the mouse: move left and right to steer, hold the button to open the sail. Video never leaves this computer.',
  start(a) {
    S = { t: 0, stars: 0, lanStars: 0, streak: 0, x: a.W / 2, vx: 0, v: 0, steer: 0, lost: 0, raise: 0, sail: 0, rest: 0, sailK: 0, slow: 0, bumpRest: 0, pulse: 0, dist: 0,
      rowAt: 0, rows: 0, gx: a.W / 2, scnAt: 0, scn: Math.floor(rand(0, 7)), things: [], scenery: [], wake: [], wakeT: 0, fin: 0, lit: 0, duo: 0, hudKey: -1,
      lan: { x: a.W / 2, y: a.H * 0.4, a: 0, on: false, seen: 9 } };
    hud(a);
  },
  update, draw,
});

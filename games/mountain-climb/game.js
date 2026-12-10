// Mountain Climb: slap the glowing holds, left, right, left, right, and race up the mountain before the time runs out.
import { runGame, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const ROUND = 70, FRENZY = 15, TOP = 64, SUMMIT = 1000, BASE = 2, ROPE = 60, QUICK = 0.95, WARN = 1.2, FALL = 0.38;
const ZONES = [
  { name: 'forest', at: 0, tint: [26, 54, 44], wall: '#4d7a5e', dark: '#3b6049', pet: PAL.peach },
  { name: 'rocks', at: 100, tint: [46, 44, 58], wall: '#80849a', dark: '#656a80', pet: PAL.butter },
  { name: 'snow', at: 250, tint: [34, 58, 88], wall: '#cfdbe8', dark: '#a6b8cd', pet: PAL.sky },
  { name: 'clouds', at: 500, tint: [62, 54, 98], wall: '#b7b0de', dark: '#938bc2', pet: PAL.rose },
  { name: 'summit ridge', at: 800, tint: [90, 58, 66], wall: '#eccdb2', dark: '#cda88b', pet: PAL.mint },
];
let S = null;

const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const zoneAt = h => { let z = 0; for (let i = 1; i < ZONES.length; i++) if (h >= ZONES[i].at) z = i; return z; };
const multOf = c => 1 + Math.min(3, Math.floor(c.tempo * 3 + 1e-6));
const team = () => S.C.reduce((s, c) => s + c.h, 0) / S.C.length;
const panel = api => { const pw = clamp(api.W * 0.15, 130, 210), py = TOP + 10; return { px: Math.max(10, api.W * 0.012), py, pw, ph: api.H - py - 14 }; };
const mkClimber = (i, h, x) => ({ i, h, dh: h, col: PLAYER_COLORS[i], tempo: 0, last: -9, side: i ? 1 : -1, hold: null, grabT: 9, hitT: 9, streak: 0, plain: 0, n: 0, x, sw: 100 });
function tintAt(h) {
  const z = zoneAt(h), a = ZONES[z].tint, n = ZONES[z + 1], k = n ? clamp((h - n.at + 25) / 25, 0, 1) : 0;
  return a.map((v, i) => Math.round(n ? lerp(v, n.tint[i], k) : v)).join(',');
}

function start(api) {
  S = { t: 0, C: [mkClimber(0, 0, api.W / 2)], view: 0, summit: false, sumT: 9, bonus: 0, flags: 0, frenzy: false, snow: null, nextSnow: 13,
    five: null, nextFive: 17, ropeT: 9, over: false };
}

// One frame of reference per body: centre, resting shoulder line, size and hands. The mouse gets a stand-in body at screen centre.
function bodies(api) {
  if (api.mode === 'mouse') return [{ i: 0, cx: api.W / 2, by: api.H * 0.56, sw: api.H * 0.15, headOff: 0.75, lift: 0, ducking: false, hands: api.hands() }];
  return api.players.slice(0, 2).map((p, i) => ({ i, cx: p.cx, by: p.cy + (p.lift || 0) * p.sw, sw: p.sw, lift: p.lift || 0, ducking: p.ducking, hands: p.hands,
    headOff: p.head.v > 0.4 ? clamp((p.cy - p.head.y) / p.sw, 0.4, 1.1) : 0.75 }));
}

// A hold beside the body: between head height and full arm reach, measured in shoulder widths from the resting shoulder line.
function placeHold(f, W, H, side, kind, xMin) {
  const r = clamp(f.sw * 0.42, 30, 72), lo = f.headOff + 0.3; let ox, oy;
  if (kind === 'jump') { oy = rand(2.75, 2.95); ox = rand(0.4, 0.9); }           // above standing reach: needs a jump
  else if (kind === 'far') { oy = rand(lo, lo + 0.35); ox = rand(1.9, 2.2); }     // wide: needs a lean or a side step
  else { oy = rand(lo, 2.4); ox = rand(0.7, Math.min(1.6, 0.5 + Math.sqrt(6.25 - oy * oy))); }
  return { x: clamp(f.cx + side * ox * f.sw, xMin + r, W * 0.94 - r), y: clamp(f.by - oy * f.sw, TOP + r * (kind === 'jump' ? 2.3 : 1) + 8, H * 0.8), r, kind, side, age: 0, cx0: f.cx };
}
function nextHold(api, c, f, easy) {
  let kind = 'normal';
  if (!easy && S.t > 8 && ++c.plain > 3 && Math.random() < 0.34) { kind = api.mode === 'camera' && Math.random() < 0.5 ? 'jump' : 'far'; c.plain = 0; }
  const p = panel(api); return placeHold(f, api.W, api.H, c.side, kind, p.px + p.pw + 10);
}

// Raise a climber. The rope shares part of every pull with a lower partner and never lets them fall far behind.
function raise(c, m) {
  const o = S.C[1 - c.i], over = Math.max(0, c.h + m - SUMMIT); c.h = Math.min(SUMMIT, c.h + m);
  if (o && o.h < c.h) { o.h = Math.min(SUMMIT, Math.max(o.h + m * 0.35 + over * 0.65, c.h - ROPE)); S.ropeT = 0; }
}
function checkSummit(api) {
  if (S.summit || team() < SUMMIT - 0.01) return;
  S.summit = true; S.sumT = 0; api.sfx.fanfare(); api.fx.shake(12);
  for (let i = 0; i < 4; i++) api.fx.confetti(api.W * (0.25 + 0.17 * i), api.H * 0.45, 26);
  api.fx.text(api.W / 2, api.H * 0.3, 'Summit! Fly the flag', PAL.butter, 60);
}

function grab(api, c, f, hand) {
  const b = c.hold, gap = S.t - c.last, before = multOf(c);
  if (gap < QUICK) { c.tempo = Math.min(1, c.tempo + (gap < 0.6 ? 0.13 : 0.1)); c.streak++; } else c.streak = 0;
  c.last = S.t; c.grabT = 0; c.n++;
  const m = multOf(c), perfect = hand.side === (b.side < 0 ? 'left' : 'right'), special = b.kind !== 'normal';
  const pull = Math.round(BASE * m * (b.kind === 'jump' ? 3 : b.kind === 'far' ? 2 : 1) * (perfect ? 1.25 : 1) * (S.frenzy ? 2 : 1));
  if (S.summit) { S.bonus += pull; S.flags++; } else { raise(c, pull); checkSummit(api); }
  api.sfx.tone(c.streak <= 10 ? c.streak : 8 + c.streak % 3, 0.3, 0.1);
  if (special) { api.sfx.whoosh(); api.fx.shake(5); api.fx.confetti(b.x, b.y, 10); } else if (perfect) api.sfx.hit();
  api.fx.ring(b.x, b.y, perfect ? PAL.butter : c.col, b.r * 1.3); api.fx.burst(b.x, b.y, special ? PAL.butter : c.col, 5 + m * 3, 4 + m);
  api.fx.text(b.x, b.y - b.r * 1.3, (special ? 'Big pull +' : perfect ? 'Perfect +' : '+') + pull + ' m', perfect || special ? PAL.butter : c.col, 22 + m * 4);
  if (m > before) { api.fx.text(f.cx, f.by, 'Tempo x' + m, PAL.rose, 40); api.fx.shake(3 + m); }
  c.side = -c.side; c.hold = nextHold(api, c, f, false);
}

function stepSnow(api, dt, F, left) {
  const sn = S.snow;
  if (!sn) {
    if (api.mode !== 'camera' || !F.length || left < 4 || (S.nextSnow -= dt) > 0) return;
    const f = F[Math.floor(Math.random() * F.length)];
    S.snow = { i: f.i, x: f.cx, sw: f.sw, hy: f.by - f.headOff * f.sw, t: 0, ducked: false, done: false, hit: false };
    api.sfx.note(220, 0.22, 0.1, 'triangle'); api.sfx.note(220, 0.22, 0.1, 'triangle', 0.3); return;
  }
  const f = F.find(q => q.i === sn.i), c = S.C[sn.i]; sn.t += dt;
  if (f && f.ducking && sn.t > WARN - 0.35) sn.ducked = true;
  if (!sn.done && sn.t >= WARN + FALL) {
    sn.done = true;
    if (!f) { /* nobody tracked in the lane: never punish a missing body */ }
    else if (sn.ducked || Math.abs(f.cx - sn.x) > 0.9 * sn.sw) { api.sfx.whoosh(); api.fx.text(sn.x, sn.hy - sn.sw, 'Dodged! +5 m', PAL.mint, 36); if (!S.summit) { raise(c, 5); checkSummit(api); } }
    else {
      sn.hit = true; c.tempo = 0; c.streak = 0; c.hitT = 0; if (!S.summit) c.h = Math.max(0, c.h - 12);
      api.sfx.bad(); api.fx.shake(10); api.fx.burst(sn.x, sn.hy, PAL.ink, 16, 7); api.fx.text(sn.x, sn.hy - sn.sw, S.summit ? 'Bonk!' : 'Bonk! Slid 12 m', PAL.rose, 36);
    }
  }
  if (sn.t > WARN + FALL * 3) { S.snow = null; S.nextSnow = S.frenzy ? rand(5, 7) : rand(8, 12); }
}

function stepFive(api, dt, F, left) {
  const hf = S.five;
  if (!hf) {
    if (F.length < 2 || left < 8 || (S.nextFive -= dt) > 0) return;
    const sw = (F[0].sw + F[1].sw) / 2, r = clamp(sw * 0.5, 36, 80);
    S.five = { x: (F[0].cx + F[1].cx) / 2, y: clamp(Math.min(F[0].by, F[1].by) - 1.3 * sw, TOP + r + 8, api.H * 0.7), r, age: 0, touch: [-9, -99] }; api.sfx.good(); return;
  }
  hf.age += dt;
  for (const f of F) for (const h of f.hands) if (Math.hypot(h.x - hf.x, h.y - hf.y) < hf.r + h.r) { if (S.t - hf.touch[f.i] > 0.4) api.fx.ring(hf.x, hf.y, PLAYER_COLORS[f.i], hf.r * 1.2); hf.touch[f.i] = S.t; break; }
  if (Math.abs(hf.touch[0] - hf.touch[1]) < 1) {            // both players touched it within a second
    const m = S.frenzy ? 60 : 30; S.five = null; S.nextFive = rand(12, 16);
    if (S.summit) { S.bonus += m; S.flags++; } else { for (const c of S.C) raise(c, m); checkSummit(api); }
    api.sfx.great(); api.fx.shake(9); api.fx.confetti(hf.x, hf.y, 30); api.fx.text(hf.x, hf.y - hf.r * 1.4, `High five! +${m} m`, PAL.butter, 46);
  } else if (hf.age > 6) { S.five = null; S.nextFive = rand(8, 12); }
}

function update(api, dt) {
  const { W, H } = api, F = bodies(api); S.t += dt; S.sumT += dt; S.ropeT += dt;
  const left = ROUND - S.t;
  if (left <= FRENZY && !S.frenzy) { S.frenzy = true; api.fx.text(W / 2, H * 0.3, 'Frenzy! Double height', PAL.butter, 54); api.sfx.great(); api.fx.shake(6); }
  for (const f of F) {
    const c = S.C[f.i] || (S.C[f.i] = mkClimber(f.i, S.C[0].h, f.cx)); c.x = f.cx; c.sw = f.sw;
    let b = c.hold;
    if (b) { b.age += dt; if (b.age > 3.5 || Math.abs(f.cx - b.cx0) > 1.6 * f.sw) b = null; }   // drifted out of reach: offer an easy one, no penalty
    if (!b) b = c.hold = nextHold(api, c, f, !!c.n);
    if (b.age > 0.08) for (const h of f.hands) {
      const reach = b.r + h.r * 0.9 * (b.kind === 'jump' && f.lift > 0.25 ? 1.7 : 1);
      if (Math.hypot(h.x - b.x, h.y - b.y) < reach) { grab(api, c, f, h); break; }
    }
  }
  for (const c of S.C) {
    c.grabT += dt; c.hitT += dt; c.dh = lerp(c.dh, c.h, Math.min(1, 8 * dt));
    if (S.t - c.last > QUICK + 0.3) { c.tempo = Math.max(0, c.tempo - 0.3 * dt); if (c.tempo === 0) c.streak = 0; }
  }
  stepSnow(api, dt, F, left); stepFive(api, dt, F, left);
  S.view = lerp(S.view, team(), Math.min(1, 6 * dt));
  if (S.t < 5) api.status('Slap the glowing holds: left, right, left, right'); else if (S.snow && S.snow.t < WARN + FALL) api.status('Snowball! Duck or step aside');
  api.hud({ Height: S.summit ? `Summit +${S.bonus}` : `${Math.round(team())} m`, Tempo: S.C.map(c => 'x' + multOf(c)).join(' · '), Time: Math.max(0, Math.ceil(left)) });
  if (left <= 0 && !S.over) {
    S.over = true; const m = Math.round(team()), who = S.C.length > 1 ? 'Together you' : 'You';
    api.end(m + S.bonus, S.summit ? `${who} reached the summit and flew the flag with ${S.flags} extra ${S.flags === 1 ? 'grab' : 'grabs'}.`
      : `${who} climbed ${m} metres, up into the ${ZONES[zoneAt(m)].name}.`, S.summit ? 3 : m >= 100 ? 2 : 1);
  }
}

// ---------- drawing ----------
function scene(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, PAL.night); gr.addColorStop(1, '#3a4a63'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = PAL.ink; for (let i = 0; i < 30; i++) { g.globalAlpha = 0.2 + 0.4 * hash(i + 50); g.beginPath(); g.arc(W * hash(i), TOP + H * 0.5 * hash(i + 9), 1 + 1.6 * hash(i + 20), 0, 7); g.fill(); }
  g.globalAlpha = 1;
  for (const [x, w, h, col] of [[0.3, 0.5, 0.5, '#1d2e41'], [0.72, 0.6, 0.62, '#203347'], [0.5, 0.9, 0.3, '#263a50']]) {
    g.fillStyle = col; g.beginPath(); g.moveTo(W * (x - w / 2), H); g.lineTo(W * (x - 0.03), H * (1 - h)); g.quadraticCurveTo(W * x, H * (1 - h) - 14, W * (x + 0.03), H * (1 - h)); g.lineTo(W * (x + w / 2), H); g.fill();
  }
}

function drawWorld(api, g, t) {      // altitude lines and drifting scenery scroll down as the team climbs
  const { W, H } = api, p = panel(api), x0 = p.px + p.pw, ppm = H / 50, z = zoneAt(S.view);
  g.lineCap = 'round'; g.lineJoin = 'round'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.font = `600 19px ${FONT}`; g.lineWidth = 3;
  for (let a = Math.ceil((S.view - 18) / 25) * 25; a <= S.view + 36; a += 25) {
    if (a < 0 || a > SUMMIT) continue;
    const y = H * 0.66 - (a - S.view) * ppm, big = a % 100 === 0;
    g.globalAlpha = big ? 0.5 : 0.2; g.strokeStyle = g.fillStyle = a === SUMMIT ? PAL.butter : PAL.ink; g.setLineDash(big ? [14, 14] : [3, 18]);
    g.beginPath(); g.moveTo(x0 + 16, y); g.lineTo(W - 16, y); g.stroke();
    if (big && y > TOP + 30) { g.globalAlpha = 0.85; g.fillText(a === SUMMIT ? 'Summit' : a + ' m', W - 20, y - 5); }
  }
  g.setLineDash([]);
  for (let i = 0; i < 10; i++) {
    const par = 0.45 + 0.5 * hash(i + 3), u = (((i * 9 + hash(i) * 9 + S.view * par) % 90) + 90) % 90 / 90, s = 22 + 26 * hash(i + 11);
    const x = x0 + (W - x0) * (i % 2 ? 0.03 + 0.2 * hash(i * 7) : 0.77 + 0.2 * hash(i * 7)) + Math.sin(t + i) * 5, y = -70 + u * (H + 140);
    g.globalAlpha = 0.34;
    if (z === 0) { g.fillStyle = PAL.leaf; for (const k of [0, 0.55]) { g.beginPath(); g.moveTo(x, y - s * (1.5 - k)); g.lineTo(x - s * (0.5 + k * 0.4), y + s * (k - 0.2)); g.lineTo(x + s * (0.5 + k * 0.4), y + s * (k - 0.2)); g.fill(); } }
    else if (z === 1) { g.fillStyle = PAL.stone; g.beginPath(); g.moveTo(x - s, y + s * 0.5); g.lineTo(x - s * 0.5, y - s * 0.5); g.lineTo(x + s * 0.4, y - s * 0.7); g.lineTo(x + s, y + s * 0.5); g.fill(); }
    else if (z === 2) { g.strokeStyle = PAL.ink; g.lineWidth = 3; g.beginPath(); for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3 + t * 0.6 + i; g.moveTo(x - Math.cos(a) * s * 0.5, y - Math.sin(a) * s * 0.5); g.lineTo(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5); } g.stroke(); }
    else if (z === 3) { g.fillStyle = PAL.ink; for (const k of [-1, 0, 1]) { g.beginPath(); g.ellipse(x + k * s * 0.9, y + Math.abs(k) * s * 0.2, s, s * 0.6, 0, 0, 7); g.fill(); } }
    else { g.fillStyle = PAL.butter; g.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + t, rr = k % 2 ? s * 0.16 : s * 0.5; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
  }
  if (S.frenzy) {                    // wind streaks
    g.strokeStyle = PAL.ink; g.lineWidth = 3;
    g.globalAlpha = 0.9; g.fillStyle = PAL.butter; g.textAlign = 'center'; g.textBaseline = 'top'; g.font = `600 ${Math.round(24 + 3 * Math.sin(t * 10))}px ${FONT}`; g.fillText('Frenzy: double height', (x0 + W) / 2, H - 62);
    for (let i = 0; i < 12; i++) { const x = W * 1.2 - ((t * W * (0.7 + hash(i)) + hash(i + 40) * W * 1.4) % (W * 1.4)), y = TOP + 20 + hash(i + 80) * (H - TOP - 40); g.globalAlpha = 0.12 + 0.2 * hash(i + 5); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 70 + 110 * hash(i + 60), y); g.stroke(); }
  }
  g.globalAlpha = 1;
}

function chevrons(g, x, y, s, ang) { g.save(); g.translate(x, y); g.rotate(ang); g.beginPath(); for (const k of [0, 0.6]) { g.moveTo(-s * 0.55, s * (0.3 - k)); g.lineTo(0, -s * (0.25 + k)); g.lineTo(s * 0.55, s * (0.3 - k)); } g.stroke(); g.restore(); }

function drawHold(g, b, col, t) {
  const r = b.r * ease.back(b.age / 0.18), c = b.kind === 'jump' ? PAL.butter : b.kind === 'far' ? PAL.lilac : col;
  g.fillStyle = c; g.globalAlpha = 0.25; g.beginPath(); g.arc(b.x, b.y, r * (1.5 + 0.12 * Math.sin(t * 9 + b.x)), 0, 7); g.fill();
  g.globalAlpha = 1; g.beginPath(); g.ellipse(b.x, b.y, r, r * 0.88, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(b.x - r * 0.35, b.y - r * 0.42, r * 0.3, r * 0.16, -0.6, 0, 7); g.fill();
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = PAL.ink; g.lineWidth = Math.max(3, r * 0.1); g.beginPath(); g.ellipse(b.x, b.y, r, r * 0.88, 0, 0, 7); g.stroke();
  g.strokeStyle = PAL.night; g.lineWidth = Math.max(4, r * 0.16);
  if (b.kind === 'normal') { g.globalAlpha = 0.55; g.beginPath(); g.arc(b.x, b.y - r * 0.05, r * 0.42, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); g.globalAlpha = 1; }
  else chevrons(g, b.x, b.y + r * 0.12, r * 0.62, b.kind === 'jump' ? 0 : b.side * Math.PI / 2);
  if (b.kind === 'jump') {           // spring arrow above: jump for it
    const y = b.y - r * 1.7 - Math.abs(Math.sin(t * 7)) * r * 0.35; g.strokeStyle = PAL.butter; g.lineWidth = Math.max(5, r * 0.18); chevrons(g, b.x, y, r * 0.7, 0);
  } else if (b.kind === 'far') { g.strokeStyle = PAL.lilac; g.lineWidth = Math.max(5, r * 0.18); chevrons(g, b.x + b.side * (r * 1.7 + Math.abs(Math.sin(t * 7)) * r * 0.3), b.y, r * 0.6, b.side * Math.PI / 2); }
}

function drawFive(g, hf, t) {
  const r = hf.r * ease.back(hf.age / 0.25), fade = clamp(6 - hf.age, 0, 1);
  g.globalAlpha = 0.22 * fade; g.fillStyle = PAL.butter; g.beginPath(); g.arc(hf.x, hf.y, r * (1.5 + 0.15 * Math.sin(t * 8)), 0, 7); g.fill();
  hf.touch.forEach((tt, i) => {       // each half lights up in its player's colour when touched
    g.globalAlpha = fade * (S.t - tt < 1 ? 1 : 0.45); g.fillStyle = PLAYER_COLORS[i]; g.beginPath(); g.arc(hf.x, hf.y, r, Math.PI * (i ? -0.5 : 0.5), Math.PI * (i ? 0.5 : 1.5)); g.fill();
  });
  g.globalAlpha = fade; g.strokeStyle = PAL.ink; g.lineWidth = 4; g.beginPath(); g.arc(hf.x, hf.y, r, 0, 7); g.stroke();
  g.fillStyle = PAL.night; g.font = `600 ${Math.round(r * 0.5)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('High', hf.x, hf.y - r * 0.24); g.fillText('five', hf.x, hf.y + r * 0.26); g.globalAlpha = 1;
}

function drawSnow(api, g, sn, t) {
  const R = sn.sw * 0.55, w = sn.sw * 0.95, warn = sn.t < WARN;
  if (sn.t < WARN + FALL) {          // lane warning: soft band, moving arrows, bold word
    g.globalAlpha = 0.13 + 0.06 * Math.sin(t * 10); g.fillStyle = PAL.rose; g.fillRect(sn.x - w, TOP, w * 2, api.H - TOP);
    g.globalAlpha = 0.8; g.strokeStyle = PAL.rose; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let k = 0; k < 3; k++) chevrons(g, sn.x, TOP + 60 + ((t * 260 + k * 90) % 270), 26, Math.PI);
    g.globalAlpha = 1; g.font = `600 ${Math.round(clamp(sn.sw * 0.5, 34, 64))}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(16,24,34,.6)'; g.strokeText('Duck!', sn.x, sn.hy + sn.sw * 2.2); g.fillStyle = PAL.butter; g.fillText('Duck!', sn.x, sn.hy + sn.sw * 2.2);
  }
  if (warn || sn.hit) return;
  const y = lerp(TOP - R, sn.hy, (sn.t - WARN) / FALL), a = t * 9;
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(sn.x, y, R, 0, 7); g.fill();
  g.fillStyle = '#c9d6e4'; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(sn.x + Math.cos(a + k * 2.1) * R * 0.5, y + Math.sin(a + k * 2.1) * R * 0.5, R * 0.2, 0, 7); g.fill(); }
}

function drawMeter(api, g, c, t) {   // tempo bar under each player, with the multiplier
  const p = panel(api), w = clamp(c.sw * 1.6, 120, 200), two = S.C.length > 1, mid = (p.px + p.pw + api.W) / 2, y = api.H - 92, m = multOf(c);
  const x = clamp(c.x, two && c.i ? mid + w / 2 + 10 : p.px + p.pw + w / 2 + 16, two && !c.i ? mid - w / 2 - 80 : api.W - w / 2 - 80);
  g.lineCap = 'round'; g.lineWidth = 16; g.strokeStyle = 'rgba(22,34,47,.7)'; g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.stroke();
  if (c.tempo > 0.02) { g.lineWidth = 10; g.strokeStyle = m > 2 ? PAL.butter : c.col; g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x - w / 2 + w * c.tempo, y); g.stroke(); }
  g.fillStyle = PAL.night; for (const k of [1 / 3, 2 / 3]) g.fillRect(x - w / 2 + w * k - 1.5, y - 5, 3, 10);
  const s = 26 + m * 5 + (m > 1 ? Math.sin(t * 12) * 2 : 0); g.font = `600 ${Math.round(s)}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(16,24,34,.6)'; g.strokeText('x' + m, x + w / 2 + 14, y); g.fillStyle = m > 2 ? PAL.butter : m > 1 ? PAL.rose : PAL.ink; g.fillText('x' + m, x + w / 2 + 14, y);
}

function drawClimber(g, c, x, y, s, t) {
  const m = multOf(c), up = ease.out(c.grabT / 0.22), hit = c.hitT < 0.8, arm = -c.side;
  if (m > 1) {                        // flames, and speed lines at the top tempo
    for (const j of [-1, 0, 1]) {
      const fh = s * (0.7 + 0.35 * m) * (0.75 + 0.25 * Math.sin(t * 23 + j * 2 + c.i)) * (j ? 0.7 : 1), fx = x + j * s * 0.38, fy = y + s * 0.4;
      g.fillStyle = j ? PAL.rose : PAL.butter; g.beginPath(); g.moveTo(fx - s * 0.3, fy); g.quadraticCurveTo(fx, fy + fh * 1.6, fx + s * 0.3, fy); g.fill();
    }
    if (m > 2) { g.strokeStyle = PAL.ink; g.globalAlpha = 0.6; g.lineWidth = 2.5; for (const j of [-1, 1]) { const o = ((t * 3 + j) % 1) * s; g.beginPath(); g.moveTo(x + j * s * 0.95, y + o); g.lineTo(x + j * s * 0.95, y + o + s * 1.1); g.stroke(); } g.globalAlpha = 1; }
  }
  g.save(); g.translate(x + (hit ? Math.sin(t * 40) * 3 : 0), y); if (hit) g.rotate(Math.sin(t * 30) * 0.25);
  g.lineCap = 'round'; g.strokeStyle = c.col; g.lineWidth = s * 0.28;
  g.beginPath(); g.moveTo(arm * s * 0.4, -s * 0.3); g.lineTo(arm * s * 0.85, -s * (0.75 + 0.6 * (1 - up)));     // the arm that just grabbed pulls down
  g.moveTo(-arm * s * 0.4, -s * 0.3); g.lineTo(-arm * s * 0.9, -s * (0.75 + 0.6 * up));                         // the other reaches up
  g.moveTo(-s * 0.25, s * 0.45); g.lineTo(-s * 0.45, s * 0.95); g.moveTo(s * 0.25, s * 0.45); g.lineTo(s * 0.45, s * 0.95); g.stroke();
  g.fillStyle = c.col; g.beginPath(); g.ellipse(0, 0, s * 0.55, s * 0.62, 0, 0, 7); g.fill();
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(0, -s * 0.85, s * 0.42, 0, 7); g.fill();
  g.fillStyle = c.col; g.beginPath(); g.arc(0, -s * 0.95, s * 0.44, Math.PI, 0); g.fill();                        // helmet
  g.fillStyle = PAL.night; for (const j of [-1, 1]) { g.beginPath(); g.arc(j * s * 0.16, -s * 0.78, s * 0.07, 0, 7); g.fill(); }
  g.restore();
}

function drawPanel(api, g, t) {      // the mountain: a scrolling window around the climbers
  const { px, py, pw, ph } = panel(api), yOf = a => py + ph * 0.6 - (a - S.view) * ph / 120, a0 = S.view - 52, a1 = S.view + 76, wallW = pw * 0.8;
  g.save(); g.beginPath(); g.moveTo(px + 18, py); g.arcTo(px + pw, py, px + pw, py + ph, 18); g.arcTo(px + pw, py + ph, px, py + ph, 18); g.arcTo(px, py + ph, px, py, 18); g.arcTo(px, py, px + pw, py, 18); g.closePath(); g.clip();
  g.fillStyle = `rgb(${tintAt(S.view)})`; g.fillRect(px, py, pw, ph);
  g.fillStyle = 'rgba(246,241,231,.5)'; for (let k = Math.floor(a0 / 9); k < a1 / 9; k++) { g.beginPath(); g.arc(px + pw * (0.84 + 0.14 * hash(k + 500)), yOf(k * 9 + 4), 1.5, 0, 7); g.fill(); }
  // rock face with a jagged edge, coloured by altitude zone
  g.save(); g.beginPath(); g.moveTo(px, yOf(Math.max(a0, -30)));
  for (let k = Math.floor(a0 / 8); k * 8 <= Math.min(a1, SUMMIT); k++) g.lineTo(px + wallW * (0.82 + 0.18 * hash(k)), yOf(Math.max(k * 8, -30)));
  g.lineTo(px + wallW * 0.86, yOf(Math.min(a1, SUMMIT))); g.lineTo(px, yOf(Math.min(a1, SUMMIT))); g.closePath(); g.clip();
  ZONES.forEach((z, i) => { const top = ZONES[i + 1] ? ZONES[i + 1].at : SUMMIT + 5, lo = i ? z.at : -40; if (top < a0 || lo > a1) return; g.fillStyle = z.wall; g.fillRect(px, yOf(top), pw, yOf(lo) - yOf(top) + 1); });
  for (let k = Math.floor(a0 / 8); k < a1 / 8; k++) {     // small details: trees, cracks, snow, mist, sparkles
    const a = k * 8 + 4, zi = zoneAt(a), z = ZONES[zi], x = px + wallW * (0.08 + 0.66 * hash(k + 200)), y = yOf(a), s = pw * 0.05;
    if (a < 0 || a > SUMMIT) continue; g.fillStyle = g.strokeStyle = z.dark; g.lineWidth = 2.5;
    if (zi === 0) { g.beginPath(); g.moveTo(x, y - s * 1.6); g.lineTo(x - s, y + s * 0.6); g.lineTo(x + s, y + s * 0.6); g.fill(); }
    else if (zi === 1) { g.beginPath(); g.moveTo(x - s, y - s * 0.6); g.lineTo(x, y); g.lineTo(x + s * 0.8, y + s * 0.2); g.stroke(); }
    else if (zi === 2) { g.fillStyle = PAL.ink; g.beginPath(); g.ellipse(x, y, s * 1.3, s * 0.5, 0, 0, 7); g.fill(); }
    else if (zi === 3) { g.globalAlpha = 0.5; g.fillStyle = PAL.ink; g.beginPath(); g.ellipse(x, y, s * 2.2, s * 0.7, 0, 0, 7); g.fill(); g.globalAlpha = 1; }
    else { g.fillStyle = PAL.butter; g.beginPath(); g.arc(x, y, s * 0.3, 0, 7); g.fill(); }
  }
  g.textAlign = 'left'; g.textBaseline = 'bottom'; g.font = `600 ${Math.round(pw * 0.085)}px ${FONT}`;
  for (let a = Math.max(50, Math.ceil(a0 / 50) * 50); a <= Math.min(a1, SUMMIT - 50); a += 50) {     // ledges with altitude markers
    const y = yOf(a); g.fillStyle = ZONES[zoneAt(a)].dark; g.fillRect(px, y, wallW, 4);
    if (a % 100 === 0) { g.fillStyle = PAL.night; g.globalAlpha = 0.75; g.fillText(a + ' m', px + 7, y - 2); g.globalAlpha = 1; }
  }
  g.restore();
  for (let a = Math.max(100, Math.ceil(a0 / 100) * 100); a <= Math.min(a1, SUMMIT - 100); a += 100) {   // an animal cheers at every 100 m ledge
    const zi = zoneAt(a), near = S.C.some(c => Math.abs(c.dh - a) < 35), s = pw * 0.065, x = px + wallW * 0.8, y = yOf(a) - s - (near ? Math.abs(Math.sin(t * 9 + a)) * s * 0.9 : 0);
    g.fillStyle = g.strokeStyle = ZONES[zi].pet; g.lineCap = 'round'; g.lineWidth = s * 0.34;
    g.beginPath(); for (const j of [-1, 1]) { g.moveTo(x + j * s * 0.45, y - s * 0.6); g.lineTo(x + j * s * (zi % 2 ? 0.9 : 0.55), y - s * 1.7); if (near) { g.moveTo(x + j * s * 0.8, y); g.lineTo(x + j * s * 1.5, y - s * 0.9); } } g.stroke();
    g.beginPath(); g.ellipse(x, y, s, s * 1.05, 0, 0, 7); g.fill();
    g.fillStyle = PAL.night; for (const j of [-1, 1]) { g.beginPath(); g.arc(x + j * s * 0.35, y - s * 0.2, s * 0.14, 0, 7); g.fill(); }
  }
  const ys = yOf(SUMMIT);
  if (ys > py - 80) {                  // summit flag: rises and waves once the team is on top
    const fx = px + wallW * 0.45, k = S.summit ? ease.out(S.sumT / 0.8) : 0.25, top = ys - pw * 0.5, fy = lerp(ys - pw * 0.18, top, k), wv = Math.sin(t * (S.summit ? 10 : 3)) * pw * 0.03;
    g.strokeStyle = PAL.ink; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(fx, ys); g.lineTo(fx, top); g.stroke();
    g.fillStyle = PAL.butter; g.beginPath(); g.moveTo(fx, fy); g.quadraticCurveTo(fx + pw * 0.14, fy + wv, fx + pw * 0.28, fy + pw * 0.07 + wv); g.quadraticCurveTo(fx + pw * 0.14, fy + pw * 0.1 - wv, fx, fy + pw * 0.15); g.fill();
  }
  const n = S.C.length, s = pw * 0.12, lane = c => px + wallW * (n > 1 ? (c.i ? 0.52 : 0.22) : 0.36);
  if (n > 1) {                         // the rope goes taut and glows when it is doing the pulling
    const [a, b] = S.C, pull = S.ropeT < 0.35; g.strokeStyle = pull ? PAL.butter : PAL.ink; g.lineWidth = pull ? 4 : 2.5; g.globalAlpha = 0.9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(lane(a), yOf(a.dh)); g.quadraticCurveTo((lane(a) + lane(b)) / 2, Math.max(yOf(a.dh), yOf(b.dh)) + (pull ? 2 : s * 0.9), lane(b), yOf(b.dh)); g.stroke(); g.globalAlpha = 1;
  }
  for (const c of S.C) drawClimber(g, c, lane(c), yOf(c.dh), s, t);
  const sn = S.snow;
  if (sn && sn.t > WARN * 0.5 && !sn.hit && S.C[sn.i]) { const c = S.C[sn.i], u = (sn.t - WARN * 0.5) / (WARN * 0.5 + FALL); g.fillStyle = PAL.ink; g.beginPath(); g.arc(lane(c), lerp(py - 10, yOf(c.dh) - s, u), s * 0.6, 0, 7); g.fill(); }
  // whole-mountain progress strip on the right edge
  const bx = px + pw - 12, bt = py + 14, bh = ph - 28;
  ZONES.forEach((z, i) => { const top = ZONES[i + 1] ? ZONES[i + 1].at : SUMMIT; g.fillStyle = z.wall; g.fillRect(bx, bt + bh * (1 - top / SUMMIT), 6, bh * (top - z.at) / SUMMIT + 1); });
  for (const c of S.C) { g.fillStyle = c.col; g.strokeStyle = PAL.night; g.lineWidth = 2; g.beginPath(); g.arc(bx + 3, bt + bh * (1 - c.dh / SUMMIT), 6, 0, 7); g.fill(); g.stroke(); }
  g.restore();
  g.strokeStyle = 'rgba(246,241,231,.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(px + 18, py); g.arcTo(px + pw, py, px + pw, py + ph, 18); g.arcTo(px + pw, py + ph, px, py + ph, 18); g.arcTo(px, py + ph, px, py, 18); g.arcTo(px, py, px + pw, py, 18); g.closePath(); g.stroke();
}

function draw(api, g) {
  if (!S) return;
  const t = api.time / 1000, tint = tintAt(S.view);
  if (!api.drawCamera(0.5, tint)) { api.layer('mountain-climb-bg', scene); g.fillStyle = `rgba(${tint},.55)`; g.fillRect(0, 0, api.W, api.H); }
  drawWorld(api, g, t);
  if (S.snow) drawSnow(api, g, S.snow, t);
  if (api.mode === 'camera') for (const p of api.players) api.drawBuddy(p);
  if (api.phase === 'play') { for (const c of S.C) if (c.hold) drawHold(g, c.hold, c.col, t); if (S.five) drawFive(g, S.five, t); }
  if (api.mode === 'mouse') for (const h of api.hands()) api.drawHand(h);
  for (const c of S.C) drawMeter(api, g, c, t);
  drawPanel(api, g, t);
}

runGame({
  id: 'mountain-climb',
  title: 'Mountain Climb',
  how: 'Race to the summit. Slap the glowing holds, left, right, left, right, as fast as you can to build tempo. Jump for the arrow holds, and duck when a snowball comes.',
  note: 'Stand about two big steps back so you can reach high, and clear the floor around you. Two climbers are roped together and share one height. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: true, music: 'bounce',
  start, update, draw,
});

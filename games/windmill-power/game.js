// Windmill Power: big arm movements generate power that switches on a funfair at night, one ride per stage.
import { runGame, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const TAU = Math.PI * 2, TOP = 64;
const STAGE = 12, READY = 2, FIN_AT = 60, ROUND = 75;      // five 12 s stages (2 s rest + 10 s power), then a 15 s finale
const CAP = 10, DRAIN = 0.7, TRICKLE = 0.22;               // gauge size in power units, drain per idle second, energy trickle
const WT = [1, 1.6, 2.2, 0.6, 1.3];                        // power per arm turn, pump stroke, jump, running step, twist
const MOVES = ['Windmill', 'Pump', 'Star jump', 'Run', 'Twist', 'Power everything'];
const RIDES = ['Ferris wheel', 'Carousel', 'Rocket ride', 'Swing ride', 'Fireworks tower'];
const BULBS = [16, 9, 9, 8, 10];
let S = null;

// ---------- movement detectors (pure: no engine or DOM access, so they can be unit-tested) ----------
const newSide = () => ({ a: null, run: 0, back: 0, paid: 0, y: null, vy: 0, h: 0 });
const newMotion = () => ({ L: newSide(), R: newSide(), pumpUp: false, pumpH: 0, runS: 0, twDir: 1, twExt: null, twX: 0, blade: 0, acc: 0, kick: 0, hop: 0 });

// q = { sw, cx, energy, jumped, L, R } with L/R = { sx, sy, wx, wy } (shoulder and wrist, pixels) or null when unseen.
// Returns reps credited this frame per move: [arm turns, pump strokes, jumps, running steps, twists].
function sense(m, q, dt) {
  const r = [0, 0, 0, 0, 0]; let hs = 0, xs = 0, n = 0;
  for (const k of ['L', 'R']) {
    const s = m[k], j = q[k];
    if (!j) { s.y = null; s.vy *= 0.8; continue; }
    const dx = (j.wx - j.sx) / q.sw, dy = (j.wy - j.sy) / q.sw;
    // 1. Windmill: signed angle swept by the wrist around its own shoulder, counted once it keeps one direction.
    if (Math.hypot(dx, dy) > 0.6) {
      const a = Math.atan2(dy, dx);
      if (s.a !== null) {
        let d = a - s.a; d -= Math.round(d / TAU) * TAU;
        // A forward (sideways-on) arm circle looks like a line through the shoulder: treat the flip as half a turn.
        if (Math.abs(d) > 2.4) d = Math.abs(d) * (Math.sign(s.run) || 1);
        if (d * s.run < 0) { s.back += Math.abs(d); s.run += d; if (s.back > 0.7) { s.run = d; s.back = 0; s.paid = 0; } }
        else { s.run += d; s.back = Math.max(0, s.back - Math.abs(d)); }
        const A = Math.abs(s.run); if (A > 2.2 && A > s.paid) { r[0] += (A - s.paid) / TAU; s.paid = A; }
        if (k === 'R' || !q.R) m.blade += k === 'R' ? d : -d;
      }
      s.a = a;
    }
    const y = -dy; if (s.y !== null && dt > 0) s.vy += ((y - s.y) / dt - s.vy) * 0.5; s.y = y; s.h = y;
    hs += y; xs += (j.wx - q.cx) / q.sw; n++;
  }
  if (n) {
    // 2. Pump: mean wrist height above the shoulders; up past the head and back down is one stroke.
    const h = m.pumpH = hs / n;
    if (!m.pumpUp && h > 0.85) { m.pumpUp = true; r[1] += 0.5; } else if (m.pumpUp && h < 0.35) { m.pumpUp = false; r[1] += 0.5; }
    // 5. Twist: reversals of the mean wrist x across the body with more than 0.8 shoulder widths of travel.
    const x = m.twX = xs / n;
    if (m.twExt === null) m.twExt = x;
    else if ((x - m.twExt) * m.twDir > 0) m.twExt = x;
    else if ((m.twExt - x) * m.twDir > 0.8) { m.twDir = -m.twDir; m.twExt = x; r[4] += 1; }
  }
  // 3. Star jump: the engine's jump event, worth more with both hands high and wide.
  if (q.jumped) {
    const L = q.L, R = q.R;
    r[2] += L && R && L.wy < L.sy && R.wy < R.sy && Math.abs(L.wx - R.wx) > 1.6 * q.sw ? 1.4 : 1;
  }
  // 4. Run: left and right arms moving in opposite vertical directions; each swap is a step. Energy is the fallback.
  const dv = m.L.vy - m.R.vy;
  if (dv > 1.5 && m.runS <= 0) { m.runS = 1; r[3] += 1; } else if (dv < -1.5 && m.runS >= 0) { m.runS = -1; r[3] += 1; }
  r[3] += Math.max(0, Math.min(q.energy, 3) - 1) * 0.6 * dt;
  return r;
}
export { sense, newMotion, WT, TRICKLE };

// ---------- game ----------
function start(api) {
  S = { t: 0, seg: -1, ready: true, on: [false, false, false, false, false], gauge: 0, cap: CAP, share: [0, 0], score: 0, mult: 1, combo: 0, low: 0, rate: 0,
    M: [newMotion(), newMotion()], mp: [{ x: 0, y: 0, s: 50 }, { x: 0, y: 0, s: 50 }], sparks: [], lastRep: [-9, -9], syncT: -9, tone: 0, fwT: 0,
    onT: [-9, -9, -9, -9, -9], over: false, mouse: { x: null, y: 0, e: 0, down: false }, popT: 9 };
}
const bodies = api => api.mode === 'mouse' ? 1 : Math.min(api.players.length, 2);
const fair = api => { const u = Math.min(api.H * 0.1, api.W * 0.07); return { u, gy: Math.max(api.H * 0.38, TOP + 2.75 * u) }; };
const rideX = (api, i) => api.W * (0.1 + 0.2 * i);

function pose(p) {
  const P = p.joints, pick = (s, w, e) => { const a = P[w].v > 0.5 ? P[w] : P[e].v > 0.5 ? P[e] : null; return a && P[s].v > 0.3 ? { sx: P[s].x, sy: P[s].y, wx: a.x, wy: a.y } : null; };
  return { sw: p.sw, cx: p.cx, energy: p.energy || 0, jumped: !!p.jumped, L: pick(11, 15, 13), R: pick(12, 16, 14) };
}
// Mouse play: the pointer is one wrist swinging around a shoulder in the middle of the screen; a click is a jump.
function mousePose(api, dt) {
  const { W, H } = api, pt = api.pointer, mo = S.mouse, sw = H * 0.14, q = { sw, cx: W / 2, energy: 0, jumped: false, L: null, R: null };
  if (!pt) return q;
  if (mo.x !== null && dt > 0) mo.e = lerp(mo.e, Math.hypot(pt.x - mo.x, pt.y - mo.y) / dt / sw, Math.min(1, dt / 0.4));
  q.jumped = pt.down && !mo.down; mo.down = pt.down; mo.x = pt.x; mo.y = pt.y; q.energy = mo.e;
  q.R = { sx: W / 2, sy: H * 0.58, wx: pt.x, wy: pt.y }; return q;
}
// Where a player's machine stands: beside them, on the outer side when two play.
function spot(api, i, n) {
  const { W, H } = api, o = S.mp[i];
  if (api.mode === 'mouse') { o.x = W * 0.78; o.y = H * 0.58; o.s = H * 0.085; return o; }
  const p = api.players[i], side = n > 1 ? (i === 0 ? -1 : 1) : 1;
  o.s = clamp(p.sw * 0.6, 36, 90); o.x = clamp(p.cx + side * 2.5 * p.sw, W * 0.07, W * 0.93); o.y = clamp(p.cy, H * 0.47, H * 0.68); return o;
}
const colorOf = (api, i) => api.mode === 'mouse' ? PLAYER_COLORS[0] : api.players[i]?.color || PLAYER_COLORS[i];

function rep(api, i, n, tgt, fin) {
  const { W, H } = api, f = fair(api), col = colorOf(api, i), o = S.mp[i], m = S.M[i];
  m.kick = 1; S.tone = (S.tone + 1) % 16; api.sfx.tone(S.tone < 9 ? S.tone : 16 - S.tone, 0.22, 0.09);
  if (S.sparks.length < 30) S.sparks.push({ i, u: 0, tx: rideX(api, tgt < 0 ? 2 : tgt), big: false });
  api.fx.ring(o.x, o.y, col, o.s * 0.9);
  if (n > 1 && S.t - S.lastRep[1 - i] < 0.3 && S.t - S.syncT > 0.7) {      // both players in the same beat window
    S.syncT = S.t; S.score += 15 * S.mult * (fin ? 2 : 1); api.sfx.hit();
    for (const sp of S.sparks) if (sp.u < 0.15) sp.big = true;
    api.fx.text(W / 2, H * 0.47, 'Sync +' + 15 * S.mult * (fin ? 2 : 1), PAL.butter, 34);
  }
  S.lastRep[i] = S.t;
  if (fin) { const k = Math.floor(rand(0, 5)); api.fx.burst(rideX(api, k) + rand(-30, 30), f.gy - f.u * rand(2.4, 3), [PAL.butter, PAL.rose, PAL.sky, PAL.mint, PAL.lilac][k], 9, 5); }
}

function switchOn(api, i) {
  const f = fair(api), x = rideX(api, i);
  S.on[i] = true; S.onT[i] = S.t; S.score += 100; S.gauge = S.cap; S.popT = 0;
  api.sfx.fanfare(); api.fx.shake(8); api.fx.confetti(x, f.gy - f.u * 1.2, 30); api.fx.confetti(api.W / 2, api.H * 0.86, 14);
  api.fx.ring(x, f.gy - f.u * 1.2, PAL.butter, f.u * 1.6); api.fx.text(x, f.gy + f.u * 0.5, RIDES[i] + ' on', PAL.butter, 30);
}

function update(api, dt, now) {
  const { W, H } = api; S.t += dt;
  const fin = S.t >= FIN_AT, seg = fin ? 5 : Math.floor(S.t / STAGE), local = S.t - seg * STAGE, ready = local < (fin ? 1.5 : READY), n = bodies(api);
  if (seg !== S.seg) {
    S.seg = seg; S.gauge = 0; S.share[0] = S.share[1] = 0; S.cap = CAP * (n > 1 ? 1.6 : 1); api.sfx.whoosh();
    if (fin) api.fx.text(W / 2, H * 0.3, 'Finale: double sparks', PAL.butter, 40);
  }
  if (ready !== S.ready) { S.ready = ready; if (!ready) { api.sfx.tone(7, 0.3, 0.1); api.sfx.tone(9, 0.4, 0.1, 0.1); } }
  const tgt = fin ? S.on.indexOf(false) : seg, filling = tgt >= 0 && !S.on[tgt];
  let total = 0; S.popT += dt;
  for (let i = 0; i < n; i++) {
    const m = S.M[i], q = api.mode === 'mouse' ? mousePose(api, dt) : pose(api.players[i]), r = sense(m, q, dt);
    spot(api, i, n); m.kick = Math.max(0, m.kick - dt * 4); m.hop = q.jumped ? 1 : Math.max(0, m.hop - dt * 2.4);
    if (ready) continue;                                       // short rest: machines still follow the body, nothing counts
    let pw = fin ? Math.max(r[0] * WT[0], r[1] * WT[1], r[2] * WT[2], r[3] * WT[3], r[4] * WT[4]) : r[seg] * WT[seg];
    pw += TRICKLE * Math.min(q.energy, 3) * dt;                // moving at all always gives a little
    if (fin) m.blade += pw * 1.6;
    total += pw; S.share[i] += pw; m.acc += pw;
    while (m.acc >= 1) { m.acc -= 1; rep(api, i, n, tgt, fin); }
  }
  if (!ready) {
    const per = n > 1 ? 1.5 : 1;
    S.rate = lerp(S.rate, total / Math.max(dt, 1e-3), Math.min(1, dt / 0.5));
    S.score += total * 10 * S.mult * (fin ? 2 : 1) * (filling ? 1 : 1.5);   // power after switch-on is banked as bonus sparks
    if (filling || fin) {
      S.gauge += total; if (S.rate < 0.3 * per) S.gauge = Math.max(0, S.gauge - DRAIN * dt);
      if (S.gauge >= S.cap) {
        if (filling) { switchOn(api, tgt); if (fin) { S.gauge = 0; S.share[0] = S.share[1] = 0; } }
        else { S.gauge = 0; S.share[0] = S.share[1] = 0; S.score += 100; S.popT = 0; api.sfx.great(); api.fx.confetti(W / 2, H * 0.8, 28); api.fx.text(W / 2, H * 0.72, 'Mega burst +100', PAL.butter, 36); }
      }
    }
    // Overdrive: seconds in a row above the power threshold raise the multiplier; slacking for a moment drops it.
    if (S.rate > 1.0 * per) { S.combo += dt; S.low = 0; } else if ((S.low += dt) > 1.2 && S.combo > 0) { if (S.mult > 1) api.sfx.bad(); S.combo = 0; }
    const mult = Math.min(4, 1 + Math.floor(S.combo / 2.5));
    if (mult > S.mult) { api.sfx.whoosh(); api.fx.text(W * 0.9, H * 0.72, 'Overdrive x' + mult, PAL.butter, 30); }
    S.mult = mult;
  }
  const f = fair(api);
  for (const sp of S.sparks) {
    sp.u += dt * 1.7;
    if (sp.u >= 1) { api.fx.burst(sp.tx, f.gy - f.u * 0.3, sp.big ? PAL.ink : colorOf(api, sp.i), sp.big ? 8 : 4, sp.big ? 6 : 4); if (sp.big) api.fx.ring(sp.tx, f.gy - f.u, PAL.butter, f.u); }
  }
  S.sparks = S.sparks.filter(sp => sp.u < 1);
  if ((S.on[4] || fin) && (S.fwT -= dt) <= 0) {                // the fireworks tower keeps firing once it is on
    S.fwT = fin ? 0.45 : 0.8; api.fx.burst(rideX(api, 4) + rand(-f.u, f.u) * 0.6, f.gy - f.u * rand(2.5, 3.1), [PAL.rose, PAL.butter, PAL.sky][Math.floor(rand(0, 3))], 10, 5);
  }
  api.hud({ Sparks: Math.round(S.score), Stage: fin ? 'Finale' : `${seg + 1}/5`, Time: Math.max(0, Math.ceil(ROUND - S.t)) });
  if (S.t >= ROUND && !S.over) {
    S.over = true; const k = S.on.filter(Boolean).length;
    api.end(Math.round(S.score), `You switched on ${k} of 5 rides and made ${Math.round(S.score)} sparks.`, k >= 5 ? 3 : k >= 3 ? 2 : 1);
  }
}

// ---------- drawing ----------
function sky(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#101a27'); gr.addColorStop(0.45, PAL.dusk); gr.addColorStop(1, '#2b3d55');
  g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = PAL.ink;
  for (let i = 0; i < 40; i++) { const a = Math.sin(i * 91.7) * 0.5 + 0.5, b = Math.sin(i * 47.3 + 2) * 0.5 + 0.5; g.globalAlpha = 0.2 + 0.4 * b; g.beginPath(); g.arc(W * (0.02 + 0.96 * a), TOP + H * 0.3 * b, 1 + 1.4 * a, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
// Static silhouettes of the fairground: ground strip, tents and a fence. The rides themselves are drawn live.
function ground(g, W, H) {
  const u = Math.min(H * 0.1, W * 0.07), gy = Math.max(H * 0.38, TOP + 2.75 * u);
  g.fillStyle = '#111c29'; g.fillRect(0, gy, W, u * 0.16);
  for (let i = 0; i < 4; i++) {
    const x = W * (0.2 + 0.2 * i), w = u * 0.5, h = u * (0.55 + 0.15 * (i % 2));
    g.beginPath(); g.moveTo(x - w, gy); g.lineTo(x - w, gy - h * 0.5); g.lineTo(x, gy - h); g.lineTo(x + w, gy - h * 0.5); g.lineTo(x + w, gy); g.fill();
    g.fillRect(x - 1.5, gy - h - u * 0.2, 3, u * 0.2);
  }
  g.globalAlpha = 0.6; for (let x = W * 0.02; x < W; x += u * 0.28) g.fillRect(x, gy - u * 0.14, 3, u * 0.14); g.globalAlpha = 1;
}

let bI = 0, bN = 0, bT = 0, bRun = false, bCols = null, bR = 4;
function bulb(g, x, y) {
  const i = bI++;
  if (i >= bN) { g.fillStyle = 'rgba(246,241,231,.2)'; g.beginPath(); g.arc(x, y, bR * 0.6, 0, 7); g.fill(); return; }
  const tw = bRun ? 0.75 + 0.25 * Math.sin(bT * 7 + i * 2.1) : 1;
  g.fillStyle = bCols[i % bCols.length]; g.globalAlpha = 0.22; g.beginPath(); g.arc(x, y, bR * 2.3 * tw, 0, 7); g.fill();
  g.globalAlpha = 1; g.beginPath(); g.arc(x, y, bR * tw, 0, 7); g.fill();
}
function drawRide(g, i, x, gy, u, lit, run, t, cols) {
  bI = 0; bN = Math.round(lit * BULBS[i]); bT = t; bRun = run; bCols = cols; bR = Math.max(3, u * 0.075);
  const dark = run ? '#566b8c' : '#111c29'; g.strokeStyle = dark; g.fillStyle = dark; g.lineWidth = Math.max(3, u * 0.07); g.lineCap = 'round'; g.lineJoin = 'round';
  if (i === 0) {                                  // ferris wheel
    const cy = gy - 1.3 * u, a = run ? t * 0.7 : 0.2;
    g.beginPath(); g.moveTo(x - 0.6 * u, gy); g.lineTo(x, cy); g.lineTo(x + 0.6 * u, gy); g.stroke();
    g.beginPath(); g.arc(x, cy, u, 0, TAU);
    for (let k = 0; k < 8; k++) { g.moveTo(x, cy); g.lineTo(x + Math.cos(a + k * TAU / 8) * u, cy + Math.sin(a + k * TAU / 8) * u); }
    g.stroke();
    for (let k = 0; k < 8; k++) { g.fillStyle = run ? cols[k % cols.length] : dark; g.beginPath(); g.arc(x + Math.cos(a + k * TAU / 8) * u, cy + Math.sin(a + k * TAU / 8) * u + u * 0.14, u * 0.13, 0, 7); g.fill(); }
    for (let k = 0; k < 16; k++) bulb(g, x + Math.cos(a + (k + 0.5) * TAU / 16) * u, cy + Math.sin(a + (k + 0.5) * TAU / 16) * u);
  } else if (i === 1) {                           // carousel
    const w = 1.05 * u, top = gy - 1.6 * u, ey = top + 0.6 * u;
    g.fillRect(x - w, gy - 0.16 * u, 2 * w, 0.16 * u);
    g.beginPath(); g.moveTo(x - w * 1.12, ey); g.lineTo(x, top); g.lineTo(x + w * 1.12, ey); g.closePath(); g.fill();
    g.fillRect(x - 2, top - u * 0.25, 4, u * 0.25);
    for (let k = 0; k < 4; k++) {
      const px = x + (run ? Math.sin(t * 1.3 + k * TAU / 4) : (k - 1.5) / 1.8) * w * 0.85, py = gy - 0.62 * u + (run ? Math.sin(t * 5 + k * 1.7) * 0.14 * u : 0);
      g.beginPath(); g.moveTo(px, ey); g.lineTo(px, gy - 0.16 * u); g.stroke();
      g.fillStyle = run ? cols[k % cols.length] : dark; g.beginPath(); g.ellipse(px, py, u * 0.2, u * 0.12, 0, 0, 7); g.fill();
    }
    for (let k = 0; k < 9; k++) bulb(g, x - w * 1.12 + k * w * 0.28, ey);
  } else if (i === 2) {                           // rocket ride
    g.beginPath(); g.moveTo(x, gy); g.lineTo(x, gy - 2.1 * u); g.moveTo(x - 0.4 * u, gy); g.lineTo(x, gy - 0.7 * u); g.lineTo(x + 0.4 * u, gy); g.stroke();
    for (let k = 0; k < 3; k++) {
      const a = (run ? t * 1.7 : 0.6) + k * TAU / 3, ex = x + Math.cos(a) * 1.15 * u, ey = gy - 1.45 * u + Math.sin(a) * 0.2 * u - (run ? (0.5 + 0.5 * Math.sin(t * 1.1 + k * 2)) * 0.45 * u : 0), d = Math.sin(a) > 0 ? 1 : -1;
      g.strokeStyle = dark; g.beginPath(); g.moveTo(x, gy - 1.3 * u); g.lineTo(ex, ey); g.stroke();
      g.fillStyle = run ? cols[k % cols.length] : dark; g.beginPath(); g.ellipse(ex, ey, u * 0.26, u * 0.11, 0, 0, 7); g.fill();
      g.beginPath(); g.moveTo(ex - d * u * 0.2, ey - u * 0.11); g.lineTo(ex - d * u * 0.45, ey); g.lineTo(ex - d * u * 0.2, ey + u * 0.11); g.fill();
    }
    for (let k = 0; k < 9; k++) bulb(g, x, gy - 0.25 * u - k * 0.23 * u);
  } else if (i === 3) {                           // swing ride
    const ty = gy - 1.95 * u, out = run ? 0.5 * u : 0.04 * u;
    g.beginPath(); g.moveTo(x, gy); g.lineTo(x, ty); g.moveTo(x - 0.35 * u, gy); g.lineTo(x, gy - 0.5 * u); g.lineTo(x + 0.35 * u, gy); g.stroke();
    g.beginPath(); g.moveTo(x - 0.95 * u, ty); g.lineTo(x, ty - 0.45 * u); g.lineTo(x + 0.95 * u, ty); g.closePath(); g.fill();
    for (let k = 0; k < 6; k++) {
      const a = (run ? t * 1.9 : 0.3) + k * TAU / 6, c = Math.cos(a), hx = x + c * 0.8 * u, sx = x + c * (0.8 * u + out), sy = ty + (run ? 0.85 : 1.05) * u + Math.sin(a) * 0.08 * u;
      g.strokeStyle = dark; g.lineWidth = 2; g.beginPath(); g.moveTo(hx, ty); g.lineTo(sx, sy); g.stroke();
      g.fillStyle = run ? cols[k % cols.length] : dark; g.beginPath(); g.arc(sx, sy, u * 0.1, 0, 7); g.fill();
    }
    for (let k = 0; k < 8; k++) bulb(g, x - 0.9 * u + k * 1.8 * u / 7, ty);
  } else {                                        // fireworks tower
    g.beginPath(); g.moveTo(x - 0.38 * u, gy); g.lineTo(x - 0.14 * u, gy - 2.25 * u); g.lineTo(x + 0.14 * u, gy - 2.25 * u); g.lineTo(x + 0.38 * u, gy); g.closePath(); g.fill();
    g.beginPath(); g.arc(x, gy - 2.35 * u, u * 0.2, 0, 7); g.fill();
    for (let k = 0; k < 10; k++) bulb(g, x + (k % 2 ? 1 : -1) * 0.1 * u, gy - 0.22 * u - k * 0.21 * u);
  }
}

// The machine beside each player follows the real movement: blade angle, piston height, pedals, lever.
function drawMachine(g, k, o, m, col, t) {
  const { x, y } = o, s = o.s * (1 + 0.12 * m.kick), ink = PAL.ink, dk = '#16222f';
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.fillStyle = 'rgba(22,34,47,.55)'; g.beginPath(); g.arc(x, y, s * 1.25, 0, 7); g.fill();
  g.strokeStyle = PAL.stone; g.lineWidth = s * 0.14;
  if (k === 0 || k === 5) {
    g.beginPath(); g.moveTo(x, y + s); g.lineTo(x, y); g.stroke();
    g.strokeStyle = col; g.lineWidth = s * 0.24; g.beginPath();
    for (let b = 0; b < 4; b++) { const a = m.blade + b * TAU / 4; g.moveTo(x + Math.cos(a) * s * 0.2, y + Math.sin(a) * s * 0.2); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); }
    g.stroke(); g.fillStyle = ink; g.beginPath(); g.arc(x, y, s * 0.17, 0, 7); g.fill();
  } else if (k === 1) {
    const hy = y + s * 0.55 - clamp(m.pumpH, 0, 1.5) / 1.5 * s * 1.3;
    g.fillStyle = dk; g.strokeStyle = PAL.stone; g.beginPath(); g.rect(x - s * 0.45, y - s * 0.1, s * 0.9, s * 1.05); g.fill(); g.stroke();
    g.fillStyle = col; g.globalAlpha = 0.5; g.fillRect(x - s * 0.38, Math.max(hy, y - s * 0.03), s * 0.76, Math.max(0, y + s * 0.88 - Math.max(hy, y - s * 0.03))); g.globalAlpha = 1;
    g.strokeStyle = ink; g.lineWidth = s * 0.1; g.beginPath(); g.moveTo(x, hy); g.lineTo(x, hy - s * 0.5); g.stroke();
    g.strokeStyle = col; g.lineWidth = s * 0.2; g.beginPath(); g.moveTo(x - s * 0.5, hy - s * 0.5); g.lineTo(x + s * 0.5, hy - s * 0.5); g.moveTo(x - s * 0.36, hy); g.lineTo(x + s * 0.36, hy); g.stroke();
  } else if (k === 2) {
    const py = y + s * 0.35 - Math.sin(Math.min(1, m.hop) * Math.PI) * s * 0.9;
    g.lineWidth = s * 0.09; g.beginPath(); g.moveTo(x, y + s * 0.95);
    for (let z = 1; z <= 6; z++) g.lineTo(x + (z === 6 ? 0 : (z % 2 ? 1 : -1) * s * 0.32), lerp(y + s * 0.95, py, z / 6));
    g.stroke(); g.strokeStyle = col; g.lineWidth = s * 0.22; g.beginPath(); g.moveTo(x - s * 0.7, py); g.lineTo(x + s * 0.7, py); g.stroke();
    g.strokeStyle = PAL.stone; g.lineWidth = s * 0.16; g.beginPath(); g.moveTo(x - s * 0.6, y + s); g.lineTo(x + s * 0.6, y + s); g.stroke();
  } else if (k === 3) {
    for (const d of [-1, 1]) {
      const py = y + s * 0.2 - clamp(m[d < 0 ? 'L' : 'R'].h, -1, 1.2) * s * 0.55, px = x + d * s * 0.42;
      g.strokeStyle = PAL.stone; g.lineWidth = s * 0.1; g.beginPath(); g.moveTo(px, y + s); g.lineTo(px, py); g.stroke();
      g.strokeStyle = d < 0 ? col : ink; g.lineWidth = s * 0.24; g.beginPath(); g.moveTo(px - s * 0.26, py); g.lineTo(px + s * 0.26, py); g.stroke();
    }
    g.strokeStyle = PAL.stone; g.lineWidth = s * 0.16; g.beginPath(); g.moveTo(x - s * 0.8, y + s); g.lineTo(x + s * 0.8, y + s); g.stroke();
  } else {
    const a = clamp(m.twX, -1.6, 1.6) * 0.55, px = x + Math.sin(a) * s * 1.5, py = y + s * 0.8 - Math.cos(a) * s * 1.5;
    g.beginPath(); g.arc(x, y + s * 0.8, s * 0.6, Math.PI, 0); g.stroke();
    g.strokeStyle = ink; g.lineWidth = s * 0.13; g.beginPath(); g.moveTo(x, y + s * 0.8); g.lineTo(px, py); g.stroke();
    g.fillStyle = col; g.beginPath(); g.arc(px, py, s * 0.26, 0, 7); g.fill();
  }
}

// Animated stick figure showing the movement for a stage (5 = finale bolt).
function drawIcon(g, k, x, y, s, t, col) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (k === 5) { g.fillStyle = PAL.butter; g.beginPath(); for (const [a, b] of [[0.15, -0.8], [-0.45, 0.1], [-0.05, 0.1], [-0.2, 0.8], [0.45, -0.15], [0.05, -0.15]]) g.lineTo(x + a * s, y + b * s); g.closePath(); g.fill(); return; }
  const hop = k === 2 ? Math.abs(Math.sin(t * 5)) : 0, by = y - hop * s * 0.2, sy = by - s * 0.28, L = s * 0.52;
  g.strokeStyle = PAL.ink; g.lineWidth = s * 0.11; g.beginPath();
  g.moveTo(x, sy); g.lineTo(x, by + s * 0.3); g.moveTo(x - s * (0.14 + hop * 0.2), by + s * 0.75); g.lineTo(x, by + s * 0.3); g.lineTo(x + s * (0.14 + hop * 0.2), by + s * 0.75); g.stroke();
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(x, sy - s * 0.3, s * 0.17, 0, 7); g.fill();
  g.strokeStyle = col; g.beginPath();
  for (const d of [-1, 1]) {
    const sx = x + d * s * 0.13; let wx, wy;
    if (k === 0) { wx = sx + d * Math.cos(t * 5) * L; wy = sy + Math.sin(t * 5) * L; }
    else if (k === 1) { wx = sx + d * s * 0.1; wy = sy - L * (0.5 + 0.5 * Math.sin(t * 6)); }
    else if (k === 2) { const b = -0.7 + 1.6 * hop; wx = sx + d * Math.cos(b) * L; wy = sy - Math.sin(b) * L; }
    else if (k === 3) { wx = sx + d * s * 0.22; wy = sy + s * 0.12 - d * Math.sin(t * 10) * s * 0.3; }
    else { wx = x + Math.sin(t * 5) * L * 1.1 + d * s * 0.05; wy = sy + s * 0.2; }
    g.moveTo(sx, sy); g.lineTo(wx, wy);
  }
  g.stroke();
}

function drawGauge(api, g, n, fin, filling, t) {
  const { W, H } = api, x = W * 0.24, w = W * 0.52, h = Math.max(22, H * 0.042), y = H * 0.9, k = clamp(S.gauge / S.cap, 0, 1), pop = 1 - ease.out(S.popT / 0.5);
  g.fillStyle = 'rgba(22,34,47,.8)'; g.beginPath(); g.roundRect(x - 6, y - 6 - pop * 4, w + 12, h + 12 + pop * 8, h); g.fill();
  if (!filling && !fin) { g.fillStyle = PAL.butter; g.globalAlpha = 0.75 + 0.25 * Math.sin(t * 6); g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill(); g.globalAlpha = 1; }
  else if (k > 0.01) {
    const sum = S.share[0] + S.share[1] || 1, w0 = n > 1 ? w * k * S.share[0] / sum : w * k;
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.clip();
    g.fillStyle = n > 1 ? PLAYER_COLORS[0] : PAL.butter; g.fillRect(x, y, w0, h);
    if (n > 1) { g.fillStyle = PLAYER_COLORS[1]; g.fillRect(x + w0, y, w * k - w0, h); }
    g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(x, y + h * 0.15, w * k, h * 0.22); g.restore();
  }
  g.strokeStyle = 'rgba(22,34,47,.5)'; g.lineWidth = 2; g.beginPath(); for (let i = 1; i < 10; i++) { g.moveTo(x + w * i / 10, y + 3); g.lineTo(x + w * i / 10, y + h - 3); } g.stroke();
  drawIcon(g, 5, x - h * 1.1, y + h / 2, h * 1.1, t, PAL.butter);
  g.font = `600 ${Math.round(h * 0.72)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = (!filling && !fin) || k > 0.45 ? PAL.night : PAL.ink;
  g.fillText(!filling && !fin ? 'Bonus sparks' : fin && !filling ? 'Mega burst' : 'Power', x + w / 2, y + h / 2 + 1);
}

function draw(api, g) {
  if (!S) return;
  const { W, H } = api, t = api.time / 1000, n = bodies(api), fin = S.t >= FIN_AT, seg = clamp(S.seg, 0, 5), f = fair(api);
  const tgt = fin ? S.on.indexOf(false) : seg, filling = tgt >= 0 && !S.on[tgt], cols = n > 1 ? [PLAYER_COLORS[0], PLAYER_COLORS[1], PAL.butter] : [PAL.butter, PAL.mint, PAL.rose];
  if (!api.drawCamera(0.5)) api.layer('windmill-power-sky', sky);
  api.layer('windmill-power-ground', ground);
  for (let i = 0; i < 5; i++) drawRide(g, i, rideX(api, i), f.gy, f.u, S.on[i] ? 1 : i === tgt ? S.gauge / S.cap : 0, S.on[i] || fin, t, cols);
  if (tgt >= 0 && !fin) {                           // marker under the ride being powered
    const x = rideX(api, tgt); g.fillStyle = PAL.butter; g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5);
    g.beginPath(); g.moveTo(x - f.u * 0.22, f.gy + f.u * 0.5); g.lineTo(x, f.gy + f.u * 0.24); g.lineTo(x + f.u * 0.22, f.gy + f.u * 0.5); g.fill(); g.globalAlpha = 1;
  }
  if (S.mult > 1) {                                 // overdrive speed lines from the edges
    g.strokeStyle = PAL.butter; g.lineWidth = 3; g.lineCap = 'round'; g.globalAlpha = 0.3; g.beginPath();
    for (let i = 0; i < S.mult * 7; i++) {
      const a = i * 2.399, ph = (t * (1.2 + 0.2 * S.mult) + i * 0.37) % 1, r0 = 0.62 - ph * 0.14, r1 = r0 - 0.05 - 0.012 * S.mult;
      g.moveTo(W / 2 + Math.cos(a) * W * r0, H / 2 + Math.sin(a) * H * r0); g.lineTo(W / 2 + Math.cos(a) * W * r1, H / 2 + Math.sin(a) * H * r1);
    }
    g.stroke(); g.globalAlpha = 1;
  }
  const tx = rideX(api, tgt < 0 ? 2 : tgt), ty = f.gy - f.u * 0.1;
  for (let i = 0; i < n; i++) {                     // cable from each machine to the ride, sparks running along it
    const o = spot(api, i, n), col = colorOf(api, i), cx = o.x, cy = lerp(ty, o.y, 0.15);
    g.strokeStyle = col; g.globalAlpha = 0.45; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(o.x, o.y - o.s); g.quadraticCurveTo(cx, cy, tx, ty); g.stroke(); g.globalAlpha = 1;
    for (const sp of S.sparks) if (sp.i === i) {
      const u = sp.u, v = 1 - u, x = v * v * o.x + 2 * v * u * cx + u * u * sp.tx, y = v * v * (o.y - o.s) + 2 * v * u * cy + u * u * ty, r = sp.big ? 13 : 7;
      g.fillStyle = sp.big ? PAL.butter : col; g.globalAlpha = 0.3; g.beginPath(); g.arc(x, y, r * 2, 0, 7); g.fill();
      g.globalAlpha = 1; g.fillStyle = PAL.ink; g.beginPath(); g.arc(x, y, r * 0.7, 0, 7); g.fill();
    }
    drawMachine(g, seg, o, S.M[i], col, t);
  }
  if (api.mode === 'camera') for (const p of api.players) api.drawBuddy(p, p.color);
  else if (api.pointer) {                           // mouse: an arm from a shoulder dot to the pointer
    g.strokeStyle = PLAYER_COLORS[0]; g.globalAlpha = 0.5; g.lineWidth = 10; g.lineCap = 'round'; g.beginPath(); g.moveTo(W / 2, H * 0.58); g.lineTo(api.pointer.x, api.pointer.y); g.stroke(); g.globalAlpha = 1;
    g.fillStyle = PAL.ink; g.beginPath(); g.arc(W / 2, H * 0.58, 9, 0, 7); g.fill(); for (const h of api.hands()) api.drawHand(h);
  }
  drawGauge(api, g, n, fin, filling, t);
  // movement icon (bottom left) and overdrive multiplier (bottom right)
  const ix = W * 0.1, iy = H * 0.84, is = Math.max(36, H * 0.075), col = colorOf(api, 0);
  g.fillStyle = 'rgba(22,34,47,.75)'; g.beginPath(); g.arc(ix, iy, is * 1.25, 0, 7); g.fill();
  drawIcon(g, seg, ix, iy, is, t, col);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = PAL.ink; g.font = `600 ${Math.round(is * 0.5)}px ${FONT}`;
  g.lineWidth = 5; g.strokeStyle = 'rgba(16,24,34,.6)'; const cap = seg === 5 ? 'Any move' : MOVES[seg]; g.strokeText(cap, ix, iy + is * 1.62); g.fillText(cap, ix, iy + is * 1.62);
  const mx = W * 0.9, pr = S.mult >= 4 ? 1 : (S.combo % 2.5) / 2.5;
  g.fillStyle = 'rgba(22,34,47,.75)'; g.beginPath(); g.arc(mx, iy, is * 1.25, 0, 7); g.fill();
  g.strokeStyle = PAL.butter; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.arc(mx, iy, is * 1.1, -Math.PI / 2, -Math.PI / 2 + TAU * pr + 0.001); g.stroke();
  g.fillStyle = S.mult > 1 ? PAL.butter : PAL.ink; g.font = `600 ${Math.round(is * (0.9 + 0.08 * S.mult))}px ${FONT}`; g.fillText('x' + S.mult, mx, iy + 2);
  g.font = `600 ${Math.round(is * 0.42)}px ${FONT}`; g.fillStyle = PAL.ink; g.strokeStyle = 'rgba(16,24,34,.6)'; g.lineWidth = 5; g.strokeText('Overdrive', mx, iy + is * 1.62); g.fillText('Overdrive', mx, iy + is * 1.62);
  // short rest between stages: a card with the next movement
  if (S.ready && api.phase === 'play' && S.seg >= 0) {
    const cw = Math.min(W * 0.6, H * 0.8), ch = H * 0.24, cx = W / 2, cy = H * 0.6;
    g.fillStyle = 'rgba(22,34,47,.88)'; g.beginPath(); g.roundRect(cx - cw / 2, cy - ch / 2, cw, ch, ch * 0.25); g.fill();
    g.strokeStyle = PAL.butter; g.lineWidth = 3; g.stroke();
    drawIcon(g, seg, cx - cw * 0.32, cy - ch * 0.04, ch * 0.42, t, col);
    g.textAlign = 'left'; g.fillStyle = PAL.stone; g.font = `600 ${Math.round(ch * 0.15)}px ${FONT}`; g.fillText(fin ? 'Finale' : `Get ready · ride ${seg + 1} of 5`, cx - cw * 0.14, cy - ch * 0.2);
    g.fillStyle = PAL.ink; g.font = `600 ${Math.round(ch * (fin ? 0.22 : 0.3))}px ${FONT}`; g.fillText(MOVES[seg], cx - cw * 0.14, cy + ch * 0.1);
  }
}

if (typeof document !== 'undefined') runGame({
  id: 'windmill-power',
  title: 'Windmill Power',
  how: 'Your arms are the power station. Do the big movement on screen to fill the gauge and switch on each funfair ride, then power everything in the finale.',
  note: 'Stand about two big steps back with room to swing your arms, and clear the floor. Two can play side by side. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: true, music: 'zoom',
  start, update, draw,
});

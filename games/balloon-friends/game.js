// Balloon Friends: a cooperative keep-up. Tap a sleepy balloon back and forth; nothing is ever lost.
import { runGame, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const ROUND = 80, JOIN_AT = 25, CLOSE = 8, TOP = 64, DOTS = 8;
const LANTERNS = [PAL.peach, PAL.butter, PAL.mint, PAL.rose, PAL.sky, PAL.butter, PAL.lilac];
let S = null;

const makeBalloon = (x, y, col, size, light) => ({ x, y, vx: 0, vy: 0, col, size, light, state: 'float', st: 0, tapT: 9, cd: 0,
  scarf: null, last: null, tx: x, ty: y + 200, seed: rand(0, 6), blink: rand(2, 5), sleep: 0 });

function start(api) {
  S = { t: 0, taps: 0, points: 0, streak: 0, streakT: 9, r: clamp(api.unit * 0.75, 46, 120), balloons: [], star: null, nextStar: 11,
    hist: new Map(), joined: false, lit: 0, over: false, span: null, chest: api.H * 0.5 };
  const b = makeBalloon(api.W / 2, api.H * 0.42, PAL.lilac, 1, 1); b.vy = -api.H * 0.08; S.balloons.push(b);
}

// Hands (and heads) that can tap, each with a velocity kept in a map keyed by player index and side.
function touchers(api, dt, now) {
  const list = api.hands();
  if (api.mode === 'camera') api.players.forEach((p, i) => { if (p.head.v > 0.5) list.push({ x: p.head.x, y: p.head.y, r: p.head.r, side: 'head', player: i, color: p.color }); });
  for (const h of list) {
    const key = h.player + h.side; let m = S.hist.get(key);
    if (!m) { m = { x: h.x, y: h.y, vx: 0, vy: 0, t: now, free: 0 }; S.hist.set(key, m); }
    else if (now - m.t > 300) { m.vx = 0; m.vy = 0; }
    else if (dt > 0) { m.vx = lerp(m.vx, (h.x - m.x) / dt, 0.35); m.vy = lerp(m.vy, (h.y - m.y) / dt, 0.35); }
    m.x = h.x; m.y = h.y; m.t = now; h.m = m;
  }
  return list;
}

function tap(api, b, h, nx, ny, now) {
  const H = api.H, m = h.m, mouse = api.mode === 'mouse', two = api.players.length > 1, speed = H * 0.33;
  // Two players pass between each other; one player passes between left and right hand; the mouse just taps.
  const who = mouse ? 'm' : two ? 'p' + h.player : h.side;
  const pass = !mouse && b.last !== null && b.last !== who;
  const col = mouse || two ? h.color : h.side === 'right' ? PLAYER_COLORS[1] : PLAYER_COLORS[0];
  b.vx = clamp(nx * speed * 0.7 + clamp(m.vx, -H * 0.5, H * 0.5) * 0.25, -H * 0.26, H * 0.26);
  b.vy = Math.min(Math.min(ny, -0.55) * speed + clamp(m.vy, -H * 0.5, 0) * 0.25, -H * 0.2);
  b.state = 'float'; b.st = 0; b.tapT = 0; b.cd = 0.6; b.last = who; b.scarf = col; m.free = now + 250;
  const gain = pass ? 2 : 1; S.taps++; S.points += gain;
  if (pass || mouse) { S.streak++; S.streakT = 0; }
  api.sfx.tone(S.streak <= 7 ? S.streak : 5 + (S.streak % 3), 0.45, pass ? 0.1 : 0.07);
  const r = S.r * b.size; api.fx.ring(b.x - nx * r, b.y - ny * r, col, r * 0.55);
  if (pass) api.fx.text(b.x, b.y - r * 1.25, '+2', col, 26);
}

function stepBalloon(api, b, dt, now, hands, closing) {
  const { W, H } = api, r = S.r * b.size, lo = W * 0.06 + r, hi = W * 0.94 - r, ceil = TOP + 12 + r, floor = H * 0.88 - r, vmax = H * 0.42;
  b.st += dt; b.tapT += dt; b.cd -= dt;
  if (!closing && b.cd <= 0 && !(b.state === 'rest' && b.st < 0.5)) for (const h of hands) {
    if (now < h.m.free) continue;
    const dx = b.x - h.x, dy = b.y - h.y, d = Math.hypot(dx, dy) || 1;
    if (d > r * 1.12 + h.r) continue;
    tap(api, b, h, dx / d, dy / d, now); break;
  }
  if (closing) {            // drift up to the lanterns and fall asleep
    const ty = ceil + H * 0.13; b.state = 'float';
    b.vy = lerp(b.vy, clamp((ty - b.y) * 0.8, -H * 0.13, H * 0.13), Math.min(1, 2 * dt));
    if (Math.abs(ty - b.y) < r) b.sleep = Math.min(1, b.sleep + dt * 0.5);
  } else if (b.state === 'rest') {   // landed: rest, yawn, then lift off again
    b.vx = 0; b.vy = 0;
    if (b.st > 2.4) { b.state = 'lift'; b.st = 0; api.sfx.tone(2, 0.5, 0.05); }
  } else if (b.state === 'lift') {
    b.vy = lerp(b.vy, -H * 0.16, Math.min(1, 3 * dt));
    if (b.y <= S.chest) b.state = 'float';
  } else b.vy += H * 0.135 * b.light * dt;
  if (b.state !== 'rest') {
    b.vx += Math.sin(now * 0.0005 + b.seed) * H * 0.02 * dt;     // slight wandering drift
    if (S.span) { if (b.x < S.span[0]) b.vx += H * 0.1 * dt; else if (b.x > S.span[1]) b.vx -= H * 0.1 * dt; }
  }
  const drag = 1 - 0.5 * dt; b.vx *= drag; b.vy *= drag;
  const sp = Math.hypot(b.vx, b.vy); if (sp > vmax) { b.vx *= vmax / sp; b.vy *= vmax / sp; }
  b.x += b.vx * dt; b.y += b.vy * dt;
  if (b.x < lo) { b.x = lo; b.vx = Math.abs(b.vx) * 0.5; } else if (b.x > hi) { b.x = hi; b.vx = -Math.abs(b.vx) * 0.5; }
  if (b.y < ceil && b.vy < 0) { b.y = ceil; b.vy = -b.vy * 0.4; }
  if (b.state === 'float' && !closing && b.y >= floor) {
    b.y = floor; b.vx = 0; b.vy = 0; b.state = 'rest'; b.st = 0; b.tapT = 0; S.streak = 0;
    api.sfx.tone(0, 0.6, 0.07); api.fx.ring(b.x, floor + r, PAL.stone, r * 0.7);
  }
  // the string end follows with a simple lag
  const k = Math.min(1, 4 * dt), ty = Math.min(b.y + r * 2.3, H * 0.88 + 10);
  b.tx = lerp(b.tx, b.x - b.vx * 0.3 + (ty < b.y + r * 2.2 ? r * 0.6 : 0), k); b.ty = lerp(b.ty, ty, k);
  b.blink -= dt; if (b.blink < -0.16) b.blink = rand(2.5, 5.5);
}

function update(api, dt, now) {
  const { W, H } = api; S.t += dt; S.streakT += dt;
  const left = ROUND - S.t, closing = left <= CLOSE, P = api.players;
  S.r = lerp(S.r, clamp(api.unit * 0.75, 46, 120), 0.06);
  S.span = null; S.chest = H * 0.5;
  if (api.mode === 'camera' && P.length) {
    let a = Infinity, c = -Infinity, cy = 0;
    for (const p of P) { a = Math.min(a, p.cx - 1.6 * p.sw); c = Math.max(c, p.cx + 1.6 * p.sw); cy += p.cy / P.length; }
    S.span = [a, c]; S.chest = clamp(cy, H * 0.3, H * 0.62);
  }
  if (!S.joined && S.t >= JOIN_AT && !closing) {     // the second, smaller friend floats up from below
    S.joined = true; const f = S.balloons[0];
    const b = makeBalloon(W * (f.x < W / 2 ? 0.68 : 0.32), H + S.r, PAL.sky, 0.8, 0.85); b.state = 'lift'; S.balloons.push(b); api.sfx.good();
  }
  const hands = touchers(api, dt, now);
  for (const b of S.balloons) stepBalloon(api, b, dt, now, hands, closing);
  if (S.balloons.length > 1) {                        // balloons nudge each other apart softly
    const [a, b] = S.balloons, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, need = S.r * (a.size + b.size);
    if (d < need) { const f = H * 0.9 * dt / d; if (a.state !== 'rest') { a.vx -= dx * f; a.vy -= dy * f; } if (b.state !== 'rest') { b.vx += dx * f; b.vy += dy * f; } }
  }
  // paper star: at most one, hung where a balloon can be nudged through it
  const st = S.star;
  if (st) {
    st.age += dt; const sr = S.r * 0.3;
    if (closing && st.age < 15) st.age = 15;
    if (st.age > 16) { S.star = null; S.nextStar = rand(8, 12); }
    else if (st.age > 0.6 && st.age < 15) for (const b of S.balloons) if (Math.hypot(b.x - st.x, b.y - st.y) < S.r * b.size * 0.75 + sr) {
      S.points += 3; api.sfx.great(); api.fx.burst(st.x, st.y, PAL.butter, 10, 5); api.fx.text(st.x, st.y - sr * 2, '+3', PAL.butter, 26);
      S.star = null; S.nextStar = rand(9, 13); break;
    }
  } else if (!closing && (S.nextStar -= dt) <= 0) {
    let x = W * rand(0.3, 0.7), y = H * rand(0.28, 0.4);
    if (api.mode === 'camera' && P.length) {
      x = P.length > 1 ? (P[0].cx + P[1].cx) / 2 + rand(-0.3, 0.3) * api.unit : P[0].cx + rand(-1, 1) * P[0].sw;
      y = S.chest - rand(0.8, 1.4) * api.unit;
    }
    S.star = { x: clamp(x, W * 0.15, W * 0.85), y: clamp(y, Math.max(H * 0.2, TOP + 70), H * 0.5), age: 0 };
  }
  if (closing) {                                      // lanterns light one by one with a falling lullaby
    const n = Math.min(LANTERNS.length, Math.floor((CLOSE - left) / 0.9));
    if (n > S.lit) { S.lit = n; api.sfx.tone(7 - n, 0.7, 0.05); }
  }
  api.hud({ Taps: S.taps, Time: Math.max(0, Math.ceil(left)) });
  if (left <= 0 && !S.over) {
    S.over = true;
    api.end(S.points, `You kept the balloons up with ${S.taps} ${S.taps === 1 ? 'tap' : 'taps'}.`, S.points >= 55 ? 3 : S.points >= 20 ? 2 : 1);
  }
}

// ---------- drawing ----------
function scene(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, PAL.night); gr.addColorStop(0.7, PAL.dusk); gr.addColorStop(1, '#3a4a63');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = PAL.ink;
  for (let i = 0; i < 26; i++) { const a = Math.sin(i * 91.7) * 0.5 + 0.5, b = Math.sin(i * 47.3 + 2) * 0.5 + 0.5; g.globalAlpha = 0.25 + 0.35 * b; g.beginPath(); g.arc(W * (0.04 + 0.92 * a), TOP + (H * 0.5 - TOP) * b, 1.2 + 1.3 * a, 0, 7); g.fill(); }
  const mx = W * 0.8, my = H * 0.26, mr = Math.min(W, H) * 0.065;
  g.globalAlpha = 0.95; g.fillStyle = PAL.butter; g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
  g.globalAlpha = 1; g.fillStyle = '#1b2a3b'; g.beginPath(); g.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.86, 0, 7); g.fill();
  const hill = (cx, cy, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fill(); };
  hill(W * 0.22, H * 0.98, W * 0.42, H * 0.2, '#1d2e41'); hill(W * 0.8, H * 1.0, W * 0.46, H * 0.24, '#1f3145');
  g.fillStyle = '#273a50'; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * 0.9); g.quadraticCurveTo(W / 2, H * 0.865, W, H * 0.9); g.lineTo(W, H); g.fill();
}

function drawBalloon(api, g, b, t) {
  const r = S.r * b.size, sq = 0.15 * (1 - ease.back(b.tapT / 0.5)), x = b.x;
  const y = b.y + (b.state === 'rest' ? 0 : Math.sin(t * 1.3 + b.seed) * r * 0.04);
  const yawn = b.state === 'rest' && b.st > 1 && b.st < 2.2 ? Math.sin(Math.PI * (b.st - 1) / 1.2) : 0;
  const open = b.sleep > 0.5 || b.blink < 0 || yawn > 0.3 ? 0 : b.state === 'rest' ? 0.4 : 0.62, glow = clamp(S.streak / DOTS, 0, 1);
  g.lineCap = 'round'; g.strokeStyle = 'rgba(246,241,231,.6)'; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(x, y + r * 1.04); g.quadraticCurveTo(x, y + r * 1.7, b.tx, b.ty); g.stroke();
  g.save(); g.translate(x, y); g.scale(1 + sq, 1 - sq);
  g.fillStyle = b.col; g.beginPath(); g.moveTo(-r * 0.11, r * 1.1); g.lineTo(0, r * 0.94); g.lineTo(r * 0.11, r * 1.1); g.fill();
  g.beginPath(); g.ellipse(0, 0, r * 0.94, r, 0, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.ellipse(-r * 0.42, -r * 0.52, r * 0.2, r * 0.12, -0.7, 0, 7); g.fill();
  g.fillStyle = PAL.rose;                               // cheeks glow a little as the pass streak grows
  for (const s of [-1, 1]) {
    if (glow > 0) { g.globalAlpha = 0.22 * glow; g.beginPath(); g.arc(s * r * 0.5, r * 0.17, r * 0.25, 0, 7); g.fill(); }
    g.globalAlpha = 0.45 + 0.4 * glow; g.beginPath(); g.arc(s * r * 0.5, r * 0.17, r * 0.14, 0, 7); g.fill();
  }
  g.globalAlpha = 1; g.strokeStyle = PAL.night; g.fillStyle = PAL.night; g.lineWidth = Math.max(2.5, r * 0.045);
  const e = r * 0.095, ey = -r * 0.08;
  for (const s of [-1, 1]) {
    const ex = s * r * 0.3;
    if (open === 0) { g.beginPath(); g.arc(ex, ey - e * 0.4, e, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); continue; }
    g.beginPath(); g.arc(ex, ey, e, 0, 7); g.fill();
    const ly = ey - e + 2 * e * (1 - open);              // sleepy eyelid
    g.fillStyle = b.col; g.fillRect(ex - e * 1.3, ey - e * 1.3, e * 2.6, ly - (ey - e * 1.3));
    g.beginPath(); g.moveTo(ex - e * 1.15, ly); g.lineTo(ex + e * 1.15, ly); g.stroke(); g.fillStyle = PAL.night;
  }
  if (yawn > 0.05) { g.beginPath(); g.ellipse(0, r * 0.27, r * 0.1, r * 0.15 * yawn, 0, 0, 7); g.fill(); }
  else { g.beginPath(); g.arc(0, r * 0.16, r * 0.12, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
  g.restore();
  // scarf bow at the knot, in the colour of whoever tapped last
  const by = y + r * 1.06 * (1 - sq), w = r * 0.2; g.fillStyle = b.scarf || PAL.ink;
  for (const s of [-1, 1]) {
    g.beginPath(); g.ellipse(x + s * w * 0.95, by - w * 0.1, w, w * 0.6, s * 0.35, 0, 7); g.fill();
    g.beginPath(); g.moveTo(x, by); g.lineTo(x + s * w * 0.3, by + w * 1.7); g.lineTo(x + s * w * 1.0, by + w * 1.45); g.fill();
  }
  g.beginPath(); g.arc(x, by, w * 0.42, 0, 7); g.fill();
  g.fillStyle = 'rgba(22,34,47,.22)'; g.beginPath(); g.arc(x, by, w * 0.24, 0, 7); g.fill();
}

function drawStar(g, st, t) {
  const r = S.r * 0.3, a = clamp(st.age / 0.6, 0, 1) * clamp(16 - st.age, 0, 1), x = st.x + Math.sin(t * 0.9) * 6;
  g.globalAlpha = a * 0.5; g.strokeStyle = PAL.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(st.x, TOP); g.quadraticCurveTo(st.x, st.y - r * 2, x, st.y - r); g.stroke();
  g.globalAlpha = a * 0.16; g.fillStyle = PAL.butter; g.beginPath(); g.arc(x, st.y, r * 1.7, 0, 7); g.fill();
  g.globalAlpha = a; g.lineJoin = 'round'; g.strokeStyle = PAL.butter; g.lineWidth = r * 0.3; g.beginPath();
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.48 : r, an = -Math.PI / 2 + i * Math.PI / 5 + Math.sin(t * 0.9) * 0.12; g.lineTo(x + Math.cos(an) * rr, st.y + Math.sin(an) * rr); }
  g.closePath(); g.fill(); g.stroke(); g.globalAlpha = 1;
}

function drawLanterns(g, W, H, k) {
  const y0 = TOP + 16, sag = H * 0.035, n = LANTERNS.length, s = Math.min(W, H) * 0.03;
  g.globalAlpha = k * 0.6; g.strokeStyle = PAL.ink; g.lineWidth = 2; g.beginPath(); g.moveTo(W * 0.06, y0); g.quadraticCurveTo(W / 2, y0 + sag * 2, W * 0.94, y0); g.stroke();
  for (let i = 0; i < n; i++) {
    const u = (i + 1) / (n + 1), x = lerp(W * 0.06, W * 0.94, u), y = y0 + sag * 4 * u * (1 - u) + s * 1.3, on = i < S.lit;
    g.fillStyle = LANTERNS[i];
    if (on) { g.globalAlpha = k * 0.18; g.beginPath(); g.arc(x, y, s * 2.3, 0, 7); g.fill(); }
    g.globalAlpha = k * (on ? 1 : 0.4); g.beginPath(); g.ellipse(x, y, s * 0.85, s, 0, 0, 7); g.fill();
    g.fillStyle = PAL.dusk; g.fillRect(x - s * 0.4, y - s * 1.2, s * 0.8, s * 0.3); g.fillRect(x - s * 0.4, y + s * 0.9, s * 0.8, s * 0.3);
  }
  g.globalAlpha = 1;
}

function draw(api, g) {
  if (!S) return;
  const { W, H } = api, t = api.time / 1000, left = ROUND - S.t;
  if (!api.drawCamera(0.5)) api.layer('balloon-friends-bg', scene);
  else { g.strokeStyle = 'rgba(246,241,231,.22)'; g.lineWidth = 4; g.lineCap = 'round'; g.setLineDash([2, 18]); g.beginPath(); g.moveTo(W * 0.06, H * 0.885); g.lineTo(W * 0.94, H * 0.885); g.stroke(); g.setLineDash([]); }
  if (left <= CLOSE) drawLanterns(g, W, H, clamp((CLOSE - left) / 1.5, 0, 1));
  if (S.star) drawStar(g, S.star, t);
  if (api.mode === 'camera') {
    const solo = api.players.length === 1;       // alone, each hand wears its own colour so passes read clearly
    for (const p of api.players) { api.drawBuddy(p, p.color, { hands: !solo }); if (solo) for (const h of p.hands) api.drawHand(h, h.side === 'right' ? PLAYER_COLORS[1] : PLAYER_COLORS[0]); }
  }
  for (const b of S.balloons) drawBalloon(api, g, b, t);
  if (api.mode === 'mouse') for (const h of api.hands()) api.drawHand(h);
  // pass streak as a small row of dots
  const gap = 22, x0 = W / 2 - gap * (DOTS - 1) / 2, y = H * 0.95;
  for (let i = 0; i < DOTS; i++) {
    const on = i < S.streak, newest = on && i === Math.min(S.streak, DOTS) - 1;
    g.globalAlpha = on ? 1 : 0.22; g.fillStyle = on ? PAL.butter : PAL.ink;
    g.beginPath(); g.arc(x0 + i * gap, y, on ? 6 + (newest ? 3 * (1 - ease.out(S.streakT / 0.4)) : 0) : 4, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
}

runGame({
  id: 'balloon-friends',
  title: 'Balloon Friends',
  how: 'Keep the sleepy balloon floating. Tap it gently from below and pass it to each other. A pass counts double.',
  note: 'Best with two people side by side, and it also works alone by passing from one hand to the other. Sit or stand about an arm and a half from the screen. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: true,
  start, update, draw,
});

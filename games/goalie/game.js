import { runGame, PAL, rand, lerp, clamp, ease } from '../../shared/engine.js';

// Goalie: a calm practice session of 15 shots. Each shot waits on the far spot, shows a ring where it will
// arrive, then floats in along a gentle arc. No lives and no speed ramp. Two players take turns, and three
// "team shots" send one ball to each player at once.
const SHOTS = 15, TEAM = [4, 9, 14];          // zero-based shots that become team shots when two players are present
const AIM = 1.15, REST = 0.85, GRACE = 0.14;  // seconds: anticipation, pause after a shot, lingering at the ring
const FLY_SLOW = 2.2, FLY_FAST = 1.6;         // flight time eases from slow to fast by shot 10, then stays
const RIPPLE = 1.1, HUD_H = 64, TAU = Math.PI * 2;
let S;

const goalBox = a => ({ l: a.W * 0.06, r: a.W * 0.94, t: Math.max(a.H * 0.13, HUD_H + 14), b: a.H * 0.97 });
const hud = a => a.hud({ Saves: `${S.saves}/${SHOTS}`, Streak: S.streak });
const spot = a => ({ x: a.W / 2, y: a.H * 0.5 });

function colliders(a) {
  if (a.mode === 'mouse') return a.hands();
  const c = [];
  for (const p of a.players) {
    const P = p.joints, k = p.sw, color = p.color;
    if (p.head.v > 0.4) c.push({ x: p.head.x, y: p.head.y, r: p.head.r, color });
    for (const h of p.hands) c.push({ x: h.x, y: h.y, r: h.r, color });
    for (const i of [13, 14]) if (P[i].v > 0.4) c.push({ x: P[i].x, y: P[i].y, r: k * 0.25, color });                       // elbows
    for (const [i, j] of [[13, 15], [14, 16]]) if (P[i].v > 0.4 && P[j].v > 0.4) c.push({ x: (P[i].x + P[j].x) / 2, y: (P[i].y + P[j].y) / 2, r: k * 0.25, color });   // forearms
  }
  return c;
}

function makeBall(a, p, slot) {
  const G = goalBox(a), { W, H } = a, u = Math.min(W, H), far = clamp(S.shot / 9, 0, 1), sp = spot(a);
  let R, tx, ty, col = PAL.mint, x0 = G.l, x1 = G.r;
  if (p) {
    // Aim inside this player's reach: close to the body at first, a little wider later.
    R = clamp(p.sw * 0.42, 28, u * 0.1);
    const reach = p.sw * lerp(1.1, 2.2, far);
    tx = p.cx + (Math.random() < 0.5 ? -1 : 1) * rand(0.35, 1) * reach;
    ty = rand(p.head.y - p.sw * 0.8, p.cy + p.sw * 1.3); col = p.color;
    if (a.players.length > 1) {                                  // keep each shot on its own player's side
      const mid = (a.players[0].cx + a.players[1].cx) / 2;
      if (p.index === 0) x1 = Math.min(x1, mid - R * 0.6); else x0 = Math.max(x0, mid + R * 0.6);
    }
  } else { R = u * 0.07; tx = rand(G.l, G.r); ty = rand(G.t, G.b); }
  x0 += R; x1 -= R; if (x1 < x0) x0 = x1 = (x0 + x1) / 2;
  tx = clamp(tx, x0, x1); ty = clamp(ty, Math.max(G.t + R, H * 0.15), Math.min(G.b - R, H * 0.85));
  const r0 = Math.max(8, R * 0.22), sx = sp.x + slot * W * 0.04;
  return { sx, sy: sp.y - r0, tx, ty, R, r0, col, t: 0, dur: S.team ? FLY_SLOW : lerp(FLY_SLOW, FLY_FAST, far), arc: H * rand(0.07, 0.13), curve: rand(-1, 1) * W * 0.05,
    st: 'spot', x: sx, y: sp.y - r0, r: r0, rot: rand(0, 6), life: 0, vx: 0, vy: 0, grace: GRACE, saved: false, by: null };
}

function startShot(a) {
  const P = a.mode === 'camera' ? a.players : [];
  S.team = P.length > 1 && TEAM.includes(S.shot);
  if (S.team) { S.balls = [makeBall(a, P[0], -1), makeBall(a, P[1], 1)]; a.fx.text(a.W / 2, a.H * 0.34, 'Team shot', PAL.butter, 30); }
  else S.balls = [makeBall(a, P.length ? P[S.turn++ % P.length] : null, 0)];
  S.st = 'aim'; S.k = 0;
}

function finishShot(a) {
  const saved = S.balls.some(b => b.saved), both = S.team && S.balls.every(b => b.saved);
  if (saved) { S.saves++; S.streak++; } else { S.streak = 0; a.sfx.bad(); }
  if (both) { S.teamSaves++; a.sfx.great(); a.fx.text(a.W / 2, a.H * 0.34, 'Together', PAL.butter, 34); }
  S.log.push(both ? PAL.butter : saved ? S.balls.find(b => b.saved).by : null);
  S.shot++; S.st = 'rest'; S.k = 0; hud(a);
}

function update(a, dt) {
  const { W, H } = a;
  S.k += dt;
  if (S.ripple) { S.ripple.k += dt; if (S.ripple.k > RIPPLE) S.ripple = null; }

  let flying = 0, C = null;
  for (const b of S.balls) {
    if (b.st === 'fly') {
      b.t = Math.min(1, b.t + dt / b.dur); const p = b.t, s = Math.sin(Math.PI * p);
      b.x = lerp(b.sx, b.tx, p) + b.curve * s; b.y = lerp(b.sy, b.ty, p) - b.arc * s; b.r = lerp(b.r0, b.R, Math.pow(p, 1.5)); b.rot += dt * 2.4;
      if (p > 0.7) {
        C = C || colliders(a);
        for (const c of C) if (Math.hypot(c.x - b.x, c.y - b.y) < c.r + b.r * 0.95) {
          b.st = 'out'; b.saved = true; b.by = c.color || PAL.mint; b.life = 0.9;
          b.vx = clamp((b.x - c.x) * 4, -W * 0.2, W * 0.2) + rand(-40, 40); b.vy = -H * 0.32;
          a.fx.ring(b.x, b.y, b.by, b.R * 1.5); a.fx.burst(b.x, b.y, b.by, 10, 5); a.sfx.tone(Math.min(S.streak, 10), 0.45, 0.1);
          break;
        }
      }
      if (b.st === 'fly' && p >= 1) {
        b.grace -= dt;                                           // the ball lingers at the ring for a moment before it counts as in
        if (b.grace <= 0) { b.st = 'net'; b.life = 0.7; S.ripple = { x: b.x, y: b.y, k: 0 }; }
      }
      if (b.st === 'fly') flying++;
    } else if (b.st === 'out') { b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += H * 1.1 * dt; b.rot += dt * 4; }
    else if (b.st === 'net') { b.life -= dt; b.r *= 1 - dt * 0.5; }
  }

  if (S.st === 'wait') { if (S.k >= 0.5) startShot(a); }
  else if (S.st === 'aim') { if (S.k >= AIM) { for (const b of S.balls) b.st = 'fly'; a.sfx.tone(0, 0.22, 0.05); S.st = 'fly'; S.k = 0; } }
  else if (S.st === 'fly') { if (!flying) finishShot(a); }
  else if (S.st === 'rest' && S.k >= REST) {
    if (S.shot < SHOTS) startShot(a);
    else {
      const n = S.saves, t = S.teamSaves;
      S.st = 'done'; S.balls = [];
      a.end(n, `Practice done. You saved ${n} of ${SHOTS} shots${t ? `, with ${t} team save${t === 1 ? '' : 's'} together` : ''}.`, n >= 11 ? 3 : n >= 6 ? 2 : 1);
    }
  }
}

// ---------- drawing ----------
function drawPitch(g, W, H) {
  const hz = H * 0.4;
  const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, PAL.night); sky.addColorStop(1, PAL.dusk); g.fillStyle = sky; g.fillRect(0, 0, W, hz + 1);
  for (const fx of [0.14, 0.86]) {                               // two soft floodlights
    const l = g.createRadialGradient(W * fx, H * 0.1, 0, W * fx, H * 0.1, H * 0.45); l.addColorStop(0, PAL.butter + '38'); l.addColorStop(1, PAL.butter + '00'); g.fillStyle = l; g.fillRect(0, 0, W, H * 0.6);
  }
  g.fillStyle = PAL.night; g.globalAlpha = 0.75;                 // tree line on the horizon
  g.beginPath(); g.moveTo(0, hz + 1); for (let i = 0; i <= 48; i++) g.lineTo(W * i / 48, hz - H * (0.022 + 0.014 * Math.sin(i * 1.7) + 0.01 * Math.sin(i * 0.6 + 2))); g.lineTo(W, hz + 1); g.closePath(); g.fill();
  g.globalAlpha = 1; g.fillStyle = PAL.night; g.fillRect(0, hz, W, H - hz);
  const n = 7; g.fillStyle = PAL.leaf;                           // mown stripes, wider towards the viewer
  for (let i = 0; i < n; i++) { const y0 = hz + (H - hz) * Math.pow(i / n, 1.5), y1 = hz + (H - hz) * Math.pow((i + 1) / n, 1.5); g.globalAlpha = i % 2 ? 0.3 : 0.36; g.fillRect(0, Math.round(y0), W, Math.round(y1) - Math.round(y0)); }
  g.strokeStyle = PAL.ink; g.lineWidth = 3; g.globalAlpha = 0.2;  // penalty arc and far line
  g.beginPath(); g.ellipse(W / 2, H * 0.5, W * 0.2, H * 0.075, 0, 0, TAU); g.stroke();
  g.beginPath(); g.moveTo(0, hz + 2); g.lineTo(W, hz + 2); g.stroke();
  g.fillStyle = PAL.ink; g.globalAlpha = 0.55; g.beginPath(); g.ellipse(W / 2, H * 0.5, 9, 3.5, 0, 0, TAU); g.fill(); g.globalAlpha = 1;
}

function posts(g, W, G) {
  g.globalAlpha = 1; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(8, W * 0.01); g.strokeStyle = PAL.ink;
  g.beginPath(); g.moveTo(G.l, G.b); g.lineTo(G.l, G.t); g.lineTo(G.r, G.t); g.lineTo(G.r, G.b); g.stroke();
}
// The net. With `rp` (a missed ball) the lines bend in a short sine ripple that spreads from the ball and settles.
function drawNet(g, a, rp) {
  const G = goalBox(a), { W } = a, step = Math.max(28, W / 30);
  g.save(); g.strokeStyle = PAL.ink; g.globalAlpha = 0.14; g.lineWidth = 1.5; g.beginPath();
  if (!rp) {
    for (let x = G.l + step; x < G.r; x += step) { g.moveTo(x, G.t); g.lineTo(x, G.b); }
    for (let y = G.t + step; y < G.b; y += step) { g.moveTo(G.l, y); g.lineTo(G.r, y); }
  } else {
    const fade = 1 - rp.k / RIPPLE, amp = 9 * fade * fade, reach = W * 0.2, seg = step / 2;
    const d = (x, y) => { const q = Math.hypot(x - rp.x, y - rp.y); return Math.sin(q * 0.03 - rp.k * 9) * amp * Math.exp(-q / reach); };
    for (let x = G.l + step; x < G.r; x += step) { g.moveTo(x + d(x, G.t), G.t); for (let y = G.t + seg; y <= G.b; y += seg) g.lineTo(x + d(x, y), y); }
    for (let y = G.t + step; y < G.b; y += step) { g.moveTo(G.l, y + d(G.l, y)); for (let x = G.l + seg; x <= G.r; x += seg) g.lineTo(x, y + d(x, y)); }
  }
  g.stroke(); posts(g, W, G); g.restore();
}

function pent(g, x, y, r, t0) { g.beginPath(); for (let i = 0; i < 5; i++) { const t = t0 + i * TAU / 5; g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r); } g.closePath(); g.fill(); }
function drawBall(g, b, squash, al) {
  const r = b.r; if (r < 1 || al <= 0) return;
  g.save(); g.globalAlpha = al; g.translate(b.x, b.y + r * squash * 0.3); g.scale(1 + 0.2 * squash, 1 - 0.3 * squash);
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  if (r > 9) {
    g.save(); g.clip(); g.fillStyle = PAL.dusk; pent(g, 0, 0, r * 0.3, b.rot);
    for (let i = 0; i < 5; i++) { const t = b.rot + i * TAU / 5 + Math.PI / 5; pent(g, Math.cos(t) * r * 0.84, Math.sin(t) * r * 0.84, r * 0.3, t); }
    g.restore();
  }
  g.strokeStyle = PAL.stone; g.lineWidth = Math.max(1.5, r * 0.06); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  g.restore();
}

function drawRing(g, b, aimK) {
  // The ring pops in softly, then a wider ring closes on it as the ball arrives.
  const s = ease.back(clamp(aimK / 0.4, 0, 1)), R = b.R * 1.35 * s; if (R <= 0) return;
  g.save(); g.fillStyle = b.col; g.strokeStyle = b.col; g.lineCap = 'round';
  g.globalAlpha = 0.13; g.beginPath(); g.arc(b.tx, b.ty, R, 0, TAU); g.fill();
  g.globalAlpha = 0.8; g.lineWidth = 5; g.beginPath(); g.arc(b.tx, b.ty, R, 0, TAU); g.stroke();
  if (b.st === 'fly') { g.globalAlpha = 0.15 + 0.4 * b.t; g.lineWidth = 3; g.beginPath(); g.arc(b.tx, b.ty, lerp(b.R * 2.6, b.R * 1.35, b.t), 0, TAU); g.stroke(); }
  g.restore();
}

function draw(a, g) {
  const { W, H } = a;
  if (!a.drawCamera(0.5)) a.layer('pitch', drawPitch);
  if (S.ripple) drawNet(g, a, S.ripple); else a.layer('net', (lg) => drawNet(lg, a, null));

  const aimK = S.st === 'aim' ? S.k : 1;
  for (const b of S.balls) if (b.st === 'spot' || b.st === 'fly') drawRing(g, b, aimK);

  if (a.mode === 'camera') for (const p of a.players) a.drawBuddy(p);
  else for (const h of a.hands()) a.drawHand(h);

  for (const b of S.balls) {
    if (b.st === 'spot') {
      // Waiting on the spot: a small bob, then a squash just before the kick.
      const wind = ease.inOut(clamp((S.k - (AIM - 0.4)) / 0.4, 0, 1)), sp = spot(a);
      g.fillStyle = PAL.night; g.globalAlpha = 0.35; g.beginPath(); g.ellipse(b.sx, sp.y + 1, b.r0 * 1.1, b.r0 * 0.3, 0, 0, TAU); g.fill(); g.globalAlpha = 1;
      b.y = b.sy - Math.abs(Math.sin(a.time / 380 + b.sx)) * b.r0 * 0.35 * (1 - wind);
      drawBall(g, b, wind, clamp(S.k / 0.25, 0, 1));
    } else drawBall(g, b, 0, b.st === 'fly' ? 1 : clamp(b.life / 0.4, 0, 1));
  }

  // One small dot per shot along the bottom: filled in the saver's colour, an open ring for a ball that went in.
  const gap = clamp(W / 44, 14, 22), y = H - 18, x0 = W / 2 - gap * (SHOTS - 1) / 2;
  g.lineWidth = 2;
  for (let i = 0; i < SHOTS; i++) {
    const x = x0 + i * gap, done = i < S.log.length, cur = i === S.shot && S.st !== 'done';
    g.beginPath(); g.arc(x, y, cur ? 5.5 : 4.5, 0, TAU);
    if (done && S.log[i]) { g.globalAlpha = 0.95; g.fillStyle = S.log[i]; g.fill(); }
    else { g.globalAlpha = done ? 0.55 : cur ? 0.9 : 0.25; g.strokeStyle = done ? PAL.stone : PAL.ink; g.stroke(); }
  }
  g.globalAlpha = 1;
}

runGame({
  id: 'goalie', title: 'Goalie',
  how: 'Fifteen gentle shots. A ring shows where each ball will land, so reach there and block it with your hands, head or elbows. Two players take turns, and now and then you each get a ball at the same time.',
  minPlayers: 1, numPoses: 2, mouse: true,
  start(a) { S = { shot: 0, saves: 0, streak: 0, teamSaves: 0, turn: 0, team: false, st: 'wait', k: 0, balls: [], ripple: null, log: [] }; hud(a); },
  update, draw,
});

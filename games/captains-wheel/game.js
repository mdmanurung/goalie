import { runGame, J, rand, lerp, clamp } from '../../shared/engine.js';

const FONT = "'Lilita One',Nunito,sans-serif", ROUND = 90, LOCK = 35, DEAD = 4, BOOST = 1.5;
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
  const { W, H } = a, bw = clamp(W * 0.06, 40, 84), bank = W * 0.05;
  return { bw, bl: bw * 1.6, bank, by: H * 0.75, vmax: W * 0.5, minX: bank + bw * 0.6, maxX: W - bank - bw * 0.6, rowGap: Math.max(H * 0.6, bw * 5.2), gap: bw * 3.2 };
}
const speed = a => a.H * (0.3 + 0.16 * clamp(S.t / ROUND, 0, 1));
const hud = a => a.hud({ Stars: S.stars, Hearts: S.hearts, Time: Math.max(0, Math.ceil(ROUND - S.t)), Best: Math.max(a.best, S.stars) });
const pop = (x, y, txt, col) => S.pops.push({ x, y, txt, col, life: 0.9 });

// One row = a guaranteed clear lane (3.2 boat widths, above the 2.5 minimum) centred on gx, with rocks and
// logs only outside it. The lane centre may move from the previous row by no more than the boat can cover,
// at 55% of top lateral speed, in the time left between rows at full boost speed. So no hit is unavoidable.
function spawnRow(a) {
  const G = geo(a), { W, H } = a, vTop = speed(a) * BOOST;
  const reach = G.vmax * 0.55 * Math.max(0, G.rowGap - G.bw * 1.3 - G.bl) / vTop;
  const lo = G.bank + G.gap / 2, hi = Math.max(lo, W - G.bank - G.gap / 2);
  const gx = clamp(S.gx + rand(-reach, reach), lo, hi), y = -H * 0.15 - G.rowGap / 2;
  S.rows++;
  if (S.rows > 1 && Math.random() < 0.7) S.things.push({ k: 'coin', x: (S.gx + gx) / 2, y: y + G.rowGap / 2, rx: G.bw * 0.34, ry: G.bw * 0.34 });
  if (S.rows % 5 === 0) S.things.push({ k: 'gate', x: gx, y, rx: G.bw * 1.5, ry: G.bw * 0.3 });
  else {
    const n = 1 + (S.t > 20 ? 1 : 0) + (S.t > 55 && Math.random() < 0.5 ? 1 : 0), placed = [];
    for (let i = 0, tries = 0; i < n && tries < 30; tries++) {
      const log = Math.random() < 0.4, rx = G.bw * (log ? 1.25 : rand(0.5, 0.65)), ry = log ? G.bw * 0.3 : rx;
      const x = rand(G.bank + rx * 0.5, W - G.bank - rx * 0.5);
      if (Math.abs(x - gx) < G.gap / 2 + rx || placed.some(p => Math.abs(p.x - x) < p.rx + rx + 8)) continue;
      const o = { k: log ? 'log' : 'rock', x, y, rx, ry, rot: log ? rand(-0.12, 0.12) : rand(0, 6), seed: Math.random() };
      placed.push(o); S.things.push(o); i++;
    }
    if (Math.random() < 0.45) S.things.push({ k: 'coin', x: gx, y, rx: G.bw * 0.34, ry: G.bw * 0.34 });
  }
  S.gx = gx;
}

function readSteer(a, dt) {
  if (a.mode === 'mouse') {
    if (a.pointer) S.steer = lerp(S.steer, clamp((a.pointer.x - a.W / 2) / (a.W * 0.35), -1, 1), 1 - Math.exp(-dt * 14));
    return !!a.pointer?.down;
  }
  const p = a.players[0], P = p && p.joints, target = P ? steerFromWrists(P[J.L_WRIST], P[J.R_WRIST]) : null;
  if (target === null) {
    // A lost hand is never punished: keep the heading and let it ease back to straight over about 0.8 s.
    S.lost += dt; S.steer *= Math.exp(-dt * 4); S.raise = 0;
    a.status(S.lost > 1.5 ? 'Hold the wheel with both hands' : '');
    return false;
  }
  S.lost = 0; a.status(''); S.steer = lerp(S.steer, target, 1 - Math.exp(-dt * 12));
  const sh = Math.min(P[J.L_SHOULDER].y, P[J.R_SHOULDER].y) - 0.3 * p.sw;
  S.raise = P[J.L_WRIST].y < sh && P[J.R_WRIST].y < sh ? S.raise + dt : 0;
  return S.raise > 0.25;
}

function update(a, dt) {
  const G = geo(a), { H } = a;
  S.t += dt; S.inv = Math.max(0, S.inv - dt); S.shake = Math.max(0, S.shake - dt); S.boost = Math.max(0, S.boost - dt); S.cool = Math.max(0, S.cool - dt);
  if (readSteer(a, dt) && S.cool <= 0) { S.boost = 1.5; S.cool = 5.5; a.sfx.beep(300, 900, 0.3, 'triangle', 0.14); } // 1.5 s boost, then 4 s cooldown
  const v = speed(a) * (S.boost > 0 ? BOOST : 1);
  S.vx = lerp(S.vx, S.steer * G.vmax, 1 - Math.exp(-dt * 6)); S.x += S.vx * dt;
  if (S.x < G.minX) { S.x = G.minX; S.vx = Math.abs(S.vx) * 0.35; } // banks nudge the boat back, they never hurt
  if (S.x > G.maxX) { S.x = G.maxX; S.vx = -Math.abs(S.vx) * 0.35; }
  S.dist += v * dt; S.rowAt -= v * dt;
  if (S.rowAt <= 0 && ROUND - S.t > 4) { spawnRow(a); S.rowAt += G.rowGap; }
  S.wakeT -= dt; if (S.wakeT <= 0) { S.wakeT = 0.045; S.wake.push({ x: S.x, y: G.by + G.bl * 0.42, age: 0 }); }
  for (const w of S.wake) { w.y += v * dt; w.age += dt; } S.wake = S.wake.filter(w => w.age < 0.9);
  for (const p of S.pops) { p.y -= 60 * dt; p.life -= dt; } S.pops = S.pops.filter(p => p.life > 0);
  for (const o of S.things) {
    const y0 = o.y; o.y += v * dt;
    const dx = Math.abs(o.x - S.x), dy = Math.abs(o.y - G.by);
    if (o.k === 'coin') { if (!o.gone && dx < o.rx + G.bw * 0.6 && dy < o.ry + G.bl * 0.5) { o.gone = true; S.stars++; a.sfx.pop(); pop(o.x, o.y, '+1', '#ffd24a'); } }
    else if (o.k === 'gate') { if (!o.done && y0 < G.by && o.y >= G.by) { o.done = true; if (dx < o.rx) { o.win = true; S.stars += 3; a.sfx.good(); pop(S.x, G.by - G.bl, '+3', '#c6ff3d'); } } }
    else if (!o.hit && S.inv <= 0 && dx < o.rx * 0.9 + G.bw * 0.36 && dy < o.ry * 0.9 + G.bl * 0.4) {
      o.hit = true; S.hearts--; S.inv = 1.6; S.shake = 0.45; S.vx = Math.sign(S.x - o.x || 1) * G.vmax * 0.4; a.sfx.bad(); pop(S.x, G.by - G.bl, 'Ouch!', '#ff6b5a');
    }
  }
  S.things = S.things.filter(o => o.y < H + 120 && !o.gone);
  hud(a);
  if (S.hearts <= 0) a.end(S.stars, `You collected ${S.stars} star${S.stars === 1 ? '' : 's'}.`);
  else if (S.t >= ROUND) { S.finish = true; a.sfx.good(); a.end(S.stars, `You collected ${S.stars} star${S.stars === 1 ? '' : 's'}.`); }
}

// ---------- drawing ----------
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function star(g, x, y, r, rot = -Math.PI / 2) { g.beginPath(); for (let i = 0; i < 10; i++) { const t = rot + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q); } g.closePath(); }
function heart(g, x, y, s, on) {
  g.beginPath(); g.moveTo(x, y + s * 0.9); g.bezierCurveTo(x - s * 1.5, y - s * 0.1, x - s * 0.6, y - s, x, y - s * 0.3); g.bezierCurveTo(x + s * 0.6, y - s, x + s * 1.5, y - s * 0.1, x, y + s * 0.9);
  g.fillStyle = on ? '#ff6b5a' : 'rgba(244,247,242,.18)'; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(11,26,20,.6)'; g.stroke();
}

function drawWater(a, g, G) {
  const { W, H } = a, gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0c4a66'); gr.addColorStop(1, '#1483a0'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(244,247,242,.13)'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 26; i++) { // scrolling wave streaks at fixed pseudo-random spots
    const x = G.bank + ((i * 0.618034) % 1) * (W - 2 * G.bank), y = ((i * 0.3711 % 1) * H * 1.2 + S.dist) % (H * 1.2) - H * 0.1, w = 14 + (i % 4) * 7;
    g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 7, x + w, y); g.stroke();
  }
  for (const side of [0, 1]) { // wavy banks
    g.beginPath(); g.moveTo(side ? W : 0, -20);
    for (let y = -20; y <= H + 20; y += 20) { const e = G.bank + Math.sin((y - S.dist) / 70 + side * 2) * G.bank * 0.22; g.lineTo(side ? W - e : e, y); }
    g.lineTo(side ? W : 0, H + 20); g.closePath(); g.fillStyle = '#0b1a14'; g.fill(); g.lineWidth = 7; g.strokeStyle = '#2fb39a'; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#e9d9a0'; g.stroke();
  }
}

function drawThing(g, o, G, now) {
  g.save(); g.translate(o.x, o.y); if (o.hit) g.globalAlpha = 0.45;
  if (o.k === 'rock') {
    g.strokeStyle = 'rgba(244,247,242,.5)'; g.lineWidth = 3; g.beginPath(); g.ellipse(0, o.rx * 0.1, o.rx * 1.12 + Math.sin(now / 300 + o.seed * 9) * 2, o.rx * 1.02, 0, 0, 7); g.stroke();
    g.rotate(o.rot); g.beginPath(); for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4, q = o.rx * (0.82 + 0.18 * Math.sin(i * 2.4 + o.seed * 20)); g.lineTo(Math.cos(t) * q, Math.sin(t) * q); } g.closePath();
    g.fillStyle = '#6f7d84'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#27343a'; g.stroke();
    g.fillStyle = '#a9b6bb'; g.beginPath(); g.ellipse(-o.rx * 0.22, -o.rx * 0.25, o.rx * 0.32, o.rx * 0.2, 0.5, 0, 7); g.fill();
  } else if (o.k === 'log') {
    g.rotate(o.rot); rrect(g, -o.rx, -o.ry, o.rx * 2, o.ry * 2, o.ry * 0.8); g.fillStyle = '#8a5a2e'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#3d2410'; g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(61,36,16,.6)'; for (const f of [-0.35, 0.2]) { g.beginPath(); g.moveTo(-o.rx * 0.6, o.ry * f); g.lineTo(o.rx * 0.5, o.ry * f); g.stroke(); }
    g.fillStyle = '#d9a66a'; g.beginPath(); g.ellipse(o.rx * 0.82, 0, o.ry * 0.45, o.ry * 0.75, 0, 0, 7); g.fill(); g.stroke();
  } else if (o.k === 'coin') {
    const b = Math.sin(now / 250 + o.x) * 3; g.fillStyle = 'rgba(255,210,74,.25)'; g.beginPath(); g.arc(0, b, o.rx * 1.45, 0, 7); g.fill();
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(0, b, o.rx, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = '#a66b00'; g.stroke(); star(g, 0, b, o.rx * 0.62); g.fillStyle = '#fff6c9'; g.fill();
  } else { // lighthouse buoy gate
    const r = G.bw * 0.3, lit = Math.sin(now / 180) > 0;
    if (!o.done || o.win) { g.setLineDash([10, 12]); g.lineWidth = 5; g.strokeStyle = o.win ? '#c6ff3d' : 'rgba(198,255,61,.55)'; g.beginPath(); g.moveTo(-o.rx + r, 0); g.lineTo(o.rx - r, 0); g.stroke(); g.setLineDash([]); }
    for (const s of [-1, 1]) {
      const x = s * o.rx; g.fillStyle = 'rgba(244,247,242,.3)'; g.beginPath(); g.arc(x, 0, r * 1.35, 0, 7); g.fill();
      g.fillStyle = '#ff6b5a'; g.beginPath(); g.arc(x, 0, r, 0, 7); g.fill(); g.fillStyle = '#f4f7f2'; g.beginPath(); g.arc(x, 0, r * 0.62, 0, 7); g.fill();
      g.fillStyle = lit || o.win ? '#c6ff3d' : '#5b7a2a'; g.beginPath(); g.arc(x, 0, r * 0.32, 0, 7); g.fill(); g.lineWidth = 3; g.strokeStyle = '#3a1512'; g.beginPath(); g.arc(x, 0, r, 0, 7); g.stroke();
    }
  }
  g.restore();
}

function drawBoat(g, G, now) {
  const w = G.bw, l = G.bl;
  for (const k of S.wake) { const f = k.age / 0.9, sp = w * (0.12 + f * 0.75); g.fillStyle = `rgba(244,247,242,${0.4 * (1 - f)})`; for (const s of [-1, 1]) { g.beginPath(); g.arc(k.x + s * sp, k.y, 3 + f * 6, 0, 7); g.fill(); } }
  if (S.inv > 0 && S.hearts > 0 && Math.floor(now / 90) % 2) return; // blink while invulnerable
  g.save(); g.translate(S.x, G.by); g.rotate(clamp(S.vx / G.vmax, -1, 1) * 0.32 + S.steer * 0.1);
  if (S.boost > 0) { g.fillStyle = 'rgba(198,255,61,.55)'; g.beginPath(); g.moveTo(-w * 0.3, l * 0.45); g.lineTo(0, l * (0.8 + Math.random() * 0.25)); g.lineTo(w * 0.3, l * 0.45); g.fill(); }
  g.beginPath(); g.moveTo(0, -l / 2); g.bezierCurveTo(w * 0.6, -l * 0.2, w * 0.5, l * 0.3, w * 0.36, l / 2); g.lineTo(-w * 0.36, l / 2); g.bezierCurveTo(-w * 0.5, l * 0.3, -w * 0.6, -l * 0.2, 0, -l / 2); g.closePath();
  g.fillStyle = '#f4f7f2'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#0b1a14'; g.stroke();
  g.beginPath(); g.moveTo(0, -l * 0.36); g.bezierCurveTo(w * 0.36, -l * 0.12, w * 0.32, l * 0.25, w * 0.24, l * 0.4); g.lineTo(-w * 0.24, l * 0.4); g.bezierCurveTo(-w * 0.32, l * 0.25, -w * 0.36, -l * 0.12, 0, -l * 0.36); g.fillStyle = '#d9a66a'; g.fill();
  rrect(g, -w * 0.24, -l * 0.08, w * 0.48, l * 0.3, 6); g.fillStyle = '#ff6b5a'; g.fill(); g.lineWidth = 3; g.stroke();
  rrect(g, -w * 0.17, -l * 0.05, w * 0.34, l * 0.09, 3); g.fillStyle = '#9fe3f2'; g.fill();
  g.fillStyle = '#c6ff3d'; g.beginPath(); g.moveTo(0, -l * 0.3); g.lineTo(w * 0.2, -l * 0.23); g.lineTo(0, -l * 0.16); g.fill(); g.beginPath(); g.moveTo(0, -l * 0.32); g.lineTo(0, -l * 0.1); g.stroke();
  g.restore();
}

function drawWheel(a, g) { // bottom-centre indicator that turns with the steering value
  const r = clamp(a.H * 0.05, 24, 44), x = a.W / 2, y = a.H - r - 16;
  g.save(); g.translate(x, y); g.fillStyle = 'rgba(11,26,20,.55)'; g.beginPath(); g.arc(0, 0, r + 9, 0, 7); g.fill();
  g.rotate(S.steer * LOCK * 2 * Math.PI / 180); g.lineCap = 'round'; g.strokeStyle = S.boost > 0 ? '#c6ff3d' : '#d9a66a'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
  g.lineWidth = 4; for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(t) * (r + 7), Math.sin(t) * (r + 7)); g.stroke(); }
  g.fillStyle = '#f4f7f2'; g.beginPath(); g.arc(0, 0, r * 0.22, 0, 7); g.fill(); g.fillStyle = '#ff6b5a'; g.beginPath(); g.arc(0, -r, 6, 0, 7); g.fill(); g.restore();
  if (S.cool > 0 && S.boost <= 0) { g.strokeStyle = 'rgba(198,255,61,.7)'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, r + 13, -Math.PI / 2, -Math.PI / 2 + (1 - S.cool / 4) * Math.PI * 2); g.stroke(); }
}

function drawInset(a, g) { // small mirrored picture-in-picture so the player can see their hands are tracked
  const v = a.video; if (a.mode !== 'camera' || !v || v.readyState < 2 || !v.videoWidth) return;
  const { W, H } = a, iw = W * 0.22, ih = iw * v.videoHeight / v.videoWidth, ix = 14, iy = H - ih - 14;
  g.save(); rrect(g, ix, iy, iw, ih, 14); g.clip(); g.translate(ix + iw, iy); g.scale(-1, 1); g.drawImage(v, 0, 0, iw, ih); g.restore();
  // Joints are in full-screen pixels. The engine cover-fits the video to the screen, so undo that fit to land on the inset.
  const s = Math.max(W / v.videoWidth, H / v.videoHeight), fw = v.videoWidth * s, fh = v.videoHeight * s, ox = (W - fw) / 2, oy = (H - fh) / 2;
  const P = a.players[0]?.joints; let seen = 0;
  if (P) for (const i of [J.L_WRIST, J.R_WRIST]) if (P[i].v > 0.5) {
    seen++; g.fillStyle = '#c6ff3d'; g.strokeStyle = '#0b1a14'; g.lineWidth = 2; g.beginPath();
    g.arc(clamp(ix + (P[i].x - ox) / fw * iw, ix + 6, ix + iw - 6), clamp(iy + (P[i].y - oy) / fh * ih, iy + 6, iy + ih - 6), Math.max(6, iw * 0.035), 0, 7); g.fill(); g.stroke();
  }
  rrect(g, ix, iy, iw, ih, 14); g.lineWidth = 4; g.strokeStyle = seen === 2 ? '#c6ff3d' : '#ff6b5a'; g.stroke();
}

function banner(g, W, H, txt, col, y) {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${Math.min(W * 0.09, H * 0.13)}px ${FONT}`; g.lineWidth = 8; g.strokeStyle = 'rgba(11,26,20,.7)'; g.strokeText(txt, W / 2, y); g.fillStyle = col; g.fillText(txt, W / 2, y);
}

function draw(a, g) {
  const { W, H } = a, G = geo(a), now = performance.now(), left = ROUND - S.t;
  S.x = clamp(S.x, G.minX, G.maxX);
  g.save(); if (S.shake > 0) g.translate(Math.sin(now / 22) * S.shake * 18, Math.cos(now / 17) * S.shake * 12);
  drawWater(a, g, G);
  if (left < 5) { // the harbour quay slides in for the finish
    const y = lerp(-H * 0.22, 0, clamp((5 - left) / 5, 0, 1)), h = H * 0.16; g.fillStyle = '#8a5a2e'; g.fillRect(0, y, W, h); g.fillStyle = '#3d2410'; g.fillRect(0, y + h - 8, W, 8);
    for (let x = W * 0.08; x < W; x += W * 0.12) { g.fillStyle = '#3d2410'; g.fillRect(x - 3, y + h * 0.2, 6, h * 0.6); g.fillStyle = x % 2 < 1 ? '#c6ff3d' : '#ff6b5a'; g.beginPath(); g.moveTo(x + 3, y + h * 0.2); g.lineTo(x + 34, y + h * 0.33); g.lineTo(x + 3, y + h * 0.46); g.fill(); }
  }
  for (const o of S.things) drawThing(g, o, G, now);
  drawBoat(g, G, now);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${G.bw * 0.5}px ${FONT}`;
  for (const p of S.pops) { g.globalAlpha = clamp(p.life * 2, 0, 1); g.lineWidth = 5; g.strokeStyle = 'rgba(11,26,20,.7)'; g.strokeText(p.txt, p.x, p.y); g.fillStyle = p.col; g.fillText(p.txt, p.x, p.y); } g.globalAlpha = 1;
  g.restore();
  for (let i = 0; i < 3; i++) heart(g, 30 + i * 36, 78, 13, i < S.hearts);
  drawWheel(a, g); drawInset(a, g);
  if (S.finish) banner(g, W, H, 'Harbour reached!', '#c6ff3d', H * 0.36);
  else if (S.hearts <= 0) banner(g, W, H, 'Shipwrecked!', '#ff6b5a', H * 0.36);
}

if (typeof document !== 'undefined') runGame({
  id: 'captains-wheel', title: "Captain's Wheel", numPoses: 1, minPlayers: 1, mouse: true,
  how: 'Steer the boat down the river. Dodge rocks and logs, collect gold stars, and sail between the buoys for a bonus. Lift both hands high for a speed boost.',
  note: 'Sit back from the laptop until the camera sees your head, shoulders and both hands. Hold an imaginary steering wheel in front of your chest and tilt it to steer. With the mouse: move left and right to steer, hold the button to boost. Video never leaves this computer.',
  start(a) {
    S = { t: 0, stars: 0, hearts: 3, x: a.W / 2, vx: 0, steer: 0, lost: 0, raise: 0, boost: 0, cool: 0, inv: 0, shake: 0, dist: 0, rowAt: 0, rows: 0, gx: a.W / 2,
      things: [], wake: [], wakeT: 0, pops: [], finish: false };
    hud(a);
  },
  update, draw,
});

import { runGame, rand, lerp } from '../../shared/engine.js';

let S;
const goalBox = a => ({ l: a.W * 0.06, r: a.W * 0.94, t: a.H * 0.13, b: a.H * 0.97 });
const hud = a => a.hud({ Saves: S.saves, Level: S.level, Lives: S.lives, Best: Math.max(a.best, S.saves) });

function colliders(a) {
  if (a.mode === 'mouse') return a.hands();
  const c = [];
  for (const p of a.players) {
    const P = p.joints, k = p.sw, add = (i, r) => { if (P[i].v > 0.4) c.push({ x: P[i].x, y: P[i].y, r: k * r }); };
    if (p.head.v > 0.4) c.push(p.head);
    for (const h of p.hands) c.push(h);
    [13, 14].forEach(i => add(i, 0.25)); [25, 26, 27, 28].forEach(i => add(i, 0.28));
    [[13, 15], [14, 16]].forEach(([i, j]) => { if (P[i].v > 0.4 && P[j].v > 0.4) c.push({ x: (P[i].x + P[j].x) / 2, y: (P[i].y + P[j].y) / 2, r: k * 0.25 }); });
  }
  return c;
}

function spawn(a) {
  const G = goalBox(a), { W, H } = a; let x0, x1, y0, y1, R;
  if (a.mode === 'camera' && a.players.length) {
    // Aim inside the reach of one player, so seated laptop play and children both get fair shots.
    const p = a.players[Math.floor(Math.random() * a.players.length)], reach = Math.max(p.sw * 2.3, W * 0.16);
    x0 = p.cx - reach; x1 = p.cx + reach; y0 = p.head.y - p.sw * 0.9; y1 = Math.min(H * 0.95, p.cy + p.sw * 1.6); R = Math.max(p.sw * 0.4, 26);
  } else { x0 = G.l; x1 = G.r; y0 = G.t; y1 = G.b; R = Math.min(W, H) * 0.07; }
  x0 = Math.max(x0, G.l + R); x1 = Math.min(x1, G.r - R); y0 = Math.max(y0, G.t + R); y1 = Math.min(y1, G.b - R * 0.6);
  if (x1 < x0) x1 = x0; if (y1 < y0) y1 = y0;
  const dur = Math.max(0.72, 1.8 - 0.1 * (S.level - 1));
  S.ball = { sx: W / 2 + rand(-W * 0.05, W * 0.05), sy: H * 0.4, tx: rand(x0, x1), ty: rand(y0, y1), R, t: 0, dur,
    curve: rand(-1, 1) * W * 0.18 * Math.min(1, (S.level - 1) / 4), st: 'fly', x: W / 2, y: H * 0.4, r: 4, rot: 0, life: 0, vx: 0, vy: 0 };
  a.sfx.beep(160, 60, 0.12, 'triangle', 0.3);
}
function burst(x, y, col) { for (let i = 0; i < 18; i++) { const t = rand(0, Math.PI * 2), s = rand(120, 420); S.fx.push({ x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: rand(0.4, 0.8), col }); } }

function update(a, dt, now) {
  const { H } = a;
  for (const p of S.fx) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt; p.life -= dt; } S.fx = S.fx.filter(p => p.life > 0);
  if (S.flash) { S.flash.t -= dt; if (S.flash.t <= 0) S.flash = null; }
  S.shake = Math.max(0, S.shake - dt);
  const b = S.ball;
  if (!b) { if (!S.next) S.next = now + 300; if (now >= S.next && S.lives > 0) spawn(a); return; }
  if (b.st === 'fly') {
    b.t = Math.min(1, b.t + dt / b.dur); const p = b.t;
    b.x = lerp(b.sx, b.tx, p) + b.curve * Math.sin(Math.PI * p); b.y = lerp(b.sy, b.ty, p); b.r = 4 + (b.R - 4) * Math.pow(p, 1.6); b.rot += dt * 9;
    if (p > 0.7) for (const c of colliders(a)) if (Math.hypot(c.x - b.x, c.y - b.y) < c.r + b.r * 0.9) {
      b.st = 'out'; b.vx = (b.x - c.x) * 7 + rand(-200, 200); b.vy = -H * 0.9; b.life = 0.7;
      S.saves++; S.combo++; S.level = 1 + Math.floor(S.saves / 5);
      S.flash = { txt: S.combo >= 3 ? `SAVE x${S.combo}` : 'SAVE!', col: '#c6ff3d', t: 0.8 }; burst(b.x, b.y, '#c6ff3d'); a.sfx.good(); S.next = now + 650; hud(a); return;
    }
    if (p >= 1) {
      b.st = 'net'; b.life = 0.55; S.lives--; S.combo = 0; S.shake = 0.45; S.flash = { txt: 'GOAL!', col: '#ff6b5a', t: 0.9 }; burst(b.x, b.y, '#ff6b5a'); a.sfx.bad(); hud(a);
      if (S.lives <= 0) a.end(S.saves, `Full time. You made ${S.saves} save${S.saves === 1 ? '' : 's'}.`); else S.next = now + 900;
    }
  } else {
    b.life -= dt; if (b.st === 'out') { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += H * 2.2 * dt; b.r *= 1 - dt * 1.2; b.rot += dt * 14; } else b.r *= 1 - dt * 0.4;
    if (b.life <= 0) S.ball = null;
  }
}

function glove(g, x, y, r) {
  g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(x + 3, y + 4, r, 0, 7); g.fill();
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r); gr.addColorStop(0, '#e6ff9a'); gr.addColorStop(1, '#8fd11b');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.strokeStyle = '#13200a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, r * 0.55, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
}
function pent(g, x, y, r, t0) { g.beginPath(); for (let i = 0; i < 5; i++) { const t = t0 + i * Math.PI * 2 / 5; g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r); } g.closePath(); g.fill(); }
function drawBall(g, b) {
  const { x, y, r } = b; if (r < 1) return;
  if (b.st === 'fly') { g.fillStyle = `rgba(0,0,0,${0.25 * b.t})`; g.beginPath(); g.ellipse(x + r * 0.2, y + r * 1.05, r * 0.9, r * 0.22, 0, 0, 7); g.fill(); }
  g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05); gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#e7ebe6'); gr.addColorStop(1, '#9aa49c');
  g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); g.fillStyle = '#1b211d'; pent(g, x, y, r * 0.3, b.rot);
  for (let i = 0; i < 5; i++) { const t = b.rot + i * Math.PI * 2 / 5 + Math.PI / 5; pent(g, x + Math.cos(t) * r * 0.82, y + Math.sin(t) * r * 0.82, r * 0.3, t); }
  g.restore(); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
}

function draw(a, g) {
  const { W, H } = a;
  if (!a.drawCamera(0.5)) {
    const sky = g.createLinearGradient(0, 0, 0, H * 0.45); sky.addColorStop(0, '#050d0a'); sky.addColorStop(1, '#123326'); g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.45);
    for (const fx of [0.12, 0.88]) { const l = g.createRadialGradient(W * fx, H * 0.04, 0, W * fx, H * 0.04, H * 0.5); l.addColorStop(0, 'rgba(255,255,230,.35)'); l.addColorStop(1, 'rgba(255,255,230,0)'); g.fillStyle = l; g.fillRect(0, 0, W, H * 0.6); }
    const n = 8; for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#1a4d35' : '#16442e'; const y0 = H * 0.4 + H * 0.6 * Math.pow(i / n, 1.4), y1 = H * 0.4 + H * 0.6 * Math.pow((i + 1) / n, 1.4); g.fillRect(0, y0, W, y1 - y0 + 1); }
  }
  const G = goalBox(a), sh = S.shake ? Math.sin(performance.now() / 25) * S.shake * 10 : 0, step = Math.max(26, W / 30);
  g.save(); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1;
  for (let x = G.l; x <= G.r; x += step) { g.beginPath(); g.moveTo(x + sh, G.t); g.lineTo(x + sh * 0.5, G.b); g.stroke(); }
  for (let y = G.t; y <= G.b; y += step) { g.beginPath(); g.moveTo(G.l, y + sh); g.lineTo(G.r, y + sh); g.stroke(); }
  g.lineCap = 'round'; g.lineWidth = Math.max(8, W * 0.01); g.strokeStyle = '#f4f7f2'; g.beginPath(); g.moveTo(G.l, G.b); g.lineTo(G.l, G.t); g.lineTo(G.r, G.t); g.lineTo(G.r, G.b); g.stroke(); g.restore();
  if (a.mode === 'camera') for (const p of a.players) { a.drawSkeleton(p); for (const h of p.hands) glove(g, h.x, h.y, h.r); }
  else for (const h of a.hands()) glove(g, h.x, h.y, h.r);
  if (S.ball) drawBall(g, S.ball);
  for (const p of S.fx) { g.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4)); g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, 4, 0, 7); g.fill(); } g.globalAlpha = 1;
  if (S.flash) {
    const al = Math.min(1, S.flash.t * 2), s = 1 + (1 - al) * 0.3; g.save(); g.globalAlpha = al; g.translate(W / 2, H * 0.3); g.scale(s, s); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${Math.min(W, H) * 0.16}px 'Lilita One',Nunito,sans-serif`; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.5)'; g.strokeText(S.flash.txt, 0, 0); g.fillStyle = S.flash.col; g.fillText(S.flash.txt, 0, 0); g.restore();
  }
}

runGame({
  id: 'goalie', title: 'Goalie',
  how: 'Shots fly at you. Block them with your hands, head or elbows. Let in five and the match is over.',
  start(a) { S = { saves: 0, lives: 5, level: 1, combo: 0, ball: null, next: 0, fx: [], flash: null, shake: 0 }; hud(a); },
  update, draw,
});

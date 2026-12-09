import { runGame, rand, lerp, clamp } from '../../shared/engine.js';

const ROUND = 75;
const FONT = "'Lilita One',Nunito,sans-serif";
const COLS = ['#5ad1ff', '#ff8ad4', '#b58cff', '#6dffb0', '#ff9d5c', '#ff7a8a'];
const PCOL = ['#c6ff3d', '#5ad1ff'];           // hand colour per player (left, right)
const GOLD = '#ffd23d', STINK = '#6b6a2a';
let S;

const total = () => S.score[0] + S.score[1];
function hud(a) {
  const time = Math.max(0, Math.ceil(ROUND - S.t));
  if (S.two) a.hud({ Left: S.score[0], Right: S.score[1], Total: total(), Time: time });
  else a.hud({ Score: total(), Time: time, Best: Math.max(a.best, total()) });
}

// Things that can pop bubbles. Heads only pop good bubbles (see update), because a
// seated player cannot move their head out of the way of a stinky one.
function touchers(a) {
  const c = a.hands().map(h => ({ ...h, hand: true }));
  if (a.mode === 'camera') a.players.forEach((p, i) => { if (p.head.v > 0.5) c.push({ x: p.head.x, y: p.head.y, r: p.head.r, player: i, hand: false }); });
  return c;
}

function spawn(a) {
  const { W, H } = a, prog = clamp(S.t / ROUND, 0, 1);
  let r, x0, x1;
  if (a.mode === 'camera' && a.players.length) {
    const p = a.players[Math.floor(Math.random() * a.players.length)];
    r = Math.max(26, p.sw * rand(0.38, 0.55));
    x0 = p.cx - 2.3 * p.sw; x1 = p.cx + 2.3 * p.sw;
  } else { r = Math.min(W, H) * rand(0.055, 0.082); x0 = 0; x1 = W; }
  x0 = Math.max(x0, W * 0.06 + r); x1 = Math.min(x1, W * 0.94 - r); if (x1 < x0) x0 = x1 = clamp((x0 + x1) / 2, r, W - r);
  const k = Math.random();
  const kind = S.t > 4 && k < 0.13 ? 'stinky' : k > 0.93 ? 'gold' : 'good';
  S.bubbles.push({ kind, r: kind === 'gold' ? r * 0.9 : r, bx: rand(x0, x1), x: 0, y: H + r * 1.3,
    vy: H * lerp(0.16, 0.29, prog) * rand(0.85, 1.15) * (kind === 'gold' ? 1.2 : 1),
    ph: rand(0, 7), fq: rand(1.2, 2.2), amp: r * rand(0.3, 0.7), col: COLS[Math.floor(Math.random() * COLS.length)] });
}

function burst(x, y, col, n = 14) {
  for (let i = 0; i < n; i++) { const t = rand(0, Math.PI * 2), s = rand(90, 340); S.fx.push({ x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: rand(0.35, 0.7), col, r: rand(3, 6) }); }
}
const floatText = (x, y, txt, col) => S.txt.push({ x, y, txt, col, life: 0.9 });

function update(a, dt) {
  const { W, H } = a;
  if (a.mode === 'camera' && a.players.length > 1) S.two = true;
  S.t += dt;
  for (const p of S.fx) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt; } S.fx = S.fx.filter(p => p.life > 0);
  for (const p of S.txt) { p.y -= 60 * dt; p.life -= dt; } S.txt = S.txt.filter(p => p.life > 0);
  S.pulse = Math.max(0, S.pulse - dt * 3);

  const prog = clamp(S.t / ROUND, 0, 1);
  S.next -= dt;
  if (S.next <= 0 && S.bubbles.length < 16) { spawn(a); S.next = lerp(0.85, 0.4, prog) * rand(0.75, 1.25) * (S.two ? 0.7 : 1); }

  const T = touchers(a);
  for (const b of S.bubbles) {
    b.y -= b.vy * dt; b.ph += b.fq * dt; b.x = clamp(b.bx + Math.sin(b.ph) * b.amp, b.r, W - b.r);
    if (b.y < 60 + b.r * 0.5 || b.y > H) continue;            // not under the HUD bar, not before it is on screen
    for (const c of T) {
      if (b.kind === 'stinky' && !c.hand) continue;
      if (Math.hypot(c.x - b.x, c.y - b.y) > c.r + b.r * 0.9) continue;
      const pl = S.two ? clamp(c.player || 0, 0, 1) : 0; b.dead = true;
      if (b.kind === 'stinky') {
        S.score[pl] = Math.max(0, S.score[pl] - 2); S.streak = 0; S.shake = 0.35;
        burst(b.x, b.y, STINK, 18); floatText(b.x, b.y, '-2', '#ff6b5a'); a.sfx.bad();
      } else {
        const pts = b.kind === 'gold' ? 5 : 1; S.score[pl] += pts; S.popped++; S.streak++; S.pulse = 1;
        burst(b.x, b.y, b.kind === 'gold' ? GOLD : b.col, b.kind === 'gold' ? 26 : 14);
        floatText(b.x, b.y, '+' + pts, b.kind === 'gold' ? GOLD : '#f4f7f2');
        if (b.kind === 'gold') a.sfx.good(); else a.sfx.pop();
      }
      break;
    }
  }
  S.bubbles = S.bubbles.filter(b => !b.dead && b.y > -b.r * 2);
  S.shake = Math.max(0, S.shake - dt);

  const left = ROUND - S.t;
  if (left <= 5 && Math.ceil(left) !== S.lastTick && left > 0) { S.lastTick = Math.ceil(left); a.sfx.tick(); }
  hud(a);
  if (left <= 0) { hud(a); a.end(total(), `You popped ${S.popped} bubble${S.popped === 1 ? '' : 's'}.`); }
}

// ---------- drawing ----------
function drawBubble(g, b, now) {
  const { x, y, r } = b;
  if (b.kind === 'stinky') return drawStinky(g, b, now);
  const gold = b.kind === 'gold';
  g.save();
  if (gold) { g.shadowColor = GOLD; g.shadowBlur = r * 0.7; }
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  if (gold) { gr.addColorStop(0, '#fffbe0'); gr.addColorStop(0.55, GOLD); gr.addColorStop(1, '#e08a00'); }
  else { gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(0.35, b.col + 'aa'); gr.addColorStop(1, b.col); }
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.restore();
  g.strokeStyle = gold ? '#fff3b0' : 'rgba(255,255,255,.75)'; g.lineWidth = Math.max(2, r * 0.07); g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineCap = 'round'; g.lineWidth = Math.max(2, r * 0.1); g.beginPath(); g.arc(x, y, r * 0.68, Math.PI * 1.1, Math.PI * 1.45); g.stroke();
  if (gold) {                                   // star in the middle
    g.fillStyle = '#fffbe0'; g.beginPath(); const t0 = now / 600;
    for (let i = 0; i < 10; i++) { const t = t0 + i * Math.PI / 5, rr = i % 2 ? r * 0.22 : r * 0.5; g.lineTo(x + Math.cos(t) * rr, y + Math.sin(t) * rr); }
    g.closePath(); g.fill();
  }
}
function drawStinky(g, b, now) {
  const { x, y, r } = b;
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  // three wavy stink lines above
  g.strokeStyle = '#b7c94a'; g.lineWidth = Math.max(3, r * 0.1);
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    for (let k = 0; k <= 8; k++) { const yy = y - r * 1.15 - k * r * 0.09, xx = x + i * r * 0.5 + Math.sin(k * 0.9 + now / 200 + i) * r * 0.12; k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
    g.stroke();
  }
  // lumpy blob body, so it differs from round bubbles by outline as well as colour
  g.beginPath();
  for (let i = 0; i <= 40; i++) { const t = i / 40 * Math.PI * 2, rr = r * (1 + 0.11 * Math.sin(t * 7 + b.ph * 0.6)); const px = x + Math.cos(t) * rr, py = y + Math.sin(t) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
  g.closePath();
  const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 1.1); gr.addColorStop(0, '#9a9a45'); gr.addColorStop(1, '#4a4420');
  g.fillStyle = gr; g.fill(); g.strokeStyle = '#2a2610'; g.lineWidth = Math.max(3, r * 0.09); g.stroke();
  // frowning face
  g.fillStyle = '#f4f7f2'; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * r * 0.33, y - r * 0.15, r * 0.17, 0, 7); g.fill(); }
  g.fillStyle = '#1b1a0c'; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * r * 0.33, y - r * 0.12, r * 0.08, 0, 7); g.fill(); }
  g.strokeStyle = '#1b1a0c'; g.lineWidth = Math.max(3, r * 0.09);
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * r * 0.55, y - r * 0.48); g.lineTo(x + s * r * 0.16, y - r * 0.34); g.stroke(); }   // angry brows
  g.beginPath(); g.arc(x, y + r * 0.62, r * 0.36, Math.PI * 1.2, Math.PI * 1.8); g.stroke();                                               // frown
  g.restore();
}

function drawHand(g, h, col) {
  const { x, y } = h, r = h.r;
  g.save(); g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.arc(x + 3, y + 4, r, 0, 7); g.fill();
  g.fillStyle = col; g.strokeStyle = '#0b1a14'; g.lineWidth = Math.max(2, r * 0.09);
  const side = h.side === 'left' ? 1 : -1;                    // thumb points inwards
  g.beginPath(); g.arc(x + side * r * 0.85, y + r * 0.1, r * 0.38, 0, 7); g.fill(); g.stroke();
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#0b1a14'; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * r * 0.32, y - r * 0.15, r * 0.11, 0, 7); g.fill(); }
  g.lineCap = 'round'; g.beginPath(); g.arc(x, y + r * 0.05, r * 0.45, Math.PI * 0.15, Math.PI * 0.85); g.stroke();   // smile
  g.restore();
}

function drawSea(g, W, H, now) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#12648a'); gr.addColorStop(0.55, '#0d3f52'); gr.addColorStop(1, '#0b1a14');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.save(); g.globalAlpha = 0.07; g.fillStyle = '#f4f7f2';   // light rays
  for (let i = 0; i < 5; i++) { const x = W * (0.1 + i * 0.2) + Math.sin(now / 3000 + i) * W * 0.03; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + W * 0.07, 0); g.lineTo(x + W * 0.02 - W * 0.12, H); g.lineTo(x - W * 0.2, H); g.closePath(); g.fill(); }
  g.restore();
  g.fillStyle = '#0f2c22'; g.beginPath(); g.moveTo(0, H);     // sandy hills
  for (let i = 0; i <= 20; i++) g.lineTo(W * i / 20, H * 0.93 - Math.sin(i * 0.9) * H * 0.025);
  g.lineTo(W, H); g.closePath(); g.fill();
  g.lineCap = 'round'; g.lineWidth = Math.max(8, W * 0.009);  // seaweed
  for (let i = 0; i < 9; i++) {
    const x = W * (0.05 + i * 0.115), h = H * (0.1 + (i * 37 % 10) / 100); g.strokeStyle = i % 2 ? '#1f6b46' : '#2b8a57'; g.beginPath(); g.moveTo(x, H);
    for (let k = 1; k <= 8; k++) g.lineTo(x + Math.sin(now / 900 + i + k * 0.6) * k * 3, H - h * k / 8);
    g.stroke();
  }
}

function draw(a, g) {
  const { W, H } = a, now = performance.now();
  if (!a.drawCamera(0.4)) drawSea(g, W, H, now);
  g.save(); if (S.shake) g.translate(Math.sin(now / 22) * S.shake * 14, 0);
  for (const b of S.bubbles) drawBubble(g, b, now);
  g.restore();

  if (a.mode === 'camera') a.players.forEach((p, i) => {
    const col = PCOL[i % 2];
    if (p.head.v > 0.5) { g.strokeStyle = col; g.lineWidth = 4; g.setLineDash([10, 10]); g.beginPath(); g.arc(p.head.x, p.head.y, p.head.r, 0, 7); g.stroke(); g.setLineDash([]); }
    for (const h of p.hands) drawHand(g, h, col);
  });
  else for (const h of a.hands()) drawHand(g, h, PCOL[0]);

  for (const p of S.fx) { g.globalAlpha = clamp(p.life * 2, 0, 1); g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill(); }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (const p of S.txt) {
    g.globalAlpha = clamp(p.life * 2, 0, 1); g.font = `${Math.min(W, H) * 0.07}px ${FONT}`;
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(p.txt, p.x, p.y); g.fillStyle = p.col; g.fillText(p.txt, p.x, p.y);
  }
  g.globalAlpha = 1;
  if (S.streak >= 3) {
    const s = 1 + S.pulse * 0.25; g.save(); g.translate(W / 2, Math.max(96, H * 0.14)); g.scale(s, s);
    g.font = `${Math.min(W, H) * 0.075}px ${FONT}`; g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,.55)';
    const t = `Combo x${S.streak}`; g.strokeText(t, 0, 0); g.fillStyle = S.streak >= 10 ? GOLD : '#c6ff3d'; g.fillText(t, 0, 0); g.restore();
  }
}

runGame({
  id: 'bubble-pop', title: 'Bubble Pop',
  how: 'Pop the bubbles with your hands or your head. Golden bubbles are worth 5. Keep your hands away from the grumpy stinky ones.',
  minPlayers: 1, numPoses: 2, mouse: true,
  start(a) {
    S = { t: 0, score: [0, 0], popped: 0, streak: 0, pulse: 0, shake: 0, next: 0.2, lastTick: 0, bubbles: [], fx: [], txt: [], two: a.mode === 'camera' && a.players.length > 1 };
    hud(a);
  },
  update, draw,
});

import { runGame, rand, lerp, clamp } from '../../shared/engine.js';

// Bridge Builders: hold a plank between two hands, catch the falling animals and tilt the plank to roll them into the baskets.
const FONT = "'Lilita One',Nunito,sans-serif";
const PCOL = ['#c6ff3d', '#ff6b5a'];          // hand marker colour per player
const KINDS = {                               // want: index of the matching basket (0 left, 1 right, -1 either)
  chick: { col: '#ffd23f', dark: '#b97a0a', want: 0 },
  frog: { col: '#7ed957', dark: '#2f7d33', want: 1 },
  hog: { col: '#c58a5c', dark: '#5e3b27', want: -1 },
};
const HOLD = 700;                             // ms a lost hand keeps its bridge end
let S;

const hud = a => a.hud({ Saved: S.saved, 'Misses left': S.misses, Best: Math.max(a.best, S.saved) });
const animalR = a => clamp(a.unit * 0.3, 24, 40);
const thickOf = r => clamp(r * 0.55, 14, 22);
const baskets = a => [0.12, 0.88].map((f, i) => ({ i, x: a.W * f, y: a.H * 0.8, hw: Math.min(a.W * 0.095, a.H * 0.2), h: a.H * 0.13, kind: i ? 'frog' : 'chick' }));

// ---------- bridge ----------
function trackBridge(a, now, dt) {
  const { W, H } = a, tg = [null, null], at = (h, col) => ({ x: h.x, y: h.y, col });
  if (a.mode === 'mouse') {
    // Plank centred on the pointer. Pointer left of centre tips it left, right of centre tips it right.
    const p = a.pointer || { x: W / 2, y: H * 0.55 }, t = clamp((p.x - W / 2) / (W / 2), -1, 1);
    const ang = Math.sign(t) * Math.max(0, Math.abs(t) - 0.08) * 0.46, hl = W * 0.2;
    const cx = clamp(p.x, W * 0.24, W * 0.76), cy = clamp(p.y, H * 0.2, H * 0.74);
    tg[0] = { x: cx - Math.cos(ang) * hl, y: cy - Math.sin(ang) * hl, col: 0 };
    tg[1] = { x: cx + Math.cos(ang) * hl, y: cy + Math.sin(ang) * hl, col: 0 };
  } else if (a.players.length >= 2) {
    const L = a.players[0], R = a.players[a.players.length - 1], mid = (L.cx + R.cx) / 2;
    [L, R].forEach((p, i) => { const h = p.hands.slice().sort((u, v) => Math.abs(u.x - mid) - Math.abs(v.x - mid))[0]; if (h) tg[i] = at(h, i); });
  } else if (a.players.length === 1) {
    const hs = a.players[0].hands.slice().sort((u, v) => u.x - v.x);
    if (hs.length === 2) hs.forEach((h, i) => { tg[i] = at(h, 0); });
    else if (hs.length === 1) tg[hs[0].side === 'left' ? 0 : 1] = at(hs[0], 0);
  }
  let fresh = true;
  for (let i = 0; i < 2; i++) {
    const t = tg[i], q = S.ends[i];
    if (t) {
      const k = q.has && now - q.seen < HOLD ? 1 - Math.exp(-18 * dt) : 1;
      q.x = lerp(q.x, clamp(t.x, W * 0.02, W * 0.98), k); q.y = lerp(q.y, clamp(t.y, H * 0.1, H * 0.78), k);
      q.col = t.col; q.seen = now; q.has = true;
    }
    if (!q.has || now - q.seen > HOLD) fresh = false;
  }
  S.alpha = clamp(S.alpha + (fresh ? dt / 0.15 : -dt / 0.4), 0, 1);
}
function geom() {
  let [A, B] = S.ends; if (A.x > B.x) [A, B] = [B, A];
  const dx = B.x - A.x, dy = B.y - A.y, len = Math.max(1, Math.hypot(dx, dy));
  return { A, B, len, ux: dx / len, uy: dy / len };
}

// ---------- game logic ----------
function burst(x, y, col) { for (let i = 0; i < 14; i++) { const t = rand(0, Math.PI * 2), s = rand(80, 320); S.fx.push({ x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s - 120, life: rand(0.4, 0.8), col }); } }

function spawn(a, B, r) {
  const m = (B.B.x - B.A.x) * 0.18, kinds = S.match ? ['chick', 'chick', 'frog', 'frog', 'hog'] : ['chick', 'frog', 'hog'];
  const x = clamp(rand(B.A.x + m, Math.max(B.A.x + m, B.B.x - m)), a.W * 0.08, a.W * 0.92);
  S.animals.push({ kind: kinds[Math.floor(Math.random() * kinds.length)], st: 'drop', x, y: -r, rot: 0, s: 0, v: 0, vx: 0, vy: 0, d: null, side: null, life: 0, ph: rand(0, 6) });
}
function score(a, q, b, now) {
  const pts = S.match && KINDS[q.kind].want === b.i ? 2 : 1;
  S.saved += pts; S.count++; q.st = 'home'; q.life = 0.45; q.b = b.i;
  S.pops.push({ x: b.x, y: b.y - 20, txt: '+' + pts, col: pts > 1 ? '#c6ff3d' : '#f4f7f2', t: 1 });
  burst(b.x, b.y, KINDS[q.kind].col); a.sfx.good();
  if (!S.match && S.count >= 4) { S.match = true; S.matchT = 2.5; a.sfx.beep(660, 990, 0.3, 'triangle', 0.12); }
  S.next = Math.max(S.next, now + 500); hud(a);
}

function update(a, dt, now) {
  const { H } = a, r = animalR(a), T = thickOf(r), solid = S.alpha > 0.3, B = geom(), bk = baskets(a), G = H * 1.5;
  S.t += dt; S.matchT = Math.max(0, S.matchT - dt);
  for (const p of S.fx) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt; } S.fx = S.fx.filter(p => p.life > 0);
  for (const p of S.pops) { p.y -= 50 * dt; p.t -= dt; } S.pops = S.pops.filter(p => p.t > 0);
  // About 4 s from the top to mid screen at first, ramping gently with score and time.
  const fall = H * 0.125 * Math.min(2.6, 1 + S.count * 0.03 + S.t / 150);
  const maxLive = S.count >= 7 ? 2 : 1, live = S.animals.filter(q => q.st !== 'home').length;
  if (!S.next) S.next = now + 500;
  if (solid && live < maxLive && now >= S.next) { spawn(a, B, r); S.next = now + (maxLive > 1 ? 1600 : 600); }

  for (const q of S.animals) {
    const y0 = q.y;
    if (q.st === 'drop') {
      q.y += fall * (solid ? 1 : 0.25) * dt;   // wait in the air while the bridge is missing
      if (solid) {
        const px = q.x - B.A.x, py = q.y - B.A.y, s = px * B.ux + py * B.uy, d = py * B.ux - px * B.uy, pad = r * 0.6;
        const inSpan = s > -pad && s < B.len + pad;
        if (inSpan && (Math.abs(d) < r * 1.3 + T / 2 || (q.d !== null && q.d < 0 && d >= 0))) { q.st = 'on'; q.s = clamp(s, 2, B.len - 2); q.v = 0; a.sfx.pop(); }
        q.d = inSpan ? d : null;
      } else q.d = null;
    }
    if (q.st === 'on') {
      if (!solid) { q.st = 'fly'; q.side = null; q.vx = 0; q.vy = 0; }
      else {
        // 1D physics along the plank: gravity along the slope, friction, and a dead zone so a level bridge holds still.
        const acc = Math.abs(B.uy) > 0.04 ? H * 2 * B.uy : 0;
        q.v = (q.v + acc * dt) * Math.exp(-(acc ? 1 : 4) * dt); q.s += q.v * dt; q.rot += q.v * dt / r;
        const off = r * 0.92 + T / 2, sc = clamp(q.s, 0, B.len);
        q.x = B.A.x + B.ux * sc + B.uy * off; q.y = B.A.y + B.uy * sc - B.ux * off;
        if (q.s < 0 || q.s > B.len) { q.st = 'fly'; q.side = q.s < 0 ? 0 : 1; q.vx = q.v * B.ux; q.vy = q.v * B.uy; }
      }
    } else if (q.st === 'fly') {
      q.vy += G * dt;
      const b = q.side === null ? null : bk[q.side];
      if (b && q.y < b.y) {                    // gentle steering towards the basket on that side
        const tr = (-q.vy + Math.sqrt(q.vy * q.vy + 2 * G * (b.y - q.y))) / G;
        q.vx += ((b.x - q.x) / Math.max(tr, 0.1) - q.vx) * Math.min(1, 5 * dt);
      }
      q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vx * dt / r;
    } else if (q.st === 'home') {
      const b = bk[q.b]; q.life -= dt; q.x = lerp(q.x, b.x, Math.min(1, 8 * dt)); q.y += H * 0.12 * dt;
    }
    if (q.st === 'drop' || q.st === 'fly') {
      const b = bk.find(k => y0 < k.y && q.y >= k.y && Math.abs(q.x - k.x) < k.hw * 1.1);
      if (b) score(a, q, b, now);
      else if (q.y > H + r) {
        q.st = 'gone'; S.misses--; a.sfx.bad(); S.next = Math.max(S.next, now + 700); hud(a);
        S.pops.push({ x: clamp(q.x, 60, a.W - 60), y: H - 40, txt: 'Oops', col: '#ff6b5a', t: 1 });
      }
    }
  }
  S.animals = S.animals.filter(q => q.st !== 'gone' && !(q.st === 'home' && q.life <= 0));
  if (S.misses <= 0) a.end(S.saved, `You carried ${S.saved} animal${S.saved === 1 ? '' : 's'} home.`);
}

// ---------- drawing ----------
const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
function drawAnimal(g, kind, x, y, r, rot = 0, scale = 1) {
  const K = KINDS[kind]; g.save(); g.translate(x, y); g.rotate(rot); g.scale(scale, scale); g.lineWidth = Math.max(2, r * 0.09); g.strokeStyle = K.dark; g.lineJoin = 'round';
  if (kind === 'hog') {                        // spikes around the back
    g.fillStyle = K.dark;
    for (let i = 0; i < 9; i++) { const t = -Math.PI * 1.15 + i * Math.PI * 1.3 / 8; g.beginPath(); g.moveTo(Math.cos(t - 0.2) * r * 0.9, Math.sin(t - 0.2) * r * 0.9); g.lineTo(Math.cos(t) * r * 1.32, Math.sin(t) * r * 1.32); g.lineTo(Math.cos(t + 0.2) * r * 0.9, Math.sin(t + 0.2) * r * 0.9); g.fill(); }
  }
  if (kind === 'frog') { g.fillStyle = K.col; for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * r * 0.48, -r * 0.72, r * 0.36, 0, 7); g.fill(); g.stroke(); } }
  if (kind === 'chick') { g.fillStyle = K.dark; g.beginPath(); g.moveTo(-r * 0.2, -r * 0.9); g.lineTo(-r * 0.12, -r * 1.3); g.lineTo(0, -r * 1.02); g.lineTo(r * 0.14, -r * 1.34); g.lineTo(r * 0.2, -r * 0.9); g.fill(); }
  g.fillStyle = K.col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.22)'; disc(g, -r * 0.35, -r * 0.4, r * 0.3);
  const ey = kind === 'frog' ? -r * 0.72 : -r * 0.12, ex = kind === 'frog' ? r * 0.48 : r * 0.36;
  if (kind === 'hog') { g.fillStyle = '#f3d6b3'; g.beginPath(); g.ellipse(0, r * 0.2, r * 0.68, r * 0.6, 0, 0, 7); g.fill(); g.fillStyle = '#20140e'; disc(g, 0, r * 0.32, r * 0.13); }
  if (kind === 'chick') {
    g.fillStyle = '#ff8a3d'; g.beginPath(); g.moveTo(-r * 0.2, r * 0.1); g.lineTo(r * 0.2, r * 0.1); g.lineTo(0, r * 0.42); g.closePath(); g.fill();
    g.fillStyle = K.dark; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * r * 0.86, r * 0.22, r * 0.16, r * 0.34, sx * 0.35, 0, 7); g.fill(); }
  }
  if (kind === 'frog') { g.beginPath(); g.arc(0, r * 0.05, r * 0.55, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); }
  for (const sx of [-1, 1]) {
    if (kind === 'frog') { g.fillStyle = '#fff'; disc(g, sx * ex, ey, r * 0.22); }
    g.fillStyle = '#16110c'; disc(g, sx * ex, ey, r * 0.12); g.fillStyle = '#fff'; disc(g, sx * ex - r * 0.04, ey - r * 0.04, r * 0.04);
  }
  g.restore();
}

function drawBasket(g, b, front) {
  const K = KINDS[b.kind], pulse = S.matchT > 0 ? 0.5 + 0.5 * Math.sin(S.matchT * 12) : 0;
  if (!front) { g.fillStyle = '#2a1a0f'; g.beginPath(); g.ellipse(b.x, b.y, b.hw, b.h * 0.2, 0, 0, 7); g.fill(); return; }
  g.save(); g.beginPath(); g.moveTo(b.x - b.hw, b.y); g.quadraticCurveTo(b.x, b.y + b.h * 0.4, b.x + b.hw, b.y); g.lineTo(b.x + b.hw * 0.78, b.y + b.h); g.lineTo(b.x - b.hw * 0.78, b.y + b.h); g.closePath();
  g.fillStyle = '#a8713d'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#4b2e17'; g.stroke(); g.clip();
  g.strokeStyle = 'rgba(75,46,23,.55)'; g.lineWidth = 2;
  for (let i = -6; i <= 6; i++) { g.beginPath(); g.moveTo(b.x + i * b.hw * 0.2, b.y); g.lineTo(b.x + i * b.hw * 0.16, b.y + b.h); g.stroke(); }
  g.fillStyle = K.col; g.fillRect(b.x - b.hw, b.y + b.h * 0.72, b.hw * 2, b.h * 0.3); g.restore();
  g.lineCap = 'round'; g.lineWidth = 7 + pulse * 6; g.strokeStyle = K.col; g.beginPath(); g.moveTo(b.x - b.hw, b.y); g.quadraticCurveTo(b.x, b.y + b.h * 0.4, b.x + b.hw, b.y); g.stroke();
  g.fillStyle = 'rgba(11,26,20,.55)'; disc(g, b.x, b.y + b.h * 0.5, b.h * 0.3);
  drawAnimal(g, b.kind, b.x, b.y + b.h * 0.52, b.h * 0.2 * (1 + pulse * 0.15));
}

function drawBridge(g, T) {
  if (S.alpha <= 0.01) return;
  const { A, B, len, ux, uy } = geom(), line = (w, col, oy = 0) => { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(A.x, A.y + oy); g.lineTo(B.x, B.y + oy); g.stroke(); };
  g.save(); g.globalAlpha = S.alpha; g.lineCap = 'round';
  line(T + 8, 'rgba(0,0,0,.3)', 6); line(T + 7, '#5a3720'); line(T, '#dda05c'); line(T * 0.25, 'rgba(255,236,200,.45)', -T * 0.22);
  g.lineCap = 'butt'; g.strokeStyle = 'rgba(90,55,32,.75)'; g.lineWidth = 2.5;
  const n = Math.max(1, Math.round(len / 48));
  for (let i = 1; i < n; i++) { const x = A.x + ux * len * i / n, y = A.y + uy * len * i / n; g.beginPath(); g.moveTo(x - uy * T / 2, y + ux * T / 2); g.lineTo(x + uy * T / 2, y - ux * T / 2); g.stroke(); }
  for (const e of S.ends) {                    // hand markers, one colour per player
    g.fillStyle = 'rgba(0,0,0,.3)'; disc(g, e.x + 2, e.y + 4, T * 0.95); g.fillStyle = PCOL[e.col] || PCOL[0]; disc(g, e.x, e.y, T * 0.95);
    g.lineWidth = 3; g.strokeStyle = '#0b1a14'; g.beginPath(); g.arc(e.x, e.y, T * 0.95, 0, 7); g.stroke(); g.fillStyle = '#0b1a14'; disc(g, e.x, e.y, T * 0.3);
  }
  g.restore();
}

function meadow(a, g) {
  const { W, H } = a, sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#07120d'); sky.addColorStop(0.75, '#15402d'); sky.addColorStop(1, '#1d5a3c');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(244,247,242,.55)'; for (let i = 0; i < 46; i++) disc(g, (i * 0.618 % 1) * W, (i * 0.377 % 1) * H * 0.55, 1 + (i % 3) * 0.5);
  g.fillStyle = 'rgba(244,247,242,.9)'; disc(g, W * 0.8, H * 0.2, H * 0.06); g.fillStyle = '#0c1f17'; disc(g, W * 0.8 + H * 0.025, H * 0.2 - H * 0.012, H * 0.05);
  g.fillStyle = '#123828'; g.beginPath(); g.ellipse(W * 0.24, H * 1.04, W * 0.5, H * 0.3, 0, 0, 7); g.fill();
  g.fillStyle = '#18482f'; g.beginPath(); g.ellipse(W * 0.8, H * 1.08, W * 0.55, H * 0.3, 0, 0, 7); g.fill();
  g.fillStyle = '#1f5c3a'; g.fillRect(0, H * 0.93, W, H * 0.07);
  g.strokeStyle = '#2c7a4c'; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 40; i++) { const x = (i * 0.731 % 1) * W, y = H * 0.94 + (i % 4) * H * 0.012; g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x - 2, y - 12); g.moveTo(x + 5, y); g.lineTo(x + 2, y - 12); g.stroke(); }
}

function draw(a, g) {
  const { W, H } = a, now = performance.now(), dt = Math.min(0.05, (now - (S.last || now)) / 1000), r = animalR(a), T = thickOf(r), bk = baskets(a);
  S.last = now; trackBridge(a, now, dt);       // tracked here so the bridge also shows during the countdown
  if (!a.drawCamera(0.45)) meadow(a, g);
  if (a.mode === 'camera') a.players.forEach((p, i) => a.drawSkeleton(p, i ? 'rgba(255,107,90,.3)' : 'rgba(198,255,61,.3)'));
  for (const b of bk) drawBasket(g, b, false);
  for (const q of S.animals) if (q.st === 'home') drawAnimal(g, q.kind, q.x, q.y, r, q.rot, Math.max(0.3, q.life / 0.45));
  for (const b of bk) drawBasket(g, b, true);
  drawBridge(g, T);
  for (const q of S.animals) {
    if (q.st === 'home') continue;
    const wob = q.st === 'drop' ? Math.sin(now / 260 + q.ph) * 0.18 : 0, want = KINDS[q.kind].want;
    drawAnimal(g, q.kind, q.x, q.y, r, q.rot + wob);
    if (S.match && want >= 0) {                // small arrow in the basket colour: this one wants that side
      const dir = want ? 1 : -1, x = q.x + dir * (r * 1.55 + Math.sin(now / 180) * 4);
      g.fillStyle = KINDS[q.kind].col; g.strokeStyle = '#0b1a14'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + dir * r * 0.4, q.y); g.lineTo(x, q.y - r * 0.32); g.lineTo(x, q.y + r * 0.32); g.closePath(); g.fill(); g.stroke();
    }
  }
  for (const p of S.fx) { g.globalAlpha = clamp(p.life * 1.5, 0, 1); g.fillStyle = p.col; disc(g, p.x, p.y, 4); } g.globalAlpha = 1;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (const p of S.pops) { g.globalAlpha = clamp(p.t * 2, 0, 1); g.font = `${Math.min(W, H) * 0.075}px ${FONT}`; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.5)'; g.strokeText(p.txt, p.x, p.y); g.fillStyle = p.col; g.fillText(p.txt, p.x, p.y); }
  g.globalAlpha = 1;
  if (a.phase === 'play' && S.alpha < 0.3 && a.mode === 'camera') {
    g.font = `${Math.min(W, H) * 0.06}px ${FONT}`; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.5)'; g.fillStyle = '#f4f7f2';
    const msg = a.players.length >= 2 ? 'Each hold up a hand to build the bridge' : 'Hold up both hands to build the bridge';
    g.strokeText(msg, W / 2, H * 0.45); g.fillText(msg, W / 2, H * 0.45);
  }
}

runGame({
  id: 'bridge-builders', title: 'Bridge Builders', numPoses: 2, minPlayers: 1,
  how: 'Your hands hold a bridge. Catch the falling animals on it, then tilt the bridge so they roll into a basket. Later, send each animal to the basket of its own colour for double points. Five misses end the round.',
  note: 'Two people side by side make the best bridge: each holds up one hand, then one raises and the other lowers to tip it. One person can also play using both hands. Sit about an arm and a half from the screen. Video never leaves this computer.',
  start(a) {
    const end = () => ({ x: 0, y: 0, col: 0, seen: 0, has: false });
    S = { saved: 0, count: 0, misses: 5, t: 0, next: 0, match: false, matchT: 0, animals: [], fx: [], pops: [], ends: [end(), end()], alpha: 0, last: 0 };
    hud(a);
  },
  update, draw,
});

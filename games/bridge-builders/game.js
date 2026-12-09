import { runGame, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

// Bridge Builders: two hands hold a wooden beam. Twelve animals float down one at a time under leaf parachutes,
// land on the beam and roll with its tilt into a basket. Nothing ends the round early: an animal that misses
// floats away on the breeze and the next one arrives.
const TOTAL = 12, MATCH_FROM = 4;             // colour matching starts with the fifth animal (index 4)
const HOLD = 700;                             // ms a lost hand keeps its bridge end
const TAU = Math.PI * 2;
const WOOD = { base: '#c99a66', dark: '#7d5a3c', light: '#ecc995' };
const KINDS = {                               // want: index of the matching basket (0 left, 1 right, -1 none)
  chick: { col: PAL.butter, dark: '#c59b3f', want: 0 },
  frog: { col: PAL.leaf, dark: '#5c9552', want: 1 },
  hog: { col: '#ead6ba', dark: '#9a7658', want: -1 },
};
const BASKET_KIND = ['chick', 'frog'];
let S;

const hud = a => a.hud({ Home: `${S.home}/${TOTAL}` });
const animalR = a => clamp(a.unit * 0.32, 28, 44);
const thickOf = r => clamp(r * 0.6, 16, 26);
const baskets = a => [0.12, 0.88].map((f, i) => ({ i, x: a.W * f, y: a.H * 0.8, hw: Math.min(a.W * 0.095, a.H * 0.2), h: a.H * 0.13, kind: BASKET_KIND[i] }));

// ---------- bridge ----------
function trackBridge(a, now, dt) {
  const { W, H } = a, tg = [null, null], at = (h, col) => ({ x: h.x, y: h.y, col });
  if (a.mode === 'mouse') {
    // Beam centred on the pointer. Pointer left of centre tips it left, right of centre tips it right.
    const p = a.pointer || { x: W / 2, y: H * 0.5 }, t = clamp((p.x - W / 2) / (W / 2), -1, 1);
    const ang = Math.sign(t) * Math.max(0, Math.abs(t) - 0.08) * 0.46, hl = W * 0.2;
    const cx = clamp(p.x, W * 0.27, W * 0.73), cy = clamp(p.y, H * 0.3, H * 0.62);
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
  const top = Math.max(H * 0.16, 90);
  for (let i = 0; i < 2; i++) {
    const t = tg[i], q = S.ends[i];
    if (t) {
      const k = q.has && now - q.seen < HOLD ? 1 - Math.exp(-18 * dt) : 1;
      q.x = lerp(q.x, clamp(t.x, W * 0.06, W * 0.94), k); q.y = lerp(q.y, clamp(t.y, top, H * 0.7), k);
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
function spawn(a, B, r) {
  const { W } = a, m = (B.B.x - B.A.x) * 0.2, lo = Math.max(B.A.x + m, W * 0.27), hi = Math.min(B.B.x - m, W * 0.73);
  const x = hi > lo ? rand(lo, hi) : clamp((B.A.x + B.B.x) / 2, W * 0.27, W * 0.73);
  S.animals.push({ n: S.idx, kind: S.seq[S.idx], st: 'drop', x, x0: x, y: -r * 1.2, rot: 0, s: 0, v: 0, d: null, t: 0, ph: rand(0, 6),
    chute: 1, sq: 0, blink: 0, nb: rand(1.5, 3.5), b: 0, hx: 0, hy: 0, dir: 1 });
  S.idx++; S.still = 0;
}
function arrive(a, q, b) {
  const K = KINDS[q.kind], bonus = q.n >= MATCH_FROM && K.want === b.i;
  S.home++; S.points += bonus ? 2 : 1; if (bonus) S.bonus++;
  q.st = 'home'; q.t = 0; q.b = b.i; q.x = b.x; q.y = b.y; q.rot = 0; S.next = S.t + 1.3;
  a.fx.ring(b.x, b.y, K.col, b.hw * 0.9); a.fx.burst(b.x, b.y - 10, K.col, bonus ? 10 : 6, 5);
  a.fx.text(b.x, b.y - b.hw * 0.9, bonus ? '+2' : '+1', bonus ? K.col : PAL.ink, 30);
  // The welcome note climbs a little with every animal that gets home.
  const step = 2 + Math.min(S.home, 6); a.sfx.tone(step, 0.45, 0.09); if (bonus) a.sfx.tone(step + 2, 0.6, 0.07, 0.14);
  hud(a);
}

function update(a, dt) {
  const { W, H } = a, r = animalR(a), T = thickOf(r), solid = S.alpha > 0.3, B = geom(), bk = baskets(a);
  S.t += dt;
  if (S.done) { S.doneT += dt; if (S.doneT > 2.6) finish(a); return; }
  if (!S.animals.length) {
    if (S.idx >= TOTAL) { S.done = true; S.doneT = 0; a.sfx.tone(5, 0.8, 0.06); a.sfx.tone(8, 1, 0.05, 0.3); for (const b of bk) if (S.inb[b.i].length) a.fx.burst(b.x, b.y - b.h * 0.3, KINDS[b.kind].col, 6, 4); return; }
    if (solid && S.t >= S.next) spawn(a, B, r);
  }
  for (const q of S.animals) {
    const y0 = q.y; q.t += dt; q.sq = Math.max(0, q.sq - dt);
    q.nb -= dt; if (q.nb <= 0) { q.blink = 0.14; q.nb = rand(2.2, 4.5); } q.blink = Math.max(0, q.blink - dt);
    q.chute = clamp(q.chute + (q.st === 'drop' || q.st === 'away' ? dt / 0.3 : -dt / 0.45), 0, 1);
    if (q.st === 'drop') {
      // About 5 s from the top to mid screen, at most 15% quicker by the last animal. It hovers while the bridge is missing.
      const sp = H * 0.11 * (1 + 0.15 * q.n / (TOTAL - 1)) * (solid ? 1 : 0.15);
      q.y += sp * dt; q.x = q.x0 + Math.sin(q.t * 1.1 + q.ph) * W * 0.022; q.rot = Math.cos(q.t * 1.1 + q.ph) * 0.1;
      if (solid) {
        const px = q.x - B.A.x, py = q.y - B.A.y, s = px * B.ux + py * B.uy, d = py * B.ux - px * B.uy, pad = r * 0.6;
        const inSpan = s > -pad && s < B.len + pad, reach = r + T / 2;
        if (inSpan && ((d > -reach && d < r * 0.9) || (q.d !== null && q.d < 0 && d >= 0))) {
          q.st = 'on'; q.s = clamp(s, 2, B.len - 2); q.v = 0; q.sq = 0.35; S.still = 0;
          a.sfx.tone(3, 0.3, 0.07); a.fx.ring(q.x, q.y + r * 0.6, KINDS[q.kind].col, r * 1.1);
        }
        q.d = inSpan ? d : null;
      } else q.d = null;
      if (q.st === 'drop') {
        const b = bk.find(k => y0 < k.y && q.y >= k.y && Math.abs(q.x - k.x) < k.hw);
        if (b) arrive(a, q, b);
        else if (q.y > H * 0.8) {             // missed: a breeze carries it off, nothing is counted against anyone
          q.st = 'away'; q.t = 0; q.dir = q.x < W / 2 ? 1 : -1; q.x0 = q.x; S.next = S.t + 2; a.sfx.tone(1, 0.7, 0.05);
        }
      }
    }
    if (q.st === 'on') {
      if (!solid) { q.st = 'drop'; q.x0 = q.x; q.t = 0; q.ph = 0; q.d = null; }   // the parachute opens again
      else {
        // 1D physics along the beam: gravity along the slope, friction, and a dead zone so a level bridge holds still.
        const acc = Math.abs(B.uy) > 0.05 ? H * 1.3 * B.uy : 0;
        q.v = (q.v + acc * dt) * Math.exp(-(acc ? 1.2 : 4) * dt); q.s += q.v * dt; q.rot += q.v * dt / r;
        if (Math.abs(q.v) < 14) { q.rot = lerp(q.rot, Math.round(q.rot / TAU) * TAU, 1 - Math.exp(-6 * dt)); S.still += dt; } else S.still = 0;
        const off = r * 0.92 + T / 2, sc = clamp(q.s, 0, B.len);
        q.x = B.A.x + B.ux * sc + B.uy * off; q.y = B.A.y + B.uy * sc - B.ux * off;
        if (q.s < 0 || q.s > B.len) { q.st = 'hop'; q.t = 0; q.b = q.s < 0 ? 0 : 1; q.hx = q.x; q.hy = q.y; a.sfx.tone(5, 0.2, 0.05); }
      }
    } else if (q.st === 'hop') {
      // A guided hop from the end of the beam into the basket on that side, so a good tilt always gets home.
      const b = bk[q.b], k = clamp(q.t / 0.8, 0, 1), e = ease.inOut(k);
      q.x = lerp(q.hx, b.x, e); q.y = lerp(q.hy, b.y, k * k) - Math.sin(k * Math.PI) * r * 1.6;
      q.rot = lerp(q.rot, Math.round(q.rot / TAU) * TAU, 1 - Math.exp(-8 * dt));
      if (k >= 1) arrive(a, q, b);
    } else if (q.st === 'home') {
      if (q.t > 1.1) { q.st = 'gone'; S.inb[q.b].push(q.kind); }
    } else if (q.st === 'away') {
      q.x = q.x0 + q.dir * W * 0.13 * q.t + Math.sin(q.t * 2) * 6; q.y -= H * 0.05 * dt; q.rot = Math.sin(q.t * 1.6) * 0.12;
      if (q.t > 1.9) q.st = 'gone';
    }
  }
  if (S.animals.some(q => q.st === 'gone')) S.animals = S.animals.filter(q => q.st !== 'gone');
}

function finish(a) {
  const n = S.home, stars = n >= 9 ? 3 : n >= 5 ? 2 : 1;
  const txt = n === 0 ? 'The animals enjoyed the breeze today. Next time, tip the bridge towards a basket.'
    : `${n} of ${TOTAL} animals are home in their baskets.` + (S.bonus ? ` ${S.bonus} found the basket of their own colour.` : '');
  a.end(S.points, txt, stars);
}

// ---------- drawing ----------
const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };

// o: rot, sx, sy, lx, ly (where the eyes look, screen space, length 0..1), blink, happy
function drawAnimal(g, kind, x, y, r, o) {
  const K = KINDS[kind], rot = o.rot || 0;
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(o.sx || 1, o.sy || 1); g.lineWidth = Math.max(2, r * 0.09); g.strokeStyle = K.dark; g.lineJoin = 'round'; g.lineCap = 'round';
  if (kind === 'hog') {                        // soft spikes around the back
    g.fillStyle = K.dark;
    for (let i = 0; i < 9; i++) { const t = -Math.PI * 1.15 + i * Math.PI * 1.3 / 8; g.beginPath(); g.moveTo(Math.cos(t - 0.22) * r * 0.9, Math.sin(t - 0.22) * r * 0.9); g.lineTo(Math.cos(t) * r * 1.26, Math.sin(t) * r * 1.26); g.lineTo(Math.cos(t + 0.22) * r * 0.9, Math.sin(t + 0.22) * r * 0.9); g.fill(); }
  }
  if (kind === 'frog') { g.fillStyle = K.col; for (const sx of [-1, 1]) { g.beginPath(); g.arc(sx * r * 0.48, -r * 0.72, r * 0.36, 0, 7); g.fill(); g.stroke(); } }
  if (kind === 'chick') { g.fillStyle = K.dark; g.beginPath(); g.moveTo(-r * 0.2, -r * 0.9); g.lineTo(-r * 0.12, -r * 1.28); g.lineTo(0, -r * 1.02); g.lineTo(r * 0.14, -r * 1.32); g.lineTo(r * 0.2, -r * 0.9); g.fill(); }
  g.fillStyle = K.col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.25)'; disc(g, -r * 0.38, -r * 0.42, r * 0.26);
  if (kind === 'hog') { g.fillStyle = '#f7ead6'; g.beginPath(); g.ellipse(0, r * 0.2, r * 0.68, r * 0.6, 0, 0, 7); g.fill(); g.fillStyle = PAL.night; disc(g, 0, r * 0.34, r * 0.11); }
  if (kind === 'chick') {
    g.fillStyle = PAL.peach; g.beginPath(); g.moveTo(-r * 0.2, r * 0.12); g.lineTo(r * 0.2, r * 0.12); g.lineTo(0, r * 0.42); g.closePath(); g.fill();
    g.fillStyle = K.dark; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * r * 0.86, r * 0.22, r * 0.16, r * 0.34, sx * 0.35, 0, 7); g.fill(); }
  }
  if (kind === 'frog') { g.beginPath(); g.arc(0, r * 0.02, r * 0.5, Math.PI * 0.18, Math.PI * 0.82); g.stroke(); }
  g.fillStyle = PAL.rose; g.globalAlpha *= 0.55; for (const sx of [-1, 1]) disc(g, sx * r * 0.62, r * 0.22, r * 0.13); g.globalAlpha /= 0.55;
  // Eyes: pupils follow the look direction, expressed in the animal's own rotated frame.
  const c = Math.cos(-rot), s = Math.sin(-rot), lx = ((o.lx || 0) * c - (o.ly || 0) * s) * r * 0.07, ly = ((o.lx || 0) * s + (o.ly || 0) * c) * r * 0.07;
  const ey = kind === 'frog' ? -r * 0.72 : -r * 0.14, ex = kind === 'frog' ? r * 0.48 : r * 0.36;
  for (const sx of [-1, 1]) {
    if (o.happy || o.blink) {
      g.strokeStyle = PAL.night; g.lineWidth = Math.max(2, r * 0.07); g.beginPath();
      if (o.happy) g.arc(sx * ex, ey + r * 0.06, r * 0.13, Math.PI * 1.1, Math.PI * 1.9); else { g.moveTo(sx * ex - r * 0.13, ey); g.lineTo(sx * ex + r * 0.13, ey); }
      g.stroke();
    } else {
      g.fillStyle = '#fffdf7'; disc(g, sx * ex, ey, r * 0.2); g.fillStyle = PAL.night; disc(g, sx * ex + lx, ey + ly, r * 0.115);
      g.fillStyle = '#fffdf7'; disc(g, sx * ex + lx - r * 0.04, ey + ly - r * 0.045, r * 0.04);
    }
  }
  g.restore();
}

// Leaf parachute above an animal. k: 0 folded away, 1 fully open.
function drawChute(g, x, y, r, k, sway) {
  if (k <= 0.02) return;
  const top = -r * 2.45 - (1 - k) * r * 0.8, w = r * 1.45 * (0.55 + 0.45 * k), by = top + r * 0.42;
  g.save(); g.globalAlpha *= k; g.translate(x, y); g.rotate(sway); g.lineCap = 'round';
  g.strokeStyle = PAL.ink; g.globalAlpha *= 0.55; g.lineWidth = 1.5; g.beginPath();
  g.moveTo(-w * 0.82, by); g.lineTo(-r * 0.5, -r * 0.8); g.moveTo(w * 0.82, by); g.lineTo(r * 0.5, -r * 0.8); g.moveTo(0, by - r * 0.12); g.lineTo(0, -r * 0.95); g.stroke(); g.globalAlpha /= 0.55;
  g.beginPath(); g.moveTo(-w, by); g.quadraticCurveTo(0, top - r * 0.95, w, by); g.quadraticCurveTo(0, top + r * 0.12, -w, by); g.closePath();
  g.fillStyle = '#aedb9c'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#6ea565'; g.lineJoin = 'round'; g.stroke();
  g.lineWidth = 2; g.beginPath(); g.moveTo(-w * 0.8, by - r * 0.08); g.quadraticCurveTo(0, top - r * 0.5, w * 1.12, by - r * 0.02); g.stroke();
  g.restore();
}

function drawBasket(g, b, front) {
  const K = KINDS[b.kind], bw = b.hw * 0.78;
  if (!front) { g.fillStyle = '#4b3526'; g.beginPath(); g.ellipse(b.x, b.y, b.hw, b.h * 0.2, 0, 0, 7); g.fill(); return; }
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath(); g.moveTo(b.x - b.hw, b.y); g.quadraticCurveTo(b.x, b.y + b.h * 0.4, b.x + b.hw, b.y); g.lineTo(b.x + bw, b.y + b.h * 0.9); g.quadraticCurveTo(b.x, b.y + b.h * 1.12, b.x - bw, b.y + b.h * 0.9); g.closePath();
  g.fillStyle = WOOD.base; g.fill(); g.lineWidth = 3; g.strokeStyle = WOOD.dark; g.stroke();
  g.globalAlpha = 0.45; g.lineWidth = 2; g.beginPath();        // weave
  for (let i = -3; i <= 3; i++) { const f = i / 4; g.moveTo(b.x + f * b.hw, b.y + b.h * (0.24 - 0.14 * Math.abs(f))); g.lineTo(b.x + f * bw, b.y + b.h * 0.94); }
  g.stroke(); g.globalAlpha = 1;
  g.lineWidth = b.h * 0.16; g.strokeStyle = K.col; g.beginPath(); g.moveTo(b.x - b.hw * 0.84, b.y + b.h * 0.62); g.quadraticCurveTo(b.x, b.y + b.h * 0.86, b.x + b.hw * 0.84, b.y + b.h * 0.62); g.stroke();
  g.lineWidth = 8; g.strokeStyle = K.col; g.beginPath(); g.moveTo(b.x - b.hw, b.y); g.quadraticCurveTo(b.x, b.y + b.h * 0.4, b.x + b.hw, b.y); g.stroke();
}

function drawBridge(a, g, T) {
  if (S.alpha <= 0.01) return;
  const { A, B, len, ux, uy } = geom(), nx = uy, ny = -ux;
  const line = (w, col, o = 0, i = 0) => { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(A.x + nx * o + ux * i, A.y + ny * o + uy * i); g.lineTo(B.x + nx * o - ux * i, B.y + ny * o - uy * i); g.stroke(); };
  g.save(); g.globalAlpha = S.alpha; g.lineCap = 'round';
  line(T + 6, WOOD.dark); line(T, WOOD.base); g.globalAlpha = S.alpha * 0.6; line(T * 0.2, WOOD.light, T * 0.24, T * 0.3);
  g.globalAlpha = S.alpha * 0.4; line(2, WOOD.dark, -T * 0.16, len * 0.12); g.globalAlpha = S.alpha;
  g.lineWidth = 4; g.strokeStyle = PAL.ink;    // rope wraps near both ends
  for (const e of [0, 1]) for (const k of [0.9, 1.35]) {
    const d = T * k, x = e ? B.x - ux * d : A.x + ux * d, y = e ? B.y - uy * d : A.y + uy * d;
    g.beginPath(); g.moveTo(x + nx * T * 0.46, y + ny * T * 0.46); g.lineTo(x - nx * T * 0.46, y - ny * T * 0.46); g.stroke();
  }
  for (const e of S.ends) a.drawHand({ x: e.x, y: e.y, r: T * 0.95 }, PLAYER_COLORS[e.col] || PLAYER_COLORS[0]);
  g.restore();
}

function skyLayer(g, W, H) {
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, PAL.night); sky.addColorStop(0.6, PAL.dusk); sky.addColorStop(1, '#3d5f73');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = PAL.ink; for (let i = 0; i < 40; i++) { g.globalAlpha = 0.25 + (i % 4) * 0.1; disc(g, (i * 0.618 % 1) * W, 70 + (i * 0.377 % 1) * H * 0.5, 1 + (i % 3) * 0.5); }
  g.globalAlpha = 1;
  const mx = W * 0.8, my = H * 0.24, mr = H * 0.055, halo = g.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 3.4);
  halo.addColorStop(0, 'rgba(255,224,138,.28)'); halo.addColorStop(1, 'rgba(255,224,138,0)'); g.fillStyle = halo; disc(g, mx, my, mr * 3.4);
  g.fillStyle = PAL.butter; disc(g, mx, my, mr); g.fillStyle = 'rgba(255,255,255,.3)'; disc(g, mx - mr * 0.3, my - mr * 0.3, mr * 0.35);
  g.fillStyle = PAL.lilac; g.globalAlpha = 0.1;
  for (const [x, y, w] of [[0.2, 0.2, 0.13], [0.3, 0.23, 0.09], [0.58, 0.14, 0.11]]) { g.beginPath(); g.ellipse(W * x, H * y, W * w, H * 0.03, 0, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
function groundLayer(g, W, H) {
  g.fillStyle = '#2b4a4c'; g.beginPath(); g.ellipse(W * 0.24, H * 1.06, W * 0.52, H * 0.3, 0, 0, 7); g.fill();
  g.fillStyle = '#31584f'; g.beginPath(); g.ellipse(W * 0.8, H * 1.1, W * 0.56, H * 0.3, 0, 0, 7); g.fill();
  const gr = g.createLinearGradient(0, H * 0.9, 0, H); gr.addColorStop(0, '#3b6a56'); gr.addColorStop(1, '#2f584b'); g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * 0.925); g.quadraticCurveTo(W * 0.5, H * 0.89, W, H * 0.925); g.lineTo(W, H); g.fill();
  g.strokeStyle = PAL.leaf; g.globalAlpha = 0.5; g.lineWidth = 3; g.lineCap = 'round';
  for (let i = 0; i < 30; i++) { const x = (i * 0.731 % 1) * W, y = H * 0.945 + (i % 4) * H * 0.013; g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x - 2, y - 11); g.moveTo(x + 5, y); g.lineTo(x + 2, y - 11); g.stroke(); }
  g.globalAlpha = 0.85;
  const cols = [PAL.rose, PAL.butter, PAL.lilac];
  for (let i = 0; i < 9; i++) { const x = W * (0.25 + (i * 0.4142 % 1) * 0.5), y = H * (0.945 + (i % 3) * 0.016); g.fillStyle = cols[i % 3]; disc(g, x, y, 4.5); g.fillStyle = PAL.ink; disc(g, x, y, 1.8); }
  g.globalAlpha = 1;
}

function hint(a, g, msg) {
  const { W, H } = a, px = clamp(H * 0.03, 16, 22); g.font = `500 ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = g.measureText(msg).width + px * 2.2, h = px * 2.1, x = W / 2 - w / 2, y = H * 0.93 - h / 2;
  g.fillStyle = 'rgba(22,34,47,.82)'; g.beginPath(); g.moveTo(x + h / 2, y); g.arcTo(x + w, y, x + w, y + h, h / 2); g.arcTo(x + w, y + h, x, y + h, h / 2); g.arcTo(x, y + h, x, y, h / 2); g.arcTo(x, y, x + w, y, h / 2); g.fill();
  g.fillStyle = PAL.ink; g.fillText(msg, W / 2, y + h / 2 + 1);
}

const look = { lx: 0, ly: 0 };
function lookFrom(a, x, y, r) {                // unit-ish vector from (x, y) towards the nearest hand
  let bx = 0, by = 0, bd = Infinity;
  const pts = S.alpha > 0.3 ? S.ends : a.hands();
  for (const p of pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; bx = p.x - x; by = p.y - y; } }
  if (bd === Infinity || bd < 1) { look.lx = 0; look.ly = 0; return look; }
  const k = Math.min(1, bd / (r * 2.5)) / bd; look.lx = bx * k; look.ly = by * k; return look;
}

function draw(a, g) {
  const { W, H } = a, now = a.time || performance.now(), dt = Math.min(0.05, (now - (S.last || now)) / 1000), r = animalR(a), T = thickOf(r), bk = baskets(a);
  S.last = now; trackBridge(a, now, dt);       // tracked here so the bridge also shows during the countdown
  if (!a.drawCamera(0.55)) a.layer('bb-sky', skyLayer);
  a.layer('bb-ground', groundLayer);
  if (a.mode === 'camera') for (const p of a.players) a.drawBuddy(p, p.color, { hands: false });
  const cur = S.animals.find(q => q.st === 'drop' || q.st === 'on' || q.st === 'hop');
  if (cur && cur.n >= MATCH_FROM && KINDS[cur.kind].want >= 0) {   // soft glow behind the basket of the same colour
    const b = bk[KINDS[cur.kind].want], p = 0.5 + 0.5 * Math.sin(now / 520);
    g.fillStyle = KINDS[cur.kind].col; g.globalAlpha = 0.1 + 0.05 * p; disc(g, b.x, b.y + b.h * 0.3, b.hw * 1.75); g.globalAlpha = 0.12 + 0.06 * p; disc(g, b.x, b.y + b.h * 0.3, b.hw * 1.3); g.globalAlpha = 1;
  }
  for (const b of bk) drawBasket(g, b, false);
  for (const b of bk) {                        // friends already home peek over the rim
    const list = S.inb[b.i], n = Math.min(3, list.length);
    for (let j = 0; j < n; j++) {
      const kind = list[list.length - n + j], px = b.x + (j - (n - 1) / 2) * b.hw * 0.62;
      const wave = S.done ? Math.max(0, Math.sin((S.doneT || 0) * 5 - j * 0.9 - b.i * 0.5)) * Math.max(0, 1 - (S.doneT || 0) / 3.2) : 0;
      const py = b.y - r * 0.2 + Math.sin(now / 900 + j * 2 + b.i) * 2 - wave * r * 0.55, L = lookFrom(a, px, py, r);
      drawAnimal(g, kind, px, py, r * 0.6, { lx: L.lx, ly: L.ly, happy: wave > 0.05 });
    }
  }
  for (const q of S.animals) if (q.st === 'home') {              // two small happy hops, then settle into the basket
    const b = bk[q.b], k = clamp(q.t / 1.1, 0, 1), hop = Math.abs(Math.sin(k * Math.PI * 2)) * (1 - k * 0.5) * r * 0.85, sc = lerp(1, 0.62, ease.inOut(clamp((q.t - 0.75) / 0.35, 0, 1)));
    drawAnimal(g, q.kind, b.x, b.y - r * 0.1 - hop, r * sc, { happy: true, sy: 1 + (hop > r * 0.1 ? 0.05 : -0.06), sx: 1 });
  }
  for (const b of bk) drawBasket(g, b, true);
  drawBridge(a, g, T);
  for (const q of S.animals) {
    if (q.st === 'home' || q.st === 'gone') continue;
    const sq = q.sq > 0 ? Math.sin((1 - q.sq / 0.35) * Math.PI) * 0.16 : 0, L = lookFrom(a, q.x, q.y, r);
    if (q.st === 'away') g.globalAlpha = clamp(1.5 - q.t / 1.2, 0, 1);
    drawChute(g, q.x, q.y, r, q.chute, q.st === 'on' || q.st === 'hop' ? 0 : q.rot * 1.4);
    drawAnimal(g, q.kind, q.x, q.y + sq * r * 0.5, r, { rot: q.rot, sx: 1 + sq, sy: 1 - sq, lx: L.lx, ly: L.ly, blink: q.blink > 0, happy: q.st === 'hop' });
    g.globalAlpha = 1;
  }
  if (a.phase === 'play' && !S.done) {
    if (S.alpha < 0.3 && a.mode === 'camera') hint(a, g, a.players.length >= 2 ? 'Each hold up one hand to build the bridge' : 'Hold up both hands to build the bridge');
    else if (S.still > 5 && cur && cur.st === 'on') hint(a, g, 'Tip the bridge so your friend rolls to a basket');
  }
}

runGame({
  id: 'bridge-builders', title: 'Bridge Builders', numPoses: 2, minPlayers: 1,
  how: 'Your hands hold a wooden bridge. Twelve animals float down one by one. Catch each on the bridge, then tip it gently so your friend rolls into a basket. Later, a glowing basket shows where an animal of the same colour would like to go.',
  note: 'Two people side by side make the best bridge: each holds up one hand, then one raises and the other lowers to tip it. One person can also play using both hands. Sit about an arm and a half from the screen. Video never leaves this computer.',
  start(a) {
    const end = () => ({ x: a.W / 2, y: a.H / 2, col: 0, seen: 0, has: false });
    const pick = l => l[Math.floor(Math.random() * l.length)], seq = [];
    for (let i = 0; i < TOTAL; i++) seq.push(i < MATCH_FROM ? pick(['chick', 'frog', 'hog']) : pick(['chick', 'chick', 'frog', 'frog', 'hog']));
    seq[MATCH_FROM] = pick(['chick', 'frog']);  // the first matching animal always has a basket of its own
    S = { t: 0, next: 0.6, idx: 0, seq, home: 0, points: 0, bonus: 0, still: 0, done: false, doneT: 0, animals: [], inb: [[], []], ends: [end(), end()], alpha: 0, last: 0 };
    hud(a);
  },
  update, draw,
});

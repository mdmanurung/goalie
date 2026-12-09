import { runGame, PAL, PENTA, FONT, lerp, clamp, ease } from '../../shared/engine.js';

// Star Weavers: a slow cooperative constellation game. Two hands hold the two end stars of a line to weave it.
const ROUND = 6, HOLD = 0.5, MOUSE_WINDOW = 4, HINT_AFTER = 25, MAX_TIME = 240, GLOW = 2.2, FLY = 1.4;

// p: star positions in a unit box (y down), a: natural width / height, e: lines, fill: faint picture shown when complete,
// dots: small extra marks for the picture (eyes, a window).
const FIGS = [
  { name: 'Kite', a: 0.8, p: [[.5, 0], [.95, .34], [.5, .7], [.05, .34], [.86, 1]], e: [[0, 1], [1, 2], [2, 3], [3, 0], [2, 4]], fill: [[0, 1, 2, 3]] },
  { name: 'Tree', a: 0.8, p: [[.5, 0], [.03, .6], [.5, .6], [.97, .6], [.5, 1]], e: [[0, 1], [1, 2], [2, 3], [3, 0], [2, 4]], fill: [[0, 1, 3]] },
  { name: 'House', a: 0.95, p: [[.08, 1], [.92, 1], [.92, .46], [.08, .46], [.5, 0]], e: [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 2]], fill: [[0, 1, 2, 4, 3]], dots: [[.5, .74]] },
  { name: 'Boat', a: 1.2, p: [[0, .6], [1, .6], [.74, 1], [.26, 1], [.46, 0]], e: [[3, 2], [2, 1], [1, 0], [0, 3], [0, 4], [4, 1]], fill: [[0, 1, 2, 3], [0, 4, 1]] },
  { name: 'Heart', a: 1.1, p: [[.5, 1], [0, .36], [.25, 0], [.5, .27], [.75, 0], [1, .36]], e: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], fill: [[0, 1, 2, 3, 4, 5]] },
  { name: 'Cat', a: 1.1, p: [[0, .56], [.12, 0], [.5, .3], [.88, 0], [1, .56], [.5, 1]], e: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]], fill: [[0, 1, 2, 3, 4, 5]], dots: [[.33, .55], [.67, .55], [.5, .74]] },
  { name: 'Fish', a: 1.5, p: [[0, .5], [.38, .08], [.38, .92], [.7, .5], [1, .12], [1, .88]], e: [[0, 1], [1, 3], [3, 2], [2, 0], [3, 4], [4, 5], [5, 3]], fill: [[0, 1, 3, 2], [3, 4, 5]], dots: [[.17, .45]] },
  { name: 'Crown', a: 1.3, p: [[.1, 1], [.9, 1], [1, .12], [.73, .56], [.5, 0], [.27, .56], [0, .12]], e: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0]], fill: [[0, 1, 2, 3, 4, 5, 6]] },
];

// Fixed background stars (same sky every time). The first few twinkle slowly; the rest are painted once.
const SKY = (() => { let s = 7; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); return Array.from({ length: 46 }, () => ({ u: r(), v: r() * 0.8, r: 0.6 + r() * 1.3 })); })();
const TWINKLERS = 6;
const maskColor = m => (m === 1 ? PAL.mint : m === 2 ? PAL.peach : PAL.butter);
const topY = H => Math.max(H * 0.16, 168);

let S;

function minDist(pts) { let d = 1e9; for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) d = Math.min(d, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)); return d; }

// Fits a figure into the box the players can reach (or a centred box with the mouse) and keeps the stars separable.
function layout(a, fig) {
  const { W, H } = a;
  let x0 = W * 0.24, x1 = W * 0.76, y0 = Math.max(H * 0.2, topY(H)), y1 = H * 0.78, r = Math.min(W, H) * 0.06;
  if (a.mode !== 'mouse' && a.players.length) {
    const L = a.players[0], R = a.players[a.players.length - 1];
    x0 = clamp(L.cx - 2.2 * L.sw, W * 0.08, W * 0.92); x1 = clamp(R.cx + 2.2 * R.sw, W * 0.08, W * 0.92);
    if (x1 - x0 < W * 0.3) { const c = clamp((x0 + x1) / 2, W * 0.23, W * 0.77); x0 = c - W * 0.15; x1 = c + W * 0.15; }
    y0 = topY(H); y1 = H * 0.8; r = a.unit * 0.32;
  }
  let w = x1 - x0, h = Math.max(y1 - y0, 40), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (w / h > fig.a * 1.5) w = h * fig.a * 1.5; else if (w / h < fig.a / 1.3) h = w * 1.3 / fig.a;
  const place = () => fig.p.map(([u, v]) => ({ x: cx + (u - 0.5) * w, y: cy + (v - 0.5) * h }));
  let pts = place(); const d = minDist(pts), need = 2.4 * r;
  if (d < need) { // grow towards the safe area of the screen until stars are about 1.2 hand diameters apart
    const k = clamp(need / d, 1, Math.max(1, Math.min(W * 0.84 / w, (H * 0.8 - topY(H)) / h)));
    w *= k; h *= k; cx = clamp(cx, W * 0.08 + w / 2, W * 0.92 - w / 2); cy = clamp(cy, topY(H) + h / 2, H * 0.8 - h / 2); pts = place();
    r = Math.min(r, minDist(pts) / 2.4); // very close players on a small screen: smaller stars rather than crowded ones
  }
  return { pts, r, cx, cy, w, h };
}

function spawn(a) {
  const fig = FIGS[S.order[S.n]], L = layout(a, fig);
  S.cur = { fig, r: L.r, cx: L.cx, cy: L.cy, w: L.w, h: L.h, W: a.W, H: a.H, t: 0, phase: 'play', pt: 0,
    pts: L.pts.map(p => ({ x: p.x, y: p.y, held: false, was: false, mask: 0, k: 0, cool: 0, lit: false, ph: Math.random() * 6 })),
    edges: fig.e.map(([i, j]) => ({ i, j, done: false, t: 0, hold: 0, col: null, col2: null, grad: null })) };
  S.idle = 0; S.first = null; S.shoot = null;
}

function relayout(a, C) { // the window changed size
  const L = layout(a, C.fig); Object.assign(C, { r: L.r, cx: L.cx, cy: L.cy, w: L.w, h: L.h, W: a.W, H: a.H });
  C.pts.forEach((p, i) => { p.x = L.pts[i].x; p.y = L.pts[i].y; }); for (const e of C.edges) e.grad = null; S.shoot = null;
}

function nearest(C, h) { // each hand holds at most one star: the nearest within a generous radius
  let best = -1, bd = 1.6 * C.r;
  for (let i = 0; i < C.pts.length; i++) { const d = Math.hypot(C.pts[i].x - h.x, C.pts[i].y - h.y); if (d < bd) { bd = d; best = i; } }
  return best;
}

// The line a young child is nudged towards: one that continues from a held star, else the first unwoven one.
function suggest(C) {
  let first = null;
  for (const e of C.edges) { if (e.done) continue; if (C.pts[e.i].held || C.pts[e.j].held) return e; first = first || e; }
  return first;
}

function weave(a, e, from, ma, mb, hint) {
  const C = S.cur; if (from === e.j) { e.j = e.i; e.i = from; }
  const A = C.pts[e.i], B = C.pts[e.j], step = C.edges.filter(x => x.done).length;
  const together = !hint && ((ma & 1 && mb & 2) || (ma & 2 && mb & 1));
  e.done = true; e.t = 0; e.hold = 0; e.grad = null; A.lit = B.lit = true;
  if (hint) e.col = PAL.butter;
  else if (together) { const mintAtA = ma & 1 && mb & 2; e.col = mintAtA ? PAL.mint : PAL.peach; e.col2 = mintAtA ? PAL.peach : PAL.mint; S.together++; }
  else e.col = ma & mb & 1 || !(ma & mb) ? PAL.mint : PAL.peach;
  a.sfx.tone(step, 0.7, hint ? 0.06 : 0.09);
  a.fx.ring(A.x, A.y, e.col, C.r * 1.3); a.fx.ring(B.x, B.y, e.col2 || e.col, C.r * 1.3);
  a.fx.burst((A.x + B.x) / 2, (A.y + B.y) / 2, PAL.butter, 5, 3);
  if (together) a.fx.text((A.x + B.x) / 2, (A.y + B.y) / 2 - C.r, 'together', PAL.butter, 20);
  S.idle = 0; S.woven++;
  if (C.edges.every(x => x.done)) { C.phase = 'glow'; C.pt = 0; S.done++; S.first = null; S.shoot = null; a.sfx.great(); }
}

function finish(a) {
  const n = S.done, t = S.together;
  a.end(n + t, `You wove ${n} constellation${n === 1 ? '' : 's'}.` + (t ? ` ${t} line${t === 1 ? ' was' : 's were'} woven together.` : ''),
    n >= ROUND && S.hints <= 3 ? 3 : n >= 3 ? 2 : 1);
}

function start(a) {
  const order = FIGS.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, ROUND).sort((i, j) => FIGS[i].e.length - FIGS[j].e.length);
  S = { order, n: 0, done: 0, together: 0, hints: 0, woven: 0, time: 0, idle: 0, cur: null, finished: [], first: null, shoot: null };
  if (a.mode === 'mouse' || a.players.length) spawn(a);
  a.hud({ Sky: `1/${ROUND}` });
}

function update(a, dt) {
  S.time += dt;
  if (!S.cur) spawn(a);
  const C = S.cur, mouse = a.mode === 'mouse';
  if (C.W !== a.W || C.H !== a.H) relayout(a, C);
  C.t += dt;
  for (const e of C.edges) if (e.done && e.t < 1) e.t = Math.min(1, e.t + dt / 0.6);
  for (const p of C.pts) { p.was = p.held; p.held = false; p.mask = 0; p.cool -= dt; }

  if (C.phase === 'play') {
    if (S.time > MAX_TIME) return finish(a);
    const hands = a.hands();
    if (mouse) {
      // One pointer: touch a star, then a neighbour within a few seconds. The first star stays lit meanwhile.
      if (S.first && (S.first.t -= dt) <= 0) S.first = null;
      const i = hands.length ? nearest(C, hands[0]) : -1, f = S.first;
      if (i >= 0) {
        if (f && f.i !== i) { const e = C.edges.find(e => !e.done && ((e.i === f.i && e.j === i) || (e.j === f.i && e.i === i))); if (e) weave(a, e, f.i, 1, 1); }
        if (C.phase === 'play') S.first = { i, t: MOUSE_WINDOW };
      }
      if (S.first) { C.pts[S.first.i].held = true; C.pts[S.first.i].mask = 1; }
    } else {
      for (const h of hands) { const i = nearest(C, h); if (i >= 0) { C.pts[i].held = true; C.pts[i].mask |= 1 << (h.player & 1); } }
      for (const e of C.edges) {
        if (e.done) continue; const A = C.pts[e.i], B = C.pts[e.j];
        if (A.held && B.held) { e.hold += dt; if (e.hold >= HOLD) weave(a, e, e.i, A.mask, B.mask); }
        else e.hold = Math.max(0, e.hold - dt * 0.6); // forgiving when a hand drops out of tracking for a moment
      }
    }
    C.pts.forEach((p, i) => { // a newly held star hums quietly
      if (p.held && !p.was && p.cool <= 0) { a.sfx.note(PENTA[i % 5] / 2, 0.6, 0.035); a.fx.ring(p.x, p.y, maskColor(p.mask), C.r); p.cool = 0.8; S.idle = 0; }
    });
    // No timer pressure: after a long quiet spell a shooting star weaves one line as a hint.
    S.idle += dt;
    if (S.shoot) {
      S.shoot.t += dt / 1.7;
      if (S.shoot.t >= 1) { const e = S.shoot.e; S.shoot = null; if (!e.done) { S.hints++; weave(a, e, e.i, 0, 0, true); } }
    } else if (S.idle > HINT_AFTER && C.phase === 'play') {
      const e = suggest(C), A = e && C.pts[e.i]; S.idle = 0;
      if (e) { S.shoot = { e, x: A.x - a.W * 0.3, y: A.y - a.H * 0.36, t: 0 }; a.sfx.note(PENTA[8], 1.2, 0.03); }
    }
  } else if (C.phase === 'glow') { C.pt += dt; if (C.pt >= GLOW) { C.phase = 'fly'; C.pt = 0; }
  } else {
    C.pt += dt;
    if (C.pt >= FLY) { S.finished.push(C); S.n++; S.cur = null; if (S.n >= ROUND || S.time > MAX_TIME) finish(a); else spawn(a); }
  }
  for (const p of C.pts) p.k = clamp(p.k + (p.held ? dt * 4 : -dt * 2.5), 0, 1);
  a.hud(S.together ? { Sky: `${Math.min(S.n + 1, ROUND)}/${ROUND}`, Together: S.together } : { Sky: `${Math.min(S.n + 1, ROUND)}/${ROUND}` });
}

// ---------- drawing ----------
function paintSky(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#131d2b'); gr.addColorStop(0.6, PAL.dusk); gr.addColorStop(1, '#3b4568');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const hill = (y, amp, col, ph) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 16) g.lineTo(x, y - Math.sin(x / W * 5 + ph) * amp - Math.sin(x / W * 11 + ph * 2) * amp * 0.3); g.lineTo(W, H); g.fill(); };
  hill(H * 0.9, H * 0.035, '#2a3a52', 0.6); hill(H * 0.95, H * 0.03, '#1d2a3c', 2.4);
}
function paintStars(g, W, H) {
  g.fillStyle = PAL.ink;
  for (let i = TWINKLERS; i < SKY.length; i++) { const s = SKY[i]; g.globalAlpha = 0.25 + 0.35 * (i % 5) / 4; g.beginPath(); g.arc(s.u * W, s.v * H, s.r, 0, 7); g.fill(); }
}
function sparkle(g, x, y, r) { // plump four-point star
  const q = r * 0.3; g.beginPath(); g.moveTo(x, y - r);
  g.quadraticCurveTo(x + q, y - q, x + r, y); g.quadraticCurveTo(x + q, y + q, x, y + r);
  g.quadraticCurveTo(x - q, y + q, x - r, y); g.quadraticCurveTo(x - q, y - q, x, y - r); g.fill();
}
const line = (g, x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };

// Woven lines and the faint picture. sc is the current drawing scale, so small finished figures keep readable strokes.
function figure(g, C, sc, alpha, glow, pulse) {
  const fig = C.fig, lw = Math.max(C.r * 0.2, 2.2 / sc), X = u => C.cx + (u - 0.5) * C.w, Y = v => C.cy + (v - 0.5) * C.h;
  if (glow > 0) {
    g.fillStyle = PAL.lilac; g.globalAlpha = alpha * 0.2 * glow;
    for (const poly of fig.fill) { g.beginPath(); poly.forEach((i, n) => (n ? g.lineTo(C.pts[i].x, C.pts[i].y) : g.moveTo(C.pts[i].x, C.pts[i].y))); g.closePath(); g.fill(); }
    g.fillStyle = PAL.ink; g.globalAlpha = alpha * 0.55 * glow;
    for (const [u, v] of fig.dots || []) { g.beginPath(); g.arc(X(u), Y(v), Math.max(C.r * 0.2, 1.4 / sc), 0, 7); g.fill(); }
  }
  g.lineCap = 'round';
  for (const e of C.edges) {
    if (!e.done) continue; const A = C.pts[e.i], B = C.pts[e.j], k = ease.out(e.t), x = lerp(A.x, B.x, k), y = lerp(A.y, B.y, k);
    if (e.col2 && !e.grad) { e.grad = g.createLinearGradient(A.x, A.y, B.x, B.y); e.grad.addColorStop(0.1, e.col); e.grad.addColorStop(0.9, e.col2); }
    g.strokeStyle = e.grad || e.col;
    if (sc > 0.6) { g.globalAlpha = alpha * (0.16 + 0.1 * pulse); g.lineWidth = lw * (2.6 + pulse); line(g, A.x, A.y, x, y); }
    g.globalAlpha = alpha * 0.95; g.lineWidth = lw; line(g, A.x, A.y, x, y);
  }
  if (sc <= 0.6) { g.fillStyle = PAL.butter; g.globalAlpha = alpha; for (const p of C.pts) { g.beginPath(); g.arc(p.x, p.y, 2.6 / sc, 0, 7); g.fill(); } }
}

function drawCurrent(a, g, C, t) {
  const playing = C.phase === 'play', fadeIn = clamp(C.t / 0.9, 0, 1);
  let sc = 1, tx = C.cx, ty = C.cy, glow = 0, pulse = 0, textA = 0;
  if (C.phase === 'glow') { glow = ease.out(C.pt / 0.8); pulse = 0.5 - 0.5 * Math.cos(C.pt / GLOW * Math.PI * 2); textA = clamp(C.pt / 0.5, 0, 1); }
  if (C.phase === 'fly') { const u = ease.inOut(C.pt / FLY), s = slot(a, S.finished.length, C); sc = lerp(1, s.sc, u); tx = lerp(C.cx, s.x, u); ty = lerp(C.cy, s.y, u); glow = 1; textA = clamp(1 - C.pt / 0.4, 0, 1); }
  g.save(); g.translate(tx, ty); g.scale(sc, sc); g.translate(-C.cx, -C.cy);
  const lw = C.r * 0.2, sug = playing ? suggest(C) : null;
  g.lineCap = 'round';
  if (sug) { // faint dotted guide for the suggested line
    const A = C.pts[sug.i], B = C.pts[sug.j]; g.globalAlpha = 0.26 * fadeIn; g.strokeStyle = PAL.ink; g.lineWidth = lw * 0.7; g.setLineDash([0.1, lw * 2.6]); line(g, A.x, A.y, B.x, B.y); g.setLineDash([]);
  }
  if (playing) for (const e of C.edges) { // a line starts to grow from both ends while both stars are held
    if (e.done || e.hold <= 0) continue; const A = C.pts[e.i], B = C.pts[e.j], k = clamp(e.hold / HOLD, 0, 1) * 0.5;
    g.globalAlpha = 0.5; g.strokeStyle = PAL.ink; g.lineWidth = lw * 0.8; line(g, A.x, A.y, lerp(A.x, B.x, k), lerp(A.y, B.y, k)); line(g, B.x, B.y, lerp(B.x, A.x, k), lerp(B.y, A.y, k));
  }
  if (playing && S.first && a.pointer) { const A = C.pts[S.first.i]; g.globalAlpha = 0.1 + 0.3 * S.first.t / MOUSE_WINDOW; g.strokeStyle = PAL.mint; g.lineWidth = lw * 0.7; line(g, A.x, A.y, a.pointer.x, a.pointer.y); }
  figure(g, C, sc, 1, glow, pulse);
  if (sc > 0.6) C.pts.forEach((p, i) => {
    const bob = 1 + 0.05 * Math.sin(t * 1.3 + p.ph), rs = C.r * 0.5 * bob * (1 + 0.4 * ease.back(p.k) + 0.15 * pulse);
    const col = p.k > 0.05 && p.mask ? maskColor(p.mask) : p.lit ? PAL.butter : PAL.ink, al = fadeIn * (p.lit || p.k > 0 ? 1 : 0.72);
    if (sug && (i === sug.i || i === sug.j) && p.k < 0.5) { g.globalAlpha = 0.4 * fadeIn; g.strokeStyle = PAL.butter; g.lineWidth = 2.5; g.beginPath(); g.arc(p.x, p.y, rs * (2 + 0.3 * Math.sin(t * 2.2)), 0, 7); g.stroke(); }
    g.fillStyle = col; g.globalAlpha = al * (0.1 + 0.16 * p.k + 0.07 * pulse); g.beginPath(); g.arc(p.x, p.y, rs * 1.9, 0, 7); g.fill();
    g.globalAlpha = al; sparkle(g, p.x, p.y, rs * 1.25); g.fillStyle = '#fffaf0'; g.globalAlpha = al * 0.85; g.beginPath(); g.arc(p.x, p.y, rs * 0.34, 0, 7); g.fill();
  });
  g.restore();
  const ly = Math.min(C.cy + C.h / 2 + C.r * 1.5 + 16, a.H - 60);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = PAL.ink;
  if (textA > 0) { g.globalAlpha = textA * 0.95; g.font = `600 24px ${FONT}`; g.fillText(C.fig.name, C.cx, ly); }
  else if (playing && S.woven === 0 && C.t > 1) { g.globalAlpha = 0.7 * clamp(C.t - 1, 0, 1); g.font = `500 18px ${FONT}`; g.fillText(a.mode === 'mouse' ? 'Touch one star, then the next' : 'Hold two stars at the same time', C.cx, ly); }
  g.globalAlpha = 1;
}

// Place in the row of small finished constellations under the HUD bar.
function slot(a, i, C) { const gap = Math.min(96, a.W * 0.11); return { x: a.W / 2 + (i - (ROUND - 1) / 2) * gap, y: 96, sc: 44 / Math.max(C.w, C.h) }; }

function draw(a, g) {
  const { W, H } = a, t = a.time / 1000, cam = a.drawCamera(0.72);
  if (!cam) a.layer('sw-sky', paintSky);
  g.globalAlpha = cam ? 0.8 : 1; a.layer('sw-stars', paintStars);
  g.fillStyle = PAL.ink; // only a handful of stars twinkle, slowly
  for (let i = 0; i < TWINKLERS; i++) { const s = SKY[i]; g.globalAlpha = 0.4 + 0.3 * Math.sin(t * 0.7 + i * 1.9); g.beginPath(); g.arc(s.u * W, s.v * H, s.r + 0.6, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  if (!S) return;
  for (const p of a.players) a.drawBuddy(p, p.color + '55', { hands: false }); // quiet outlines so the sky leads
  S.finished.forEach((C, i) => {
    const s = slot(a, i, C); g.save(); g.translate(s.x, s.y + Math.sin(t * 0.6 + i) * 1.5); g.scale(s.sc, s.sc); g.translate(-C.cx, -C.cy); figure(g, C, s.sc, 0.9, 1, 0); g.restore();
  });
  g.globalAlpha = 1;
  if (S.cur) drawCurrent(a, g, S.cur, t);
  if (S.shoot && S.cur) { // hint: a slow shooting star glides to the next star
    const sh = S.shoot, A = S.cur.pts[sh.e.i], k = ease.inOut(sh.t), k2 = ease.inOut(Math.max(0, sh.t - 0.08));
    const x = lerp(sh.x, A.x, k), y = lerp(sh.y, A.y, k); g.lineCap = 'round'; g.strokeStyle = PAL.butter;
    g.globalAlpha = 0.3; g.lineWidth = 3; line(g, lerp(sh.x, A.x, k2), lerp(sh.y, A.y, k2), x, y);
    g.globalAlpha = 0.95; g.fillStyle = PAL.butter; sparkle(g, x, y, S.cur.r * 0.5);
  }
  g.globalAlpha = 1;
  for (const h of a.hands()) a.drawHand(h, h.color, a.mode === 'mouse' ? 0.6 : 0.85);
}

runGame({
  id: 'star-weavers',
  title: 'Star Weavers',
  how: 'Join the stars to draw pictures in the night sky. Hold two stars at the same time, one with each hand or one each, and a line of light weaves between them.',
  note: 'Best with two people side by side, about an arm and a half from the screen. One person can weave with both hands. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: true,
  start, update, draw,
});

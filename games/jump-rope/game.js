// Jump the Rope: a rope of light swings over your heads and along the floor. Jump as it passes, duck the high rope, grab star coins.
import { runGame, PAL, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const ROUND = 70, FRENZY = 15, TOP = 64, BEAT = 60 / 132;
const STEPS = [4, 3, 2], WINS = [0.28, 0.23, 0.18];      // beats between passes and timing window (s) per tempo level
const PARTY = [PAL.butter, PAL.mint, PAL.sky, PAL.lilac, PAL.peach];
let S = null;

const mult = () => Math.min(5, 1 + Math.floor(S.combo / 4));
const ropeCol = q => q.kind === 'high' ? PAL.rose : S.frenzy ? PARTY[(q.n || 0) % PARTY.length] : q.dbl ? PAL.sky : PAL.butter;
const mkPass = (t, kind, win, dbl, n) => ({ t, kind, win, dbl, n, ok: [false, false], hit: [false, false], count: 0, crossed: false, cued: false, done: false });

function start(api) {
  S = { t: 0, score: 0, combo: 0, best: 0, clears: 0, together: 0, level: 0, run: 0, n: 0, passes: [], last: { t: BEAT * 2, kind: 'low', n: 0 },
    multT: 9, wob: 0, tripT: 9, coins: [], coinN: 0, nextCoin: 8, air: [false, false], headY: api.H * 0.34, a0: null, frenzy: false, frenzyT: 0, over: false };
}

// Pass times sit on the beat of the tune. The audio clock is the reference, so a pause or a slow frame cannot drift the rope off the music.
function snap(api, t) {
  const a = api.audio; if (!a || a.state !== 'running' || S.a0 === null) return t;
  const drift = a.currentTime - S.a0 - S.t; return Math.round((t + drift) / BEAT) * BEAT - drift;
}

function schedule(api) {
  const lvl = S.frenzy ? Math.max(S.level, 1) : S.level, prev = S.passes.length ? S.passes[S.passes.length - 1] : S.last, n = S.n + 1;
  const ev = S.t > 7 && n % 5 === 0 ? (n % 10 === 0 ? 'double' : 'high') : '';
  const gap = ev === 'high' || prev.kind === 'high' ? Math.max(STEPS[lvl], 3) : STEPS[lvl];   // room to see a high rope coming, and to stand up after it
  const t = snap(api, prev.t + gap * BEAT), win = ev === 'double' ? Math.min(WINS[lvl], 0.2) : WINS[lvl];
  if (t > ROUND - (ev === 'double' ? 0.9 : 0.4)) return;
  S.n = n; S.passes.push(mkPass(t, ev === 'high' ? 'high' : 'low', win, ev === 'double' ? 1 : 0, n));
  if (ev === 'double') S.passes.push(mkPass(t + BEAT, 'low', win, 2, n));
}

function award(api, q, p, floor) {
  const { W, H } = api, f = S.frenzy ? 2 : 1, y = q.kind === 'high' ? S.headY : floor; q.hit[p.index] = true;
  if (++q.count === 1) {
    const m0 = mult(); S.combo++; S.clears++; S.best = Math.max(S.best, S.combo);
    api.sfx.tone(S.combo <= 9 ? S.combo : 7 + S.combo % 3, 0.3, 0.11);
    if (mult() > m0) {
      S.multT = 0; api.fx.text(W / 2, H * 0.3, 'Combo x' + mult(), PAL.butter, 46);
      if (mult() === 5) { api.sfx.fanfare(); api.fx.confetti(W / 2, H * 0.4, 30); }
    }
    if (++S.run >= 5 && S.level < 2) { S.level++; S.run = 0; api.fx.text(W / 2, H * 0.42, 'Faster', PAL.sky, 34); }
  } else {                                               // both players cleared the same pass
    const bonus = 10 * mult() * f; S.together++; S.score += bonus; api.sfx.good();
    api.fx.confetti(W / 2, floor - 40, 18); api.fx.text(W / 2, H * 0.52, 'Together +' + bonus, PAL.butter, 38);
  }
  const pts = 10 * mult() * f; S.score += pts;
  api.fx.ring(p.cx, y, p.color, p.sw * 0.9); api.fx.ring(p.cx, y, p.color, p.sw * 0.5);
  api.fx.text(p.cx, y - p.sw * 0.6, '+' + pts, p.color, 28 + mult() * 3);
}

function trip(api, floor) {
  api.fx.shake(S.combo >= 4 ? 7 : 4); api.sfx.bad();
  S.combo = 0; S.run = 0; S.level = Math.max(0, S.level - 1); S.wob = 1; S.tripT = 0;
  for (const p of api.players) api.fx.ring(p.cx, floor, PAL.stone, p.sw * 0.6);
}

function stepPass(api, q, floor) {
  const P = api.players, d = S.t - q.t, high = q.kind === 'high';
  if (d >= -0.3 && !q.cued) { q.cued = true; if (high) api.sfx.beep(700, 330, 0.3, 'sine', 0.1); else api.sfx.whoosh(); }
  if (high && Math.abs(d) <= q.win) for (const p of P) if (p.ducking) q.ok[p.index] = true;
  if (d >= 0 && !q.crossed) {                             // the rope is at the floor (or head) line right now
    q.crossed = true; S.last = q; api.sfx.tick();
    if (!high) for (const p of P) if (p.lift > (q.dbl === 2 ? 0.08 : 0.15)) q.ok[p.index] = true;   // already in the air counts; the quick second pass is kinder
  }
  if (d >= 0) for (const p of P) if (q.ok[p.index] && !q.hit[p.index]) award(api, q, p, floor);
  if (d >= q.win) { q.done = true; if (!q.count && P.length) trip(api, floor); }
}

function update(api, dt, now) {
  const { W, H } = api, P = api.players, floor = H * 0.86;
  if (S.a0 === null && api.audio) S.a0 = api.audio.currentTime + 0.1 - dt;     // when the tune's first beat sounds
  S.t += dt; S.multT += dt; S.tripT += dt; S.frenzyT += dt; S.wob = Math.max(0, S.wob - dt * 2.5);
  const left = ROUND - S.t;
  if (!S.frenzy && left <= FRENZY) {
    S.frenzy = true; S.frenzyT = 0; api.sfx.fanfare(); api.fx.shake(6);
    api.fx.confetti(W * 0.3, H * 0.45, 24); api.fx.confetti(W * 0.7, H * 0.45, 24);
  }
  if (P.length) { let hy = 0; for (const p of P) hy += (p.head.y + p.lift * p.sw) / P.length; S.headY = lerp(S.headY, clamp(hy, TOP + 60, H * 0.6), 0.08); }
  for (const p of P) {
    const i = p.index;
    if (p.lift > 0.15) S.air[i] = true;
    else if (S.air[i] && p.lift < 0.06) { S.air[i] = false; api.fx.burst(p.cx, floor, PAL.stone, 5, 4); }   // landing puff
    if (!p.jumped) continue;
    let bq = null, bd = 9;                                // a jump counts for the nearest rope pass inside its window
    for (const q of S.passes) { const d = Math.abs(S.t - q.t); if (!q.done && q.kind === 'low' && !q.ok[i] && d <= q.win && d < bd) { bd = d; bq = q; } }
    if (bq) bq.ok[i] = true;
  }
  for (const q of S.passes) stepPass(api, q, floor);
  S.passes = S.passes.filter(q => !q.done);
  if (!S.passes.some(q => q.t > S.t)) schedule(api);
  // star coins hang just out of standing reach: jump and reach up
  if ((S.nextCoin -= dt) <= 0 && P.length && left > 4 && S.coins.length < 2) {
    const p = P[S.coinN++ % P.length], rest = p.cy + p.lift * p.sw;
    S.coins.push({ x: clamp(p.cx + rand(-0.6, 0.6) * p.sw, W * 0.24, W * 0.76), y: Math.max(TOP + 56, rest - 2.3 * p.sw), r: clamp(p.sw * 0.36, 22, 60), age: 0 });
    S.nextCoin = S.frenzy ? 3.5 : 7;
  }
  const hands = api.hands();
  for (const c of S.coins) {
    c.age += dt;
    for (const h of hands) if (!c.got && c.age > 0.3 && Math.hypot(h.x - c.x, h.y - c.y) < c.r + h.r) {
      const pts = 25 * (S.frenzy ? 2 : 1); c.got = true; S.score += pts;
      api.sfx.great(); api.fx.confetti(c.x, c.y, 10); api.fx.burst(c.x, c.y, PAL.butter, 10, 5); api.fx.text(c.x, c.y - c.r * 1.6, '+' + pts, PAL.butter, 34);
    }
  }
  S.coins = S.coins.filter(c => !c.got && c.age < 5.5);
  api.hud({ Score: S.score, Combo: 'x' + mult(), Time: Math.max(0, Math.ceil(left)) });
  if (left <= 0 && !S.over) {
    S.over = true; api.sfx.fanfare(); api.fx.confetti(W / 2, H * 0.5, 40);
    api.end(S.score, `You jumped the rope ${S.clears} ${S.clears === 1 ? 'time' : 'times'}. Longest combo: ${S.best}.`, S.score >= 900 ? 3 : S.score >= 120 ? 2 : 1);
  }
}

// ---------- drawing ----------
function scene(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H * 0.86);
  gr.addColorStop(0, PAL.night); gr.addColorStop(0.55, PAL.dusk); gr.addColorStop(0.85, '#54496b'); gr.addColorStop(1, '#8a5f6e');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = PAL.ink;
  for (let i = 0; i < 30; i++) { const a = Math.sin(i * 91.7) * 0.5 + 0.5, b = Math.sin(i * 47.3 + 2) * 0.5 + 0.5; g.globalAlpha = 0.2 + 0.4 * b; g.beginPath(); g.arc(W * (0.03 + 0.94 * a), TOP + H * 0.36 * b, 1.2 + 1.4 * a, 0, 7); g.fill(); }
  const sx = W * 0.74, sy = H * 0.8;                      // low sun behind the hills
  for (let i = 4; i >= 0; i--) { g.globalAlpha = i ? 0.07 : 0.9; g.fillStyle = i ? PAL.peach : PAL.butter; g.beginPath(); g.arc(sx, sy, H * (0.07 + i * 0.05), 0, 7); g.fill(); }
  g.globalAlpha = 1;
  const hill = (cx, cy, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fill(); };
  hill(W * 0.2, H * 0.93, W * 0.42, H * 0.19, '#2b3a55'); hill(W * 0.82, H * 0.96, W * 0.44, H * 0.2, '#263650');
  // playground silhouettes: swing set, slide, climbing dome
  const u = H * 0.01, base = H * 0.82; g.strokeStyle = '#1b2a3d'; g.fillStyle = '#1b2a3d'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = u * 1.1;
  const line = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const x0 = W * 0.2; line(x0 - u * 17, base, x0 - u * 13, base - u * 26, x0 + u * 13, base - u * 26, x0 + u * 17, base); line(x0 - u * 9, base, x0 - u * 13, base - u * 26); line(x0 + u * 9, base, x0 + u * 13, base - u * 26);
  g.lineWidth = u * 0.5; for (const s of [-1, 1]) { const bx = x0 + s * u * 5.5, sw = s * u * 3; line(bx - u * 2, base - u * 26, bx - u * 2 + sw, base - u * 9); line(bx + u * 2, base - u * 26, bx + u * 2 + sw, base - u * 9); g.fillRect(bx - u * 3 + sw, base - u * 9, u * 6, u * 1.2); }
  const x1 = W * 0.84; g.lineWidth = u * 1.1; line(x1, base, x1, base - u * 22); line(x1 + u * 7, base, x1 + u * 7, base - u * 22); g.lineWidth = u * 0.6; for (let i = 1; i < 6; i++) line(x1, base - u * 3.6 * i, x1 + u * 7, base - u * 3.6 * i);
  g.lineWidth = u * 1.8; g.beginPath(); g.moveTo(x1, base - u * 20); g.quadraticCurveTo(x1 - u * 12, base - u * 16, x1 - u * 22, base - u * 1); g.lineTo(x1 - u * 27, base - u * 1); g.stroke();
  const x2 = W * 0.52; g.lineWidth = u * 0.6; for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(x2, base, u * (14 - i * 4.5), u * 11, 0, Math.PI, 0); g.stroke(); } line(x2 - u * 12, base - u * 5.5, x2 + u * 12, base - u * 5.5);
  g.fillStyle = '#243449'; g.fillRect(0, H * 0.8, W, H * 0.2);
  g.fillStyle = '#2c3e56'; g.beginPath(); g.ellipse(W / 2, H * 0.88, W * 0.46, H * 0.06, 0, 0, 7); g.fill();     // the skipping patch
}

function label(g, str, x, y, px, col, a = 1) {
  g.globalAlpha = a; g.font = `600 ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = Math.max(4, px * 0.16); g.strokeStyle = 'rgba(16,24,34,.6)'; g.strokeText(str, x, y); g.fillStyle = col; g.fillText(str, x, y); g.globalAlpha = 1;
}

// Where the rope is at game time t: u runs 0..1 between two passes; 0 and 1 are at the floor (or head) line, 0.5 is overhead.
function ropeAt(api, t) {
  const a = S.last, next = S.passes.find(q => q.t > S.t) || { t: a.t + 4 * BEAT, kind: 'low', n: a.n + 1 }, floor = api.H * 0.86;
  const u = clamp((t - a.t) / Math.max(next.t - a.t, 0.1), 0, 1), top = Math.max(TOP + 34, S.headY - 1.5 * api.unit);
  const bot = k => k === 'high' ? S.headY : floor, grip = k => k === 'high' ? S.headY : api.H * 0.6;
  return { u, next, front: u >= 0.5, hy: lerp(grip(a.kind), grip(next.kind), ease.inOut(u)), mid: lerp(top, bot(u < 0.5 ? a.kind : next.kind), (1 + Math.cos(u * 2 * Math.PI)) / 2) };
}

function strokeRope(api, g, R, col, lw, alpha, wob = 0) {
  const x0 = api.W * 0.07, x1 = api.W * 0.93, w = x1 - x0, c = R.hy + (R.mid - R.hy) / 0.75 + wob;
  g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x0, R.hy); g.bezierCurveTo(x0 + w * 0.06, c, x1 - w * 0.06, c, x1, R.hy); g.stroke();
}

function drawRope(api, g, R, t) {
  const col = ropeCol(R.next), k = R.front ? 1 : 0.5, lw = Math.max(7, api.H * 0.014) * (R.front ? 1 : 0.7), wob = Math.sin(t * 38) * S.wob * 22;
  g.lineCap = 'round';
  for (let i = 3; i >= 1; i--) strokeRope(api, g, ropeAt(api, S.t - i * 0.035), S.frenzy ? PARTY[(R.next.n + i) % PARTY.length] : col, lw * 0.8, k * (0.34 - i * 0.08));   // motion trail
  strokeRope(api, g, R, col, lw * 2.6, k * 0.22, wob); strokeRope(api, g, R, col, lw, k, wob); strokeRope(api, g, R, PAL.ink, lw * 0.3, k * 0.8, wob);
  g.globalAlpha = 1;
}

// Two little rope turners at the ends, so the rope has someone swinging it.
function drawTurners(api, g, R, t) {
  for (const s of [-1, 1]) {
    const x = api.W * (0.5 + s * 0.43), r = Math.max(18, api.H * 0.034), bx = x + s * r * 0.5, by = R.hy + r * 1.7 + Math.sin(t * 6 + s) * 3, look = clamp((R.mid - by) / (api.H * 0.3), -1, 1);
    g.strokeStyle = PAL.lilac; g.lineWidth = r * 0.3; g.lineCap = 'round'; g.beginPath(); g.moveTo(bx, by); g.lineTo(x, R.hy); g.stroke();
    g.fillStyle = PAL.lilac; g.beginPath(); g.arc(bx, by, r, 0, 7); g.fill();
    g.fillStyle = PAL.ink; g.beginPath(); g.arc(x, R.hy, r * 0.3, 0, 7); g.fill();
    g.fillStyle = PAL.night; for (const e of [-1, 1]) { g.beginPath(); g.arc(bx + e * r * 0.32 - s * r * 0.14, by - r * 0.1 + look * r * 0.22, r * 0.13, 0, 7); g.fill(); }
    g.strokeStyle = PAL.night; g.lineWidth = 2.5; g.beginPath(); g.arc(bx - s * r * 0.14, by + r * 0.25, r * 0.26, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  }
}

// Anticipation: a ring shrinks onto each player's jump pad; for a high rope an arrow drops onto the duck line.
function drawCues(api, g, floor) {
  const { W } = api, P = api.players.length ? api.players : [{ cx: W / 2, sw: api.unit, lift: 0 }];
  for (const p of P) {                                    // jump pad, shadow that shrinks with height
    const lift = clamp(p.lift, 0, 1), rx = p.sw * 0.75;
    g.globalAlpha = 0.4; g.strokeStyle = PAL.ink; g.lineWidth = 3; g.beginPath(); g.ellipse(p.cx, floor, rx, rx * 0.28, 0, 0, 7); g.stroke();
    g.globalAlpha = 0.45 - 0.3 * lift; g.fillStyle = PAL.night; g.beginPath(); g.ellipse(p.cx, floor, rx * (0.8 - 0.45 * lift), rx * 0.2 * (1 - 0.45 * lift), 0, 0, 7); g.fill();
  }
  for (const q of S.passes) {
    const k = (q.t - S.t) / (q.dbl === 2 ? BEAT : Math.min(1.1, STEPS[S.level] * BEAT)); if (k < 0 || k > 1) continue;
    const col = ropeCol(q); g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
    if (q.kind === 'high') {
      g.globalAlpha = 0.55; g.lineWidth = 4; g.setLineDash([4, 16]); g.beginPath(); g.moveTo(W * 0.1, S.headY); g.lineTo(W * 0.9, S.headY); g.stroke(); g.setLineDash([]);
      for (const p of P) {
        const a = p.sw * 0.34, y = S.headY - p.sw * (0.75 + 1.3 * k) - a; g.globalAlpha = 1 - 0.5 * k; g.lineWidth = a * 0.5;
        g.beginPath(); g.moveTo(p.cx, y - a * 1.6); g.lineTo(p.cx, y + a * 0.7); g.moveTo(p.cx - a, y - a * 0.2); g.lineTo(p.cx, y + a * 0.8); g.lineTo(p.cx + a, y - a * 0.2); g.stroke();
      }
    } else for (const p of P) {
      const rx = p.sw * (0.75 + 1.0 * k); g.globalAlpha = 1 - 0.65 * k; g.lineWidth = 5 + 3 * (1 - k);
      g.beginPath(); g.ellipse(p.cx, floor, rx, rx * 0.28, 0, 0, 7); g.stroke();
    }
  }
  g.globalAlpha = 1;
}

function drawCoin(g, c, t) {
  const a = clamp(c.age / 0.3, 0, 1) * clamp((5.5 - c.age) / 0.8, 0, 1), r = c.r * (0.8 + 0.2 * ease.back(c.age / 0.4)), y = c.y + Math.sin(t * 4 + c.x) * 5;
  g.globalAlpha = a * 0.2; g.fillStyle = PAL.butter; g.beginPath(); g.arc(c.x, y, r * 1.6, 0, 7); g.fill();
  g.globalAlpha = a; g.beginPath(); g.arc(c.x, y, r, 0, 7); g.fill();
  g.fillStyle = '#e8b85a'; g.beginPath();
  for (let i = 0; i < 10; i++) { const rr = (i % 2 ? 0.3 : 0.66) * r, an = -Math.PI / 2 + i * Math.PI / 5 + Math.sin(t * 3) * 0.2; g.lineTo(c.x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
  g.fill(); g.globalAlpha = 1;
}

function draw(api, g) {
  if (!S) return;
  const { W, H } = api, t = api.time / 1000, floor = H * 0.86, R = ropeAt(api, S.t), left = ROUND - S.t, m = mult();
  if (!api.drawCamera(0.45)) api.layer('jump-rope-bg', scene);
  g.strokeStyle = 'rgba(246,241,231,.3)'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(W * 0.05, floor); g.lineTo(W * 0.95, floor); g.stroke();
  if (!R.front) drawRope(api, g, R, t);                   // rising behind the players
  drawCues(api, g, floor);
  for (const p of api.players) api.drawBuddy(p, p.color);
  for (const c of S.coins) drawCoin(g, c, t);
  if (R.front) drawRope(api, g, R, t);                    // coming down in front
  drawTurners(api, g, R, t);
  // what to do next, said once and big
  const nx = R.next, lead = nx.t - S.t, cueY = H * 0.945, pulse = 1 + 0.08 * Math.sin(t * 12);
  if (nx.kind === 'high' && lead < 1.6) label(g, 'Duck', W / 2, cueY, 50 * pulse, PAL.rose);
  else if (nx.dbl && lead < 1.6) label(g, nx.dbl === 1 ? 'Double jump' : 'Again', W / 2, cueY, 46 * pulse, PAL.sky);
  else if (S.t < 12 && nx.kind === 'low' && lead < 0.32 && lead > -0.1 && S.passes.length) label(g, 'Jump', W / 2, cueY, 50, PAL.butter);
  else if (S.tripT < 0.9) label(g, 'Oops, keep going', W / 2, cueY, 34, PAL.stone, clamp((0.9 - S.tripT) / 0.3, 0, 1));
  // combo multiplier, big, with a pop when it changes
  const cx = W * 0.14, cy = TOP + 78, pop = 1 + 0.5 * (1 - ease.out(S.multT / 0.45)), col = m >= 5 ? PAL.rose : m >= 3 ? PAL.peach : m >= 2 ? PAL.butter : PAL.ink;
  label(g, 'x' + m, cx, cy, Math.min(W, H) * 0.11 * pop, col, m > 1 ? 1 : 0.6);
  label(g, S.combo ? `Combo ${S.combo}` : 'Combo', cx, cy + Math.min(W, H) * 0.08, 22, PAL.ink, 0.85);
  for (let i = 0; i < 4; i++) { g.globalAlpha = m >= 5 || i < S.combo % 4 ? 1 : 0.25; g.fillStyle = m >= 5 || i < S.combo % 4 ? col : PAL.ink; g.beginPath(); g.arc(cx - 27 + i * 18, cy + Math.min(W, H) * 0.08 + 24, 5, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  if (S.frenzy && left > 0) {
    if (S.frenzyT < 2.2) label(g, 'Frenzy! Double points', W / 2, TOP + 86, Math.min(W * 0.05, 60) * (0.7 + 0.3 * ease.back(S.frenzyT / 0.4)), PARTY[Math.floor(S.frenzyT * 4) % PARTY.length], clamp((2.2 - S.frenzyT) / 0.4, 0, 1));
    label(g, 'Frenzy x2', W * 0.86, TOP + 60, 30 * pulse, PARTY[Math.floor(t * 3) % PARTY.length]);
  }
}

runGame({
  id: 'jump-rope',
  title: 'Jump the Rope',
  how: 'A rope of light swings over your heads and along the floor. Jump as it passes under you, duck when the pink rope comes at head height, and reach up for star coins.',
  note: 'Stand about two big steps back so the camera sees you from head to at least the waist, and clear the floor around you. One or two players jump the same rope. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: false, music: 'zoom',
  start, update, draw,
});

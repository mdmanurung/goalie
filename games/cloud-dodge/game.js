// Storm Dodge: a full-body obstacle course that comes at you. Jump the waves, duck the clouds, step away from the
// lightning, slip through the gaps and grab golden kites. Getting hit only breaks the combo; the round always runs to the end.
import { runGame, PAL, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const ROUND = 70, WARM = 10, FRENZY = 55, LAST = 67.6, TOP = 64;
const EARLY = 0.1, LATE = 0.14, JUMP_MEM = 0.45;      // forgiving window around the arrival moment
const COL = { jump: PAL.sky, duck: PAL.lilac, side: PAL.butter, gap: PAL.mint };
const WORD = { jump: 'Jump', duck: 'Duck', side: 'Step', gap: 'Gap' };
const CAP = { jump: 'Jump over the wave', duck: 'Duck under the cloud', side: 'Step away from the lightning',
  gap: 'Slip through the gap', chain: 'Quick: one, then the other', pair: 'Both together' };
let S = null;

// ---------- pattern generator: pure, so it can be checked on its own ----------
// One obstacle per lane every pace(t) seconds: 2.2 s after the warm-up, 1.0 s before the finale, a little faster in the frenzy.
const pace = t => t < WARM ? 2.6 : t >= FRENZY ? 0.85 : lerp(2.2, 1.0, clamp((t - WARM) / 38, 0, 1));
const leadFor = t => t < WARM ? 1.8 : lerp(1.2, 0.7, clamp((t - WARM) / 40, 0, 1));
// Returns every obstacle of the round as { lane, type, at (arrival, s), lead (warning, s), pair?, chain?, tut? }, sorted by warning time.
// Each lane gets its own stream; consecutive arrivals in one lane are never closer than 0.7 s.
function makePlan() {
  const plan = [], free = [WARM + 1.4, WARM + 2.5], prev = ['', ''];
  const add = (lane, type, at, extra, more = 0) => { plan.push({ lane, type, at, lead: leadFor(at) + more, ...extra }); prev[lane] = type; return at; };
  for (const [type, at] of [['jump', 3.4], ['duck', 6.0], ['side', 8.6]]) for (const lane of [0, 1]) add(lane, type, at, { tut: true });
  let wideAt = 17, pair = 0;
  for (;;) {
    const lane = free[0] <= free[1] ? 0 : 1, t = free[lane]; if (t > LAST) break;
    if (t >= wideAt) {                                   // a wide obstacle that both players clear at the same moment
      const at = Math.max(free[0], free[1]), type = Math.random() < 0.5 ? 'jump' : 'duck'; if (at > LAST) break; pair++;
      for (const l of [0, 1]) free[l] = add(l, type, at, { pair }) + pace(at) * (l ? 1.5 : 1);
      wideAt = at + rand(8, 11); continue;
    }
    const r = Math.random(); let at = t;
    if (t > 24 && t < LAST - 0.8 && r < 0.2) {                             // combo: two moves telegraphed together
      const [a, b, gap] = Math.random() < 0.6 ? ['jump', 'duck', 0.7] : ['duck', 'jump', 0.8];
      add(lane, a, t, { chain: 1 }); at = add(lane, b, t + gap, { chain: 2 }, gap);
    } else if (t > 30 && r < 0.36) add(lane, 'gap', t);
    else { const opts = ['jump', 'duck', 'side'].filter(k => k !== prev[lane] || Math.random() < 0.35); add(lane, opts[Math.floor(Math.random() * opts.length)], t); }
    free[lane] = at + pace(at);
  }
  return plan.sort((a, b) => a.at - a.lead - (b.at - b.lead));
}
// Which way a sidestep should go: alternate, drift back to the middle of the player's own area, and never ask for a
// step that would end outside [lo, hi]. Returns 0 when there is no room (the caller then uses a jump or duck instead).
function pickDir(cx, sw, lo, hi, last) {
  const need = 1.1 * sw, okL = cx - need >= lo, okR = cx + need <= hi, mid = (lo + hi) / 2;
  if (!okL && !okR) return 0; if (!okL) return 1; if (!okR) return -1;
  if (Math.abs(cx - mid) > 1.2 * sw) return cx < mid ? 1 : -1;
  return last > 0 ? -1 : 1;
}
const zoneOf = (W, lane, n) => n > 1 ? (lane ? [W * 0.5 + 5, W * 0.97] : [W * 0.03, W * 0.5 - 5]) : [W * 0.03, W * 0.97];
const boundsOf = (W, lane, n, sw) => n > 1 ? (lane ? [W * 0.5 + sw * 0.6, W * 0.85] : [W * 0.15, W * 0.5 - sw * 0.6]) : [W * 0.15, W * 0.85];
const multOf = combo => 1 + Math.min(5, Math.floor(combo / 3));

function start(api) {
  S = { t: 0, score: 0, combo: 0, bestCombo: 0, cleared: 0, total: 0, plan: makePlan(), pi: 0, obs: [], kites: [], kiteAt: 3, kitesGot: 0,
    dizzy: [0, 0], jumpT: [-9, -9], lastDir: [1, -1], alt: 0, pairs: {}, seen: {}, cap: null, stage: 0, multT: 9, clearAt: 0, over: false };
}
const caption = (text, dur = 2.6) => { S.cap = { text, t0: S.t, dur }; };

function spawn(api, e) {
  const { W, H } = api, P = api.players, n = Math.min(P.length, 2), p = P[e.lane]; if (!p) return;
  const sw = p.sw, [zlo, zhi] = zoneOf(W, e.lane, n), [lo, hi] = boundsOf(W, e.lane, n, sw);
  const restY = clamp(p.cy + p.lift * sw, H * 0.22, H * 0.7);          // the resting shoulder line, even if the player is mid-jump
  const o = { ...e, x0: p.cx, sw, restY, floorY: Math.min(restY + 2.4 * sw, H * 0.9), zlo, zhi, state: 'in', rt: 0, dir: 0, seed: rand(0, 6) };
  if (n < 2) o.pair = 0;
  if (o.type === 'side' || o.type === 'gap') {
    o.dir = pickDir(p.cx, sw, lo, hi, S.lastDir[e.lane]);
    if (!o.dir) o.type = (S.alt ^= 1) ? 'jump' : 'duck';              // no room to step: ask for a jump or duck instead
    else {
      S.lastDir[e.lane] = o.dir; o.edge = p.cx + o.dir * 0.55 * sw;   // a step of about 0.8 shoulder widths clears the column
      o.g0 = p.cx + (o.dir > 0 ? 0.4 : -1.9) * sw; o.g1 = p.cx + (o.dir > 0 ? 1.9 : -0.4) * sw;
    }
  }
  const key = o.tut ? o.type : o.pair ? 'pair' : o.chain === 1 ? 'chain' : o.type === 'gap' ? 'gap' : '';
  if (key && (o.tut ? e.lane === 0 || n < 2 : !S.seen[key])) { S.seen[key] = 1; caption(CAP[key], o.tut ? 2.4 : 2); }
  S.obs.push(o);
}

function passes(o, p, t) {
  if (o.type === 'jump') return t - S.jumpT[o.lane] < JUMP_MEM || p.lift > 0.15;
  if (o.type === 'duck') return p.ducking;
  if (o.type === 'side') return (p.cx - o.edge) * o.dir > 0 || (p.head.v > 0.4 && (p.head.x - o.edge) * o.dir > 0);
  return p.cx > o.g0 && p.cx < o.g1;
}

function cleared(api, o, p, frenzy) {
  const { W, H } = api, before = multOf(S.combo); S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo); S.cleared++; S.total++;
  const mult = multOf(S.combo), pts = (o.type === 'gap' || o.chain ? 15 : 10) * mult * (frenzy ? 2 : 1);
  S.score += pts; o.state = 'ok'; o.rt = 0;
  api.fx.text(p.cx, p.cy - p.sw * 1.7, '+' + pts, COL[o.type], 34); api.fx.ring(p.cx, p.cy, COL[o.type], p.sw * 0.9);
  api.sfx.tone(Math.min(S.combo, 10), 0.3, 0.1); api.sfx.whoosh();
  if (mult > before) { S.multT = 0; api.fx.text(W / 2, H * 0.3, 'Combo x' + mult, PAL.butter, 56); api.fx.confetti(W / 2, H * 0.32, 14); api.sfx.good(); }
  if (o.pair && (S.pairs[o.pair] = (S.pairs[o.pair] || 0) + 1) === 2) {
    const bonus = 40 * (frenzy ? 2 : 1); S.score += bonus;
    api.fx.text(W / 2, H * 0.42, 'Double! +' + bonus, PAL.rose, 48); api.fx.confetti(W / 2, H * 0.45, 26); api.sfx.great();
  }
}

function hit(api, o, p) {
  S.combo = 0; S.total++; S.dizzy[o.lane] = 1; o.state = 'hit'; o.rt = 0;
  api.fx.shake(7); api.sfx.bad(); api.fx.text(p.cx, p.cy + p.sw * 0.5, 'Bonk', PAL.ink, 34); api.fx.burst(p.cx, p.cy, PAL.stone, 8, 5);
}

function update(api, dt, now) {
  const { W, H } = api, P = api.players, n = Math.min(P.length, 2); S.t += dt;
  const t = S.t, frenzy = t >= FRENZY && !S.clearAt;
  for (let i = 0; i < 2; i++) { S.dizzy[i] = Math.max(0, S.dizzy[i] - dt); if (P[i] && P[i].jumped) S.jumpT[i] = t; }
  S.multT += dt;
  if (S.stage === 0) { S.stage = 1; caption('Warm-up: watch the rings', 2.2); }
  else if (S.stage === 1 && t >= WARM) { S.stage = 2; caption('Here comes the storm'); api.sfx.whoosh(); }
  else if (S.stage === 2 && t >= FRENZY) { S.stage = 3; caption('Frenzy: double points', 3); api.sfx.fanfare(); api.fx.confetti(W / 2, H * 0.3, 30); api.fx.shake(5); }
  else if (S.stage === 3 && t >= LAST + 0.4) { S.stage = 4; S.clearAt = now; caption('The storm is over', 3); api.sfx.fanfare(); api.fx.confetti(W * 0.3, H * 0.55, 30); api.fx.confetti(W * 0.7, H * 0.55, 30); }

  while (S.pi < S.plan.length && t >= S.plan[S.pi].at - S.plan[S.pi].lead) spawn(api, S.plan[S.pi++]);
  for (const o of S.obs) {
    if (o.state !== 'in') { o.rt += dt; continue; }
    if (t < o.at - EARLY) continue;
    const p = P[o.lane];
    if (!p) o.state = 'gone';                                         // that player stepped out: no penalty
    else if (passes(o, p, t)) cleared(api, o, p, frenzy);
    else if (t > o.at + LATE) { if (S.dizzy[o.lane] > 0) o.state = 'gone'; else hit(api, o, p); }
  }
  S.obs = S.obs.filter(o => o.state === 'in' || (o.state !== 'gone' && o.rt < 0.45));

  // golden kites: an optional high reach while dodging
  if (t > WARM && t < LAST - 2 && n && (S.kiteAt -= dt) <= 0 && S.kites.length < 2) {
    const p = P[Math.floor(rand(0, n))], [zlo, zhi] = zoneOf(W, p.index, n), side = Math.random() < 0.5 ? -1 : 1;
    const y = clamp(p.cy + p.lift * p.sw - rand(1.5, 1.9) * p.sw, TOP + 56, H * 0.5);
    S.kites.push({ x: clamp(p.cx + side * rand(0.9, 1.5) * p.sw, Math.max(zlo, W * 0.08) + 20, Math.min(zhi, W * 0.92) - 20), y, r: p.sw * 0.42, age: 0, got: -1, seed: rand(0, 6) });
    S.kiteAt = frenzy ? rand(2.4, 3.4) : rand(4, 6.5);
  }
  const hands = S.kites.length ? api.hands() : [];
  for (const k of S.kites) {
    k.age += dt; if (k.got >= 0) { k.got += dt; continue; }
    for (const h of hands) if (Math.hypot(h.x - k.x, h.y - k.y) < k.r + h.r) {
      const pts = 20 * multOf(S.combo) * (frenzy ? 2 : 1); S.score += pts; S.kitesGot++; k.got = 0;
      api.fx.text(k.x, k.y - k.r * 1.4, '+' + pts, PAL.butter, 32); api.fx.burst(k.x, k.y, PAL.butter, 14, 6); api.sfx.hit(); break;
    }
  }
  S.kites = S.kites.filter(k => k.got < 0 ? k.age < 3.4 : k.got < 0.3);

  api.hud({ Score: S.score, Combo: 'x' + multOf(S.combo), Time: Math.max(0, Math.ceil(ROUND - t)) });
  if (t >= ROUND && !S.over) {
    S.over = true; const rate = S.total ? S.cleared / S.total : 0;
    api.fx.confetti(W / 2, H * 0.5, 40);
    api.end(S.score, `You dodged ${S.cleared} of ${S.total} storm surprises and caught ${S.kitesGot} ${S.kitesGot === 1 ? 'kite' : 'kites'}. Longest run: ${S.bestCombo} in a row.`,
      rate >= 0.8 && S.cleared >= 20 ? 3 : rate >= 0.4 && S.cleared >= 8 ? 2 : 1);
  }
}

// ---------- drawing ----------
function scene(g, W, H) {
  const hy = H * 0.4, gr = g.createLinearGradient(0, 0, 0, hy);
  gr.addColorStop(0, PAL.night); gr.addColorStop(0.6, '#2b2f55'); gr.addColorStop(1, '#5a4a70'); g.fillStyle = gr; g.fillRect(0, 0, W, hy);
  g.fillStyle = PAL.peach; g.globalAlpha = 0.16; g.beginPath(); g.ellipse(W / 2, hy, W * 0.42, H * 0.09, 0, 0, 7); g.fill(); g.globalAlpha = 1;
  g.fillStyle = '#1b2638';                                  // far storm clouds
  for (let i = 0; i < 9; i++) { const a = Math.sin(i * 51.3) * 0.5 + 0.5; g.beginPath(); g.ellipse(W * (i / 8), TOP + H * 0.05 * a, W * 0.1, H * (0.07 + 0.05 * a), 0, 0, 7); g.fill(); }
  g.fillStyle = '#1f2f45'; g.beginPath(); g.moveTo(0, hy);   // hills on the horizon
  for (let i = 0; i <= 12; i++) g.lineTo(W * i / 12, hy - H * (0.02 + 0.035 * (Math.sin(i * 2.1) * 0.5 + 0.5))); g.lineTo(W, hy); g.fill();
  const fl = g.createLinearGradient(0, hy, 0, H); fl.addColorStop(0, '#2c3d58'); fl.addColorStop(1, '#1a2738'); g.fillStyle = fl; g.fillRect(0, hy, W, H - hy);
  g.strokeStyle = 'rgba(246,241,231,.07)'; g.lineWidth = 3;   // lanes running toward the players
  for (let i = -5; i <= 5; i++) { g.beginPath(); g.moveTo(W / 2 + i * W * 0.012, hy); g.lineTo(W / 2 + i * W * 0.2, H); g.stroke(); }
}

function face(g, x, y, r, grumpy) {
  for (const s of [-1, 1]) { g.fillStyle = PAL.ink; g.beginPath(); g.arc(x + s * r * 0.45, y - r * 0.15, r * 0.25, 0, 7); g.fill(); g.fillStyle = PAL.night; g.beginPath(); g.arc(x + s * r * 0.45, y - r * 0.1, r * 0.12, 0, 7); g.fill(); }
  g.strokeStyle = PAL.night; g.lineWidth = r * 0.13; g.lineCap = 'round';
  if (grumpy) {
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * r * 0.85, y - r * 0.62); g.lineTo(x + s * r * 0.2, y - r * 0.36); g.stroke(); }
    g.beginPath(); g.arc(x, y + r * 0.78, r * 0.36, 1.15 * Math.PI, 1.85 * Math.PI); g.stroke();
  } else {
    g.fillStyle = PAL.night; g.beginPath(); g.arc(x, y + r * 0.22, r * 0.44, 0, Math.PI); g.closePath(); g.fill();
    g.fillStyle = PAL.ink; g.fillRect(x - r * 0.3, y + r * 0.22, r * 0.6, r * 0.13);
  }
}
const rr = (g, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

function drawWave(g, o, t) {       // a grinning wave rolling along the floor
  const sw = o.sw, x0 = o.zlo, x1 = o.zhi, n = Math.max(3, Math.round((x1 - x0) / (sw * 1.6))), w = (x1 - x0) / n, top = o.floorY - sw * 0.45, bot = o.floorY + sw * 0.6;
  const crest = () => { for (let i = 0; i < n; i++) { const a = x0 + i * w, b = Math.sin(t * 7 + i * 1.7 + o.seed) * sw * 0.07; g.quadraticCurveTo(a + w * 0.3, top - sw * 0.5 + b, a + w * 0.68, top - sw * 0.05 + b); g.quadraticCurveTo(a + w * 0.9, top + sw * 0.28, a + w, top + sw * 0.2); } };
  g.fillStyle = PAL.sky; g.beginPath(); g.moveTo(x0, bot); g.lineTo(x0, top + sw * 0.2); crest(); g.lineTo(x1, bot); g.closePath(); g.fill();
  g.fillStyle = 'rgba(22,34,47,.16)'; g.fillRect(x0, o.floorY + sw * 0.25, x1 - x0, sw * 0.35);
  g.strokeStyle = PAL.ink; g.lineWidth = sw * 0.11; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x0, top + sw * 0.2); crest(); g.stroke();
  face(g, clamp(o.x0, x0 + sw, x1 - sw), o.floorY + sw * 0.12, sw * 0.42, false);
}

function drawCloud(g, o, t) {      // a grumpy storm cloud across the head band
  const sw = o.sw, x0 = o.zlo, x1 = o.zhi, y = o.restY - sw * 1.0, n = Math.max(3, Math.round((x1 - x0) / (sw * 0.95))), w = (x1 - x0) / n;
  g.fillStyle = '#6c7391'; rr(g, x0, y - sw * 0.15, x1 - x0, sw * 0.6, sw * 0.3); g.fill();
  g.fillStyle = PAL.stone; g.beginPath();
  for (let i = 0; i < n; i++) { const cx = x0 + (i + 0.5) * w, r = sw * (0.5 + 0.12 * Math.sin(i * 2.3 + o.seed)); g.moveTo(cx + r, y - sw * 0.2); g.ellipse(cx, y - sw * 0.2 + Math.sin(t * 5 + i) * sw * 0.03, Math.max(r, w * 0.62), r, 0, 0, 7); }
  g.fill();
  g.strokeStyle = PAL.sky; g.lineWidth = sw * 0.06; g.lineCap = 'round'; g.beginPath();      // a few drops under it
  for (let i = 0; i < n; i++) { const dx = x0 + (i + 0.5) * w, dy = y + sw * (0.6 + ((t * 2 + i * 0.37) % 0.5)); g.moveTo(dx, dy); g.lineTo(dx - sw * 0.04, dy + sw * 0.16); }
  g.stroke();
  face(g, clamp(o.x0, x0 + sw, x1 - sw), y - sw * 0.12, sw * 0.4, true);
}

function drawBolt(g, o, t) {       // a zigzag lightning bolt with eyes, striking where the player stood
  const sw = o.sw, x = o.edge - o.dir * sw * 0.8, y0 = Math.max(TOP + 4, o.restY - sw * 3), y1 = o.floorY + sw * 0.3, h = y1 - y0, w = sw * 0.5, j = Math.sin(t * 30) * sw * 0.03;
  const pts = [[-0.2, 0], [1, 0], [0.25, 0.36], [1.1, 0.36], [0.1, 0.7], [0.7, 0.7], [-0.5, 1], [-0.25, 0.78], [-0.9, 0.78], [-0.35, 0.46], [-1.1, 0.46]];
  g.fillStyle = PAL.butter; g.strokeStyle = PAL.ink; g.lineWidth = sw * 0.07; g.lineJoin = 'round'; g.beginPath();
  for (const [a, b] of pts) g.lineTo(x + a * w + j, y0 + b * h); g.closePath(); g.fill(); g.stroke();
  face(g, x + w * 0.15 + j, y0 + h * 0.2, sw * 0.3, false);
}

function drawWall(g, o) {          // a wall of dark cloud with one safe gap
  const sw = o.sw, y0 = Math.max(o.restY - sw * 1.7, TOP + 6), y1 = o.floorY + sw * 0.4, a = Math.max(o.g0, o.zlo), b = Math.min(o.g1, o.zhi);
  for (const [l, r] of [[o.zlo, a], [b, o.zhi]]) {
    if (r - l < 8) continue;
    g.fillStyle = '#5d6485'; rr(g, l, y0, r - l, y1 - y0, sw * 0.4); g.fill();
    g.fillStyle = '#6c7391'; g.beginPath(); for (let x = l + sw * 0.5; x < r - sw * 0.2; x += sw * 0.9) { g.moveTo(x + sw * 0.5, y0); g.arc(x, y0 + sw * 0.05, sw * 0.5, 0, 7); } g.fill();
    if (r - l > sw * 1.6) face(g, clamp(o.x0 - o.dir * sw * 0.6, l + sw * 0.8, r - sw * 0.8), o.restY, sw * 0.42, true);
  }
  g.strokeStyle = PAL.mint; g.lineWidth = sw * 0.08; g.setLineDash([sw * 0.2, sw * 0.2]); g.strokeRect(a + sw * 0.1, y0, b - a - sw * 0.2, y1 - y0); g.setLineDash([]);
}

function drawObs(api, g, o, t) {
  const k = (S.t - (o.at - o.lead)) / o.lead, vx = (o.zlo + o.zhi) / 2, vy = api.H * 0.4;
  let s = lerp(0.1, 1, Math.pow(clamp(k, 0, 1), 2.2)), a = clamp(k * 5, 0, 1);
  if (o.state === 'ok') { const q = o.rt / 0.45; a *= 1 - q; s *= 1 + q * 0.8; }               // rushes past
  else if (o.state === 'hit') { const q = o.rt / 0.45; a *= 1 - q; s *= 1 + 0.06 * Math.sin(q * 25); }
  g.save(); g.globalAlpha = a; g.translate(vx, vy); g.scale(s, s); g.translate(-vx, -vy);
  if (o.type === 'jump') drawWave(g, o, t); else if (o.type === 'duck') drawCloud(g, o, t); else if (o.type === 'side') drawBolt(g, o, t); else drawWall(g, o);
  g.restore();
}

// Lane highlight, countdown ring and arrow for an approaching obstacle, drawn at full size where it will arrive.
function drawTele(api, g, o, ring) {
  if (o.state !== 'in') return;
  const { H } = api, sw = o.sw, k = clamp((S.t - (o.at - o.lead)) / o.lead, 0, 1), col = COL[o.type], R = sw * 0.4;
  let rx = o.x0, ry = o.floorY, ang = -Math.PI / 2;
  if (o.type === 'duck') { rx = o.x0 + sw * 1.3 * (o.x0 + sw * 3 > o.zhi ? -1 : 1); ry = o.restY - sw * 0.8; ang = Math.PI / 2; }
  else if (o.dir) { rx = o.x0 + o.dir * sw * 1.15; ry = o.restY + sw * 0.2; ang = o.dir > 0 ? 0 : Math.PI; }
  if (!ring) {
    g.fillStyle = col; g.globalAlpha = 0.07 + 0.16 * k; const far = o.dir > 0 ? o.zlo : o.zhi;
    if (o.type === 'jump') g.fillRect(o.zlo, o.floorY - sw * 0.35, o.zhi - o.zlo, sw * 0.7);
    else if (o.type === 'duck') g.fillRect(o.zlo, o.restY - sw * 1.5, o.zhi - o.zlo, sw);
    else if (o.type === 'gap') g.fillRect(Math.max(o.g0, o.zlo), TOP, Math.min(o.g1, o.zhi) - Math.max(o.g0, o.zlo), H - TOP);
    else g.fillRect(Math.min(far, o.edge), TOP, Math.abs(o.edge - far), H - TOP);
    g.globalAlpha = 1; return;
  }
  g.globalAlpha = 0.9; g.lineCap = 'round'; g.fillStyle = 'rgba(22,34,47,.6)'; g.beginPath(); g.arc(rx, ry, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(246,241,231,.25)'; g.lineWidth = sw * 0.09; g.beginPath(); g.arc(rx, ry, R, 0, 7); g.stroke();
  g.strokeStyle = col; g.beginPath(); g.arc(rx, ry, R, -Math.PI / 2, -Math.PI / 2 + (1 - k) * Math.PI * 2 + 0.001); g.stroke();
  g.strokeStyle = col; g.globalAlpha = 0.6 * (1 - k); g.lineWidth = 3; g.beginPath(); g.arc(rx, ry, R * (1 + 1.6 * (1 - k)), 0, 7); g.stroke();   // closing ring
  g.globalAlpha = 1; g.fillStyle = col; g.save(); g.translate(rx, ry); g.rotate(ang); const b = R * (0.5 + 0.08 * Math.sin(S.t * 14));
  g.beginPath(); g.moveTo(b, 0); g.lineTo(-b * 0.5, -b * 0.8); g.lineTo(-b * 0.15, 0); g.lineTo(-b * 0.5, b * 0.8); g.closePath(); g.fill(); g.restore();
  if (o.tut || S.t < 24 || o.type === 'gap') {
    const left = rx < o.x0 - 1;
    g.font = `600 ${Math.round(clamp(sw * 0.34, 20, 40))}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = left ? 'right' : 'left';
    g.lineWidth = 5; g.strokeStyle = 'rgba(16,24,34,.6)'; const tx = rx + (left ? -1 : 1) * (R + sw * 0.18); g.strokeText(WORD[o.type], tx, ry); g.fillText(WORD[o.type], tx, ry);
  }
}

function drawKite(g, k, t) {
  const a = k.got >= 0 ? 1 - k.got / 0.3 : clamp(k.age / 0.3, 0, 1) * clamp((3.4 - k.age) / 0.5, 0, 1), r = k.r * (k.got >= 0 ? 1 + k.got * 2 : ease.back(k.age / 0.4));
  const x = k.x + Math.sin(t * 2.2 + k.seed) * k.r * 0.25, y = k.y + Math.cos(t * 3.1 + k.seed) * k.r * 0.2;
  g.save(); g.globalAlpha = a; g.translate(x, y); g.rotate(Math.sin(t * 2.2 + k.seed) * 0.2);
  g.strokeStyle = PAL.ink; g.lineWidth = 2.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, r * 1.1);
  g.bezierCurveTo(r * 0.5, r * 1.6, -r * 0.5, r * 2.0, r * 0.1, r * 2.6); g.stroke();
  g.fillStyle = PAL.butter; g.beginPath(); g.moveTo(0, -r * 1.1); g.lineTo(r * 0.85, -r * 0.1); g.lineTo(0, r * 1.1); g.lineTo(-r * 0.85, -r * 0.1); g.closePath(); g.fill();
  g.fillStyle = PAL.peach; g.beginPath(); g.moveTo(0, -r * 1.1); g.lineTo(r * 0.85, -r * 0.1); g.lineTo(0, -r * 0.1); g.closePath(); g.fill();
  g.fillStyle = PAL.rose; for (const [bx, by] of [[r * 0.25, r * 1.55], [-r * 0.15, r * 2.05]]) { g.beginPath(); g.ellipse(bx, by, r * 0.2, r * 0.1, 0.5, 0, 7); g.fill(); }
  g.restore();
}

function draw(api, g) {
  if (!S) return;
  const { W, H } = api, tt = api.time / 1000, t = S.t, P = api.players, n = Math.min(P.length, 2), hy = H * 0.4;
  const clearK = S.clearAt ? clamp((api.time - S.clearAt) / 1500, 0, 1) : 0, fz = clamp((t - FRENZY) / 1.2, 0, 1) * (1 - clearK);
  const storm = (t < WARM ? 0.35 : 0.6 + 0.4 * fz) * (1 - clearK), cam = api.drawCamera(0.45);
  if (!cam) {
    api.layer('cloud-dodge-bg', scene);
    g.strokeStyle = 'rgba(246,241,231,.08)'; g.lineWidth = 3; g.beginPath();                   // floor stripes rushing toward the players
    for (let i = 0; i < 6; i++) { const u = (i / 6 + tt * (0.3 + 0.3 * storm)) % 1, y = hy + (H - hy) * u * u; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
  }
  if (fz > 0) { g.fillStyle = `rgba(196,181,245,${0.13 * fz})`; g.fillRect(0, 0, W, H); }       // steady storm tint, never a flash
  if (clearK > 0) {                                                                             // clearing sky: warm light, sun and rainbow
    g.fillStyle = `rgba(255,224,138,${0.06 * clearK})`; g.fillRect(0, 0, W, H);
    g.lineWidth = H * 0.022; g.globalAlpha = 0.5 * clearK;
    [PAL.rose, PAL.peach, PAL.butter, PAL.leaf, PAL.sky, PAL.lilac].forEach((c, i) => { g.strokeStyle = c; g.beginPath(); g.arc(W / 2, H * 1.02, H * 0.78 - i * H * 0.022, Math.PI, Math.PI + Math.PI * ease.out(clearK)); g.stroke(); });
    const sx = W * 0.82, sy = TOP + H * 0.15, sr = Math.min(W, H) * 0.075 * ease.back(clearK);
    g.globalAlpha = 0.9 * clearK; g.strokeStyle = PAL.butter; g.lineWidth = sr * 0.16; g.lineCap = 'round'; g.beginPath();
    for (let i = 0; i < 10; i++) { const an = i * Math.PI / 5 + tt * 0.4; g.moveTo(sx + Math.cos(an) * sr * 1.3, sy + Math.sin(an) * sr * 1.3); g.lineTo(sx + Math.cos(an) * sr * 1.7, sy + Math.sin(an) * sr * 1.7); }
    g.stroke(); g.fillStyle = PAL.butter; g.beginPath(); g.arc(sx, sy, sr, 0, 7); g.fill(); g.globalAlpha = 1;
  }
  if (storm > 0.02) {                                                                           // slanting rain
    g.strokeStyle = PAL.sky; g.globalAlpha = 0.1 + 0.22 * storm; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath();
    const count = Math.round(16 + 30 * storm);
    for (let i = 0; i < count; i++) { const v = 1 + (i % 3) * 0.25, x = ((i * 137.5 + tt * 180 * v) % (W + 80)) - 40, y = (i * 71.3 + tt * 820 * v) % H; g.moveTo(x, y); g.lineTo(x + 7, y + 26); }
    g.stroke(); g.globalAlpha = 1;
  }
  if (n > 1 && !S.over) { g.strokeStyle = 'rgba(246,241,231,.18)'; g.lineWidth = 3; g.setLineDash([4, 16]); g.beginPath(); g.moveTo(W / 2, TOP + 10); g.lineTo(W / 2, H); g.stroke(); g.setLineDash([]); }

  for (const o of S.obs) drawTele(api, g, o, false);
  P.forEach((p, i) => {
    const dz = i < 2 ? S.dizzy[i] : 0;
    if (dz <= 0) { api.drawBuddy(p); return; }
    g.save(); g.translate(p.cx, p.cy); g.rotate(Math.sin(tt * 20) * 0.09 * dz); g.translate(-p.cx + Math.sin(tt * 31) * p.sw * 0.05 * dz, -p.cy); api.drawBuddy(p, PAL.stone); g.restore();
    g.fillStyle = PAL.butter; for (let j = 0; j < 3; j++) { const an = tt * 7 + j * 2.1; g.beginPath(); g.arc(p.head.x + Math.cos(an) * p.sw * 0.6, p.head.y - p.sw * 0.55 + Math.sin(an) * p.sw * 0.14, p.sw * 0.06, 0, 7); g.fill(); }
  });
  for (const o of S.obs) drawObs(api, g, o, tt);
  for (const o of S.obs) drawTele(api, g, o, true);
  for (const k of S.kites) drawKite(g, k, tt);

  // combo meter: multiplier with three pips toward the next step
  if (!S.over) {
    const mult = multOf(S.combo), y = H * 0.93, sc = 1 + 0.5 * (1 - ease.out(S.multT / 0.5)), px = Math.round(34 * sc);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${px}px ${FONT}`; g.lineWidth = 6; g.strokeStyle = 'rgba(16,24,34,.6)';
    const label = (t >= FRENZY && !S.clearAt ? 'Frenzy  ' : '') + 'x' + mult; g.strokeText(label, W / 2, y); g.fillStyle = mult > 1 ? PAL.butter : PAL.ink; g.fillText(label, W / 2, y);
    if (mult < 6) for (let i = 0; i < 3; i++) { g.globalAlpha = i < S.combo % 3 ? 1 : 0.25; g.fillStyle = i < S.combo % 3 ? PAL.butter : PAL.ink; g.beginPath(); g.arc(W / 2 + (i - 1) * 20, y + 30, 5.5, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }
  if (S.cap) {                                                                                  // short caption under the top bar
    const age = t - S.cap.t0 + (S.over ? (api.time - S.clearAt) / 1000 : 0), a = clamp(age / 0.25, 0, 1) * clamp((S.cap.dur - age) / 0.4, 0, 1);
    if (a > 0) {
      const px = Math.round(clamp(W * 0.032, 22, 40)); g.font = `600 ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(S.cap.text).width + px * 1.6, y = TOP + px * 1.25 - (1 - ease.out(age / 0.3)) * 12;
      g.globalAlpha = a * 0.72; g.fillStyle = PAL.night; rr(g, W / 2 - w / 2, y - px * 0.85, w, px * 1.7, px); g.fill();
      g.globalAlpha = a; g.fillStyle = PAL.ink; g.fillText(S.cap.text, W / 2, y + 1); g.globalAlpha = 1;
    }
  }
}

runGame({
  id: 'cloud-dodge',
  title: 'Storm Dodge',
  how: 'A storm is rolling in. Jump over the waves, duck under the grumpy clouds and step away from the lightning. Dodge in a row to build your combo, and grab the golden kites.',
  note: 'Stand about two big steps back from the screen, with room to step sideways, and clear the floor around you first. With two players, stand side by side: each of you gets your own half. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: false, music: 'zoom',
  start, update, draw,
});

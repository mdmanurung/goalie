// Turbo Dodge: a first-person obstacle run. A host voice calls the moves; you jump, duck, switch lanes,
// freeze and sprint through four themed levels and a final dash. Deliberately loud and bright.
import { runGame, rand, lerp, clamp, ease, FONT } from '../../shared/engine.js';

const LEVEL_LEN = 18, FINALE_LEN = 12, TOTAL = LEVEL_LEN * 4 + FINALE_LEN;
const GAP = [2.1, 1.8, 1.55, 1.35, 1.15], TRAVEL = [2.4, 2.1, 1.85, 1.65, 1.5];
const PCOL = ['#3df0ff', '#ff5fd2'];
const THEMES = [
  { name: 'Neon City', sky: ['#1b0b4a', '#6a1fb0', '#ff4fa3'], road: '#23104f', line: '#3df0ff', haz: '#ff4fa3', beam: '#ffe14d', wall: '#7b5cff', prop: 'tower' },
  { name: 'Lava Canyon', sky: ['#2a0a12', '#a3261d', '#ffb02e'], road: '#3a1814', line: '#ffb02e', haz: '#ff5a1f', beam: '#ffe14d', wall: '#8a4a3a', prop: 'rock' },
  { name: 'Jungle Rush', sky: ['#06323a', '#0f8a6a', '#c8f25a'], road: '#0d3b2c', line: '#c8f25a', haz: '#19d3a2', beam: '#ffb02e', wall: '#2f9e44', prop: 'tree' },
  { name: 'Space Zoom', sky: ['#05041f', '#22227a', '#7b5cff'], road: '#12123a', line: '#9df7ff', haz: '#ff4fa3', beam: '#3df0ff', wall: '#5a6cff', prop: 'planet' },
  { name: 'Rainbow Dash', sky: ['#2b0a5c', '#e0409a', '#ffd23f'], road: '#2a1050', line: '#ffffff', haz: '#ff5a1f', beam: '#3df0ff', wall: '#19d3a2', prop: 'star' },
];
const WORDS = { jump: 'JUMP!', duck: 'DUCK!', freeze: 'FREEZE!', sprint: 'RUN RUN RUN!' }, LANE_WORD = { '-1': 'LEFT!', 0: 'MIDDLE!', 1: 'RIGHT!' };
const PRAISE = ['Nice!', 'Woo!', 'Yes!', 'Zoom!', 'Boom!', 'Wow!'];
let S;

// ---------- course ----------
function buildCourse() {
  const ev = []; let cur = 0;
  for (let L = 0; L < 5; L++) {
    const start = L * LEVEL_LEN, end = start + (L === 4 ? FINALE_LEN : LEVEL_LEN) - 0.7; let t = start + (L === 0 ? 3.2 : 2.4), i = 0, last = '';
    const special = [{}, { 4: 'freeze' }, { 3: 'sprint', 7: 'freeze' }, { 3: 'freeze', 7: 'sprint' }, { 2: 'sprint' }][L];
    while (t < end) {
      let type = L === 0 && i < 3 ? ['jump', 'duck', 'wall'][i] : special[i];
      if (!type) { do type = ['jump', 'duck', 'wall', 'wall'][Math.floor(Math.random() * 4)]; while (type === last && type !== 'wall'); }
      const e = { at: t, type, L, T: TRAVEL[L] };
      if (type === 'wall') { const opts = [-1, 0, 1].filter(l => l !== cur && Math.abs(l - cur) <= 1); e.free = opts[Math.floor(Math.random() * opts.length)]; e.blocked = [-1, 0, 1].filter(l => l !== e.free); cur = e.free; }
      if (type === 'sprint' && t + 3.4 > end) break;
      ev.push(e); last = type; i++;
      const step = GAP[L] + (type === 'wall' ? 0.25 : 0) + (type === 'sprint' ? 3.2 : 0) + (type === 'freeze' ? 0.5 : 0);
      if (step >= 1.5 && type !== 'sprint' && type !== 'freeze' && t + step < end) ev.push({ at: t + step / 2, type: 'gem', L, T: TRAVEL[L], lane: cur });
      t += step;
    }
  }
  return ev.sort((a, b) => a.at - b.at);
}

// ---------- host voice ----------
let voice = null;
function say(a, text) {
  try {
    if (a.muted || !window.speechSynthesis) return; const u = new SpeechSynthesisUtterance(text.replace(/!/g, '').toLowerCase() + '!');
    voice = voice || speechSynthesis.getVoices().find(v => /^en/i.test(v.lang)) || null; if (voice) u.voice = voice;
    u.rate = 1.25; u.pitch = 1.5; u.volume = 1; speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
}
function call(a, text, color, big = 1) { S.call = { text, color, t: 0, big }; say(a, text); }

// ---------- rules ----------
const mult = () => 1 + Math.min(4, Math.floor(S.combo / 4));
function avatar(p) {
  return S.av[p.index] || (S.av[p.index] = { home: p.cx, lane: 0, laneI: 0, hop: 9, jumpAt: -9, duckAt: -9, hit: 0, x: 0, cheer: 0 });
}
function award(a, pts, x, y, color) { const m = mult(), n = Math.round(pts * m * (S.level === 4 ? 2 : 1)); S.score += n; a.fx.text(x, y, '+' + n, color, 30 + m * 4); }
function check(a, e) {
  const base = a.H * 0.86; let any = false, all = true, n = 0;
  for (const p of a.players) {
    const v = avatar(p); n++; let ok;
    if (e.type === 'jump') ok = S.clock - v.jumpAt < 0.6 || p.lift > 0.15;
    else if (e.type === 'duck') ok = p.ducking || p.lift < -0.3 || S.clock - v.duckAt < 0.3;
    else if (e.type === 'wall') ok = !e.blocked.includes(v.laneI);
    else { if (v.laneI === e.lane) { S.gems++; award(a, 5, v.x, base - a.H * 0.3, '#ffe14d'); a.sfx.pop(); a.fx.burst(v.x, base - a.H * 0.2, '#ffe14d', 8); } continue; }
    if (ok) { any = true; S.dodged++; v.cheer = 0.5; award(a, 10, v.x, base - a.H * 0.34, PCOL[p.index % 2]); a.fx.ring(v.x, base - a.H * 0.12, PCOL[p.index % 2], a.H * 0.12); }
    else { all = false; v.hit = 1; a.fx.burst(v.x, base - a.H * 0.15, '#ffffff', 12); }
    S.total++;
  }
  if (e.type === 'gem' || !n) return;
  if (any) { S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo); a.sfx.hit(); a.sfx.tone(Math.min(10, 2 + S.combo), 0.2, 0.1, 0.04); if (S.combo % 4 === 0) { call(a, `COMBO x${mult()}!`, '#ffe14d', 0.8); a.fx.confetti(a.W / 2, a.H * 0.3, 20); } else if (all && Math.random() < 0.4) S.praise = { text: PRAISE[Math.floor(Math.random() * PRAISE.length)], t: 0 }; }
  else { S.combo = 0; a.sfx.bad(); a.fx.shake(9); S.praise = { text: 'Oops!', t: 0 }; }
}

function update(a, dt) {
  S.clock += dt; if (S.call) { S.call.t += dt; if (S.call.t > 1.25) S.call = null; } if (S.praise) { S.praise.t += dt; if (S.praise.t > 0.7) S.praise = null; }
  for (const p of a.players) {
    const v = avatar(p), raw = clamp((p.cx - v.home) / (0.75 * p.sw), -1.4, 1.4);
    if (Math.abs(raw - v.laneI) > 0.62) v.laneI = clamp(Math.round(raw), -1, 1);
    if (v.laneI === 0) v.home += (p.cx - v.home) * Math.min(1, dt * 0.25);       // slowly re-centre on a drifting child
    v.lane += (v.laneI - v.lane) * Math.min(1, dt * 12); v.hop += dt; v.hit = Math.max(0, v.hit - dt); v.cheer = Math.max(0, v.cheer - dt);
    if (p.jumped) { v.hop = 0; v.jumpAt = S.clock; } if (p.ducking) v.duckAt = S.clock;
  }
  if (S.done) { S.doneT += dt; if (S.doneT > 2.2) finish(a); return; }
  if (S.hold) {                                                                    // the world stands still
    const h = S.hold; h.left -= dt;
    if (h.type === 'freeze' && h.left < h.len - 0.7 && !h.fail) for (const p of a.players) if (p.energy > 1.1 || Math.abs(p.vy) > 1.3) { h.fail = true; S.praise = { text: 'Wiggle spotted!', t: -0.6 }; a.sfx.bad(); }
    if (h.left <= 0) {
      if (h.type === 'freeze') { if (!h.fail) { S.combo++; S.dodged++; award(a, 40, a.W / 2, a.H * 0.4, '#9df7ff'); call(a, 'ICE COLD!', '#9df7ff', 0.8); a.sfx.great(); a.fx.confetti(a.W / 2, a.H * 0.35, 26); } else S.combo = 0; S.total++; a.music.start(); }
      S.hold = null;
    }
    return;
  }
  S.wt += dt; S.phase += dt / TRAVEL[S.level] * (S.sprint > 0 ? 2 : 1);
  const lvl = Math.min(4, Math.floor(S.wt / LEVEL_LEN));
  if (lvl !== S.level && S.wt < TOTAL) { S.level = lvl; S.hold = { type: 'break', left: 3.2, len: 3.2 }; call(a, lvl === 4 ? 'FINAL DASH!' : `LEVEL ${lvl + 1}!`, '#ffffff'); a.sfx.fanfare(); a.fx.confetti(a.W / 2, a.H * 0.4, 30); return; }
  if (S.wt >= TOTAL) { S.done = true; S.doneT = 0; call(a, 'YOU DID IT!', '#ffe14d'); a.sfx.fanfare(); a.fx.confetti(a.W * 0.3, a.H * 0.4, 40); a.fx.confetti(a.W * 0.7, a.H * 0.4, 40); return; }
  if (S.sprint > 0) {
    S.sprint -= dt; let e = 0; for (const p of a.players) e += Math.min(p.energy, 4); const gain = e * dt * 7 * mult(); S.score += gain; S.sprintGain += gain; S.turbo = lerp(S.turbo, clamp(e / 3, 0, 1), Math.min(1, dt * 4));
    if (S.sprint <= 0) { call(a, `TURBO +${Math.round(S.sprintGain)}!`, '#ffe14d', 0.8); a.sfx.great(); }
  }
  for (const e of S.ev) {
    if (!e.called && e.type !== 'gem' && S.wt >= e.at - (e.type === 'freeze' || e.type === 'sprint' ? 0.9 : Math.min(e.T * 0.8, 1.2))) {
      e.called = true; if (e.type === 'freeze' || e.type === 'sprint') { call(a, e.type === 'freeze' ? 'GET READY...' : 'READY TO RUN...', '#ffffff', 0.7); }
      else { call(a, e.type === 'wall' ? LANE_WORD[e.free] : WORDS[e.type], e.type === 'jump' ? '#ffe14d' : e.type === 'duck' ? '#3df0ff' : '#7dff6b'); a.sfx.whoosh(); }
    }
    if (!e.done && S.wt >= e.at) {
      e.done = true;
      if (e.type === 'freeze') { S.hold = { type: 'freeze', left: 2.6, len: 2.6, fail: false }; call(a, 'FREEZE!', '#ff3b5c'); a.music.stop(0.08); a.sfx.note(880, 0.5, 0.14, 'triangle'); }
      else if (e.type === 'sprint') { S.sprint = 3; S.sprintGain = 0; S.turbo = 0; call(a, 'RUN RUN RUN!', '#ffe14d'); a.sfx.whoosh(); }
      else check(a, e);
    }
  }
  a.hud({ Score: Math.round(S.score), Combo: 'x' + mult(), Level: S.level === 4 ? 'Final' : `${S.level + 1}/4` });
}
function finish(a) {
  const r = S.total ? S.dodged / S.total : 0, stars = r >= 0.75 ? 3 : r >= 0.4 ? 2 : 1;
  a.end(Math.round(S.score), `You dodged ${S.dodged} of ${S.total} and grabbed ${S.gems} gems. Best combo: ${S.bestCombo}.`, stars);
}

// ---------- drawing ----------
const HOR = 0.36, BASE = 0.86;
function proj(a, lane, z) { const p = 1 / (1 + Math.max(z, -0.22) * 4), LW = Math.min(a.W * 0.2, a.H * 0.36); return { x: a.W / 2 + lane * LW * p, y: a.H * (HOR + (BASE - HOR) * p), s: LW * p, p }; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function eyes(g, x, y, s, angry) { g.fillStyle = '#fff'; for (const d of [-1, 1]) { g.beginPath(); g.arc(x + d * s * 0.55, y, s * 0.3, 0, 7); g.fill(); } g.fillStyle = '#1a1035'; for (const d of [-1, 1]) { g.beginPath(); g.arc(x + d * s * 0.55, y + s * 0.05, s * 0.14, 0, 7); g.fill(); }
  if (angry) { g.strokeStyle = '#1a1035'; g.lineWidth = Math.max(2, s * 0.12); g.lineCap = 'round'; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(x + d * s * 0.9, y - s * 0.5); g.lineTo(x + d * s * 0.25, y - s * 0.28); g.stroke(); } } }

function drawWorld(a, g, th) {
  const { W, H } = a, hy = H * HOR;
  a.layer('sky' + th.name, (q, w, h) => {
    const gr = q.createLinearGradient(0, 0, 0, h * HOR); gr.addColorStop(0, th.sky[0]); gr.addColorStop(0.65, th.sky[1]); gr.addColorStop(1, th.sky[2]); q.fillStyle = gr; q.fillRect(0, 0, w, h * HOR + 2);
    q.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 40; i++) q.fillRect((i * 173.3) % w, (i * 71.7) % (h * HOR * 0.8), 2, 2);
    const sun = q.createRadialGradient(w / 2, h * HOR, 0, w / 2, h * HOR, h * 0.3); sun.addColorStop(0, 'rgba(255,255,255,.9)'); sun.addColorStop(0.25, th.sky[2]); sun.addColorStop(1, 'rgba(255,255,255,0)'); q.fillStyle = sun; q.fillRect(0, 0, w, h * HOR);
    q.fillStyle = th.road; q.globalAlpha = 0.6; q.beginPath(); q.moveTo(0, h * HOR); for (let x = 0; x <= w; x += w / 24) q.lineTo(x, h * HOR - (Math.sin(x * 0.013) * 0.5 + 0.5) * h * 0.07 - ((x * 7) % 31) * 0.6); q.lineTo(w, h * HOR); q.fill(); q.globalAlpha = 1;
    const fl = q.createLinearGradient(0, h * HOR, 0, h); fl.addColorStop(0, th.sky[1]); fl.addColorStop(1, th.sky[0]); q.fillStyle = fl; q.fillRect(0, h * HOR, w, h);
  });
  const n = proj(a, -1.5, -0.22), f = proj(a, -1.5, 1), n2 = proj(a, 1.5, -0.22), f2 = proj(a, 1.5, 1);
  g.fillStyle = th.road; g.beginPath(); g.moveTo(f.x, hy + (f.y - hy)); g.lineTo(f2.x, f2.y); g.lineTo(n2.x, n2.y); g.lineTo(n.x, n.y); g.fill();
  g.lineCap = 'butt'; g.strokeStyle = th.line;
  for (let k = 0; k < 12; k++) { const z = 1 - ((k / 12 + S.phase) % 1) * 1.22, l = proj(a, -1.5, z), r = proj(a, 1.5, z); g.globalAlpha = 0.16 + 0.3 * l.p; g.lineWidth = Math.max(1, 5 * l.p); g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke(); }
  for (const lane of [-1.5, -0.5, 0.5, 1.5]) { const e = Math.abs(lane) > 1; g.globalAlpha = e ? 1 : 0.45; g.lineWidth = e ? 6 : 3; const p0 = proj(a, lane, 1), p1 = proj(a, lane, -0.22); g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke(); }
  g.globalAlpha = 1;
  for (let k = 0; k < 6; k++) for (const side of [-1, 1]) {          // scenery rushing past on both sides
    const z = 1 - ((k / 6 + S.phase + (side > 0 ? 0.08 : 0)) % 1) * 1.2, q = proj(a, side * 2.5, z), s = q.s; if (q.p < 0.24) continue; g.globalAlpha = clamp((q.p - 0.24) * 5, 0, 1);
    if (th.prop === 'tower') { g.fillStyle = th.wall; rr(g, q.x - s * 0.35, q.y - s * 2.2, s * 0.7, s * 2.2, s * 0.08); g.fill(); g.fillStyle = th.beam; for (let i = 0; i < 4; i++) g.fillRect(q.x - s * 0.2, q.y - s * (0.5 + i * 0.45), s * 0.4, s * 0.16); }
    else if (th.prop === 'rock') { g.fillStyle = th.wall; g.beginPath(); g.moveTo(q.x - s * 0.6, q.y); g.lineTo(q.x - s * 0.1, q.y - s * 1.5); g.lineTo(q.x + s * 0.25, q.y - s * 0.9); g.lineTo(q.x + s * 0.6, q.y); g.fill(); g.fillStyle = th.haz; g.beginPath(); g.arc(q.x, q.y, s * 0.2, Math.PI, 0); g.fill(); }
    else if (th.prop === 'tree') { g.fillStyle = '#6b4a2b'; g.fillRect(q.x - s * 0.08, q.y - s * 1.1, s * 0.16, s * 1.1); g.fillStyle = th.wall; g.beginPath(); g.arc(q.x, q.y - s * 1.4, s * 0.6, 0, 7); g.fill(); g.fillStyle = th.line; g.beginPath(); g.arc(q.x - s * 0.2, q.y - s * 1.55, s * 0.22, 0, 7); g.fill(); }
    else if (th.prop === 'planet') { g.fillStyle = k % 2 ? th.haz : th.beam; g.beginPath(); g.arc(q.x, q.y - s * 1.6, s * 0.4, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, s * 0.06); g.beginPath(); g.ellipse(q.x, q.y - s * 1.6, s * 0.7, s * 0.16, -0.3, 0, 7); g.stroke(); g.strokeStyle = th.line; }
    else { g.fillStyle = ['#ff5a1f', '#ffd23f', '#7dff6b', '#3df0ff', '#ff5fd2', '#fff'][k]; g.save(); g.translate(q.x, q.y - s * 1.3); g.rotate(S.clock * 2 + k); g.beginPath(); for (let i = 0; i < 10; i++) { const t = i * Math.PI / 5, d = i % 2 ? s * 0.2 : s * 0.5; g.lineTo(Math.cos(t) * d, Math.sin(t) * d); } g.fill(); g.restore(); }
  }
  g.globalAlpha = 1;
}
function drawObstacle(a, g, e, th) {
  const z = (e.at - S.wt) / e.T; if (z > 1 || z < -0.2) return; const c = proj(a, 0, z), s = c.s; g.save(); g.globalAlpha = clamp((1 - z) * 6, 0, 1) * (z < -0.05 ? clamp(1 + (z + 0.05) * 7, 0, 1) : 1);
  if (e.type === 'jump') {
    const x0 = c.x - s * 1.5, w = s * 3, h = s * 0.3; g.fillStyle = th.haz; g.beginPath(); g.moveTo(x0, c.y); for (let i = 0; i <= 12; i++) g.lineTo(x0 + w * i / 12, c.y - h * (i % 2 ? 1 : 0.62 + 0.2 * Math.sin(S.clock * 9 + i))); g.lineTo(x0 + w, c.y); g.fill();
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x0, c.y - h * 0.18, w, h * 0.1); eyes(g, c.x, c.y - h * 0.38, h * 0.42, true);
  } else if (e.type === 'duck') {
    const top = c.y - s * 1.6, h = s * 0.5; g.fillStyle = th.wall; g.fillRect(c.x - s * 1.6, top, s * 0.16, s * 1.6); g.fillRect(c.x + s * 1.44, top, s * 0.16, s * 1.6);
    g.fillStyle = th.beam; rr(g, c.x - s * 1.65, top, s * 3.3, h, h * 0.4); g.fill(); g.fillStyle = 'rgba(0,0,0,.22)'; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(c.x - s * 1.5 + i * s * 0.46, top + h); g.lineTo(c.x - s * 1.28 + i * s * 0.46, top + h); g.lineTo(c.x - s * 1.06 + i * s * 0.46, top); g.lineTo(c.x - s * 1.28 + i * s * 0.46, top); g.fill(); }
    eyes(g, c.x, top + h * 0.5, h * 0.36, true);
  } else if (e.type === 'wall') {
    for (const l of e.blocked) { const q = proj(a, l, z), w = q.s * 0.92, h = q.s * 1.5; g.fillStyle = th.wall; rr(g, q.x - w / 2, q.y - h, w, h, w * 0.14); g.fill(); g.fillStyle = 'rgba(255,255,255,.22)'; rr(g, q.x - w / 2, q.y - h, w, h * 0.16, w * 0.14); g.fill(); eyes(g, q.x, q.y - h * 0.62, w * 0.2, true); g.strokeStyle = '#1a1035'; g.lineWidth = Math.max(2, w * 0.04); g.beginPath(); g.arc(q.x, q.y - h * 0.3, w * 0.16, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    const q = proj(a, e.free, z); g.strokeStyle = '#7dff6b'; g.lineWidth = Math.max(2, q.s * 0.09); g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 3; i++) { const yy = q.y - q.s * (0.12 + i * 0.2); g.globalAlpha *= 0.85; g.beginPath(); g.moveTo(q.x - q.s * 0.25, yy); g.lineTo(q.x, yy + q.s * 0.14); g.lineTo(q.x + q.s * 0.25, yy); g.stroke(); }
  } else if (e.type === 'gem' && !e.done) {
    const q = proj(a, e.lane, z), r = q.s * 0.2, y = q.y - q.s * 0.45 + Math.sin(S.clock * 5) * q.s * 0.05; g.fillStyle = '#ffe14d'; g.beginPath(); g.moveTo(q.x, y - r * 1.3); g.lineTo(q.x + r, y); g.lineTo(q.x, y + r * 1.3); g.lineTo(q.x - r, y); g.fill(); g.fillStyle = '#fff8c9'; g.beginPath(); g.moveTo(q.x, y - r * 1.3); g.lineTo(q.x + r, y); g.lineTo(q.x, y); g.fill();
  }
  g.restore();
}
function drawRunner(a, g, p) {
  const v = avatar(p), q = proj(a, v.lane, 0), s = q.s * 0.72, col = PCOL[p.index % 2], run = Math.sin(S.clock * (S.hold ? 0 : 16) + p.index * 2);
  const hop = Math.max(v.hop < 0.5 ? 4 * (v.hop / 0.5) * (1 - v.hop / 0.5) * s * 0.75 : 0, clamp(p.lift, 0, 1) * s * 0.6), duck = p.ducking ? 0.55 : 1, x = v.x = q.x + (v.hit ? Math.sin(S.clock * 40) * s * 0.05 : 0), gy = q.y, y = gy - hop;
  g.save(); g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x, gy + s * 0.04, s * 0.36 * (1 - hop / (s * 2)), s * 0.09, 0, 0, 7); g.fill();
  if (v.hit && Math.floor(S.clock * 14) % 2) g.globalAlpha = 0.45;
  g.lineCap = 'round'; g.strokeStyle = '#1a1035'; g.lineWidth = s * 0.14;
  for (const d of [-1, 1]) { g.beginPath(); g.moveTo(x + d * s * 0.12, y - s * 0.42 * duck); g.lineTo(x + d * s * 0.14, y - s * 0.08 - Math.max(0, d * run) * s * 0.16 - (hop > 2 ? s * 0.12 : 0)); g.stroke(); }
  g.fillStyle = col; rr(g, x - s * 0.26, y - s * 1.0 * duck, s * 0.52, s * 0.62 * duck, s * 0.2); g.fill(); g.fillStyle = 'rgba(255,255,255,.35)'; rr(g, x - s * 0.26, y - s * 1.0 * duck, s * 0.52, s * 0.16 * duck, s * 0.2); g.fill();
  g.strokeStyle = col; g.lineWidth = s * 0.12; const up = v.cheer > 0 || hop > s * 0.2;
  for (const d of [-1, 1]) { g.beginPath(); g.moveTo(x + d * s * 0.26, y - s * 0.88 * duck); g.lineTo(x + d * s * (up ? 0.5 : 0.4), y - s * (up ? 1.35 : 0.62 + d * run * 0.12) * duck); g.stroke(); }
  const hy = y - s * 1.2 * duck, hr = s * 0.24; g.fillStyle = '#ffd9b8'; g.beginPath(); g.arc(x, hy, hr, 0, 7); g.fill(); g.fillStyle = col;
  g.beginPath(); g.arc(x, hy - hr * 0.1, hr * 1.04, Math.PI * 0.95, Math.PI * 2.05); g.fill();                                        // cap seen from behind
  for (const d of [-1, 1]) { g.beginPath(); if (p.index % 2 === 0) { g.moveTo(x + d * hr * 0.9, hy - hr * 0.5); g.lineTo(x + d * hr * 0.75, hy - hr * 1.5); g.lineTo(x + d * hr * 0.25, hy - hr * 0.9); } else g.ellipse(x + d * hr * 0.5, hy - hr * 1.5, hr * 0.2, hr * 0.6, d * 0.2, 0, 7); g.fill(); }
  if (v.hit > 0.3) { g.fillStyle = '#ffe14d'; for (let i = 0; i < 3; i++) { const t = S.clock * 6 + i * 2.1; g.beginPath(); g.arc(x + Math.cos(t) * hr * 1.5, hy - hr * 1.3 + Math.sin(t) * hr * 0.4, hr * 0.16, 0, 7); g.fill(); } }
  g.restore();
}
function bigText(g, text, x, y, size, color, rot = 0) {
  g.save(); g.translate(x, y); g.rotate(rot); g.font = `600 ${Math.round(size)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = size * 0.22; g.strokeStyle = '#1a1035'; g.strokeText(text, 0, size * 0.06); g.lineWidth = size * 0.1; g.strokeStyle = '#ffffff'; g.strokeText(text, 0, 0); g.fillStyle = color; g.fillText(text, 0, 0); g.restore();
}
function drawMirror(a, g) {
  const v = a.video, R = a.H * 0.1, cx = R + 18, cy = a.H - R - 18; if (!a.players.length || !v || v.readyState < 2 || !v.videoWidth) return;
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); const sc = Math.max(2 * R / v.videoWidth, 2 * R / v.videoHeight) * 1.0, w = v.videoWidth * sc, h = v.videoHeight * sc;
  g.translate(cx, cy); g.scale(-1, 1); try { g.drawImage(v, -w / 2, -h / 2, w, h); } catch (e) {} g.restore();
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
}
function draw(a, g) {
  const { W, H } = a, th = THEMES[S.level], frozen = S.hold && S.hold.type === 'freeze';
  drawWorld(a, g, th);
  if (S.sprint > 0 || S.level === 4) { g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 3; for (let i = 0; i < 22; i++) { const t = i * 0.29 + 0.2, k = (S.clock * 2.4 + i * 0.37) % 1, r0 = H * (0.25 + k * 0.5), r1 = r0 + H * 0.12; g.globalAlpha = 0.5 * (1 - k); g.beginPath(); g.moveTo(W / 2 + Math.cos(t * 3.7) * r0 * 1.6, H * HOR + Math.sin(t * 3.7) * r0); g.lineTo(W / 2 + Math.cos(t * 3.7) * r1 * 1.6, H * HOR + Math.sin(t * 3.7) * r1); g.stroke(); } g.globalAlpha = 1; }
  const vis = S.ev.filter(e => e.type !== 'freeze' && e.type !== 'sprint' && e.at - S.wt < e.T && e.at - S.wt > -0.2 * e.T);
  for (let i = vis.length - 1; i >= 0; i--) if (vis[i].at >= S.wt) drawObstacle(a, g, vis[i], th);
  for (const p of a.players) drawRunner(a, g, p);
  for (const e of vis) if (e.at < S.wt) drawObstacle(a, g, e, th);
  if (frozen) { g.fillStyle = 'rgba(120,220,255,.22)'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 10; g.strokeRect(14, 70, W - 28, H - 84); const k = S.hold.left / S.hold.len; g.fillStyle = '#fff'; rr(g, W * 0.3, H * 0.34, W * 0.4 * k, 14, 7); g.fill(); }
  if (S.sprint > 0) { g.fillStyle = 'rgba(26,16,53,.7)'; rr(g, W * 0.3, H * 0.33, W * 0.4, 26, 13); g.fill(); g.fillStyle = '#ffe14d'; rr(g, W * 0.3 + 4, H * 0.33 + 4, (W * 0.4 - 8) * clamp(S.turbo, 0.03, 1), 18, 9); g.fill(); }
  const m = Math.min(W, H);
  if (S.call) { const c = S.call, k = ease.back(c.t / 0.22), out = clamp((1.25 - c.t) / 0.2, 0, 1); g.globalAlpha = out; bigText(g, c.text, W / 2, H * 0.2, Math.min(m * 0.2, W / (c.text.length * 0.62)) * c.big * (0.5 + 0.5 * k), c.color, Math.sin(S.clock * 9) * 0.02); g.globalAlpha = 1; }
  if (S.praise && S.praise.t > 0) { g.globalAlpha = clamp((0.7 - S.praise.t) / 0.25, 0, 1); bigText(g, S.praise.text, W * 0.78, H * 0.36 - S.praise.t * 30, m * 0.07, '#ffffff', -0.1); g.globalAlpha = 1; }
  if (S.hold && S.hold.type === 'break') bigText(g, S.level === 4 ? 'Double points!' : THEMES[S.level].name, W / 2, H * 0.36, m * 0.075, '#ffe14d');
  if (mult() > 1) bigText(g, 'x' + mult(), W - m * 0.11, H * 0.86, m * 0.11 * (1 + 0.06 * Math.sin(S.clock * 10)), '#ffe14d', 0.08);
  const prog = clamp(S.wt / TOTAL, 0, 1); g.fillStyle = 'rgba(26,16,53,.6)'; rr(g, W * 0.3, H - 22, W * 0.4, 10, 5); g.fill(); g.fillStyle = th.line; rr(g, W * 0.3, H - 22, W * 0.4 * Math.max(prog, 0.02), 10, 5); g.fill();
  drawMirror(a, g);
  if (a.mode === 'camera' && !a.players.length) bigText(g, 'Step back so I can see you', W / 2, H * 0.55, m * 0.05, '#ffffff');
}

runGame({
  id: 'turbo-dodge', title: 'Turbo Dodge', numPoses: 2, minPlayers: 1, mouse: false, music: 'zoom',
  how: 'Run down the track and do what the voice shouts: jump, duck, left, right, freeze and run. Four levels and a final dash.',
  note: 'Stand about two big steps back with room to step sideways, and clear the floor. Turn the sound up: a voice calls the moves.',
  start(a) {
    S = { ev: buildCourse(), wt: 0, clock: 0, phase: 0, level: 0, score: 0, combo: 0, bestCombo: 0, dodged: 0, total: 0, gems: 0, av: [], call: null, praise: null, hold: null, sprint: 0, sprintGain: 0, turbo: 0, done: false, doneT: 0 };
    if (/[?&]sim/.test(location.search)) window.__td = S;
    a.hud({ Score: 0, Combo: 'x1', Level: '1/4' }); try { speechSynthesis.getVoices(); } catch (e) {}
  },
  update, draw,
});

import { runGame, J, rand, lerp, clamp } from '../../shared/engine.js';

// ---------- pose maths (pure, no engine state) ----------
// Angles are in degrees in mirrored screen space: 0 = screen right, 90 = up, 180 = screen left, 270 = down.
// "l" is the arm on the LEFT of the screen (the player's own left, because the picture is mirrored),
// so the statue is a mirror: its screen-left arm is copied by the player's screen-left arm.
export const POSES = [
  { name: 'Sky',     lUpper: 95,  lFore: 90,  rUpper: 85,  rFore: 90 },   // both arms straight up
  { name: 'Tee',     lUpper: 180, lFore: 180, rUpper: 0,   rFore: 0 },    // arms out to the sides
  { name: 'Cactus',  lUpper: 180, lFore: 90,  rUpper: 0,   rFore: 90 },   // goalpost
  { name: 'Signal',  lUpper: 95,  lFore: 90,  rUpper: 0,   rFore: 0 },    // screen-left arm up, other out
  { name: 'Langis',  lUpper: 180, lFore: 180, rUpper: 85,  rFore: 90 },   // mirror of Signal
  { name: 'Crown',   lUpper: 135, lFore: 30,  rUpper: 45,  rFore: 150 },  // hands on head
  { name: 'Vee',     lUpper: 130, lFore: 130, rUpper: 50,  rFore: 50 },   // arms in a V
  { name: 'Tent',    lUpper: 225, lFore: 225, rUpper: 315, rFore: 315 },  // arms down and out, an A shape
  { name: 'Strong',  lUpper: 185, lFore: 50,  rUpper: 355, rFore: 130 },  // flex
];
export const SEGS = [['lUpper', J.L_SHOULDER, J.L_ELBOW], ['lFore', J.L_ELBOW, J.L_WRIST], ['rUpper', J.R_SHOULDER, J.R_ELBOW], ['rFore', J.R_ELBOW, J.R_WRIST]];
export const TOLERANCE = 30, MIN_VIS = 0.4;
const UPPER_LEN = 0.75, FORE_LEN = 0.7;   // statue arm lengths in shoulder widths

export const segAngle = (a, b) => Math.atan2(-(b.y - a.y), b.x - a.x) * 180 / Math.PI;
export const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
// Returns { segs: [lUpper, lFore, rUpper, rFore] booleans, all }.
export function matchPose(joints, pose, tol = TOLERANCE) {
  const segs = SEGS.map(([key, i, j]) => {
    const a = joints[i], b = joints[j];
    if (!a || !b || a.v < MIN_VIS || b.v < MIN_VIS) return false;
    return angDiff(segAngle(a, b), pose[key]) <= tol;
  });
  return { segs, all: segs.every(Boolean) };
}
// Builds joints for a pose around a shoulder centre. Used to draw the statue (and by the tests).
export function poseJoints(pose, cx, cy, sw) {
  const P = Array.from({ length: 33 }, () => ({ x: cx, y: cy, v: 0 }));
  const put = (i, x, y) => { P[i] = { x, y, v: 1 }; return P[i]; };
  const step = (from, deg, len) => ({ x: from.x + Math.cos(deg * Math.PI / 180) * len * sw, y: from.y - Math.sin(deg * Math.PI / 180) * len * sw });
  put(J.NOSE, cx, cy - sw * 0.78);
  const ls = put(J.L_SHOULDER, cx - sw / 2, cy), rs = put(J.R_SHOULDER, cx + sw / 2, cy);
  let e = step(ls, pose.lUpper, UPPER_LEN), w = step(e, pose.lFore, FORE_LEN); put(J.L_ELBOW, e.x, e.y); put(J.L_WRIST, w.x, w.y);
  e = step(rs, pose.rUpper, UPPER_LEN); w = step(e, pose.rFore, FORE_LEN); put(J.R_ELBOW, e.x, e.y); put(J.R_WRIST, w.x, w.y);
  return P;
}

// ---------- game ----------
const ROUNDS = 8, HOLD = 0.8, FAST = 2, RESULT_TIME = 1.3;
const FONT = "'Lilita One',Nunito,sans-serif", INK = '#f4f7f2', LIME = '#c6ff3d', CORAL = '#ff6b5a';
const MOVERS = [J.NOSE, J.L_ELBOW, J.R_ELBOW, J.L_WRIST, J.R_WRIST];
let S, M = null;   // game state, music state

const hud = a => a.hud({ Round: `${Math.min(S.round, ROUNDS)}/${ROUNDS}`, Score: S.score, Best: Math.max(a.best, S.score) });
const poseTime = () => lerp(4, 3, (S.round - 1) / (ROUNDS - 1));

// Music: a pentatonic loop scheduled a little ahead of the audio clock. Silent when there is no AudioContext.
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const MELODY = [0, 2, 3, 2, 4, 3, 2, -1, 0, 2, 3, 4, 5, 4, 3, -1, 4, 3, 2, 0, 2, 3, 2, -1, 0, 2, 4, 3, 2, 1, 0, -1];
const BASS = [130.81, 110, 146.83, 98], STEP = 0.19;
function tone(ac, out, f, t, dur, type, vol) {
  const o = ac.createOscillator(), v = ac.createGain();
  o.type = type; o.frequency.value = f;
  v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(vol, t + 0.012); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(v).connect(out); o.start(t); o.stop(t + dur + 0.02);
}
function musicStart(a) {
  musicStop(a); const ac = a.audio; if (!ac) return;
  try { const out = ac.createGain(); out.gain.value = 0.55; out.connect(ac.destination); M = { out, next: ac.currentTime + 0.05, step: 0 }; } catch (e) { M = null; }
}
function musicTick(a) {
  const ac = a.audio; if (!M || !ac) return;
  try {
    if (M.next < ac.currentTime) M.next = ac.currentTime + 0.03;   // resumed after a pause
    while (M.next < ac.currentTime + 0.15) {
      const i = M.step % MELODY.length, n = MELODY[i];
      if (n >= 0) tone(ac, M.out, SCALE[n], M.next, STEP * 1.6, 'triangle', 0.16);
      if (i % 4 === 0) tone(ac, M.out, BASS[(i / 4) % BASS.length], M.next, STEP * 3.2, 'sine', 0.3);
      if (i % 2 === 1) tone(ac, M.out, 1760, M.next, 0.04, 'square', 0.02);
      M.next += STEP; M.step++;
    }
  } catch (e) { M = null; }
}
function musicStop(a) {
  if (!M) return; const out = M.out; M = null;
  try { out.gain.setTargetAtTime(0, a.audio.currentTime, 0.015); setTimeout(() => { try { out.disconnect(); } catch (e) {} }, 400); } catch (e) {}
}

function sparkle(x, y, col, n = 22) { for (let i = 0; i < n; i++) { const t = rand(0, Math.PI * 2), s = rand(120, 460); S.fx.push({ x, y, vx: Math.cos(t) * s, vy: Math.sin(t) * s, life: rand(0.4, 0.9), col }); } }

function startDance(a) {
  S.phase = 'dance'; S.t = 0; S.dur = rand(5, 8); S.meter = 0; S.danced = false; S.speed = 0; S.prev = {};
  let i; do { i = Math.floor(Math.random() * POSES.length); } while (i === S.poseIdx);   // never the same pose twice in a row
  S.poseIdx = i; S.pose = POSES[i]; S.segs = [false, false, false, false]; S.hold = 0; S.won = false;
  musicStart(a); hud(a);
}
// Mean speed of wrists, elbows and nose in shoulder widths per second.
function motion(p, dt) {
  let sum = 0, n = 0;
  for (const i of MOVERS) {
    const c = p.joints[i], q = S.prev[i];
    if (c.v >= MIN_VIS && q) { sum += Math.min(6, Math.hypot(c.x - q.x, c.y - q.y) / Math.max(dt, 1e-3) / p.sw); n++; }
    S.prev[i] = c.v >= MIN_VIS ? { x: c.x, y: c.y } : null;
  }
  return n ? sum / n : 0;
}

function update(a, dt) {
  for (const p of S.fx) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; p.life -= dt; } S.fx = S.fx.filter(p => p.life > 0);
  const pl = a.players[0]; S.t += dt;
  if (S.phase === 'ready') startDance(a);
  if (S.phase === 'dance') {
    musicTick(a);
    if (pl) {
      S.speed = lerp(S.speed, motion(pl, dt), Math.min(1, dt * 6));
      if (!S.danced) {
        S.meter = Math.min(1, S.meter + dt * clamp((S.speed - 0.3) / 0.9, 0, 1) / 3);
        if (S.meter >= 1) { S.danced = true; S.score++; a.sfx.pop(); sparkle(a.W / 2, a.H * 0.88, LIME, 14); hud(a); }
      }
    }
    if (S.t >= S.dur) {
      musicStop(a); a.sfx.beep(1200, 180, 0.4, 'triangle', 0.22); setTimeout(() => a.sfx.beep(330, 330, 0.25, 'square', 0.08), 120);
      S.phase = 'pose'; S.t = 0; S.dur = poseTime(); S.hold = 0;
    }
  } else if (S.phase === 'pose') {
    const m = pl ? matchPose(pl.joints, S.pose) : { segs: [false, false, false, false], all: false };
    S.segs = m.segs;
    S.hold = m.all ? S.hold + dt : Math.max(0, S.hold - dt * 1.5);   // a brief wobble does not wipe the bar
    const won = S.hold >= HOLD;
    if (won || S.t >= S.dur) {
      const fast = won && S.t < FAST, pts = won ? (fast ? 3 : 2) : 0;
      S.score += pts; S.won = won; S.hold = won ? HOLD : S.hold;
      S.result = { txt: won ? (fast ? `Super fast! +${pts}` : `Statue! +${pts}`) : 'Too wobbly!', col: won ? LIME : CORAL };
      if (won) { a.sfx.good(); const s = statueBox(a); sparkle(s.x, s.y, LIME, 30); } else a.sfx.bad();
      S.phase = 'result'; S.t = 0; hud(a);
    }
  } else if (S.phase === 'result' && S.t >= RESULT_TIME) {
    if (S.round >= ROUNDS) { S.phase = 'done'; a.end(S.score, `You made ${S.score} point${S.score === 1 ? '' : 's'} in the statue garden.`); }
    else { S.round++; startDance(a); }
  }
}

// ---------- drawing ----------
function text(g, s, x, y, size, col) {
  g.save(); g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = Math.max(4, size * 0.14); g.strokeStyle = 'rgba(0,0,0,.55)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); g.restore();
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function bar(g, a, frac, col, label) {
  const w = Math.min(a.W * 0.5, 620), h = Math.max(26, a.H * 0.05), x = (a.W - w) / 2, y = a.H * 0.86;
  g.save(); rr(g, x, y, w, h, h / 2); g.fillStyle = 'rgba(9,20,15,.8)'; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(244,247,242,.6)'; g.stroke();
  const f = clamp(frac, 0, 1); if (f > 0.02) { rr(g, x + 4, y + 4, Math.max(h - 8, (w - 8) * f), h - 8, (h - 8) / 2); g.fillStyle = col; g.fill(); }
  g.restore(); text(g, label, a.W / 2, y - h * 0.75, Math.max(20, a.H * 0.042), INK);
}
// Where the statue stands: centre-left, sized from the window so it is the same on any laptop.
function statueBox(a) { const sw = Math.min(a.W * 0.085, a.H * 0.14); return { x: Math.max(a.W * 0.22, a.W * 0.06 + sw * 2.2), y: a.H * 0.5, sw }; }
function drawPlinth(g, a) {
  const { x, y, sw } = statueBox(a), top = y + sw * 1.35, w = sw * 2.1, h = sw * 0.75;
  g.save(); g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x, top + h + sw * 0.12, w * 0.7, sw * 0.14, 0, 0, 7); g.fill();
  g.fillStyle = '#6f7a73'; rr(g, x - w / 2, top + sw * 0.16, w, h, sw * 0.08); g.fill();
  g.fillStyle = '#8c968f'; rr(g, x - w * 0.56, top, w * 1.12, sw * 0.24, sw * 0.08); g.fill();
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x - w / 2, top + sw * 0.24, w, sw * 0.07); g.restore();
}
function drawStatue(g, a, pose, glow) {
  const { x, y, sw } = statueBox(a), P = poseJoints(pose, x, y, sw), nose = P[J.NOSE];
  const body = (dark, grow) => {
    g.strokeStyle = g.fillStyle = dark; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = grow * 2 || 0.01;
    g.beginPath(); g.moveTo(x - sw * 0.6, y - sw * 0.12); g.lineTo(x + sw * 0.6, y - sw * 0.12); g.lineTo(x + sw * 0.42, y + sw * 1.4); g.lineTo(x - sw * 0.42, y + sw * 1.4); g.closePath(); g.fill(); g.stroke();
    g.lineWidth = sw * 0.3 + grow;
    for (const [, i, j] of SEGS) { g.beginPath(); g.moveTo(P[i].x, P[i].y); g.lineTo(P[j].x, P[j].y); g.stroke(); }
    g.beginPath(); g.arc(nose.x, nose.y, sw * 0.42 + grow / 2, 0, 7); g.fill();
    for (const i of [J.L_WRIST, J.R_WRIST]) { g.beginPath(); g.arc(P[i].x, P[i].y, sw * 0.21 + grow / 2, 0, 7); g.fill(); }
  };
  g.save();
  if (glow) { g.shadowColor = LIME; g.shadowBlur = sw * 0.6; }
  body(glow ? '#5d7a1c' : '#4d5751', sw * 0.1); g.shadowBlur = 0;
  body(glow ? '#d9f59a' : '#aab3ac', 0);
  g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.arc(nose.x - sw * 0.12, nose.y - sw * 0.12, sw * 0.2, 0, 7); g.fill();
  g.fillStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.moveTo(x, y - sw * 0.12); g.lineTo(x + sw * 0.6, y - sw * 0.12); g.lineTo(x + sw * 0.42, y + sw * 1.4); g.lineTo(x, y + sw * 1.4); g.closePath(); g.fill();
  g.restore();
}
function drawArms(g, p, segs) {
  const P = p.joints; g.save(); g.lineCap = 'round';
  SEGS.forEach(([, i, j], k) => {
    if (P[i].v < MIN_VIS || P[j].v < MIN_VIS) return;
    g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = Math.max(10, p.sw * 0.2); g.beginPath(); g.moveTo(P[i].x, P[i].y); g.lineTo(P[j].x, P[j].y); g.stroke();
    g.strokeStyle = segs[k] ? LIME : CORAL; g.lineWidth = Math.max(7, p.sw * 0.14); g.beginPath(); g.moveTo(P[i].x, P[i].y); g.lineTo(P[j].x, P[j].y); g.stroke();
  });
  g.restore();
}

function draw(a, g) {
  const { W, H } = a, u = Math.min(W, H), now = performance.now();
  if (!a.drawCamera(0.45)) { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0b1a14'); gr.addColorStop(1, '#14402c'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  const posing = S.phase === 'pose' || S.phase === 'result';
  for (const p of a.players) { a.drawSkeleton(p, 'rgba(244,247,242,.55)'); if (posing) drawArms(g, p, S.phase === 'result' && S.won ? [true, true, true, true] : S.segs); }
  drawPlinth(g, a);
  if (posing) drawStatue(g, a, S.pose, S.phase === 'result' && S.won);
  else if (S.phase !== 'done') { const s = statueBox(a); text(g, '?', s.x, s.y + s.sw * 0.5 + Math.sin(now / 300) * s.sw * 0.08, s.sw * 1.6, 'rgba(170,179,172,.75)'); }

  if (S.phase === 'dance' || S.phase === 'ready') {
    const bounce = 1 + Math.sin(now / 190 * Math.PI) * 0.06;
    text(g, 'Dance!', W / 2, H * 0.2, u * 0.15 * bounce, LIME);
    bar(g, a, S.meter, S.danced ? LIME : INK, S.danced ? 'Great dancing! +1' : 'Wiggle to fill');
  } else if (S.phase === 'pose') {
    if (S.t < 1.6) text(g, 'Freeze like the statue!', W / 2, H * 0.17, Math.min(u * 0.1, W * 0.06), INK);
    bar(g, a, S.hold / HOLD, LIME, 'Hold it!');
    const w = Math.min(W * 0.5, 620), left = clamp(1 - S.t / S.dur, 0, 1);   // thin time strip under the match bar
    g.fillStyle = left < 0.3 ? CORAL : 'rgba(244,247,242,.8)'; g.fillRect((W - w) / 2 + 12, H * 0.86 + Math.max(26, H * 0.05) + 8, (w - 24) * left, 6);
  } else if (S.phase === 'result' && S.result) {
    const k = Math.min(1, S.t * 5); text(g, S.result.txt, W / 2, H * 0.2, u * 0.13 * (0.7 + 0.3 * k), S.result.col);
  }
  for (const p of S.fx) { g.globalAlpha = clamp(p.life * 1.4, 0, 1); g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, 5, 0, 7); g.fill(); } g.globalAlpha = 1;
}

runGame({
  id: 'statue-garden', title: 'Statue Garden',
  how: 'Dance while the music plays. When it stops, a stone statue appears. Copy its arms like a mirror and freeze!',
  note: 'This game needs your body, so there is no mouse mode. Sit or stand about an arm and a half from the laptop so the camera sees your head, shoulders, elbows and hands, even with arms stretched out. Video never leaves this computer.',
  minPlayers: 1, numPoses: 1, mouse: false,
  start(a) {
    musicStop(a);
    S = { round: 1, score: 0, phase: 'ready', t: 0, dur: 0, poseIdx: -1, pose: POSES[0], meter: 0, danced: false, speed: 0, prev: {}, hold: 0, segs: [false, false, false, false], won: false, result: null, fx: [] };
    hud(a);
  },
  update, draw,
});

import { runGame, J, PAL, PLAYER_COLORS, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

// ---------- pose maths (pure, no engine state) ----------
// Angles are in degrees in mirrored screen space: 0 = screen right, 90 = up, 180 = screen left, 270 = down.
// "l" is the arm on the LEFT of the screen (the player's own left, because the picture is mirrored),
// so the statue is a mirror: its screen-left arm is copied by the player's screen-left arm.
// No pose puts the hands near the head, where hand tracking breaks most often.
export const POSES = [
  { name: 'Sky',     lUpper: 95,  lFore: 90,  rUpper: 85,  rFore: 90 },   // both arms straight up
  { name: 'Tee',     lUpper: 180, lFore: 180, rUpper: 0,   rFore: 0 },    // arms out to the sides
  { name: 'Cactus',  lUpper: 180, lFore: 90,  rUpper: 0,   rFore: 90 },   // goalpost
  { name: 'Vee',     lUpper: 130, lFore: 130, rUpper: 50,  rFore: 50 },   // arms in a V
  { name: 'Tent',    lUpper: 225, lFore: 225, rUpper: 315, rFore: 315 },  // arms down and out, an A shape
  { name: 'Signal',  lUpper: 95,  lFore: 90,  rUpper: 0,   rFore: 0 },    // screen-left arm up, other out
  { name: 'Langis',  lUpper: 180, lFore: 180, rUpper: 85,  rFore: 90 },   // mirror of Signal
  { name: 'Strong',  lUpper: 185, lFore: 50,  rUpper: 355, rFore: 130 },  // flex
];
export const SEGS = [['lUpper', J.L_SHOULDER, J.L_ELBOW], ['lFore', J.L_ELBOW, J.L_WRIST], ['rUpper', J.R_SHOULDER, J.R_ELBOW], ['rFore', J.R_ELBOW, J.R_WRIST]];
export const TOLERANCE = 35, MIN_VIS = 0.4;   // 35 degrees: forgiving enough for small children, still tells every pose apart
const UPPER_LEN = 0.75, FORE_LEN = 0.7;       // statue arm lengths in shoulder widths
const RAD = Math.PI / 180;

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
// Builds joints for a pose around a shoulder centre (used by the tests and for synthetic players).
export function poseJoints(pose, cx, cy, sw) {
  const P = Array.from({ length: 33 }, () => ({ x: cx, y: cy, v: 0 }));
  const put = (i, x, y) => { P[i] = { x, y, v: 1 }; return P[i]; };
  const step = (from, deg, len) => ({ x: from.x + Math.cos(deg * RAD) * len * sw, y: from.y - Math.sin(deg * RAD) * len * sw });
  put(J.NOSE, cx, cy - sw * 0.78);
  const ls = put(J.L_SHOULDER, cx - sw / 2, cy), rs = put(J.R_SHOULDER, cx + sw / 2, cy);
  let e = step(ls, pose.lUpper, UPPER_LEN), w = step(e, pose.lFore, FORE_LEN); put(J.L_ELBOW, e.x, e.y); put(J.L_WRIST, w.x, w.y);
  e = step(rs, pose.rUpper, UPPER_LEN); w = step(e, pose.rFore, FORE_LEN); put(J.R_ELBOW, e.x, e.y); put(J.R_WRIST, w.x, w.y);
  return P;
}

// ---------- game ----------
const ROUNDS = 6, POSE_TIME = 6, HOLD = 0.9, DRAIN = 0.25, GRACE = 0.2, RESULT_TIME = 1.9, CLOSING_TIME = 2.4, FLIES = 20;
const EASY = 5;                                   // the first EASY poses are symmetric; the opening rounds use only those
const REST = [250, 262, 290, 278];                // dozing statue: arms hanging down
const KEYS = ['lUpper', 'lFore', 'rUpper', 'rFore'];
const MOVERS = [J.NOSE, J.L_ELBOW, J.R_ELBOW, J.L_WRIST, J.R_WRIST];
const mix = (a, b, t) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const STONE = PLAYER_COLORS.map(c => ({ body: mix(PAL.stone, c, 0.42), edge: mix(PAL.night, c, 0.28), glow: c }));
const HAPPY = { body: mix(PAL.stone, PAL.leaf, 0.6), edge: mix(PAL.night, PAL.leaf, 0.35), glow: PAL.leaf };
const PLINTH = [mix(PAL.stone, PAL.night, 0.38), mix(PAL.stone, PAL.night, 0.18), mix(PAL.stone, PAL.night, 0.55)];
const FACE = mix(PAL.night, PAL.stone, 0.12);
const HILL_BACK = mix(PAL.night, PAL.leaf, 0.22), HILL_FRONT = mix(PAL.night, PAL.leaf, 0.34), BUSH = mix(PAL.night, PAL.leaf, 0.46);
let S = null, M = null;   // game state, music state

const hud = a => a.hud({ Round: `${Math.min(S.round, ROUNDS)}/${ROUNDS}` });

// ---------- music: the engine's lively "hop" tune plays for dancing and stops as the cue to freeze ----------
function musicStart(a) { M = true; a.music?.start('hop'); }
function musicTick() {}
// Fades the tune out and, when asked, resolves with a soft falling two-note phrase (E down to C).
function musicStop(a, resolve) {
  if (!M) return; M = null; a.music?.stop(0.5);
  if (resolve) { a.sfx.tone(7, 0.7, 0.07, 0.05); a.sfx.tone(5, 1.1, 0.07, 0.45); }
}

// ---------- layout (from the window only, so it is the same on any laptop) ----------
const groundY = a => a.H * 0.8;
// Statue box for a slot. `duet` runs 0..1 so a second statue can slide in between rounds.
function statueBox(a, slot, duet = S ? S.duet : 0) {
  const swSolo = Math.min(a.W * 0.072, a.H * 0.125), swDuet = Math.min(a.W * 0.06, a.H * 0.115);
  const sw = lerp(swSolo, swDuet, duet), xs = Math.max(a.W * 0.2, a.W * 0.06 + swSolo * 2.3), xd = Math.max(a.W * 0.18, a.W * 0.06 + swDuet * 2.3);
  const x = slot === 0 ? lerp(xs, xd, duet) : a.W - xd;
  return { x, y: groundY(a) - sw * 2.25, sw };
}
function lanternPos(a, i) {
  const u = (i - (ROUNDS - 1) / 2) / (ROUNDS / 2), r = Math.min(a.W, a.H) * 0.026;
  return { x: a.W / 2 + u * a.W * 0.2, y: 64 + a.H * 0.03 + a.H * 0.035 * (1 - u * u * 0.76) + r * 1.5, r };
}
// Which statue a player copies. Left player takes the left statue; a lone player in a duet round takes the nearer one.
const slotOf = (a, p) => S.n < 2 ? 0 : a.players.length >= 2 ? Math.min(p.index, 1) : (p.cx < a.W / 2 ? 0 : 1);

// ---------- round flow ----------
function pickPoses() {
  const pool = S.round <= 2 ? EASY : POSES.length;
  let i; do { i = Math.floor(Math.random() * pool); } while (i === S.last[0]);   // never the same pose twice in a row
  let j = i;
  if (S.n === 2 && S.round >= 3) do { j = Math.floor(Math.random() * pool); } while (j === i);   // the middle idea: two different statues
  S.last = [i, j]; S.poses = [POSES[i], POSES[j]];
}
function startDance(a) {
  S.phase = 'dance'; S.t = 0; S.dur = rand(4, 6); S.won = false; S.hold = 0; S.ok = [false, false];
  for (const pr of S.prev) for (const q of pr) q.ok = false;
  musicStart(a); hud(a);
}
// Mean speed of wrists, elbows and nose in shoulder widths per second.
function motion(p, dt) {
  const pr = S.prev[Math.min(p.index, 1)]; let sum = 0, n = 0;
  for (let k = 0; k < MOVERS.length; k++) {
    const c = p.joints[MOVERS[k]], q = pr[k], vis = c.v >= MIN_VIS;
    if (vis && q.ok) { sum += Math.min(6, Math.hypot(c.x - q.x, c.y - q.y) / Math.max(dt, 1e-3) / p.sw); n++; }
    q.x = c.x; q.y = c.y; q.ok = vis;
  }
  return n ? sum / n : 0;
}

function update(a, dt) {
  S.t += dt;
  if (S.phase === 'ready') startDance(a);
  if (S.phase === 'dance') {
    musicTick(a);
    // Moving builds a little energy that calls the fireflies over. No score: it is only for fun.
    for (let i = 0; i < 2; i++) {
      const p = a.players[i], move = p ? clamp((motion(p, dt) - 0.25) / 0.8, 0, 1) : 0;
      S.energy[i] = clamp(S.energy[i] + (move > 0.05 ? move * 0.7 : -0.15) * dt, 0, 1);
    }
    if (S.t >= S.dur) {
      musicStop(a, true);
      S.n = a.players.length >= 2 ? 2 : 1; pickPoses();   // players may come and go: the statue count is decided here
      S.phase = 'pose'; S.t = 0; S.dur = POSE_TIME; S.hold = 0; S.ok = [false, false]; S.okT = [-9, -9]; S.cue = -9;
    }
  } else if (S.phase === 'pose') {
    S.energy[0] = Math.max(0, S.energy[0] - dt * 0.5); S.energy[1] = Math.max(0, S.energy[1] - dt * 0.5);
    const was0 = S.ok[0], was1 = S.ok[1];
    for (const p of a.players) { const s = slotOf(a, p); if (matchPose(p.joints, S.poses[s]).all) S.okT[s] = S.t; }
    // A short grace period forgives a tracking flicker without letting one player stand in for two.
    S.ok[0] = S.t - S.okT[0] <= GRACE; S.ok[1] = S.n === 2 && S.t - S.okT[1] <= GRACE;
    for (let s = 0; s < S.n; s++) if (S.ok[s] && !(s ? was1 : was0) && S.t - S.cue > 1) {   // gentle "that is it" cue
      S.cue = S.t; const b = statueBox(a, s); a.fx.ring(b.x, b.y, STONE[s].glow, b.sw * 1.6); a.sfx.tone(4 + s, 0.25, 0.05);
    }
    const all = S.ok[0] && (S.n === 1 || S.ok[1]);
    S.hold = all ? S.hold + dt : Math.max(0, S.hold - dt * DRAIN);   // a wobble drains the bar slowly, it never wipes it
    const won = S.hold >= HOLD;
    if (won || S.t >= S.dur) {
      S.won = won; S.phase = 'result'; S.t = 0;
      if (won) {
        const L = lanternPos(a, S.matched); S.litAt[S.matched] = a.time; S.matched++; S.hold = HOLD;
        a.fx.ring(L.x, L.y, PAL.butter, L.r * 2.4); a.fx.burst(L.x, L.y, PAL.butter, 8, 4);
        for (let s = 0; s < S.n; s++) { const b = statueBox(a, s); a.fx.burst(b.x, b.y - b.sw * 0.4, PAL.leaf, 7, 5); }
        a.sfx.tone(2 + S.matched, 0.4, 0.09); a.sfx.tone(4 + S.matched, 0.7, 0.09, 0.14);   // climbs as the lanterns fill
      } else a.sfx.tone(2, 0.7, 0.06);   // time ran out: one soft note and on we go
    }
  } else if (S.phase === 'result' && S.t >= RESULT_TIME) {
    if (S.round >= ROUNDS) { S.phase = 'closing'; S.t = 0; S.energy[0] = S.energy[1] = 1; }
    else { S.round++; startDance(a); }
  } else if (S.phase === 'closing' && S.t >= CLOSING_TIME) {
    S.phase = 'done'; const n = S.matched;
    a.end(n, n ? `You lit ${n} of ${ROUNDS} lanterns in the statue garden.` : 'You danced all the way through the statue garden.', n >= 5 ? 3 : n >= 3 ? 2 : 1);
  }
}

// ---------- visual-only animation, stepped from draw so it also runs during the countdown ----------
function animate(a, dt) {
  const t = a.time / 1000, posing = S.phase === 'pose' || S.phase === 'result' || S.phase === 'closing' || S.phase === 'done';
  if (!posing) S.duetTo = a.players.length >= 2 ? 1 : a.players.length === 1 ? 0 : S.duetTo; else S.duetTo = S.n === 2 ? 1 : 0;
  S.duet = clamp(S.duet + Math.sign(S.duetTo - S.duet) * dt * 1.4, 0, 1);
  const k = Math.min(1, dt * 5);
  for (let s = 0; s < 2; s++) for (let i = 0; i < 4; i++) {
    const to = posing ? S.poses[s][KEYS[i]] : REST[i];
    S.ang[s][i] += (((to - S.ang[s][i]) % 360 + 540) % 360 - 180) * k;
  }
  const n = a.players.length;
  for (const f of S.flies) {
    const p = n ? a.players[f.i % n] : null, want = p && (S.phase === 'dance' || S.phase === 'closing') ? S.energy[Math.min(p.index, 1)] : 0;
    f.k += (want - f.k) * Math.min(1, dt * 1.2);
    let tx = f.hx * a.W + Math.sin(t * 0.4 + f.ph) * 26, ty = f.hy * a.H + Math.cos(t * 0.33 + f.ph * 1.7) * 18;
    if (p && f.k > 0.01) {
      const ang = f.ph + t * 0.45 * f.dir, R = (1.25 + f.rr * 0.9) * p.sw, e = ease.inOut(f.k);
      tx = lerp(tx, clamp(p.cx + Math.cos(ang) * R, a.W * 0.06, a.W * 0.94), e); ty = lerp(ty, clamp(p.cy - p.sw * 0.25 + Math.sin(ang) * R * 0.75, 80, a.H * 0.9), e);
    }
    if (f.x === null) { f.x = tx; f.y = ty; }
    f.x += (tx - f.x) * Math.min(1, dt * 1.2); f.y += (ty - f.y) * Math.min(1, dt * 1.2);   // unhurried: they drift over, they never dart
  }
}

// ---------- drawing ----------
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function text(g, s, x, y, size, col = PAL.ink, alpha = 1) {
  g.save(); g.globalAlpha = alpha; g.font = `600 ${Math.round(size)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = Math.max(4, size * 0.16); g.strokeStyle = 'rgba(16,24,34,.6)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); g.restore();
}
function paintSky(g, W, H) { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, PAL.night); gr.addColorStop(0.75, PAL.dusk); gr.addColorStop(1, mix(PAL.dusk, PAL.lilac, 0.25)); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
// Dusk garden painted once. It frames the picture (sky tint above, hills and hedges below) and leaves the middle clear for the camera.
function paintGarden(g, W, H) {
  const gy = H * 0.8, u = Math.min(W, H);
  let gr = g.createLinearGradient(0, 0, 0, H * 0.45); gr.addColorStop(0, 'rgba(22,34,47,.75)'); gr.addColorStop(1, 'rgba(22,34,47,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.45);
  g.fillStyle = PAL.ink;
  for (let i = 0; i < 16; i++) { const x = ((i * 0.618 + 0.11) % 1) * W, y = 70 + ((i * 0.377 + 0.2) % 1) * H * 0.2; g.globalAlpha = 0.25 + (i % 4) * 0.1; g.beginPath(); g.arc(x, y, 1.2 + (i % 3) * 0.6, 0, 7); g.fill(); }
  g.globalAlpha = 0.85; g.fillStyle = PAL.butter; g.beginPath(); g.arc(W * 0.9, 64 + H * 0.1, u * 0.035, 0, 7); g.fill();
  g.globalAlpha = 0.72; g.fillStyle = HILL_BACK; g.beginPath(); g.moveTo(0, gy - H * 0.03);
  g.bezierCurveTo(W * 0.2, gy - H * 0.1, W * 0.38, gy - H * 0.005, W * 0.55, gy - H * 0.03); g.bezierCurveTo(W * 0.72, gy - H * 0.06, W * 0.86, gy - H * 0.1, W, gy - H * 0.04); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
  g.globalAlpha = 0.9; g.fillStyle = BUSH;   // hedges at the edges
  for (const [x, y, r] of [[0.0, 0.0, 0.11], [0.065, 0.02, 0.075], [1.0, 0.0, 0.11], [0.935, 0.02, 0.075]]) { g.beginPath(); g.arc(x * W, gy + y * H, r * u, 0, 7); g.fill(); }
  g.globalAlpha = 0.92; gr = g.createLinearGradient(0, gy, 0, H); gr.addColorStop(0, HILL_FRONT); gr.addColorStop(1, HILL_BACK); g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, gy + H * 0.02); g.bezierCurveTo(W * 0.25, gy - H * 0.012, W * 0.5, gy + H * 0.03, W * 0.75, gy + H * 0.005); g.bezierCurveTo(W * 0.86, gy - H * 0.008, W * 0.95, gy + H * 0.01, W, gy + H * 0.02); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();
  const cols = [PAL.rose, PAL.butter, PAL.lilac, PAL.ink];   // a few small flowers
  for (let i = 0; i < 14; i++) { const x = ((i * 0.381 + 0.07) % 1) * W, y = gy + H * (0.05 + ((i * 0.53) % 1) * 0.12); g.globalAlpha = 0.75; g.fillStyle = cols[i % 4]; g.beginPath(); g.arc(x, y, u * 0.006, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
function drawPlinth(g, x, y, sw, alpha) {
  const top = y + sw * 1.42, w = sw * 1.9, h = sw * 0.72;
  g.save(); g.globalAlpha = alpha;
  g.fillStyle = 'rgba(16,24,34,.3)'; g.beginPath(); g.ellipse(x, top + h + sw * 0.14, w * 0.68, sw * 0.13, 0, 0, 7); g.fill();
  g.fillStyle = PLINTH[0]; rr(g, x - w / 2, top + sw * 0.14, w, h, sw * 0.12); g.fill();
  g.fillStyle = PLINTH[2]; g.fillRect(x - w / 2, top + sw * 0.24, w, sw * 0.06);
  g.fillStyle = PLINTH[1]; rr(g, x - w * 0.56, top, w * 1.12, sw * 0.26, sw * 0.12); g.fill();
  g.restore();
}
const AP = Array.from({ length: 6 }, () => ({ x: 0, y: 0 }));   // scratch arm points: shoulder, elbow, wrist for each side
// A rounded stone figure. mood: 'doze' (eyes closed), 'look' (eyes open), 'smile' (gentle smile), 'happy' (beaming).
function drawStatue(g, x, y, sw, ang, col, mood, halo, alpha, time) {
  const bob = Math.sin(time / 900 + x) * sw * 0.015, hy = y - sw * 0.8 + bob, yy = y + bob;
  for (let s = 0; s < 2; s++) {
    const sh = AP[s * 3], el = AP[s * 3 + 1], wr = AP[s * 3 + 2], au = ang[s * 2] * RAD, af = ang[s * 2 + 1] * RAD;
    sh.x = x + (s ? 0.5 : -0.5) * sw; sh.y = yy;
    el.x = sh.x + Math.cos(au) * UPPER_LEN * sw; el.y = sh.y - Math.sin(au) * UPPER_LEN * sw;
    wr.x = el.x + Math.cos(af) * FORE_LEN * sw; wr.y = el.y - Math.sin(af) * FORE_LEN * sw;
  }
  g.save(); g.globalAlpha = alpha; g.lineCap = 'round'; g.lineJoin = 'round';
  if (halo > 0) {   // flat, soft glow: two translucent discs, no gradient
    const pulse = 1 + Math.sin(time / 520) * 0.05; g.fillStyle = col.glow;
    g.globalAlpha = alpha * 0.13 * halo; g.beginPath(); g.arc(x, y - sw * 0.1, sw * 2.0 * pulse, 0, 7); g.fill();
    g.globalAlpha = alpha * 0.16 * halo; g.beginPath(); g.arc(x, y - sw * 0.1, sw * 1.45 * pulse, 0, 7); g.fill(); g.globalAlpha = alpha;
  }
  for (let pass = 0; pass < 2; pass++) {   // pass 0 is the darker outline, pass 1 the stone
    const grow = pass ? 0 : sw * 0.1; g.fillStyle = g.strokeStyle = pass ? col.body : col.edge;
    rr(g, x - sw * 0.6 - grow / 2, yy - sw * 0.24 - grow / 2, sw * 1.2 + grow, sw * 1.68 + grow / 2, sw * 0.5); g.fill();
    g.lineWidth = sw * 0.3 + grow;
    for (let s = 0; s < 2; s++) { g.beginPath(); g.moveTo(AP[s * 3].x, AP[s * 3].y); g.lineTo(AP[s * 3 + 1].x, AP[s * 3 + 1].y); g.lineTo(AP[s * 3 + 2].x, AP[s * 3 + 2].y); g.stroke(); }
    for (let s = 0; s < 2; s++) { g.beginPath(); g.arc(AP[s * 3 + 2].x, AP[s * 3 + 2].y, sw * 0.2 + grow / 2, 0, 7); g.fill(); }
    g.beginPath(); g.arc(x, hy, sw * 0.46 + grow / 2, 0, 7); g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.ellipse(x - sw * 0.16, hy - sw * 0.2, sw * 0.2, sw * 0.13, -0.5, 0, 7); g.fill();
  g.fillStyle = 'rgba(22,34,47,.12)'; rr(g, x + sw * 0.12, yy + sw * 0.25, sw * 0.48, sw * 1.19, sw * 0.3); g.fill();
  // face
  g.strokeStyle = g.fillStyle = FACE; g.lineWidth = Math.max(2, sw * 0.055);
  const ex = sw * 0.17, ey = hy - sw * 0.03, er = sw * 0.07;
  for (const sx of [-1, 1]) {
    g.beginPath();
    if (mood === 'look' || mood === 'smile') { g.arc(x + sx * ex, ey, sw * 0.055, 0, 7); g.fill(); }
    else if (mood === 'happy') { g.arc(x + sx * ex, ey + er * 0.4, er, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    else { g.arc(x + sx * ex, ey - er * 0.3, er, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); }
  }
  const mw = mood === 'happy' ? 0.17 : mood === 'smile' ? 0.13 : mood === 'look' ? 0.08 : 0.06;
  g.beginPath(); g.arc(x, hy + sw * 0.1, sw * mw, Math.PI * 0.12, Math.PI * 0.88); g.stroke();
  if (mood === 'happy' || mood === 'smile') { g.fillStyle = PAL.rose; g.globalAlpha = alpha * 0.55; for (const sx of [-1, 1]) { g.beginPath(); g.arc(x + sx * sw * 0.29, hy + sw * 0.12, sw * 0.065, 0, 7); g.fill(); } }
  g.restore();
}
function drawArms(g, p, segs) {
  const P = p.joints; g.save(); g.lineCap = 'round'; g.strokeStyle = PAL.leaf; g.lineWidth = Math.max(7, p.sw * 0.17);
  for (let k = 0; k < 4; k++) {
    const A = P[SEGS[k][1]], B = P[SEGS[k][2]];
    if (!segs[k] || A.v < MIN_VIS || B.v < MIN_VIS) continue;   // not there yet: the arm simply stays in the player's colour
    g.beginPath(); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); g.stroke();
  }
  g.restore();
}
const ALL = [true, true, true, true];
function drawLanterns(g, a) {
  const y0 = 64 + a.H * 0.03, sag = a.H * 0.035, hw = a.W * 0.245;
  g.save(); g.lineCap = 'round'; g.strokeStyle = 'rgba(246,241,231,.45)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(a.W / 2 - hw, y0 - sag * 0.15); g.quadraticCurveTo(a.W / 2, y0 + sag * 2.15, a.W / 2 + hw, y0 - sag * 0.15); g.stroke();
  for (let i = 0; i < ROUNDS; i++) {
    const L = lanternPos(a, i), lit = i < S.matched, age = lit ? (a.time - S.litAt[i]) / 1000 : 0, s = lit ? 0.6 + 0.4 * ease.back(age / 0.5) : 1, r = L.r * s;
    g.strokeStyle = 'rgba(246,241,231,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(L.x, L.y - L.r * 1.5); g.lineTo(L.x, L.y - r); g.stroke();
    if (lit) {
      const pulse = 1 + Math.sin(a.time / 700 + i) * 0.06;
      g.fillStyle = PAL.butter; g.globalAlpha = 0.16; g.beginPath(); g.arc(L.x, L.y, r * 1.9 * pulse, 0, 7); g.fill(); g.globalAlpha = 1;
      g.beginPath(); g.ellipse(L.x, L.y, r * 0.82, r, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(L.x - r * 0.25, L.y - r * 0.3, r * 0.2, r * 0.32, 0, 0, 7); g.fill();
    } else {
      g.fillStyle = 'rgba(34,52,74,.75)'; g.beginPath(); g.ellipse(L.x, L.y, r * 0.82, r, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(246,241,231,.4)'; g.lineWidth = 2; g.stroke();
    }
    g.fillStyle = lit ? mix(PAL.butter, PAL.night, 0.45) : 'rgba(246,241,231,.4)';
    rr(g, L.x - r * 0.4, L.y - r * 1.12, r * 0.8, r * 0.26, r * 0.1); g.fill(); rr(g, L.x - r * 0.3, L.y + r * 0.9, r * 0.6, r * 0.2, r * 0.08); g.fill();
  }
  g.restore();
}
function drawFlies(g, a) {
  const calm = S.phase === 'pose' || S.phase === 'result' ? 0.6 : 1, t = a.time / 1000;
  g.save(); g.fillStyle = PAL.butter;
  for (const f of S.flies) {
    if (f.x === null) continue;
    const tw = 0.8 + 0.2 * Math.sin(t * 1.7 + f.ph * 3), al = (0.3 + 0.65 * f.k) * tw * calm, r = 2.2 + 2.6 * f.k;
    g.globalAlpha = al * 0.24; g.beginPath(); g.arc(f.x, f.y, r * 2.8, 0, 7); g.fill();
    g.globalAlpha = al; g.beginPath(); g.arc(f.x, f.y, r, 0, 7); g.fill();
  }
  g.restore();
}
function drawBar(g, a, frac, label) {
  const w = Math.min(a.W * 0.36, 440), h = Math.max(20, a.H * 0.034), x = (a.W - w) / 2, y = a.H * 0.885;
  g.save(); rr(g, x, y, w, h, h / 2); g.fillStyle = 'rgba(22,34,47,.82)'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = 'rgba(246,241,231,.5)'; g.stroke();
  const f = clamp(frac, 0, 1); if (f > 0.02) { rr(g, x + 4, y + 4, Math.max(h - 8, (w - 8) * f), h - 8, (h - 8) / 2); g.fillStyle = PAL.leaf; g.fill(); }
  if (S.n === 2) for (let s = 0; s < 2; s++) {   // each player's lamp at their end of the shared bar
    const cx = s ? x + w + h * 0.95 : x - h * 0.95, on = S.ok[s] || (S.phase === 'result' && S.won);
    g.beginPath(); g.arc(cx, y + h / 2, h * 0.52, 0, 7); g.fillStyle = on ? PLAYER_COLORS[s] : 'rgba(22,34,47,.82)'; g.fill(); g.lineWidth = 3; g.strokeStyle = PLAYER_COLORS[s]; g.stroke();
  }
  // quiet strip for the time left: it only shrinks, it never changes colour
  const left = S.phase === 'pose' ? clamp(1 - S.t / S.dur, 0, 1) : 0;
  if (left > 0) { g.fillStyle = 'rgba(246,241,231,.4)'; rr(g, a.W / 2 - (w - 24) * left / 2, y + h + 7, (w - 24) * left, 4, 2); g.fill(); }
  g.restore(); text(g, label, a.W / 2, y - h * 0.95, clamp(a.H * 0.04, 20, 32));
}

function draw(a, g) {
  if (!S) return;
  const { W, H } = a, dt = clamp((a.time - S.vt) / 1000, 0, 0.05); S.vt = a.time;
  animate(a, dt);
  if (!a.drawCamera(0.55)) a.layer('sg-sky', paintSky);
  a.layer('sg-garden', paintGarden);

  const posing = S.phase === 'pose' || S.phase === 'result', after = S.phase === 'closing' || S.phase === 'done', won = (S.phase === 'result' && S.won);
  for (let s = 0; s < 2; s++) {
    const alpha = s ? S.duet : 1; if (alpha < 0.02) continue;
    const b = statueBox(a, s), waiting = S.phase === 'pose' && S.ok[s];
    let mood = 'doze', col = STONE[s], halo = 0, sy = 1;
    if (S.phase === 'pose') { mood = waiting ? 'smile' : 'look'; halo = waiting ? 1 : 0; }
    else if (S.phase === 'result') { mood = won ? 'happy' : 'smile'; if (won) { col = HAPPY; halo = 1; sy = 1 + 0.06 * Math.sin(clamp(S.t / 0.5, 0, 1) * Math.PI); } }
    else if (after) mood = S.matched ? 'happy' : 'smile';
    drawPlinth(g, b.x, b.y, b.sw, alpha);
    if (sy !== 1) { const base = b.y + b.sw * 1.42; g.save(); g.translate(b.x, base); g.scale(1 / sy, sy); g.translate(-b.x, -base); }   // a small happy squash
    drawStatue(g, b.x, b.y, b.sw, S.ang[s], col, mood, halo, alpha, a.time);
    if (sy !== 1) g.restore();
  }
  for (const p of a.players) {
    a.drawBuddy(p);
    if (posing) drawArms(g, p, won ? ALL : S.phase === 'pose' ? matchPose(p.joints, S.poses[slotOf(a, p)]).segs : NONE);
  }
  drawLanterns(g, a); drawFlies(g, a);

  if (S.phase === 'dance' || S.phase === 'ready') text(g, 'Dance with the fireflies', W / 2, H * 0.9, clamp(H * 0.045, 22, 36), PAL.ink, S.phase === 'dance' ? clamp(S.t * 2, 0, 1) : 0.9);
  else if (S.phase === 'pose') {
    const one = S.n === 2 && S.ok[0] !== S.ok[1];
    drawBar(g, a, S.hold / HOLD, one ? 'Waiting for your friend' : S.n === 2 ? 'Copy your statue and hold together' : 'Copy the statue and hold still');
  } else if (S.phase === 'result') {
    if (S.won) drawBar(g, a, 1, 'A lantern glows');
    else text(g, 'On we dance', W / 2, H * 0.9, clamp(H * 0.045, 22, 36), PAL.ink, clamp(S.t * 3, 0, 1));
  }
}
const NONE = [false, false, false, false];

runGame({
  id: 'statue-garden', music: false, title: 'Statue Garden',
  how: 'Dance while the music plays and the fireflies will come. When it stops, copy the stone statue like a mirror and hold still to light a lantern. With two players, each of you copies your own statue at the same time.',
  note: 'This game needs your body, so there is no mouse mode. Sit or stand about an arm and a half from the laptop so the camera sees your head, shoulders, elbows and hands, even with arms stretched out. Video never leaves this computer.',
  minPlayers: 1, numPoses: 2, mouse: false,
  start(a) {
    musicStop(a, false);
    S = { round: 1, matched: 0, phase: 'ready', t: 0, dur: 0, n: 1, poses: [POSES[0], POSES[0]], last: [-1, -1], ok: [false, false], okT: [-9, -9], cue: -9,
      hold: 0, won: false, energy: [0, 0], prev: [0, 1].map(() => MOVERS.map(() => ({ x: 0, y: 0, ok: false }))), musicStep: 0,
      duet: a.players.length >= 2 ? 1 : 0, duetTo: 0, ang: [REST.slice(), REST.slice()], litAt: [], vt: a.time || 0,
      flies: Array.from({ length: FLIES }, (_, i) => ({ i, hx: rand(0.08, 0.92), hy: rand(0.24, 0.74), ph: rand(0, 6.28), rr: Math.random(), dir: i % 2 ? 1 : -1, k: 0, x: null, y: null })) };
    hud(a);
  },
  update, draw,
});

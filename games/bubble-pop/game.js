import { runGame, PAL, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

// Bubble Pop: a calm 75 second round. Bubbles rise slowly, hands pop them, streaks climb a pentatonic scale.
// Pearls are worth 3, sleepy fish are best left alone, and big twin bubbles need two hands at the same moment.
const ROUND = 75, CLOSING = 7, MAX_BUBBLES = 8, HUD_H = 64;
const HOLD = 0.6;                    // mouse mode: hover this long on a twin bubble
const GRACE = 0.3;                   // a twin half stays lit this long after a hand leaves it
const QUIET = 4;                     // a streak fades silently after this many seconds without a pop
const STARS = [14, 36];              // totals for 2 and 3 stars
const COLS = [PAL.sky, PAL.rose, PAL.leaf, PAL.sky, PAL.rose];
const TAU = Math.PI * 2;
let S;

const hud = a => a.hud({ Bubbles: S.total, Time: Math.max(0, Math.ceil(ROUND - S.t)) });
const closing = () => S.t >= ROUND - CLOSING;
// Streak notes climb the scale, then wander around the top instead of repeating one note.
const streakNote = n => (n <= 9 ? n : [8, 9, 7, 9][n % 4]);

// Hands pop everything. Heads pop only plain bubbles and pearls, so a seated child is never blamed for a fish.
function touchers(a) {
  const T = a.hands();
  for (const h of T) h.hand = true;
  if (a.mode === 'camera') for (const p of a.players) if (p.head.v > 0.5) T.push({ x: p.head.x, y: p.head.y, r: p.head.r * 0.9, player: p.index, color: p.color, hand: false });
  return T;
}

function pickKind(a) {
  const two = a.players.length > 1;
  if (S.t > 14 && S.t >= S.nextTwin && !S.bubbles.some(b => b.kind === 'twin')) { S.nextTwin = S.t + (two ? 9 : 13) + rand(0, 3); return 'twin'; }
  const k = Math.random();
  if (S.t > 8 && k < 0.12 && S.bubbles.filter(b => b.kind === 'fish').length < 2) return 'fish';
  return k > 0.9 ? 'pearl' : 'good';
}

function spawn(a, kind) {
  const { W, H } = a, m = W * 0.06, P = a.mode === 'camera' ? a.players : [];
  let r = Math.min(W, H) * rand(0.06, 0.08), x0 = m, x1 = W - m;
  if (P.length) {
    // Rise inside the reach of one player, taking turns between players.
    const p = P[S.turn++ % P.length];
    r = clamp(p.sw * rand(0.42, 0.56), 30, Math.min(W, H) * 0.11);
    x0 = p.cx - 2.3 * p.sw; x1 = p.cx + 2.3 * p.sw;
    if (kind === 'twin' && P.length > 1) { const mid = (P[0].cx + P[1].cx) / 2; x0 = mid - p.sw * 0.5; x1 = mid + p.sw * 0.5; }
  }
  r *= kind === 'twin' ? 1.55 : kind === 'fish' ? 1.12 : kind === 'pearl' ? 0.92 : 1;
  x0 = Math.max(x0, m + r); x1 = Math.min(x1, W - m - r);
  if (x1 < x0) x0 = x1 = clamp((x0 + x1) / 2, m + r, W - m - r);
  // Of a few candidates keep the one farthest from bubbles that are still low, so they do not stack.
  let bx = x0, bd = -1;
  for (let i = 0; i < 4; i++) {
    const x = rand(x0, x1); let d = 1e9;
    for (const b of S.bubbles) if (b.y > H * 0.5) d = Math.min(d, Math.abs(b.bx - x));
    if (d > bd) { bd = d; bx = x; }
  }
  const cross = kind === 'twin' ? rand(9, 10.5) : rand(6.5, 9);   // seconds to rise one screen height
  S.bubbles.push({ kind, r, bx, x: bx, y: H + r * 1.2, vy: H / cross, ph: rand(0, TAU), fq: rand(0.6, 1), amp: r * rand(0.2, 0.45),
    col: kind === 'pearl' ? PAL.butter : kind === 'fish' ? PAL.lilac : COLS[S.colN++ % COLS.length], st: 'rise', k: 0, lit: [0, 0], hold: 0, vx: 0 });
}

function pop(a, b, c) {
  const pts = b.kind === 'good' ? 1 : 3;
  b.st = 'pop'; b.k = 0; S.total += pts; S.popped++; S.quiet = 0;
  a.fx.ring(b.x, b.y, c.color || PAL.ink, b.r * 1.15);
  if (b.kind === 'twin') {
    S.twins++; a.fx.burst(b.x - b.r * 0.4, b.y, PAL.mint, 7, 5); a.fx.burst(b.x + b.r * 0.4, b.y, PAL.peach, 7, 5); a.sfx.great();
  } else {
    a.fx.burst(b.x, b.y, b.col, b.kind === 'pearl' ? 10 : 7, 4.5);
    const n = streakNote(S.streak); a.sfx.tone(n, 0.34, 0.09);
    if (b.kind === 'pearl') a.sfx.tone(Math.min(n + 2, 10), 0.5, 0.06, 0.1);
  }
  if (pts > 1) a.fx.text(b.x, b.y - b.r * 0.6, '+' + pts, PAL.butter, 30);
  S.streak++;
}

function wake(a, b, c) {
  // The fish loses nothing for the players: the streak ends on a soft low note and it swims off.
  b.st = 'swim'; b.k = 0; b.vx = (c.x > b.x ? -1 : 1) * a.W * 0.2; S.streak = 0;
  a.fx.ring(b.x, b.y, PAL.lilac, b.r); a.sfx.bad();
}

function update(a, dt) {
  const { W, H } = a, end = closing();
  S.t += dt; S.quiet += dt; if (S.quiet > QUIET) S.streak = 0;

  S.next -= dt;
  if (!end && S.next <= 0 && S.bubbles.length < MAX_BUBBLES) {
    spawn(a, pickKind(a));
    S.next = lerp(1.7, 1.15, clamp(S.t / 25, 0, 1)) * rand(0.85, 1.15) * (a.players.length > 1 ? 0.85 : 1);
  }

  const T = touchers(a), two = a.players.length > 1;
  let dead = false;
  for (const b of S.bubbles) {
    b.k += dt;
    if (b.st === 'pop') { if (b.k > 0.28) dead = b.dead = true; continue; }
    if (b.st === 'swim') { b.x += b.vx * dt; b.y += Math.cos(b.k * 5) * 14 * dt; if (b.x < -b.r * 2 || b.x > W + b.r * 2) dead = b.dead = true; continue; }
    b.y -= b.vy * dt * (end ? 1.25 : 1); b.ph += b.fq * dt; b.x = b.bx + Math.sin(b.ph) * b.amp;
    if (b.y < -b.r * 1.3) { dead = b.dead = true; continue; }
    if (b.kind === 'twin') { b.lit[0] = Math.max(0, b.lit[0] - dt); b.lit[1] = Math.max(0, b.lit[1] - dt); }
    if (b.y - b.r * 0.4 < HUD_H || b.y > H - b.r * 0.2) continue;        // not under the HUD bar, not before it is on screen

    let over = false;
    for (const c of T) {
      const d = Math.hypot(c.x - b.x, c.y - b.y);
      if (b.kind === 'twin') {
        if (!c.hand || d > c.r + b.r * 0.9) continue;
        over = true;
        if (a.mode === 'mouse') continue;
        const half = two ? clamp(c.player | 0, 0, 1) : (c.side === 'right' ? 1 : 0);
        if (b.lit[half] <= 0) { a.sfx.tone(half ? 5 : 3, 0.25, 0.045); a.fx.ring(c.x, c.y, half ? PAL.peach : PAL.mint, c.r); }
        b.lit[half] = GRACE;
      } else if (b.kind === 'fish') {
        if (c.hand && d < c.r * 0.7 + b.r * 0.75) { wake(a, b, c); break; }
      } else if (d < c.r + b.r * 0.9) { pop(a, b, c); break; }
    }
    if (b.kind === 'twin' && b.st === 'rise') {
      if (a.mode === 'mouse') {
        if (over && b.hold === 0) a.sfx.tone(3, 0.25, 0.045);
        b.hold = over ? b.hold + dt : Math.max(0, b.hold - dt * 2);
        if (b.hold >= HOLD) pop(a, b, T[0] || b);
      } else if (b.lit[0] > 0 && b.lit[1] > 0) pop(a, b, b);
    }
  }
  if (dead) S.bubbles = S.bubbles.filter(b => !b.dead);

  hud(a);
  if (S.t >= ROUND) {
    const n = S.popped, tw = S.twins;
    a.end(S.total, `You popped ${n} bubble${n === 1 ? '' : 's'}${tw ? `, ${tw} of them twin bubble${tw === 1 ? '' : 's'} popped together` : ''}.`, S.total >= STARS[1] ? 3 : S.total >= STARS[0] ? 2 : 1);
  }
}

// ---------- drawing ----------
function shell(g, r, col, al, fillA = 0.3) {
  g.globalAlpha = al * fillA; g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.globalAlpha = al * 0.9; g.strokeStyle = col; g.lineWidth = Math.max(2.5, r * 0.07); g.stroke();
  g.globalAlpha = al * 0.8; g.strokeStyle = PAL.ink; g.lineCap = 'round'; g.lineWidth = Math.max(2.5, r * 0.09);
  g.beginPath(); g.arc(0, 0, r * 0.68, Math.PI * 1.1, Math.PI * 1.42); g.stroke();
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(r * 0.42, -r * 0.5, r * 0.06, 0, TAU); g.fill();
}

function fish(g, r, dir, awake, k, al) {
  const wag = Math.sin(k * (awake ? 14 : 1.6)) * (awake ? 0.35 : 0.1);
  g.save(); g.scale(dir, 1); g.globalAlpha = al;
  g.fillStyle = PAL.peach; g.beginPath(); g.ellipse(0, 0, r * 0.44, r * 0.28, 0, 0, TAU); g.fill();
  g.save(); g.translate(-r * 0.38, 0); g.rotate(wag); g.beginPath(); g.moveTo(0, 0); g.lineTo(-r * 0.3, -r * 0.24); g.lineTo(-r * 0.22, 0); g.lineTo(-r * 0.3, r * 0.24); g.closePath(); g.fill(); g.restore();
  g.fillStyle = PAL.butter; g.beginPath(); g.ellipse(-r * 0.02, r * 0.02, r * 0.14, r * 0.1, 0.5, 0, TAU); g.fill();
  g.strokeStyle = PAL.night; g.fillStyle = PAL.night; g.lineCap = 'round'; g.lineWidth = Math.max(2, r * 0.05);
  g.beginPath();
  if (awake) { g.arc(r * 0.24, -r * 0.06, r * 0.05, 0, TAU); g.fill(); } else { g.arc(r * 0.24, -r * 0.08, r * 0.07, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
  g.restore();
}

function drawBubble(g, b, fade) {
  const r = b.r;
  if (b.st === 'swim') { g.save(); g.translate(b.x, b.y); fish(g, r, Math.sign(b.vx) || 1, true, b.k, fade); g.restore(); return; }
  // Idle wobble while rising; squash, then a quick swell and fade when popped.
  let sx, sy, al = fade;
  if (b.st === 'pop') {
    const t = clamp(b.k / 0.28, 0, 1);
    if (t < 0.35) { const q = t / 0.35; sx = 1 + 0.2 * q; sy = 1 - 0.2 * q; }
    else { const q = ease.out((t - 0.35) / 0.65); sx = lerp(1.2, 1.4, q); sy = lerp(0.8, 1.4, q); al *= 1 - q; }
  } else { const w = Math.sin(b.ph * 2.3 + r) * 0.045; sx = 1 + w; sy = 1 - w; }
  g.save(); g.translate(b.x, b.y); g.scale(sx, sy);

  if (b.kind === 'twin') {
    const l0 = b.lit[0] > 0 || b.hold > 0, l1 = b.lit[1] > 0 || b.hold >= HOLD, pulse = 1 + Math.sin(b.ph * 3) * 0.02;
    g.globalAlpha = al * (l0 ? 0.8 : 0.34); g.fillStyle = PAL.mint; g.beginPath(); g.arc(0, 0, r, Math.PI / 2, Math.PI * 1.5); g.fill();
    g.globalAlpha = al * (l1 ? 0.8 : 0.34); g.fillStyle = PAL.peach; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); g.fill();
    g.globalAlpha = al * 0.85; g.strokeStyle = PAL.ink; g.lineCap = 'round'; g.lineWidth = Math.max(3, r * 0.05);
    g.beginPath(); g.arc(0, 0, r * pulse, 0, TAU); g.stroke();
    g.globalAlpha = al * 0.4; g.beginPath(); g.moveTo(0, -r * 0.82); g.lineTo(0, r * 0.82); g.stroke();
    g.globalAlpha = al * 0.8; g.lineWidth = Math.max(3, r * 0.07); g.beginPath(); g.arc(0, 0, r * 0.72, Math.PI * 1.1, Math.PI * 1.36); g.stroke();
    g.globalAlpha = al * 0.9; g.fillStyle = PAL.night; g.strokeStyle = PAL.night; g.lineWidth = Math.max(2.5, r * 0.045);
    for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * 0.36, -r * 0.06, r * 0.075, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(0, r * 0.06, r * 0.3, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
    if (b.hold > 0 && b.st === 'rise') {                         // mouse mode: a ring fills while the pointer rests on it
      g.globalAlpha = al; g.strokeStyle = PAL.butter; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, r * 1.14, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(b.hold / HOLD, 0, 1)); g.stroke();
    }
  } else if (b.kind === 'pearl') {
    const glow = 1 + Math.sin(b.ph * 2.6) * 0.06;
    g.fillStyle = PAL.butter; g.globalAlpha = al * 0.1; g.beginPath(); g.arc(0, 0, r * 1.3 * glow, 0, TAU); g.fill();
    g.globalAlpha = al * 0.14; g.beginPath(); g.arc(0, 0, r * 1.12 * glow, 0, TAU); g.fill();
    shell(g, r, PAL.butter, al, 0.2);
    g.globalAlpha = al; g.fillStyle = PAL.butter; g.beginPath(); g.arc(0, r * 0.04, r * 0.42, 0, TAU); g.fill();
    g.fillStyle = PAL.ink; g.globalAlpha = al * 0.85; g.beginPath(); g.arc(-r * 0.13, -r * 0.1, r * 0.12, 0, TAU); g.fill();
  } else if (b.kind === 'fish') {
    shell(g, r, PAL.lilac, al, 0.2);
    if (b.st === 'rise') {
      g.save(); g.translate(0, r * 0.08 + Math.sin(b.ph * 1.7) * r * 0.04); fish(g, r, 1, false, b.ph, al); g.restore();
      g.fillStyle = PAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < 2; i++) {                              // two small letters drifting up while it sleeps
        const q = (b.k * 0.35 + i * 0.5) % 1;
        g.globalAlpha = al * 0.75 * Math.sin(q * Math.PI); g.font = `600 ${r * (0.2 + q * 0.12)}px ${FONT}`; g.fillText('z', r * (0.28 + q * 0.2), -r * (0.3 + q * 0.34));
      }
    }
  } else shell(g, r, b.col, al);
  g.restore();
}

function drawSea(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, PAL.dusk); gr.addColorStop(1, PAL.night); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const top = g.createLinearGradient(0, 0, 0, H * 0.7); top.addColorStop(0, PAL.sky + '38'); top.addColorStop(1, PAL.sky + '00'); g.fillStyle = top; g.fillRect(0, 0, W, H * 0.7);
  g.fillStyle = PAL.ink; g.globalAlpha = 0.035;                 // soft light rays
  for (let i = 0; i < 4; i++) { const x = W * (0.16 + i * 0.24); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + W * 0.08, 0); g.lineTo(x - W * 0.1, H); g.lineTo(x - W * 0.24, H); g.closePath(); g.fill(); }
  g.globalAlpha = 0.07;                                         // a few still specks in the water
  for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(W * ((i * 0.381966) % 1), H * (0.12 + ((i * 0.618034) % 1) * 0.7), 2 + (i % 3), 0, TAU); g.fill(); }
  g.globalAlpha = 1;
}

function drawFloor(g, W, H) {
  const u = Math.min(W, H);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const hill = (base, amp, f, ph) => { g.beginPath(); g.moveTo(0, H); for (let i = 0; i <= 40; i++) g.lineTo(W * i / 40, H * base - Math.sin(i * f + ph) * H * amp); g.lineTo(W, H); g.closePath(); g.fill(); };
  g.fillStyle = PAL.dusk; g.globalAlpha = 0.9; hill(0.9, 0.022, 0.31, 1);
  // Seaweed in two soft greens, behind the front dune.
  for (let i = 0; i < 8; i++) {
    const x = W * (0.04 + i * 0.132 + (i % 3) * 0.012), h = H * (0.1 + ((i * 37) % 10) / 90), lean = (((i * 53) % 7 - 3) || 2) * u * 0.008;
    g.strokeStyle = i % 2 ? PAL.leaf : PAL.mint; g.globalAlpha = 0.42; g.lineWidth = Math.max(8, u * 0.016);
    g.beginPath(); g.moveTo(x, H * 0.95); g.bezierCurveTo(x + lean * 3, H * 0.95 - h * 0.4, x - lean * 3, H * 0.95 - h * 0.7, x + lean, H * 0.95 - h); g.stroke();
  }
  g.globalAlpha = 1; g.fillStyle = PAL.night; hill(0.94, 0.014, 0.47, 0);
  g.fillStyle = PAL.butter; g.globalAlpha = 0.13; hill(0.94, 0.014, 0.47, 0);
  g.fillStyle = PAL.stone; g.globalAlpha = 0.4;                 // pebbles
  for (const [fx, s] of [[0.14, 1.2], [0.18, 0.7], [0.63, 1], [0.86, 1.3], [0.9, 0.8]]) { g.beginPath(); g.ellipse(W * fx, H * 0.965, u * 0.022 * s, u * 0.014 * s, 0, 0, TAU); g.fill(); }
  g.fillStyle = PAL.rose; g.globalAlpha = 0.55;                 // one small starfish
  g.beginPath(); for (let i = 0; i < 10; i++) { const t = i * Math.PI / 5 - Math.PI / 2, rr = u * (i % 2 ? 0.011 : 0.026); g.lineTo(W * 0.4 + Math.cos(t) * rr, H * 0.962 + Math.sin(t) * rr); } g.closePath(); g.fill();
  g.globalAlpha = 1;
}

function draw(a, g) {
  const { W, H } = a;
  if (!a.drawCamera(0.5)) a.layer('sea', drawSea);
  a.layer('floor', drawFloor);

  const fade = clamp(ROUND - S.t, 0, 1);                        // the last bubbles fade as the round ends
  if (fade > 0) for (const b of S.bubbles) drawBubble(g, b, fade);

  // A short hint under the first twin bubble, until one has been popped.
  if (!S.twins && fade > 0) for (const b of S.bubbles) if (b.kind === 'twin' && b.st === 'rise' && b.y < H - b.r) {
    g.globalAlpha = 0.85 * fade; g.fillStyle = PAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${Math.max(16, b.r * 0.26)}px ${FONT}`;
    g.fillText(a.mode === 'mouse' ? 'rest here' : a.players.length > 1 ? 'one hand each' : 'two hands', b.x, b.y + b.r * 1.32 > H * 0.86 ? b.y - b.r * 1.3 : b.y + b.r * 1.32);
  }
  g.globalAlpha = 1;

  if (a.mode === 'camera') for (const p of a.players) if (p.head.v > 0.5) {
    g.globalAlpha = 0.45; g.strokeStyle = p.color; g.lineWidth = 4; g.beginPath(); g.arc(p.head.x, p.head.y, p.head.r, 0, TAU); g.stroke(); g.globalAlpha = 1;
  }
  for (const h of a.hands()) a.drawHand(h);

  if (closing() && a.phase === 'play') {
    g.globalAlpha = 0.8 * clamp((S.t - (ROUND - CLOSING)) / 0.8, 0, 1) * fade; g.fillStyle = PAL.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `600 ${Math.max(20, Math.min(W, H) * 0.036)}px ${FONT}`; g.fillText('Last bubbles', W / 2, HUD_H + 34); g.globalAlpha = 1;
  }
}

runGame({
  id: 'bubble-pop', title: 'Bubble Pop',
  how: 'Pop the rising bubbles with your hands. A glowing pearl is worth 3. Let the sleepy fish rest. Big twin bubbles pop when two hands touch them together, one hand from each of you when two play.',
  minPlayers: 1, numPoses: 2, mouse: true,
  start(a) {
    S = { t: 0, total: 0, popped: 0, twins: 0, streak: 0, quiet: 0, next: 0.4, nextTwin: 16, turn: 0, colN: Math.floor(rand(0, 5)), bubbles: [] };
    hud(a);
  },
  update, draw,
});

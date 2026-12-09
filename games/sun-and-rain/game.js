// Sun and Rain: a cooperative garden. One role carries the cloud (water), the other the sun (light).
// A plant grows one stage when both of its meters are full. Cloud and sun over the same pot make a rainbow.
import { runGame, PAL, FONT, rand, lerp, clamp, ease } from '../../shared/engine.js';

const N = 5, DUR = 90, FILL = 3, CLOSE = 8, MAX_DROPS = 14;
const SEED_AT = [0, 20, 0, 40, 0];            // seconds at which each pot gets its seed
const HGT = [0, 0.055, 0.115, 0.175];         // plant height per stage, as a share of screen height
const KINDS = [
  { petals: 5, col: PAL.rose, mid: PAL.butter }, { petals: 6, col: PAL.butter, mid: PAL.peach },
  { petals: 8, col: PAL.lilac, mid: PAL.butter }, { petals: 5, col: PAL.sky, mid: PAL.butter },
  { petals: 7, col: PAL.peach, mid: PAL.butter },
];
const BANDS = [PAL.rose, PAL.peach, PAL.butter, PAL.leaf, PAL.sky, PAL.lilac];
const SOIL = '#3d3542', POT = '#d48f70', SHADE = 'rgba(22,34,47,';
const TAU = Math.PI * 2;

let S;
const G = { W: 0, H: 0, u: 0, x0: 0, sp: 0, potY: 0, potW: 0, potH: 0, groundY: 0, restY: 0 };
function layout(api) {
  const { W, H } = api; G.W = W; G.H = H; G.u = Math.min(W, H) * 0.065;
  G.x0 = W * 0.14; G.sp = W * 0.18; G.potY = H * 0.78; G.potH = H * 0.1; G.potW = Math.min(G.sp * 0.62, H * 0.2);
  G.groundY = H * 0.85; G.restY = 64 + G.u * 1.6;
}
const plotX = i => G.x0 + i * G.sp;
const growable = p => p.seeded && p.stage < 3;
// Only the horizontal position counts, so nobody has to reach low.
function over(x) { const i = Math.round((x - G.x0) / G.sp); return i >= 0 && i < N && Math.abs(x - plotX(i)) < G.sp * 0.6 ? i : -1; }
const fadeOf = t => 1 - clamp((t - (DUR - CLOSE)) / 4, 0, 1);

// ---------- roles ----------
function highest(hands) { let b = null; for (const h of hands) if (!b || h.y < b.y) b = h; return b; }
function follow(ic, h, restX, restY, dt) {
  if (h) { ic.lost = 0; ic.on = true; ic.tx = clamp(h.x, G.W * 0.06, G.W * 0.94); ic.ty = clamp(h.y - 1.2 * (h.r || G.u * 0.9), 64 + G.u * 1.3, G.H * 0.42); }
  else { ic.lost += dt; if (ic.lost > 1) { ic.on = false; ic.tx = restX; ic.ty = restY; } }
  const k = 1 - Math.exp(-dt * (ic.on ? 12 : 1.1));
  ic.x = lerp(ic.x, ic.tx, k); ic.y = lerp(ic.y, ic.ty, k);
}
// Mouse play: the sun wanders slowly to the pot that most needs light.
function autoSun(dt) {
  const sun = S.sun; let best = -1, bs = 0;
  for (let i = 0; i < N; i++) {
    const p = S.plots[i]; if (!growable(p) || p.light >= 1) continue;
    const s = 1 - p.light + p.water * 0.5 + (i === sun.goal ? 0.5 : 0); if (s > bs) { bs = s; best = i; }
  }
  sun.goal = best; sun.on = true; sun.lost = 0;
  const tx = best < 0 ? G.W / 2 : plotX(best), v = G.W * 0.1 * dt;
  sun.x += clamp(tx - sun.x, -v, v); sun.y = lerp(sun.y, G.H * 0.25, 1 - Math.exp(-dt * 1.5));
}
function moveIcons(api, dt) {
  const closing = fadeOf(S.t) <= 0; let hc = null, hs = null;
  if (!closing) {
    if (api.mode === 'mouse') hc = api.pointer;
    else if (api.players.length >= 2) { hc = highest(api.players[0].hands); hs = highest(api.players[1].hands); }
    else if (api.players.length === 1) for (const h of api.players[0].hands) { if (h.side === 'left') hc = h; else hs = h; }
  }
  follow(S.cloud, hc, G.W * 0.1, G.restY, dt);
  if (api.mode === 'mouse' && !closing) autoSun(dt);
  else follow(S.sun, hs, closing ? G.W * 0.86 : G.W * 0.9, closing ? G.H * 0.3 : G.restY, dt);   // at sunset the sun settles lower
  for (const ic of [S.cloud, S.sun]) ic.a = lerp(ic.a, ic.on ? 1 : 0, 1 - Math.exp(-dt * 5));
}

// ---------- rules ----------
function seed(api, i) {
  const p = S.plots[i]; p.seeded = true; p.popAt = api.time;
  if (S.t > 1) { api.sfx.tone(2, 0.4, 0.07); api.fx.ring(plotX(i), G.potY, PAL.leaf, G.potW * 0.6); }
}
function feed(api, i, key, dt, mult, x) {
  if (i < 0) return; const p = S.plots[i]; if (!growable(p) || p[key] >= 1) return;
  const d = Math.abs(x - plotX(i)) / (G.sp * 0.6);
  p[key] = Math.min(1, p[key] + dt / FILL * mult * (1 - 0.5 * d * d));
  if (p[key] >= 1) {   // a soft cue that this half is done and the other one is wanted
    const water = key === 'water'; api.sfx.tone(water ? 1 : 3, 0.3, 0.05);
    api.fx.ring(plotX(i) + (water ? -1 : 1) * G.potW * 0.2, G.potY + G.potH * 0.56, water ? PAL.sky : PAL.butter, G.potH * 0.4);
  }
}
function grow(api, i) {
  const p = S.plots[i], k = KINDS[i], x = plotX(i), y = G.potY - HGT[p.stage + 1] * G.H;
  p.stage++; p.water = p.light = 0; p.popAt = api.time; S.grown++;
  api.sfx.tone(2 + p.stage * 2, 0.5, 0.08);
  api.fx.ring(x, y, k.col, G.u * 1.1);
  if (p.stage === 3) { S.blooms++; api.sfx.tone(9, 0.7, 0.06, 0.16); api.fx.burst(x, y, k.col, 9, 5); api.fx.burst(x, y, PAL.butter, 4, 3); }
  else api.fx.burst(x, y, PAL.leaf, 5, 4);
}

function update(api, dt, now) {
  layout(api); S.t += dt;
  if (S.blooms === N && S.t < DUR - CLOSE) S.t = DUR - CLOSE;   // garden finished: go to the quiet ending
  const t = S.t, fade = fadeOf(t), cloud = S.cloud, sun = S.sun;
  for (let i = 0; i < N; i++) if (!S.plots[i].seeded && t >= SEED_AT[i]) seed(api, i);
  moveIcons(api, dt);

  const ci = cloud.on && fade > 0 ? over(cloud.x) : -1, si = sun.on && fade > 0 ? over(sun.x) : -1;
  const same = ci >= 0 && ci === si && growable(S.plots[ci]), rb = S.rb;
  if (same && (rb.a <= 0 || rb.i === ci)) {
    rb.i = ci; rb.a = Math.min(1, rb.a + dt / 0.6);
    if (rb.a >= 1 && !rb.counted) { rb.counted = true; S.rainbows++; api.sfx.tone(7, 0.6, 0.06); api.sfx.tone(10, 0.8, 0.05, 0.14); api.fx.text(plotX(ci), G.potY - G.H * 0.3, 'Rainbow', PAL.ink, G.u * 0.55); }
  } else { rb.a = Math.max(0, rb.a - dt / 0.9); if (rb.a <= 0) rb.counted = false; }
  const mult = (same ? 2 : 1) * fade;
  feed(api, ci, 'water', dt, mult, cloud.x); feed(api, si, 'light', dt, mult, sun.x);
  for (let i = 0; i < N; i++) { const p = S.plots[i]; if (growable(p) && p.water >= 1 && p.light >= 1) grow(api, i); }

  // rain: a slow column of drops under the cloud
  S.dropT -= dt;
  if (cloud.on && fade > 0.3 && S.dropT <= 0 && S.drops.length < MAX_DROPS) {
    S.drops.push({ x: cloud.x + rand(-0.75, 0.75) * G.u, y: cloud.y + G.u * 0.5, v: G.H * rand(0.3, 0.38) }); S.dropT = 0.12;
  }
  for (let i = S.drops.length - 1; i >= 0; i--) {
    const d = S.drops[i]; d.y += d.v * dt;
    if (d.y > G.potY - G.u * 0.1) { S.drops[i] = S.drops[S.drops.length - 1]; S.drops.pop(); }
  }

  // visitors: a bee or butterfly calls on finished flowers
  S.visT -= dt;
  if (S.visT <= 0 && S.blooms > 0 && S.visitors.length < 2) {
    const open = []; for (let i = 0; i < N; i++) if (S.plots[i].stage === 3) open.push(i);
    const left = Math.random() < 0.5;
    S.visitors.push({ bee: Math.random() < 0.5, x: left ? -40 : G.W + 40, y: G.H * rand(0.3, 0.5), out: left ? G.W + 80 : -80, i: open[Math.floor(Math.random() * open.length)], age: 0, ph: rand(0, 6), col: Math.random() < 0.5 ? PAL.lilac : PAL.rose, dir: 1 });
    S.visT = rand(7, 11);
  }
  for (let i = S.visitors.length - 1; i >= 0; i--) {
    const v = S.visitors[i]; v.age += dt; let tx, ty;
    if (v.age < 10) { tx = plotX(v.i) + Math.cos(v.age * 0.7 + v.ph) * G.u; ty = G.potY - HGT[3] * G.H - G.u * 0.9 + Math.sin(v.age * 1.1 + v.ph) * G.u * 0.4; }
    else { tx = v.out; ty = G.H * 0.3; }
    const dx = tx - v.x, dy = ty - v.y, d = Math.hypot(dx, dy) || 1, sp = Math.min(d * 1.5, G.W * 0.09) * dt;
    v.x += dx / d * sp; v.y += dy / d * sp; if (Math.abs(dx) > 4) v.dir = dx > 0 ? 1 : -1;
    if (v.age > 10 && Math.abs(v.x - v.out) < 30) S.visitors.splice(i, 1);
  }

  api.hud({ Blooms: `${S.blooms}/${N}`, Time: Math.max(0, Math.ceil(DUR - t)) });
  if (t >= DUR) {
    const b = S.blooms, r = S.rainbows;
    api.end(S.grown + r, `You grew ${b} flower${b === 1 ? '' : 's'} and made ${r} rainbow${r === 1 ? '' : 's'}.`, b >= 4 ? 3 : b >= 2 ? 2 : 1);
  }
}

// ---------- static scenery ----------
function drawSky(g, W, H) {
  g.fillStyle = PAL.dusk; g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, 0, H * 0.85); gr.addColorStop(0, 'rgba(142,201,240,0.05)'); gr.addColorStop(1, 'rgba(142,201,240,0.5)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const hill = (cx, cy, rx, ry, a) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fillStyle = PAL.leaf; g.fill(); g.fillStyle = SHADE + a + ')'; g.fill(); };
  hill(W * 0.22, H * 0.95, W * 0.42, H * 0.3, 0.5); hill(W * 0.8, H * 0.98, W * 0.46, H * 0.36, 0.42); hill(W * 0.5, H * 1.02, W * 0.4, H * 0.26, 0.32);
}
function drawSunset(g, W, H) {
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(196,181,245,0.3)'); gr.addColorStop(0.45, 'rgba(242,156,163,0.38)'); gr.addColorStop(0.8, 'rgba(255,185,150,0.55)'); gr.addColorStop(1, 'rgba(255,185,150,0.25)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
function drawGround(g, W, H) {
  layout({ W, H });
  g.fillStyle = SOIL; g.beginPath(); g.moveTo(0, H); g.lineTo(0, G.groundY);
  for (let i = 1; i <= 8; i++) g.quadraticCurveTo(W * (i - 0.5) / 8, G.groundY - H * 0.012 * (i % 2 ? 1 : -0.4), W * i / 8, G.groundY);
  g.lineTo(W, H); g.closePath(); g.fill();
  g.strokeStyle = PAL.leaf; g.globalAlpha = 0.55; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, G.groundY);
  for (let i = 1; i <= 8; i++) g.quadraticCurveTo(W * (i - 0.5) / 8, G.groundY - H * 0.012 * (i % 2 ? 1 : -0.4), W * i / 8, G.groundY);
  g.stroke(); g.globalAlpha = 1;
  for (let i = 0; i < N; i++) {
    const x = plotX(i), w = G.potW / 2, y = G.potY, h = G.potH, rim = h * 0.24;
    g.fillStyle = POT; g.beginPath(); g.moveTo(x - w * 0.88, y + rim * 0.6); g.lineTo(x + w * 0.88, y + rim * 0.6); g.lineTo(x + w * 0.66, y + h - 8);
    g.quadraticCurveTo(x + w * 0.64, y + h, x + w * 0.56, y + h); g.lineTo(x - w * 0.56, y + h); g.quadraticCurveTo(x - w * 0.64, y + h, x - w * 0.66, y + h - 8); g.closePath(); g.fill();
    g.fillStyle = SHADE + '0.16)'; g.fillRect(x - w * 0.88, y + rim, w * 1.76, rim * 0.5);
    g.fillStyle = PAL.peach; g.beginPath(); g.roundRect(x - w, y, w * 2, rim, rim / 2); g.fill();
    g.fillStyle = SOIL; g.beginPath(); g.ellipse(x, y + rim * 0.15, w * 0.82, rim * 0.32, 0, 0, TAU); g.fill();
  }
}

// ---------- moving things ----------
function face(g, r, lookY = 0) {   // two eyes and a small smile, centred on the origin
  g.fillStyle = PAL.night; g.beginPath(); g.arc(-r * 0.36, lookY - r * 0.1, r * 0.11, 0, TAU); g.arc(r * 0.36, lookY - r * 0.1, r * 0.11, 0, TAU); g.fill();
  g.strokeStyle = PAL.night; g.lineWidth = Math.max(1.5, r * 0.1); g.lineCap = 'round'; g.beginPath(); g.arc(0, lookY + r * 0.08, r * 0.3, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();
}
function leaf(g, x, y, len, ang) { g.save(); g.translate(x, y); g.rotate(ang); g.beginPath(); g.ellipse(len / 2, 0, len / 2, len * 0.24, 0, 0, TAU); g.fill(); g.restore(); }
function drawPlant(g, p, i, now, glow) {
  const x = plotX(i), y0 = G.potY + G.potH * 0.04, u = G.u, kind = KINDS[i], k = clamp((now - p.popAt) / 520, 0, 1), pop = ease.back(k);
  if (p.stage === 0) {   // a seed tucked into the soil
    g.fillStyle = PAL.butter; g.beginPath(); g.ellipse(x, y0 - u * 0.12 * pop, u * 0.26 * pop, u * 0.18 * pop, -0.3, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(x - u * 0.08, y0 - u * 0.17 * pop, u * 0.05 * pop, 0, TAU); g.fill(); return;
  }
  const h = lerp(HGT[p.stage - 1], HGT[p.stage], pop) * G.H, sway = Math.sin(now / 1700 + i * 1.3) * h * 0.09, tx = x + sway, ty = y0 - h;
  if (glow > 0 && p.stage === 3) { g.fillStyle = PAL.butter; g.globalAlpha = glow * (0.1 + 0.03 * Math.sin(now / 900 + i)); for (const r of [1.6, 1.25, 0.95]) { g.beginPath(); g.arc(tx, ty, u * r, 0, TAU); g.fill(); } g.globalAlpha = 1; }
  g.strokeStyle = PAL.leaf; g.lineWidth = u * 0.13; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x, y0 - h * 0.6, tx, ty); g.stroke();
  g.fillStyle = PAL.leaf; const ll = u * (0.3 + p.stage * 0.12), ly = y0 - h * (p.stage === 1 ? 0.9 : 0.42), lx = x + sway * 0.3;
  leaf(g, lx, ly, ll, -0.5); leaf(g, lx, ly, ll, Math.PI + 0.5);
  if (p.stage === 2) {   // closed bud
    g.fillStyle = kind.col; g.beginPath(); g.ellipse(tx, ty - u * 0.12, u * 0.2 * pop, u * 0.28 * pop, sway * 0.01, 0, TAU); g.fill();
    g.fillStyle = PAL.leaf; g.beginPath(); g.arc(tx, ty + u * 0.02, u * 0.17, 0, Math.PI); g.fill();
  } else if (p.stage === 3) {   // open flower with a face that looks up
    const R = u * 0.6 * pop; g.save(); g.translate(tx, ty); g.rotate(sway * 0.012); g.fillStyle = kind.col;
    for (let j = 0; j < kind.petals; j++) { g.rotate(TAU / kind.petals); g.beginPath(); g.ellipse(0, -R * 0.78, R * (2.1 / kind.petals + 0.1), R * 0.5, 0, 0, TAU); g.fill(); }
    g.fillStyle = kind.mid; g.beginPath(); g.arc(0, 0, R * 0.52, 0, TAU); g.fill();
    face(g, R * 0.5, -R * 0.07); g.restore();
  }
}
function drawMeter(g, x, y, r, v, col, drop, now) {
  const s = v >= 1 ? 1 + 0.07 * Math.sin(now / 260) : 1; g.save(); g.translate(x, y); g.scale(s, s); g.beginPath();
  if (drop) { g.moveTo(0, -r * 1.35); g.bezierCurveTo(r * 0.5, -r * 0.6, r, -r * 0.1, r, r * 0.25); g.arc(0, r * 0.25, r, 0, Math.PI); g.bezierCurveTo(-r, -r * 0.1, -r * 0.5, -r * 0.6, 0, -r * 1.35); }
  else g.arc(0, 0, r, 0, TAU);
  g.fillStyle = SHADE + '0.5)'; g.fill(); g.save(); g.clip();
  const top = drop ? -r * 1.35 : -r, bot = drop ? r * 1.25 : r; g.fillStyle = col; g.fillRect(-r, lerp(bot, top, v), r * 2, bot - top); g.restore();
  g.strokeStyle = PAL.ink; g.globalAlpha = 0.85; g.lineWidth = 2; g.stroke(); g.restore();
}
function drawCloud(g, c, x, y, now) {
  const u = G.u; g.save(); g.translate(x, y + Math.sin(now / 900) * u * 0.06); g.globalAlpha = 0.62 + 0.38 * c.a;
  g.fillStyle = PAL.ink; g.beginPath(); g.arc(-u * 0.62, u * 0.12, u * 0.42, 0, TAU); g.arc(-u * 0.12, -u * 0.2, u * 0.56, 0, TAU); g.arc(u * 0.55, u * 0.05, u * 0.46, 0, TAU);
  g.roundRect(-u * 1.02, u * 0.02, u * 2.02, u * 0.52, u * 0.26); g.fill();
  g.strokeStyle = PAL.mint; g.lineWidth = u * 0.12; g.lineCap = 'round'; g.beginPath(); g.moveTo(-u * 0.7, u * 0.54); g.lineTo(u * 0.7, u * 0.54); g.stroke();
  g.translate(0, u * 0.12); face(g, u * 0.5); g.restore();
}
function drawSun(g, s, x, y, now) {
  const u = G.u; g.save(); g.translate(x, y + Math.sin(now / 1100 + 2) * u * 0.06); g.globalAlpha = 0.62 + 0.38 * s.a;
  g.strokeStyle = PAL.peach; g.lineWidth = u * 0.15; g.lineCap = 'round'; g.save(); g.rotate(now / 7000); g.beginPath();
  for (let i = 0; i < 8; i++) { g.rotate(TAU / 8); g.moveTo(0, -u * 0.8); g.lineTo(0, -u * 1.02); } g.stroke(); g.restore();
  g.fillStyle = PAL.butter; g.beginPath(); g.arc(0, 0, u * 0.6, 0, TAU); g.fill(); face(g, u * 0.5); g.restore();
}
function drawVisitor(g, v, now) {
  const u = G.u * 0.2; g.save(); g.translate(v.x, v.y + Math.sin(now / 400 + v.ph) * 3); g.scale(v.dir, 1);
  if (v.bee) {
    g.fillStyle = 'rgba(246,241,231,0.75)'; g.beginPath(); g.ellipse(-u * 0.2, -u * 0.9, u * 0.6, u * (0.5 + 0.25 * Math.sin(now / 70)), -0.4, 0, TAU); g.fill();
    g.fillStyle = PAL.butter; g.beginPath(); g.ellipse(0, 0, u * 1.1, u * 0.75, 0, 0, TAU); g.fill();
    g.strokeStyle = PAL.night; g.lineWidth = u * 0.3; g.beginPath(); g.moveTo(-u * 0.3, -u * 0.6); g.lineTo(-u * 0.3, u * 0.6); g.moveTo(u * 0.3, -u * 0.6); g.lineTo(u * 0.3, u * 0.6); g.stroke();
  } else {
    const f = 0.55 + 0.45 * Math.abs(Math.sin(now / 320 + v.ph)); g.fillStyle = v.col;
    g.beginPath(); g.ellipse(-u * 0.75 * f, -u * 0.4, u * 0.8 * f, u, 0, 0, TAU); g.ellipse(u * 0.75 * f, -u * 0.4, u * 0.8 * f, u, 0, 0, TAU); g.fill();
    g.strokeStyle = PAL.night; g.lineWidth = u * 0.3; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -u * 0.9); g.lineTo(0, u * 0.6); g.stroke();
  }
  g.restore();
}

function draw(api, g) {
  layout(api); const now = api.time, { W, H } = api, u = G.u, cloud = S.cloud, sun = S.sun;
  if (api.phase === 'count') moveIcons(api, 1 / 60);   // let players find their cloud and sun before the clock starts
  const fade = fadeOf(S.t), sunset = ease.inOut((S.t - (DUR - CLOSE)) / CLOSE);
  const cam = api.drawCamera(0.6); if (!cam) api.layer('sr-sky', drawSky);
  if (sunset > 0) { g.globalAlpha = sunset * (cam ? 0.7 : 1); api.layer('sr-sunset', drawSunset); g.globalAlpha = 1; }

  if (sun.a * fade > 0.02) {   // beam: two flat translucent wedges
    g.fillStyle = PAL.butter;
    for (const [wt, wb, a] of [[0.5, 0.5, 0.13], [0.3, 0.3, 0.1]]) {
      g.globalAlpha = a * sun.a * fade; g.beginPath(); g.moveTo(sun.x - u * wt, sun.y); g.lineTo(sun.x + u * wt, sun.y); g.lineTo(sun.x + G.sp * wb, G.potY); g.lineTo(sun.x - G.sp * wb, G.potY); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
  }
  if (api.mode === 'camera') for (const p of api.players) api.drawBuddy(p);
  api.layer('sr-ground', drawGround);

  if (S.rb.a > 0) {   // rainbow over the shared pot
    const x = plotX(S.rb.i), r0 = Math.min(G.sp * 0.5, H * 0.24), a = ease.out(S.rb.a); g.lineWidth = u * 0.11; g.lineCap = 'round'; g.globalAlpha = 0.8 * a;
    for (let j = 0; j < BANDS.length; j++) { g.strokeStyle = BANDS[j]; g.beginPath(); g.arc(x, G.potY, r0 - j * u * 0.11, Math.PI, Math.PI * (1 + a)); g.stroke(); }
    g.globalAlpha = 1;
  }
  for (let i = 0; i < N; i++) {
    const p = S.plots[i]; if (!p.seeded) continue;
    drawPlant(g, p, i, now, sunset);
    if (p.stage < 3) {
      const my = G.potY + G.potH * 0.6, r = G.potH * 0.2;
      drawMeter(g, plotX(i) - G.potW * 0.2, my, r * 0.85, p.water, PAL.sky, true, now); drawMeter(g, plotX(i) + G.potW * 0.2, my, r, p.light, PAL.butter, false, now);
    }
  }
  if (S.drops.length) {
    g.fillStyle = PAL.sky; g.globalAlpha = 0.85 * Math.max(fade, 0.3); g.beginPath();
    for (const d of S.drops) { g.moveTo(d.x + u * 0.07, d.y); g.ellipse(d.x, d.y, u * 0.07, u * 0.15, 0, 0, TAU); }
    g.fill(); g.globalAlpha = 1;
  }
  for (const v of S.visitors) drawVisitor(g, v, now);
  // When the two meet over one pot, nudge the drawings apart so both faces stay visible (the rules use the true positions).
  let vx = sun.x - cloud.x + u * 0.3, vy = sun.y - cloud.y - u * 0.4; const vd = Math.hypot(vx, vy) || 1, push = Math.max(0, u * 2.1 - Math.hypot(sun.x - cloud.x, sun.y - cloud.y)) / 2;
  vx *= push / vd; vy *= push / vd; const cx = cloud.x - vx, cy = cloud.y - vy, sx = sun.x + vx, sy = sun.y + vy;
  drawSun(g, sun, sx, sy, now); drawCloud(g, cloud, cx, cy, now);
  if (S.t < 7) {   // name the roles for the first few seconds
    g.globalAlpha = clamp(7 - S.t, 0, 1) * 0.9; g.font = `600 ${Math.round(u * 0.42)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = PAL.mint; g.fillText('rain', cx - (push > 0 ? u : 0), cy - u * 1.15); g.fillStyle = PAL.peach; g.fillText('light', sx + (push > 0 ? u : 0), sy - u * 1.4); g.globalAlpha = 1;
  }
  if (api.mode === 'mouse') for (const h of api.hands()) api.drawHand(h, h.color, 0.6);
}

runGame({
  id: 'sun-and-rain', title: 'Sun and Rain', numPoses: 2, minPlayers: 1, mouse: true,
  how: 'The cloud brings rain and the sun brings light. Give every seed both and it grows into a flower. Hold the cloud and the sun over the same pot to make a rainbow.',
  note: 'Best with two people side by side: the one on the left is the cloud, the one on the right is the sun. One person can do both, with the left hand for the cloud and the right hand for the sun. Video never leaves this computer.',
  start(api) {
    layout(api);
    const icon = x => ({ x, y: G.restY, tx: x, ty: G.restY, on: false, lost: 2, a: 0, goal: -1 });
    S = { t: 0, grown: 0, blooms: 0, rainbows: 0, drops: [], dropT: 0, visitors: [], visT: 4, rb: { i: 0, a: 0, counted: false },
      cloud: icon(api.W * 0.1), sun: icon(api.W * 0.9),
      plots: SEED_AT.map(at => ({ seeded: at === 0, stage: 0, water: 0, light: 0, popAt: api.time })) };
    api.hud({ Blooms: `0/${N}`, Time: DUR });
  },
  update, draw,
});

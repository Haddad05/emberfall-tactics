// render.js — all drawing for EMBERFALL TACTICS: isometric 2.5D battlefield with
// extruded terrain, procedural unit figures (8 hero silhouettes, 10 ashen horrors),
// Ember Spirit flames, particles, damage floaters, and the full HUD — turn-order
// bar, unit card with skill buttons, damage forecast, minimap and combat log.
// Menu, briefing, victory and help screens live here too. No image assets:
// every pixel is canvas vector art, so the game is fully offline.

import { CLASSES, ENEMIES, SKILLS, ENEMY_SKILLS, DIFFICULTIES, CHAPTERS, FEATS, HEROES, TERRAIN, EMBER, levelFromXp } from './data.js';
import { GRID_W, GRID_H, terrainAt, unitAt, activeUnit, turnOrderPreview, forecast, emberAtkBonus, secondaryStatus } from './engine.js';
import { hash2, clamp, lerp } from './util.js';

export const VIEW_W = 1280, VIEW_H = 720;
const TILE_W = 80, TILE_H = 40, ORIGIN_X = 640, ORIGIN_Y = 158;

/** Isometric projection: grid tile -> screen centre of its top face. */
export function tileToScreen(gx, gy) {
  return { x: ORIGIN_X + (gx - gy) * (TILE_W / 2), y: ORIGIN_Y + (gx + gy) * (TILE_H / 2) };
}
/** Inverse projection for mouse picking; returns rounded tile or null. */
export function screenToTile(mx, my) {
  const dx = (mx - ORIGIN_X) / (TILE_W / 2);
  const dy = (my - ORIGIN_Y) / (TILE_H / 2);
  const gx = Math.round((dx + dy) / 2), gy = Math.round((dy - dx) / 2);
  return gx >= 0 && gy >= 0 && gx < GRID_W && gy < GRID_H ? { x: gx, y: gy } : null;
}

// ---------------------------------------------------------------- primitives
function panel(ctx, x, y, w, h, fill = 'rgba(18,14,20,0.88)', stroke = 'rgba(232,176,75,0.45)') {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(ctx, str, x, y, size = 14, color = '#f3e9d2', align = 'left', weight = '600', font = 'Georgia, serif') {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function wrapText(ctx, str, x, y, maxW, size = 14, color = '#e8dcc0', lineH = 19, align = 'left') {
  ctx.font = `500 ${size}px Georgia, serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) {
      text(ctx, line.trim(), x, yy, size, color, align, '500');
      yy += lineH; line = '';
    }
    line += word + ' ';
  }
  if (line.trim()) text(ctx, line.trim(), x, yy, size, color, align, '500');
  return yy + lineH;
}
function button(ctx, app, id, x, y, w, h, label, opts = {}) {
  const hover = app.mouse.x >= x && app.mouse.x <= x + w && app.mouse.y >= y && app.mouse.y <= y + h;
  const disabled = opts.disabled;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8);
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (disabled) { grad.addColorStop(0, '#3a3540'); grad.addColorStop(1, '#2a2630'); }
  else if (opts.primary) { grad.addColorStop(0, hover ? '#ffb03c' : '#e8842c'); grad.addColorStop(1, hover ? '#e86a1c' : '#c4521a'); }
  else { grad.addColorStop(0, hover ? '#4a3a52' : '#372b40'); grad.addColorStop(1, hover ? '#372b40' : '#2a2133'); }
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = opts.active ? '#ffd76a' : 'rgba(232,176,75,0.55)';
  ctx.lineWidth = opts.active ? 2.5 : 1.2; ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + (opts.sub ? -8 : 0), opts.size || 15,
    disabled ? '#8a8296' : opts.primary ? '#fff6e0' : '#f3e9d2', 'center', '700');
  if (opts.sub) text(ctx, opts.sub, x + w / 2, y + h / 2 + 11, 11, disabled ? '#6e6878' : '#d8c9a8', 'center', '500');
  if (!disabled) app.buttons.push({ id, x, y, w, h, data: opts.data });
  return hover;
}
function hpBar(ctx, x, y, w, hp, maxHp, shield = 0) {
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.beginPath(); ctx.roundRect(x - 1, y - 1, w + 2, 8, 3); ctx.fill();
  const frac = clamp(hp / maxHp, 0, 1);
  ctx.fillStyle = frac > 0.5 ? '#7ed957' : frac > 0.25 ? '#ffb03c' : '#ff5d5d';
  if (frac > 0) { ctx.beginPath(); ctx.roundRect(x, y, w * frac, 6, 3); ctx.fill(); }
  if (shield > 0) {
    ctx.fillStyle = '#a8e8ff';
    ctx.beginPath(); ctx.roundRect(x + w * frac, y, Math.min(w * (shield / maxHp), w * (1 - frac)), 6, 3); ctx.fill();
  }
}

// ---------------------------------------------------------------- backdrop
/** Volcanic dusk backdrop: gradient sky, burning tower, mountain silhouettes,
 *  drifting ash — shared by menu and battle so the world feels continuous. */
export function drawBackdrop(ctx, time, chapterIndex = 0) {
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  sky.addColorStop(0, '#1a1026');
  sky.addColorStop(0.45, '#3d1a2e');
  sky.addColorStop(0.75, '#6e2a24');
  sky.addColorStop(1, '#2a1418');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Ember moon.
  const moon = ctx.createRadialGradient(1080, 105, 8, 1080, 105, 120);
  moon.addColorStop(0, 'rgba(255,214,150,0.95)');
  moon.addColorStop(0.25, 'rgba(255,160,80,0.55)');
  moon.addColorStop(1, 'rgba(255,120,60,0)');
  ctx.fillStyle = moon; ctx.fillRect(920, 0, 320, 280);
  ctx.beginPath(); ctx.arc(1080, 105, 34, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd9a0'; ctx.fill();
  ctx.beginPath(); ctx.arc(1066, 96, 30, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(61,26,46,0.85)'; ctx.fill();
  // Mountain ridges.
  for (const [baseY, amp, color, salt] of [[430, 130, '#2c1830', 3], [500, 90, '#221222', 7]]) {
    ctx.beginPath(); ctx.moveTo(0, VIEW_H);
    for (let x = 0; x <= VIEW_W; x += 40) {
      const h = hash2(x / 40, salt) * amp + Math.sin(x * 0.008 + salt) * amp * 0.35;
      ctx.lineTo(x, baseY - h);
    }
    ctx.lineTo(VIEW_W, VIEW_H); ctx.closePath();
    ctx.fillStyle = color; ctx.fill();
  }
  // The tower of fire, far left — what the Emberwatch defends.
  drawTower(ctx, 96, 470, time);
  // Lava glow at the horizon.
  const glow = ctx.createLinearGradient(0, 470, 0, VIEW_H);
  glow.addColorStop(0, 'rgba(255,110,40,0.20)');
  glow.addColorStop(1, 'rgba(255,80,30,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 470, VIEW_W, VIEW_H - 470);
  drawAsh(ctx, time);
}

function drawTower(ctx, x, baseY, time) {
  ctx.fillStyle = '#1c1220';
  ctx.beginPath();
  ctx.moveTo(x - 34, baseY); ctx.lineTo(x - 20, baseY - 250); ctx.lineTo(x + 20, baseY - 250);
  ctx.lineTo(x + 34, baseY); ctx.closePath(); ctx.fill();
  ctx.fillRect(x - 28, baseY - 268, 56, 20);
  for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * 20 - 5, baseY - 284, 10, 18);
  // Lit windows.
  for (let i = 0; i < 7; i++) {
    const wy = baseY - 40 - i * 30, wx = x + (hash2(i, 11) - 0.5) * 26;
    ctx.fillStyle = `rgba(255,${170 + Math.floor(hash2(i, 12) * 50)},80,${0.75 + Math.sin(time * 3 + i) * 0.2})`;
    ctx.fillRect(wx - 3, wy, 6, 9);
  }
  // The great flame on top.
  drawFlame(ctx, x, baseY - 292, 30 + Math.sin(time * 5) * 4, time, 1);
}

/** Layered teardrop flame with a bright core — ember spirits, tower, vents. */
export function drawFlame(ctx, x, y, size, time, alpha = 1) {
  const flick = Math.sin(time * 9 + x * 0.1) * 0.12;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  const layers = [['rgba(255,90,30,0.55)', 1], ['rgba(255,160,50,0.75)', 0.68], ['rgba(255,230,160,0.95)', 0.38]];
  for (const [color, s] of layers) {
    const h = size * 2.1 * s, w = size * s;
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x - w * 0.7, y - h * 0.55, x + flick * size, y - h);
    ctx.quadraticCurveTo(x + w * 0.7, y - h * 0.55, x + w, y);
    ctx.quadraticCurveTo(x, y + size * 0.25, x - w, y);
    ctx.fillStyle = color; ctx.fill();
  }
  ctx.restore();
}

function drawAsh(ctx, time) {
  ctx.save();
  for (let i = 0; i < 70; i++) {
    const speed = 12 + hash2(i, 21) * 26;
    const x = (hash2(i, 22) * VIEW_W + time * speed * 0.6) % VIEW_W;
    const y = (hash2(i, 23) * VIEW_H + time * speed) % VIEW_H;
    const ember = hash2(i, 24) > 0.72;
    ctx.fillStyle = ember ? `rgba(255,${140 + Math.floor(hash2(i, 25) * 80)},60,${0.5 + Math.sin(time * 4 + i) * 0.3})`
      : 'rgba(220,205,190,0.35)';
    ctx.beginPath(); ctx.arc(x, y, ember ? 1.8 : 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- terrain
function diamond(ctx, cx, cy, w = TILE_W, h = TILE_H) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - h / 2); ctx.lineTo(cx + w / 2, cy);
  ctx.lineTo(cx, cy + h / 2); ctx.lineTo(cx - w / 2, cy);
  ctx.closePath();
}

const TILE_COLORS = {
  '.': ['#5a4638', '#4a382c'], 'F': ['#3d4a34', '#2f3a29'], '~': ['#2a5a6e', '#1f4557'],
  '#': ['#6e6258', '#574c44'], '^': ['#7a5a40', '#63482f'], '=': ['#8a7a66', '#71614e'],
  '*': ['#6e3428', '#572820'],
};

/** One isometric tile: extruded sides, top face, deterministic decoration,
 *  terrain props (charwood trees, ruin walls, vents, meltwater shimmer). */
function drawTile(ctx, state, gx, gy, time) {
  const glyph = state.grid[gy][gx];
  const { x, y } = tileToScreen(gx, gy);
  const lift = glyph === '^' ? 10 : 0;
  const topY = y - lift;
  const [light, dark] = TILE_COLORS[glyph];
  // Extruded sides give the board its 2.5D slab look.
  const depth = 14 + lift;
  ctx.beginPath();
  ctx.moveTo(x - TILE_W / 2, topY); ctx.lineTo(x, topY + TILE_H / 2);
  ctx.lineTo(x, topY + TILE_H / 2 + depth); ctx.lineTo(x - TILE_W / 2, topY + depth);
  ctx.closePath(); ctx.fillStyle = shade(dark, 0.55); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + TILE_W / 2, topY); ctx.lineTo(x, topY + TILE_H / 2);
  ctx.lineTo(x, topY + TILE_H / 2 + depth); ctx.lineTo(x + TILE_W / 2, topY + depth);
  ctx.closePath(); ctx.fillStyle = shade(dark, 0.75); ctx.fill();
  // Top face with checker variation.
  diamond(ctx, x, topY);
  const grad = ctx.createLinearGradient(x - TILE_W / 2, topY, x + TILE_W / 2, topY);
  grad.addColorStop(0, (gx + gy) % 2 ? light : shade(light, 1.09));
  grad.addColorStop(1, dark);
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(20,12,16,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  // Decoration by hash: ash drifts, cracks, pebbles, grass.
  const h1 = hash2(gx, gy, 1), h2 = hash2(gx, gy, 2), h3 = hash2(gx, gy, 3);
  if (glyph === '.') {
    ctx.fillStyle = 'rgba(232,220,200,0.16)';
    ctx.beginPath(); ctx.ellipse(x + (h1 - 0.5) * 34, topY + (h2 - 0.5) * 14, 9 + h3 * 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    if (h3 > 0.55) { // glowing crack
      ctx.strokeStyle = `rgba(255,120,40,${0.35 + Math.sin(time * 2.4 + gx * 2 + gy) * 0.2})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x - 14 + h1 * 10, topY + 3);
      ctx.lineTo(x - 2, topY - 2 + h2 * 5);
      ctx.lineTo(x + 10 + h3 * 8, topY + 2);
      ctx.stroke();
    }
  } else if (glyph === '~') {
    ctx.strokeStyle = `rgba(168,232,255,${0.35 + Math.sin(time * 2.2 + gx + gy * 1.7) * 0.18})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const wy = topY - 6 + i * 11 + Math.sin(time * 3 + gx * 2 + i) * 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 18 + h1 * 8, wy);
      ctx.quadraticCurveTo(x, wy - 4, x + 16 - h2 * 6, wy);
      ctx.stroke();
    }
  } else if (glyph === '=') {
    ctx.strokeStyle = 'rgba(40,30,22,0.55)'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 16 - 8, topY - 7); ctx.lineTo(x + i * 16 + 8, topY + 7);
      ctx.stroke();
    }
  } else if (glyph === '*') {
    drawFlame(ctx, x + (h1 - 0.5) * 16, topY + 4, 9 + Math.sin(time * 6 + gx * 3) * 2, time + gx, 0.9);
    ctx.fillStyle = 'rgba(255,110,40,0.30)';
    diamond(ctx, x, topY, TILE_W * 0.55, TILE_H * 0.55); ctx.fill();
  } else if (glyph === '^') {
    ctx.fillStyle = 'rgba(255,220,170,0.20)';
    diamond(ctx, x, topY, TILE_W * 0.5, TILE_H * 0.5); ctx.fill();
    text(ctx, '▲', x, topY - 1, 11, 'rgba(255,230,190,0.75)', 'center');
  }
}

/** Charwood trees and ruin walls stand above their tile (drawn in depth order). */
function drawTerrainProp(ctx, state, gx, gy, time) {
  const glyph = state.grid[gy][gx];
  const { x, y } = tileToScreen(gx, gy);
  if (glyph === 'F') {
    for (let i = 0; i < 3; i++) {
      const tx = x + (hash2(gx, gy, 10 + i) - 0.5) * 38;
      const ty = y + (hash2(gx, gy, 20 + i) - 0.5) * 14 + 4;
      const s = 0.75 + hash2(gx, gy, 30 + i) * 0.55;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(tx, ty + 2, 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a1c14';
      ctx.fillRect(tx - 2 * s, ty - 12 * s, 4 * s, 13 * s);
      for (let tier = 0; tier < 3; tier++) {
        const w = (17 - tier * 4.5) * s, baseY = ty - 8 * s - tier * 11 * s;
        ctx.beginPath();
        ctx.moveTo(tx - w, baseY); ctx.lineTo(tx, baseY - 17 * s); ctx.lineTo(tx + w, baseY);
        ctx.closePath();
        ctx.fillStyle = ['#24382a', '#2c4632', '#35553c'][tier]; ctx.fill();
      }
      // Ember tips — the charwood still smoulders.
      if (hash2(gx, gy, 40 + i) > 0.45) {
        ctx.fillStyle = `rgba(255,140,50,${0.6 + Math.sin(time * 3.5 + gx + i * 2) * 0.35})`;
        ctx.beginPath(); ctx.arc(tx, ty - 42 * s, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (glyph === '#') {
    const h = 34 + hash2(gx, gy, 5) * 14;
    // Extruded ruined block.
    ctx.beginPath();
    ctx.moveTo(x - 30, y - 8); ctx.lineTo(x, y - 23); ctx.lineTo(x, y - 23 - h); ctx.lineTo(x - 30, y - 8 - h);
    ctx.closePath(); ctx.fillStyle = '#4c423a'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 30, y - 8); ctx.lineTo(x, y - 23); ctx.lineTo(x, y - 23 - h); ctx.lineTo(x + 30, y - 8 - h);
    ctx.closePath(); ctx.fillStyle = '#5d5148'; ctx.fill();
    diamond(ctx, x, y - 15 - h, 60, 30);
    ctx.fillStyle = '#776a5e'; ctx.fill();
    ctx.strokeStyle = 'rgba(20,14,10,0.6)'; ctx.stroke();
    // Cracks and a fallen chunk.
    ctx.strokeStyle = 'rgba(30,22,18,0.7)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + 8, y - 20 - h); ctx.lineTo(x + 14, y - 8 - h * 0.5); ctx.lineTo(x + 6, y - 14);
    ctx.stroke();
    ctx.fillStyle = '#574c44';
    ctx.beginPath(); ctx.ellipse(x - 22, y + 8, 8, 4.5, 0.4, 0, Math.PI * 2); ctx.fill();
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round((n >> 16) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------- units
/** Procedural unit figure: cloak body, head, class weapon and enemy traits
 *  (horns, wings, ghost fade, brute bulk) so every class reads by silhouette.
 *  (x, y) is the ground point; s scales the ~64px-tall figure. */
export function drawUnitFigure(ctx, unit, x, y, s, time, opts = {}) {
  const hero = unit.side === 'hero';
  const def = hero ? CLASSES[unit.type] : ENEMIES[unit.type];
  const scale = s * (hero ? 1 : def.scale || 1);
  const bob = Math.sin(time * 3.2 + unit.id * 1.7) * 1.6 * s;
  const lunge = unit.lungeT > 0 ? Math.sin(clamp(unit.lungeT, 0, 1) * Math.PI) * 14 * unit.facing * s : 0;
  const cx = x + lunge;
  const groundY = y;
  const bodyY = groundY - 26 * scale + bob;
  const flash = unit.flashT > 0;
  ctx.save();
  if (unit.ascended) { // Ashen Ascension aura: a burning ring under Vaelgor
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const aura = ctx.createRadialGradient(x, groundY, 4, x, groundY, 58 * s);
    aura.addColorStop(0, 'rgba(255,130,40,0.55)'); aura.addColorStop(1, 'rgba(255,80,30,0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.ellipse(x, groundY, 58 * s, 27 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,190,90,${0.75 + Math.sin(time * 6) * 0.25})`; ctx.lineWidth = 2.4 * s;
    ctx.beginPath(); ctx.ellipse(x, groundY + 2 * s, 34 * scale, 15 * s, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  if (def.ghost) ctx.globalAlpha = 0.82;
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  // Ground shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath(); ctx.ellipse(x, groundY + 3 * s, 17 * scale, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
  const main = flash ? '#ffffff' : def.color;
  const cloak = hero ? def.cloak : shade(def.color, 0.45);
  // Wings behind the body (whelp, lancer's phoenix mantle, warlord).
  if (unit.type === 'whelp' || unit.type === 'lancer' || unit.type === 'warlord') {
    const flap = Math.sin(time * 6 + unit.id) * 5 * s;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, bodyY - 8 * scale);
      ctx.quadraticCurveTo(cx + dir * 30 * scale, bodyY - 30 * scale - flap, cx + dir * 38 * scale, bodyY - 12 * scale - flap);
      ctx.quadraticCurveTo(cx + dir * 22 * scale, bodyY - 8 * scale, cx + dir * 26 * scale, bodyY + 4 * scale);
      ctx.quadraticCurveTo(cx + dir * 12 * scale, bodyY + 2 * scale, cx, bodyY + 6 * scale);
      ctx.closePath();
      ctx.fillStyle = unit.type === 'lancer' ? 'rgba(255,110,50,0.75)' : shade(def.color, 0.6);
      ctx.fill();
    }
  }
  // Cloak / body: a tapered robe with a lit front.
  ctx.beginPath();
  ctx.moveTo(cx - 13 * scale, groundY - 2 * s + bob * 0.3);
  ctx.quadraticCurveTo(cx - 15 * scale, bodyY - 6 * scale, cx - 8 * scale, bodyY - 16 * scale);
  ctx.lineTo(cx + 8 * scale, bodyY - 16 * scale);
  ctx.quadraticCurveTo(cx + 15 * scale, bodyY - 6 * scale, cx + 13 * scale, groundY - 2 * s + bob * 0.3);
  ctx.quadraticCurveTo(cx, groundY + 3 * s, cx - 13 * scale, groundY - 2 * s + bob * 0.3);
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(cx - 14 * scale, bodyY, cx + 14 * scale, bodyY);
  bodyGrad.addColorStop(0, shade(cloak.startsWith('#') ? cloak : '#444444', 0.8));
  bodyGrad.addColorStop(0.5, cloak);
  bodyGrad.addColorStop(1, shade(cloak.startsWith('#') ? cloak : '#444444', 1.25));
  ctx.fillStyle = flash ? '#ffffff' : bodyGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(15,8,12,0.65)'; ctx.lineWidth = 1.4 * s; ctx.stroke();
  // Chest emblem / armour plate in the class colour.
  ctx.beginPath();
  ctx.moveTo(cx - 7 * scale, bodyY - 15 * scale);
  ctx.lineTo(cx + 7 * scale, bodyY - 15 * scale);
  ctx.lineTo(cx + 4.5 * scale, bodyY + 2 * scale);
  ctx.lineTo(cx - 4.5 * scale, bodyY + 2 * scale);
  ctx.closePath();
  ctx.fillStyle = main; ctx.fill();
  ctx.strokeStyle = 'rgba(15,8,12,0.5)'; ctx.stroke();
  if (hero) { // ember gem at the throat
    ctx.fillStyle = `rgba(255,${150 + Math.floor(Math.sin(time * 4 + unit.id) * 50)},60,1)`;
    ctx.beginPath(); ctx.arc(cx, bodyY - 11 * scale, 2.6 * scale, 0, Math.PI * 2); ctx.fill();
  }
  // Head.
  const headY = bodyY - 24 * scale;
  ctx.beginPath(); ctx.arc(cx, headY, 8.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = flash ? '#ffffff' : hero ? '#f0c8a0' : shade(def.color, 1.15);
  ctx.fill(); ctx.strokeStyle = 'rgba(15,8,12,0.6)'; ctx.stroke();
  if (hero) {
    // Hood / hair arc in cloak colour + class headgear.
    ctx.beginPath(); ctx.arc(cx, headY - 1.5 * scale, 8.5 * scale, Math.PI * 0.95, Math.PI * 2.05);
    ctx.lineTo(cx + 8.5 * scale, headY - 2 * scale);
    ctx.quadraticCurveTo(cx, headY - 7 * scale, cx - 8.5 * scale, headY - 2 * scale);
    ctx.closePath(); ctx.fillStyle = def.cloak; ctx.fill();
    if (unit.type === 'knight' || unit.type === 'lancer') { // plume
      ctx.strokeStyle = main; ctx.lineWidth = 3.4 * scale; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, headY - 8 * scale);
      ctx.quadraticCurveTo(cx - unit.facing * 8 * scale, headY - 15 * scale, cx - unit.facing * 15 * scale, headY - 9 * scale);
      ctx.stroke();
    }
    if (unit.type === 'cleric') { // halo
      ctx.strokeStyle = `rgba(255,226,140,${0.75 + Math.sin(time * 3) * 0.2})`;
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath(); ctx.ellipse(cx, headY - 13 * scale, 8 * scale, 3 * scale, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (unit.type === 'pyromancer') { // tall hat
      ctx.beginPath();
      ctx.moveTo(cx - 9 * scale, headY - 5 * scale);
      ctx.quadraticCurveTo(cx + 2 * scale, headY - 26 * scale, cx + 9 * scale, headY - 30 * scale);
      ctx.quadraticCurveTo(cx + 6 * scale, headY - 16 * scale, cx + 9 * scale, headY - 5 * scale);
      ctx.closePath(); ctx.fillStyle = def.cloak; ctx.fill();
      ctx.fillStyle = main;
      ctx.beginPath(); ctx.ellipse(cx, headY - 5 * scale, 11 * scale, 3.2 * scale, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Class headgear: knight helm + visor, archer hood point, scout mask,
    // smith goggles, spearwarden crest, lancer wing-fins, cleric sun disc.
    if (unit.type === 'knight') {
      ctx.beginPath(); ctx.arc(cx, headY - 1 * scale, 9 * scale, Math.PI, Math.PI * 2); ctx.closePath();
      ctx.fillStyle = '#c8ccd4'; ctx.fill(); ctx.strokeStyle = 'rgba(15,8,12,0.6)'; ctx.stroke();
      ctx.fillStyle = '#2a2430'; ctx.fillRect(cx + unit.facing * 1 * scale - 1 * scale, headY - 2.6 * scale, 7 * scale, 2.2 * scale);
    } else if (unit.type === 'archer') {
      ctx.beginPath();
      ctx.moveTo(cx - 9 * scale, headY - 3 * scale);
      ctx.quadraticCurveTo(cx - unit.facing * 14 * scale, headY - 13 * scale, cx - unit.facing * 16 * scale, headY - 4 * scale);
      ctx.quadraticCurveTo(cx - unit.facing * 8 * scale, headY - 7 * scale, cx + 8 * scale, headY - 5 * scale);
      ctx.closePath(); ctx.fillStyle = def.cloak; ctx.fill();
    } else if (unit.type === 'scout') {
      ctx.fillStyle = '#171226';
      ctx.fillRect(cx - 8.5 * scale, headY - 2.4 * scale, 17 * scale, 4.6 * scale);
    } else if (unit.type === 'smith') {
      ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 2 * scale;
      for (const dir of [-1, 1]) {
        ctx.beginPath(); ctx.arc(cx + dir * 3.6 * scale, headY - 4.6 * scale, 3 * scale, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(168,232,255,0.75)';
        ctx.beginPath(); ctx.arc(cx + dir * 3.6 * scale, headY - 4.6 * scale, 2.2 * scale, 0, Math.PI * 2); ctx.fill();
      }
    } else if (unit.type === 'spear') {
      ctx.strokeStyle = main; ctx.lineWidth = 3 * scale; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx - 7 * scale, headY - 7 * scale);
      ctx.quadraticCurveTo(cx, headY - 13 * scale, cx + 7 * scale, headY - 7 * scale); ctx.stroke();
    } else if (unit.type === 'lancer') {
      ctx.fillStyle = main;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + dir * 7 * scale, headY - 6 * scale);
        ctx.lineTo(cx + dir * 15 * scale, headY - 13 * scale);
        ctx.lineTo(cx + dir * 9 * scale, headY - 2 * scale);
        ctx.closePath(); ctx.fill();
      }
    } else if (unit.type === 'cleric') {
      ctx.beginPath(); ctx.arc(cx, headY - 13 * scale, 3.4 * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe9a8'; ctx.fill();
    }
    // Eyes — bigger and determined in the unit-card portrait.
    ctx.fillStyle = '#2a1a12';
    if (opts.portrait) {
      for (const dir of [-1, 1]) {
        ctx.beginPath(); ctx.arc(cx + dir * 3.2 * scale, headY + 0.6 * scale, 1.5 * scale, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2a1a12'; ctx.lineWidth = 1.5 * scale; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + dir * 5.4 * scale, headY - 3.2 * scale);
        ctx.lineTo(cx + dir * 1.4 * scale, headY - 1.9 * scale);
        ctx.stroke();
      }
      ctx.strokeStyle = '#8a4a3a'; ctx.lineWidth = 1.4 * scale;
      ctx.beginPath(); ctx.arc(cx, headY + 4.6 * scale, 2.6 * scale, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.fillStyle = 'rgba(255,140,110,0.4)';
      for (const dir of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(cx + dir * 5.6 * scale, headY + 3.4 * scale, 2.2 * scale, 1.4 * scale, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.beginPath(); ctx.arc(cx + unit.facing * 3 * scale, headY + 0.5 * scale, 1.3 * scale, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // Ashen horrors: glowing eyes, horns, jaws.
    ctx.fillStyle = `rgba(255,${120 + Math.floor(Math.sin(time * 5 + unit.id * 2) * 60)},40,1)`;
    for (const dir of [-1, 1]) {
      ctx.beginPath(); ctx.arc(cx + dir * 3.4 * scale, headY, 1.7 * scale, 0, Math.PI * 2); ctx.fill();
    }
    if (['brute', 'golem', 'warlord', 'revenant'].includes(unit.type)) {
      ctx.strokeStyle = shade(def.color, 0.55); ctx.lineWidth = 3.6 * scale; ctx.lineCap = 'round';
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + dir * 6 * scale, headY - 5 * scale);
        ctx.quadraticCurveTo(cx + dir * 15 * scale, headY - 13 * scale, cx + dir * 13 * scale, headY - 22 * scale);
        ctx.stroke();
      }
    }
    if (unit.type === 'imp' || unit.type === 'whelp') { // pointy ears
      ctx.fillStyle = shade(def.color, 0.8);
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + dir * 6 * scale, headY - 4 * scale);
        ctx.lineTo(cx + dir * 14 * scale, headY - 11 * scale);
        ctx.lineTo(cx + dir * 7 * scale, headY + 2 * scale);
        ctx.closePath(); ctx.fill();
      }
    }
    if (unit.type === 'warlord') { // crown of cinders, taller once ascended
      drawFlame(ctx, cx, headY - 10 * scale, (unit.ascended ? 15 : 9) * scale, time, 0.95);
      if (unit.ascended) {
        drawFlame(ctx, cx - 11 * scale, headY - 4 * scale, 7 * scale, time + 1, 0.9);
        drawFlame(ctx, cx + 11 * scale, headY - 4 * scale, 7 * scale, time + 2, 0.9);
      }
    }
    if (unit.type === 'imp') { // barbed tail curling behind
      ctx.strokeStyle = shade(def.color, 0.65); ctx.lineWidth = 2.6 * scale; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - unit.facing * 9 * scale, groundY - 8 * s);
      ctx.quadraticCurveTo(cx - unit.facing * 22 * scale, groundY - 14 * s + Math.sin(time * 5 + unit.id) * 3 * s,
        cx - unit.facing * 19 * scale, groundY - 26 * s);
      ctx.stroke();
      ctx.fillStyle = shade(def.color, 0.65);
      ctx.beginPath();
      ctx.moveTo(cx - unit.facing * 19 * scale, groundY - 31 * s);
      ctx.lineTo(cx - unit.facing * 23 * scale, groundY - 24 * s);
      ctx.lineTo(cx - unit.facing * 15 * scale, groundY - 24 * s);
      ctx.closePath(); ctx.fill();
    }
    if (unit.type === 'golem') { // magma seams across the chest plate
      ctx.strokeStyle = 'rgba(255,140,50,0.95)'; ctx.lineWidth = 1.9 * scale;
      ctx.beginPath();
      ctx.moveTo(cx - 6 * scale, bodyY - 13 * scale); ctx.lineTo(cx - 1 * scale, bodyY - 6 * scale);
      ctx.lineTo(cx + 5 * scale, bodyY - 9 * scale); ctx.lineTo(cx + 3 * scale, bodyY - 1 * scale);
      ctx.stroke();
    }
    if (opts.portrait) { // fangs for the unit-card portrait
      ctx.fillStyle = '#f3e9d2';
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + dir * 3.4 * scale, headY + 4.4 * scale);
        ctx.lineTo(cx + dir * 2.2 * scale, headY + 7.6 * scale);
        ctx.lineTo(cx + dir * 1.2 * scale, headY + 4.4 * scale);
        ctx.closePath(); ctx.fill();
      }
    }
    if (unit.type === 'cultist' || unit.type === 'wraith') { // deep hood
      ctx.beginPath(); ctx.arc(cx, headY - 1 * scale, 10 * scale, Math.PI * 0.9, Math.PI * 2.1);
      ctx.quadraticCurveTo(cx, headY - 6 * scale, cx - 10 * scale, headY - 1 * scale);
      ctx.closePath(); ctx.fillStyle = shade(def.color, 0.5); ctx.fill();
    }
  }
  drawWeapon(ctx, unit, cx, bodyY, scale, time, main);
  if (unit.lungeT > 0) { // attack swing arc sweeping with the lunge
    const t = clamp(unit.lungeT, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(255,240,200,${0.75 * Math.sin(t * Math.PI)})`;
    ctx.lineWidth = 4.5 * scale; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx + unit.facing * 8 * scale, bodyY - 10 * scale, 26 * scale,
      unit.facing > 0 ? -1.5 + t * 1.9 : Math.PI + 1.5 - t * 1.9,
      unit.facing > 0 ? -0.7 + t * 1.9 : Math.PI + 0.7 - t * 1.9, unit.facing < 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** The weapon in the unit's hand — the fastest class read at screenshot size. */
function drawWeapon(ctx, unit, cx, bodyY, scale, time, main) {
  const f = unit.facing;
  const hx = cx + f * 13 * scale, hy = bodyY - 4 * scale;
  ctx.save();
  ctx.lineCap = 'round';
  const steel = '#dfe6ee', dark = '#3a2c22';
  const weapon = unit.side === 'hero' ? CLASSES[unit.type].weapon : null;
  if (weapon === 'sword' || unit.type === 'revenant') {
    ctx.strokeStyle = dark; ctx.lineWidth = 3 * scale;
    ctx.beginPath(); ctx.moveTo(hx, hy + 6 * scale); ctx.lineTo(hx + f * 4 * scale, hy - 2 * scale); ctx.stroke();
    ctx.strokeStyle = steel; ctx.lineWidth = 3.6 * scale;
    ctx.beginPath(); ctx.moveTo(hx + f * 4 * scale, hy - 2 * scale); ctx.lineTo(hx + f * 13 * scale, hy - 22 * scale); ctx.stroke();
    if (weapon === 'sword') { // tower shield on the other arm + flame edge
      ctx.beginPath();
      ctx.moveTo(cx - f * 19 * scale, bodyY - 14 * scale);
      ctx.lineTo(cx - f * 8 * scale, bodyY - 14 * scale);
      ctx.lineTo(cx - f * 8 * scale, bodyY + 8 * scale);
      ctx.quadraticCurveTo(cx - f * 13.5 * scale, bodyY + 15 * scale, cx - f * 19 * scale, bodyY + 8 * scale);
      ctx.closePath();
      ctx.fillStyle = '#8c2f1b'; ctx.fill();
      ctx.strokeStyle = '#e8b04b'; ctx.lineWidth = 1.8 * scale; ctx.stroke();
      drawFlame(ctx, cx - f * 13.5 * scale, bodyY + 4 * scale, 5.5 * scale, time + 2, 0.9);
    }
  } else if (weapon === 'bow' || unit.type === 'cultist') {
    if (weapon === 'bow') { // quiver of arrows on the back
      ctx.save();
      ctx.translate(cx - f * 11 * scale, bodyY - 12 * scale); ctx.rotate(f * 0.35);
      ctx.fillStyle = '#5d4028';
      ctx.beginPath(); ctx.roundRect(-3.4 * scale, 0, 6.8 * scale, 17 * scale, 2 * scale); ctx.fill();
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 1.6 * scale;
      for (const dx of [-2, 0.4, 2.6]) {
        ctx.beginPath(); ctx.moveTo(dx * scale, 1 * scale); ctx.lineTo(dx * scale, -8 * scale); ctx.stroke();
      }
      ctx.restore();
    }
    if (unit.type === 'cultist') { // pyre orb in the off hand — the mend focus
      const ox = cx - f * 14 * scale, oy = bodyY - 12 * scale + Math.sin(time * 4) * 1.6 * scale;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, 13 * scale);
      og.addColorStop(0, 'rgba(255,190,120,0.95)'); og.addColorStop(1, 'rgba(255,90,60,0)');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.arc(ox, oy, 13 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = '#6e4a2f'; ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.arc(hx + f * 4 * scale, hy - 8 * scale, 15 * scale, f > 0 ? -1.25 : Math.PI - 1.9, f > 0 ? 1.25 : Math.PI + 1.9, f < 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,230,210,0.85)'; ctx.lineWidth = 1.2 * scale;
    const topX = hx + f * 4 * scale + Math.cos(f > 0 ? -1.25 : Math.PI + 1.25) * 15 * scale;
    const botX = hx + f * 4 * scale + Math.cos(f > 0 ? 1.25 : Math.PI - 1.25) * 15 * scale;
    ctx.beginPath();
    ctx.moveTo(topX, hy - 8 * scale - 14 * scale);
    ctx.lineTo(botX, hy - 8 * scale + 14 * scale);
    ctx.stroke();
    ctx.strokeStyle = steel; ctx.lineWidth = 2 * scale;
    ctx.beginPath(); ctx.moveTo(hx - f * 4 * scale, hy - 8 * scale); ctx.lineTo(hx + f * 15 * scale, hy - 8 * scale); ctx.stroke();
  } else if (weapon === 'staff' || weapon === 'mace') {
    ctx.strokeStyle = dark; ctx.lineWidth = 3.2 * scale;
    ctx.beginPath(); ctx.moveTo(hx, hy + 12 * scale); ctx.lineTo(hx + f * 5 * scale, hy - 26 * scale); ctx.stroke();
    if (weapon === 'staff') {
      drawFlame(ctx, hx + f * 5 * scale, hy - 24 * scale, 8 * scale, time, 1);
      // Glowing ember orb cradled in the off hand.
      const ox = cx - f * 14 * scale, oy = bodyY - 10 * scale + Math.sin(time * 3.4) * 2 * scale;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, 15 * scale);
      og.addColorStop(0, 'rgba(255,220,150,1)'); og.addColorStop(0.45, 'rgba(255,140,50,0.75)');
      og.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.arc(ox, oy, 15 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.arc(ox, oy, 4.2 * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd76a'; ctx.fill();
    }
    else {
      ctx.beginPath(); ctx.arc(hx + f * 5 * scale, hy - 28 * scale, 6 * scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe9a8'; ctx.fill();
      ctx.strokeStyle = '#c9a83c'; ctx.lineWidth = 1.6 * scale; ctx.stroke();
    }
  } else if (weapon === 'spear' || weapon === 'lance') {
    ctx.strokeStyle = '#6e4a2f'; ctx.lineWidth = 3 * scale;
    ctx.beginPath(); ctx.moveTo(hx - f * 8 * scale, hy + 14 * scale); ctx.lineTo(hx + f * 12 * scale, hy - 30 * scale); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hx + f * 12 * scale, hy - 30 * scale);
    ctx.lineTo(hx + f * 17 * scale, hy - 40 * scale);
    ctx.lineTo(hx + f * 8 * scale, hy - 33 * scale);
    ctx.closePath(); ctx.fillStyle = steel; ctx.fill();
    // Pennant.
    ctx.beginPath();
    ctx.moveTo(hx + f * 11 * scale, hy - 29 * scale);
    ctx.lineTo(hx - f * 3 * scale, hy - 25 * scale + Math.sin(time * 5) * 2 * scale);
    ctx.lineTo(hx + f * 10 * scale, hy - 21 * scale);
    ctx.closePath(); ctx.fillStyle = main; ctx.fill();
  } else if (weapon === 'daggers' || unit.type === 'stalker' || unit.type === 'imp') {
    for (const dir of [-1, 1]) {
      ctx.strokeStyle = steel; ctx.lineWidth = 2.8 * scale;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 13 * scale, hy + 2 * scale);
      ctx.lineTo(cx + dir * 20 * scale, hy - 10 * scale);
      ctx.stroke();
    }
  } else if (weapon === 'hammer' || unit.type === 'brute' || unit.type === 'golem') {
    ctx.strokeStyle = dark; ctx.lineWidth = 3.6 * scale;
    ctx.beginPath(); ctx.moveTo(hx, hy + 8 * scale); ctx.lineTo(hx + f * 9 * scale, hy - 18 * scale); ctx.stroke();
    ctx.save();
    ctx.translate(hx + f * 11 * scale, hy - 21 * scale);
    ctx.rotate(f * 0.5);
    ctx.fillStyle = unit.type === 'golem' ? '#5a2c20' : '#9aa4b2';
    ctx.beginPath(); ctx.roundRect(-11 * scale, -6 * scale, 22 * scale, 12 * scale, 3 * scale); ctx.fill();
    ctx.strokeStyle = 'rgba(15,8,12,0.6)'; ctx.lineWidth = 1.4 * scale; ctx.stroke();
    if (unit.type === 'golem') { // magma seams
      ctx.strokeStyle = 'rgba(255,140,50,0.9)'; ctx.lineWidth = 1.8 * scale;
      ctx.beginPath(); ctx.moveTo(-8 * scale, 0); ctx.lineTo(0, -3 * scale); ctx.lineTo(8 * scale, 1 * scale); ctx.stroke();
    }
    ctx.restore();
  } else if (unit.type === 'husk' || unit.type === 'wraith' || unit.type === 'whelp') {
    // Claws.
    ctx.strokeStyle = shade(ENEMIES[unit.type].color, 1.3); ctx.lineWidth = 2.4 * scale;
    for (const dir of [-1, 1]) for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + dir * 13 * scale, hy + i * 3 * scale);
      ctx.lineTo(cx + dir * (19 + i) * scale, hy - 4 * scale + i * 4 * scale);
      ctx.stroke();
    }
  } else if (unit.type === 'warlord') {
    // Greatsword wreathed in ash-fire.
    ctx.strokeStyle = dark; ctx.lineWidth = 4 * scale;
    ctx.beginPath(); ctx.moveTo(hx, hy + 8 * scale); ctx.lineTo(hx + f * 5 * scale, hy - 4 * scale); ctx.stroke();
    ctx.strokeStyle = '#f0e6d2'; ctx.lineWidth = 5.5 * scale;
    ctx.beginPath(); ctx.moveTo(hx + f * 5 * scale, hy - 4 * scale); ctx.lineTo(hx + f * 17 * scale, hy - 34 * scale); ctx.stroke();
    drawFlame(ctx, hx + f * 15 * scale, hy - 26 * scale, 8 * scale, time, 0.85);
  }
  ctx.restore();
}

/** Ember Spirit: the fallen hero as a flame ghost over glowing cracked ground,
 *  with its remaining turns as pips. The signature mechanic, readable at a glance. */
function drawEmberSpirit(ctx, ember, time) {
  const { x, y } = tileToScreen(ember.x, ember.y);
  const pulse = 0.75 + Math.sin(time * 4 + ember.x * 2 + ember.y) * 0.25;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(x, y, 4, x, y, 52);
  glow.addColorStop(0, `rgba(255,150,50,${0.5 * pulse})`);
  glow.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(x, y, 52, 27, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  diamond(ctx, x, y, TILE_W * 0.92, TILE_H * 0.92);
  ctx.fillStyle = `rgba(255,110,35,${0.34 * pulse})`; ctx.fill();
  ctx.strokeStyle = `rgba(255,190,90,${0.85 * pulse})`; ctx.lineWidth = 2; ctx.stroke();
  // Cracked burning ground.
  ctx.strokeStyle = 'rgba(255,170,70,0.8)'; ctx.lineWidth = 1.8;
  for (let i = 0; i < 4; i++) {
    const a = hash2(ember.x, ember.y, 60 + i) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 24, y + Math.sin(a) * 11);
    ctx.stroke();
  }
  // The spirit itself: flame body, gentle face, rising sparks.
  const bobY = Math.sin(time * 2.6 + ember.x) * 3;
  drawFlame(ctx, x, y - 4 + bobY, 19, time + ember.x * 3, 0.95);
  ctx.fillStyle = 'rgba(90,35,10,0.9)';
  for (const dir of [-1, 1]) {
    ctx.beginPath(); ctx.arc(x + dir * 4.6, y - 25 + bobY, 1.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(90,35,10,0.9)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x, y - 19 + bobY, 3.8, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // Turns remaining pips.
  for (let i = 0; i < ember.turns; i++) {
    ctx.fillStyle = '#ffb03c';
    ctx.beginPath(); ctx.arc(x - (ember.turns - 1) * 5 + i * 10, y + 15, 3, 0, Math.PI * 2); ctx.fill();
  }
  text(ctx, ember.name + "'s ember", x, y - 62 + bobY, 11.5, 'rgba(255,214,150,0.95)', 'center', '700');
}

// ---------------------------------------------------------------- battle
/** The full battle screen: board, highlights, units in depth order, particles,
 *  floaters, and the three HUD panels. app.ui carries selection/highlight state. */
export function drawBattle(ctx, app, time) {
  const state = app.battle;
  drawBackdrop(ctx, time, state.chapterIndex);
  // Board slab shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(640, 512, 430, 66, 0, 0, Math.PI * 2); ctx.fill();
  // Tiles back to front.
  for (let sum = 0; sum <= GRID_W + GRID_H - 2; sum++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const gy = sum - gx;
      if (gy < 0 || gy >= GRID_H) continue;
      drawTile(ctx, state, gx, gy, time);
    }
  }
  drawHighlights(ctx, app, time);
  // Depth-sorted entities: props, ember spirits, units, corpses fading.
  const entities = [];
  for (let gy = 0; gy < GRID_H; gy++) for (let gx = 0; gx < GRID_W; gx++) {
    if (state.grid[gy][gx] === 'F' || state.grid[gy][gx] === '#') entities.push({ depth: gx + gy, kind: 'prop', gx, gy });
  }
  for (const ember of state.embers.values()) entities.push({ depth: ember.x + ember.y - 0.4, kind: 'ember', ember });
  for (const unit of state.units) {
    if (unit.alive || unit.deathT > 0) entities.push({ depth: unit.px + unit.py, kind: 'unit', unit });
  }
  entities.sort((a, b) => a.depth - b.depth);
  for (const e of entities) {
    if (e.kind === 'prop') drawTerrainProp(ctx, state, e.gx, e.gy, time);
    else if (e.kind === 'ember') drawEmberSpirit(ctx, e.ember, time);
    else drawBattleUnit(ctx, app, e.unit, time);
  }
  drawProjectiles(ctx, app);
  drawParticles(ctx, app);
  drawFloaters(ctx, app);
  drawTopBar(ctx, app, time);
  drawTurnOrder(ctx, app, time);
  drawUnitCard(ctx, app, time);
  drawSidePanel(ctx, app, time);
  drawHintBar(ctx, app);
  if (app.banner && app.bannerT > 0) drawBanner(ctx, app);
  if (app.showHelp) drawHelpOverlay(ctx, app);
}

/** Movement (teal), attack (red) and skill blast (orange) overlays that never
 *  hide the board: translucent diamonds with bright rims and centre dots. */
function drawHighlights(ctx, app, time) {
  const ui = app.ui;
  const pulse = 0.75 + Math.sin(time * 5) * 0.25;
  const paint = (tiles, fill, stroke) => {
    for (const t of tiles) {
      const { x, y } = tileToScreen(t.x, t.y);
      const lift = app.battle.grid[t.y][t.x] === '^' ? 10 : 0;
      diamond(ctx, x, y - lift, TILE_W * 0.94, TILE_H * 0.94);
      ctx.fillStyle = fill; ctx.fill();
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.fillStyle = stroke;
      ctx.beginPath(); ctx.arc(x, y - lift, 3, 0, Math.PI * 2); ctx.fill();
    }
  };
  if (ui.moveTiles) paint(ui.moveTiles, `rgba(64,224,208,${0.16 * pulse})`, `rgba(120,255,240,${0.75 * pulse})`);
  if (ui.attackTiles) paint(ui.attackTiles, `rgba(255,60,50,${0.42 * pulse})`, `rgba(255,150,130,${0.98 * pulse})`);
  if (ui.skillTiles) paint(ui.skillTiles, `rgba(255,170,50,${0.30 * pulse})`, `rgba(255,215,120,${0.95 * pulse})`);
  if (ui.aoePreview) paint(ui.aoePreview, 'rgba(255,90,30,0.38)', 'rgba(255,190,90,0.95)');
  if (ui.pathPreview && ui.pathPreview.length > 1) {
    ctx.strokeStyle = 'rgba(255,240,190,0.9)'; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ui.pathPreview.forEach((p, i) => {
      const { x, y } = tileToScreen(p.x, p.y);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (ui.hoverTile) {
    const { x, y } = tileToScreen(ui.hoverTile.x, ui.hoverTile.y);
    diamond(ctx, x, y, TILE_W * 0.98, TILE_H * 0.98);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.4; ctx.stroke();
  }
  // Active unit ring.
  const active = activeUnit(app.battle);
  if (active && active.alive) {
    const { x, y } = tileToScreen(active.px, active.py);
    ctx.strokeStyle = active.side === 'hero' ? '#ffd76a' : '#ff6a5d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 30 + Math.sin(time * 5) * 3, 14 + Math.sin(time * 5) * 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBattleUnit(ctx, app, unit, time) {
  const { x, y } = tileToScreen(unit.px, unit.py);
  const lift = app.battle.grid[unit.y][unit.x] === '^' ? 10 : 0;
  const groundY = y - lift + 8;
  if (!unit.alive) { // fading corpse collapsing into its ember
    const t = clamp(unit.deathT, 0, 1);
    drawUnitFigure(ctx, unit, x, groundY + t * 10, 1, time, { alpha: 1 - t });
    return;
  }
  const hovered = app.ui.hoverUnitId === unit.id;
  const targeted = app.ui.attackTiles && app.ui.mode !== 'move' && unit.side === 'enemy' &&
    app.ui.attackTiles.some((t) => t.x === unit.x && t.y === unit.y);
  if (targeted || hovered) {
    ctx.strokeStyle = targeted ? 'rgba(255,90,70,0.95)' : 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(x, groundY + 2, 26, 12, 0, 0, Math.PI * 2); ctx.stroke();
    if (targeted) text(ctx, '⚔', x, groundY - 78, 17, '#ff8a70', 'center');
  }
  drawUnitFigure(ctx, unit, x, groundY, 1, time);
  if (unit.flashT > 0) { // impact starburst on the struck unit
    ctx.save();
    ctx.strokeStyle = `rgba(255,220,150,${clamp(unit.flashT * 2.4, 0, 0.95)})`;
    ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + 0.4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 12, groundY - 34 + Math.sin(a) * 12);
      ctx.lineTo(x + Math.cos(a) * 24, groundY - 34 + Math.sin(a) * 24);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Name + HP above the head; boss gets a crown and bigger bar.
  const boss = unit.side === 'enemy' && ENEMIES[unit.type].boss;
  const barW = boss ? 74 : 46;
  const topY = groundY - (boss ? 126 : 74); // boss label clears his crown flame
  text(ctx, (boss ? (unit.ascended ? '🔥 Vaelgor ASCENDED' : '👑 Vaelgor') : unit.side === 'hero' ? unit.name : unit.name.split(' ').pop()), x, topY - 9, boss ? 14 : 11.5,
    unit.side === 'hero' ? '#ffe9b8' : '#ffb8a8', 'center', '700');
  hpBar(ctx, x - barW / 2, topY, barW, unit.hp, unit.maxHp, unit.shield);
  text(ctx, `${unit.hp}`, x + barW / 2 + 11, topY + 3, 11, '#ffffff', 'left', '700');
  // Status icons.
  let icons = '';
  if (unit.burn > 0) icons += '🔥';
  if (unit.shield > 0) icons += '⬡';
  if (unit.taunt > 0) icons += '🛡';
  if (unit.sundered > 0) icons += '⚒';
  if (unit.evadeBuff > 0) icons += '☁';
  if (icons) text(ctx, icons, x, topY - 24, 13, '#ffffff', 'center');
  if (unit.side === 'hero' && emberAtkBonus(app.battle, unit) > 0) {
    text(ctx, '✦ +3 ATK', x, groundY + 17, 10.5, '#ffcf87', 'center', '700');
  }
}

function drawProjectiles(ctx, app) {
  for (const p of app.projectiles) {
    const t = clamp(p.t, 0, 1);
    const x = lerp(p.x0, p.x1, t);
    const y = lerp(p.y0, p.y1, t) - Math.sin(t * Math.PI) * 46;
    if (p.kind === 'arrow') {
      const angle = Math.atan2(p.y1 - p.y0 - Math.cos(t * Math.PI) * 40, p.x1 - p.x0);
      ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(11, 0); ctx.stroke();
      ctx.fillStyle = '#dfe6ee';
      ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(5, -3.4); ctx.lineTo(5, 3.4); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else {
      drawFlame(ctx, x, y + 8, 13, app.time * 2, 1);
    }
  }
}

function drawParticles(ctx, app) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of app.particles) {
    const a = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color.replace('A', String(a));
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.grow ? 1 + p.t * 2 : 1), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawFloaters(ctx, app) {
  for (const f of app.floaters) {
    const a = clamp(1 - f.t / f.life, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = `800 ${f.size}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,8,8,0.85)';
    const y = f.y - f.t * 44;
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, y);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- HUD
function drawTopBar(ctx, app, time) {
  const state = app.battle;
  panel(ctx, 0, -14, VIEW_W, 66, 'rgba(16,11,20,0.92)', 'rgba(232,176,75,0.35)');
  text(ctx, '🔥 EMBERFALL TACTICS', 18, 19, 19, '#ffb03c', 'left', '800');
  text(ctx, `Chapter ${state.chapterIndex + 1} · ${state.chapter.title}`, 300, 13, 15, '#f3e9d2', 'left', '700');
  text(ctx, `🎯 ${state.chapter.objective}`, 300, 33, 12.5, '#cbbd9d', 'left', '500');
  const foes = state.units.filter((u) => u.side === 'enemy' && u.alive).length;
  const heroes = state.units.filter((u) => u.side === 'hero' && u.alive).length;
  text(ctx, `Round ${state.round}  ⚔ ${foes} foes  ✦ ${heroes} heroes  · ${DIFFICULTIES[state.difficulty].name}`, 820, 19, 14, '#f3e9d2', 'left', '700');
  button(ctx, app, 'help', 1132, 8, 62, 34, '? Help', { size: 13 });
  button(ctx, app, 'mute', 1202, 8, 62, 34, app.muted ? '🔇' : '🔊', { size: 15 });
}

/** Initiative bar: who acts next, heroes gold, horde red, active enlarged. */
function drawTurnOrder(ctx, app, time) {
  const order = turnOrderPreview(app.battle, 11);
  const chipW = 58, totalW = order.length * chipW;
  let x = 640 - totalW / 2;
  panel(ctx, x - 86, 54, totalW + 172, 58, 'rgba(16,11,20,0.78)', 'rgba(232,176,75,0.30)');
  text(ctx, 'TURN ORDER', x - 78, 83, 11, '#cbbd9d', 'left', '700');
  text(ctx, '▶', x - 8, 83, 13, '#ffd76a', 'center');
  order.forEach((unit, i) => {
    const cx = x + i * chipW + chipW / 2;
    const active = i === 0;
    ctx.beginPath(); ctx.roundRect(cx - 26, active ? 57 : 61, 52, active ? 50 : 42, 7);
    ctx.fillStyle = unit.side === 'hero' ? 'rgba(140,80,30,0.85)' : 'rgba(90,30,34,0.85)';
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd76a' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = active ? 2.6 : 1.2; ctx.stroke();
    drawUnitFigure(ctx, { ...unit, flashT: 0, lungeT: 0 }, cx, (active ? 57 : 61) + (active ? 38 : 32), 0.40, time);
    text(ctx, unit.name.split(' ')[0].slice(0, 7), cx, (active ? 57 : 61) + (active ? 45 : 37), 9.5, '#f3e9d2', 'center', '700');
  });
  text(ctx, `R${app.battle.round}`, x + totalW + 44, 83, 13, '#ffd76a', 'center', '800');
}

/** Left card: portrait, stats and the action buttons for the active hero
 *  (or a read-only card for a hovered enemy). */
function drawUnitCard(ctx, app, time) {
  const state = app.battle;
  const active = activeUnit(state);
  const hovered = app.ui.hoverUnitId ? state.units.find((u) => u.id === app.ui.hoverUnitId) : null;
  const unit = (active && active.side === 'hero') ? active : (hovered || active);
  panel(ctx, 12, 118, 218, 470);
  if (!unit) return;
  const hero = unit.side === 'hero';
  const def = hero ? CLASSES[unit.type] : ENEMIES[unit.type];
  // Portrait stage.
  const stage = ctx.createRadialGradient(121, 205, 10, 121, 205, 105);
  stage.addColorStop(0, hero ? 'rgba(255,150,60,0.35)' : 'rgba(180,50,50,0.32)');
  stage.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = stage; ctx.fillRect(16, 122, 210, 168);
  drawUnitFigure(ctx, { ...unit, flashT: 0, lungeT: 0 }, 121, 266, 1.4, time, { portrait: true });
  text(ctx, unit.name, 121, 140, 19, hero ? '#ffd76a' : '#ff9a8a', 'center', '800');
  text(ctx, hero ? `${def.name} · Lv ${unit.level}` : def.name + (def.boss ? ' · BOSS' : ''), 121, 161, 13, '#cbbd9d', 'center', '600');
  // HP + XP.
  hpBar(ctx, 32, 276, 178, unit.hp, unit.maxHp, unit.shield);
  text(ctx, `HP ${unit.hp}/${unit.maxHp}${unit.shield ? '  ⬡' + unit.shield : ''}`, 121, 291, 13, '#f3e9d2', 'center', '700');
  if (hero) {
    const into = (unit.xp + unit.xpGained) % 100;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.roundRect(32, 301, 178, 7, 3); ctx.fill();
    ctx.fillStyle = '#b8a6e8';
    ctx.beginPath(); ctx.roundRect(32, 301, 178 * into / 100, 7, 3); ctx.fill();
    text(ctx, `XP ${unit.xp + unit.xpGained} · next level ${into}/100`, 121, 317, 11, '#c9bdf0', 'center', '500');
  }
  // Stat grid.
  const stats = [['⚔ ATK', unit.atk + emberAtkBonus(state, unit)], ['🛡 DEF', unit.def],
    ['👢 MOV', unit.move], ['🎯 RNG', unit.range[0] + '–' + unit.range[1]],
    ['💨 SPD', unit.speed], ['✦ CRIT', unit.crit + '%']];
  stats.forEach(([label, val], i) => {
    const sx = 32 + (i % 3) * 62, sy = 330 + Math.floor(i / 3) * 34;
    panel(ctx, sx, sy, 56, 30, 'rgba(255,255,255,0.05)', 'rgba(232,176,75,0.25)');
    text(ctx, label, sx + 28, sy + 9, 9.5, '#cbbd9d', 'center', '700');
    text(ctx, String(val), sx + 28, sy + 21, 14, '#ffffff', 'center', '800');
  });
  const terr = terrainAt(state, unit.x, unit.y);
  text(ctx, `Standing: ${terr.name}${terr.def ? ' (+' + terr.def + ' DEF)' : ''}${terr.evade ? ' (' + terr.evade + ' evade)' : ''}`,
    121, 408, 11.5, '#a8c8a0', 'center', '500');
  if (!hero) {
    let ey = wrapText(ctx, enemyBlurb(unit.type), 28, 434, 186, 12, '#d8c9a8', 16) + 6;
    const foeSkillId = ENEMIES[unit.type].skill;
    if (foeSkillId) {
      const es = ENEMY_SKILLS[foeSkillId];
      const cd = unit.cooldowns[foeSkillId] || 0;
      panel(ctx, 24, ey, 194, 52, 'rgba(120,40,40,0.35)', 'rgba(255,130,110,0.55)');
      text(ctx, `${es.icon} ${es.name}${cd ? '  ⏳' + cd : '  READY'}`, 121, ey + 15, 13,
        cd ? '#cbbd9d' : '#ff9a8a', 'center', '800');
      wrapText(ctx, es.desc, 121, ey + 34, 182, 11, '#e8dcc0', 14, 'center');
      ey += 60;
    }
    if (unit.ascended) text(ctx, '🔥 ASHEN ASCENSION — +3 ATK', 121, ey + 8, 12.5, '#ffb03c', 'center', '800');
    else if (ENEMIES[unit.type].boss) {
      wrapText(ctx, '⚠ Below half HP, Vaelgor ASCENDS: +ATK, summons imps, tears open ember vents.',
        28, ey + 8, 186, 11.5, '#ffb03c', 15);
    }
    return;
  }
  if (unit !== active || app.animating) {
    text(ctx, app.animating ? '…' : 'Waiting for their turn', 121, 452, 13, '#cbbd9d', 'center', '600');
    return;
  }
  // Action buttons: Attack, two skills, Kindle (when beside an ember), Undo + Wait.
  let by = 422;
  const mode = app.ui.mode;
  button(ctx, app, 'mode-attack', 24, by, 194, 32, `⚔ Attack  (${unit.range[0]}–${unit.range[1]})`,
    { active: mode === 'attack', disabled: unit.acted, size: 14 });
  by += 37;
  def.skills.forEach((skillId) => {
    const skill = SKILLS[skillId];
    const cd = unit.cooldowns[skillId] || 0;
    button(ctx, app, 'skill-' + skillId, 24, by, 194, 32,
      `${skill.icon} ${skill.name}${cd ? '  ⏳' + cd : ''}`,
      { active: mode === 'skill' && app.ui.skillId === skillId, disabled: unit.acted || cd > 0 || skillId === 'rebirth', size: 14 });
    by += 37;
  });
  const kindleTarget = [...state.embers.entries()]
    .find(([, e]) => Math.abs(unit.x - e.x) + Math.abs(unit.y - e.y) <= 1);
  if (kindleTarget && !unit.acted) {
    button(ctx, app, 'kindle', 24, by, 194, 32, `✦ Kindle ${kindleTarget[1].name}'s ember`,
      { primary: true, size: 13.5, data: kindleTarget[0] });
    by += 37;
  }
  const canUndo = !!(app.undo && app.undo.unitId === unit.id && unit.moved && !unit.acted);
  button(ctx, app, 'undo', 24, by, 94, 32, '↩ Undo (U)', { disabled: !canUndo, size: 13 });
  button(ctx, app, 'wait', 124, by, 94, 32, unit.moved || unit.acted ? '✔ End' : '⏭ Wait', { size: 13.5 });
}

function enemyBlurb(type) {
  return {
    husk: 'Slow and numerous. Burns well.',
    imp: 'Fast and fragile. Cinder Spit blasts a burning 3×3.',
    stalker: 'Hunts your back line. Watch your facing.',
    cultist: 'Snipes from range 3 and Pyre-Mends wounded allies.',
    wraith: 'Smoke made flesh — hard to pin down.',
    brute: 'A wall of charred muscle. Sunder it.',
    golem: 'Magma heart: embers cannot burn it. Magma Slam hits all beside it.',
    whelp: 'Flies over water and walls alike.',
    revenant: 'Our fallen, chained. Aimed Rend crits almost always.',
    warlord: 'Vaelgor. Kill him and the horde breaks.',
  }[type] || '';
}

/** Right panel: objective tracker, minimap, damage forecast, combat log. */
function drawSidePanel(ctx, app, time) {
  const state = app.battle;
  panel(ctx, 1050, 118, 218, 470);
  text(ctx, 'OBJECTIVE', 1159, 136, 12, '#cbbd9d', 'center', '700');
  wrapText(ctx, state.chapter.objective, 1159, 154, 196, 13.5, '#f3e9d2', 17, 'center');
  const foes = state.units.filter((u) => u.side === 'enemy' && u.alive).length;
  const foesTotal = state.chapter.enemies.length;
  text(ctx, `☠ ${foesTotal - foes}/${foesTotal} horde destroyed`, 1159, 186, 13, '#ffb8a8', 'center', '700');
  const sec = secondaryStatus(state);
  if (sec) {
    text(ctx, `${sec.done ? '★' : '☆'} ${sec.text}`, 1159, 205, 11,
      sec.done ? '#ffd76a' : '#cbbd9d', 'center', '700');
    text(ctx, `${sec.progress} · +${sec.bonus} score`, 1159, 219, 10.5, '#a89878', 'center', '500');
  }
  // Minimap.
  const mmX = 1082, mmY = 230, cell = 15.4;
  for (let gy = 0; gy < GRID_H; gy++) for (let gx = 0; gx < GRID_W; gx++) {
    const glyph = state.grid[gy][gx];
    ctx.fillStyle = { '.': '#4a382c', 'F': '#2c4632', '~': '#2a5a6e', '#': '#776a5e', '^': '#7a5a40', '=': '#8a7a66', '*': '#a83c20' }[glyph];
    ctx.fillRect(mmX + gx * cell, mmY + gy * cell, cell - 1.5, cell - 1.5);
  }
  for (const e of state.embers.values()) {
    ctx.fillStyle = '#ffb03c';
    ctx.beginPath(); ctx.arc(mmX + e.x * cell + cell / 2, mmY + e.y * cell + cell / 2, 4.5, 0, Math.PI * 2); ctx.fill();
  }
  for (const u of state.units) {
    if (!u.alive) continue;
    ctx.fillStyle = u.side === 'hero' ? '#ffd76a' : '#ff5d5d';
    ctx.beginPath(); ctx.arc(mmX + u.x * cell + cell / 2, mmY + u.y * cell + cell / 2, u.id === state.activeId ? 5 : 3.6, 0, Math.PI * 2); ctx.fill();
    if (u.id === state.activeId) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke(); }
  }
  // Damage forecast — the preview that never lies.
  const f = app.ui.forecast;
  let yy = 358;
  if (f) {
    panel(ctx, 1062, yy, 194, 104, 'rgba(60,24,24,0.9)', 'rgba(255,130,110,0.6)');
    text(ctx, '⚔ DAMAGE FORECAST', 1159, yy + 15, 11.5, '#ffb8a8', 'center', '800');
    text(ctx, `${f.attackerName} → ${f.targetName}`, 1159, yy + 33, 12.5, '#ffffff', 'center', '700');
    text(ctx, `${f.damage} dmg · ${f.hit}% hit · ${f.critChance}% crit (${f.critDamage})`, 1159, yy + 52, 12.5, '#ffd76a', 'center', '700');
    const notes = [];
    if (f.kills) notes.push('☠ LETHAL');
    if (f.backstab) notes.push('🗡 backstab');
    if (f.emberBonus) notes.push('✦ ember +3');
    if (f.heightBonus > 0) notes.push('▲ high ground');
    if (f.counter) notes.push(`↩ counter ${f.counter.damage} (${f.counter.hit}%)`);
    else notes.push('no counter');
    if (f.enemySkill) notes.push(`⚠ ${f.enemySkill} ready`);
    text(ctx, notes.join(' · '), 1159, yy + 71, 11.5, '#f3e9d2', 'center', '600');
    text(ctx, `Target HP ${f.targetHp} → ${Math.max(0, f.targetHp - f.damage)}`, 1159, yy + 89, 11.5, '#cbbd9d', 'center', '500');
    yy += 112;
  } else {
    panel(ctx, 1062, yy, 194, 62, 'rgba(255,140,50,0.10)', 'rgba(255,176,60,0.45)');
    text(ctx, '✦ THE DEAD HOLD THE LINE', 1159, yy + 15, 11.5, '#ffb03c', 'center', '800');
    wrapText(ctx, 'Fallen units become Ember Spirits: foes burn, nearby heroes +3 ATK and mend. Kindle one to detonate it.',
      1072, yy + 34, 176, 11, '#e8dcc0', 14);
    yy += 70;
  }
  // Combat log.
  text(ctx, 'BATTLE LOG', 1159, yy + 8, 11, '#cbbd9d', 'center', '700');
  const lines = state.log.slice(-6);
  lines.forEach((line, i) => {
    const clipped = line.length > 34 ? line.slice(0, 33) + '…' : line;
    text(ctx, clipped, 1064, yy + 26 + i * 16.5, 11, i === lines.length - 1 ? '#ffffff' : '#b8a888', 'left', '500');
  });
}

function drawHintBar(ctx, app) {
  panel(ctx, 240, 664, 800, 44, 'rgba(16,11,20,0.85)', 'rgba(232,176,75,0.30)');
  const active = activeUnit(app.battle);
  let hint;
  if (app.animating) hint = 'The horde moves…';
  else if (active && active.side === 'enemy') hint = `${active.name} is acting…`;
  else if (app.ui.mode === 'attack') hint = 'Click a red-highlighted enemy to strike · Esc to cancel · forecast on the right never lies';
  else if (app.ui.mode === 'skill') hint = `Click a target for ${SKILLS[app.ui.skillId].name} — ${SKILLS[app.ui.skillId].desc} · Esc to cancel`;
  else hint = 'Click a teal tile to move · then Attack or a skill · Space = end turn · H = help · arrows + Enter also work';
  text(ctx, hint, 640, 686, 13.5, '#e8dcc0', 'center', '600');
  if (app.tutorial) {
    panel(ctx, 340, 600, 600, 52, 'rgba(40,26,52,0.95)', '#ffd76a');
    wrapText(ctx, app.tutorial, 640, 618, 580, 13.5, '#fff3d6', 17, 'center');
  }
}

function drawBanner(ctx, app) {
  const a = clamp(app.bannerT, 0, 1);
  ctx.save();
  ctx.globalAlpha = Math.min(1, a * 2);
  panel(ctx, 390, 300, 500, 84, 'rgba(20,12,24,0.92)', '#ffb03c');
  text(ctx, app.banner, 640, 332, 30, '#ffd76a', 'center', '800');
  if (app.bannerSub) text(ctx, app.bannerSub, 640, 362, 15, '#e8dcc0', 'center', '600');
  ctx.restore();
}

function drawHelpOverlay(ctx, app) {
  ctx.fillStyle = 'rgba(8,5,12,0.78)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, 290, 70, 700, 580, 'rgba(24,17,32,0.98)', '#ffb03c');
  text(ctx, '🔥 HOW TO PLAY EMBERFALL TACTICS', 640, 108, 24, '#ffb03c', 'center', '800');
  const rows = [
    ['Your turn', 'Units act in initiative order (top bar). On a hero\'s turn: move on teal tiles, then Attack, use a skill, Kindle an ember, or Wait.'],
    ['Forecast', 'Hover an enemy in range: the forecast shows exact damage, hit %, crit and counter. It never lies.'],
    ['Terrain', 'Charwood +2 DEF & evade · Cinder Hill high ground · Ruin Walls block sight · Meltwater impassable · Ember Vents burn.'],
    ['✦ Ember Spirits', 'When a unit falls it becomes an Ember Spirit for 4 rounds: enemies entering/starting on it burn for 7, heroes beside it gain +3 ATK and mend 3. Kindle it (adjacent hero) to detonate for 9 area damage.'],
    ['Combos', 'Backstab from behind · Sunder then focus fire · Runeshield the tank, Shieldwall to taunt · Fireball clusters, Volley over walls · Charge through the line.'],
    ['Campaign', '6 chapters, heroes keep XP and levels. Each chapter has a secondary objective (+300 score); chapters 3 and 5 field round-3 reinforcements. Earn stars and 12 feats.'],
    ['Horde skills', 'Imps spit burning blasts, cultists mend allies, golems slam everyone beside them, revenants crit with Aimed Rend. At half HP Vaelgor ASCENDS: +ATK, summons imps, tears open ember vents.'],
    ['Keys', 'Mouse click · Space end turn · U undo move · 1/2 skills · A attack · Esc cancel · H help · M mute · arrows + Enter move the cursor.'],
  ];
  let yy = 142;
  for (const [head, body] of rows) {
    text(ctx, head, 330, yy, 15, '#ffd76a', 'left', '800');
    yy = wrapText(ctx, body, 470, yy, 480, 13.5, '#e8dcc0', 18) + 12;
  }
  button(ctx, app, 'close-help', 545, 592, 190, 42, '✔ Back to battle', { primary: true });
}

// ---------------------------------------------------------------- screens
/** Main menu: title, the signature mechanic, 6 chapter cards with stars,
 *  the Emberwatch roster with levels, and the 12-feat trophy case. */
export function drawMenu(ctx, app, time) {
  drawBackdrop(ctx, time, 0);
  // Title block.
  text(ctx, '🔥', 640, 62, 40, '#ffb03c', 'center');
  ctx.save();
  ctx.shadowColor = 'rgba(255,120,40,0.8)'; ctx.shadowBlur = 26;
  text(ctx, 'EMBERFALL TACTICS', 640, 118, 58, '#ffd76a', 'center', '800');
  ctx.restore();
  text(ctx, 'THE DEAD HOLD THE LINE', 640, 156, 21, '#ff9a5c', 'center', '800');
  text(ctx, 'When a hero falls, they become an Ember Spirit — burning the horde, blessing the living. Sacrifice is a weapon.',
    640, 184, 15, '#f3e9d2', 'center', '600');
  text(ctx, '6 chapters · 8 hero classes · 10 ashen horrors · 16 skills + 4 enemy skills · 12 feats · boss phase',
    640, 208, 13.5, '#cbbd9d', 'center', '600');
  // Difficulty selector (top-right): Story / Standard / Ashen.
  panel(ctx, 1036, 34, 196, 178, 'rgba(22,15,30,0.92)', 'rgba(255,176,60,0.55)');
  text(ctx, '⚔ DIFFICULTY', 1134, 54, 13, '#ffd76a', 'center', '800');
  Object.entries(DIFFICULTIES).forEach(([id, diff], i) => {
    const selected = (app.campaign.difficulty || 'standard') === id;
    button(ctx, app, 'difficulty', 1050, 70 + i * 46, 168, 40, diff.name,
      { active: selected, primary: selected, size: 15, sub: diff.desc, data: id });
  });
  // Chapter cards.
  CHAPTERS.forEach((ch, i) => {
    const x = 52 + i * 198, y = 238, w = 186, h = 196;
    const unlocked = i <= app.campaign.unlocked;
    const stars = app.campaign.stars[i] || 0;
    panel(ctx, x, y, w, h, unlocked ? 'rgba(26,18,34,0.92)' : 'rgba(20,16,26,0.85)',
      unlocked ? 'rgba(255,176,60,0.65)' : 'rgba(120,110,130,0.35)');
    text(ctx, `CHAPTER ${i + 1}`, x + w / 2, y + 22, 11.5, '#cbbd9d', 'center', '700');
    wrapText(ctx, ch.title, x + w / 2, y + 44, w - 18, 16, unlocked ? '#ffd76a' : '#8a8296', 19, 'center');
    // Mini map preview.
    const cell = 13, mmX = x + (w - cell * GRID_W) / 2, mmY = y + 76;
    for (let gy = 0; gy < GRID_H; gy++) for (let gx = 0; gx < GRID_W; gx++) {
      ctx.fillStyle = { '.': '#4a382c', 'F': '#2c4632', '~': '#2a5a6e', '#': '#776a5e', '^': '#7a5a40', '=': '#8a7a66', '*': '#a83c20' }[ch.map[gy][gx]];
      ctx.fillRect(mmX + gx * cell, mmY + gy * cell * 0.62, cell - 1.5, cell * 0.62 - 1.5);
    }
    for (const [, ex, ey] of ch.enemies) {
      ctx.fillStyle = '#ff5d5d';
      ctx.beginPath(); ctx.arc(mmX + ex * cell + cell / 2, mmY + ey * cell * 0.62 + 4, 3, 0, Math.PI * 2); ctx.fill();
    }
    text(ctx, unlocked ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '🔒 locked', x + w / 2, y + 158, 17,
      stars ? '#ffd76a' : '#8a8296', 'center', '800');
    text(ctx, `${ch.heroes} heroes vs ${ch.enemies.length + (ch.reinforcements ? ch.reinforcements.units.length : 0)} horde${ch.reinforcements ? ' (+reinf.)' : ''}`, x + w / 2, y + 180, 11.5, '#cbbd9d', 'center', '500');
    if (unlocked) app.buttons.push({ id: 'chapter', x, y, w, h, data: i });
  });
  // Roster strip.
  panel(ctx, 52, 452, 760, 150);
  text(ctx, 'THE EMBERWATCH — eight souls, one tower of fire', 72, 474, 14, '#ffd76a', 'left', '800');
  HEROES.forEach((hero, i) => {
    const cx = 112 + i * 92;
    const xp = app.campaign.heroXp[hero.id] || 0;
    const fake = { id: 100 + i, side: 'hero', type: hero.cls, name: hero.name, facing: 1, flashT: 0, lungeT: 0 };
    drawUnitFigure(ctx, fake, cx, 556, 0.92, time);
    text(ctx, hero.name, cx, 574, 13, '#ffffff', 'center', '800');
    text(ctx, `${CLASSES[hero.cls].name.replace('Ember ', '').replace('Cinder ', '')} · Lv ${levelFromXp(xp)}`, cx, 591, 10.5, '#cbbd9d', 'center', '500');
  });
  // Feats trophy case.
  panel(ctx, 828, 452, 400, 150);
  const earned = app.campaign.feats.length;
  text(ctx, `🏆 FEATS ${earned}/12`, 848, 474, 14, '#ffd76a', 'left', '800');
  FEATS.forEach((feat, i) => {
    const fx = 848 + (i % 2) * 196, fy = 498 + Math.floor(i / 2) * 17;
    const has = app.campaign.feats.includes(feat.id);
    text(ctx, `${has ? '★' : '☆'} ${feat.name}`, fx, fy, 11.5, has ? '#ffd76a' : '#8a8296', 'left', has ? '700' : '500');
  });
  // Buttons.
  const nextChapter = Math.min(app.campaign.unlocked, CHAPTERS.length - 1);
  button(ctx, app, 'chapter', 372, 622, 250, 52, `▶  ${app.campaign.unlocked > 0 ? 'Continue' : 'Begin'} — Chapter ${nextChapter + 1}`,
    { primary: true, size: 17, data: nextChapter });
  button(ctx, app, 'help', 642, 622, 170, 52, '? How to play', { size: 15 });
  button(ctx, app, 'mute', 828, 622, 90, 52, app.muted ? '🔇' : '🔊 Sound', { size: 14 });
  text(ctx, 'Keyboard + mouse · fully offline · progress saved in your browser', 640, 700, 12, '#a89878', 'center', '500');
  if (app.showHelp) drawHelpOverlay(ctx, app);
}

/** Chapter briefing: story, objective, both armies, and the ember rule. */
export function drawBriefing(ctx, app, time) {
  const i = app.selectedChapter;
  const ch = CHAPTERS[i];
  drawBackdrop(ctx, time, i);
  panel(ctx, 190, 44, 900, 632, 'rgba(22,15,30,0.94)', 'rgba(255,176,60,0.6)');
  text(ctx, `CHAPTER ${i + 1} OF 6`, 640, 82, 13, '#cbbd9d', 'center', '700');
  ctx.save();
  ctx.shadowColor = 'rgba(255,120,40,0.7)'; ctx.shadowBlur = 18;
  text(ctx, ch.title.toUpperCase(), 640, 118, 40, '#ffd76a', 'center', '800');
  ctx.restore();
  wrapText(ctx, ch.story, 640, 158, 780, 15.5, '#f3e9d2', 22, 'center');
  text(ctx, `🎯 ${ch.objective}   ·   ⏱ par ${ch.par} rounds   ·   ★ win · ★ no hero fallen · ★ beat par`,
    640, 222, 14, '#ffb03c', 'center', '700');
  text(ctx, `☆ Secondary: ${ch.secondary.text} (+300 score)${ch.reinforcements ? '   ·   ⚠ ' + ch.reinforcements.text : ''}   ·   ${DIFFICULTIES[app.campaign.difficulty || 'standard'].name}`,
    640, 244, 12.5, '#ffcf87', 'center', '600');
  // Armies.
  panel(ctx, 230, 260, 400, 202, 'rgba(255,150,60,0.07)', 'rgba(255,176,60,0.4)');
  text(ctx, `✦ THE EMBERWATCH (${ch.heroes})`, 430, 282, 14, '#ffd76a', 'center', '800');
  HEROES.slice(0, ch.heroes).forEach((hero, hi) => {
    const cx = 290 + (hi % 4) * 94, cy = 356 + Math.floor(hi / 4) * 74;
    const fake = { id: 200 + hi, side: 'hero', type: hero.cls, name: hero.name, facing: 1, flashT: 0, lungeT: 0 };
    drawUnitFigure(ctx, fake, cx, cy, 0.85, time);
    text(ctx, `${hero.name} Lv ${levelFromXp(app.campaign.heroXp[hero.id] || 0)}`, cx, cy + 14, 11.5, '#ffffff', 'center', '700');
  });
  panel(ctx, 650, 260, 400, 202, 'rgba(200,60,60,0.08)', 'rgba(255,110,90,0.4)');
  text(ctx, `☠ THE ASHEN HORDE (${ch.enemies.length}${ch.reinforcements ? ' +' + ch.reinforcements.units.length + ' reinf.' : ''})`, 850, 282, 14, '#ff9a8a', 'center', '800');
  ch.enemies.forEach(([type], ei) => {
    const cx = 710 + (ei % 4) * 94, cy = 356 + Math.floor(ei / 4) * 74;
    const fake = { id: 300 + ei, side: 'enemy', type, name: ENEMIES[type].name, facing: -1, flashT: 0, lungeT: 0 };
    drawUnitFigure(ctx, fake, cx, cy, 0.8, time);
    text(ctx, ENEMIES[type].name.split(',')[0].replace('Ashen ', ''), cx, cy + 14, 10.5, '#ffb8a8', 'center', '600');
  });
  // The rule that defines the game.
  panel(ctx, 230, 478, 820, 74, 'rgba(255,140,50,0.12)', '#ffb03c');
  text(ctx, '✦ THE DEAD HOLD THE LINE', 640, 500, 16, '#ffb03c', 'center', '800');
  wrapText(ctx, `A fallen unit becomes an Ember Spirit for ${EMBER.turns} rounds: enemies on it burn for ${EMBER.burnDamage}, heroes beside it gain +${EMBER.allyAtkBonus} ATK and mend ${EMBER.allyHeal}. Kindle it to detonate for ${EMBER.kindleDamage}.`,
    640, 526, 780, 13.5, '#f3e9d2', 18, 'center');
  button(ctx, app, 'begin', 470, 574, 340, 58, '⚔  BEGIN BATTLE', { primary: true, size: 20 });
  button(ctx, app, 'menu', 230, 574, 190, 58, '← Chapters', { size: 15 });
  button(ctx, app, 'help', 860, 574, 190, 58, '? How to play', { size: 15 });
  if (app.showHelp) drawHelpOverlay(ctx, app);
}

/** Victory / defeat: stars, score breakdown, XP and level-ups, new feats. */
export function drawResult(ctx, app, time) {
  const state = app.battle;
  const won = state.phase === 'victory';
  drawBackdrop(ctx, time, state.chapterIndex);
  // Confetti embers on victory.
  if (won) {
    for (let i = 0; i < 46; i++) {
      const x = (hash2(i, 71) * VIEW_W + Math.sin(time * 1.4 + i) * 22);
      const y = VIEW_H - ((time * (36 + hash2(i, 72) * 60) + hash2(i, 73) * VIEW_H) % VIEW_H);
      drawFlame(ctx, x, y, 5 + hash2(i, 74) * 7, time + i, 0.8);
    }
  }
  panel(ctx, 290, 52, 700, 616, 'rgba(22,15,30,0.95)', won ? '#ffb03c' : 'rgba(255,110,90,0.6)');
  ctx.save();
  ctx.shadowColor = won ? 'rgba(255,150,50,0.9)' : 'rgba(200,60,60,0.8)'; ctx.shadowBlur = 24;
  text(ctx, won ? '🏆 VICTORY' : '💀 DEFEAT', 640, 108, 50, won ? '#ffd76a' : '#ff8a7a', 'center', '800');
  ctx.restore();
  text(ctx, won ? `Chapter ${state.chapterIndex + 1} — ${state.chapter.title}: the line holds.`
    : 'The Emberwatch has fallen. But embers can be rekindled…', 640, 146, 15.5, '#f3e9d2', 'center', '600');
  if (won) {
    const stars = app.result.stars;
    for (let i = 0; i < 3; i++) {
      const sx = 560 + i * 80;
      const pop = 1 + Math.max(0, Math.sin(time * 3 - i)) * 0.08;
      text(ctx, i < stars ? '★' : '☆', sx, 196, 52 * pop, i < stars ? '#ffd76a' : '#6e6878', 'center', '800');
    }
    text(ctx, ['win', 'no hero fallen', `≤ par ${state.chapter.par} rounds`].map((s, i) => (i < stars ? '✔ ' : '· ') + s).join('    '),
      640, 232, 13, '#cbbd9d', 'center', '600');
  }
  // Score breakdown.
  const s = state.stats;
  const rows = [
    ['Rounds taken', state.round], ['Horde destroyed', s.kills],
    ['Heroes fallen', s.heroesFallen], ['Critical hits', s.crits],
    ['Ember Spirit kills', s.emberKills], ['Kindle kills', s.kindleKills],
    ['Healing done', s.healed + ' HP'], ['SCORE', app.result.score],
  ];
  rows.forEach(([label, val], i) => {
    const rx = 380 + (i % 2) * 280, ry = 272 + Math.floor(i / 2) * 34;
    const isScore = label === 'SCORE';
    text(ctx, label, rx, ry, isScore ? 17 : 14, isScore ? '#ffd76a' : '#cbbd9d', 'left', isScore ? '800' : '500');
    text(ctx, String(val), rx + 230, ry, isScore ? 22 : 15, isScore ? '#ffd76a' : '#ffffff', 'right', '800');
  });
  const sec = secondaryStatus(state);
  if (sec) {
    text(ctx, `${sec.done ? '★ Secondary complete' : '☆ Secondary missed'}: ${sec.text} (${sec.progress})${sec.done ? '  +' + sec.bonus + ' score' : ''}  ·  ${DIFFICULTIES[state.difficulty].name} ×${DIFFICULTIES[state.difficulty].scoreMult}`,
      640, 402, 13, sec.done ? '#ffd76a' : '#a89878', 'center', '700');
  }
  // XP gains.
  text(ctx, '✦ EXPERIENCE', 640, 424, 13, '#c9bdf0', 'center', '800');
  const heroes = state.units.filter((u) => u.side === 'hero');
  heroes.forEach((u, i) => {
    const cx = 640 - (heroes.length - 1) * 46 + i * 92;
    drawUnitFigure(ctx, { ...u, flashT: 0, lungeT: 0 }, cx, 492, 0.8, time, { alpha: u.alive ? 1 : 0.45 });
    text(ctx, u.name, cx, 508, 12, '#ffffff', 'center', '700');
    const newLevel = levelFromXp(u.xp + u.xpGained);
    text(ctx, `+${u.xpGained} XP`, cx, 522, 11.5, '#c9bdf0', 'center', '700');
    text(ctx, newLevel > u.level ? 'LEVEL ' + newLevel + '!' : 'Lv ' + newLevel,
      cx, 537, 11.5, newLevel > u.level ? '#ffd76a' : '#a898c8', 'center', '800');
  });
  if (app.result.newFeats.length) {
    text(ctx, '🏆 NEW FEATS: ' + app.result.newFeats.map((id) => FEATS.find((f) => f.id === id).name).join(' · '),
      640, 556, 14.5, '#ffd76a', 'center', '800');
  }
  const hasNext = won && state.chapterIndex < CHAPTERS.length - 1;
  if (hasNext) button(ctx, app, 'next', 470, 586, 340, 56, `▶  Chapter ${state.chapterIndex + 2}: ${CHAPTERS[state.chapterIndex + 1].title}`,
    { primary: true, size: 16 });
  else if (won) button(ctx, app, 'menu', 470, 586, 340, 56, '🔥 Campaign complete — chapters', { primary: true, size: 16 });
  else button(ctx, app, 'retry', 470, 586, 340, 56, '↻  Rekindle — try again', { primary: true, size: 17 });
  button(ctx, app, 'replay', 330, 586, 124, 56, '↻ Replay', { size: 14 });
  button(ctx, app, 'menu', 826, 586, 124, 56, '☰ Menu', { size: 14 });
}

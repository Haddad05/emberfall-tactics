// main.js — EMBERFALL TACTICS application shell: screens (menu → briefing →
// battle → victory/defeat), mouse + keyboard input, animation sequencing for
// movement/attacks, enemy AI turn pacing, campaign persistence, deterministic
// ?shot= staging for screenshots and the ?autotest= AI-vs-AI proof mode.

import { CHAPTERS, CLASSES, SKILLS, HEROES, levelFromXp } from './data.js';
import {
  createBattle, activeUnit, unitById, unitAt, reachableTiles, attackTiles,
  hasLineOfSight, moveUnit, performAttack, useSkill, kindleEmber, endActivation,
  aiTakeTurn, forecast, starRating, battleScore, featsForBattle, runAutotest, dealDamage,
} from './engine.js';
import { drawBattle, drawMenu, drawBriefing, drawResult, tileToScreen, screenToTile, VIEW_W, VIEW_H } from './render.js';
import { initAudio, toggleMute, isMuted, sfx } from './audio.js';
import { clamp, manhattan, key } from './util.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = parseInt(params.get('seed') || '7', 10);

const app = {
  screen: 'menu', battle: null, selectedChapter: 0,
  campaign: loadCampaign(),
  mouse: { x: -99, y: -99 }, buttons: [],
  ui: { mode: 'move', skillId: null, moveTiles: null, attackTiles: null, skillTiles: null,
    aoePreview: null, pathPreview: null, hoverTile: null, hoverUnitId: null, forecast: null },
  particles: [], floaters: [], projectiles: [], timers: [],
  animating: false, banner: null, bannerSub: null, bannerT: 0,
  showHelp: false, tutorial: null, result: null, resultRecorded: false, undo: null,
  time: 0, muted: false, shot: !!SHOT,
};

function loadCampaign() {
  try {
    const raw = localStorage.getItem('emberfall-campaign-v1');
    if (raw) return JSON.parse(raw);
  } catch { /* file:// or private mode — play session-only */ }
  return { unlocked: 0, stars: {}, feats: [], heroXp: {}, difficulty: 'standard' };
}
function saveCampaign() {
  try { localStorage.setItem('emberfall-campaign-v1', JSON.stringify(app.campaign)); } catch { /* ignore */ }
}

// ------------------------------------------------------------ battle flow
function startBattle(chapterIndex, seed = (Date.now() % 100000) + chapterIndex) {
  app.battle = createBattle(chapterIndex, seed, app.campaign.heroXp, app.campaign.difficulty || 'standard');
  app.undo = null;
  app.selectedChapter = chapterIndex;
  app.screen = 'battle';
  app.result = null; app.resultRecorded = false;
  app.particles = []; app.floaters = []; app.projectiles = []; app.timers = [];
  app.ui.mode = 'move'; app.ui.skillId = null;
  showBanner(`Chapter ${chapterIndex + 1}`, CHAPTERS[chapterIndex].title, 2.2);
  drainEvents();
  processTurn();
  announce(`${CHAPTERS[chapterIndex].title}. ${CHAPTERS[chapterIndex].objective}.`);
}

function announce(msg) { if (statusEl) statusEl.textContent = msg; }

function showBanner(title, sub, seconds = 1.6) {
  app.banner = title; app.bannerSub = sub; app.bannerT = seconds;
}

function schedule(delaySeconds, fn) {
  app.timers.push({ at: app.time + delaySeconds, fn });
}

/** After any activation change: hand control to the player or pace the AI. */
function processTurn() {
  const state = app.battle;
  if (!state || state.phase !== 'battle') { app.animating = false; return; }
  const active = activeUnit(state);
  if (!active) return;
  if (active.side === 'hero') {
    app.animating = false;
    app.undo = null;
    app.ui.mode = 'move'; app.ui.skillId = null;
    sfx.turn();
    updateTutorial();
    announce(`${active.name}'s turn. HP ${active.hp}/${active.maxHp}.`);
  } else {
    app.animating = true;
    schedule(0.75, () => {
      if (app.battle !== state || state.phase !== 'battle') return;
      aiTakeTurn(state, active);
      drainEvents();
      if (state.phase !== 'battle') { onBattleEnd(); return; }
      schedule(0.85, () => {
        if (app.battle !== state || state.phase !== 'battle') return;
        endActivation(state);
        drainEvents();
        if (state.phase !== 'battle') { onBattleEnd(); return; }
        processTurn();
      });
    });
  }
  refreshUi();
}

function updateTutorial() {
  const state = app.battle;
  if (state.chapterIndex !== 0 || state.round > 2) { app.tutorial = null; return; }
  const active = activeUnit(state);
  if (state.embers.size > 0) {
    app.tutorial = '✦ An Ember Spirit burns where a unit fell! Heroes beside it gain +3 ATK and mend; enemies on it burn. Kindle it to detonate.';
  } else if (active && active.moved && !active.acted) {
    app.tutorial = '⚔ Now strike: press Attack (or a skill), then click a red-highlighted enemy. The forecast never lies.';
  } else if (state.round === 1) {
    app.tutorial = '👆 Your hero glows gold. Click a teal tile to move — charwood and hills protect you. Then attack.';
  } else app.tutorial = null;
}

function onBattleEnd() {
  const state = app.battle;
  app.animating = true;
  const won = state.phase === 'victory';
  if (won) sfx.victory(); else sfx.defeat();
  showBanner(won ? '🏆 VICTORY' : '💀 DEFEAT',
    won ? 'The line holds.' : 'The embers fade…', 2.4);
  if (!app.resultRecorded) {
    app.resultRecorded = true;
    const stars = starRating(state);
    const totalStars = Object.values(app.campaign.stars).reduce((a, b) => a + b, 0) -
      (app.campaign.stars[state.chapterIndex] || 0) + stars;
    const earned = featsForBattle(state, totalStars);
    const newFeats = earned.filter((id) => !app.campaign.feats.includes(id));
    app.result = { stars, score: battleScore(state), newFeats };
    if (won) {
      app.campaign.stars[state.chapterIndex] =
        Math.max(app.campaign.stars[state.chapterIndex] || 0, stars);
      app.campaign.unlocked = Math.max(app.campaign.unlocked,
        Math.min(state.chapterIndex + 1, CHAPTERS.length - 1));
    }
    app.campaign.feats = [...new Set([...app.campaign.feats, ...earned])];
    for (const u of state.units) {
      if (u.side === 'hero' && u.xpGained > 0) {
        const before = levelFromXp(app.campaign.heroXp[u.refId] || 0);
        app.campaign.heroXp[u.refId] = (app.campaign.heroXp[u.refId] || 0) + u.xpGained;
        if (levelFromXp(app.campaign.heroXp[u.refId]) > before) sfx.levelup();
      }
    }
    saveCampaign();
  }
  schedule(2.0, () => { app.screen = 'result'; app.animating = false; });
  announce(won ? 'Victory!' : 'Defeat.');
}

/** Player finished acting (both move + action spent, or Wait pressed). */
function finishPlayerActivation() {
  const state = app.battle;
  app.animating = true;
  schedule(0.55, () => {
    if (app.battle !== state) return;
    if (state.phase !== 'battle') { onBattleEnd(); return; }
    endActivation(state);
    drainEvents();
    if (state.phase !== 'battle') { onBattleEnd(); return; }
    processTurn();
  });
}

function afterPlayerAction() {
  drainEvents();
  const actedUnit = app.battle ? activeUnit(app.battle) : null;
  if (actedUnit && actedUnit.acted) app.undo = null; // undo is move-only, before acting
  const state = app.battle;
  if (state.phase !== 'battle') { onBattleEnd(); return; }
  const active = activeUnit(state);
  refreshUi();
  updateTutorial();
  if (active && active.moved && active.acted) finishPlayerActivation();
}

// ------------------------------------------------------------ events → juice
/** Turn engine events into floaters, particles, projectiles and sound. */
function drainEvents() {
  const state = app.battle;
  if (!state) return;
  for (const ev of state.events.splice(0)) {
    const pos = ev.x !== undefined ? tileToScreen(ev.x, ev.y) : null;
    if (ev.type === 'move') {
      const unit = unitById(state, ev.unitId);
      if (unit) unit.pathQueue = ev.path.slice(1);
      sfx.move();
    } else if (ev.type === 'attack') {
      const attacker = unitById(state, ev.unitId);
      const target = unitById(state, ev.targetId);
      if (attacker && target) {
        attacker.lungeT = 0.001;
        if (ev.ranged) {
          const a = tileToScreen(attacker.px, attacker.py);
          const b = tileToScreen(target.x, target.y);
          app.projectiles.push({ x0: a.x, y0: a.y - 46, x1: b.x, y1: b.y - 40, t: 0,
            kind: attacker.type === 'archer' || attacker.type === 'cultist' ? 'arrow' : 'fire' });
          sfx.shoot();
        } else sfx.swing();
      }
    } else if (ev.type === 'damage' && pos) {
      const big = ev.amount >= 14;
      app.floaters.push({ x: pos.x, y: pos.y - 66, text: '-' + ev.amount, t: 0, life: 1.15,
        size: big ? 30 : 21, color: ev.cause === 'ember' || ev.cause === 'kindle' ? '#ffb03c' : '#ff7a6a' });
      burst(pos.x, pos.y - 34, ev.cause === 'attack' ? 'rgba(255,120,90,A)' : 'rgba(255,170,60,A)', big ? 22 : 12, 130);
      if (big) sfx.crit(); else sfx.hit();
    } else if (ev.type === 'miss' && pos) {
      app.floaters.push({ x: pos.x, y: pos.y - 66, text: 'MISS', t: 0, life: 1.0, size: 18, color: '#cfd8e8' });
      sfx.miss();
    } else if (ev.type === 'heal' && pos) {
      app.floaters.push({ x: pos.x, y: pos.y - 66, text: '+' + ev.amount, t: 0, life: 1.15, size: 21, color: '#8aff9a' });
      burst(pos.x, pos.y - 30, 'rgba(140,255,160,A)', 14, 70, true);
      sfx.heal();
    } else if (ev.type === 'aoe' && pos) {
      burst(pos.x, pos.y - 24, 'rgba(255,140,50,A)', 60, 240, true);
      burst(pos.x, pos.y - 24, 'rgba(255,220,150,A)', 30, 160, true);
      sfx.fire();
    } else if (ev.type === 'kindle' && pos) {
      burst(pos.x, pos.y - 26, 'rgba(255,170,60,A)', 70, 280, true);
      app.floaters.push({ x: pos.x, y: pos.y - 84, text: '✦ KINDLED!', t: 0, life: 1.4, size: 26, color: '#ffd76a' });
      sfx.kindle();
    } else if (ev.type === 'death' && pos) {
      burst(pos.x, pos.y - 30, 'rgba(255,160,70,A)', 34, 170, true);
      app.floaters.push({ x: pos.x, y: pos.y - 88, text: '✦ ember spirit', t: 0, life: 1.6, size: 17, color: '#ffcf87' });
      sfx.death();
      schedule(0.25, () => sfx.ember());
    } else if (ev.type === 'rebirth' && pos) {
      burst(pos.x, pos.y - 34, 'rgba(255,190,90,A)', 46, 200, true);
      app.floaters.push({ x: pos.x, y: pos.y - 88, text: '🕊 REBIRTH!', t: 0, life: 1.6, size: 24, color: '#ffd76a' });
      sfx.kindle();
    } else if (ev.type === 'skill') {
      sfx.shield();
    } else if (ev.type === 'banner') {
      showBanner(ev.title, ev.sub, 2.4);
      sfx.fire();
      announce(`${ev.title}. ${ev.sub}`);
    } else if (ev.type === 'summon' && pos) {
      burst(pos.x, pos.y - 26, 'rgba(255,120,60,A)', 40, 200, true);
      app.floaters.push({ x: pos.x, y: pos.y - 84, text: '☄ reinforcements!', t: 0, life: 1.5, size: 17, color: '#ff9a8a' });
      sfx.ember();
    } else if (ev.type === 'xp') {
      const unit = unitById(state, ev.unitId);
      if (unit) {
        const p = tileToScreen(unit.x, unit.y);
        app.floaters.push({ x: p.x, y: p.y - 92, text: '+' + ev.amount + ' XP', t: 0, life: 1.2, size: 14, color: '#c9bdf0' });
      }
    }
  }
}

function burst(x, y, color, count, speed, rise = false) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random() * 0.7) * speed;
    app.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - (rise ? 70 : 20),
      t: 0, life: 0.45 + Math.random() * 0.6, size: 2 + Math.random() * 3.4, color, grow: rise });
  }
}

// ------------------------------------------------------------ UI state
function skillTargetTiles(state, unit, skillId) {
  const skill = SKILLS[skillId];
  const tiles = [];
  if (skill.target === 'self') return [{ x: unit.x, y: unit.y }];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) {
    const d = manhattan(unit.x, unit.y, x, y);
    if (d < skill.range[0] || d > skill.range[1]) continue;
    if (skill.target === 'tile') {
      if (hasLineOfSight(state, unit.x, unit.y, x, y)) tiles.push({ x, y });
    } else {
      const occ = unitAt(state, x, y);
      if (!occ) continue;
      if (skill.target === 'enemy' && occ.side !== unit.side) tiles.push({ x, y });
      if (skill.target === 'ally' && occ.side === unit.side) tiles.push({ x, y });
    }
  }
  return tiles;
}

function refreshUi() {
  const ui = app.ui;
  ui.moveTiles = ui.attackTiles = ui.skillTiles = ui.aoePreview = ui.pathPreview = null;
  ui.forecast = null;
  const state = app.battle;
  if (!state || app.screen !== 'battle') return;
  const active = activeUnit(state);
  if (!active || active.side !== 'hero' || app.animating || state.phase !== 'battle') return;
  if (ui.mode === 'move' && !active.moved) {
    ui.moveTiles = [...reachableTiles(state, active).values()];
    if (ui.hoverTile) {
      const node = reachableTiles(state, active).get(key(ui.hoverTile.x, ui.hoverTile.y));
      if (node) ui.pathPreview = node.path;
    }
  } else if (ui.mode === 'attack' && !active.acted) {
    ui.attackTiles = attackTiles(state, active);
  } else if (ui.mode === 'skill' && !active.acted) {
    ui.skillTiles = skillTargetTiles(state, active, ui.skillId);
    const skill = SKILLS[ui.skillId];
    if (skill.aoe && ui.hoverTile &&
        ui.skillTiles.some((t) => t.x === ui.hoverTile.x && t.y === ui.hoverTile.y)) {
      ui.aoePreview = [];
      for (let dy = -skill.aoe; dy <= skill.aoe; dy++) for (let dx = -skill.aoe; dx <= skill.aoe; dx++) {
        const x = ui.hoverTile.x + dx, y = ui.hoverTile.y + dy;
        if (x >= 0 && y >= 0 && x < 10 && y < 8) ui.aoePreview.push({ x, y });
      }
    }
  }
  // Forecast for the hovered enemy in attack / damage-skill mode.
  if (ui.hoverUnitId && !active.acted) {
    const target = unitById(state, ui.hoverUnitId);
    if (target && target.alive && target.side === 'enemy') {
      const d = manhattan(active.x, active.y, target.x, target.y);
      let opts = null;
      if (ui.mode === 'attack' && d >= active.range[0] && d <= active.range[1]) opts = {};
      if (ui.mode === 'skill') {
        const skill = SKILLS[ui.skillId];
        if (skill.kind === 'damage' && !skill.aoe && d >= skill.range[0] && d <= skill.range[1]) {
          opts = { power: skill.power, pierce: skill.pierce, backstabSkill: ui.skillId === 'backstab' };
        }
      }
      if (opts) {
        ui.forecast = { ...forecast(state, active, target, opts),
          attackerName: active.name, targetName: target.name.split(',')[0], targetHp: target.hp };
      }
    }
  }
}

// ------------------------------------------------------------ input
function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: (ev.clientX - rect.left) * VIEW_W / rect.width,
           y: (ev.clientY - rect.top) * VIEW_H / rect.height };
}

canvas.addEventListener('mousemove', (ev) => {
  app.mouse = canvasPos(ev);
  if (app.screen === 'battle' && app.battle) {
    app.ui.hoverTile = screenToTile(app.mouse.x, app.mouse.y);
    const occ = app.ui.hoverTile ? unitAt(app.battle, app.ui.hoverTile.x, app.ui.hoverTile.y) : null;
    app.ui.hoverUnitId = occ ? occ.id : null;
    refreshUi();
  }
});

canvas.addEventListener('click', (ev) => {
  initAudio();
  app.mouse = canvasPos(ev);
  const btn = [...app.buttons].reverse().find((b) =>
    app.mouse.x >= b.x && app.mouse.x <= b.x + b.w && app.mouse.y >= b.y && app.mouse.y <= b.y + b.h);
  if (btn) { handleButton(btn); return; }
  if (app.screen === 'battle') handleBattleClick();
});

function handleButton(btn) {
  sfx.click();
  const state = app.battle;
  if (btn.id === 'help') app.showHelp = true;
  else if (btn.id === 'close-help') app.showHelp = false;
  else if (btn.id === 'mute') { initAudio(); app.muted = toggleMute(); }
  else if (btn.id === 'difficulty') { app.campaign.difficulty = btn.data; saveCampaign(); }
  else if (btn.id === 'undo') undoMove();
  else if (btn.id === 'chapter') { app.selectedChapter = btn.data; app.screen = 'briefing'; }
  else if (btn.id === 'menu') app.screen = 'menu';
  else if (btn.id === 'begin') startBattle(app.selectedChapter);
  else if (btn.id === 'next') { app.selectedChapter = state.chapterIndex + 1; app.screen = 'briefing'; }
  else if (btn.id === 'retry' || btn.id === 'replay') startBattle(state.chapterIndex);
  else if (btn.id === 'mode-attack') { app.ui.mode = 'attack'; app.ui.skillId = null; refreshUi(); }
  else if (btn.id.startsWith('skill-')) {
    const skillId = btn.id.slice(6);
    const skill = SKILLS[skillId];
    const active = activeUnit(state);
    if (skill.target === 'self') {
      useSkill(state, active, skillId, null);
      app.ui.mode = 'move';
      afterPlayerAction();
    } else {
      app.ui.mode = 'skill'; app.ui.skillId = skillId; refreshUi();
    }
  } else if (btn.id === 'kindle') {
    const active = activeUnit(state);
    if (kindleEmber(state, active, btn.data)) { app.ui.mode = 'move'; afterPlayerAction(); }
  } else if (btn.id === 'wait') {
    finishPlayerActivation();
  }
}

/** Undo the active hero's move (button or U) — only before they act. Restores
 *  position, HP (vent/ember damage), embers, stats and log to the pre-move snapshot. */
function undoMove() {
  const state = app.battle;
  const snap = app.undo;
  if (!state || !snap || app.animating) return;
  const unit = unitById(state, snap.unitId);
  if (!unit || unit.acted || state.activeId !== unit.id) return;
  Object.assign(unit, snap.unit);
  unit.pathQueue = [];
  state.embers = new Map(snap.embers.map(([k, e]) => [k, { ...e }]));
  state.stats = { ...snap.stats };
  state.log = [...snap.log];
  state.phase = snap.phase;
  state.events = [];
  app.undo = null;
  app.ui.mode = 'move'; app.ui.skillId = null;
  sfx.click();
  announce(`${unit.name} steps back. Move undone.`);
  refreshUi();
  updateTutorial();
}

function handleBattleClick() {
  const state = app.battle;
  if (!state || app.animating || state.phase !== 'battle' || app.showHelp) return;
  const active = activeUnit(state);
  if (!active || active.side !== 'hero') return;
  const tile = screenToTile(app.mouse.x, app.mouse.y);
  if (!tile) return;
  const ui = app.ui;
  if (ui.mode === 'move') {
    if (!active.moved && reachableTiles(state, active).has(key(tile.x, tile.y)) &&
        !(tile.x === active.x && tile.y === active.y)) {
      app.undo = { unitId: active.id,
        unit: { x: active.x, y: active.y, px: active.px, py: active.py, hp: active.hp,
          alive: active.alive, moved: false, facing: active.facing, deathT: active.deathT },
        embers: [...state.embers.entries()].map(([k, e]) => [k, { ...e }]),
        stats: { ...state.stats }, log: [...state.log], phase: state.phase };
      moveUnit(state, active, tile.x, tile.y);
      sfx.move();
      afterPlayerAction();
    }
  } else if (ui.mode === 'attack') {
    const target = unitAt(state, tile.x, tile.y);
    const d = manhattan(active.x, active.y, tile.x, tile.y);
    if (target && target.side === 'enemy' && d >= active.range[0] && d <= active.range[1] &&
        (active.range[1] <= 1 || hasLineOfSight(state, active.x, active.y, tile.x, tile.y))) {
      performAttack(state, active, target);
      ui.mode = 'move';
      afterPlayerAction();
    }
  } else if (ui.mode === 'skill') {
    const skill = SKILLS[ui.skillId];
    const tiles = skillTargetTiles(state, active, ui.skillId);
    if (!tiles.some((t) => t.x === tile.x && t.y === tile.y)) return;
    const target = skill.target === 'tile' ? tile : unitAt(state, tile.x, tile.y);
    useSkill(state, active, ui.skillId, target);
    ui.mode = 'move'; ui.skillId = null;
    afterPlayerAction();
  }
}

window.addEventListener('keydown', (ev) => {
  initAudio();
  const k = ev.key.toLowerCase();
  if (k === 'h') { app.showHelp = !app.showHelp; return; }
  if (k === 'u' && app.screen === 'battle') { undoMove(); return; }
  if (k === 'm') { app.muted = toggleMute(); return; }
  if (k === 'escape') {
    if (app.showHelp) app.showHelp = false;
    else { app.ui.mode = 'move'; app.ui.skillId = null; refreshUi(); }
    return;
  }
  if (app.screen !== 'battle' || !app.battle) {
    if (k === 'enter' && app.screen === 'menu') { app.screen = 'briefing'; }
    else if (k === 'enter' && app.screen === 'briefing') startBattle(app.selectedChapter);
    return;
  }
  const state = app.battle;
  const active = activeUnit(state);
  // Keyboard cursor over the grid.
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    ev.preventDefault();
    const cur = app.ui.hoverTile || (active ? { x: active.x, y: active.y } : { x: 0, y: 0 });
    if (k === 'arrowup') cur.y = clamp(cur.y - 1, 0, 7);
    if (k === 'arrowdown') cur.y = clamp(cur.y + 1, 0, 7);
    if (k === 'arrowleft') cur.x = clamp(cur.x - 1, 0, 9);
    if (k === 'arrowright') cur.x = clamp(cur.x + 1, 0, 9);
    app.ui.hoverTile = cur;
    const occ = unitAt(state, cur.x, cur.y);
    app.ui.hoverUnitId = occ ? occ.id : null;
    const p = tileToScreen(cur.x, cur.y);
    app.mouse = { x: p.x, y: p.y };
    refreshUi();
    return;
  }
  if (k === 'enter') { handleBattleClick(); return; }
  if (!active || active.side !== 'hero' || app.animating) return;
  if (k === ' ' || k === 'w') { ev.preventDefault(); finishPlayerActivation(); }
  else if (k === 'a' && !active.acted) { app.ui.mode = 'attack'; refreshUi(); }
  else if ((k === '1' || k === '2') && !active.acted) {
    const skillId = CLASSES[active.type].skills[Number(k) - 1];
    handleButton({ id: 'skill-' + skillId });
  }
});

// ------------------------------------------------------------ update loop
let lastTs = 0;
function frame(ts) {
  const dt = app.shot ? 0 : Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  if (!app.shot) app.time += dt;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

function update(dt) {
  if (dt === 0) return;
  // Timers.
  const due = app.timers.filter((t) => t.at <= app.time);
  app.timers = app.timers.filter((t) => t.at > app.time);
  for (const t of due) t.fn();
  if (app.bannerT > 0) app.bannerT -= dt;
  const state = app.battle;
  if (state) {
    for (const unit of state.units) {
      if (unit.flashT > 0) unit.flashT -= dt;
      if (unit.lungeT > 0) { unit.lungeT += dt * 3.2; if (unit.lungeT >= 1) unit.lungeT = 0; }
      if (!unit.alive && unit.deathT > 0) unit.deathT = Math.min(1, unit.deathT + dt * 1.4);
      // Walk the path tile by tile.
      if (unit.pathQueue && unit.pathQueue.length) {
        const next = unit.pathQueue[0];
        const dx = next.x - unit.px, dy = next.y - unit.py;
        const dist = Math.hypot(dx, dy);
        const step = dt * 5.2;
        if (dist <= step) { unit.px = next.x; unit.py = next.y; unit.pathQueue.shift(); }
        else { unit.px += dx / dist * step; unit.py += dy / dist * step; }
      } else { unit.px = unit.x; unit.py = unit.y; }
    }
  }
  for (const p of app.particles) {
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; p.vx *= 0.96;
  }
  app.particles = app.particles.filter((p) => p.t < p.life);
  for (const f of app.floaters) f.t += dt;
  app.floaters = app.floaters.filter((f) => f.t < f.life);
  for (const p of app.projectiles) p.t += dt * 2.6;
  app.projectiles = app.projectiles.filter((p) => p.t < 1);
}

function draw() {
  app.buttons = [];
  const time = app.shot ? 2.35 : app.time;
  if (app.screen === 'menu') drawMenu(ctx, app, time);
  else if (app.screen === 'briefing') drawBriefing(ctx, app, time);
  else if (app.screen === 'battle') drawBattle(ctx, app, time);
  else if (app.screen === 'result') drawResult(ctx, app, time);
  if (app.autotestText) {
    ctx.fillStyle = 'rgba(0,0,0,0.88)';
    ctx.fillRect(240, 120, 800, 480);
    ctx.font = '600 17px monospace'; ctx.textAlign = 'left'; ctx.fillStyle = '#8aff9a';
    app.autotestText.split('\n').forEach((line, i) => ctx.fillText(line, 270, 160 + i * 26));
  }
}

// ------------------------------------------------------------ shot staging
/** Deterministic staged scenes for screenshots — real renders of the game,
 *  posed mid-action so grid, ranges, turn order and ember spirits all read. */
function stageShot(name) {
  app.time = 2.35;
  if (name === 'menu') {
    app.campaign = { unlocked: 3, difficulty: 'standard', stars: { 0: 3, 1: 2, 2: 3 },
      feats: ['firstblood', 'untouched', 'sacrifice', 'swift', 'critter'],
      heroXp: { kael: 240, mira: 210, soren: 260, thea: 180, brann: 150, nyx: 120, odda: 90, rhea: 60 } };
    app.screen = 'menu';
    return;
  }
  if (name === 'victory') {
    app.campaign.heroXp = { kael: 340, mira: 310, soren: 360, thea: 280, brann: 250, nyx: 220, odda: 190, rhea: 160 };
    const state = createBattle(5, SEED, app.campaign.heroXp);
    state.phase = 'victory'; state.round = 7;
    Object.assign(state.stats, { kills: 10, heroesFallen: 0, crits: 6, emberKills: 2, kindleKills: 1, kindles: 2, healed: 74, bossKilled: true, ascended: true, enemySkillUses: 5 });
    state.units.forEach((u, i) => { if (u.side === 'hero') u.xpGained = 90 + i * 15; });
    app.battle = state;
    app.result = { stars: 3, score: 3845, newFeats: ['boss', 'kindler', 'legend'] };
    app.screen = 'result';
    return;
  }
  if (name === 'tactics') {
    // Chapter 2 ford: Mira the archer to move, teal move range + red bow range.
    app.campaign.heroXp = { kael: 120, mira: 140, soren: 110, thea: 90, brann: 60 };
    const state = createBattle(1, SEED, app.campaign.heroXp);
    state.round = 3;
    place(state, 'kael', 3, 2, 26); place(state, 'mira', 5, 5, 24);
    place(state, 'soren', 2, 5, 19); place(state, 'thea', 2, 3, 26); place(state, 'brann', 3, 7, 22);
    const foes = state.units.filter((u) => u.side === 'enemy');
    placeUnit(foes[0], 8, 1, 13); placeUnit(foes[1], 6, 4, 18); placeUnit(foes[2], 8, 5, 20);
    placeUnit(foes[3], 9, 7, 14); placeUnit(foes[4], 9, 3, 18);
    state.embers.set(key(5, 2), { x: 5, y: 2, turns: 3, fromHero: false, name: 'Ash Husk' });
    setActive(state, 'mira');
    app.battle = state; app.screen = 'battle'; app.animating = false;
    app.ui.mode = 'move';
    app.ui.hoverTile = { x: 6, y: 5 };
    app.ui.hoverUnitId = foes[1].id;
    refreshUi();
    // Show move range AND bow range together for the tactics shot.
    const mira = state.units.find((u) => u.refId === 'mira');
    app.ui.attackTiles = attackTiles(state, mira);
    app.ui.forecast = { ...forecast(state, mira, foes[1]), attackerName: 'Mira', targetName: foes[1].name, targetHp: foes[1].hp };
    app.tutorial = 'Teal = move range · Red = bow range 2–3 · the ember on the bridge burns the horde';
    return;
  }
  // cover: Chapter 6 boss battle at its dramatic peak, staged CLEAN — heroes
  // spread on the left, Brann's ember spirit holding the centre with the Kindle
  // button lit, a second ember top-right, and Vaelgor isolated on the right,
  // fully visible and threatening. No floater stack over the middle.
  app.campaign.heroXp = { kael: 340, mira: 310, soren: 360, thea: 280, brann: 250, nyx: 220, odda: 190, rhea: 160 };
  const state = createBattle(5, SEED, app.campaign.heroXp);
  state.round = 5;
  place(state, 'odda', 0, 5, 24); place(state, 'thea', 1, 4, 21);
  place(state, 'kael', 2, 3, 19); place(state, 'mira', 2, 1, 17);
  place(state, 'nyx', 4, 2, 15); place(state, 'soren', 4, 4, 22);
  place(state, 'rhea', 2, 6, 14);
  const brann = state.units.find((u) => u.refId === 'brann');
  brann.x = brann.px = 5; brann.y = brann.py = 4;
  dealDamage(state, brann, 999, null, 'attack'); // falls → Ember Spirit at (5,4)
  brann.deathT = 1;
  state.embers.set(key(6, 0), { x: 6, y: 0, turns: 2, fromHero: false, name: 'Cinder Imp' });
  const foes = state.units.filter((u) => u.side === 'enemy');
  // foes order: warlord, revenant, revenant, golem, cultist, cultist, whelp, brute
  placeUnit(foes[0], 8, 3, 62);  // Vaelgor — isolated, full figure, bar above half
  placeUnit(foes[1], 9, 0, 21);  // revenant, far corner
  placeUnit(foes[3], 8, 7, 38);  // golem, bottom right
  placeUnit(foes[4], 9, 2, 18);  // cultist
  placeUnit(foes[5], 9, 5, 12);  // cultist
  placeUnit(foes[6], 6, 4, 16);  // whelp on the vent, closing on Brann's ember
  for (const dead of [foes[2], foes[4], foes[7]]) { dead.alive = false; dead.hp = 0; dead.deathT = 1; }
  state.stats.kills = 3; state.stats.kindles = 1; state.stats.crits = 3;
  state.log = ['— Round 5 —', '✝ Brann has fallen. Their ember holds the line…',
    '🔥 Cinder Whelp crosses Brann\'s ember and burns for 7!',
    '✦ Soren is ember-blessed (+3 ATK).', 'Vaelgor advances on the tower…'];
  setActive(state, 'soren');
  app.battle = state; app.screen = 'battle'; app.animating = false;
  app.ui.mode = 'move'; app.ui.skillId = null;
  app.ui.hoverTile = { x: 5, y: 4 }; // cursor rests on Brann's ember
  app.ui.hoverUnitId = null;
  refreshUi();
  app.ui.moveTiles = null; app.ui.pathPreview = null; // clean board; Kindle is the call
  app.floaters = [];
  const emberPos = tileToScreen(5, 4);
  burst(emberPos.x, emberPos.y - 26, 'rgba(255,170,60,A)', 18, 110, true);
  for (const p of app.particles) p.t = 0.22;
  app.tutorial = '✦ Brann fell — his Ember Spirit holds the centre. Soren, ember-blessed, can Kindle it. Vaelgor is coming.';
}

function place(state, refId, x, y, hp) {
  const u = state.units.find((v) => v.refId === refId);
  placeUnit(u, x, y, hp);
}
function placeUnit(u, x, y, hp) {
  u.x = u.px = x; u.y = u.py = y;
  if (hp !== undefined) u.hp = Math.min(hp, u.maxHp);
  u.facing = u.side === 'hero' ? 1 : -1;
}
function setActive(state, refId) {
  const u = state.units.find((v) => v.refId === refId);
  state.activeId = u.id;
  state.queue = state.units.filter((v) => v.alive && v.id !== u.id)
    .sort((a, b) => b.speed - a.speed).map((v) => v.id);
  u.moved = false; u.acted = false;
}

// ------------------------------------------------------------ boot
if (params.get('autotest')) {
  const results = runAutotest([1, 2, 3, 4, 5]);
  const wins = results.filter((r) => r.phase === 'victory').length;
  const hangs = results.filter((r) => r.phase === 'battle').length;
  const lines = results.map((r) =>
    `ch${r.chapter} seed${r.seed}: ${r.phase} rounds=${r.rounds} heroes=${r.heroesLeft} emberK=${r.emberKills}+${r.kindleKills}`);
  const pass = hangs === 0 && wins >= 20;
  app.autotestText = [`AUTOTEST ${pass ? 'PASS' : 'FAIL'} — ${wins}/${results.length} AI victories, ${hangs} hangs`,
    ...lines.slice(0, 14)].join('\n');
  document.title = `EMBERFALL autotest ${pass ? 'PASS' : 'FAIL'} ${wins}/${results.length}`;
  window.__autotest = { results, wins, hangs, pass };
  announce(app.autotestText);
} else if (SHOT) {
  stageShot(SHOT);
}
app.muted = isMuted();
requestAnimationFrame(frame);

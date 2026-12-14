// engine.js — the complete rules of EMBERFALL TACTICS, DOM-free so the same code
// runs the browser game and the headless AI-vs-AI autotest: grid + terrain,
// Dijkstra movement, line of sight, initiative turn order, combat with damage
// forecasts, counters, status effects, the Ember Spirit signature rule, enemy
// AI brains per type, XP/levels, feats and star scoring.

import { TERRAIN, EMBER, CLASSES, HEROES, ENEMIES, SKILLS, ENEMY_SKILLS, DIFFICULTIES, ASCENSION, CHAPTERS, levelFromXp } from './data.js';
import { makeRng, clamp, manhattan, key } from './util.js';

export const GRID_W = 10;
export const GRID_H = 8;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

let nextId = 1;

/** Build a fresh battle state for a chapter. heroLevels: {heroId: xp} carried
 *  across the campaign; seed makes every roll reproducible. */
export function createBattle(chapterIndex, seed = 1, heroXp = {}, difficulty = 'standard') {
  const ch = CHAPTERS[chapterIndex];
  const state = {
    chapterIndex, chapter: ch, seed, rng: makeRng(seed),
    difficulty: DIFFICULTIES[difficulty] ? difficulty : 'standard',
    reinforcementsArrived: false,
    grid: ch.map.map((row) => row.split('')),
    units: [], embers: new Map(), // key -> {x,y,turns,fromHero,name}
    round: 1, queue: [], activeId: null, phase: 'battle', // battle|victory|defeat
    log: [], stats: { damageTaken: 0, crits: 0, healed: 0, kills: 0, heroesFallen: 0,
      emberKills: 0, kindleKills: 0, kindles: 0, stormBest: 0, phoenixRose: false,
      bossKilled: false, ascended: false, enemySkillUses: 0, reinforcements: 0,
      heroDippedBelowHalf: false },
    featsEarned: [], events: [], // events drained by the renderer for animation/sound
  };
  const deployRows = [3, 4, 2, 5, 1, 6, 0, 7];
  for (let i = 0; i < ch.heroes; i++) {
    const hero = HEROES[i];
    const xp = heroXp[hero.id] || 0;
    const u = makeUnit('hero', hero.cls, i < 4 ? 0 : 1, deployRows[i], hero.name, hero.id);
    applyLevel(u, levelFromXp(xp));
    u.xp = xp; u.xpGained = 0;
    state.units.push(u);
  }
  for (const [type, x, y] of ch.enemies) state.units.push(spawnEnemy(state, type, x, y));
  state.queue = buildQueue(state);
  log(state, `Chapter ${chapterIndex + 1}: ${ch.title} — ${ch.objective}.`);
  beginActivation(state);
  return state;
}

/** Spawn a horde unit scaled by chapter and difficulty (initial deployment,
 *  chapter reinforcements and Vaelgor's ascension summons all share this). */
export function spawnEnemy(state, type, x, y) {
  const u = makeUnit('enemy', type, x, y, ENEMIES[type].name, type);
  const diff = DIFFICULTIES[state.difficulty];
  // Later chapters field tougher horde; the Warlord is tuned by hand (scale 0.7).
  const scale = ENEMIES[type].boss ? 0.7 : 1;
  u.atk += Math.round(state.chapterIndex * 0.7 * scale) + diff.atkBonus;
  u.maxHp = u.hp = Math.max(1, Math.round(u.maxHp * (1 + state.chapterIndex * 0.11 * scale) * diff.hpMult));
  return u;
}

function makeUnit(side, type, x, y, name, refId) {
  const base = side === 'hero' ? CLASSES[type] : ENEMIES[type];
  return {
    id: nextId++, side, type, refId, name, x, y, px: x, py: y, // px,py = render position
    maxHp: base.hp, hp: base.hp, atk: base.atk, def: base.def, move: base.move,
    range: base.range, speed: base.speed, crit: base.crit,
    alive: true, moved: false, acted: false, facing: side === 'hero' ? 1 : -1,
    cooldowns: {}, burn: 0, shield: 0, buffDef: 0, buffTurns: 0, evadeBuff: 0,
    sundered: 0, sunderTurns: 0, taunt: 0, braced: false, rebirthUsed: false,
    xp: 0, xpGained: 0, level: 1, kills: 0, animT: 0, flashT: 0, lungeT: 0, deathT: 0, ascended: false,
  };
}

function applyLevel(u, level) {
  u.level = level;
  const bonus = level - 1;
  u.maxHp += bonus * 3; u.hp = u.maxHp;
  u.atk += bonus;
  u.def += Math.floor(bonus / 2);
}

export const unitById = (state, id) => state.units.find((u) => u.id === id);
export const activeUnit = (state) => unitById(state, state.activeId);
export const terrainAt = (state, x, y) => TERRAIN[state.grid[y][x]];
export const unitAt = (state, x, y) => state.units.find((u) => u.alive && u.x === x && u.y === y);
export const inGrid = (x, y) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
export const heroesAlive = (state) => state.units.filter((u) => u.side === 'hero' && u.alive);
export const enemiesAlive = (state) => state.units.filter((u) => u.side === 'enemy' && u.alive);

function log(state, text) {
  state.log.push(text);
  if (state.log.length > 60) state.log.shift();
}
export function pushLog(state, text) { log(state, text); }

/** Initiative order: speed descending, heroes win ties; rebuilt each round. */
export function buildQueue(state) {
  return state.units.filter((u) => u.alive)
    .sort((a, b) => b.speed - a.speed || (a.side === b.side ? a.id - b.id : a.side === 'hero' ? -1 : 1))
    .map((u) => u.id);
}

/** Upcoming activations for the turn-order bar (active first). */
export function turnOrderPreview(state, count = 10) {
  const out = [];
  const ids = [state.activeId, ...state.queue];
  for (const id of ids) {
    const u = unitById(state, id);
    if (u && u.alive) out.push(u);
    if (out.length >= count) break;
  }
  return out;
}

/** Dijkstra over terrain costs. Returns Map key -> {x,y,cost,path:[{x,y}]}.
 *  Enemies block passage; allies may be passed through but not stopped on. */
export function reachableTiles(state, unit) {
  const start = key(unit.x, unit.y);
  const best = new Map([[start, { x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] }]]);
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    const curNode = best.get(key(cur.x, cur.y));
    if (cur.cost > curNode.cost) continue;
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!inGrid(nx, ny)) continue;
      const terr = terrainAt(state, nx, ny);
      const flying = unit.side === 'enemy' && ENEMIES[unit.type].flying;
      const stepCost = flying ? 1 : terr.cost;
      if (stepCost >= 99 && !flying) continue;
      if (flying && terr.blocks) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue; // cannot pass through foes
      const cost = cur.cost + stepCost;
      if (cost > unit.move) continue;
      const k = key(nx, ny);
      if (!best.has(k) || cost < best.get(k).cost) {
        best.set(k, { x: nx, y: ny, cost, path: [...curNode.path, { x: nx, y: ny }] });
        frontier.push({ x: nx, y: ny, cost });
      }
    }
  }
  // Cannot end on an occupied tile.
  for (const [k, node] of [...best]) {
    const occ = unitAt(state, node.x, node.y);
    if (occ && occ.id !== unit.id) best.delete(k);
  }
  return best;
}

/** Bresenham line of sight: ruin walls block ranged attacks and skills. */
export function hasLineOfSight(state, ax, ay, bx, by) {
  let x = ax, y = ay;
  const dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx - dy, guard = 0;
  while ((x !== bx || y !== by) && guard++ < 40) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === bx && y === by) break;
    if (terrainAt(state, x, y).blocks) return false;
  }
  return true;
}

/** Tiles a unit could attack from its current position (range ring + LOS). */
export function attackTiles(state, unit, range = unit.range) {
  const tiles = [];
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const d = manhattan(unit.x, unit.y, x, y);
    if (d < range[0] || d > range[1]) continue;
    if (range[1] > 1 && !hasLineOfSight(state, unit.x, unit.y, x, y)) continue;
    tiles.push({ x, y });
  }
  return tiles;
}

/** Is the attacker striking the target's back? (Facing = last move/attack dir.) */
export function isBackstab(attacker, target) {
  const dx = Math.sign(attacker.x - target.x);
  return dx !== 0 && dx === -target.facing;
}

/** Ember adjacency bonus: heroes beside an Ember Spirit fight harder. */
export function emberAtkBonus(state, unit) {
  if (unit.side !== 'hero') return 0;
  for (const e of state.embers.values()) {
    if (manhattan(unit.x, unit.y, e.x, e.y) === 1) return EMBER.allyAtkBonus;
  }
  return 0;
}

export function effectiveDef(state, unit) {
  return Math.max(0, unit.def + terrainAt(state, unit.x, unit.y).def + unit.buffDef - unit.sundered);
}

/** Full damage forecast — the same numbers the UI preview and the AI both use,
 *  so the preview never lies: hit %, crit %, damage, and counterattack. */
export function forecast(state, attacker, target, opts = {}) {
  const power = opts.power ?? 1;
  const pierce = opts.pierce ?? false;
  const heightBonus = terrainAt(state, attacker.x, attacker.y).height - terrainAt(state, target.x, target.y).height;
  let atk = attacker.atk + emberAtkBonus(state, attacker) + (heightBonus > 0 ? 2 : 0);
  if (attacker.type === 'scout' && isBackstab(attacker, target)) atk = Math.round(atk * 1.6);
  if (opts.backstabSkill && isBackstab(attacker, target)) atk = Math.round(atk * 1.375);
  const def = pierce ? 0 : effectiveDef(state, target);
  const damage = Math.max(1, Math.round(atk * power) - def);
  let hit = 92 - terrainAt(state, target.x, target.y).evade - target.evadeBuff;
  if (heightBonus > 0) hit += 10;
  if (heightBonus < 0) hit -= 10;
  if (isBackstab(attacker, target)) hit += 10;
  hit = clamp(hit, 35, 100);
  const critChance = clamp(attacker.crit + (isBackstab(attacker, target) ? 15 : 0) + (opts.critBonus || 0), 0, 100);
  const critDamage = Math.round(damage * 1.7);
  // Counterattack if the defender survives and the attacker is in its range.
  let counter = null;
  const d = manhattan(attacker.x, attacker.y, target.x, target.y);
  if (!opts.noCounter && target.hp > damage && d >= target.range[0] && d <= target.range[1] &&
      (target.range[1] <= 1 || hasLineOfSight(state, target.x, target.y, attacker.x, attacker.y))) {
    const cAtk = target.atk + emberAtkBonus(state, target);
    let cDmg = Math.max(1, cAtk - effectiveDef(state, attacker));
    if (target.braced) cDmg *= 2;
    counter = { damage: cDmg, hit: clamp(88 - terrainAt(state, attacker.x, attacker.y).evade, 35, 100) };
  }
  const foeSkillId = target.side === 'enemy' ? ENEMIES[target.type].skill : null;
  return { damage, hit, critChance, critDamage, counter, kills: damage >= target.hp + target.shield,
    heightBonus, backstab: isBackstab(attacker, target), emberBonus: emberAtkBonus(state, attacker),
    enemySkill: foeSkillId && (target.cooldowns[foeSkillId] || 0) === 0 ? ENEMY_SKILLS[foeSkillId].name : null };
}

function emit(state, ev) { state.events.push(ev); }

/** Apply damage, handle shield, death, Ember Spirit creation and Phoenix Rebirth.
 *  cause: 'attack' | 'ember' | 'kindle' | 'skill' | 'burn' | 'vent'. */
export function dealDamage(state, target, amount, source, cause = 'attack') {
  if (!target.alive || amount <= 0) return 0;
  let remaining = amount;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, remaining);
    target.shield -= absorbed; remaining -= absorbed;
  }
  target.hp -= remaining;
  target.flashT = 0.35;
  if (target.side === 'hero' && target.hp > 0 && target.hp < target.maxHp / 2) {
    state.stats.heroDippedBelowHalf = true;
  }
  if (target.side === 'hero') state.stats.damageTaken += remaining;
  emit(state, { type: 'damage', unitId: target.id, x: target.x, y: target.y, amount, cause });
  if (target.hp > 0) {
    if (target.side === 'enemy' && ENEMIES[target.type].boss && !target.ascended &&
        target.hp <= target.maxHp / 2) triggerAscension(state, target);
    return remaining;
  }
  // Phoenix Rebirth: Rhea rises once instead of becoming an ember.
  if (target.type === 'lancer' && !target.rebirthUsed) {
    target.rebirthUsed = true;
    target.hp = Math.round(target.maxHp * 0.4);
    state.stats.phoenixRose = true;
    log(state, `🕊 ${target.name} falls — and RISES in phoenix fire at ${target.hp} HP!`);
    emit(state, { type: 'rebirth', unitId: target.id, x: target.x, y: target.y });
    return remaining;
  }
  target.hp = 0; target.alive = false; target.deathT = 0.001;
  if (source && source.side !== target.side) { source.kills++; state.stats.kills++; }
  if (cause === 'ember') state.stats.emberKills++;
  if (cause === 'kindle') state.stats.kindleKills++;
  if (target.side === 'hero') {
    state.stats.heroesFallen++;
    log(state, `✝ ${target.name} has fallen. Their ember holds the line…`);
  } else {
    log(state, `☠ ${target.name} is destroyed.`);
    if (ENEMIES[target.type].boss) state.stats.bossKilled = true;
    if (source && source.side === 'hero') {
      const gained = ENEMIES[target.type].xp;
      source.xpGained += gained;
      emit(state, { type: 'xp', unitId: source.id, amount: gained });
    }
  }
  // THE DEAD HOLD THE LINE: the fallen become an Ember Spirit tile.
  state.embers.set(key(target.x, target.y),
    { x: target.x, y: target.y, turns: EMBER.turns, fromHero: target.side === 'hero', name: target.name });
  emit(state, { type: 'death', unitId: target.id, x: target.x, y: target.y, side: target.side });
  checkBattleEnd(state);
  return remaining;
}

export function healUnit(state, target, amount, source) {
  if (!target.alive) return 0;
  const healed = Math.min(amount, target.maxHp - target.hp);
  target.hp += healed;
  if (source && source.side === 'hero') state.stats.healed += healed;
  if (healed > 0) emit(state, { type: 'heal', unitId: target.id, x: target.x, y: target.y, amount: healed });
  return healed;
}

/** BOSS PHASE — ASHEN ASCENSION: at half HP Vaelgor erupts. +ATK/+crit, two
 *  Cinder Imps tear through beside him, and every passable tile around him
 *  cracks open into a burning ember vent. Fires once, mid-combat, with a banner. */
export function triggerAscension(state, boss) {
  boss.ascended = true;
  state.stats.ascended = true;
  boss.atk += ASCENSION.atkBonus;
  boss.crit += ASCENSION.critBonus;
  log(state, `🔥 ASHEN ASCENSION! Vaelgor erupts — +${ASCENSION.atkBonus} ATK, the ground cracks into ember vents!`);
  emit(state, { type: 'banner', title: '🔥 ASHEN ASCENSION', sub: 'Vaelgor erupts — imps summoned, vents torn open!' });
  emit(state, { type: 'aoe', unitId: boss.id, x: boss.x, y: boss.y, radius: 1, skill: 'ascension' });
  let vents = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = boss.x + dx, y = boss.y + dy;
    if (!inGrid(x, y) || (dx === 0 && dy === 0)) continue;
    if (['.', 'F', '^', '='].includes(state.grid[y][x])) { state.grid[y][x] = '*'; vents++; }
  }
  // Summon the imps on the nearest free passable tiles; they act from next round,
  // so the player gets one activation to react to the eruption.
  for (const type of ASCENSION.summons) {
    const spot = nearestFreeTile(state, boss.x, boss.y);
    if (!spot) break;
    const imp = spawnEnemy(state, type, spot.x, spot.y);
    state.units.push(imp);
    log(state, `☄ A ${ENEMIES[type].name} tears through the ash beside Vaelgor!`);
    emit(state, { type: 'summon', unitId: imp.id, x: spot.x, y: spot.y });
  }
  if (vents) log(state, `🌋 ${vents} ember vents burn around Vaelgor — do not stand there.`);
}

/** Nearest unoccupied passable tile to (x, y), spiralling outward. */
export function nearestFreeTile(state, x, y) {
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = x + dx, ny = y + dy;
      if (inGrid(nx, ny) && terrainAt(state, nx, ny).cost < 99 && !unitAt(state, nx, ny)) {
        return { x: nx, y: ny };
      }
    }
  }
  return null;
}

/** Signature enemy skill (imp spit, cultist mend, golem slam, revenant rend).
 *  target: a unit (mend/rend) or {x, y} tile (spit); slam needs no target. */
export function useEnemySkill(state, unit, target) {
  const skillId = ENEMIES[unit.type].skill;
  if (!skillId || (unit.cooldowns[skillId] || 0) > 0) return false;
  const skill = ENEMY_SKILLS[skillId];
  unit.cooldowns[skillId] = skill.cd;
  unit.acted = true;
  state.stats.enemySkillUses++;
  if (skill.kind === 'heal') {
    const healed = healUnit(state, target, skill.power, unit);
    log(state, `✚ ${unit.name} uses ${skill.name} — ${target.name} mends ${healed} HP.`);
    emit(state, { type: 'skill', unitId: unit.id, skill: skillId, x: target.x, y: target.y });
    return true;
  }
  if (skill.kind === 'shot') {
    performAttack(state, unit, target, { power: skill.power, critBonus: skill.critBonus,
      skillId, skillName: skill.name, rangeMax: skill.range[1] });
    return true;
  }
  // Area skills: spit blasts a tile, slam hits every hero beside the golem.
  const cx = skill.kind === 'slam' ? unit.x : target.x;
  const cy = skill.kind === 'slam' ? unit.y : target.y;
  unit.facing = cx >= unit.x ? 1 : -1;
  emit(state, { type: 'aoe', unitId: unit.id, x: cx, y: cy, radius: skill.aoe, skill: skillId });
  const victims = state.units.filter((u) => u.alive && u.side === 'hero' &&
    Math.abs(u.x - cx) <= skill.aoe && Math.abs(u.y - cy) <= skill.aoe);
  log(state, `${skill.icon} ${unit.name} uses ${skill.name}! ${victims.length} hero${victims.length === 1 ? '' : 'es'} caught.`);
  for (const v of victims) {
    const f = forecast(state, unit, v, { power: skill.power, noCounter: true });
    const dmg = Math.max(1, Math.round(f.damage * (0.9 + state.rng() * 0.2)));
    dealDamage(state, v, dmg, unit, 'skill');
    if (v.alive && skill.burn) { v.burn = Math.max(v.burn, skill.burn); log(state, `🔥 ${v.name} is burning!`); }
  }
  checkBattleEnd(state);
  return true;
}

/** Move the active unit along a reachable path; stepping on an ember burns foes
 *  and mends heroes, ember vents burn everyone. Returns the path for animation. */
export function moveUnit(state, unit, destX, destY) {
  const reach = reachableTiles(state, unit);
  const node = reach.get(key(destX, destY));
  if (!node) return null;
  unit.facing = destX >= unit.x ? 1 : -1;
  unit.x = destX; unit.y = destY; unit.moved = true;
  emit(state, { type: 'move', unitId: unit.id, path: node.path });
  const ember = state.embers.get(key(destX, destY));
  if (ember && unit.side === 'enemy' && !ENEMIES[unit.type].emberProof) {
    log(state, `🔥 ${unit.name} crosses ${ember.name}'s ember and burns for ${EMBER.burnDamage}!`);
    dealDamage(state, unit, EMBER.burnDamage, null, 'ember');
  }
  if (terrainAt(state, destX, destY).burn && !(unit.side === 'enemy' && ENEMIES[unit.type].emberProof)) {
    dealDamage(state, unit, terrainAt(state, destX, destY).burn, null, 'vent');
  }
  return node.path;
}

/** Resolve a basic attack (or a damage skill with opts) including counter. */
export function performAttack(state, attacker, target, opts = {}) {
  const f = forecast(state, attacker, target, opts);
  attacker.facing = target.x >= attacker.x ? 1 : -1;
  attacker.acted = true;
  attacker.lungeT = 0.001;
  emit(state, { type: 'attack', unitId: attacker.id, targetId: target.id, ranged: attacker.range[1] > 1 || (opts.rangeMax ?? 1) > 1, skill: opts.skillId || null });
  const roll = state.rng() * 100;
  if (roll >= f.hit) {
    log(state, `${attacker.name} attacks ${target.name} — MISS (${f.hit}% to hit${terrainAt(state, target.x, target.y).evade ? ', cover in the ' + terrainAt(state, target.x, target.y).name : ''}).`);
    emit(state, { type: 'miss', unitId: target.id, x: target.x, y: target.y });
  } else {
    const crit = state.rng() * 100 < f.critChance;
    const dmg = crit ? f.critDamage : f.damage;
    if (crit && attacker.side === 'hero') state.stats.crits++;
    log(state, `${attacker.name} ${opts.skillName ? 'uses ' + opts.skillName + ' on' : 'hits'} ${target.name} for ${dmg}${crit ? ' CRITICAL!' : ''}${f.backstab ? ' (backstab)' : ''}${f.emberBonus ? ' (ember-blessed)' : ''}.`);
    dealDamage(state, target, dmg, attacker, opts.skillId ? 'skill' : 'attack');
    if (target.alive && opts.burn) { target.burn = Math.max(target.burn, opts.burn); log(state, `🔥 ${target.name} is burning!`); }
    if (target.alive && opts.sunder) { target.sundered = opts.sunder; target.sunderTurns = 3; log(state, `⚒ ${target.name}'s armour is sundered (−${opts.sunder} DEF).`); }
    if (target.alive && opts.push) pushUnit(state, target, attacker, opts.push);
  }
  // Counterattack.
  if (target.alive && f.counter && state.phase === 'battle') {
    const cRoll = state.rng() * 100;
    target.facing = attacker.x >= target.x ? 1 : -1;
    emit(state, { type: 'attack', unitId: target.id, targetId: attacker.id, ranged: target.range[1] > 1, counter: true });
    if (cRoll < f.counter.hit) {
      log(state, `↩ ${target.name} counters ${attacker.name} for ${f.counter.damage}.`);
      dealDamage(state, attacker, f.counter.damage, target, 'attack');
    } else {
      log(state, `↩ ${target.name}'s counter misses ${attacker.name}.`);
      emit(state, { type: 'miss', unitId: attacker.id, x: attacker.x, y: attacker.y });
    }
  }
  checkBattleEnd(state);
  return f;
}

function pushUnit(state, target, from, tiles) {
  const dx = Math.sign(target.x - from.x), dy = Math.sign(target.y - from.y);
  for (let i = 0; i < tiles; i++) {
    const nx = target.x + dx, ny = target.y + dy;
    if (!inGrid(nx, ny) || terrainAt(state, nx, ny).cost >= 99 || unitAt(state, nx, ny)) {
      dealDamage(state, target, 3, from, 'skill'); // slammed into the wall
      log(state, `💥 ${target.name} slams into an obstacle (+3).`);
      return;
    }
    target.x = nx; target.y = ny; target.px = nx; target.py = ny;
  }
}

/** Area damage skill (Fireball, Volley, Ember Storm): hits everyone in the blast,
 *  friend or foe. Returns units hit. */
export function performAoE(state, caster, cx, cy, skillId) {
  const skill = SKILLS[skillId];
  caster.acted = true;
  caster.facing = cx >= caster.x ? 1 : -1;
  emit(state, { type: 'aoe', unitId: caster.id, x: cx, y: cy, radius: skill.aoe, skill: skillId });
  const hitUnits = state.units.filter((u) => u.alive &&
    Math.abs(u.x - cx) <= skill.aoe && Math.abs(u.y - cy) <= skill.aoe);
  const foesHit = hitUnits.filter((u) => u.side !== caster.side).length;
  if (skillId === 'emberstorm') state.stats.stormBest = Math.max(state.stats.stormBest, foesHit);
  log(state, `${caster.name} unleashes ${skill.name}! ${hitUnits.length} caught in the blast.`);
  for (const u of hitUnits) {
    const f = forecast(state, caster, u, { power: skill.power, noCounter: true });
    const dmg = Math.max(1, Math.round(f.damage * (0.9 + state.rng() * 0.2)));
    dealDamage(state, u, dmg, caster, 'skill');
    if (u.alive && skill.burn) u.burn = Math.max(u.burn, skill.burn);
  }
  checkBattleEnd(state);
  return hitUnits;
}

/** Kindle: a hero beside an Ember Spirit detonates it — the sacrifice becomes a weapon. */
export function kindleEmber(state, unit, emberKey) {
  const ember = state.embers.get(emberKey);
  if (!ember || unit.side !== 'hero') return false;
  if (manhattan(unit.x, unit.y, ember.x, ember.y) > 1) return false;
  unit.acted = true;
  state.stats.kindles++;
  state.embers.delete(emberKey);
  emit(state, { type: 'kindle', unitId: unit.id, x: ember.x, y: ember.y });
  log(state, `✦ ${unit.name} kindles ${ember.name}'s spirit — it bursts in fire!`);
  for (const u of state.units.filter((v) => v.alive && v.side === 'enemy' &&
      Math.abs(v.x - ember.x) <= EMBER.kindleRadius && Math.abs(v.y - ember.y) <= EMBER.kindleRadius)) {
    dealDamage(state, u, EMBER.kindleDamage, unit, 'kindle');
  }
  healUnit(state, unit, 4, unit);
  checkBattleEnd(state);
  return true;
}

/** Use a skill. target: unit (enemy/ally skills) or {x,y} (tile skills) or null (self). */
export function useSkill(state, unit, skillId, target) {
  const skill = SKILLS[skillId];
  if (!skill || (unit.cooldowns[skillId] || 0) > 0) return false;
  unit.cooldowns[skillId] = skill.cd;
  if (skill.kind === 'damage' && skill.aoe) { performAoE(state, unit, target.x, target.y, skillId); return true; }
  if (skill.kind === 'damage') {
    if (skill.dash) { // Phoenix Charge: move adjacent to the target first
      const spots = DIRS.map(([dx, dy]) => ({ x: target.x + dx, y: target.y + dy }))
        .filter((p) => inGrid(p.x, p.y) && terrainAt(state, p.x, p.y).cost < 99 && !unitAt(state, p.x, p.y))
        .sort((a, b) => manhattan(unit.x, unit.y, a.x, a.y) - manhattan(unit.x, unit.y, b.x, b.y));
      if (spots.length) { unit.x = spots[0].x; unit.y = spots[0].y; unit.px = unit.x; unit.py = unit.y; unit.moved = true; }
    }
    performAttack(state, unit, target, { power: skill.power, pierce: skill.pierce, burn: skill.burn,
      sunder: skill.sunder, push: skill.push, skillId, skillName: skill.name,
      backstabSkill: skillId === 'backstab', rangeMax: skill.range[1] });
    return true;
  }
  unit.acted = true;
  emit(state, { type: 'skill', unitId: unit.id, skill: skillId, x: unit.x, y: unit.y });
  if (skill.kind === 'heal') {
    if (skill.aoe) {
      log(state, `☀ ${unit.name}'s Radiance washes over the Emberwatch.`);
      for (const ally of state.units.filter((u) => u.alive && u.side === unit.side &&
          manhattan(unit.x, unit.y, u.x, u.y) <= skill.aoe)) healUnit(state, ally, skill.power, unit);
    } else {
      const healed = healUnit(state, target, skill.power, unit);
      log(state, `✚ ${unit.name} mends ${target.name} for ${healed} HP.`);
    }
    return true;
  }
  // Buffs.
  const who = skill.target === 'ally' ? target : unit;
  if (skillId === 'shieldwall') { who.buffDef += 5; who.buffTurns = 2; who.taunt = 2; log(state, `🛡 ${who.name} raises Shieldwall (+5 DEF, taunting).`); }
  if (skillId === 'brace') { who.buffDef += 4; who.buffTurns = 2; who.braced = true; log(state, `⚔ ${who.name} braces — counters will bite.`); }
  if (skillId === 'smokebomb') { who.evadeBuff = 40; who.burn = 0; log(state, `☁ ${who.name} vanishes into smoke (+40 evade).`); }
  if (skillId === 'runeshield') { who.shield += skill.shield; log(state, `⬡ ${unit.name} wards ${who.name} with a ${skill.shield} HP runeshield.`); }
  return true;
}

/** Start-of-activation upkeep: burn ticks, ember blessing, cooldowns, buffs fade. */
function beginActivation(state) {
  while (state.phase === 'battle') {
    const unit = activeUnit(state);
    if (!unit || !unit.alive) { advanceQueue(state); continue; }
    unit.moved = false; unit.acted = false;
    for (const k of Object.keys(unit.cooldowns)) if (unit.cooldowns[k] > 0) unit.cooldowns[k]--;
    if (unit.buffTurns > 0 && --unit.buffTurns === 0) { unit.buffDef = 0; unit.braced = false; unit.taunt = 0; }
    if (unit.sunderTurns > 0 && --unit.sunderTurns === 0) unit.sundered = 0;
    unit.evadeBuff = 0;
    // Ember Spirit blessing / burning at the start of the turn.
    const standing = state.embers.get(key(unit.x, unit.y));
    if (standing && unit.side === 'enemy' && !ENEMIES[unit.type].emberProof) {
      log(state, `🔥 ${unit.name} stands in ${standing.name}'s ember and burns for ${EMBER.burnDamage}!`);
      dealDamage(state, unit, EMBER.burnDamage, null, 'ember');
      if (!unit.alive) { advanceQueue(state); continue; }
    }
    if (unit.side === 'hero') {
      for (const e of state.embers.values()) {
        if (manhattan(unit.x, unit.y, e.x, e.y) === 1 && unit.hp < unit.maxHp) {
          const healed = healUnit(state, unit, EMBER.allyHeal, unit);
          if (healed) log(state, `✦ ${e.name}'s ember mends ${unit.name} (+${healed} HP, +${EMBER.allyAtkBonus} ATK nearby).`);
          break;
        }
      }
    }
    if (unit.burn > 0) {
      unit.burn--;
      log(state, `🔥 ${unit.name} burns for 4.`);
      dealDamage(state, unit, 4, null, 'burn');
      if (!unit.alive) { advanceQueue(state); continue; }
    }
    if (terrainAt(state, unit.x, unit.y).burn && !(unit.side === 'enemy' && ENEMIES[unit.type].emberProof)) {
      dealDamage(state, unit, terrainAt(state, unit.x, unit.y).burn, null, 'vent');
      if (!unit.alive) { advanceQueue(state); continue; }
    }
    return;
  }
}

function advanceQueue(state) {
  if (state.phase !== 'battle') return;
  while (state.queue.length) {
    const id = state.queue.shift();
    const u = unitById(state, id);
    if (u && u.alive) { state.activeId = id; return; }
  }
  // New round: embers fade, initiative rebuilt.
  state.round++;
  for (const [k, e] of [...state.embers]) {
    if (--e.turns <= 0) { state.embers.delete(k); log(state, `✦ ${e.name}'s ember fades to cold ash.`); }
  }
  // Chapter reinforcements arrive on their announced round, east edge.
  const reinf = state.chapter.reinforcements;
  if (reinf && !state.reinforcementsArrived && state.round >= reinf.round) {
    state.reinforcementsArrived = true;
    const arrived = [];
    for (const [type, x, y] of reinf.units) {
      const spot = unitAt(state, x, y) || terrainAt(state, x, y).cost >= 99
        ? nearestFreeTile(state, x, y) : { x, y };
      if (!spot) continue;
      const u = spawnEnemy(state, type, spot.x, spot.y);
      state.units.push(u);
      arrived.push(u);
      emit(state, { type: 'summon', unitId: u.id, x: spot.x, y: spot.y });
    }
    state.stats.reinforcements += arrived.length;
    if (arrived.length) {
      log(state, `⚠ Reinforcements! ${arrived.map((u) => u.name).join(' and ')} join the horde!`);
      emit(state, { type: 'banner', title: '⚠ REINFORCEMENTS', sub: reinf.text });
    }
  }
  state.queue = buildQueue(state);
  state.activeId = state.queue.shift() ?? null;
  log(state, `— Round ${state.round} —`);
}

/** End the active unit's activation and move to the next in initiative order. */
export function endActivation(state) {
  if (state.phase !== 'battle') return;
  advanceQueue(state);
  beginActivation(state);
}

export function checkBattleEnd(state) {
  if (state.phase !== 'battle') return;
  if (enemiesAlive(state).length === 0) {
    state.phase = 'victory';
    log(state, '🏆 Victory! The line holds.');
    emit(state, { type: 'victory' });
  } else if (heroesAlive(state).length === 0) {
    state.phase = 'defeat';
    log(state, '💀 The Emberwatch has fallen. Emberfall goes dark…');
    emit(state, { type: 'defeat' });
  }
}

/** Star rating: 1 for victory, +1 no hero fallen, +1 at/under par rounds. */
export function starRating(state) {
  if (state.phase !== 'victory') return 0;
  let stars = 1;
  if (state.stats.heroesFallen === 0) stars++;
  if (state.round <= state.chapter.par) stars++;
  return stars;
}

/** Secondary objective: one optional goal per chapter, +300 score on victory.
 *  Returns live progress so briefing, side panel and victory screen agree. */
export function secondaryStatus(state) {
  const sec = state.chapter.secondary;
  if (!sec) return null;
  const s = state.stats;
  let progress, done;
  if (sec.kind === 'kindle') { progress = `${Math.min(s.kindles, sec.target)}/${sec.target} kindled`; done = s.kindles >= sec.target; }
  else if (sec.kind === 'emberKill') { progress = `${Math.min(s.emberKills, sec.target)}/${sec.target} ember kills`; done = s.emberKills >= sec.target; }
  else if (sec.kind === 'crits') { progress = `${Math.min(s.crits, sec.target)}/${sec.target} crits`; done = s.crits >= sec.target; }
  else if (sec.kind === 'standing') { progress = `${heroesAlive(state).length} heroes standing`; done = state.phase === 'victory' && heroesAlive(state).length >= sec.target; }
  else { progress = s.heroDippedBelowHalf ? 'a hero dipped below half HP' : 'no hero below half HP yet'; done = state.phase === 'victory' && !s.heroDippedBelowHalf; }
  return { text: sec.text, progress, done, bonus: 300 };
}

/** Score for the victory screen: kills, speed, survival, secondary objective,
 *  scaled by the difficulty multiplier (Story ×0.7, Standard ×1, Ashen ×1.5). */
export function battleScore(state) {
  const s = state.stats;
  const sec = secondaryStatus(state);
  const base = Math.max(0, s.kills * 150 + heroesAlive(state).length * 200 +
    Math.max(0, (state.chapter.par + 4 - state.round)) * 60 + s.crits * 25 +
    s.emberKills * 120 + s.kindleKills * 120 - s.heroesFallen * 250 +
    (sec && sec.done ? sec.bonus : 0));
  return Math.round(base * DIFFICULTIES[state.difficulty].scoreMult);
}

/** Which of the 12 feats this battle earned (ids), given campaign context. */
export function featsForBattle(state, totalStars = 0) {
  const s = state.stats, won = state.phase === 'victory', out = [];
  if (won && state.chapterIndex === 0) out.push('firstblood');
  if (won && s.heroesFallen === 0) out.push('untouched');
  if (s.emberKills > 0) out.push('sacrifice');
  if (s.kindleKills > 0) out.push('kindler');
  if (won && state.round <= 6) out.push('swift');
  if (won && s.damageTaken < 20) out.push('flawless');
  if (s.crits >= 5) out.push('critter');
  if (s.healed >= 60) out.push('healer');
  if (s.stormBest >= 4) out.push('storm');
  if (s.phoenixRose) out.push('phoenix');
  if (s.bossKilled) out.push('boss');
  if (won && state.chapterIndex === CHAPTERS.length - 1 && totalStars >= 12) out.push('legend');
  return out;
}

// ---------------------------------------------------------------------------
// AI brains. One planner drives enemy turns in the game and both sides in the
// autotest. It scores every reachable tile × every action by expected value:
// damage dealt, kills, healing, terrain, ember danger, focus fire on the weak.
// ---------------------------------------------------------------------------

function expectedDamage(state, attacker, target, opts = {}) {
  const f = forecast(state, attacker, target, opts);
  let ev = (f.damage * (100 - f.critChance) + f.critDamage * f.critChance) / 100 * f.hit / 100;
  if (f.kills) ev += 26;                       // finishing a unit is priceless
  ev += (1 - target.hp / target.maxHp) * 6;    // focus the wounded
  if (target.taunt > 0) ev += 14;              // taunt pulls attacks
  if (f.counter) ev -= f.counter.damage * f.counter.hit / 100 * 0.7;
  return ev;
}

/** Plan and execute one full activation for `unit`. Returns action summary. */
export function aiTakeTurn(state, unit) {
  if (!unit.alive || state.phase !== 'battle') return 'dead';
  const foes = state.units.filter((u) => u.alive && u.side !== unit.side);
  const allies = state.units.filter((u) => u.alive && u.side === unit.side);
  if (!foes.length) return 'none';
  const brain = unit.side === 'enemy' ? ENEMIES[unit.type].ai : 'hero';
  const reach = reachableTiles(state, unit);
  const skills = unit.side === 'hero' ? CLASSES[unit.type].skills : [];
  let best = null;

  const consider = (score, plan) => { if (!best || score > best.score) best = { score, plan }; };

  for (const node of reach.values()) {
    const ox = unit.x, oy = unit.y;
    unit.x = node.x; unit.y = node.y; // hypothetical position for scoring
    const terr = terrainAt(state, node.x, node.y);
    let tileScore = terr.def * 1.6 + terr.evade * 0.08 + terr.height * 2;
    if (terr.burn) tileScore -= 8;
    const emberHere = state.embers.get(key(node.x, node.y));
    if (emberHere && unit.side === 'enemy' && !ENEMIES[unit.type].emberProof) tileScore -= 16;
    if (unit.side === 'hero') {
      for (const e of state.embers.values()) if (manhattan(node.x, node.y, e.x, e.y) === 1) tileScore += 5;
    }
    // Threat: standing next to many foes is dangerous for fragile units.
    const adjacentFoes = foes.filter((f) => manhattan(node.x, node.y, f.x, f.y) === 1).length;
    tileScore -= adjacentFoes * (unit.hp < unit.maxHp * 0.4 ? 5 : 1.5);
    if (brain === 'snipe' || unit.range[1] >= 3) tileScore -= adjacentFoes * 6;
    // Approach pressure so battles always converge and end.
    const nearest = Math.min(...foes.map((f) => manhattan(node.x, node.y, f.x, f.y)));
    tileScore -= nearest * (brain === 'snipe' ? 0.4 : 1.1);

    // Basic attacks from this tile.
    for (const foe of foes) {
      const d = manhattan(node.x, node.y, foe.x, foe.y);
      if (d < unit.range[0] || d > unit.range[1]) continue;
      if (unit.range[1] > 1 && !hasLineOfSight(state, node.x, node.y, foe.x, foe.y)) continue;
      consider(tileScore + expectedDamage(state, unit, foe) * 1.6, { node, kind: 'attack', targetId: foe.id });
    }
    // Signature enemy skill from this tile (imp/cultist/golem/revenant).
    const foeSkillId = unit.side === 'enemy' ? ENEMIES[unit.type].skill : null;
    if (foeSkillId && (unit.cooldowns[foeSkillId] || 0) === 0) {
      const es = ENEMY_SKILLS[foeSkillId];
      if (es.kind === 'heal') {
        for (const ally of allies) {
          if (ally.id === unit.id || ally.hp >= ally.maxHp * 0.65) continue;
          if (manhattan(node.x, node.y, ally.x, ally.y) > es.range[1]) continue;
          consider(tileScore + Math.min(es.power, ally.maxHp - ally.hp) * 1.7 + 4,
            { node, kind: 'enemySkill', targetId: ally.id });
        }
      } else if (es.kind === 'shot') {
        for (const foe of foes) {
          const d = manhattan(node.x, node.y, foe.x, foe.y);
          if (d < es.range[0] || d > es.range[1]) continue;
          if (!hasLineOfSight(state, node.x, node.y, foe.x, foe.y)) continue;
          consider(tileScore + expectedDamage(state, unit, foe,
            { power: es.power, critBonus: es.critBonus }) * 1.7 + 3,
            { node, kind: 'enemySkill', targetId: foe.id });
        }
      } else if (es.kind === 'slam') {
        const caught = foes.filter((f) => Math.abs(f.x - node.x) <= 1 && Math.abs(f.y - node.y) <= 1);
        if (caught.length) {
          const ev = caught.reduce((sum, f) => sum +
            expectedDamage(state, unit, f, { power: es.power, noCounter: true }), 0);
          consider(tileScore + ev * 1.7 + caught.length * 3, { node, kind: 'enemySkill' });
        }
      } else { // aoe spit at a hero's tile
        for (const foe of foes) {
          const d = manhattan(node.x, node.y, foe.x, foe.y);
          if (d < es.range[0] || d > es.range[1]) continue;
          if (!hasLineOfSight(state, node.x, node.y, foe.x, foe.y)) continue;
          let ev = 0;
          for (const f of foes) {
            if (Math.abs(f.x - foe.x) <= es.aoe && Math.abs(f.y - foe.y) <= es.aoe) {
              ev += expectedDamage(state, unit, f, { power: es.power, noCounter: true }) + 3; // +burn value
            }
          }
          consider(tileScore + ev * 1.6 + 2, { node, kind: 'enemySkill', targetTile: { x: foe.x, y: foe.y } });
        }
      }
    }
    // Skills from this tile (heroes).
    for (const skillId of skills) {
      if ((unit.cooldowns[skillId] || 0) > 0) continue;
      const skill = SKILLS[skillId];
      if (skillId === 'rebirth') continue;
      if (skill.kind === 'damage' && skill.aoe) {
        for (const foe of foes) {
          const d = manhattan(node.x, node.y, foe.x, foe.y);
          if (d < skill.range[0] || d > skill.range[1]) continue;
          let ev = 0, friendly = 0;
          for (const u of state.units) {
            if (!u.alive || Math.abs(u.x - foe.x) > skill.aoe || Math.abs(u.y - foe.y) > skill.aoe) continue;
            if (u.side !== unit.side) ev += expectedDamage(state, unit, u, { power: skill.power, noCounter: true });
            else friendly += 9;
          }
          consider(tileScore + ev * 1.5 - friendly, { node, kind: 'skill', skillId, targetTile: { x: foe.x, y: foe.y } });
        }
      } else if (skill.kind === 'damage') {
        for (const foe of foes) {
          const d = manhattan(node.x, node.y, foe.x, foe.y);
          if (d < skill.range[0] || d > skill.range[1]) continue;
          if (skill.range[1] > 1 && !skill.dash && !hasLineOfSight(state, node.x, node.y, foe.x, foe.y)) continue;
          consider(tileScore + expectedDamage(state, unit, foe, { power: skill.power, pierce: skill.pierce }) * 1.6 + 2,
            { node, kind: 'skill', skillId, targetId: foe.id });
        }
      } else if (skill.kind === 'heal') {
        const wounded = allies.filter((a) => a.hp < a.maxHp * 0.75);
        if (skill.aoe) {
          const near = wounded.filter((a) => manhattan(node.x, node.y, a.x, a.y) <= skill.aoe);
          if (near.length >= 2) consider(tileScore + near.length * 13, { node, kind: 'skill', skillId });
        } else {
          for (const ally of wounded) {
            if (manhattan(node.x, node.y, ally.x, ally.y) > skill.range[1]) continue;
            consider(tileScore + Math.min(skill.power, ally.maxHp - ally.hp) * 1.5,
              { node, kind: 'skill', skillId, targetId: ally.id });
          }
        }
      } else if (skill.kind === 'buff') {
        if (skill.target === 'ally') {
          const fragile = allies.filter((a) => a.id !== unit.id && a.shield === 0 &&
            manhattan(node.x, node.y, a.x, a.y) <= skill.range[1])
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (fragile && foes.some((f) => manhattan(fragile.x, fragile.y, f.x, f.y) <= 4)) {
            consider(tileScore + 11, { node, kind: 'skill', skillId, targetId: fragile.id });
          }
        } else if (adjacentFoes > 0 || nearest <= 3) {
          consider(tileScore + 9, { node, kind: 'skill', skillId });
        }
      }
    }
    // Kindle an adjacent ember if foes are in the burst.
    if (unit.side === 'hero') {
      for (const [ek, e] of state.embers) {
        if (manhattan(node.x, node.y, e.x, e.y) > 1) continue;
        const inBurst = foes.filter((f) => Math.abs(f.x - e.x) <= 1 && Math.abs(f.y - e.y) <= 1);
        if (inBurst.length) {
          const ev = inBurst.reduce((sum, f) => sum + Math.min(EMBER.kindleDamage, f.hp) + (f.hp <= EMBER.kindleDamage ? 26 : 0), 0);
          consider(tileScore + ev * 1.4, { node, kind: 'kindle', emberKey: ek });
        }
      }
    }
    // Pure repositioning (advance / retreat to heal range).
    consider(tileScore + (unit.hp < unit.maxHp * 0.3 ? nearest * 0.8 : 0), { node, kind: 'wait' });
    unit.x = ox; unit.y = oy;
  }

  if (!best) return 'wait';
  const { node, kind } = best.plan;
  if (node.x !== unit.x || node.y !== unit.y) moveUnit(state, unit, node.x, node.y);
  if (!unit.alive || state.phase !== 'battle') return kind;
  if (kind === 'attack') {
    const target = unitById(state, best.plan.targetId);
    if (target && target.alive) performAttack(state, unit, target);
  } else if (kind === 'skill') {
    const target = best.plan.targetTile || (best.plan.targetId ? unitById(state, best.plan.targetId) : null);
    useSkill(state, unit, best.plan.skillId, target);
  } else if (kind === 'enemySkill') {
    const target = best.plan.targetTile || (best.plan.targetId ? unitById(state, best.plan.targetId) : null);
    useEnemySkill(state, unit, target);
  } else if (kind === 'kindle') {
    kindleEmber(state, unit, best.plan.emberKey);
  }
  return kind;
}

/** Headless proof the game completes: AI vs AI across chapters and seeds.
 *  Returns per-battle results; a battle that hits the activation cap is a hang. */
export function runAutotest(seeds = [1, 2, 3], chapters = [0, 1, 2, 3, 4, 5], difficulty = 'standard') {
  const results = [];
  for (const chapterIndex of chapters) {
    for (const seed of seeds) {
      // Heroes enter later chapters levelled, as a campaign player would.
      const heroXp = {};
      for (const h of HEROES) heroXp[h.id] = chapterIndex * 70;
      const state = createBattle(chapterIndex, seed * 7919 + chapterIndex, heroXp, difficulty);
      let activations = 0;
      while (state.phase === 'battle' && activations < 600) {
        const unit = activeUnit(state);
        if (!unit) break;
        aiTakeTurn(state, unit);
        activations++;
        if (state.phase === 'battle') endActivation(state);
      }
      results.push({ chapter: chapterIndex + 1, seed, phase: state.phase, rounds: state.round,
        activations, heroesLeft: heroesAlive(state).length, enemiesLeft: enemiesAlive(state).length,
        emberKills: state.stats.emberKills, kindleKills: state.stats.kindleKills,
        kindles: state.stats.kindles, ascended: state.stats.ascended,
        enemySkillUses: state.stats.enemySkillUses, reinforcements: state.stats.reinforcements,
        secondary: secondaryStatus(state)?.done ?? false,
        stars: starRating(state), score: battleScore(state) });
    }
  }
  return results;
}

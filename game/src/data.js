// data.js — every number in EMBERFALL TACTICS lives here: 6 campaign chapters
// (each with a secondary objective; chapters 3 and 5 field reinforcements),
// 8 hero classes, 10 ashen enemy types (4 with signature skills), 16 hero
// skills, 12 feats, 3 difficulties and the terrain table.
// The engine (engine.js) is rules-only; tuning a class means editing this file.

/** Terrain: move cost to enter, defence bonus, hit-chance penalty for attackers,
 *  whether it blocks line of sight, and its height for high-ground bonuses.
 *  Map glyphs: . ashfield  F charwood  ~ meltwater  # ruin wall  ^ cinder hill
 *              = stone bridge  * ember vent (burning ground)                        */
export const TERRAIN = {
  '.': { name: 'Ashfield',   cost: 1, def: 0, evade: 0,  blocks: false, height: 0 },
  'F': { name: 'Charwood',   cost: 2, def: 2, evade: 15, blocks: false, height: 0 },
  '~': { name: 'Meltwater',  cost: 99, def: 0, evade: 0, blocks: false, height: 0 },
  '#': { name: 'Ruin Wall',  cost: 99, def: 0, evade: 0, blocks: true,  height: 2 },
  '^': { name: 'Cinder Hill', cost: 2, def: 1, evade: 5, blocks: false, height: 1 },
  '=': { name: 'Stone Bridge', cost: 1, def: 0, evade: 0, blocks: false, height: 0 },
  '*': { name: 'Ember Vent', cost: 1, def: 0, evade: 0, blocks: false, height: 0, burn: 3 },
};

/** The signature rule, in numbers: when a unit falls it becomes an Ember Spirit
 *  tile for EMBER_TURNS rounds. Enemies who enter or start a turn on it burn;
 *  heroes standing beside it fight harder and mend. Any hero next to an ember
 *  may KINDLE it — detonating the spirit in a burst of fire. The dead hold the line. */
export const EMBER = { turns: 4, burnDamage: 7, allyAtkBonus: 3, allyHeal: 3, kindleDamage: 9, kindleRadius: 1 };

/** 8 hero classes of the Emberwatch. range = [min, max] Manhattan tiles.
 *  Each hero carries exactly 2 of the 16 skills below. */
export const CLASSES = {
  knight:   { name: 'Ember Knight',   hp: 34, atk: 11, def: 5, move: 4, range: [1, 1], speed: 6,  crit: 10, color: '#e8b04b', cloak: '#8c2f1b', weapon: 'sword',  skills: ['shieldwall', 'flamebrand'], blurb: 'Tower shield, burning blade. The line itself.' },
  archer:   { name: 'Ash Archer',     hp: 24, atk: 10, def: 2, move: 5, range: [2, 3], speed: 9,  crit: 20, color: '#7ec8a9', cloak: '#2e5d4b', weapon: 'bow',    skills: ['piercing', 'volley'],       blurb: 'Shoots over walls from the charwood.' },
  pyromancer:{ name: 'Pyromancer',    hp: 22, atk: 12, def: 1, move: 4, range: [1, 2], speed: 7,  crit: 15, color: '#ff7a3c', cloak: '#5d1f6e', weapon: 'staff',  skills: ['fireball', 'emberstorm'],   blurb: 'Area fire. Friendly fire is real — mind the blast.' },
  cleric:   { name: 'Cinder Cleric',  hp: 26, atk: 7,  def: 3, move: 4, range: [1, 2], speed: 8,  crit: 5,  color: '#ffe9a8', cloak: '#7a6a2f', weapon: 'mace',   skills: ['mend', 'radiance'],         blurb: 'Heals the living, kindles the dead.' },
  spear:    { name: 'Spearwarden',    hp: 30, atk: 10, def: 4, move: 5, range: [1, 2], speed: 7,  crit: 12, color: '#6db3e8', cloak: '#274b73', weapon: 'spear',  skills: ['brace', 'impale'],          blurb: 'Strikes at reach; counters twice as hard.' },
  scout:    { name: 'Shadow Scout',   hp: 23, atk: 10, def: 2, move: 7, range: [1, 1], speed: 12, crit: 30, color: '#b8a6e8', cloak: '#2c2440', weapon: 'daggers', skills: ['backstab', 'smokebomb'],   blurb: 'Fastest blade. +60% damage from behind.' },
  smith:    { name: 'Runesmith',      hp: 28, atk: 8,  def: 4, move: 4, range: [1, 1], speed: 5,  crit: 8,  color: '#d8d8e0', cloak: '#4a4a55', weapon: 'hammer', skills: ['runeshield', 'sunder'],     blurb: 'Shields allies, cracks enemy armour.' },
  lancer:   { name: 'Phoenix Lancer', hp: 27, atk: 11, def: 3, move: 6, range: [1, 1], speed: 10, crit: 15, color: '#ff5d5d', cloak: '#731f2e', weapon: 'lance',  skills: ['charge', 'rebirth'],        blurb: 'Charges through lines; rises once from embers.' },
};

/** The named Emberwatch — one hero per class, they level across the campaign. */
export const HEROES = [
  { id: 'kael',  name: 'Kael',  cls: 'knight' },
  { id: 'mira',  name: 'Mira',  cls: 'archer' },
  { id: 'soren', name: 'Soren', cls: 'pyromancer' },
  { id: 'thea',  name: 'Thea',  cls: 'cleric' },
  { id: 'brann', name: 'Brann', cls: 'spear' },
  { id: 'nyx',   name: 'Nyx',   cls: 'scout' },
  { id: 'odda',  name: 'Odda',  cls: 'smith' },
  { id: 'rhea',  name: 'Rhea',  cls: 'lancer' },
];

/** 10 ashen enemy types. ai: how the horde thinks (see engine.js enemyBrain). */
export const ENEMIES = {
  husk:     { name: 'Ash Husk',       hp: 18, atk: 8,  def: 1, move: 4, range: [1, 1], speed: 5,  crit: 5,  color: '#9a8f85', scale: 1.0,  ai: 'rush',    xp: 30 },
  imp:      { name: 'Cinder Imp',     hp: 14, atk: 9,  def: 0, move: 6, range: [1, 2], speed: 11, crit: 20, color: '#ff9a4d', scale: 0.8,  ai: 'skirmish', xp: 35, skill: 'cinderspit' },
  stalker:  { name: 'Soot Stalker',   hp: 20, atk: 11, def: 2, move: 6, range: [1, 1], speed: 10, crit: 25, color: '#5a5a6e', scale: 0.95, ai: 'flank',   xp: 45 },
  cultist:  { name: 'Pyre Cultist',   hp: 18, atk: 11, def: 1, move: 4, range: [2, 3], speed: 7,  crit: 10, color: '#c44d6e', scale: 1.0,  ai: 'snipe',   xp: 50, skill: 'pyremend' },
  wraith:   { name: 'Smoke Wraith',   hp: 22, atk: 10, def: 2, move: 5, range: [1, 1], speed: 9,  crit: 15, color: '#a8c8d8', scale: 1.05, ai: 'flank',   xp: 55, ghost: true },
  brute:    { name: 'Char Brute',     hp: 38, atk: 13, def: 4, move: 3, range: [1, 1], speed: 4,  crit: 8,  color: '#7a4a3a', scale: 1.3,  ai: 'rush',    xp: 70 },
  golem:    { name: 'Magma Golem',    hp: 46, atk: 12, def: 7, move: 3, range: [1, 1], speed: 3,  crit: 5,  color: '#8c3a2a', scale: 1.45, ai: 'rush',    xp: 90, emberProof: true, skill: 'magmaslam' },
  whelp:    { name: 'Cinder Whelp',   hp: 24, atk: 12, def: 2, move: 6, range: [1, 2], speed: 10, crit: 15, color: '#e85d3c', scale: 1.1,  ai: 'skirmish', xp: 80, flying: true },
  revenant: { name: 'Ember Revenant', hp: 30, atk: 13, def: 3, move: 5, range: [1, 2], speed: 8,  crit: 15, color: '#ffb03c', scale: 1.15, ai: 'flank',   xp: 100, skill: 'aimedrend' },
  warlord:  { name: 'Vaelgor, Ashen Warlord', hp: 78, atk: 16, def: 6, move: 4, range: [1, 2], speed: 8, crit: 20, color: '#e8e0d0', scale: 1.6, ai: 'boss', xp: 300, boss: true },
};

/** 16 skills — 2 per hero class. kind: damage | heal | buff | debuff | dash.
 *  power multiplies ATK (damage) or is flat HP (heal). cd = cooldown in own turns. */
export const SKILLS = {
  shieldwall: { name: 'Shieldwall',    icon: '🛡', kind: 'buff',   target: 'self',  range: [0, 0], cd: 3, desc: '+5 DEF and taunt until next turn' },
  flamebrand: { name: 'Flamebrand',    icon: '🔥', kind: 'damage', target: 'enemy', range: [1, 1], cd: 2, power: 1.5, burn: 2, desc: '150% damage, sets the target burning' },
  piercing:   { name: 'Piercing Shot', icon: '➶', kind: 'damage', target: 'enemy', range: [2, 4], cd: 2, power: 1.3, pierce: true, desc: '130% damage, ignores DEF and cover' },
  volley:     { name: 'Arrow Volley',  icon: '☄', kind: 'damage', target: 'tile',  range: [2, 3], cd: 3, power: 0.9, aoe: 1, desc: '90% damage to a 3×3 area' },
  fireball:   { name: 'Fireball',      icon: '✸', kind: 'damage', target: 'tile',  range: [1, 3], cd: 2, power: 1.2, aoe: 1, burn: 2, desc: '120% blast, 3×3, ignites the ground' },
  emberstorm: { name: 'Ember Storm',   icon: '🌋', kind: 'damage', target: 'tile',  range: [1, 3], cd: 4, power: 1.0, aoe: 2, burn: 3, desc: '100% damage over a huge 5×5 storm' },
  mend:       { name: 'Mend',          icon: '✚', kind: 'heal',   target: 'ally',  range: [0, 3], cd: 1, power: 16, desc: 'Restore 16 HP to an ally' },
  radiance:   { name: 'Radiance',      icon: '☀', kind: 'heal',   target: 'ally',  range: [0, 0], cd: 4, power: 12, aoe: 2, desc: 'Heal all allies within 2 tiles for 12' },
  brace:      { name: 'Brace',         icon: '⚔', kind: 'buff',   target: 'self',  range: [0, 0], cd: 3, desc: '+4 DEF; counters deal double damage' },
  impale:     { name: 'Impale',        icon: '†', kind: 'damage', target: 'enemy', range: [1, 2], cd: 2, power: 1.4, push: 1, desc: '140% damage and shove the target back' },
  backstab:   { name: 'Backstab',      icon: '🗡', kind: 'damage', target: 'enemy', range: [1, 1], cd: 2, power: 1.6, desc: '160% damage; 220% from behind' },
  smokebomb:  { name: 'Smoke Bomb',    icon: '☁', kind: 'buff',   target: 'self',  range: [0, 0], cd: 3, desc: '+40 evade until next turn, shed burn' },
  runeshield: { name: 'Runeshield',    icon: '⬡', kind: 'buff',   target: 'ally',  range: [0, 3], cd: 2, shield: 14, desc: 'Grant an ally a 14 HP rune shield' },
  sunder:     { name: 'Sunder',        icon: '⚒', kind: 'damage', target: 'enemy', range: [1, 1], cd: 2, power: 1.1, sunder: 3, desc: '110% damage, −3 DEF for 3 turns' },
  charge:     { name: 'Phoenix Charge', icon: '➤', kind: 'damage', target: 'enemy', range: [2, 4], cd: 3, power: 1.5, dash: true, desc: 'Dash to the target: 150% damage' },
  rebirth:    { name: 'Rebirth',       icon: '🕊', kind: 'buff',   target: 'self',  range: [0, 0], cd: 99, desc: 'Passive: first death, rise at 40% HP' },
};

/** 4 signature enemy skills — real cooldowns, used by the AI planner, named in
 *  the battle log and shown on the enemy unit card with their cooldown state. */
export const ENEMY_SKILLS = {
  cinderspit: { name: 'Cinder Spit', icon: '☄', kind: 'aoe',  range: [1, 3], cd: 3, power: 0.8, aoe: 1, burn: 2, desc: '80% burning blast over a 3×3 area' },
  pyremend:   { name: 'Pyre Mend',   icon: '✚', kind: 'heal', range: [0, 3], cd: 3, power: 14, desc: 'Restore 14 HP to a wounded ally' },
  magmaslam:  { name: 'Magma Slam',  icon: '🌋', kind: 'slam', range: [1, 1], cd: 3, power: 0.95, aoe: 1, desc: '95% damage to every hero beside the golem' },
  aimedrend:  { name: 'Aimed Rend',  icon: '◎', kind: 'shot', range: [1, 2], cd: 3, power: 1.35, critBonus: 60, desc: '135% damage, +60% critical chance' },
};

/** 3 difficulties: enemy HP/ATK scaling and the score multiplier they pay. */
export const DIFFICULTIES = {
  story:    { name: 'Story',    hpMult: 0.8,  atkBonus: -2, scoreMult: 0.7, desc: '−20% HP · −2 ATK · score ×0.7' },
  standard: { name: 'Standard', hpMult: 1.0,  atkBonus: 0,  scoreMult: 1.0, desc: 'intended battle · score ×1.0' },
  ashen:    { name: 'Ashen',    hpMult: 1.25, atkBonus: 2,  scoreMult: 1.5, desc: '+25% HP · +2 ATK · score ×1.5' },
};

/** Vaelgor's second phase: below half HP he ascends — see engine triggerAscension. */
export const ASCENSION = { atkBonus: 3, critBonus: 10, summons: ['imp', 'imp'] };

/** 12 feats — checked by the engine at battle end and mid-battle. */
export const FEATS = [
  { id: 'firstblood', name: 'First Blood',        desc: 'Win Chapter 1: Ashes on the Road' },
  { id: 'untouched',  name: 'Untouched',          desc: 'Win a battle with no hero fallen' },
  { id: 'sacrifice',  name: 'The Dead Hold',      desc: 'An Ember Spirit burns an enemy to death' },
  { id: 'kindler',    name: 'Kindler',            desc: 'Kindle an ember and kill with the burst' },
  { id: 'swift',      name: 'Swift Victory',      desc: 'Win a battle in 6 rounds or fewer' },
  { id: 'flawless',   name: 'Flawless Line',      desc: 'Win taking under 20 total damage' },
  { id: 'critter',    name: 'Critical Mass',      desc: 'Land 5 critical hits in one battle' },
  { id: 'healer',     name: 'Keeper of Flames',   desc: 'Heal 60 HP in one battle' },
  { id: 'storm',      name: 'Stormcaller',        desc: 'Hit 4+ enemies with one Ember Storm' },
  { id: 'phoenix',    name: 'Phoenix Rising',     desc: 'Rhea falls and rises again' },
  { id: 'boss',       name: 'Ashes to Ashes',     desc: 'Defeat Vaelgor, the Ashen Warlord' },
  { id: 'legend',     name: 'Legend of Emberfall', desc: 'Finish the campaign with 12+ stars' },
];

/** 6 campaign chapters. Map rows are 10 wide × 8 tall. heroes = roster size fielded.
 *  Enemy spawns list [type, x, y]; heroes deploy on the left in HEROES order. */
export const CHAPTERS = [
  {
    title: 'Ashes on the Road', objective: 'Defeat the ashen patrol',
    story: 'The Ashen Horde burned the low road at dawn. The Emberwatch — eight souls and one tower of fire — marches to meet them. When one of ours falls, watch the ground: the dead hold the line.',
    heroes: 4, par: 4,
    secondary: { kind: 'kindle', target: 1, text: 'Kindle 1 Ember Spirit' },
    map: [
      '..........',
      '.FF....FF.',
      '.FF..^^...',
      '....#.....',
      '....#..F..',
      '...^^.....',
      '.F.....FF.',
      '..........',
    ],
    enemies: [['husk', 8, 1], ['husk', 8, 6], ['imp', 9, 3], ['husk', 7, 4]],
  },
  {
    title: 'The Meltwater Ford', objective: 'Cross the ford, rout the horde',
    story: 'Meltwater from the burning peaks has drowned the valley. Two stone bridges are the only way across — and the cultists hold the far bank with fire of their own.',
    heroes: 5, par: 4,
    secondary: { kind: 'noBelowHalf', target: 0, text: 'No hero below half HP' },
    map: [
      '....~~....',
      '.F..~~..F.',
      '....==....',
      '..^.~=..^.',
      '....~~....',
      '.FF.==.FF.',
      '....~~....',
      '....~~....',
    ],
    enemies: [['cultist', 8, 1], ['husk', 7, 3], ['stalker', 8, 5], ['imp', 9, 6], ['cultist', 9, 3]],
  },
  {
    title: 'Charwood Ambush', objective: 'Survive the ambush — defeat all',
    story: 'The charwood still smoulders from last winter\'s burning. Smoke wraiths drift between the black trunks, and something with wings circles above the canopy.',
    heroes: 6, par: 5,
    secondary: { kind: 'emberKill', target: 1, text: 'Ember Spirit burns a foe to death' },
    reinforcements: { round: 3, units: [['imp', 9, 0], ['stalker', 9, 7]], text: 'Round 3: a Cinder Imp and Soot Stalker flank in from the east' },
    map: [
      '.FF....FF.',
      '.FF.FF.FF.',
      '....FF....',
      'F..#..#..F',
      'F........F',
      '...FF.FF..',
      '.FF....FF.',
      '..........',
    ],
    enemies: [['wraith', 8, 2], ['stalker', 9, 4], ['whelp', 7, 1], ['husk', 8, 6], ['imp', 9, 6], ['wraith', 6, 4]],
  },
  {
    title: 'Vents of the Deep Fire', objective: 'Hold the vents — defeat all',
    story: 'Ember vents crack the earth here; the ground itself burns. Golems of living magma shrug off the flames. Ours do not — step carefully, or make the fire step for you.',
    heroes: 6, par: 5,
    secondary: { kind: 'kindle', target: 2, text: 'Kindle 2 Ember Spirits' },
    map: [
      '...*..*...',
      '.^^....^^.',
      '....##....',
      '.*..##..*.',
      '....##....',
      '.F..*...F.',
      '...^..^...',
      '..........',
    ],
    enemies: [['golem', 8, 3], ['brute', 7, 5], ['cultist', 9, 1], ['imp', 8, 6], ['stalker', 9, 4], ['husk', 7, 2]],
  },
  {
    title: 'The Revenant Court', objective: 'Break the court of the fallen',
    story: 'Vaelgor raises our own dead as ember revenants — spirits chained to ash. Free them the only way left. Their embers, at least, still remember whose side they were on.',
    heroes: 7, par: 5,
    secondary: { kind: 'standing', target: 6, text: '6+ heroes standing at victory' },
    reinforcements: { round: 3, units: [['wraith', 9, 0], ['imp', 9, 7]], text: 'Round 3: a Smoke Wraith and Cinder Imp join the court' },
    map: [
      '..#....#..',
      '..#..^^#..',
      '.....^^...',
      '.FF....FF.',
      '.FF.#..#..',
      '....#.....',
      '..^....^..',
      '..........',
    ],
    enemies: [['revenant', 8, 2], ['revenant', 8, 5], ['whelp', 9, 3], ['cultist', 9, 6], ['brute', 7, 4], ['wraith', 9, 1], ['stalker', 6, 6]],
  },
  {
    title: 'Emberfall', objective: 'Defeat Vaelgor, Ashen Warlord',
    story: 'The tower of fire stands behind you; the whole horde before you. Vaelgor himself has come to snuff the last flame. Let every fallen hero become a wall of fire. The dead hold the line.',
    heroes: 8, par: 7,
    secondary: { kind: 'crits', target: 5, text: 'Land 5 critical hits on the horde' },
    map: [
      '.^..##..^.',
      '....##....',
      '.FF....FF.',
      '...*..*...',
      '...*..*...',
      '.FF....FF.',
      '....##....',
      '.^..##..^.',
    ],
    enemies: [['warlord', 8, 3], ['revenant', 7, 1], ['revenant', 7, 6], ['golem', 8, 5], ['cultist', 9, 2], ['cultist', 9, 6], ['whelp', 6, 4], ['brute', 7, 4]],
  },
];

/** XP curve: level L needs 100*(L-1) cumulative XP; each level +3 HP, +1 ATK, +1 DEF every other. */
export const xpForLevel = (level) => 100 * (level - 1);
export const levelFromXp = (xp) => Math.min(10, 1 + Math.floor(xp / 100));

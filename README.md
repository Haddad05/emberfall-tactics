# 🔥 EMBERFALL TACTICS — the dead hold the line

[![make.fun](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Haddad05/emberfall-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Haddad05/emberfall-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

**Turn-based grid tactics on a burning isometric battlefield.** Eight souls of
the Emberwatch defend the last tower of fire against the Ashen Horde — and when
one of them falls, the battle is not over. It changes.

Entry for the make.fun bounty
[Make the best turn-based tactics game](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).

## The one mechanic: the dead hold the line

Every fallen unit becomes an **Ember Spirit** for 4 rounds — a flame ghost over
cracked, glowing ground:

| Ember Spirit | Effect |
|---|---|
| 🔥 **Burns the horde** | Enemies entering or starting a turn on it take **7 damage** |
| ✦ **Blesses the living** | Heroes beside it gain **+3 ATK** and mend **3 HP** each turn |
| 💥 **Kindle** | An adjacent hero can detonate it: **9 damage** to every foe around it |

So a death is never just a loss. It is a wall, a buff totem, and a bomb —
positioning your sacrifice is the deepest decision in the game, and the AI
planner (which drives the horde *and* proves the game in autotest) knows it:
it routes around your embers and kindles its own.

## Content (counted from the code)

- **6 campaign chapters** — Ashes on the Road → the Meltwater Ford → Charwood
  Ambush → Vents of the Deep Fire → the Revenant Court → **Emberfall**, where
  **Vaelgor, Ashen Warlord** waits. Each with story briefing, objective, par
  rounds, a 3-star rating (win / no hero fallen / beat par) and a **secondary
  objective** (+300 score, tracked live in the side panel). Chapters 3 and 5
  field **round-3 reinforcements**, announced in the briefing and by banner.
- **8 hero classes**, one named hero each, levelling across the campaign:
  Ember Knight, Ash Archer, Pyromancer, Cinder Cleric, Spearwarden, Shadow
  Scout, Runesmith, Phoenix Lancer (who rises once from her own embers).
- **10 ashen enemy types** with distinct AI brains — rush, skirmish, flank,
  snipe, boss: Ash Husk, Cinder Imp, Soot Stalker, Pyre Cultist, Smoke Wraith,
  Char Brute, Magma Golem (ember-proof), Cinder Whelp (flies), Ember Revenant,
  and the Warlord. Four types carry **signature enemy skills** with cooldowns,
  used by the AI and named in the log/forecast: Cinder Spit (burning 3×3),
  Pyre Mend (heals allies), Magma Slam (everyone beside the golem) and Aimed
  Rend (+60% crit). Below half HP Vaelgor triggers **ASHEN ASCENSION**: +3 ATK,
  two Cinder Imps summoned, and the ground around him cracks into ember vents.
- **16 skills** (2 per class) with cooldowns: Shieldwall, Flamebrand, Piercing
  Shot, Arrow Volley, Fireball, Ember Storm, Mend, Radiance, Brace, Impale,
  Backstab, Smoke Bomb, Runeshield, Sunder, Phoenix Charge, Rebirth.
- **12 feats**, XP/levels to 10, terrain that changes the plan (charwood cover,
  cinder hills, ruin walls blocking line of sight, meltwater, stone bridges,
  burning ember vents), initiative turn order, damage forecasts that never lie
  (hit %, crit, counter, backstab, high ground), burn/shield/taunt/sunder
  status effects, **undo-move** (button or `U`, before acting), **3 difficulties**
  (Story / Standard / Ashen — enemy HP/ATK scaling, score ×0.7/×1.0/×1.5), and a
  full menu → briefing → battle → victory loop.
- Isometric 2.5D canvas art, particles, projectiles, damage floaters and
  procedural WebAudio (ember-drone ambient + synth SFX). No assets, no network,
  no build step.

## How to play

Click a **teal tile** to move, then **Attack** or a skill and click a
red/orange target — the forecast on the right shows exact damage, hit chance,
crit, counter and any ready enemy skill before you commit. `Space` end turn ·
`U` undo move · `A` attack · `1`/`2` skills · `Esc` cancel · `H` help · `M`
mute · arrow keys + `Enter` also work. Pick Story/Standard/Ashen on the menu.
Defeat the whole horde; if every hero falls, Emberfall goes dark.

## Run it

Static files, no build step, no network:

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Hand-in (copies `game/` + `screenshots/` and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`?autotest=1` plays all 6 chapters AI-vs-AI across 5 seeds headlessly and
reports PASS/FAIL in the page title; screenshots in `screenshots/` are real
renders of the game (`?shot=cover|tactics|menu|victory&seed=7`, see
`shots.json`).

## Structure

`game/src/` is split one job per file: `data.js` (6 chapters + secondary objectives/reinforcements, 8 classes, 10
enemies, 16 hero skills + 4 enemy skills, 12 feats, 3 difficulties, terrain), `engine.js` (DOM-free rules:
Dijkstra movement, line of sight, initiative, combat + forecasts, Ember
Spirits, AI brains, autotest), `render.js` (isometric board, procedural unit
figures, HUD, screens), `audio.js` (procedural WebAudio), `util.js`
(deterministic RNG), `main.js` (screens, input, animation, campaign save).

MIT © 2026 NASRUL HADAD. All art, names and sounds are original and procedural.

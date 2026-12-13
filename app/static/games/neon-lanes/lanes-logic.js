/* Neon Lanes: game rules (no DOM and no drawing, so it can be tested on its own).
 *
 * The road has 3 or 5 lanes. Waves of obstacles scroll down. Each wave leaves a gap of open lanes,
 * and signs at the top warn you which lanes are blocked a moment before the wave appears.
 * Fair by construction: every open lane of one wave is within one lane of an open lane of the next,
 * so there is always a way through. The open lanes do NOT have to touch each other, so any lane can
 * be blocked at any time, including the middle one, from the very first wave.
 * Planning happens just before a wave's warning sign, so the game can react to a player who stays put.
 *
 * Coordinates: y is a fraction of the screen height (0 = top, 1 = bottom). Lanes are 0..lanes-1.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LanesLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const MODES = { cruise: { lanes: 3 }, highway: { lanes: 5 } };

  const PLAYER_Y = 0.84;
  const SPAWN_Y = -0.12;
  const HIT_Y = 0.075;            // how close in y counts as touching
  const HIT_X = 0.55;             // how close in lanes counts as touching
  const LANE_SPEED = 9;           // lanes per second when changing lane
  const START_LIVES = 3;
  const BASE_SPEED = 0.5;         // screens per second
  const MAX_SPEED = 1.4;
  const SPEED_GAIN = 0.012;       // per wave dodged
  const CRASH_SLOWDOWN = 0.85;
  const WAVES_PER_LEVEL = 8;
  const INVULNERABLE_SEC = 1.3;   // after a crash
  const FIRST_WAVE_AT = 2.2;      // seconds of calm at the start
  const SIGN_LINGER = 0.35;       // a sign stays visible this long after its wave appears

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // How hard each level is
  function difficulty(level, lanes) {
    const density = Math.min(0.85, 0.35 + 0.04 * (level - 1));
    return {
      gap: Math.max(0.6, 1.5 - 0.06 * (level - 1)),              // seconds between waves
      warn: Math.max(0.2, 1.0 - 0.05 * (level - 1)),             // how early the signs appear
      openWidth: clamp(Math.round(lanes * (1 - density)), 1, lanes - 1),   // how many lanes stay open
    };
  }

  function createWorld(mode, rng) {
    const lanes = MODES[mode].lanes;
    const middle = Math.floor(lanes / 2);
    return {
      mode,
      lanes,
      rng: rng || Math.random,
      status: "running",       // running | over
      time: 0,
      speed: BASE_SPEED,
      distance: 0,
      level: 1,
      lives: START_LIVES,
      score: 0,
      streak: 0,
      wavesCleared: 0,
      crashes: 0,
      topSpeed: BASE_SPEED,
      playerLane: middle,      // the lane the player is steering to
      playerPos: middle,       // where the car is drawn (moves smoothly towards playerLane)
      invulnerableUntil: 0,
      nextSpawnAt: FIRST_WAVE_AT,
      lastOpen: Array.from({ length: lanes }, (_, i) => i),   // at the start every lane counts as open
      wavesPlanned: 0,
      stillWaves: 0,           // waves in a row that the player dodged without changing lane
      lastClearLane: null,
      waves: [],
      obstacles: [],
      nextId: 1,
      events: [],              // the screen reads and clears this: sign, crash, clear, level, over
    };
  }

  // All ways to leave `width` lanes open so that every lane that was open in the previous wave
  // has an open lane next to it (or is open itself). That is what keeps the road fair.
  function validOpenSets(lanes, prevOpen, width) {
    const sets = [];
    for (let mask = 1; mask < (1 << lanes) - 1; mask++) {
      const open = [];
      for (let lane = 0; lane < lanes; lane++) if (mask & (1 << lane)) open.push(lane);
      if (open.length !== width) continue;
      if (prevOpen.every((x) => open.some((y) => Math.abs(x - y) <= 1))) sets.push(open);
    }
    return sets;
  }

  function planWave(world) {
    const { lanes } = world;
    const d = difficulty(world.level, lanes);
    const r = world.rng();
    // a little variety in how wide the opening is (but none on the very first wave)
    const variety = world.wavesPlanned === 0 ? 0 : r < 0.2 ? 1 : r > 0.85 ? -1 : 0;
    let width = clamp(d.openWidth + variety, 1, lanes - 1);

    // find the smallest allowed opening at least this wide (a wider one always exists)
    let sets = [];
    while (!sets.length && width <= lanes - 1) {
      sets = validOpenSets(lanes, world.lastOpen, width);
      width += 1;
    }

    // First wave: block the middle lane, so the player learns the signs straight away.
    // Later: if the player has been sitting in one lane, block that lane.
    const middle = Math.floor(lanes / 2);
    let avoid = null;
    if (world.wavesPlanned === 0) avoid = middle;
    else if (world.stillWaves >= 2) avoid = world.playerLane;
    if (avoid !== null) {
      const preferred = sets.filter((open) => !open.includes(avoid));
      if (preferred.length) sets = preferred;
    }

    const open = sets[Math.floor(world.rng() * sets.length)];
    const blocked = [];
    for (let lane = 0; lane < lanes; lane++) if (!open.includes(lane)) blocked.push(lane);

    const wave = {
      id: world.nextId++,
      spawnAt: world.nextSpawnAt,
      signAt: world.nextSpawnAt - d.warn,
      open,
      blocked,
      signed: false,
      spawned: false,
      crashed: false,
      cleared: false,
      kinds: blocked.map(() => (world.rng() < 0.5 ? "barrier" : "car")),
    };
    world.lastOpen = open;
    world.wavesPlanned += 1;
    world.nextSpawnAt += d.gap;
    world.waves.push(wave);
  }

  // Steer one lane left (-1) or right (+1)
  function move(world, direction) {
    if (world.status !== "running") return;
    world.playerLane = clamp(world.playerLane + direction, 0, world.lanes - 1);
  }

  function step(world, dt) {
    if (world.status !== "running") return;
    world.time += dt;

    // plan each wave just before its warning sign (so the plan can react to what the player is doing)
    while (world.time >= world.nextSpawnAt - difficulty(world.level, world.lanes).warn - 0.01) planWave(world);

    world.waves.forEach((wave) => {
      if (!wave.signed && world.time >= wave.signAt) {
        wave.signed = true;
        world.events.push({ type: "sign", wave: wave.id });
      }
      if (!wave.spawned && world.time >= wave.spawnAt) {
        wave.spawned = true;
        wave.blocked.forEach((lane, i) => {
          world.obstacles.push({ id: world.nextId++, wave: wave.id, lane, y: SPAWN_Y, kind: wave.kinds[i] });
        });
      }
    });

    // move the world and the car
    const dy = world.speed * dt;
    world.distance += dy;
    world.obstacles.forEach((o) => { o.y += dy; });
    const dx = world.playerLane - world.playerPos;
    const stepX = LANE_SPEED * dt;
    world.playerPos = Math.abs(dx) <= stepX ? world.playerLane : world.playerPos + Math.sign(dx) * stepX;

    // crashes
    const vulnerable = world.time >= world.invulnerableUntil;
    if (vulnerable) {
      const hit = world.obstacles.find(
        (o) => Math.abs(o.y - PLAYER_Y) < HIT_Y && Math.abs(o.lane - world.playerPos) < HIT_X
      );
      if (hit) crash(world, hit);
    }

    // waves that have fully passed the car without a crash are dodged
    world.waves.forEach((wave) => {
      if (!wave.spawned || wave.cleared || wave.crashed) return;
      const mine = world.obstacles.filter((o) => o.wave === wave.id);
      if (mine.length && mine.every((o) => o.y > PLAYER_Y + HIT_Y)) clearWave(world, wave);
    });

    // tidy up
    world.obstacles = world.obstacles.filter((o) => o.y < 1.2);
    world.waves = world.waves.filter((w) => !w.spawned || world.obstacles.some((o) => o.wave === w.id));
  }

  function crash(world, obstacle) {
    const wave = world.waves.find((w) => w.id === obstacle.wave);
    if (wave) wave.crashed = true;
    world.crashes += 1;
    world.lives -= 1;
    world.streak = 0;
    world.speed = Math.max(BASE_SPEED, world.speed * CRASH_SLOWDOWN);
    world.invulnerableUntil = world.time + INVULNERABLE_SEC;
    world.events.push({ type: "crash", lane: obstacle.lane });
    if (world.lives <= 0) {
      world.status = "over";
      world.events.push({ type: "over" });
    }
  }

  function clearWave(world, wave) {
    wave.cleared = true;
    world.wavesCleared += 1;
    world.stillWaves = world.playerLane === world.lastClearLane ? world.stillWaves + 1 : 0;
    world.lastClearLane = world.playerLane;
    const multiplier = 1 + Math.min(world.streak, 20) * 0.05;
    world.score += Math.round(10 * Math.min(world.level, 20) * multiplier);
    world.streak += 1;
    world.speed = Math.min(MAX_SPEED, world.speed + SPEED_GAIN);
    world.topSpeed = Math.max(world.topSpeed, world.speed);
    world.events.push({ type: "clear", streak: world.streak });

    const level = 1 + Math.floor(world.wavesCleared / WAVES_PER_LEVEL);
    if (level > world.level) {
      world.level = level;
      world.events.push({ type: "level", level });
    }
  }

  // Signs that should be showing right now: [{ lanes, progress }]
  function activeSigns(world) {
    return world.waves
      .filter((w) => w.signed && world.time < w.spawnAt + SIGN_LINGER)
      .map((w) => ({ lanes: w.blocked, progress: clamp((world.time - w.signAt) / (w.spawnAt - w.signAt), 0, 1) }));
  }

  return {
    MODES, PLAYER_Y, HIT_Y, HIT_X, START_LIVES, BASE_SPEED, MAX_SPEED, WAVES_PER_LEVEL,
    difficulty, createWorld, move, step, activeSigns,
  };
});
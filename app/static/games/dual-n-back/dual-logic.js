/* Dual N-Back: rules (no DOM, so it can be tested on its own).
 *
 * Two streams run at the same time: WHERE a square lights up (8 positions around a center) and
 * WHICH letter you hear. For each stream, answer "same as N steps ago?".
 * This follows the standard protocol: a block has 20 scored steps plus N warm-up steps,
 * with 6 position matches, 6 sound matches and 2 steps that are both (the 2 are counted inside the 6).
 * From 2-back on, many non-matches are "lures" (the item from one step nearer or further than N back).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DualLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const LETTERS = ["C", "H", "K", "L", "Q", "R", "S", "T"];   // the classic letter set: easy to tell apart by ear
  const POSITIONS = 8;
  const SCORED = 20;
  const MATCHES = { position: 6, sound: 6, both: 2 };
  const LURE_SHARE = 0.5;
  const UP_AT_MOST = 2;       // each stream with at most this many errors in a block: level up
  const DOWN_AT_LEAST = 6;    // either stream with at least this many errors: strike and level down
  const GHOST_LEVEL = 6;      // from this many cleared levels on, a dim decoy square flashes as well

  function shuffle(list, rng) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // One stream of values (0..size-1). `matchAt` says which steps must match the value N steps back.
  function makeStream(n, length, size, matchAt, rng, lureShare) {
    const values = [];
    for (let t = 0; t < length; t++) {
      if (t < n) {
        values.push(Math.floor(rng() * size));
        continue;
      }
      const target = values[t - n];
      if (matchAt.has(t)) {
        values.push(target);
        continue;
      }
      // not a match: a lure (one step off) about half the time from 2-back on, otherwise any other value
      const lures = [values[t - n + 1], values[t - n - 1]].filter((v) => v !== undefined && v !== target);
      if (n >= 2 && lures.length && rng() < lureShare) {
        values.push(lures[Math.floor(rng() * lures.length)]);
      } else {
        let v;
        do { v = Math.floor(rng() * size); } while (v === target);
        values.push(v);
      }
    }
    return values;
  }

  function makeBlock(n, rng, options) {
    const random = rng || Math.random;
    const lureShare = options && options.lureShare !== undefined ? options.lureShare : LURE_SHARE;
    const length = SCORED + n;
    const eligible = [];
    for (let t = n; t < length; t++) eligible.push(t);
    const order = shuffle(eligible, random);

    const bothSteps = order.slice(0, MATCHES.both);
    const posOnly = order.slice(MATCHES.both, MATCHES.position);
    const soundOnly = order.slice(MATCHES.position, MATCHES.position + (MATCHES.sound - MATCHES.both));
    const posAt = new Set([...bothSteps, ...posOnly]);
    const soundAt = new Set([...bothSteps, ...soundOnly]);

    const positions = makeStream(n, length, POSITIONS, posAt, random, lureShare);
    const letters = makeStream(n, length, LETTERS.length, soundAt, random, lureShare);
    return {
      n,
      length,
      positions,
      letters,
      positionMatch: positions.map((p, t) => t >= n && p === positions[t - n]),
      soundMatch: letters.map((l, t) => t >= n && l === letters[t - n]),
    };
  }

  // What happened on one step for one stream
  function judge(pressed, isMatch) {
    if (isMatch) return pressed ? "hit" : "miss";
    return pressed ? "false" : "reject";
  }

  // After a block: up, down or stay, from the errors (misses + false alarms) in each stream
  function blockOutcome(errorsPosition, errorsSound) {
    if (errorsPosition >= DOWN_AT_LEAST || errorsSound >= DOWN_AT_LEAST) return "down";
    if (errorsPosition <= UP_AT_MOST && errorsSound <= UP_AT_MOST) return "up";
    return "stay";
  }

  // How hard things are, from the current N and the number of levels cleared so far in this run.
  // Clearing a level never makes things easier again: speed, lures and decoys only go up.
  function difficulty(n, level) {
    return {
      stepMs: Math.max(1500, 3000 - 100 * (n - 1) - 60 * level),    // time for each step
      litMs: Math.max(350, 600 - 25 * level),                        // how long the square stays lit
      lureShare: Math.min(0.85, 0.4 + 0.05 * level),                 // share of non-matches that are near-misses
      ghost: level >= GHOST_LEVEL,                                   // a dim decoy square flashes too
      speechRate: Math.min(1.5, 1.1 + 0.03 * level),                 // spoken letters get quicker
    };
  }

  return { LETTERS, POSITIONS, SCORED, MATCHES, UP_AT_MOST, DOWN_AT_LEAST, GHOST_LEVEL, makeBlock, judge, blockOutcome, difficulty };
});
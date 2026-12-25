/* Tower Planner: puzzle logic (no DOM, so it can be tested on its own).
 *
 * A board is three pegs with different heights (capacities). Balls sit on pegs bottom to top.
 * You may only move the top ball of a peg, onto a peg that still has room.
 * A puzzle is a start arrangement and a goal arrangement; its "par" is the minimum number of moves.
 * We find par with a breadth-first search over every reachable arrangement.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TowerLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // Peg capacities for each number of balls. 3 balls on (3,2,1) is the classic Tower of London.
  const CAPS = { 3: [3, 2, 1], 4: [4, 3, 2], 5: [5, 3, 2], 6: [6, 4, 3] };

  const toKey = (pegs) => pegs.map((p) => p.join("")).join("|");
  const fromKey = (key) => key.split("|").map((s) => (s ? s.split("").map(Number) : []));

  function permutations(items) {
    if (items.length <= 1) return [items];
    const out = [];
    items.forEach((item, i) => {
      const rest = items.slice(0, i).concat(items.slice(i + 1));
      permutations(rest).forEach((p) => out.push([item].concat(p)));
    });
    return out;
  }

  const stateCache = {};

  // Every legal arrangement of `balls` balls on the pegs, as keys
  function allStates(balls) {
    if (stateCache[balls]) return stateCache[balls];
    const caps = CAPS[balls];
    const keys = new Set();
    const ids = Array.from({ length: balls }, (_, i) => i);
    permutations(ids).forEach((perm) => {
      for (let a = 0; a <= Math.min(caps[0], balls); a++) {
        for (let b = 0; b <= Math.min(caps[1], balls - a); b++) {
          const c = balls - a - b;
          if (c > caps[2]) continue;
          keys.add(toKey([perm.slice(0, a), perm.slice(a, a + b), perm.slice(a + b)]));
        }
      }
    });
    stateCache[balls] = Array.from(keys);
    return stateCache[balls];
  }

  // Returns the new pegs after moving the top ball from peg `from` to peg `to`, or null if illegal
  function applyMove(pegs, from, to, caps) {
    if (from === to || pegs[from].length === 0 || pegs[to].length >= caps[to]) return null;
    const next = pegs.map((p) => p.slice());
    next[to].push(next[from].pop());
    return next;
  }

  // Breadth-first search from a start key: distance and parent move for every reachable arrangement
  function search(startKey, caps) {
    const dist = new Map([[startKey, 0]]);
    const parent = new Map();
    const queue = [startKey];
    for (let head = 0; head < queue.length; head++) {
      const key = queue[head];
      const pegs = fromKey(key);
      for (let from = 0; from < 3; from++) {
        for (let to = 0; to < 3; to++) {
          const next = applyMove(pegs, from, to, caps);
          if (!next) continue;
          const nextKey = toKey(next);
          if (!dist.has(nextKey)) {
            dist.set(nextKey, dist.get(key) + 1);
            parent.set(nextKey, [key, [from, to]]);
            queue.push(nextKey);
          }
        }
      }
    }
    return { dist, parent };
  }

  function buildPuzzle(balls, startKey, goalKey, parent) {
    const solution = [];
    for (let key = goalKey; key !== startKey; ) {
      const [prev, move] = parent.get(key);
      solution.unshift(move);
      key = prev;
    }
    return {
      balls,
      caps: CAPS[balls],
      start: fromKey(startKey),
      goal: fromKey(goalKey),
      par: solution.length,
      solution,
    };
  }

  // A random puzzle whose minimum number of moves is `par` (or the hardest available if par is too high)
  function makePuzzle(balls, par, rng) {
    const random = rng || Math.random;
    const caps = CAPS[balls];
    const states = allStates(balls);
    let fallback = null;

    for (let attempt = 0; attempt < 40; attempt++) {
      const startKey = states[Math.floor(random() * states.length)];
      const { dist, parent } = search(startKey, caps);
      const exact = [];
      let farKey = startKey;
      let farDist = 0;
      dist.forEach((d, key) => {
        if (d === par) exact.push(key);
        if (d > farDist) {
          farDist = d;
          farKey = key;
        }
      });
      if (exact.length) {
        return buildPuzzle(balls, startKey, exact[Math.floor(random() * exact.length)], parent);
      }
      if (!fallback || farDist > fallback.dist) fallback = { startKey, farKey, dist: farDist, parent };
    }
    return buildPuzzle(balls, fallback.startKey, fallback.farKey, fallback.parent);
  }

  const isGoal = (pegs, goal) => toKey(pegs) === toKey(goal);

  return { CAPS, toKey, fromKey, allStates, applyMove, search, makePuzzle, isGoal };
});
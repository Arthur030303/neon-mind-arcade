/* N-Back
 * One tile of a 3x3 grid lights up at a time. Press Match when the lit tile is the same
 * as the one N steps ago. Otherwise do nothing.
 *  - A block is 20 scored steps (plus N warm-up steps that cannot match yet).
 *  - 85%+ accuracy: N goes up. Under 60%: a strike, and N goes down. 3 strikes ends the game.
 *  - From 2-back on, many non-matches are "lures": the tile one step off (N-1 or N+1 back).
 *  - Higher N means faster steps.
 * Flow: menu -> block (steps) -> block summary -> next block ... -> game over
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);

  const GRID = 9;                 // 3x3
  const SCORED_TRIALS = 20;       // scored steps per block
  const MAX_STRIKES = 3;
  const PROMOTE_AT = 0.85;
  const DEMOTE_BELOW = 0.6;
  const MATCH_SHARE = 0.3;        // share of scored steps that are matches
  const LURE_SHARE = 0.5;         // share of non-matches that are near-misses (N >= 2)
  const LIT_MS = 800;             // how long the tile stays lit
  const FEEDBACK_MS = 300;
  const BEST_KEY = "nma.nBack.best";

  const stepMs = (n) => Math.max(1300, 2200 - (n - 1) * 120); // full step length, faster at higher N

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const board = $("board");
  const frame = $("frame");
  const status = $("status");
  const detail = $("detail");
  const matchBtn = $("match");
  const progress = $("progress");
  const hud = {
    n: $("hud-n"),
    strikes: $("hud-strikes"),
    score: $("hud-score"),
    combo: $("hud-combo"),
    best: $("hud-best"),
  };

  const tiles = [];
  for (let i = 0; i < GRID; i++) {
    const tile = document.createElement("div");
    tile.className = "tile";
    board.appendChild(tile);
    tiles.push(tile);
  }

  // ---------- State ----------
  let state = null;
  let timers = [];

  function later(fn, ms) {
    const id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  function loadBest() {
    try {
      return Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      localStorage.setItem(BEST_KEY, String(value));
    } catch (err) {
      /* storage unavailable: ignore */
    }
  }

  // ---------- Sequence generation ----------
  const randInt = (max) => Math.floor(Math.random() * max);
  const pick = (list) => list[randInt(list.length)];

  function randomExcept(excluded) {
    let p;
    do {
      p = randInt(GRID);
    } while (p === excluded);
    return p;
  }

  function makeSequence(n) {
    const length = SCORED_TRIALS + n;
    const seq = [];
    for (let t = 0; t < length; t++) {
      if (t < n) {
        seq.push(randInt(GRID)); // warm-up steps: nothing to compare with yet
        continue;
      }
      const target = seq[t - n];
      if (Math.random() < MATCH_SHARE) {
        seq.push(target);
      } else {
        // Lure: the tile from one step nearer or further than N back (never equal to the target)
        const lures = [seq[t - n + 1], seq[t - n - 1]].filter((p) => p !== undefined && p !== target);
        if (n >= 2 && lures.length && Math.random() < LURE_SHARE) seq.push(pick(lures));
        else seq.push(randomExcept(target));
      }
    }
    return seq;
  }

  const isMatch = (seq, t, n) => t >= n && seq[t] === seq[t - n];

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function updateHud() {
    hud.n.textContent = `${state.n}-back`;
    hud.strikes.textContent = `${state.strikes}/${MAX_STRIKES}`;
    hud.score.textContent = state.score;
    hud.combo.textContent = state.combo;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  function setProgress(fraction) {
    const pct = Math.round(fraction * 100);
    progress.style.setProperty("--value", `${pct}%`);
    progress.setAttribute("aria-valuenow", String(pct));
  }

  function flash(kind) {
    frame.dataset.feedback = kind;
    later(() => delete frame.dataset.feedback, FEEDBACK_MS);
  }

  // ---------- Game flow ----------
  function startGame(startN) {
    clearTimers();
    state = {
      n: startN,
      startN,
      maxN: startN,
      strikes: 0,
      score: 0,
      combo: 0,
      best: loadBest(),
      blocks: 0,
      totals: { hit: 0, miss: 0, fa: 0, cr: 0 },
      seq: [],
      t: 0,
      open: false,
      responded: false,
      counts: null,
    };
    tiles.forEach((t) => t.classList.remove("is-lit"));
    show("game");
    sfx("start");
    startBlock();
  }

  function startBlock() {
    state.seq = makeSequence(state.n);
    state.t = 0;
    state.open = false;
    state.counts = { hit: 0, miss: 0, fa: 0, cr: 0 };
    setProgress(0);
    updateHud();
    detail.textContent = "";
    status.textContent =
      `${state.n}-back: press Match when the lit tile is the same as the one ` +
      `${state.n === 1 ? "just before" : `${state.n} steps ago`}.`;
    later(runTrial, 2800);
  }

  function runTrial() {
    const t = state.t;
    const pos = state.seq[t];

    tiles[pos].classList.add("is-lit");
    sfx("flash");
    state.responded = false;
    state.open = true;
    setProgress(t / state.seq.length);
    status.textContent = t < state.n ? "Remember this one" : `Same as ${state.n} back?`;

    later(() => tiles[pos].classList.remove("is-lit"), LIT_MS);
    later(endTrial, stepMs(state.n));
  }

  function onMatch() {
    if (!state || game.hidden || !state.open || state.responded) return;
    state.responded = true;
    sfx("tap");
    matchBtn.classList.add("is-pressed");
  }

  function endTrial() {
    state.open = false;
    matchBtn.classList.remove("is-pressed");

    const t = state.t;
    if (t >= state.n) {
      const match = isMatch(state.seq, t, state.n);
      const multiplier = 1 + Math.min(state.combo, 20) * 0.1;
      const c = state.counts;

      if (match && state.responded) {
        c.hit += 1;
        state.score += Math.round(20 * state.n * multiplier);
        state.combo += 1;
        sfx("correct", { step: Math.min(state.combo, 12) });
        flash("hit");
      } else if (match) {
        c.miss += 1;
        state.combo = 0;
        sfx("miss");
        flash("miss");
      } else if (state.responded) {
        c.fa += 1;
        state.combo = 0;
        sfx("wrong");
        flash("error");
      } else {
        c.cr += 1;
        state.score += Math.round(5 * state.n * multiplier);
        state.combo += 1;
      }
      updateHud();
    }

    state.t += 1;
    if (state.t >= state.seq.length) blockDone();
    else runTrial();
  }

  function blockDone() {
    const c = state.counts;
    const scored = c.hit + c.miss + c.fa + c.cr;
    const accuracy = scored ? (c.hit + c.cr) / scored : 0;
    const pct = Math.round(accuracy * 100);
    const t = state.totals;
    t.hit += c.hit; t.miss += c.miss; t.fa += c.fa; t.cr += c.cr;
    state.blocks += 1;
    setProgress(1);

    const matches = c.hit + c.miss;
    detail.textContent = `Matches found: ${c.hit} of ${matches}. False alarms: ${c.fa}.`;

    if (accuracy >= PROMOTE_AT) {
      state.n += 1;
      state.maxN = Math.max(state.maxN, state.n);
      status.textContent = `${pct}% accurate. Level up! Now ${state.n}-back.`;
      sfx("levelup");
    } else if (accuracy < DEMOTE_BELOW) {
      state.strikes += 1;
      const wasN = state.n;
      state.n = Math.max(1, state.n - 1);
      status.textContent = `${pct}% accurate. Strike ${state.strikes} of ${MAX_STRIKES}.` +
        (state.n < wasN ? ` Back to ${state.n}-back.` : "");
      sfx("wrong");
    } else {
      status.textContent = `${pct}% accurate. Staying at ${state.n}-back. Reach ${Math.round(PROMOTE_AT * 100)}% to level up.`;
      sfx("win");
    }
    updateHud();

    if (state.strikes >= MAX_STRIKES) later(endGame, 2800);
    else later(startBlock, 3600);
  }

  function endGame() {
    clearTimers();
    const t = state.totals;
    const answered = t.hit + t.miss + t.fa + t.cr;
    const accuracy = answered ? Math.round(((t.hit + t.cr) / answered) * 100) : 0;
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.score);
    state.best = Math.max(state.best, state.score);

    sfx("gameover");
    $("end-title").textContent = "Game over";
    $("end-text").textContent =
      `You found ${t.hit} of ${t.hit + t.miss} matches and made ${t.fa} false ${t.fa === 1 ? "alarm" : "alarms"}.` +
      (isNewBest ? " New best score!" : ` Best: ${state.best}.`);
    $("end-n").textContent = state.maxN;
    $("end-score").textContent = state.score;
    $("end-accuracy").textContent = `${accuracy}%`;
    $("end-blocks").textContent = state.blocks;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "n-back",
        mode: { 1: "warmup", 2: "standard", 3: "hard" }[state.startN] || "standard",
        score: state.score,
        level: state.maxN,
      });
    }
  }

  function backToMenu() {
    clearTimers();
    show("menu");
  }

  // ---------- Events ----------
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-start]");
    if (button) startGame(Number(button.dataset.start));
  });
  $("again").addEventListener("click", () => startGame(state.startN));
  $("quit").addEventListener("click", backToMenu);
  $("to-menu").addEventListener("click", backToMenu);

  // pointerdown is faster than click
  matchBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    onMatch();
  });

  document.addEventListener("keydown", (event) => {
    if (game.hidden || event.repeat) return;
    if (event.code === "Space" || event.code === "Enter" || event.code === "KeyM") {
      event.preventDefault();
      onMatch();
    }
  });

  show("menu");
})();
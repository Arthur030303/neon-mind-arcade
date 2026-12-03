/* Go / No-Go
 * Shapes flash one at a time. Tap on the go shape, hold still on the no-go shape.
 *  - Each level is 10 trials. Shapes flash faster and no-go shapes get more frequent.
 *  - Every 4 levels the rule flips (circle <-> square).
 *  - A tap on a no-go shape costs a life. Missing a go shape only breaks your combo.
 * Flow: menu -> trials (wait, shape, feedback) -> level break -> ... -> game over
 */
(() => {
  "use strict";

  const MAX_LIVES = 3;
  const TRIALS_PER_LEVEL = 10;
  const LEVELS_PER_RULE = 4;  // the rule flips every 4 levels
  const FEEDBACK_MS = 350;
  const MAX_NOGO_STREAK = 2;  // never more than 2 no-go shapes in a row
  const BEST_KEY = "nma.goNoGo.best";

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const stage = $("stage");
  const shape = $("shape");
  const status = $("status");
  const ruleBar = $("rule-bar");
  const ruleGo = $("rule-go");
  const ruleNoGo = $("rule-nogo");
  const hud = {
    level: $("hud-level"),
    lives: $("hud-lives"),
    score: $("hud-score"),
    combo: $("hud-combo"),
    best: $("hud-best"),
  };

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

  // ---------- Best score (browser storage for now; server saving comes later) ----------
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

  // ---------- Rules and difficulty (level is 0-based) ----------
  const isFlipped = (level) => Math.floor(level / LEVELS_PER_RULE) % 2 === 1;
  const goShape = (level) => (isFlipped(level) ? "square" : "circle");
  const noGoShape = (level) => (isFlipped(level) ? "circle" : "square");

  function levelConfig(level) {
    return {
      showMs: Math.max(450, 1100 - level * 50),        // how long each shape stays
      noGoShare: Math.min(0.4, 0.2 + level * 0.02),    // share of no-go shapes
      waitMin: 350,
      waitMax: Math.max(600, 950 - level * 30),        // random wait so there is no rhythm to learn
    };
  }

  const rand = (min, max) => min + Math.random() * (max - min);

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function updateHud() {
    hud.level.textContent = state.level + 1;
    hud.lives.textContent = state.lives;
    hud.score.textContent = state.score;
    hud.combo.textContent = state.combo;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  function updateRuleBar() {
    ruleGo.className = `shape-icon s-${goShape(state.level)}`;
    ruleNoGo.className = `shape-icon s-${noGoShape(state.level)}`;
  }

  function showShape(kind) {
    shape.className = `shape ${kind}`;
    shape.hidden = false;
  }

  function hideShape() {
    shape.hidden = true;
  }

  // ---------- Game flow ----------
  function startGame() {
    clearTimers();
    state = {
      level: 0,
      trial: 0,
      lives: MAX_LIVES,
      score: 0,
      combo: 0,
      best: loadBest(),
      cfg: levelConfig(0),
      phase: "break", // break | wait | stimulus | feedback
      current: null,
      noGoStreak: 0,
      stimTimer: null,
      stats: { trials: 0, hits: 0, misses: 0, withholds: 0, commissions: 0, rts: [] },
    };
    delete stage.dataset.feedback;
    hideShape();
    show("game");
    updateRuleBar();
    updateHud();
    status.textContent = "Get ready";
    later(nextTrial, 1200);
  }

  function nextTrial() {
    state.phase = "wait";
    hideShape();
    status.textContent = "Wait for it";
    later(presentStimulus, rand(state.cfg.waitMin, state.cfg.waitMax));
  }

  function presentStimulus() {
    const noGo = state.noGoStreak < MAX_NOGO_STREAK && Math.random() < state.cfg.noGoShare;
    state.noGoStreak = noGo ? state.noGoStreak + 1 : 0;
    const kind = noGo ? noGoShape(state.level) : goShape(state.level);

    state.current = { noGo, shownAt: performance.now() };
    state.phase = "stimulus";
    showShape(kind);
    status.textContent = "";
    state.stimTimer = later(() => resolveTrial(null), state.cfg.showMs);
  }

  function onTap() {
    if (!state || game.hidden) return;
    if (state.phase === "stimulus") {
      resolveTrial(performance.now() - state.current.shownAt);
    } else if (state.phase === "wait") {
      // Tapping before a shape appears breaks the combo
      state.combo = 0;
      updateHud();
      status.textContent = "Too early. Wait for the shape.";
    }
  }

  // rt is the reaction time in ms if the player tapped, or null if they did not
  function resolveTrial(rt) {
    if (state.phase !== "stimulus") return;
    clearTimeout(state.stimTimer);
    state.phase = "feedback";

    const trial = state.current;
    const tapped = rt !== null;
    const multiplier = 1 + Math.min(state.combo, 20) * 0.1;
    const s = state.stats;
    s.trials += 1;

    let outcome;
    if (!trial.noGo && tapped) {
      outcome = "hit";
      s.hits += 1;
      s.rts.push(rt);
      const speedBonus = Math.round(10 * Math.max(0, 1 - rt / state.cfg.showMs));
      state.score += Math.round((10 + speedBonus) * multiplier);
      state.combo += 1;
      status.textContent = `${Math.round(rt)} ms`;
    } else if (!trial.noGo) {
      outcome = "miss";
      s.misses += 1;
      state.combo = 0;
      status.textContent = "Too slow";
    } else if (tapped) {
      outcome = "error";
      s.commissions += 1;
      state.lives -= 1;
      state.combo = 0;
      status.textContent = "Oops, that one was a no-go";
    } else {
      outcome = "withhold";
      s.withholds += 1;
      state.score += Math.round(15 * multiplier);
      state.combo += 1;
      status.textContent = "Good hold";
    }

    stage.dataset.feedback = outcome;
    updateHud();
    later(afterFeedback, FEEDBACK_MS);
  }

  function afterFeedback() {
    delete stage.dataset.feedback;
    hideShape();

    if (state.lives <= 0) {
      endGame();
      return;
    }
    state.trial += 1;
    if (state.trial >= TRIALS_PER_LEVEL) {
      levelDone();
    } else {
      nextTrial();
    }
  }

  function levelDone() {
    const wasFlipped = isFlipped(state.level);
    state.level += 1;
    state.trial = 0;
    state.cfg = levelConfig(state.level);
    state.phase = "break";
    updateRuleBar();
    updateHud();

    const flipped = isFlipped(state.level) !== wasFlipped;
    if (flipped) {
      status.textContent = `Rule change! Now tap the ${goShape(state.level)}s.`;
      ruleBar.classList.add("is-changed");
      later(() => ruleBar.classList.remove("is-changed"), 2800);
      later(nextTrial, 2800);
    } else {
      status.textContent = `Level ${state.level + 1}`;
      later(nextTrial, 1300);
    }
  }

  function endGame() {
    clearTimers();
    const s = state.stats;
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.score);
    state.best = Math.max(state.best, state.score);

    const accuracy = s.trials ? Math.round(((s.hits + s.withholds) / s.trials) * 100) : 0;
    const avgRt = s.rts.length ? Math.round(s.rts.reduce((a, b) => a + b, 0) / s.rts.length) : null;

    $("end-title").textContent = "Game over";
    $("end-text").textContent =
      `You made ${s.commissions} wrong ${s.commissions === 1 ? "tap" : "taps"} on no-go shapes.` +
      (isNewBest ? " New best score!" : ` Best: ${state.best}.`);
    $("end-level").textContent = state.level + 1;
    $("end-score").textContent = state.score;
    $("end-accuracy").textContent = `${accuracy}%`;
    $("end-rt").textContent = avgRt === null ? "-" : `${avgRt} ms`;
    show("end");
  }

  function backToMenu() {
    clearTimers();
    show("menu");
  }

  // ---------- Events ----------
  $("start").addEventListener("click", startGame);
  $("again").addEventListener("click", startGame);
  $("quit").addEventListener("click", backToMenu);
  $("to-menu").addEventListener("click", backToMenu);

  // pointerdown is faster than click, which matters for reaction time
  stage.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    onTap();
  });

  document.addEventListener("keydown", (event) => {
    if (game.hidden || event.repeat) return;
    if (event.code === "Space" || event.code === "Enter") {
      event.preventDefault();
      onTap();
    }
  });

  show("menu");
})();
/* Go / No-Go
 * Shapes flash one at a time. Tap on go shapes, hold still on no-go shapes.
 * Each level is 10 trials and gets harder:
 *  - shapes flash for less time, and no-go shapes get RARER (a stronger tapping habit is harder to stop)
 *  - level 4+:  stop-signal trials (a go shape turns red with an X after it appears: cancel your tap)
 *  - level 6+:  two go shapes and two no-go shapes
 *  - level 8+:  shapes appear in random places
 *  - level 10+: small grey decoys appear too and must be ignored
 *  - every 4 levels the rule flips (circle/triangle <-> square/diamond)
 * A tap on a no-go or stop shape costs a life. Missing a go shape only breaks the combo.
 * Flow: menu -> trials (wait, shape, feedback) -> level break -> ... -> game over
 * All tuning numbers are in levelConfig() and the constants below.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);

  const MAX_LIVES = 3;
  const TRIALS_PER_LEVEL = 10;
  const LEVELS_PER_RULE = 4;     // the rule flips every 4 levels
  const FEEDBACK_MS = 350;
  const MAX_NONGO_STREAK = 2;    // never more than 2 no-go/stop trials in a row
  const BEST_KEY = "nma.goNoGo.best";

  // Shown in the status line when a new twist unlocks (key = 0-based level index)
  const NEW_TWIST = {
    3: "New: stop signal! If a shape turns red with an X, do not tap, even if you already started.",
    5: "New: two go shapes and two no-go shapes. Check the rule bar.",
    7: "New: shapes now appear in random places.",
    9: "New: decoys! Ignore the small grey shapes.",
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const stage = $("stage");
  const shape = $("shape");
  const decoys = $("decoys");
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
  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const isFlipped = (level) => Math.floor(level / LEVELS_PER_RULE) % 2 === 1;

  function levelConfig(level) {
    const showMs = Math.max(380, 1100 - level * 55);       // how long each shape stays
    return {
      showMs,
      noGoShare: Math.max(0.12, 0.25 - level * 0.012),     // rarer no-go = stronger habit = harder
      stopShare: level >= 3 ? Math.min(0.22, 0.08 + (level - 3) * 0.015) : 0,
      stopDelayMs: Math.min(showMs * 0.55, 180 + Math.max(0, level - 3) * 18), // later signal = harder to cancel
      shapesPerSide: level >= 5 ? 2 : 1,
      roaming: level >= 7,
      decoys: level >= 9 ? Math.min(5, 2 + Math.floor((level - 9) / 2)) : 0,
      waitMin: 350,
      waitMax: Math.max(600, 1000 - level * 30),           // random wait so there is no rhythm to learn
    };
  }

  function shapeSets(level) {
    const count = levelConfig(level).shapesPerSide;
    const cool = ["circle", "triangle"].slice(0, count);
    const hot = ["square", "diamond"].slice(0, count);
    return isFlipped(level) ? { go: hot, noGo: cool } : { go: cool, noGo: hot };
  }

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

  function renderIcons(container, kinds) {
    container.innerHTML = kinds.map((k) => `<i class="shape-icon s-${k}"></i>`).join("");
  }

  function updateRuleBar() {
    const sets = shapeSets(state.level);
    renderIcons(ruleGo, sets.go);
    renderIcons(ruleNoGo, sets.noGo);
  }

  // Place the main shape (centered, or random on later levels). Returns its box in percent.
  function placeShape() {
    const roaming = state.cfg.roaming;
    const size = roaming ? 34 : 46;
    const x = roaming ? rand(4, 96 - size) : (100 - size) / 2;
    const y = roaming ? rand(4, 96 - size) : (100 - size) / 2;
    shape.style.setProperty("--size", `${size}%`);
    shape.style.setProperty("--x", `${x}%`);
    shape.style.setProperty("--y", `${y}%`);
    return { x, y, size };
  }

  function overlaps(x, y, size, box) {
    const gap = 3;
    return x < box.x + box.size + gap && x + size > box.x - gap &&
           y < box.y + box.size + gap && y + size > box.y - gap;
  }

  function spawnDecoys(count, box) {
    decoys.innerHTML = "";
    for (let i = 0; i < count; i++) {
      const size = rand(8, 13);
      let x;
      let y;
      let tries = 0;
      do {
        x = rand(3, 97 - size);
        y = rand(3, 97 - size);
        tries += 1;
      } while (tries < 12 && overlaps(x, y, size, box));

      const decoy = document.createElement("i");
      decoy.className = Math.random() < 0.5 ? "decoy round" : "decoy";
      decoy.style.setProperty("--x", `${x}%`);
      decoy.style.setProperty("--y", `${y}%`);
      decoy.style.setProperty("--s", `${size}%`);
      decoys.appendChild(decoy);
    }
  }

  function showShape(kind) {
    shape.className = `shape ${kind}`;
    shape.hidden = false;
  }

  function hideShape() {
    shape.hidden = true;
    decoys.innerHTML = "";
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
      nonGoStreak: 0,
      stimTimer: null,
      stopTimer: null,
      stats: { trials: 0, hits: 0, misses: 0, withholds: 0, commissions: 0, stopTrials: 0, stopSuccess: 0, rts: [] },
    };
    delete stage.dataset.feedback;
    hideShape();
    show("game");
    updateRuleBar();
    updateHud();
    status.textContent = "Get ready";
    sfx("start");
    later(nextTrial, 1200);
  }

  function nextTrial() {
    state.phase = "wait";
    hideShape();
    status.textContent = "Wait for it";
    later(presentStimulus, rand(state.cfg.waitMin, state.cfg.waitMax));
  }

  function presentStimulus() {
    const cfg = state.cfg;
    const sets = shapeSets(state.level);

    // Decide the trial type: go, no-go, or stop (go shape that turns into a stop signal)
    let type = "go";
    if (state.nonGoStreak < MAX_NONGO_STREAK) {
      const r = Math.random();
      if (r < cfg.stopShare) type = "stop";
      else if (r < cfg.stopShare + cfg.noGoShare) type = "nogo";
    }
    state.nonGoStreak = type === "go" ? 0 : state.nonGoStreak + 1;
    const kind = pick(type === "nogo" ? sets.noGo : sets.go);

    const box = placeShape();
    spawnDecoys(cfg.decoys, box);
    showShape(kind);

    state.current = { type, shownAt: performance.now() };
    state.phase = "stimulus";
    status.textContent = "";

    if (type === "stop") {
      state.stopTimer = later(() => {
        shape.classList.add("is-stop");
        sfx("alert");
      }, cfg.stopDelayMs);
    }
    state.stimTimer = later(() => resolveTrial(null), cfg.showMs);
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
      sfx("tick");
    }
  }

  // rt is the reaction time in ms if the player tapped, or null if they did not
  function resolveTrial(rt) {
    if (state.phase !== "stimulus") return;
    clearTimeout(state.stimTimer);
    clearTimeout(state.stopTimer);
    state.phase = "feedback";

    const trial = state.current;
    const tapped = rt !== null;
    const multiplier = 1 + Math.min(state.combo, 20) * 0.1;
    const s = state.stats;
    s.trials += 1;
    if (trial.type === "stop") s.stopTrials += 1;

    let outcome;
    if (trial.type === "go" && tapped) {
      outcome = "hit";
      s.hits += 1;
      s.rts.push(rt);
      const speedBonus = Math.round(10 * Math.max(0, 1 - rt / state.cfg.showMs));
      state.score += Math.round((10 + speedBonus) * multiplier);
      state.combo += 1;
      status.textContent = `${Math.round(rt)} ms`;
    } else if (trial.type === "go") {
      outcome = "miss";
      s.misses += 1;
      state.combo = 0;
      status.textContent = "Too slow";
    } else if (tapped) {
      outcome = "error";
      s.commissions += 1;
      state.lives -= 1;
      state.combo = 0;
      status.textContent = trial.type === "stop" ? "Too late, that was a stop signal" : "Oops, that one was a no-go";
    } else {
      outcome = "withhold";
      s.withholds += 1;
      if (trial.type === "stop") s.stopSuccess += 1;
      state.score += Math.round((trial.type === "stop" ? 25 : 15) * multiplier);
      state.combo += 1;
      status.textContent = trial.type === "stop" ? "Stopped in time!" : "Good hold";
    }

    if (outcome === "error") sfx("wrong");
    else if (outcome === "miss") sfx("miss");
    else if (outcome === "withhold") sfx("hold");
    else sfx("correct", { step: Math.min(state.combo, 12) });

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
    sfx("levelup");

    const messages = [];
    if (isFlipped(state.level) !== wasFlipped) {
      const goNames = shapeSets(state.level).go.map((k) => `${k}s`).join(" and ");
      messages.push(`Rule change! Now tap the ${goNames}.`);
      ruleBar.classList.add("is-changed");
      later(() => ruleBar.classList.remove("is-changed"), 2800);
    }
    if (NEW_TWIST[state.level]) messages.push(NEW_TWIST[state.level]);

    if (messages.length) {
      status.textContent = messages.join(" ");
      later(nextTrial, 3200);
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
    sfx("gameover");
    const stopText = s.stopTrials ? ` You stopped ${s.stopSuccess} of ${s.stopTrials} stop signals.` : "";
    $("end-text").textContent =
      `You made ${s.commissions} wrong ${s.commissions === 1 ? "tap" : "taps"} on no-go or stop shapes.` +
      stopText +
      (isNewBest ? " New best score!" : ` Best: ${state.best}.`);
    $("end-level").textContent = state.level + 1;
    $("end-score").textContent = state.score;
    $("end-accuracy").textContent = `${accuracy}%`;
    $("end-rt").textContent = avgRt === null ? "-" : `${avgRt} ms`;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "go-no-go",
        mode: "standard",
        score: state.score,
        level: state.level + 1,
      });
    }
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
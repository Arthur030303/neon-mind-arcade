/* Memory Tiles
 * Two modes:
 *  - classic: 10 fixed rounds, grid grows from 3x3 up to 5x5 (25 tiles)
 *  - endless: difficulty goes up every 3 rounds, play until out of lives
 * Flow: menu -> show pattern -> recall -> round result -> next round / end
 */
(() => {
  "use strict";

  const MAX_LIVES = 3;
  const ROUNDS_PER_LEVEL = 3; // endless: difficulty step

  // Classic: [grid size, lit tiles] for each of the 10 rounds
  const CLASSIC_ROUNDS = [
    [3, 3], [3, 4], [3, 5],
    [4, 5], [4, 6], [4, 7],
    [5, 7], [5, 8], [5, 9], [5, 10],
  ];

  // Endless: [grid size, lit tiles] for the first levels, then it keeps adding tiles
  const ENDLESS_LEVELS = [[3, 3], [3, 4], [4, 4], [4, 5], [4, 6], [5, 6], [5, 7]];
  const ENDLESS_MAX_LIT = 14;

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const board = $("board");
  const status = $("status");
  const hud = {
    round: $("hud-round"),
    roundLabel: $("hud-round-label"),
    lives: $("hud-lives"),
    score: $("hud-score"),
    best: $("hud-best"),
  };

  // ---------- State ----------
  let state = null;
  let timers = [];

  function later(fn, ms) {
    timers.push(setTimeout(fn, ms));
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  // ---------- Best score (browser storage for now; server saving comes later) ----------
  const bestKey = (mode) => `nma.memoryTiles.best.${mode}`;

  function loadBest(mode) {
    try {
      return Number(localStorage.getItem(bestKey(mode))) || 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(mode, value) {
    try {
      localStorage.setItem(bestKey(mode), String(value));
    } catch (err) {
      /* storage unavailable: ignore */
    }
  }

  // ---------- Difficulty ----------
  function getConfig(mode, round) {
    if (mode === "classic") {
      const [size, lit] = CLASSIC_ROUNDS[round - 1];
      return { size, lit, level: round, showMs: 900 + lit * 250 };
    }
    const level = Math.floor((round - 1) / ROUNDS_PER_LEVEL);
    let size;
    let lit;
    if (level < ENDLESS_LEVELS.length) {
      [size, lit] = ENDLESS_LEVELS[level];
    } else {
      size = 5; // 5x5 = 25 tiles is the cap
      lit = Math.min(ENDLESS_LEVELS[ENDLESS_LEVELS.length - 1][1] + (level - ENDLESS_LEVELS.length + 1), ENDLESS_MAX_LIT);
    }
    const showMs = Math.max(1000, 1900 - level * 120) + lit * 150;
    return { size, lit, level: level + 1, showMs };
  }

  function pickPattern(total, count) {
    const indices = Array.from({ length: total }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return new Set(indices.slice(0, count));
  }

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function updateHud() {
    hud.round.textContent = state.mode === "endless" ? state.config.level : state.round;
    hud.roundLabel.textContent = state.mode === "endless" ? "Level" : `Round of ${CLASSIC_ROUNDS.length}`;
    hud.lives.textContent = state.lives;
    hud.score.textContent = state.score;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  // ---------- Game flow ----------
  function startGame(mode) {
    clearTimers();
    state = {
      mode,
      round: 1,
      lives: MAX_LIVES,
      score: 0,
      best: loadBest(mode),
      pattern: new Set(),
      found: new Set(),
      config: null,
    };
    show("game");
    startRound();
  }

  function buildBoard(size) {
    board.innerHTML = "";
    board.style.setProperty("--cols", size);
    for (let i = 0; i < size * size; i++) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.dataset.index = i;
      tile.setAttribute("aria-label", `Tile ${i + 1}`);
      board.appendChild(tile);
    }
  }

  function tiles() {
    return Array.from(board.children);
  }

  function startRound() {
    const config = getConfig(state.mode, state.round);
    state.config = config;
    state.pattern = pickPattern(config.size * config.size, config.lit);
    state.found = new Set();

    buildBoard(config.size);
    board.classList.add("is-locked");
    updateHud();
    status.textContent = "Watch the tiles";

    later(() => {
      tiles().forEach((t, i) => t.classList.toggle("is-lit", state.pattern.has(i)));
    }, 700);

    later(() => {
      tiles().forEach((t) => t.classList.remove("is-lit"));
      board.classList.remove("is-locked");
      status.textContent = `Tap the ${config.lit} tiles you saw`;
    }, 700 + config.showMs);
  }

  function onTileClick(event) {
    const tile = event.target.closest(".tile");
    if (!tile || board.classList.contains("is-locked")) return;

    const index = Number(tile.dataset.index);
    if (state.found.has(index)) return;

    if (state.pattern.has(index)) {
      state.found.add(index);
      tile.classList.add("is-correct");
      if (state.found.size === state.pattern.size) roundWon();
    } else {
      tile.classList.add("is-wrong");
      roundLost();
    }
  }

  function roundWon() {
    board.classList.add("is-locked");
    state.score += state.config.lit * 10 + state.round * 5;
    updateHud();

    const finishedClassic = state.mode === "classic" && state.round === CLASSIC_ROUNDS.length;
    if (finishedClassic) {
      status.textContent = "Perfect memory!";
      later(() => endGame(true), 1000);
      return;
    }

    const previousLevel = state.config.level;
    state.round += 1;
    const nextLevel = getConfig(state.mode, state.round).level;
    const levelUp = state.mode === "endless" && nextLevel > previousLevel;
    status.textContent = levelUp ? `Level up! Level ${nextLevel} is harder.` : "Nice! Next round";
    later(startRound, 1100);
  }

  function roundLost() {
    board.classList.add("is-locked");
    state.lives -= 1;
    updateHud();

    // Reveal the tiles the player missed
    tiles().forEach((t, i) => {
      if (state.pattern.has(i) && !state.found.has(i)) t.classList.add("is-lit");
    });

    if (state.lives <= 0) {
      status.textContent = "Out of lives";
      later(() => endGame(false), 1600);
    } else {
      status.textContent = `Not quite. ${state.lives} ${state.lives === 1 ? "life" : "lives"} left. Same round, new pattern.`;
      later(startRound, 1700);
    }
  }

  function endGame(won) {
    clearTimers();
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.mode, state.score);

    $("end-title").textContent = won ? "You cleared all 10 rounds" : "Game over";
    const reached = state.mode === "endless"
      ? `You reached level ${state.config.level}.`
      : `You reached round ${state.round} of ${CLASSIC_ROUNDS.length}.`;
    $("end-text").textContent =
      `${reached} Score: ${state.score}.` + (isNewBest ? " New best score!" : ` Best: ${state.best}.`);

    state.best = Math.max(state.best, state.score);
    show("end");
  }

  function backToMenu() {
    clearTimers();
    show("menu");
  }

  // ---------- Events ----------
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) startGame(button.dataset.mode);
  });
  board.addEventListener("click", onTileClick);
  $("quit").addEventListener("click", backToMenu);
  $("to-menu").addEventListener("click", backToMenu);
  $("again").addEventListener("click", () => startGame(state.mode));

  show("menu");
})();
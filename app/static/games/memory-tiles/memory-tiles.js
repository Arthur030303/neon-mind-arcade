/* Memory Tiles
 * Three modes:
 *  - classic: 15 fixed rounds, grid grows from 3x3 up to 5x5 (25 tiles)
 *  - endless: difficulty goes up every 3 rounds, grid grows up to 7x7, play until out of lives
 *  - twist:   memorize, then the whole grid rotates, then recall where the tiles went
 * Flow: menu -> show pattern -> (twist: rotate) -> recall -> round result -> next round / end
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);

  const MAX_LIVES = 3;
  const ROUNDS_PER_LEVEL = 3; // endless and twist: difficulty step
  const TURN_MS = 1000;       // must match the CSS transition on .board-wrap
  const TURN_LEAD_MS = 1000;  // how long the turn sign shows before the grid starts to turn

  // Classic: [grid size, lit tiles] for each round. Tune these numbers freely.
  const CLASSIC_ROUNDS = [
    [3, 3], [3, 4], [3, 5],
    [4, 5], [4, 6], [4, 7], [4, 8],
    [5, 8], [5, 9], [5, 10], [5, 11], [5, 12], [5, 13], [5, 14], [5, 15],
  ];

  // Endless
  const ENDLESS_MAX_SIZE = 7;   // 7x7 = 49 tiles
  const ENDLESS_MAX_LIT = 26;
  // Twist
  const TWIST_MAX_SIZE = 5;
  const TWIST_MAX_LIT = 12;
  // Largest share of the grid that may be lit before the grid grows
  const MAX_DENSITY = 0.4;

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const board = $("board");
  const boardWrap = $("board-wrap");
  const turnSign = $("turn-sign");
  const turnLabel = $("turn-label");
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
  // Smallest grid whose lit tiles stay under MAX_DENSITY (or the size cap)
  function sizeFor(lit, maxSize) {
    for (let n = 3; n < maxSize; n++) {
      if (n * n * MAX_DENSITY >= lit) return n;
    }
    return maxSize;
  }

  // Twist: one or two rotations. Bigger angles and double turns appear as you level up.
  function pickTurns(level) {
    const options = level < 2 ? [90, -90] : [90, -90, 180];
    const count = level >= 5 ? 2 : 1;
    let turns;
    do {
      turns = Array.from({ length: count }, () => options[Math.floor(Math.random() * options.length)]);
    } while (count > 1 && (((turns[0] + turns[1]) % 360) + 360) % 360 === 0); // no turns that cancel out
    return turns;
  }

  function getConfig(mode, round) {
    if (mode === "classic") {
      const [size, lit] = CLASSIC_ROUNDS[round - 1];
      return { size, lit, level: round, showMs: 500 + lit * (210 - round * 6), turns: [] };
    }

    const level = Math.floor((round - 1) / ROUNDS_PER_LEVEL); // 0-based

    if (mode === "twist") {
      const lit = Math.min(3 + Math.floor(level * 0.7), TWIST_MAX_LIT);
      return {
        size: sizeFor(lit, TWIST_MAX_SIZE),
        lit,
        level: level + 1,
        showMs: Math.max(900, 1800 - level * 70) + lit * 120,
        turns: pickTurns(level),
      };
    }

    // endless
    const lit = Math.min(3 + level, ENDLESS_MAX_LIT);
    return {
      size: sizeFor(lit, ENDLESS_MAX_SIZE),
      lit,
      level: level + 1,
      showMs: Math.max(800, 1800 - level * 80) + lit * 90,
      turns: [],
    };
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
    const leveled = state.mode !== "classic";
    hud.round.textContent = leveled ? state.config.level : state.round;
    hud.roundLabel.textContent = leveled ? "Level" : `Round of ${CLASSIC_ROUNDS.length}`;
    hud.lives.textContent = state.lives;
    hud.score.textContent = state.score;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  // ---------- Rotation (twist) ----------
  function resetRotation() {
    state.angle = 0;
    boardWrap.classList.remove("is-turning");
    boardWrap.style.transition = "none";
    boardWrap.style.transform = "rotate(0deg)";
    void boardWrap.offsetWidth; // flush so the reset is instant
    boardWrap.style.transition = "";
  }

  function showTurnSign(angle) {
    turnLabel.textContent = `${Math.abs(angle)}\u00b0`;
    turnSign.classList.toggle("is-counter", angle < 0);
    turnSign.classList.add("is-visible");
    sfx("tick");
  }

  function hideTurnSign() {
    turnSign.classList.remove("is-visible");
  }

  function rotateBoard(angle) {
    state.angle += angle;
    sfx("whoosh");
    boardWrap.style.transform = `rotate(${state.angle}deg)`;
    boardWrap.classList.add("is-turning");
    later(() => boardWrap.classList.remove("is-turning"), TURN_MS);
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
      angle: 0,
    };
    show("game");
    sfx("start");
    startRound();
  }

  function buildBoard(size) {
    board.innerHTML = "";
    board.style.setProperty("--cols", size);
    board.style.setProperty("--gap", size >= 6 ? "4px" : size === 5 ? "8px" : "12px");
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
    const twist = state.mode === "twist";

    buildBoard(config.size);
    resetRotation();
    hideTurnSign();
    board.classList.add("is-locked");
    updateHud();
    status.textContent = twist ? "Watch the tiles, then watch the grid" : "Watch the tiles";

    // 1. Show the pattern
    later(() => {
      tiles().forEach((t, i) => t.classList.toggle("is-lit", state.pattern.has(i)));
      sfx("flash");
    }, 700);

    // 2. Hide it
    const hideAt = 700 + config.showMs;
    later(() => {
      tiles().forEach((t) => t.classList.remove("is-lit"));
      if (twist) status.textContent = "Hold on to the pattern. The grid is about to turn, so watch closely.";
    }, hideAt);

    // 3. Twist: rotate the whole grid, one or two turns
    let t = hideAt;
    if (twist) {
      config.turns.forEach((angle) => {
        t += 300;                                // short pause after the pattern hides
        later(() => showTurnSign(angle), t);     // the sign shows direction and angle
        t += TURN_LEAD_MS;
        later(() => rotateBoard(angle), t);      // then the grid turns
        t += TURN_MS;
        later(hideTurnSign, t);
      });
      t += 200;
    }

    // 4. Recall
    later(() => {
      board.classList.remove("is-locked");
      status.textContent = twist
        ? `Tap the ${config.lit} tiles where they are now`
        : `Tap the ${config.lit} tiles you saw`;
    }, t);
  }

  function onTileClick(event) {
    const tile = event.target.closest(".tile");
    if (!tile || board.classList.contains("is-locked")) return;

    const index = Number(tile.dataset.index);
    if (state.found.has(index)) return;

    if (state.pattern.has(index)) {
      state.found.add(index);
      tile.classList.add("is-correct");
      if (state.found.size < state.pattern.size) sfx("correct", { step: state.found.size });
      if (state.found.size === state.pattern.size) roundWon();
    } else {
      tile.classList.add("is-wrong");
      sfx("wrong");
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
      sfx("levelup");
      later(() => endGame(true), 1000);
      return;
    }

    const previousLevel = state.config.level;
    state.round += 1;
    const nextLevel = getConfig(state.mode, state.round).level;
    const levelUp = state.mode !== "classic" && nextLevel > previousLevel;
    status.textContent = levelUp ? `Level up! Level ${nextLevel} is harder.` : "Nice! Next round";
    sfx(levelUp ? "levelup" : "win");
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
      sfx("gameover");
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

    $("end-title").textContent = won ? `You cleared all ${CLASSIC_ROUNDS.length} rounds` : "Game over";
    const reached = state.mode === "classic"
      ? `You reached round ${state.round} of ${CLASSIC_ROUNDS.length}.`
      : `You reached level ${state.config.level}.`;
    $("end-text").textContent =
      `${reached} Score: ${state.score}.` + (isNewBest ? " New best score!" : ` Best: ${state.best}.`);

    state.best = Math.max(state.best, state.score);
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "memory-tiles",
        mode: state.mode,
        score: state.score,
        level: state.mode === "classic" ? state.round : state.config.level,
      });
    }
  }

  function backToMenu() {
    clearTimers();
    hideTurnSign();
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
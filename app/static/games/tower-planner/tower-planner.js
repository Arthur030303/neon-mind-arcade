/* Tower Planner
 * Rearrange balls on three pegs of different heights to match the target, in as few moves as possible.
 *  - You only get a few spare moves above the minimum ("par"). Run out and you lose a life.
 *  - Solving in exactly par moves is a "perfect" solve; perfect solves in a row raise a score multiplier.
 *  - Classic: 12 fixed puzzles (3 balls, then 4, then 5).
 *  - Endless: every 3 puzzles the plans get longer, more balls join and the spare moves shrink to zero.
 * Puzzle generation and the par calculation live in tower-logic.js.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);
  const Logic = window.TowerLogic;

  const MAX_LIVES = 3;
  const LETTERS = ["A", "B", "C", "D", "E"];
  const MAX_PAR = { 3: 8, 4: 9, 5: 14, 6: 15 };   // longest plan each ball count can need

  // Difficulty levels. Each has 12 puzzles ([balls, par] pairs) and a number of spare moves above par.
  // "classic" is the Normal level (its key stays the same so existing scores keep their board).
  const P = (balls, par) => ({ balls, par });
  const TIERS = {
    easy: {
      label: "Easy",
      slack: (i) => (i < 6 ? 4 : 3),
      puzzles: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7].map((par) => P(3, par)),
    },
    classic: {
      label: "Normal",
      slack: (i) => (i < 6 ? 3 : 2),
      puzzles: [P(3, 2), P(3, 3), P(3, 4), P(3, 5), P(3, 6), P(3, 7), P(4, 5), P(4, 6), P(4, 7), P(4, 8), P(4, 9), P(5, 11)],
    },
    hard: {
      label: "Hard",
      slack: (i) => (i < 6 ? 2 : 1),
      puzzles: [P(4, 5), P(4, 6), P(4, 7), P(4, 8), P(4, 9), P(5, 9), P(5, 10), P(5, 11), P(5, 12), P(5, 12), P(5, 13), P(5, 14)],
    },
    expert: {
      label: "Expert",
      slack: (i) => (i < 6 ? 1 : 0),
      puzzles: [P(5, 10), P(5, 11), P(5, 12), P(5, 13), P(5, 14), P(6, 12), P(6, 13), P(6, 14), P(6, 14), P(6, 15), P(6, 15), P(6, 15)],
    },
  };
  const isTier = (mode) => Object.prototype.hasOwnProperty.call(TIERS, mode);
  const puzzleList = () => TIERS[state.mode].puzzles;

  const RESET_PENALTY = 0.15;   // each reset takes this much off the puzzle's score
  const RESET_FLOOR = 0.4;      // but a solved puzzle always keeps at least this share

  // Endless: puzzle number is 1-based. From level 7 the board has 6 balls.
  function endlessConfig(puzzleNumber) {
    const level = Math.floor((puzzleNumber - 1) / 3);
    const balls = level < 2 ? 3 : level < 4 ? 4 : level < 6 ? 5 : 6;
    const par = Math.min(2 + level * 2 + ((puzzleNumber - 1) % 3), MAX_PAR[balls]);
    const slack = Math.max(0, 3 - Math.floor(level / 2));
    return { balls, par, slack, level: level + 1 };
  }

  const BEST_KEY = (mode) => `nma.towerPlanner.best.${mode}`;

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const board = $("board");
  const target = $("target");
  const status = $("status");
  const movesInfo = $("moves-info");
  const continueBtn = $("continue");
  const skipBtn = $("skip");
  const resetBtn = $("reset");
  const hud = {
    puzzle: $("hud-puzzle"),
    puzzleLabel: $("hud-puzzle-label"),
    lives: $("hud-lives"),
    score: $("hud-score"),
    streak: $("hud-streak"),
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

  function loadBest(mode) {
    try {
      return Number(localStorage.getItem(BEST_KEY(mode))) || 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(mode, value) {
    try {
      localStorage.setItem(BEST_KEY(mode), String(value));
    } catch (err) {
      /* storage unavailable: ignore */
    }
  }

  // ---------- Rendering ----------
  function describe(pegs) {
    return pegs
      .map((stack, i) => `Peg ${i + 1}: ${stack.length ? stack.map((id) => LETTERS[id]).join(" ") : "empty"}`)
      .join(". ");
  }

  function renderPegs(container, pegs, caps, interactive) {
    container.textContent = "";
    pegs.forEach((stack, i) => {
      const peg = document.createElement(interactive ? "button" : "div");
      peg.className = interactive && state.selected === i ? "peg is-selected" : "peg";
      peg.style.setProperty("--cap", String(caps[i]));
      if (interactive) {
        peg.type = "button";
        peg.dataset.label = String(i + 1);
        peg.setAttribute("aria-label", `Peg ${i + 1}, room for ${caps[i]}. ${describe([stack]).replace(/^Peg \d+: /, "Holds ")}`);
        peg.addEventListener("click", () => onPeg(i));
      }
      const rod = document.createElement("span");
      rod.className = "rod";
      peg.appendChild(rod);
      stack.forEach((id) => {
        const ball = document.createElement("span");
        ball.className = `ball b${id}`;
        ball.dataset.id = String(id);
        ball.textContent = LETTERS[id];
        peg.appendChild(ball);
      });
      container.appendChild(peg);
    });
  }

  function renderBoard() {
    renderPegs(board, state.pegs, state.puzzle.caps, true);
  }

  function updateHud() {
    hud.puzzle.textContent = isTier(state.mode) ? `${state.number}/${puzzleList().length}` : state.level;
    hud.puzzleLabel.textContent = isTier(state.mode) ? "Puzzle" : "Level";
    hud.lives.textContent = state.lives;
    hud.score.textContent = state.score;
    hud.streak.textContent = state.streak;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  function updateMoves() {
    const left = state.allowed - state.moves;
    movesInfo.textContent =
      `Moves ${state.moves} of ${state.allowed}  |  Par ${state.puzzle.par}` +
      (isTier(state.mode) ? `  |  Resets ${state.resets}` : "");
    movesInfo.classList.toggle("is-warning", left <= 1 && left > 0);
    movesInfo.classList.toggle("is-danger", left <= 0);
  }

  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  // ---------- Game flow ----------
  function startGame(mode) {
    clearTimers();
    state = {
      mode,
      number: 1,
      level: 1,
      lives: MAX_LIVES,
      score: 0,
      streak: 0,
      solved: 0,
      perfect: 0,
      best: loadBest(mode),
      puzzle: null,
      pegs: [],
      selected: null,
      moves: 0,
      allowed: 0,
      phase: "loading", // loading | play | result
    };
    show("game");
    sfx("start");
    startPuzzle();
  }

  function startPuzzle() {
    let config;
    if (isTier(state.mode)) {
      const tier = TIERS[state.mode];
      const c = tier.puzzles[state.number - 1];
      config = { balls: c.balls, par: c.par, slack: tier.slack(state.number - 1), level: state.number };
    } else {
      config = endlessConfig(state.number);
    }
    state.level = config.level;
    state.puzzle = Logic.makePuzzle(config.balls, config.par);
    state.pegs = state.puzzle.start.map((p) => p.slice());
    state.selected = null;
    state.moves = 0;
    state.resets = 0;
    state.allowed = state.puzzle.par + config.slack;
    state.phase = "play";

    continueBtn.hidden = true;
    skipBtn.hidden = false;
    resetBtn.hidden = !isTier(state.mode);        // resets exist in the difficulty levels, not in Endless
    renderPegs(target, state.puzzle.goal, state.puzzle.caps, false);
    target.setAttribute("aria-label", `Target arrangement. ${describe(state.puzzle.goal)}`);
    renderBoard();
    updateHud();
    updateMoves();
    status.textContent = `Match the target in ${state.puzzle.par} moves. You have ${config.slack} spare ${config.slack === 1 ? "move" : "moves"}.`;
  }

  function onPeg(index) {
    if (!state || state.phase !== "play") return;

    if (state.selected === null) {
      if (state.pegs[index].length === 0) {
        status.textContent = "That peg is empty. Pick a peg that has a ball.";
        sfx("miss");
        return;
      }
      state.selected = index;
      sfx("tick");
      renderBoard();
      return;
    }

    if (state.selected === index) {
      state.selected = null;
      renderBoard();
      return;
    }

    const next = Logic.applyMove(state.pegs, state.selected, index, state.puzzle.caps);
    if (!next) {
      status.textContent = "That peg is full. Choose another peg.";
      sfx("miss");
      return;
    }

    state.pegs = next;
    state.selected = null;
    state.moves += 1;
    sfx("tap");
    renderBoard();
    updateMoves();

    if (Logic.isGoal(state.pegs, state.puzzle.goal)) puzzleSolved();
    else if (state.moves >= state.allowed) puzzleFailed("Out of moves.");
  }

  function puzzleSolved() {
    state.phase = "result";
    const par = state.puzzle.par;
    const perfect = state.moves <= par && state.resets === 0;     // a perfect solve needs no reset
    const quality = Math.min(1, par / state.moves);
    const multiplier = 1 + Math.min(state.streak, 10) * 0.1;
    const resetFactor = Math.max(RESET_FLOOR, 1 - RESET_PENALTY * state.resets);
    const points = Math.round((50 + par * 25) * quality * multiplier * resetFactor);

    state.score += points;
    state.solved += 1;
    if (perfect) {
      state.perfect += 1;
      state.streak += 1;
      sfx("levelup");
      status.textContent = `Perfect! Solved in ${par} moves. +${points}`;
    } else {
      state.streak = 0;
      sfx("win");
      status.textContent =
        `Solved in ${state.moves} moves (par ${par})` +
        (state.resets ? ` after ${state.resets} ${state.resets === 1 ? "reset" : "resets"}` : "") +
        `. +${points}`;
    }
    skipBtn.hidden = true;
    resetBtn.hidden = true;
    updateHud();

    const finishedClassic = isTier(state.mode) && state.number >= puzzleList().length;
    later(() => (finishedClassic ? endGame(true) : nextPuzzle()), 1500);
  }

  function solutionText() {
    return state.puzzle.solution.map(([from, to]) => `${from + 1} to ${to + 1}`).join(", ");
  }

  function puzzleFailed(reason) {
    state.phase = "result";
    state.lives -= 1;
    state.streak = 0;
    sfx("wrong");
    updateHud();
    skipBtn.hidden = true;
    resetBtn.hidden = true;
    status.textContent = `${reason} One way to solve it in ${state.puzzle.par} moves (peg to peg): ${solutionText()}.`;
    continueBtn.textContent = state.lives <= 0 ? "See results" : "Next puzzle";
    continueBtn.hidden = false;
    continueBtn.focus();
  }

  // Put the balls back where they started. Moves count from zero again, but the score for this puzzle shrinks.
  function onReset() {
    if (!state || state.phase !== "play" || !isTier(state.mode)) return;
    if (state.moves === 0) {
      // nothing has been moved yet, so there is nothing to reset (and no penalty)
      state.selected = null;
      renderBoard();
      return;
    }
    state.resets += 1;
    state.pegs = state.puzzle.start.map((p) => p.slice());
    state.selected = null;
    state.moves = 0;
    sfx("tick");
    renderBoard();
    updateMoves();
    const keep = Math.round(Math.max(RESET_FLOOR, 1 - RESET_PENALTY * state.resets) * 100);
    status.textContent = `Puzzle reset. You now keep ${keep}% of this puzzle's score, and it can no longer be a perfect solve.`;
  }

  function nextPuzzle() {
    state.number += 1;
    startPuzzle();
  }

  function onContinue() {
    if (!state || state.phase !== "result") return;
    if (state.lives <= 0) endGame(false);
    else nextPuzzle();
  }

  function endGame(won) {
    clearTimers();
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.mode, state.score);
    state.best = Math.max(state.best, state.score);

    sfx(won ? "levelup" : "gameover");
    $("end-title").textContent = won ? `You solved all ${puzzleList().length} puzzles on ${TIERS[state.mode].label}` : "Game over";
    $("end-text").textContent =
      `You solved ${state.solved} ${state.solved === 1 ? "puzzle" : "puzzles"}, ${state.perfect} with the minimum number of moves.` +
      (isNewBest ? " New best score!" : ` Best: ${state.best}.`);
    $("end-solved").textContent = state.solved;
    $("end-perfect").textContent = state.perfect;
    $("end-score").textContent = state.score;
    $("end-level-label").textContent = isTier(state.mode) ? "Puzzle reached" : "Level reached";
    $("end-level").textContent = isTier(state.mode) ? Math.min(state.number, puzzleList().length) : state.level;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "tower-planner",
        mode: state.mode,
        score: state.score,
        level: state.solved,
      });
    }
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
  continueBtn.addEventListener("click", onContinue);
  resetBtn.addEventListener("click", onReset);
  skipBtn.addEventListener("click", () => {
    if (state && state.phase === "play") puzzleFailed("You gave up this one.");
  });
  $("quit").addEventListener("click", backToMenu);
  $("again").addEventListener("click", () => startGame(state.mode));
  $("to-menu").addEventListener("click", backToMenu);

  document.addEventListener("keydown", (event) => {
    if (game.hidden || event.repeat) return;
    if (event.code === "KeyR") {
      onReset();
    } else if (["Digit1", "Digit2", "Digit3", "Numpad1", "Numpad2", "Numpad3"].includes(event.code)) {
      onPeg(Number(event.code.slice(-1)) - 1);
    }
  });

  show("menu");
})();
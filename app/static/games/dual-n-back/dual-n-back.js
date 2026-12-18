/* Dual N-Back: screen, sound and controls. The block rules live in dual-logic.js.
 * Each step has a square at one of 8 places AND a letter (spoken, as a tone, or shown in the middle).
 * Press Position when the square is where it was N steps ago. Press Sound when the letter is the same as N steps ago.
 * After a block of 20 scored steps: <= 2 errors in each stream raises N, >= 6 errors in either lowers it and costs a strike.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);
  const Logic = window.DualLogic;

  const MAX_STRIKES = 3;
  const FEEDBACK_MS = 300;
  const CELLS = [0, 1, 2, 3, 5, 6, 7, 8];       // the 8 grid cells that are positions (4 is the middle)
  const TONES = [262, 294, 330, 392, 440, 523, 587, 659];   // one note per letter
  const AUDIO_KEY = "nma.dualNBack.audio";
  const BEST_KEY = (mode) => `nma.dualNBack.best.${mode}`;
  const MODE_OF_START = { 1: "warmup", 2: "standard", 3: "hard" };

  const LEVEL_BONUS = 50;             // points for clearing a level, times the level number
  const STRIKE_BACK_EVERY = 3;        // every 3 cleared levels forgive one strike, so long runs can last

  const speechOk = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const board = $("board");
  const status = $("status");
  const detail = $("detail");
  const progress = $("progress");
  const posBtn = $("match-pos");
  const sndBtn = $("match-snd");
  const hud = {
    n: $("hud-n"),
    strikes: $("hud-strikes"),
    score: $("hud-score"),
    combo: $("hud-combo"),
    best: $("hud-best"),
    level: $("hud-level"),
  };

  const tiles = [];
  for (let i = 0; i < 9; i++) {
    const tile = document.createElement("div");
    tile.className = i === 4 ? "tile is-center" : "tile";
    board.appendChild(tile);
    tiles.push(tile);
  }
  const centerTile = tiles[4];

  // ---------- Sound type ----------
  const audioInputs = { speech: $("audio-speech"), tones: $("audio-tones"), visual: $("audio-visual") };
  let audioMode = "speech";

  function loadAudioMode() {
    let saved = "";
    try {
      saved = localStorage.getItem(AUDIO_KEY) || "";
    } catch (err) {
      /* ignore */
    }
    audioMode = audioInputs[saved] ? saved : speechOk ? "speech" : "tones";
    if (audioMode === "speech" && !speechOk) audioMode = "tones";
    Object.entries(audioInputs).forEach(([key, input]) => { input.checked = key === audioMode; });
    if (!speechOk) {
      audioInputs.speech.disabled = true;
      $("audio-note").textContent = "Spoken letters are not available in this browser, so tones are selected.";
    }
  }

  function setAudioMode(mode) {
    audioMode = mode;
    try {
      localStorage.setItem(AUDIO_KEY, mode);
    } catch (err) {
      /* ignore */
    }
  }

  function speak(letter, rate) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(letter);
      utterance.lang = "en-US";
      utterance.rate = rate || 1.1;
      utterance.volume = 1;
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      /* if speech fails, the game still works through the buttons and the board */
    }
  }

  // Present one letter in the chosen way. Returns true if something was shown or played.
  function presentLetter(index) {
    const letter = Logic.LETTERS[index];
    if (audioMode === "speech") {
      speak(letter, state && state.diff ? state.diff.speechRate : 1.1);
    } else if (audioMode === "tones") {
      if (window.NeonAudio && window.NeonAudio.tone) window.NeonAudio.tone(TONES[index], 0.45, "sine", 0.22);
    } else {
      centerTile.textContent = letter;
    }
  }

  function clearLetter() {
    centerTile.textContent = "";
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
      /* ignore */
    }
  }

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function updateHud() {
    hud.n.textContent = `${state.n}-back`;
    hud.level.textContent = state.level + 1;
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

  const emptyCounts = () => ({ hit: 0, miss: 0, false: 0, reject: 0 });

  function flashButton(button, kind) {
    button.dataset.feedback = kind;
    later(() => delete button.dataset.feedback, FEEDBACK_MS);
  }

  // ---------- Game flow ----------
  function startGame(startN) {
    clearTimers();
    state = {
      n: startN,
      startN,
      maxN: startN,
      level: 0,                         // levels cleared so far (the endless ladder)
      diff: Logic.difficulty(startN, 0),
      notice: "",
      strikes: 0,
      score: 0,
      combo: 0,
      best: loadBest(MODE_OF_START[startN]),
      blocks: 0,
      totals: { pos: emptyCounts(), snd: emptyCounts() },
      block: null,
      counts: null,
      t: 0,
      open: false,
      pressed: { pos: false, snd: false },
    };
    tiles.forEach((t) => t.classList.remove("is-lit"));
    clearLetter();
    $("snd-label").textContent = audioMode === "visual" ? "Letter" : "Sound";
    show("game");
    sfx("start");
    startBlock();
  }

  function startBlock() {
    state.diff = Logic.difficulty(state.n, state.level);
    state.block = Logic.makeBlock(state.n, undefined, { lureShare: state.diff.lureShare });
    state.t = 0;
    state.open = false;
    state.counts = { pos: emptyCounts(), snd: emptyCounts() };
    setProgress(0);
    updateHud();
    detail.textContent = state.notice;
    state.notice = "";
    const back = state.n === 1 ? "just before" : `${state.n} steps ago`;
    status.textContent =
      `${state.n}-back: press Position if the square is where it was ${back}. ` +
      `Press ${audioMode === "visual" ? "Letter" : "Sound"} if the letter is the same as ${back}.`;
    later(runTrial, 3600);
  }

  function runTrial() {
    const t = state.t;
    const { block } = state;
    const cell = CELLS[block.positions[t]];

    tiles[cell].classList.add("is-lit");
    let ghostCell = null;
    if (state.diff.ghost) {
      // a dim decoy square flashes somewhere else: ignore it
      const others = CELLS.filter((c) => c !== cell);
      ghostCell = others[Math.floor(Math.random() * others.length)];
      tiles[ghostCell].classList.add("is-ghost");
    }
    presentLetter(block.letters[t]);
    state.pressed = { pos: false, snd: false };
    state.open = true;
    setProgress(t / block.length);
    status.textContent = t < state.n ? "Remember this one" : `Same as ${state.n} back?`;

    later(() => {
      tiles[cell].classList.remove("is-lit");
      if (ghostCell !== null) tiles[ghostCell].classList.remove("is-ghost");
      if (audioMode === "visual") clearLetter();
    }, state.diff.litMs);
    later(endTrial, state.diff.stepMs);
  }

  function press(stream) {
    if (!state || game.hidden || !state.open || state.pressed[stream]) return;
    state.pressed[stream] = true;
    sfx("tap");
    (stream === "pos" ? posBtn : sndBtn).classList.add("is-pressed");
  }

  function endTrial() {
    state.open = false;
    posBtn.classList.remove("is-pressed");
    sndBtn.classList.remove("is-pressed");

    const t = state.t;
    const { block } = state;
    if (t >= state.n) {
      const results = {
        pos: Logic.judge(state.pressed.pos, block.positionMatch[t]),
        snd: Logic.judge(state.pressed.snd, block.soundMatch[t]),
      };
      const multiplier = 1 + Math.min(state.combo, 20) * 0.1;
      let points = 0;
      let clean = true;

      ["pos", "snd"].forEach((stream) => {
        const result = results[stream];
        state.counts[stream][result] += 1;
        if (result === "hit") points += 20 * state.n;
        else if (result === "reject") points += 3 * state.n;
        else clean = false;
        if (result !== "reject") flashButton(stream === "pos" ? posBtn : sndBtn, result);
      });
      if (results.pos === "hit" && results.snd === "hit") points += 10 * state.n;   // both matched on the same step

      state.score += Math.round(points * multiplier);
      state.combo = clean ? state.combo + 1 : 0;

      if (results.pos === "false" || results.snd === "false") sfx("wrong");
      else if (results.pos === "miss" || results.snd === "miss") sfx("miss");
      else if (results.pos === "hit" || results.snd === "hit") sfx("correct", { step: Math.min(state.combo, 12) });
      updateHud();
    }

    state.t += 1;
    if (state.t >= block.length) blockDone();
    else runTrial();
  }

  function describeStream(counts, label) {
    const matches = counts.hit + counts.miss;
    return `${label}: ${counts.hit} of ${matches} matches found, ${counts.false} false ${counts.false === 1 ? "alarm" : "alarms"}.`;
  }

  function blockDone() {
    const { counts } = state;
    const errPos = counts.pos.miss + counts.pos.false;
    const errSnd = counts.snd.miss + counts.snd.false;
    state.blocks += 1;
    ["pos", "snd"].forEach((stream) => {
      Object.keys(state.totals[stream]).forEach((k) => { state.totals[stream][k] += counts[stream][k]; });
    });
    setProgress(1);

    detail.textContent =
      `${describeStream(counts.pos, "Position")} ${describeStream(counts.snd, audioMode === "visual" ? "Letter" : "Sound")}`;

    const outcome = Logic.blockOutcome(errPos, errSnd);
    const errors = `Errors: ${errPos} position, ${errSnd} ${audioMode === "visual" ? "letter" : "sound"}.`;
    if (outcome === "up") {
      state.n += 1;
      state.maxN = Math.max(state.maxN, state.n);
      state.level += 1;
      const bonus = LEVEL_BONUS * state.level;
      state.score += bonus;
      let message = `${errors} Level ${state.level} cleared! +${bonus}. Now ${state.n}-back, and the pace picks up.`;
      if (state.level % STRIKE_BACK_EVERY === 0 && state.strikes > 0) {
        state.strikes -= 1;
        message += " A strike is forgiven.";
      }
      status.textContent = message;
      if (state.level === Logic.GHOST_LEVEL) {
        state.notice = "New from now on: a dim decoy square also flashes. Ignore it, it is never a match.";
      }
      sfx("levelup");
    } else if (outcome === "down") {
      state.strikes += 1;
      const wasN = state.n;
      state.n = Math.max(1, state.n - 1);
      status.textContent = `${errors} Strike ${state.strikes} of ${MAX_STRIKES}.` + (state.n < wasN ? ` Back to ${state.n}-back.` : "");
      sfx("wrong");
    } else {
      status.textContent = `${errors} Staying at ${state.n}-back. Keep each stream to ${Logic.UP_AT_MOST} errors or fewer to level up.`;
      sfx("win");
    }
    updateHud();

    if (state.strikes >= MAX_STRIKES) later(endGame, 3200);
    else later(startBlock, 4200);
  }

  const accuracy = (c) => {
    const total = c.hit + c.miss + c.false + c.reject;
    return total ? Math.round(((c.hit + c.reject) / total) * 100) : 0;
  };

  function endGame() {
    clearTimers();
    const mode = MODE_OF_START[state.startN] || "standard";
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(mode, state.score);
    state.best = Math.max(state.best, state.score);

    sfx("gameover");
    $("end-title").textContent = "Game over";
    $("end-text").textContent = isNewBest ? "New best score!" : `Best: ${state.best}.`;
    $("end-n").textContent = state.maxN;
    $("end-score").textContent = state.score;
    $("end-pos").textContent = `${accuracy(state.totals.pos)}%`;
    $("end-snd").textContent = `${accuracy(state.totals.snd)}%`;
    $("end-blocks").textContent = state.level;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "dual-n-back",
        mode,
        score: state.score,
        level: state.level,
      });
    }
  }

  function backToMenu() {
    clearTimers();
    if (speechOk) window.speechSynthesis.cancel();
    show("menu");
  }

  // ---------- Events ----------
  Object.entries(audioInputs).forEach(([key, input]) => {
    input.addEventListener("change", () => {
      if (input.checked) setAudioMode(key);
    });
  });

  $("test-sound").addEventListener("click", () => {
    if (audioMode === "visual") {
      $("audio-note").textContent = "In this mode the letters are shown in the middle of the board. Nothing to test.";
      return;
    }
    [0, 1, 2].forEach((i) => later(() => presentLetter(i), i * 900));
    $("audio-note").textContent = audioMode === "speech" ? "You should hear: C, H, K." : "You should hear three different notes.";
  });

  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-start]");
    if (button) startGame(Number(button.dataset.start));
  });
  $("again").addEventListener("click", () => startGame(state.startN));
  $("quit").addEventListener("click", backToMenu);
  $("to-menu").addEventListener("click", backToMenu);

  // pointerdown is faster than click
  posBtn.addEventListener("pointerdown", (event) => { event.preventDefault(); press("pos"); });
  sndBtn.addEventListener("pointerdown", (event) => { event.preventDefault(); press("snd"); });

  document.addEventListener("keydown", (event) => {
    if (game.hidden || event.repeat) return;
    if (event.code === "KeyA" || event.code === "ArrowLeft") {
      event.preventDefault();
      press("pos");
    } else if (event.code === "KeyL" || event.code === "ArrowRight") {
      event.preventDefault();
      press("snd");
    }
  });

  loadAudioMode();
  show("menu");
})();
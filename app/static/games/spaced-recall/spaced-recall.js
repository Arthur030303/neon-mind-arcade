/* Spaced Recall
 * Learn a deck of 30 facts across 5 levels (4, 5, 6, 7 and 8 new facts).
 *  - Study: each new fact is shown once with its answer.
 *  - Quiz: facts come back with growing gaps (a "Leitner box" system). Correct = up one box, wrong = down one.
 *    Boxes 1-2 are multiple choice. From box 3 you must TYPE the answer (true recall).
 *    4 correct recalls = learned.
 *  - After each level, the facts you learned earlier come back for a surprise review.
 *  - Mistakes on facts you have already seen cost a life. Each question has a time limit that shrinks with level.
 * The decks live in decks.js.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);
  const Decks = window.RecallDecks;

  const MAX_LIVES = 3;
  const MASTER_BOX = 4;                 // correct recalls needed to count a fact as learned
  const TYPED_FROM_BOX = 2;             // box index (0-based) from which the answer must be typed
  const REVIEW_BOX = 3;                 // earlier facts come back at this box
  const GAPS = { 1: 2, 2: 4, 3: 7 };    // after reaching box b, wait this many other questions
  const NEW_PER_LEVEL = (level) => Math.min(3 + level, 8);
  const FEEDBACK_MS = { correct: 900, wrong: 2200 };
  const LEVEL_BONUS = 100;
  const BEST_KEY = (deck) => `nma.spacedRecall.best.${deck}`;

  const timeLimitSec = (typed, level) =>
    Math.max(typed ? 10 : 6, (typed ? 18 : 12) - (level - 1) * 1.5);

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const status = $("status");
  const study = $("study");
  const quiz = $("quiz");
  const choicesBox = $("choices");
  const typedBox = $("typed");
  const answerInput = $("answer");
  const feedback = $("feedback");
  const timerBar = $("timer-bar");
  const hud = {
    level: $("hud-level"),
    lives: $("hud-lives"),
    score: $("hud-score"),
    streak: $("hud-streak"),
    learned: $("hud-learned"),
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

  function loadBest(deck) {
    try {
      return Number(localStorage.getItem(BEST_KEY(deck))) || 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(deck, value) {
    try {
      localStorage.setItem(BEST_KEY(deck), String(value));
    } catch (err) {
      /* storage unavailable: ignore */
    }
  }

  // ---------- Helpers ----------
  const shuffle = (list) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  // Lowercase, strip accents and punctuation so "Brasília" and "brasilia" match
  const normalize = (text) =>
    String(text)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  function editDistance(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const temp = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = temp;
      }
    }
    return row[b.length];
  }

  // Exact match after cleaning, or one typo for longer answers
  function isCorrectTyped(input, answers) {
    const typed = normalize(input);
    if (!typed) return false;
    return answers.some((answer) => {
      const target = normalize(answer);
      return typed === target || (target.length >= 6 && editDistance(typed, target) <= 1);
    });
  }

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function learnedCount() {
    return state.items.filter((item) => item.learnedOnce).length;
  }

  function updateHud() {
    hud.level.textContent = state.level;
    hud.lives.textContent = state.lives;
    hud.score.textContent = state.score;
    hud.streak.textContent = state.streak;
    hud.learned.textContent = `${learnedCount()}/${state.items.length}`;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  function drawPips(box) {
    const pips = $("pips");
    pips.textContent = "";
    for (let i = 0; i < MASTER_BOX; i++) {
      const pip = document.createElement("span");
      pip.className = i < box ? "pip is-filled" : "pip";
      pips.appendChild(pip);
    }
  }

  // ---------- Game flow ----------
  function startGame(deckKey) {
    clearTimers();
    const deck = Decks[deckKey];
    state = {
      deckKey,
      deck,
      items: shuffle(deck.items).map((item, id) => ({
        id,
        prompt: item.p,
        answers: item.a,
        box: 0,
        due: 0,
        learnedOnce: false,
        mastered: false,
        introduced: false,
        isReview: false,
      })),
      level: 0,
      introduced: 0,
      lives: MAX_LIVES,
      score: 0,
      streak: 0,
      best: loadBest(deckKey),
      t: 0,                 // number of questions answered so far
      lastId: -1,
      phase: "idle",        // idle | study | question | feedback
      studyQueue: [],
      current: null,
      timeoutId: null,
      stats: { answered: 0, correct: 0 },
    };
    show("game");
    sfx("start");
    startLevel();
  }

  function startLevel() {
    state.level += 1;
    const count = Math.min(NEW_PER_LEVEL(state.level), state.items.length - state.introduced);
    const fresh = state.items.slice(state.introduced, state.introduced + count);
    state.introduced += count;

    // Facts learned earlier come back for a surprise review, at a late box
    let slot = 0;
    state.items.forEach((item) => {
      if (item.introduced && item.learnedOnce) {
        item.mastered = false;
        item.isReview = true;
        item.box = REVIEW_BOX;
        item.due = state.t + 3 + slot * 2;
        slot += 1;
      }
    });
    fresh.forEach((item, i) => {
      item.introduced = true;
      item.isReview = false;
      item.box = 0;
      item.mastered = false;
      item.due = state.t + i;
    });

    state.studyQueue = fresh.slice();
    state.studyTotal = fresh.length;
    updateHud();
    status.textContent = `Level ${state.level}: study ${fresh.length} new ${fresh.length === 1 ? "fact" : "facts"}, then you will be quizzed.`;
    showStudy();
  }

  function showStudy() {
    const item = state.studyQueue[0];
    quiz.hidden = true;
    study.hidden = false;
    state.phase = "study";
    $("study-tag").textContent = `New fact ${state.studyTotal - state.studyQueue.length + 1} of ${state.studyTotal}`;
    $("study-question").textContent = state.deck.question(item.prompt);
    $("study-answer").textContent = item.answers[0];
    $("study-next").focus();
  }

  function onStudyNext() {
    if (!state || state.phase !== "study") return;
    sfx("tick");
    state.studyQueue.shift();
    if (state.studyQueue.length) {
      showStudy();
    } else {
      study.hidden = true;
      status.textContent = "Quiz time! Recall each fact. Facts come back with growing gaps.";
      later(nextQuestion, 900);
    }
  }

  function pickItem() {
    const active = state.items.filter((item) => item.introduced && !item.mastered);
    if (!active.length) return null;
    const pool = active.length > 1 ? active.filter((item) => item.id !== state.lastId) : active;
    const due = pool.filter((item) => item.due <= state.t);
    const list = due.length ? due : pool;
    return list.reduce((a, b) => (b.due < a.due ? b : a));
  }

  function nextQuestion() {
    const item = pickItem();
    if (!item) {
      levelCleared();
      return;
    }
    const typed = item.box >= TYPED_FROM_BOX;
    state.current = { item, typed, startedAt: performance.now(), limitMs: timeLimitSec(typed, state.level) * 1000 };
    state.phase = "question";

    quiz.hidden = false;
    delete quiz.dataset.feedback;
    feedback.textContent = "";
    feedback.className = "feedback";
    $("quiz-tag").textContent = item.isReview ? "Review" : item.box === 0 ? "New" : "Recall";
    $("quiz-tag").className = item.isReview ? "card-tag is-review" : "card-tag";
    $("quiz-question").textContent = state.deck.question(item.prompt);
    drawPips(item.box);

    if (typed) {
      choicesBox.textContent = "";
      typedBox.hidden = false;
      answerInput.value = "";
      answerInput.disabled = false;
      $("submit").disabled = false;
      answerInput.focus();
    } else {
      typedBox.hidden = true;
      buildChoices(item);
    }

    startTimer(state.current.limitMs);
  }

  function buildChoices(item) {
    const correct = item.answers[0];
    const others = shuffle(state.items.filter((o) => o.id !== item.id).map((o) => o.answers[0]));
    const wrong = [];
    for (const text of others) {
      if (normalize(text) !== normalize(correct) && !wrong.some((w) => normalize(w) === normalize(text))) wrong.push(text);
      if (wrong.length === 3) break;
    }
    const options = shuffle([correct, ...wrong]);

    choicesBox.textContent = "";
    options.forEach((text, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice";
      button.dataset.key = String(i + 1);
      button.textContent = text;
      button.addEventListener("click", () => onChoice(button, text === correct));
      choicesBox.appendChild(button);
    });
  }

  function startTimer(ms) {
    timerBar.style.transition = "none";
    timerBar.style.width = "100%";
    void timerBar.offsetWidth; // flush so the reset is instant
    timerBar.style.transition = `width ${ms}ms linear`;
    timerBar.style.width = "0%";
    state.timeoutId = later(() => resolveAnswer(false, true), ms);
  }

  function onChoice(button, isCorrect) {
    if (!state || state.phase !== "question") return;
    button.classList.add(isCorrect ? "is-correct" : "is-wrong");
    resolveAnswer(isCorrect, false);
  }

  function onSubmit() {
    if (!state || state.phase !== "question" || !state.current.typed) return;
    resolveAnswer(isCorrectTyped(answerInput.value, state.current.item.answers), false);
  }

  function resolveAnswer(isCorrect, timedOut) {
    if (state.phase !== "question") return;
    clearTimeout(state.timeoutId);
    state.phase = "feedback";

    const { item, typed, startedAt, limitMs } = state.current;
    const boxBefore = item.box;
    state.t += 1;
    state.lastId = item.id;
    state.stats.answered += 1;

    // Freeze the timer bar and lock the inputs
    timerBar.style.transition = "none";
    answerInput.disabled = true;
    $("submit").disabled = true;
    Array.from(choicesBox.children).forEach((b) => {
      b.disabled = true;
      if (b.textContent === item.answers[0]) b.classList.add("is-correct");
    });

    if (isCorrect) {
      state.stats.correct += 1;
      state.streak += 1;
      const multiplier = 1 + Math.min(state.streak - 1, 20) * 0.1;
      const remaining = Math.max(0, 1 - (performance.now() - startedAt) / limitMs);
      const points = Math.round((typed ? 20 : 10) * multiplier + remaining * 5);
      state.score += points;

      item.box += 1;
      if (item.box >= MASTER_BOX) {
        item.mastered = true;
        item.learnedOnce = true;
        feedback.textContent = `Correct! +${points}. You have learned this one.`;
      } else {
        item.due = state.t + GAPS[item.box] + 1;
        feedback.textContent = `Correct! +${points}`;
      }
      feedback.className = "feedback is-correct";
      quiz.dataset.feedback = "correct";
      sfx("correct", { step: Math.min(state.streak, 12) });
    } else {
      state.streak = 0;
      item.box = Math.max(0, item.box - 1);
      item.due = state.t + 2;
      const costsLife = boxBefore >= 1 || item.isReview;
      if (costsLife) state.lives -= 1;
      feedback.textContent =
        (timedOut ? "Time is up. " : "Not quite. ") +
        `The answer is ${item.answers[0]}.` +
        (costsLife ? " You lose a life." : " No life lost on a first try.");
      feedback.className = "feedback is-wrong";
      quiz.dataset.feedback = "wrong";
      sfx("wrong");
    }
    updateHud();

    const wait = isCorrect ? FEEDBACK_MS.correct : FEEDBACK_MS.wrong;
    if (state.lives <= 0) later(() => endGame(false), wait);
    else later(nextQuestion, wait);
  }

  function levelCleared() {
    state.phase = "idle";
    quiz.hidden = true;
    state.score += LEVEL_BONUS * state.level;
    updateHud();
    sfx("levelup");

    if (state.introduced >= state.items.length) {
      status.textContent = `Deck complete! +${LEVEL_BONUS * state.level} bonus.`;
      later(() => endGame(true), 1800);
    } else {
      status.textContent = `Level ${state.level} cleared! +${LEVEL_BONUS * state.level} bonus. Next: new facts, plus a surprise review of what you learned.`;
      later(startLevel, 2800);
    }
  }

  function endGame(won) {
    clearTimers();
    quiz.hidden = true;
    study.hidden = true;
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.deckKey, state.score);
    state.best = Math.max(state.best, state.score);

    const { answered, correct } = state.stats;
    const accuracy = answered ? Math.round((correct / answered) * 100) : 0;
    sfx(won ? "levelup" : "gameover");

    $("end-title").textContent = won ? `You learned the whole ${state.deck.label.toLowerCase()} deck` : "Game over";
    $("end-text").textContent =
      `You learned ${learnedCount()} of ${state.items.length} facts.` +
      (isNewBest ? " New best score!" : ` Best: ${state.best}.`);
    $("end-learned").textContent = learnedCount();
    $("end-accuracy").textContent = `${accuracy}%`;
    $("end-score").textContent = state.score;
    $("end-level").textContent = state.level;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "spaced-recall",
        mode: state.deckKey,
        score: state.score,
        level: state.level,
      });
    }
  }

  function backToMenu() {
    clearTimers();
    show("menu");
  }

  // ---------- Events ----------
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-deck]");
    if (button) startGame(button.dataset.deck);
  });
  $("study-next").addEventListener("click", onStudyNext);
  $("submit").addEventListener("click", onSubmit);
  answerInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onSubmit();
    }
  });
  $("quit").addEventListener("click", backToMenu);
  $("again").addEventListener("click", () => startGame(state.deckKey));
  $("to-menu").addEventListener("click", backToMenu);

  // Keys 1-4 pick a multiple-choice answer (ignored while typing)
  document.addEventListener("keydown", (event) => {
    if (game.hidden || event.repeat) return;
    if (event.target === answerInput) return;
    if (state && state.phase === "question" && !state.current.typed) {
      const match = /^(Digit|Numpad)([1-4])$/.exec(event.code);
      if (match) {
        const button = choicesBox.children[Number(match[2]) - 1];
        if (button) button.click();
      }
    }
  });

  show("menu");
})();
/* Alt Uses
 * Based on the Alternate Uses Task. For each object, type as many different uses as you can before time runs out.
 * Each round is scored on the three standard dimensions:
 *   Fluency      10 points per valid idea
 *   Originality  rarer ideas score more (unique 20, rare 10, common 0). The server rates this by comparing
 *                with a list of well-known uses and with what other players wrote.
 *   Flexibility  10 points per different TYPE of idea (tool, art, toy, food, ...), found by key words
 * Objects must match the list in app/ideas.py.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);

  const OBJECTS = ["brick", "paperclip", "newspaper", "bucket", "umbrella", "spoon", "sock", "coat hanger", "tire", "bottle"];
  const MODES = { quick: { rounds: 3, seconds: 45 }, classic: { rounds: 5, seconds: 60 } };
  const POINTS = { fluency: 10, unique: 20, rare: 10, common: 0, category: 10 };
  const MAX_IDEAS = 25;                     // per round (the server accepts up to 30)
  const BEST_KEY = (mode) => `nma.altUses.best.${mode}`;

  // Idea types, found by looking for words that START with one of these key words. The first match wins.
  const CATEGORIES = [
    ["Weapon or defense", ["weapon", "throw", "hit", "defen", "protect", "swat", "club", "shield", "attack", "fight"]],
    ["Music or sound", ["music", "drum", "instrument", "noise", "whistle", "rattle", "bell", "percussion", "sound", "shaker"]],
    ["Toy or game", ["toy", "game", "play", "puppet", "swing", "bowling", "catapult", "juggl", "sport", "ball", "kite"]],
    ["Cooking or food", ["cook", "eat", "stir", "food", "serve", "grill", "roast", "bake", "drink", "skewer", "marshmallow", "scoop", "measure"]],
    ["Garden or nature", ["plant", "garden", "grow", "flower", "bird", "feeder", "soil", "compost", "pot", "vase", "terrarium", "seed", "water"]],
    ["Cleaning", ["clean", "wipe", "scrub", "mop", "dust", "wash", "polish", "sponge"]],
    ["Fire, heat or light", ["fire", "heat", "warm", "light", "candle", "lamp", "torch", "lantern", "burn", "insulat"]],
    ["Clothing or wearable", ["wear", "hat", "glove", "mitten", "costume", "shoe", "mask", "necklace", "belt", "jewel", "earring", "bracelet"]],
    ["Furniture or seat", ["seat", "stool", "chair", "table", "shelf", "bench", "ottoman", "step", "furniture", "bed", "stand"]],
    ["Art or decoration", ["art", "decor", "sculpt", "paint", "craft", "display", "origami", "mosaic", "pigment", "draw", "model"]],
    ["Building or structure", ["build", "wall", "house", "shelter", "bridge", "support", "stack", "prop", "tent", "frame", "construct"]],
    ["Barrier or weight", ["barrier", "block", "fence", "guard", "doorstop", "stopper", "bumper", "fender", "wedge", "weight", "anchor", "ballast", "bookend"]],
    ["Storage or carrying", ["hold", "store", "storage", "contain", "carry", "bag", "pouch", "box", "bin", "basket", "pack", "wrap", "organi"]],
    ["Message or signal", ["message", "note", "bookmark", "sign", "label", "signal", "write", "mark", "read", "antenna"]],
    ["Lock or key", ["lock", "key", "unlock", "pick", "latch", "open", "reset", "eject"]],
    ["Tool or repair", ["tool", "fix", "repair", "tighten", "pry", "scrape", "dig", "cut", "hammer", "hook", "hang", "reach", "poke", "smash", "break", "sharpen", "pin"]],
  ];

  const STOP = new Set(["a", "an", "the", "to", "as", "for", "of", "it", "in", "on", "your", "use", "using", "make", "and"]);

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const play = $("play");
  const results = $("results");
  const ideaInput = $("idea");
  const addBtn = $("add");
  const msg = $("msg");
  const ideaList = $("idea-list");
  const timerBar = $("timer-bar");
  const hud = {
    round: $("hud-round"),
    time: $("hud-time"),
    ideas: $("hud-ideas"),
    score: $("hud-score"),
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

  // ---------- Text helpers ----------
  const normalize = (text) =>
    String(text)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const contentWords = (text) => normalize(text).split(" ").filter((w) => w && !STOP.has(w));

  function categorize(text) {
    const words = normalize(text).split(" ");
    for (const [name, keys] of CATEGORIES) {
      if (keys.some((key) => words.some((w) => w.startsWith(key)))) return name;
    }
    return "Other";
  }

  // Returns a message if the idea is not acceptable, or null if it is fine
  function validate(raw, object, ideas) {
    const text = raw.replace(/\s+/g, " ").trim();
    const norm = normalize(text);
    const letters = norm.replace(/[^a-z]/g, "");

    if (text.length < 3) return "Too short. Give a few words.";
    if (letters.length < 3) return "Use real words.";
    if (/(.)\1{3,}/.test(norm)) return "That does not look like a real idea.";
    if (/[^aeiouy\s0-9]{6,}/.test(norm)) return "That does not look like a real word.";
    if (norm.split(" ").some((w) => w.length >= 5 && !/[aeiouy]/.test(w))) return "That does not look like a real word.";
    if (contentWords(text).join(" ") === normalize(object)) return `That is just the object. What could you DO with the ${object}?`;
    if (ideas.length >= MAX_IDEAS) return "That is the maximum for this round. Impressive!";

    const mine = new Set(contentWords(text));
    for (const idea of ideas) {
      const other = new Set(contentWords(idea.text));
      const shared = [...mine].filter((w) => other.has(w)).length;
      const union = new Set([...mine, ...other]).size;
      if (union && shared / union >= 0.8) return "Too similar to an idea you already have.";
    }
    return null;
  }

  // ---------- Screens ----------
  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  function updateHud() {
    hud.round.textContent = `${state.round}/${state.config.rounds}`;
    hud.ideas.textContent = state.ideas.length;
    hud.score.textContent = state.score;
    hud.best.textContent = Math.max(state.best, state.score);
  }

  // ---------- Game flow ----------
  function startGame(mode) {
    clearTimers();
    const config = MODES[mode];
    const order = OBJECTS.slice().sort(() => Math.random() - 0.5);
    state = {
      mode,
      config,
      objects: order.slice(0, config.rounds),
      round: 0,
      score: 0,
      best: loadBest(mode),
      ideas: [],
      phase: "idle",         // idle | play | scoring | results
      deadline: 0,
      totals: { ideas: 0, unique: 0 },
      categories: new Set(),
      bestIdea: "",
      offline: false,
    };
    show("game");
    sfx("start");
    startRound();
  }

  function startRound() {
    state.round += 1;
    state.ideas = [];
    state.phase = "play";
    state.deadline = performance.now() + state.config.seconds * 1000;

    results.hidden = true;
    play.hidden = false;
    $("object").textContent = state.objects[state.round - 1];
    ideaList.textContent = "";
    msg.textContent = "";
    ideaInput.value = "";
    ideaInput.disabled = false;
    addBtn.disabled = false;
    ideaInput.focus();
    updateHud();
    hud.time.textContent = state.config.seconds;

    timerBar.style.transition = "none";
    timerBar.style.width = "100%";
    void timerBar.offsetWidth; // flush so the reset is instant
    timerBar.style.transition = `width ${state.config.seconds}s linear`;
    timerBar.style.width = "0%";
    tick();
  }

  function tick() {
    if (state.phase !== "play") return;
    const left = state.deadline - performance.now();
    hud.time.textContent = Math.max(0, Math.ceil(left / 1000));
    if (left <= 0) endRound();
    else later(tick, 200);
  }

  function addIdea() {
    if (!state || state.phase !== "play") return;
    const raw = ideaInput.value;
    if (!raw.trim()) return;

    const object = state.objects[state.round - 1];
    const problem = validate(raw, object, state.ideas);
    if (problem) {
      msg.textContent = problem;
      msg.className = "msg";
      sfx("miss");
      return;
    }

    const text = raw.replace(/\s+/g, " ").trim();
    state.ideas.push({ text });
    const item = document.createElement("li");
    item.textContent = text;
    ideaList.appendChild(item);

    ideaInput.value = "";
    msg.textContent = `Nice! ${state.ideas.length} so far.`;
    msg.className = "msg is-ok";
    sfx("correct", { step: Math.min(state.ideas.length, 12) });
    updateHud();
    ideaInput.focus();
  }

  // Ask the server how rare each idea is. If it cannot be reached, treat every idea as "rare".
  async function rateIdeas(object, ideas) {
    if (!ideas.length) return [];
    try {
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: object, ideas: ideas.map((i) => i.text) }),
      });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      return ideas.map((_, i) => (data.results[i] && data.results[i].rarity) || "rare");
    } catch (err) {
      state.offline = true;
      return ideas.map(() => "rare");
    }
  }

  async function endRound() {
    if (state.phase !== "play") return;
    state.phase = "scoring";
    // Keep what is typed in the box if it is a valid idea
    if (ideaInput.value.trim()) {
      const object = state.objects[state.round - 1];
      if (!validate(ideaInput.value, object, state.ideas)) state.ideas.push({ text: ideaInput.value.replace(/\s+/g, " ").trim() });
    }
    ideaInput.disabled = true;
    addBtn.disabled = true;
    sfx("levelup");
    msg.textContent = "Time! Scoring your ideas...";
    msg.className = "msg is-ok";

    const object = state.objects[state.round - 1];
    const ideas = state.ideas.slice();
    const rarities = await rateIdeas(object, ideas);
    if (!state || state.phase !== "scoring") return; // the player quit while we waited
    showResults(object, ideas, rarities);
  }

  function showResults(object, ideas, rarities) {
    state.phase = "results";
    const cats = new Set();
    let fluency = 0;
    let originality = 0;

    const list = $("results-list");
    list.textContent = "";
    ideas.forEach((idea, i) => {
      const rarity = rarities[i];
      const category = categorize(idea.text);
      cats.add(category);
      const points = POINTS.fluency + POINTS[rarity];
      fluency += POINTS.fluency;
      originality += POINTS[rarity];

      state.categories.add(category);
      if (rarity === "unique") {
        state.totals.unique += 1;
        if (!state.bestIdea) state.bestIdea = idea.text;
      }

      const li = document.createElement("li");
      const text = document.createElement("span");
      text.className = "idea-text";
      text.textContent = idea.text;
      const rarityChip = document.createElement("span");
      rarityChip.className = `chip ${rarity}`;
      rarityChip.textContent = rarity === "unique" ? "Unique" : rarity === "rare" ? "Rare" : "Common";
      const catChip = document.createElement("span");
      catChip.className = "chip";
      catChip.textContent = category;
      const pts = document.createElement("span");
      pts.className = "pts";
      pts.textContent = `+${points}`;
      li.append(text, rarityChip, catChip, pts);
      list.appendChild(li);
    });

    const flexibility = cats.size * POINTS.category;
    const total = fluency + originality + flexibility;
    state.score += total;
    state.totals.ideas += ideas.length;

    $("results-title").textContent = ideas.length
      ? `Results for "${object}": ${ideas.length} ${ideas.length === 1 ? "idea" : "ideas"}`
      : `No ideas for "${object}" this time`;
    $("results-sum").textContent = ideas.length
      ? `Fluency ${fluency} + Originality ${originality} + Flexibility ${flexibility} (${cats.size} ${cats.size === 1 ? "type" : "types"}) = ${total}`
      : "Try to write at least a few next round. Any idea counts.";
    $("results-note").textContent = state.offline
      ? "Could not reach the server, so originality was estimated as Rare for every idea."
      : "";
    $("next").textContent = state.round >= state.config.rounds ? "See final results" : "Next object";

    play.hidden = true;
    results.hidden = false;
    msg.textContent = "";
    updateHud();
    $("next").focus();
  }

  function onNext() {
    if (!state || state.phase !== "results") return;
    if (state.round >= state.config.rounds) endGame();
    else startRound();
  }

  function endGame() {
    clearTimers();
    state.phase = "idle";
    const isNewBest = state.score > state.best;
    if (isNewBest) saveBest(state.mode, state.score);
    state.best = Math.max(state.best, state.score);

    sfx("levelup");
    $("end-title").textContent = state.totals.ideas ? "Great ideas!" : "Game over";
    $("end-text").textContent =
      (state.bestIdea ? `Your first unique idea: "${state.bestIdea}". ` : "") +
      (isNewBest ? "New best score!" : `Best: ${state.best}.`);
    $("end-ideas").textContent = state.totals.ideas;
    $("end-unique").textContent = state.totals.unique;
    $("end-cats").textContent = state.categories.size;
    $("end-score").textContent = state.score;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "alt-uses",
        mode: state.mode,
        score: state.score,
        level: state.totals.ideas,
      });
    }
  }

  function backToMenu() {
    clearTimers();
    if (state) state.phase = "idle";
    show("menu");
  }

  // ---------- Events ----------
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) startGame(button.dataset.mode);
  });
  addBtn.addEventListener("click", addIdea);
  ideaInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addIdea();
    }
  });
  $("next").addEventListener("click", onNext);
  $("quit").addEventListener("click", backToMenu);
  $("again").addEventListener("click", () => startGame(state.mode));
  $("to-menu").addEventListener("click", backToMenu);

  show("menu");
})();
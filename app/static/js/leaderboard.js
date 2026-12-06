/* Leaderboard page: picks a game and mode, loads the top scores from the API and draws the table. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const gameTabs = $("game-tabs");
  const modeTabs = $("mode-tabs");
  const rows = $("rows");
  const empty = $("empty");
  const errorBox = $("error");
  const title = $("board-title");
  const nameInput = $("player-name");
  const nameMsg = $("name-msg");

  let boards = {};
  let game = null;
  let mode = null;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function drawTabs(container, items, current, onPick) {
    container.textContent = "";
    items.forEach(([key, label]) => {
      const button = make("button", "tab", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(key === current));
      button.addEventListener("click", () => onPick(key));
      container.appendChild(button);
    });
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
  }

  async function loadBoard() {
    drawTabs(gameTabs, Object.entries(boards).map(([k, v]) => [k, v.label]), game, (k) => {
      game = k;
      mode = Object.keys(boards[game].modes)[0];
      loadBoard();
    });
    drawTabs(modeTabs, Object.entries(boards[game].modes), mode, (k) => {
      mode = k;
      loadBoard();
    });
    title.textContent = `${boards[game].label}: ${boards[game].modes[mode]}`;
    history.replaceState(null, "", `?game=${encodeURIComponent(game)}&mode=${encodeURIComponent(mode)}`);

    rows.textContent = "";
    empty.hidden = true;
    errorBox.hidden = true;

    try {
      const res = await fetch(`/api/scores?game=${encodeURIComponent(game)}&mode=${encodeURIComponent(mode)}&limit=10`);
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const { scores } = await res.json();

      const me = (window.NeonScores ? window.NeonScores.getPlayer() : "").toLowerCase();
      empty.hidden = scores.length > 0;
      scores.forEach((s, i) => {
        const tr = make("tr", s.player.toLowerCase() === me && me ? "is-you" : "");
        const rank = make("td", `rank rank-${i + 1}`, String(i + 1));
        tr.append(rank, make("td", "", s.player), make("td", "num", String(s.score)),
                  make("td", "num", String(s.level)), make("td", "dim", formatDate(s.created_at)));
        rows.appendChild(tr);
      });
    } catch (err) {
      errorBox.textContent = `Could not load the leaderboard (${err.message}).`;
      errorBox.hidden = false;
    }
  }

  // ---------- Player name ----------
  nameInput.value = window.NeonScores ? window.NeonScores.getPlayer() : "";
  $("save-name").addEventListener("click", () => {
    const name = window.NeonScores.cleanName(nameInput.value);
    if (!window.NeonScores.nameOk(name)) {
      nameMsg.textContent = "Use 1-16 letters, numbers, spaces, dots, dashes or underscores.";
      return;
    }
    window.NeonScores.setPlayer(name);
    nameInput.value = name;
    nameMsg.textContent = "Saved. Your next scores will use this name.";
    loadBoard();
  });

  // ---------- Start ----------
  (async () => {
    try {
      const res = await fetch("/api/boards");
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      boards = await res.json();
    } catch (err) {
      title.textContent = "Leaderboard unavailable";
      errorBox.textContent = `Could not load the boards (${err.message}).`;
      errorBox.hidden = false;
      return;
    }
    const params = new URLSearchParams(location.search);
    const wantedGame = params.get("game");
    game = boards[wantedGame] ? wantedGame : Object.keys(boards)[0];
    const wantedMode = params.get("mode");
    mode = boards[game].modes[wantedMode] ? wantedMode : Object.keys(boards[game].modes)[0];
    loadBoard();
  })();
})();
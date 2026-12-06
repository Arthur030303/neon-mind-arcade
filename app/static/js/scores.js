/* Neon Mind Arcade: leaderboard client.
 *
 * Games call this when a run ends:
 *   NeonScores.panel(document.getElementById("score-panel"),
 *                    { game: "memory-tiles", mode: "classic", score: 1200, level: 10 });
 *
 * The player picks a nickname once (saved in the browser). The score is sent to the server,
 * and the panel shows the player's rank. Names are not protected yet: there are no accounts.
 */
window.NeonScores = (() => {
  "use strict";

  const NAME_KEY = "nma.player";
  const NAME_OK = /^[\p{L}\p{N}_ .\-]{1,16}$/u;

  function getPlayer() {
    try {
      return localStorage.getItem(NAME_KEY) || "";
    } catch (err) {
      return "";
    }
  }

  function setPlayer(name) {
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch (err) {
      /* storage unavailable: the name just will not be remembered */
    }
  }

  function cleanName(raw) {
    return String(raw || "").replace(/\s+/g, " ").trim();
  }

  async function postScore(payload) {
    const res = await fetch("/api/scores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let detail = "";
      try {
        detail = (await res.json()).detail || "";
      } catch (err) {
        /* ignore */
      }
      throw new Error(detail || `Server returned ${res.status}`);
    }
    return res.json();
  }

  // ---------- Small DOM helpers (textContent only, so names can never inject HTML) ----------
  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function leaderboardLink(result) {
    const link = make("a", "btn btn-ghost skill-memory", "View leaderboard");
    link.href = `/leaderboard?game=${encodeURIComponent(result.game)}&mode=${encodeURIComponent(result.mode)}`;
    return link;
  }

  function showMessage(container, text, result) {
    container.textContent = "";
    container.appendChild(make("p", "", text));
    if (result) container.appendChild(leaderboardLink(result));
  }

  function askName(container, result) {
    container.textContent = "";
    container.appendChild(make("p", "", `Score ${result.score}. Enter a name to join the leaderboard.`));

    const row = make("div", "score-row");
    const input = make("input", "field");
    input.type = "text";
    input.maxLength = 16;
    input.placeholder = "Your name";
    input.setAttribute("aria-label", "Your name for the leaderboard");
    const button = make("button", "btn skill-memory", "Save score");
    button.type = "button";
    const error = make("p", "score-error");
    error.setAttribute("role", "alert");

    function save() {
      const name = cleanName(input.value);
      if (!NAME_OK.test(name)) {
        error.textContent = "Use 1-16 letters, numbers, spaces, dots, dashes or underscores.";
        return;
      }
      setPlayer(name);
      submit(container, result, name);
    }

    button.addEventListener("click", save);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save();
      event.stopPropagation(); // typing must never trigger game keys
    });

    row.append(input, button);
    container.append(row, error);
    input.focus();
  }

  async function submit(container, result, name) {
    container.textContent = "";
    container.appendChild(make("p", "dim", "Saving your score..."));
    try {
      const data = await postScore({
        game: result.game,
        mode: result.mode,
        player: name,
        score: result.score,
        level: result.level,
      });
      container.textContent = "";
      const line =
        `Rank #${data.rank} of ${data.total} on ${data.board}.` +
        (data.personal_best ? " That is your best here!" : "") +
        ` Top score: ${data.top}.`;
      container.appendChild(make("p", "", line));
      container.appendChild(make("p", "dim", `Playing as ${name}. You can change your name on the leaderboard page.`));
      container.appendChild(leaderboardLink(result));
    } catch (err) {
      showMessage(
        container,
        `Could not save to the leaderboard (${err.message}). Your best score is still saved on this device.`,
        null
      );
    }
  }

  function panel(container, result) {
    if (!container) return;
    container.textContent = "";
    if (!result || !(result.score > 0)) return;
    const name = getPlayer();
    if (name) submit(container, result, name);
    else askName(container, result);
  }

  return { panel, getPlayer, setPlayer, cleanName, nameOk: (n) => NAME_OK.test(n) };
})();
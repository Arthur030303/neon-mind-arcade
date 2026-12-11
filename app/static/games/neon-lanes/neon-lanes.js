/* Neon Lanes: screen, controls and drawing. The rules live in lanes-logic.js.
 * Left/right arrows (or A/D), the on-screen buttons, or tapping the left/right half of the road change lane.
 * P or Escape pauses. The game also pauses when you switch tabs.
 */
(() => {
  "use strict";

  const sfx = (name, opts) => window.NeonAudio && window.NeonAudio.play(name, opts);
  const Logic = window.LanesLogic;

  const W = 360;                  // drawing size (the canvas is scaled by CSS)
  const H = 540;
  const ROAD_X = 24;
  const ROAD_W = W - ROAD_X * 2;
  const COUNTDOWN_MS = 2800;
  const BEST_KEY = (mode) => `nma.neonLanes.best.${mode}`;

  const COLORS = {
    cyan: "#2ff3e0", magenta: "#ff3ea5", amber: "#ffb627", lime: "#9dff3a", danger: "#ff5470",
    night: "#0d0722", road: "#150c35", dash: "#4b3aa3",
  };

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menu = $("menu");
  const game = $("game");
  const end = $("end");
  const canvas = $("road");
  const ctx = canvas.getContext("2d");
  const hud = {
    level: $("hud-level"),
    lives: $("hud-lives"),
    score: $("hud-score"),
    streak: $("hud-streak"),
    speed: $("hud-speed"),
    best: $("hud-best"),
  };
  const hudCache = {};

  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  // ---------- State ----------
  let world = null;
  let mode = "cruise";
  let best = 0;
  let phase = "menu";          // menu | countdown | run | paused | over
  let countdownStart = 0;
  let lastTs = 0;
  let rafId = null;
  let flash = 0;               // red flash after a crash, in seconds
  let banner = "";
  let bannerUntil = 0;

  function loadBest(m) {
    try {
      return Number(localStorage.getItem(BEST_KEY(m))) || 0;
    } catch (err) {
      return 0;
    }
  }

  function saveBest(m, value) {
    try {
      localStorage.setItem(BEST_KEY(m), String(value));
    } catch (err) {
      /* storage unavailable: ignore */
    }
  }

  function setHud(key, value) {
    const text = String(value);
    if (hudCache[key] !== text) {
      hudCache[key] = text;
      hud[key].textContent = text;
    }
  }

  function updateHud() {
    setHud("level", world.level);
    setHud("lives", world.lives);
    setHud("score", world.score);
    setHud("streak", world.streak);
    setHud("speed", Math.round(world.speed * 100));
    setHud("best", Math.max(best, world.score));
  }

  function show(screen) {
    menu.hidden = screen !== "menu";
    game.hidden = screen !== "game";
    end.hidden = screen !== "end";
  }

  // ---------- Drawing ----------
  const laneW = () => ROAD_W / world.lanes;
  const laneX = (lane) => ROAD_X + (lane + 0.5) * laneW();

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function glowLine(x1, y1, x2, y2, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function carSize() {
    return { w: Math.min(laneW() * 0.52, 58), h: H * 0.1 };
  }

  function drawCar(cx, cy, body, glow) {
    const { w, h } = carSize();
    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 16;
    ctx.fillStyle = body;
    roundedRect(cx - w / 2, cy - h / 2, w, h, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(13, 7, 34, 0.75)";               // windscreen
    roundedRect(cx - w * 0.36, cy - h * 0.28, w * 0.72, h * 0.28, 4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";                              // headlights
    ctx.fillRect(cx - w * 0.4, cy - h / 2 + 2, w * 0.18, 3);
    ctx.fillRect(cx + w * 0.22, cy - h / 2 + 2, w * 0.18, 3);
    ctx.restore();
  }

  function drawBarrier(cx, cy) {
    const { w, h } = carSize();
    ctx.save();
    ctx.shadowColor = COLORS.amber;
    ctx.shadowBlur = 14;
    ctx.fillStyle = COLORS.amber;
    roundedRect(cx - w / 2, cy - h * 0.32, w, h * 0.64, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = COLORS.night;                         // hazard stripes
    ctx.lineWidth = 4;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * (w / 4) - 6, cy + h * 0.3);
      ctx.lineTo(cx + i * (w / 4) + 6, cy - h * 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSign(lane, pulse) {
    const x = laneX(lane);
    const y = H * 0.075;
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * pulse;
    ctx.shadowColor = COLORS.amber;
    ctx.shadowBlur = 16;
    ctx.fillStyle = COLORS.amber;
    ctx.beginPath();
    ctx.moveTo(x, y - 22);
    ctx.lineTo(x + 22, y + 16);
    ctx.lineTo(x - 22, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = COLORS.night;
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("!", x, y + 11);
    ctx.restore();
  }

  function drawOverlayText(lines) {
    ctx.save();
    ctx.fillStyle = "rgba(13, 7, 34, 0.7)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#f3eeff";
    ctx.textAlign = "center";
    lines.forEach(([text, size, color, y]) => {
      ctx.font = `${size}px "Press Start 2P", monospace`;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.fillText(text, W / 2, y);
    });
    ctx.restore();
  }

  function draw(nowMs) {
    // background and road
    ctx.fillStyle = COLORS.night;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = COLORS.road;
    ctx.fillRect(ROAD_X, 0, ROAD_W, H);
    glowLine(ROAD_X, 0, ROAD_X, H, COLORS.cyan);
    glowLine(ROAD_X + ROAD_W, 0, ROAD_X + ROAD_W, H, COLORS.magenta);

    // lane dividers scroll with the distance travelled
    ctx.save();
    ctx.strokeStyle = COLORS.dash;
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 26]);
    ctx.lineDashOffset = -((world.distance * H) % 48);
    for (let i = 1; i < world.lanes; i++) {
      const x = ROAD_X + i * laneW();
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    ctx.restore();

    // warning signs at the top
    const pulse = 0.5 + 0.5 * Math.sin(nowMs / 55);
    Logic.activeSigns(world).forEach((sign) => sign.lanes.forEach((lane) => drawSign(lane, pulse)));

    // obstacles
    world.obstacles.forEach((o) => {
      const cy = o.y * H;
      if (cy < -40 || cy > H + 40) return;
      if (o.kind === "car") drawCar(laneX(o.lane), cy, COLORS.magenta, COLORS.magenta);
      else drawBarrier(laneX(o.lane), cy);
    });

    // the player's car (blinks while protected after a crash)
    const protectedNow = world.time < world.invulnerableUntil;
    if (!protectedNow || Math.floor(nowMs / 90) % 2 === 0) {
      drawCar(laneX(world.playerPos), Logic.PLAYER_Y * H, COLORS.cyan, COLORS.cyan);
    }

    if (flash > 0) {
      ctx.fillStyle = `rgba(255, 84, 112, ${Math.min(0.35, flash)})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (banner && nowMs < bannerUntil) {
      ctx.save();
      ctx.font = '14px "Press Start 2P", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = COLORS.lime;
      ctx.shadowColor = COLORS.lime;
      ctx.shadowBlur = 12;
      ctx.fillText(banner, W / 2, H * 0.5);
      ctx.restore();
    }

    if (phase === "countdown") {
      const left = COUNTDOWN_MS - (nowMs - countdownStart);
      const label = left > 1900 ? "3" : left > 1000 ? "2" : left > 300 ? "1" : "GO";
      drawOverlayText([[label, 48, COLORS.cyan, H * 0.5]]);
    } else if (phase === "paused") {
      drawOverlayText([["PAUSED", 22, COLORS.amber, H * 0.46], ["Press P to resume", 10, "#f3eeff", H * 0.54]]);
    }
  }

  // ---------- Game flow ----------
  function startGame(selectedMode) {
    cancelFrame();
    mode = selectedMode;
    world = Logic.createWorld(mode);
    best = loadBest(mode);
    Object.keys(hudCache).forEach((k) => delete hudCache[k]);
    flash = 0;
    banner = "";
    phase = "countdown";
    countdownStart = performance.now();
    lastTs = 0;
    show("game");
    updateHud();
    sfx("start");
    $("pause").textContent = "Pause";
    rafId = requestAnimationFrame(frame);
  }

  function cancelFrame() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  }

  function frame(ts) {
    rafId = requestAnimationFrame(frame);

    if (phase === "countdown" && ts - countdownStart >= COUNTDOWN_MS) {
      phase = "run";
      lastTs = ts;
    }
    if (phase === "run") {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      Logic.step(world, dt);
      handleEvents(ts);
      flash = Math.max(0, flash - dt);
      updateHud();
    }
    if (world) draw(ts);
  }

  function handleEvents(ts) {
    for (const event of world.events) {
      if (event.type === "crash") {
        flash = 0.3;
        sfx("wrong");
      } else if (event.type === "clear") {
        if (event.streak % 5 === 0) sfx("correct", { step: Math.min(event.streak / 5, 12) });
      } else if (event.type === "level") {
        sfx("levelup");
        banner = `LEVEL ${event.level}`;
        bannerUntil = ts + 1500;
      } else if (event.type === "over") {
        world.events.length = 0;
        endGame();
        return;
      }
    }
    world.events.length = 0;
  }

  function endGame() {
    cancelFrame();
    phase = "over";
    updateHud();
    const isNewBest = world.score > best;
    if (isNewBest) saveBest(mode, world.score);
    best = Math.max(best, world.score);

    sfx("gameover");
    $("end-title").textContent = "Game over";
    $("end-text").textContent = isNewBest ? "New best score!" : `Best: ${best}.`;
    $("end-waves").textContent = world.wavesCleared;
    $("end-level").textContent = world.level;
    $("end-speed").textContent = Math.round(world.topSpeed * 100);
    $("end-score").textContent = world.score;
    show("end");

    if (window.NeonScores) {
      window.NeonScores.panel($("score-panel"), {
        game: "neon-lanes",
        mode,
        score: world.score,
        level: world.level,
      });
    }
  }

  function backToMenu() {
    cancelFrame();
    phase = "menu";
    show("menu");
  }

  function togglePause() {
    if (phase === "run") {
      phase = "paused";
      $("pause").textContent = "Resume";
    } else if (phase === "paused") {
      phase = "run";
      lastTs = performance.now();
      $("pause").textContent = "Pause";
    }
  }

  function steer(direction) {
    if (phase !== "run") return;
    Logic.move(world, direction);
  }

  // ---------- Events ----------
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) startGame(button.dataset.mode);
  });
  $("again").addEventListener("click", () => startGame(mode));
  $("to-menu").addEventListener("click", backToMenu);
  $("quit").addEventListener("click", backToMenu);
  $("pause").addEventListener("click", togglePause);

  $("btn-left").addEventListener("pointerdown", (event) => { event.preventDefault(); steer(-1); });
  $("btn-right").addEventListener("pointerdown", (event) => { event.preventDefault(); steer(1); });

  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    steer(x < rect.width / 2 ? -1 : 1);
  });

  document.addEventListener("keydown", (event) => {
    if (game.hidden) return;
    const left = event.code === "ArrowLeft" || event.code === "KeyA";
    const right = event.code === "ArrowRight" || event.code === "KeyD";
    if (left || right) {
      event.preventDefault();
      if (!event.repeat) steer(left ? -1 : 1);
    } else if (event.code === "KeyP" || event.code === "Escape") {
      if (!event.repeat) togglePause();
    }
  });

  // Pause when the tab is hidden so a crash cannot happen unseen
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && phase === "run") togglePause();
  });

  show("menu");
})();
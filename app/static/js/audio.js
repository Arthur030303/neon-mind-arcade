/* Neon Mind Arcade: sound effects and music.
 * Everything is synthesized with the Web Audio API, so there are no audio files to download or license.
 *
 * Use from any game:   window.NeonAudio && window.NeonAudio.play("correct", { step: 3 });
 * Sounds: tick, tap, start, flash, correct, miss, wrong, hold, win, levelup, gameover, whoosh, alert
 *
 * Sound effects are on by default, music is off by default (music can hurt concentration).
 * Both choices are saved in the browser. Browsers only allow audio after a click or key press,
 * so nothing plays until the player interacts with the page.
 */
window.NeonAudio = (() => {
  "use strict";

  const KEY = "nma.audio";
  let prefs = { sfx: true, music: false };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && typeof saved === "object") prefs = { ...prefs, ...saved };
  } catch (err) {
    /* storage unavailable: use defaults */
  }

  function savePrefs() {
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch (err) {
      /* ignore */
    }
  }

  // ---------- Audio engine ----------
  let ctx = null;
  let sfxBus = null;
  let musicBus = null;
  let noiseBuffer = null;

  function ensure() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      ctx = new AudioCtx();

      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.7;
      sfxBus.connect(ctx.destination);

      // Music goes through a low-pass filter to keep it soft and non-distracting
      const soften = ctx.createBiquadFilter();
      soften.type = "lowpass";
      soften.frequency.value = 1800;
      musicBus = ctx.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(soften);
      soften.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  // One synthesized note
  function tone({ freq, dur = 0.12, type = "sine", vol = 0.15, slideTo = null, delay = 0, attack = 0.008, bus = null }) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(bus || sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function noise() {
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  // Major pentatonic scale from C5, so rising "correct" sounds always sound musical
  function pentatonic(step) {
    const scale = [0, 2, 4, 7, 9];
    const s = Math.max(0, Math.min(14, step));
    const semitones = scale[s % 5] + 12 * Math.floor(s / 5);
    return 523.25 * Math.pow(2, semitones / 12);
  }

  // ---------- Sound effects ----------
  const SOUNDS = {
    tick: () => tone({ freq: 880, dur: 0.05, type: "square", vol: 0.06 }),
    tap: () => tone({ freq: 740, dur: 0.06, type: "square", vol: 0.08 }),
    flash: () => tone({ freq: 620, dur: 0.12, type: "sine", vol: 0.12 }),
    start: () => {
      tone({ freq: 523.25, dur: 0.1, type: "triangle", vol: 0.14 });
      tone({ freq: 659.25, dur: 0.1, type: "triangle", vol: 0.14, delay: 0.1 });
      tone({ freq: 783.99, dur: 0.2, type: "triangle", vol: 0.14, delay: 0.2 });
    },
    correct: (o) => {
      const f = pentatonic(o.step || 0);
      tone({ freq: f, dur: 0.15, type: "triangle", vol: 0.16 });
      tone({ freq: f * 2, dur: 0.1, type: "sine", vol: 0.06, delay: 0.05 });
    },
    hold: () => tone({ freq: 660, dur: 0.1, type: "sine", vol: 0.1 }),
    miss: () => tone({ freq: 300, slideTo: 200, dur: 0.18, type: "triangle", vol: 0.12 }),
    wrong: () => {
      tone({ freq: 220, slideTo: 110, dur: 0.3, type: "sawtooth", vol: 0.12 });
      tone({ freq: 165, slideTo: 90, dur: 0.3, type: "square", vol: 0.05 });
    },
    win: () => {
      [523.25, 659.25, 783.99].forEach((f, i) =>
        tone({ freq: f, dur: 0.14, type: "triangle", vol: 0.14, delay: i * 0.07 }));
    },
    levelup: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone({ freq: f, dur: 0.2, type: "triangle", vol: 0.14, delay: i * 0.09 });
        tone({ freq: f * 2, dur: 0.12, type: "sine", vol: 0.04, delay: i * 0.09 });
      });
    },
    gameover: () => {
      [392, 330, 262, 196].forEach((f, i) =>
        tone({ freq: f, dur: 0.3, type: "triangle", vol: 0.14, delay: i * 0.18 }));
    },
    alert: () => {
      tone({ freq: 1200, dur: 0.07, type: "square", vol: 0.07 });
      tone({ freq: 1200, dur: 0.07, type: "square", vol: 0.07, delay: 0.1 });
    },
    whoosh: () => {
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noise();
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 1.2;
      band.frequency.setValueAtTime(300, t0);
      band.frequency.exponentialRampToValueAtTime(2200, t0 + 0.9);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.0);
      src.connect(band);
      band.connect(gain);
      gain.connect(sfxBus);
      src.start(t0);
      src.stop(t0 + 1.05);
    },
  };

  function play(name, opts) {
    if (!prefs.sfx || !SOUNDS[name]) return;
    if (!ensure()) return;
    try {
      SOUNDS[name](opts || {});
    } catch (err) {
      /* never let a sound break a game */
    }
  }

  // A single note that is part of a game (for example a stimulus). It plays even if sound effects are off.
  function playTone(freq, dur, type, vol) {
    if (!ensure()) return;
    try {
      tone({ freq, dur: dur || 0.4, type: type || "sine", vol: vol || 0.2 });
    } catch (err) {
      /* never let a sound break a game */
    }
  }

  // ---------- Music: a slow synthwave loop (Am - F - C - G) ----------
  const EIGHTH = 60 / 92 / 2;                      // 92 bpm
  const CHORDS = [
    { bass: 110.0,  notes: [220.0, 261.63, 329.63] },   // A minor
    { bass: 87.31,  notes: [174.61, 220.0, 261.63] },   // F major
    { bass: 130.81, notes: [261.63, 329.63, 392.0] },   // C major
    { bass: 98.0,   notes: [196.0, 246.94, 293.66] },   // G major
  ];
  const ARP = [0, 1, 2, 1, 2, 1, 0, 1];
  let musicTimer = null;
  let nextTime = 0;
  let step = 0;

  function scheduleMusic() {
    while (nextTime < ctx.currentTime + 0.4) {
      const chord = CHORDS[Math.floor(step / 8) % CHORDS.length];
      const i = step % 8;
      const delay = nextTime - ctx.currentTime;
      const octave = i >= 4 ? 2 : 1;

      tone({ freq: chord.notes[ARP[i]] * octave, dur: 0.3, type: "triangle", vol: 0.05, delay, bus: musicBus });
      if (i === 0 || i === 4) {
        tone({ freq: chord.bass, dur: 0.6, type: "sine", vol: 0.14, delay, bus: musicBus });
      }
      if (i === 0) {
        chord.notes.forEach((f) =>
          tone({ freq: f / 2, dur: EIGHTH * 8, type: "sine", vol: 0.035, delay, attack: 0.5, bus: musicBus }));
      }
      nextTime += EIGHTH;
      step += 1;
    }
  }

  function startMusic() {
    if (!ensure() || musicTimer) return;
    const now = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(now);
    musicBus.gain.setValueAtTime(musicBus.gain.value, now);
    musicBus.gain.linearRampToValueAtTime(0.22, now + 1.2);
    nextTime = now + 0.1;
    step = 0;
    musicTimer = setInterval(scheduleMusic, 100);
    scheduleMusic();
  }

  function stopMusic() {
    if (!ctx || !musicTimer) return;
    clearInterval(musicTimer);
    musicTimer = null;
    const now = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(now);
    musicBus.gain.setValueAtTime(musicBus.gain.value, now);
    musicBus.gain.linearRampToValueAtTime(0, now + 0.5);
  }

  // ---------- Header buttons ----------
  function render() {
    const sfxBtn = document.getElementById("btn-sfx");
    const musicBtn = document.getElementById("btn-music");
    if (sfxBtn) {
      sfxBtn.setAttribute("aria-pressed", String(prefs.sfx));
      sfxBtn.textContent = `Sound: ${prefs.sfx ? "on" : "off"}`;
    }
    if (musicBtn) {
      musicBtn.setAttribute("aria-pressed", String(prefs.music));
      musicBtn.textContent = `Music: ${prefs.music ? "on" : "off"}`;
    }
  }

  function setSfx(on) {
    prefs.sfx = on;
    savePrefs();
    render();
    if (on) play("tick");
  }

  function setMusic(on) {
    prefs.music = on;
    savePrefs();
    render();
    if (on) startMusic();
    else stopMusic();
  }

  function init() {
    render();
    const sfxBtn = document.getElementById("btn-sfx");
    const musicBtn = document.getElementById("btn-music");
    if (sfxBtn) sfxBtn.addEventListener("click", () => setSfx(!prefs.sfx));
    if (musicBtn) musicBtn.addEventListener("click", () => setMusic(!prefs.music));

    // Browsers block audio until the player interacts: start saved music on the first click or key press
    const unlock = () => {
      if (prefs.music) startMusic();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });

    // Pause audio when the tab is hidden
    document.addEventListener("visibilitychange", () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend();
      else ctx.resume();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  return { play, tone: playTone, setSfx, setMusic, get prefs() { return { ...prefs }; } };
})();
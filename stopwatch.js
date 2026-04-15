/* ================================================================
   STOPWATCH – stopwatch.js
   Features: precise timing · lap tracking · fastest/slowest
             highlight · keyboard shortcuts · Web Audio feedback
   ================================================================ */

(function () {
  "use strict";

  /* ──────────────────────────────────────────────────────────────
     1. DOM References
  ────────────────────────────────────────────────────────────── */
  const elHours   = document.getElementById("hours");
  const elMinutes = document.getElementById("minutes");
  const elSeconds = document.getElementById("seconds");
  const elMs      = document.getElementById("ms");

  const btnStart  = document.getElementById("btnStart");
  const btnPause  = document.getElementById("btnPause");
  const btnLap    = document.getElementById("btnLap");
  const btnReset  = document.getElementById("btnReset");

  const lapList   = document.getElementById("lapList");
  const lapHeader = document.getElementById("lapHeader");
  const lapEmpty  = document.getElementById("lapEmpty");
  const ringFill  = document.getElementById("ringFill");

  /* ──────────────────────────────────────────────────────────────
     2. State
  ────────────────────────────────────────────────────────────── */
  let startTime     = 0;   // performance.now() snapshot when timer started
  let elapsedOnPause= 0;   // accumulated ms when paused
  let rafId         = null; // requestAnimationFrame handle
  let isRunning     = false;
  let lapStartTime  = 0;   // elapsed time at the start of current lap (ms)
  let laps          = [];  // array of { split, total } in ms

  /* Ring circumference: 2π × r = 2π × 100 ≈ 628.3 */
  const RING_CIRC = 2 * Math.PI * 100;

  /* ──────────────────────────────────────────────────────────────
     3. Inject SVG gradient for the ring
  ────────────────────────────────────────────────────────────── */
  const svgEl = document.querySelector(".progress-ring");
  const defs  = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = `
    <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%"   stop-color="#7c6aff"/>
      <stop offset="100%" stop-color="#40e0c8"/>
    </linearGradient>
  `;
  svgEl.prepend(defs);
  /* Tell the ring stroke to use this gradient */
  ringFill.setAttribute("stroke", "url(#ringGrad)");
  ringFill.setAttribute("stroke-dasharray", RING_CIRC);
  ringFill.setAttribute("stroke-dashoffset", RING_CIRC);

  /* ──────────────────────────────────────────────────────────────
     4. Web Audio – tiny synth sounds on button clicks
     AudioContext is created lazily on first user interaction
     to comply with browser autoplay policies.
  ────────────────────────────────────────────────────────────── */
  let audioCtx = null;

  function getAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioCtx;
  }

  /**
   * Play a short click tone.
   * @param {number} freq  - Frequency in Hz
   * @param {"sine"|"square"|"triangle"} type - Oscillator type
   * @param {number} dur   - Duration in seconds
   * @param {number} vol   - Volume 0–1
   */
  function playTone(freq = 660, type = "sine", dur = 0.08, vol = 0.18) {
    try {
      const ctx  = getAudio();
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type      = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);

      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + dur);
    } catch (e) {
      /* Silently ignore if audio is not available */
    }
  }

  /* Distinct sounds per action */
  const sounds = {
    start : () => playTone(880, "sine",     0.10, 0.15),
    pause : () => playTone(440, "sine",     0.12, 0.13),
    lap   : () => playTone(660, "triangle", 0.09, 0.14),
    reset : () => playTone(220, "sine",     0.15, 0.12),
  };

  /* ──────────────────────────────────────────────────────────────
     5. Core Timer Logic (requestAnimationFrame for precision)
  ────────────────────────────────────────────────────────────── */

  /** Returns total elapsed milliseconds */
  function getElapsed() {
    if (!isRunning) return elapsedOnPause;
    return elapsedOnPause + (performance.now() - startTime);
  }

  /** Called every animation frame while running */
  function tick() {
    renderTime(getElapsed());
    rafId = requestAnimationFrame(tick);
  }

  /** Break ms into H/M/S/cs and push to DOM + ring */
  function renderTime(ms) {
    const totalCs  = Math.floor(ms / 10);   // centiseconds
    const cs       = totalCs % 100;
    const totalSec = Math.floor(ms / 1000);
    const sec      = totalSec % 60;
    const min      = Math.floor(totalSec / 60) % 60;
    const hrs      = Math.floor(totalSec / 3600);

    elHours.textContent   = pad(hrs);
    elMinutes.textContent = pad(min);
    elSeconds.textContent = pad(sec);
    elMs.textContent      = pad(cs);

    /* Ring: one full rotation per minute */
    const progress = (totalSec % 60) / 60;
    const offset   = RING_CIRC * (1 - progress);
    ringFill.style.strokeDashoffset = offset;
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  /* ──────────────────────────────────────────────────────────────
     6. Button Actions
  ────────────────────────────────────────────────────────────── */

  function doStart() {
    if (isRunning) return;
    isRunning  = true;
    startTime  = performance.now();

    rafId = requestAnimationFrame(tick);
    ringFill.classList.add("running");

    /* Enable: Pause, Lap, Reset · Disable: Start */
    btnStart.disabled = true;
    btnPause.disabled = false;
    btnLap.disabled   = false;
    btnReset.disabled = false;

    sounds.start();
  }

  function doPause() {
    if (!isRunning) return;
    isRunning       = false;
    elapsedOnPause += performance.now() - startTime;

    cancelAnimationFrame(rafId);
    rafId = null;
    ringFill.classList.remove("running");

    /* Enable: Start, Reset · Disable: Pause, Lap */
    btnStart.disabled = false;
    btnPause.disabled = true;
    btnLap.disabled   = true;
    btnReset.disabled = false;

    sounds.pause();
  }

  function doReset() {
    /* Stop if running */
    isRunning       = false;
    elapsedOnPause  = 0;
    lapStartTime    = 0;
    laps            = [];

    cancelAnimationFrame(rafId);
    rafId = null;

    renderTime(0);
    ringFill.classList.remove("running");
    ringFill.style.strokeDashoffset = RING_CIRC;

    /* Clear lap list */
    lapList.innerHTML = "";
    lapEmpty.style.display  = "";
    lapHeader.style.display = "none";

    /* Reset buttons */
    btnStart.disabled = false;
    btnPause.disabled = true;
    btnLap.disabled   = true;
    btnReset.disabled = true;

    sounds.reset();
  }

  function doLap() {
    if (!isRunning) return;

    const total = getElapsed();     // total elapsed (ms)
    const split = total - lapStartTime;  // time since last lap

    laps.push({ split, total });
    lapStartTime = total;

    renderLapList();
    sounds.lap();
  }

  /* ──────────────────────────────────────────────────────────────
     7. Lap List Rendering
  ────────────────────────────────────────────────────────────── */

  function msToDisplay(ms) {
    const totalCs  = Math.floor(ms / 10);
    const cs       = totalCs % 100;
    const totalSec = Math.floor(ms / 1000);
    const sec      = totalSec % 60;
    const min      = Math.floor(totalSec / 60) % 60;
    const hrs      = Math.floor(totalSec / 3600);

    if (hrs > 0) {
      return `${pad(hrs)}:${pad(min)}:${pad(sec)}.${pad(cs)}`;
    }
    return `${pad(min)}:${pad(sec)}.${pad(cs)}`;
  }

  function renderLapList() {
    if (laps.length === 0) return;

    lapEmpty.style.display  = "none";
    lapHeader.style.display = "grid";

    /* Find fastest (min split) and slowest (max split) indices */
    const splits = laps.map(l => l.split);
    const minSplit = Math.min(...splits);
    const maxSplit = Math.max(...splits);

    /* Rebuild entire list (simple; lap count stays small) */
    lapList.innerHTML = "";

    /* Newest lap first (iterate laps in reverse) */
    for (let i = laps.length - 1; i >= 0; i--) {
      const lap   = laps[i];
      const lapNo = i + 1;
      const isFastest = laps.length > 1 && lap.split === minSplit;
      const isSlowest = laps.length > 1 && lap.split === maxSplit;

      const li = document.createElement("li");
      li.className = "lap-item" +
        (isFastest ? " fastest" : "") +
        (isSlowest ? " slowest" : "");

      /* Lap number cell */
      const numEl = document.createElement("span");
      numEl.className = "lap-num";
      numEl.textContent = `#${lapNo}`;
      if (isFastest) numEl.innerHTML += `<span class="lap-badge badge-fast">Best</span>`;
      if (isSlowest) numEl.innerHTML += `<span class="lap-badge badge-slow">Slow</span>`;

      /* Split cell */
      const splitEl = document.createElement("span");
      splitEl.className = "lap-split";
      splitEl.textContent = msToDisplay(lap.split);

      /* Total cell */
      const totalEl = document.createElement("span");
      totalEl.className = "lap-total";
      totalEl.textContent = msToDisplay(lap.total);

      li.appendChild(numEl);
      li.appendChild(splitEl);
      li.appendChild(totalEl);

      lapList.appendChild(li);
    }

    /* Animate only the newest (first in reversed list) */
    const first = lapList.firstElementChild;
    if (first) {
      first.style.animationName = "none";
      /* Trigger reflow so animation restarts */
      void first.offsetWidth;
      first.style.animationName = "";
    }
  }

  /* ──────────────────────────────────────────────────────────────
     8. Event Listeners – Buttons
  ────────────────────────────────────────────────────────────── */
  btnStart.addEventListener("click", doStart);
  btnPause.addEventListener("click", doPause);
  btnLap.addEventListener("click",   doLap);
  btnReset.addEventListener("click", doReset);

  /* ──────────────────────────────────────────────────────────────
     9. Keyboard Shortcuts
     Space  → Start / Pause toggle
     L      → Lap
     R      → Reset
  ────────────────────────────────────────────────────────────── */
  document.addEventListener("keydown", function (e) {
    /* Ignore if user is typing in an input */
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

    switch (e.code) {
      case "Space":
        e.preventDefault();
        isRunning ? doPause() : doStart();
        break;
      case "KeyL":
        if (!btnLap.disabled) doLap();
        break;
      case "KeyR":
        if (!btnReset.disabled) doReset();
        break;
    }
  });

  /* ──────────────────────────────────────────────────────────────
     10. Initial State
  ────────────────────────────────────────────────────────────── */
  renderTime(0);
  btnPause.disabled = true;
  btnLap.disabled   = true;
  btnReset.disabled = true;

})();

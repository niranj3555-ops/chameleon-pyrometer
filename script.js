(() => {
  "use strict";

  const PALETTE = [
    { name: "MINT", hex: "#a7f3c7", rgb: "167, 243, 199" },
    { name: "CORAL", hex: "#ff8e78", rgb: "255, 142, 120" },
    { name: "LILAC", hex: "#c9a7ff", rgb: "201, 167, 255" },
  ];
  const LEVELS = {
    1: { name: "Sunlit Canopy", duration: 60, maxOrbs: 11, spawnInterval: 1.05 },
    2: { name: "Mossy Hollow", duration: 45, maxOrbs: 13, spawnInterval: .82 },
    3: { name: "Moonflower Wilds", duration: 30, maxOrbs: 15, spawnInterval: .62 },
  };
  const MOVE_KEYS = {
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
  };

  const canvas = document.querySelector("#game-canvas");
  const ctx = canvas.getContext("2d");
  const loadingScreen = document.querySelector("#loading-screen");
  const gameMessage = document.querySelector("#game-message");
  const scoreValue = document.querySelector("#score-value");
  const timeValue = document.querySelector("#time-value");
  const streakValue = document.querySelector("#streak-value");
  const pigmentDot = document.querySelector("#pigment-dot");
  const pigmentName = document.querySelector("#pigment-name");
  const soundToggle = document.querySelector("#sound-toggle");
  const menuScreen = document.querySelector("#main-menu");
  const gameApp = document.querySelector("#game-app");

  const state = {
    mode: "ready",
    width: 0,
    height: 0,
    lastFrame: 0,
    elapsed: 0,
    remaining: LEVELS[1].duration,
    level: 1,
    score: 0,
    streak: 0,
    pigment: 0,
    spawnClock: 0,
    player: { x: 0, y: 0, radius: 15, speed: 235, facing: 1 },
    orbs: [],
    particles: [],
    keys: new Set(),
    soundOn: false,
    audio: null,
  };

  let selectedLevel = 1;
  const random = (min, max) => Math.random() * (max - min) + min;

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    state.width = bounds.width;
    state.height = bounds.height;
    canvas.width = Math.round(bounds.width * pixelRatio);
    canvas.height = Math.round(bounds.height * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    if (!state.player.x || !state.player.y) {
      state.player.x = state.width / 2;
      state.player.y = state.height / 2;
    } else {
      state.player.x = Math.min(state.width - 22, Math.max(22, state.player.x));
      state.player.y = Math.min(state.height - 22, Math.max(22, state.player.y));
    }
    draw();
  }

  function setPigment(index) {
    state.pigment = (index + PALETTE.length) % PALETTE.length;
    const pigment = PALETTE[state.pigment];
    pigmentDot.style.backgroundColor = pigment.hex;
    pigmentDot.style.color = pigment.hex;
    pigmentName.textContent = pigment.name;
  }

  function resetRound() {
    const level = LEVELS[state.level];
    state.elapsed = 0;
    state.remaining = level.duration;
    state.score = 0;
    state.streak = 0;
    state.spawnClock = 0;
    state.orbs = [];
    state.particles = [];
    state.player.x = state.width / 2;
    state.player.y = state.height / 2;
    state.keys.clear();
    setPigment(0);
    updateHud();
    for (let i = 0; i < 7; i += 1) spawnOrb();
  }

  function showMenu(viewName) {
    state.mode = "ready";
    state.keys.clear();
    gameMessage.hidden = true;
    menuScreen.hidden = false;
    gameApp.hidden = true;
    document.querySelectorAll("[data-menu-view]").forEach((view) => {
      view.hidden = view.dataset.menuView !== viewName;
    });
  }

  function startRound(levelNumber) {
    state.level = LEVELS[levelNumber] ? levelNumber : 1;
    menuScreen.hidden = true;
    gameApp.hidden = false;
    resizeCanvas();
    resetRound();
    state.mode = "playing";
    loadingScreen.hidden = true;
    gameMessage.hidden = true;
    state.lastFrame = performance.now();
  }

  function endRound() {
    state.mode = "finished";
    document.querySelector("#message-eyebrow").textContent = `LEVEL ${String(state.level).padStart(2, "0")} COMPLETE`;
    document.querySelector("#message-title").textContent = state.score > 150 ? "Color genius." : "Lovely work.";
    document.querySelector("#message-copy").textContent = `You collected ${state.score} pigment${state.score === 1 ? "" : "s"} and found a ${state.streak > 2 ? "lovely" : "little"} streak.`;
    gameMessage.hidden = false;
  }

  function updateHud() {
    scoreValue.textContent = String(state.score).padStart(3, "0");
    timeValue.textContent = String(Math.ceil(state.remaining)).padStart(2, "0");
    streakValue.textContent = String(state.streak);
  }

  function spawnOrb() {
    const margin = 30;
    const colorIndex = Math.floor(Math.random() * PALETTE.length);
    let x = random(margin, Math.max(margin + 1, state.width - margin));
    let y = random(margin, Math.max(margin + 1, state.height - margin));
    const playerDistance = Math.hypot(x - state.player.x, y - state.player.y);
    if (playerDistance < 65) {
      x = x < state.width / 2 ? Math.min(state.width - margin, x + 90) : Math.max(margin, x - 90);
    }
    state.orbs.push({
      x,
      y,
      radius: random(7, 10),
      colorIndex,
      phase: random(0, Math.PI * 2),
      pulse: random(.75, 1.35),
    });
  }

  function createBurst(x, y, colorIndex, amount) {
    for (let i = 0; i < amount; i += 1) {
      const angle = random(0, Math.PI * 2);
      const speed = random(35, 115);
      state.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: random(.3, .65),
        maxLife: .65,
        radius: random(1.5, 3.2),
        colorIndex,
      });
    }
  }

  function collectOrb(orb, index) {
    const matched = orb.colorIndex === state.pigment;
    createBurst(orb.x, orb.y, orb.colorIndex, matched ? 12 : 5);
    if (matched) {
      state.streak += 1;
      state.score += 10 + Math.min(state.streak - 1, 10) * 2;
      playTone(620 + Math.min(state.streak, 8) * 35, .08);
    } else {
      state.streak = 0;
      state.score = Math.max(0, state.score - 5);
      playTone(180, .12);
    }
    state.orbs.splice(index, 1);
    updateHud();
  }

  function shiftPigment(nextIndex) {
    if (state.mode !== "playing") return;
    setPigment(nextIndex);
    createBurst(state.player.x, state.player.y, state.pigment, 7);
    playTone(360 + state.pigment * 100, .06);
  }

  function movePlayer(delta) {
    const horizontal = Number(state.keys.has("right")) - Number(state.keys.has("left"));
    const vertical = Number(state.keys.has("down")) - Number(state.keys.has("up"));
    const magnitude = Math.hypot(horizontal, vertical) || 1;
    const distance = state.player.speed * delta / magnitude;
    state.player.x += horizontal * distance;
    state.player.y += vertical * distance;
    if (horizontal !== 0) state.player.facing = horizontal > 0 ? 1 : -1;

    const pad = state.player.radius + 3;
    state.player.x = Math.max(pad, Math.min(state.width - pad, state.player.x));
    state.player.y = Math.max(pad, Math.min(state.height - pad, state.player.y));
  }

  function update(delta) {
    const level = LEVELS[state.level];
    state.elapsed += delta;
    state.remaining = Math.max(0, level.duration - state.elapsed);
    state.spawnClock += delta;
    if (state.spawnClock > level.spawnInterval && state.orbs.length < level.maxOrbs) {
      spawnOrb();
      state.spawnClock = 0;
    }

    movePlayer(delta);
    for (let i = state.orbs.length - 1; i >= 0; i -= 1) {
      const orb = state.orbs[i];
      if (Math.hypot(orb.x - state.player.x, orb.y - state.player.y) < orb.radius + state.player.radius) {
        collectOrb(orb, i);
      }
    }

    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const particle = state.particles[i];
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.vx *= .97;
      particle.vy *= .97;
      particle.life -= delta;
      if (particle.life <= 0) state.particles.splice(i, 1);
    }

    updateHud();
    if (state.remaining <= 0) endRound();
  }

  function drawBackground() {
    const { width, height } = state;
    ctx.fillStyle = "#111917";
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(width * .5, height * .48, 10, width * .5, height * .48, Math.max(width, height) * .68);
    glow.addColorStop(0, "rgba(54, 91, 67, .20)");
    glow.addColorStop(1, "rgba(17, 25, 23, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = "rgba(195, 220, 199, .035)";
    ctx.lineWidth = 1;
    const spacing = 42;
    for (let x = spacing; x < width; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = spacing; y < height; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.setLineDash([2, 8]);
    ctx.strokeStyle = "rgba(194, 221, 198, .09)";
    ctx.beginPath();
    ctx.ellipse(width / 2, height / 2, width * .35, height * .34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawOrb(orb, time) {
    const pigment = PALETTE[orb.colorIndex];
    const pulse = 1 + Math.sin(time * orb.pulse + orb.phase) * .13;
    const radius = orb.radius * pulse;
    const glow = ctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, radius * 3.5);
    glow.addColorStop(0, `rgba(${pigment.rgb}, .28)`);
    glow.addColorStop(1, `rgba(${pigment.rgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, radius * 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pigment.hex;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.beginPath();
    ctx.arc(orb.x - radius * .25, orb.y - radius * .3, radius * .23, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlayer(time) {
    const { x, y, radius, facing } = state.player;
    const pigment = PALETTE[state.pigment];
    const breath = Math.sin(time * 4) * 1.2;
    const pulse = 1 + Math.sin(time * 3) * .04;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.rotate(Math.sin(time * 2.2) * .04);
    ctx.scale(pulse, pulse);

    ctx.strokeStyle = pigment.hex;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-radius * .72, radius * .28);
    ctx.bezierCurveTo(-radius * 1.8, radius * .45, -radius * 1.65, -radius * .8, -radius * 2.1, -radius * .62);
    ctx.bezierCurveTo(-radius * 2.65, -radius * .38, -radius * 2.15, radius * .62, -radius * 1.5, radius * .37);
    ctx.stroke();

    const bodyGradient = ctx.createRadialGradient(-4, -7, 1, 0, 0, radius * 1.4);
    bodyGradient.addColorStop(0, "#f5fff5");
    bodyGradient.addColorStop(.28, pigment.hex);
    bodyGradient.addColorStop(1, `rgba(${pigment.rgb}, .72)`);
    ctx.fillStyle = bodyGradient;
    ctx.beginPath();
    ctx.ellipse(0, breath, radius * 1.03, radius * .77, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pigment.hex;
    ctx.beginPath();
    ctx.arc(radius * .63, -radius * .13 + breath, radius * .63, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(radius * .95, -radius * .18 + breath);
    ctx.quadraticCurveTo(radius * 1.73, -radius * .08 + breath, radius * 1.53, radius * .12 + breath);
    ctx.quadraticCurveTo(radius * 1.03, radius * .32 + breath, radius * .83, radius * .14 + breath);
    ctx.fill();

    ctx.fillStyle = "#17201b";
    ctx.beginPath();
    ctx.arc(radius * .81, -radius * .34 + breath, radius * .105, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.beginPath();
    ctx.arc(radius * .84, -radius * .37 + breath, radius * .035, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(${pigment.rgb}, .8)`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i += 1) {
      const legX = -radius * .46 + i * radius * .47;
      ctx.beginPath();
      ctx.moveTo(legX, radius * .49 + breath);
      ctx.lineTo(legX - 2, radius * .79 + breath);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const particle of state.particles) {
      const pigment = PALETTE[particle.colorIndex];
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = pigment.hex;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    if (!state.width || !state.height) return;
    const time = state.elapsed;
    drawBackground();
    for (const orb of state.orbs) drawOrb(orb, time);
    drawParticles();
    drawPlayer(time);
  }

  function frame(timestamp) {
    const delta = Math.min((timestamp - state.lastFrame) / 1000, .05);
    state.lastFrame = timestamp;
    if (state.mode === "playing") update(delta);
    draw();
    window.requestAnimationFrame(frame);
  }

  function playTone(frequency, duration) {
    if (!state.soundOn) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!state.audio) state.audio = new AudioContext();
    if (state.audio.state === "suspended") state.audio.resume();
    const oscillator = state.audio.createOscillator();
    const gain = state.audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.035, state.audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, state.audio.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(state.audio.destination);
    oscillator.start();
    oscillator.stop(state.audio.currentTime + duration);
  }

  function bindControls() {
    window.addEventListener("keydown", (event) => {
      const direction = MOVE_KEYS[event.code];
      if (direction) {
        event.preventDefault();
        state.keys.add(direction);
      }
      if (event.repeat) return;
      if (event.code === "Space") {
        event.preventDefault();
        shiftPigment(state.pigment + 1);
      } else if (event.code === "Digit1") {
        shiftPigment(0);
      } else if (event.code === "Digit2") {
        shiftPigment(1);
      } else if (event.code === "Digit3") {
        shiftPigment(2);
      } else if (event.code === "Enter" && state.mode !== "playing") {
        startRound(1);
      } else if (event.code === "Escape" && !menuScreen.hidden) {
        showMenu("home");
      }
    });

    window.addEventListener("keyup", (event) => {
      const direction = MOVE_KEYS[event.code];
      if (direction) state.keys.delete(direction);
    });
    window.addEventListener("blur", () => state.keys.clear());
    window.addEventListener("resize", resizeCanvas);

    document.querySelectorAll("[data-direction]").forEach((button) => {
      const direction = button.dataset.direction;
      const release = () => state.keys.delete(direction);
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        state.keys.add(direction);
      });
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
    });

    document.querySelector("#start-button").addEventListener("click", () => startRound(state.level));
    document.querySelector("#replay-button").addEventListener("click", () => startRound(state.level));
    document.querySelector("#touch-shift").addEventListener("click", () => shiftPigment(state.pigment + 1));
    const setSound = (enabled) => {
      state.soundOn = enabled;
      soundToggle.setAttribute("aria-pressed", String(enabled));
      soundToggle.querySelector(".sound-label").textContent = enabled ? "SOUND ON" : "SOUND OFF";
      const menuSoundToggle = document.querySelector("#menu-sound-toggle");
      menuSoundToggle.setAttribute("aria-pressed", String(enabled));
      menuSoundToggle.classList.toggle("is-on", enabled);
      menuSoundToggle.querySelector("b").textContent = enabled ? "ON" : "OFF";
      if (enabled) playTone(520, .08);
    };

    soundToggle.addEventListener("click", () => setSound(!state.soundOn));
    document.querySelector("#menu-sound-toggle").addEventListener("click", () => setSound(!state.soundOn));

    document.querySelector("#motion-toggle").addEventListener("click", (event) => {
      const toggle = event.currentTarget;
      const enabled = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", String(enabled));
      toggle.classList.toggle("is-on", enabled);
      toggle.querySelector("b").textContent = enabled ? "ON" : "OFF";
      document.body.classList.toggle("no-jungle-motion", !enabled);
    });

    document.querySelectorAll("[data-menu-target]").forEach((button) => {
      button.addEventListener("click", () => showMenu(button.dataset.menuTarget));
    });
    document.querySelectorAll("[data-action='start']").forEach((button) => {
      button.addEventListener("click", () => startRound(1));
    });
    document.querySelector("[data-action='launch-selected']").addEventListener("click", () => startRound(selectedLevel));
    document.querySelectorAll("[data-level]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.level) === selectedLevel));
      button.addEventListener("click", () => {
        selectedLevel = Number(button.dataset.level);
        document.querySelectorAll("[data-level]").forEach((levelButton) => {
          const isSelected = levelButton === button;
          levelButton.classList.toggle("selected", isSelected);
          levelButton.setAttribute("aria-pressed", String(isSelected));
        });
      });
    });
    document.querySelector("#menu-return").addEventListener("click", () => showMenu("home"));
    document.querySelector("#game-menu-back").addEventListener("click", () => showMenu("home"));
    document.querySelectorAll(".wordmark").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        showMenu("home");
      });
    });
  }

  bindControls();
  resizeCanvas();
  window.requestAnimationFrame(frame);
})();

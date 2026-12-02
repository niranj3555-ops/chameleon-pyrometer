(() => {
  "use strict";

  const PALETTE = [
    { name: "RED", hex: "#ff647c", rgb: "255, 100, 124" },
    { name: "BLUE", hex: "#66b8ff", rgb: "102, 184, 255" },
    { name: "GREEN", hex: "#7dff9f", rgb: "125, 255, 159" },
  ];
  const LEVELS = {
    1: { name: "Sunlit Canopy", duration: 60, maxOrbs: 11, spawnInterval: 1.05, networkCount: 1, predatorCount: 1, predatorSpeed: 30, aggression: .45, checkpointCount: 1, beamSpeed: .32 },
    2: { name: "Mossy Hollow", duration: 45, maxOrbs: 13, spawnInterval: .82, networkCount: 2, predatorCount: 2, predatorSpeed: 58, aggression: .72, checkpointCount: 2, beamSpeed: .65 },
    3: { name: "The Predator's Inferno", duration: 30, maxOrbs: 15, spawnInterval: .62, networkCount: 3, predatorCount: 3, predatorSpeed: 82, aggression: 1, checkpointCount: 3, beamSpeed: 1.25 },
  };
  const MOVE_KEYS = {
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
  };
  const JUMP_KEYS = new Set(["ArrowUp", "Space"]);
  const GRAVITY = 1400;
  const ATTUNE_RANGE = 52;
  const KILN_RANGE = 70;
  const SAFE_TEMPERATURE = { min: 45, max: 68 };
  const UNLOCK_STORAGE_KEY = "pigment-shift-pyrometer-unlocked-level";
  const SETTINGS_STORAGE_KEY = "pigment-shift-pyrometer-settings";
  const SCORES_STORAGE_KEY = "pigment-shift-pyrometer-scores";

  function readUnlockedLevel() {
    try {
      const savedLevel = Number(window.localStorage.getItem(UNLOCK_STORAGE_KEY));
      return Number.isInteger(savedLevel) ? Math.max(1, Math.min(3, savedLevel)) : 1;
    } catch (error) {
      console.warn("Level unlock progress could not be loaded from local storage.", error);
      return 1;
    }
  }

  function readSettings() {
    try {
      const saved = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!saved) return { soundOn: false, animationsOn: true };
      const settings = JSON.parse(saved);
      return {
        soundOn: settings.soundOn === true,
        animationsOn: settings.animationsOn !== false,
      };
    } catch (error) {
      console.warn("Game settings could not be loaded from local storage.", error);
      return { soundOn: false, animationsOn: true };
    }
  }

  function readBestScores() {
    try {
      const saved = window.localStorage.getItem(SCORES_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : {};
      const scores = {};
      for (let level = 1; level <= 3; level += 1) {
        const score = Number(parsed[level]);
        scores[level] = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
      }
      return scores;
    } catch (error) {
      console.warn("Best scores could not be loaded from local storage.", error);
      return { 1: 0, 2: 0, 3: 0 };
    }
  }

  const savedSettings = readSettings();
  const savedBestScores = readBestScores();

  const canvas = document.querySelector("#game-canvas");
  const ctx = canvas.getContext("2d");
  const loadingScreen = document.querySelector("#loading-screen");
  const gameMessage = document.querySelector("#game-message");
  const scoreValue = document.querySelector("#score-value");
  const bestScoreValue = document.querySelector("#best-score-value");
  const timeValue = document.querySelector("#time-value");
  const streakValue = document.querySelector("#streak-value");
  const pigmentDot = document.querySelector("#pigment-dot");
  const pigmentName = document.querySelector("#pigment-name");
  const networkCount = document.querySelector("#network-count");
  const kilnHud = document.querySelector("#kiln-hud");
  const healthValue = document.querySelector("#health-value");
  const playerHealthFill = document.querySelector("#player-health-fill");
  const playerHealthTrack = document.querySelector(".player-health-track");
  const objectiveReadout = document.querySelector("#objective-readout");
  const bossHud = document.querySelector("#boss-hud");
  const bossHealthFill = document.querySelector("#boss-health-fill");
  const bossHealthTrack = document.querySelector(".boss-health-track");
  const bossWeakness = document.querySelector("#boss-weakness");
  const canvasWrap = document.querySelector(".canvas-wrap");
  const touchAttack = document.querySelector("#touch-attack");
  const pauseScreen = document.querySelector("#pause-screen");
  const pauseToggle = document.querySelector("#pause-toggle");
  const predatorWarning = document.querySelector("#predator-warning");
  const interactionPrompt = document.querySelector("#interaction-prompt");
  const gameFeedback = document.querySelector("#game-feedback");
  const soundToggle = document.querySelector("#sound-toggle");
  const menuScreen = document.querySelector("#main-menu");
  const gameApp = document.querySelector("#game-app");

  const state = {
    mode: "ready",
    width: 0,
    height: 0,
    lastFrame: 0,
    elapsed: 0,
    visualTime: 0,
    remaining: LEVELS[1].duration,
    level: 1,
    highestUnlockedLevel: readUnlockedLevel(),
    score: 0,
    bestScores: savedBestScores,
    streak: 0,
    health: 100,
    lastCheckpoint: 0,
    pigment: 0,
    spawnClock: 0,
    player: {
      x: 0, y: 0, radius: 15, halfWidth: 13, halfHeight: 14,
      speed: 235, vx: 0, vy: 0, facing: 1, grounded: true,
      animationState: "idle", animationTime: 0, jumpQueued: false,
      onBeam: false, standingPlatform: null, invulnerableUntil: 0, damageFlash: 0, fell: false,
    },
    orbs: [],
    particles: [],
    bolts: [],
    attackCooldown: 0,
    scene: null,
    keys: new Set(),
    soundOn: savedSettings.soundOn,
    animationsOn: savedSettings.animationsOn,
    audio: null,
    musicVoices: [],
    musicTimer: 0,
    musicIndex: 0,
  };

  let selectedLevel = 1;
  let feedbackTimer = 0;
  const random = (min, max) => Math.random() * (max - min) + min;

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) {
      state.scene = null;
      return;
    }
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    state.width = bounds.width;
    state.height = bounds.height;
    canvas.width = Math.round(bounds.width * pixelRatio);
    canvas.height = Math.round(bounds.height * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const previousScene = state.scene;
    state.scene = createScene();
    if (previousScene) {
      state.scene.vines.forEach((vine, index) => {
        vine.activated = Boolean(previousScene.vines[index] && previousScene.vines[index].activated);
        vine.activatedAt = previousScene.vines[index] ? previousScene.vines[index].activatedAt : 0;
      });
      state.scene.networks.forEach((network, index) => {
        network.activated = Boolean(previousScene.networks[index] && previousScene.networks[index].activated);
        network.activatedAt = previousScene.networks[index] ? previousScene.networks[index].activatedAt : 0;
      });
      if (previousScene.level === state.level) {
        state.scene.kilns.forEach((kiln, index) => {
          const previousKiln = previousScene.kilns[index];
          if (!previousKiln) return;
          kiln.temperature = previousKiln.temperature;
          kiln.health = previousKiln.health;
          kiln.status = previousKiln.status;
          kiln.damageClock = previousKiln.damageClock;
          kiln.damageFlash = previousKiln.damageFlash;
        });
        state.scene.checkpoints.forEach((checkpoint, index) => {
          checkpoint.active = Boolean(previousScene.checkpoints[index] && previousScene.checkpoints[index].active);
        });
        state.scene.predators.forEach((predator, index) => {
          const previousPredator = previousScene.predators[index];
          if (!previousPredator) return;
          predator.x = previousPredator.x;
          predator.direction = previousPredator.direction;
          predator.attackCooldown = previousPredator.attackCooldown;
          predator.attackTime = previousPredator.attackTime;
        });
        state.scene.beam.angle = previousScene.beam.angle;
        state.scene.beam.angularVelocity = previousScene.beam.angularVelocity;
        state.scene.beam.crystals.forEach((crystal, index) => {
          const previousCrystal = previousScene.beam.crystals[index];
          if (!previousCrystal) return;
          Object.assign(crystal, previousCrystal);
        });
        if (state.scene.boss && previousScene.boss) Object.assign(state.scene.boss, previousScene.boss);
      }
    }

    if (!state.player.x || !state.player.y) {
      state.player.x = state.width / 2;
      state.player.y = state.height / 2;
    } else {
      const edgePadding = state.player.radius * 2.7;
      state.player.x = Math.min(state.width - edgePadding, Math.max(edgePadding, state.player.x));
      state.player.y = Math.min(state.height - state.player.halfHeight, Math.max(state.player.halfHeight, state.player.y));
    }
    if (state.mode === "playing") buildKilnHud();
    draw(state.visualTime);
  }

  function setPigment(index) {
    state.pigment = (index + PALETTE.length) % PALETTE.length;
    const pigment = PALETTE[state.pigment];
    pigmentDot.style.backgroundColor = pigment.hex;
    pigmentDot.style.color = pigment.hex;
    pigmentName.textContent = pigment.name;
    pigmentName.style.color = pigment.hex;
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
    state.bolts = [];
    state.attackCooldown = 0;
    state.player.x = state.width * .06;
    state.player.y = groundSurface() - state.player.halfHeight;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.grounded = true;
    state.player.animationState = "idle";
    state.player.animationTime = 0;
    state.player.jumpQueued = false;
    state.player.onBeam = false;
    state.player.standingPlatform = null;
    state.player.invulnerableUntil = 0;
    state.player.damageFlash = 0;
    state.player.fell = false;
    state.health = 100;
    state.lastCheckpoint = 0;
    if (state.scene) {
      state.scene.vines.forEach((vine) => {
        vine.activated = false;
        vine.activatedAt = 0;
      });
      state.scene.networks.forEach((network) => {
        network.activated = false;
        network.activatedAt = 0;
      });
      state.scene.kilns.forEach((kiln) => {
        kiln.temperature = kiln.initialTemperature;
        kiln.health = 100;
        kiln.status = "safe";
        kiln.damageClock = 0;
        kiln.damageFlash = 0;
      });
      state.scene.checkpoints.forEach((checkpoint) => { checkpoint.active = false; });
      state.scene.predators.forEach((predator) => {
        predator.x = predator.patrolOrigin;
        predator.direction = predator.initialDirection;
        predator.attackCooldown = .8;
        predator.attackTime = 0;
      });
      state.scene.platforms.forEach((platform) => {
        platform.x = platform.originX;
        platform.deltaX = 0;
      });
      state.scene.beam.angle = 0;
      state.scene.beam.angularVelocity = 0;
      state.scene.beam.crystals.forEach((crystal) => {
        crystal.offset = crystal.initialOffset;
        crystal.velocity = 0;
        crystal.lost = false;
        crystal.fallingVY = 0;
      });
      if (state.scene.boss) {
        Object.assign(state.scene.boss, {
          x: state.scene.boss.baseX,
          y: state.scene.boss.baseY,
          targetX: state.scene.boss.baseX,
          targetY: state.scene.boss.baseY,
          startX: state.scene.boss.baseX,
          startY: state.scene.boss.baseY,
          health: 100,
          weakness: 0,
          mode: "stalk",
          timer: 2.8,
          cooldown: 0,
          hitFlash: 0,
          collisionHit: false,
          defeated: false,
          victoryTime: 0,
          disruptionCount: 0,
        });
      }
    }
    interactionPrompt.hidden = true;
    gameFeedback.hidden = true;
    predatorWarning.hidden = true;
    window.clearTimeout(feedbackTimer);
    state.keys.clear();
    setPigment(0);
    buildKilnHud();
    updateHud();
    bossHud.hidden = !state.scene || !state.scene.boss;
    touchAttack.hidden = !state.scene || !state.scene.boss;
    canvasWrap.dataset.boss = state.scene && state.scene.boss ? "active" : "";
    for (let i = 0; i < 7; i += 1) spawnOrb();
  }

  function showMenu(viewName) {
    state.mode = "ready";
    state.keys.clear();
    gameMessage.hidden = true;
    pauseScreen.hidden = true;
    pauseToggle.textContent = "PAUSE";
    pauseToggle.setAttribute("aria-label", "Pause game");
    predatorWarning.hidden = true;
    interactionPrompt.hidden = true;
    gameFeedback.hidden = true;
    window.clearTimeout(feedbackTimer);
    menuScreen.hidden = false;
    gameApp.hidden = true;
    document.querySelectorAll("[data-menu-view]").forEach((view) => {
      view.hidden = view.dataset.menuView !== viewName;
    });
  }

  function startRound(levelNumber) {
    const level = LEVELS[levelNumber] ? levelNumber : 1;
    if (level > state.highestUnlockedLevel) return;
    state.level = level;
    selectedLevel = level;
    updateLevelCards();
    menuScreen.hidden = true;
    gameApp.hidden = false;
    resizeCanvas();
    resetRound();
    state.mode = "playing";
    loadingScreen.hidden = true;
    pauseScreen.hidden = true;
    gameMessage.hidden = true;
    pauseToggle.textContent = "PAUSE";
    pauseToggle.setAttribute("aria-label", "Pause game");
    state.lastFrame = performance.now();
    if (state.soundOn) startMusic();
    const tutorial = state.scene.boss
      ? "FINAL TRIAL: ATTUNE ALL NETWORKS, TUNE THREE KILNS, MATCH THE BOSS WEAKNESS AND FIRE WITH J, THEN REACH THE EXIT."
      : `FIELD GUIDE: ATTUNE THE ${PALETTE[state.scene.networks[0].hue].name} NETWORK, TUNE THE KILN, BALANCE THE BEAM, EVADE GLOWING EYES, THEN REACH THE EXIT.`;
    showFeedback(tutorial, "info", 5600);
  }

  function pauseGame() {
    if (state.mode !== "playing") return;
    state.mode = "paused";
    state.keys.clear();
    state.player.jumpQueued = false;
    predatorWarning.hidden = true;
    stopMusic();
    pauseScreen.hidden = false;
    pauseToggle.textContent = "RESUME";
    pauseToggle.setAttribute("aria-label", "Resume game");
  }

  function resumeGame() {
    if (state.mode !== "paused") return;
    state.mode = "playing";
    state.lastFrame = performance.now();
    pauseScreen.hidden = true;
    if (state.soundOn) startMusic();
    pauseToggle.textContent = "PAUSE";
    pauseToggle.setAttribute("aria-label", "Pause game");
  }

  function endRound(success, reason) {
    state.mode = "finished";
    interactionPrompt.hidden = true;
    predatorWarning.hidden = true;
    pauseScreen.hidden = true;
    pauseToggle.textContent = "PAUSE";
    pauseToggle.setAttribute("aria-label", "Pause game");
    if (state.score > state.bestScores[state.level]) {
      state.bestScores[state.level] = state.score;
      saveBestScores();
      bestScoreValue.textContent = String(state.bestScores[state.level]).padStart(3, "0");
    }
    const nextLevelButton = document.querySelector("#next-level-button");
    const replayButton = document.querySelector("#replay-button");
    nextLevelButton.hidden = true;
    replayButton.hidden = false;
    if (success && state.level < 3) {
      state.highestUnlockedLevel = Math.max(state.highestUnlockedLevel, state.level + 1);
      try {
        window.localStorage.setItem(UNLOCK_STORAGE_KEY, String(state.highestUnlockedLevel));
      } catch (error) {
        console.warn("Level completion was saved for this session, but not to local storage.", error);
      }
      updateLevelCards();
      nextLevelButton.hidden = false;
      replayButton.querySelector("span").textContent = "Play again";
    } else {
      replayButton.querySelector("span").textContent = "Run it again";
    }
    document.querySelector("#message-eyebrow").textContent = success
      ? `LEVEL ${String(state.level).padStart(2, "0")} COMPLETE`
      : "PYROMETER WARNING / RUN ENDED";
    document.querySelector("#message-title").textContent = success
      ? state.score > 150 ? "Color genius." : "Lovely work."
      : "The glow went out.";
    document.querySelector("#message-copy").textContent = `${reason} You collected ${state.score} pigment${state.score === 1 ? "" : "s"}.`;
    gameMessage.hidden = false;
  }

  function canExitLevel() {
    if (!state.scene) return false;
    return state.scene.networks.every((network) => network.activated)
      && state.scene.kilns.every((kiln) => kiln.health > 0 && kiln.status === "safe")
      && state.scene.beam.crystals.every((crystal) => !crystal.lost)
      && (!state.scene.boss || state.scene.boss.defeated);
  }

  function damagePlayer(amount, reason) {
    if (state.elapsed < state.player.invulnerableUntil || state.mode !== "playing") return;
    state.health = Math.max(0, state.health - amount);
    state.player.invulnerableUntil = state.elapsed + .9;
    state.player.damageFlash = .35;
    showFeedback(`${reason} · HEALTH ${Math.round(state.health)}%`, "warning", 1450);
    updateHud();
    if (state.health <= 0) endRound(false, "Your explorer ran out of health.");
  }

  function respawnPlayer() {
    const checkpoint = state.scene.checkpoints[state.lastCheckpoint - 1];
    state.player.x = checkpoint ? checkpoint.x * state.width : state.width * .06;
    state.player.y = groundSurface() - state.player.halfHeight;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.grounded = true;
    state.player.onBeam = false;
    state.player.standingPlatform = null;
    state.player.fell = false;
    state.player.invulnerableUntil = state.elapsed + 1.2;
  }

  function updateHud() {
    scoreValue.textContent = String(state.score).padStart(3, "0");
    bestScoreValue.textContent = String(state.bestScores[state.level]).padStart(3, "0");
    timeValue.textContent = String(Math.ceil(state.remaining)).padStart(2, "0");
    streakValue.textContent = String(state.streak);
    const activeNetworks = state.scene ? state.scene.networks.filter((network) => network.activated).length : 0;
    const totalNetworks = state.scene ? state.scene.networks.length : LEVELS[state.level].networkCount;
    networkCount.textContent = `${activeNetworks}/${totalNetworks}`;
    healthValue.textContent = String(Math.round(state.health));
    playerHealthFill.style.width = `${Math.max(0, state.health)}%`;
    playerHealthTrack.setAttribute("aria-valuenow", String(Math.round(state.health)));
    playerHealthTrack.dataset.status = state.health < 30 ? "critical" : state.health < 60 ? "hurt" : "healthy";
    if (state.scene) {
      const activeCheckpoints = state.scene.checkpoints.filter((checkpoint) => checkpoint.active).length;
      const balancedCrystals = state.scene.beam.crystals.filter((crystal) => !crystal.lost).length;
      const bossStatus = state.scene.boss ? ` · BOSS ${state.scene.boss.defeated ? "DOWN" : "UP"}` : "";
      objectiveReadout.textContent = `BAL ${balancedCrystals}/3 · CP ${activeCheckpoints}/${state.scene.checkpoints.length}${bossStatus} · EXIT ${canExitLevel() ? "OPEN" : "SEALED"}`;
    }
    if (state.scene && state.scene.boss) {
      const boss = state.scene.boss;
      bossHealthFill.style.width = `${Math.max(0, boss.health)}%`;
      bossHealthTrack.setAttribute("aria-valuenow", String(Math.round(boss.health)));
      bossWeakness.textContent = boss.defeated ? "DEFEATED" : PALETTE[boss.weakness].name;
      bossWeakness.style.color = boss.defeated ? "#7dff9f" : PALETTE[boss.weakness].hex;
    }
    updateKilnHud();
  }

  function buildKilnHud() {
    kilnHud.replaceChildren();
    if (!state.scene) return;

    state.scene.kilns.forEach((kiln, index) => {
      const card = document.createElement("div");
      card.className = "kiln-card";
      card.dataset.status = "safe";
      card.setAttribute("role", "group");

      const heading = document.createElement("div");
      heading.className = "kiln-card-heading";
      const name = document.createElement("span");
      name.textContent = `KILN ${index + 1} · ${PALETTE[kiln.hue].name}`;
      const temperature = document.createElement("b");
      temperature.className = "kiln-temperature";
      temperature.id = `kiln-temperature-${index}`;
      heading.append(name, temperature);

      const temperatureTrack = document.createElement("div");
      temperatureTrack.className = "kiln-meter temperature-track";
      const temperatureFill = document.createElement("span");
      temperatureFill.className = "kiln-meter-fill";
      temperatureFill.id = `kiln-temperature-fill-${index}`;
      temperatureTrack.append(temperatureFill);

      const healthRow = document.createElement("div");
      healthRow.className = "core-health-row";
      const healthLabel = document.createElement("span");
      healthLabel.textContent = "CORE";
      const condition = document.createElement("b");
      condition.className = "kiln-condition";
      condition.id = `kiln-condition-${index}`;
      healthRow.append(healthLabel, condition);

      const healthTrack = document.createElement("div");
      healthTrack.className = "kiln-meter health-track";
      const healthFill = document.createElement("span");
      healthFill.className = "kiln-meter-fill";
      healthFill.id = `kiln-health-fill-${index}`;
      healthTrack.append(healthFill);

      card.append(heading, temperatureTrack, healthRow, healthTrack);
      kilnHud.append(card);
    });
    updateKilnHud();
  }

  function updateKilnHud() {
    if (!state.scene) return;
    state.scene.kilns.forEach((kiln, index) => {
      const card = kilnHud.children[index];
      if (!card) return;

      const temperature = Math.round(kiln.temperature);
      const health = Math.round(kiln.health);
      card.dataset.status = kiln.status;
      card.setAttribute("aria-label", `Kiln ${index + 1}, ${temperature} degrees Celsius, ${kiln.status}, core health ${health} percent`);
      card.querySelector(".kiln-temperature").textContent = `${temperature}°C`;
      card.querySelector(".kiln-condition").textContent = kiln.status.toUpperCase();
      card.querySelector(".temperature-track .kiln-meter-fill").style.width = `${Math.max(0, Math.min(100, kiln.temperature))}%`;
      card.querySelector(".health-track .kiln-meter-fill").style.width = `${health}%`;
    });
  }

  function showFeedback(message, kind, duration) {
    gameFeedback.textContent = message;
    gameFeedback.dataset.kind = kind;
    gameFeedback.hidden = false;
    window.clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => {
      gameFeedback.hidden = true;
    }, duration || (kind === "warning" ? 1500 : 1850));
  }

  function updateLevelCards() {
    document.querySelectorAll("[data-level]").forEach((button) => {
      const level = Number(button.dataset.level);
      const unlocked = level <= state.highestUnlockedLevel;
      button.disabled = !unlocked;
      button.setAttribute("aria-label", `${LEVELS[level].name}, ${unlocked ? "unlocked" : "locked"}`);
      button.querySelector(".level-play").textContent = unlocked ? "PLAY ↗" : "LOCKED";
      button.classList.toggle("selected", level === selectedLevel);
      button.setAttribute("aria-pressed", String(level === selectedLevel));
    });
    document.querySelector("[data-action='launch-selected']").disabled = selectedLevel > state.highestUnlockedLevel;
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

  function firePigmentBolt() {
    const boss = state.scene && state.scene.boss;
    if (state.mode !== "playing" || !boss || boss.defeated || state.attackCooldown > 0) return;
    const targetX = boss.x * state.width;
    const targetY = boss.y * state.height;
    const dx = targetX - state.player.x;
    const dy = targetY - state.player.y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const speed = 520;
    state.bolts.push({
      x: state.player.x,
      y: state.player.y,
      vx: dx / distance * speed,
      vy: dy / distance * speed,
      hue: state.pigment,
      life: 2.2,
    });
    state.attackCooldown = .42;
    playTone(520 + state.pigment * 90, .07);
  }

  function groundSurface() {
    return state.height - 13;
  }

  function platformBounds(platform) {
    const height = Math.max(9, platform.width * .17);
    return {
      left: platform.x * state.width,
      right: platform.x * state.width + platform.width,
      top: platform.y * state.height - height * .55,
      height,
    };
  }

  function beamMetrics() {
    const beam = state.scene.beam;
    return {
      centerX: beam.x * state.width,
      centerY: beam.y * state.height,
      halfLength: beam.halfLength * state.width,
      angle: beam.angle,
    };
  }

  function beamSurfaceY(x) {
    const metrics = beamMetrics();
    return metrics.centerY + (x - metrics.centerX) * Math.tan(metrics.angle) - 5;
  }

  function beamContainsX(x) {
    const metrics = beamMetrics();
    const reach = Math.cos(metrics.angle) * metrics.halfLength;
    return x >= metrics.centerX - reach && x <= metrics.centerX + reach;
  }

  function isOverPit(x) {
    return state.scene && x >= state.scene.pit.left * state.width && x <= state.scene.pit.right * state.width;
  }

  function nearestKiln() {
    if (!state.scene || !state.scene.kilns.length) return null;
    let nearest = null;
    state.scene.kilns.forEach((kiln, index) => {
      const x = kiln.x * state.width;
      const y = kiln.y * state.height - kiln.scale * 14;
      const distance = Math.hypot(state.player.x - x, state.player.y - y);
      if (!nearest || distance < nearest.distance) nearest = { kiln, index, distance, x, y };
    });
    return nearest;
  }

  function updateKilns(delta) {
    const nearby = nearestKiln();
    for (let index = 0; index < state.scene.kilns.length; index += 1) {
      const kiln = state.scene.kilns[index];
      const isNearby = nearby && nearby.index === index && nearby.distance <= KILN_RANGE;
      const wasStatus = kiln.status;
      const drift = .55 + state.level * .28 + kiln.networkIndex * .12;
      const heat = isNearby && state.keys.has("heat") ? 25 : 0;
      const cooling = isNearby && state.keys.has("cool") ? 28 : 0;
      kiln.temperature = Math.max(-5, Math.min(105, kiln.temperature + (drift + heat - cooling) * delta));

      if (kiln.temperature < SAFE_TEMPERATURE.min) kiln.status = "cold";
      else if (kiln.temperature > SAFE_TEMPERATURE.max) kiln.status = "overheated";
      else kiln.status = "safe";

      if (kiln.status === "safe") {
        kiln.health = Math.min(100, kiln.health + 1.5 * delta);
        kiln.damageClock = 0;
      } else {
        const excess = kiln.status === "cold"
          ? SAFE_TEMPERATURE.min - kiln.temperature
          : kiln.temperature - SAFE_TEMPERATURE.max;
        kiln.health = Math.max(0, kiln.health - (3 + excess * .12) * delta);
        kiln.damageFlash = .3;
        kiln.damageClock += delta;
        if (kiln.damageClock >= .55) {
          kiln.damageClock = 0;
          createBurst(kiln.x * state.width, kiln.y * state.height - 42 * kiln.scale, kiln.hue, 4);
        }
      }

      kiln.damageFlash = Math.max(0, kiln.damageFlash - delta);
      if (kiln.status !== wasStatus) {
        const message = kiln.status === "safe"
          ? `KILN ${index + 1} STABLE`
          : `KILN ${index + 1} ${kiln.status.toUpperCase()} • HOLD ${kiln.status === "cold" ? "W" : "S"}`;
        showFeedback(message, kiln.status === "safe" ? "success" : "warning");
      }
      if (kiln.health <= 0 || kiln.temperature <= 0 || kiln.temperature >= 100) {
        return `KILN ${index + 1} ${kiln.status.toUpperCase()} • CRYSTAL CORE FAILED`;
      }
    }
    return null;
  }

  function movePlayer(delta) {
    const player = state.player;
    const wasOnBeam = player.onBeam;
    const previousStandingPlatform = player.standingPlatform;
    if (previousStandingPlatform && player.grounded) {
      player.x += previousStandingPlatform.deltaX * state.width;
    }
    player.onBeam = false;
    player.standingPlatform = null;
    const horizontal = Number(state.keys.has("right")) - Number(state.keys.has("left"));
    const targetSpeed = horizontal * player.speed;
    const response = 1 - Math.exp(-delta * (horizontal ? 13 : 18));
    player.vx += (targetSpeed - player.vx) * response;
    if (Math.abs(player.vx) < 1) player.vx = 0;
    if (horizontal) player.facing = horizontal > 0 ? 1 : -1;

    player.x += player.vx * delta;
    const edgePadding = player.radius * 2.7;
    if (player.x < edgePadding) {
      player.x = edgePadding;
      player.vx = Math.max(0, player.vx);
    } else if (player.x > state.width - edgePadding) {
      player.x = state.width - edgePadding;
      player.vx = Math.min(0, player.vx);
    }

    if (player.jumpQueued && player.grounded) {
      const jumpHeight = Math.max(95, state.height * .34);
      player.vy = -Math.sqrt(2 * GRAVITY * jumpHeight);
      player.grounded = false;
      createBurst(player.x, player.y + player.halfHeight, state.pigment, 5);
      playTone(440, .07);
    }
    player.jumpQueued = false;

    const previousBottom = player.y + player.halfHeight;
    player.vy = Math.min(720, player.vy + GRAVITY * delta);
    const nextY = player.y + player.vy * delta;
    const nextBottom = nextY + player.halfHeight;
    let landingTop = Infinity;
    let landingOnBeam = false;
    let landingPlatform = null;

    if (player.vy >= 0 && state.scene) {
      for (const platform of state.scene.platforms) {
        const bounds = platformBounds(platform);
        const overlaps = player.x + player.halfWidth > bounds.left
          && player.x - player.halfWidth < bounds.right;
        const ridingPlatform = platform === previousStandingPlatform;
        const crossedPlatform = previousBottom <= bounds.top + 1 && nextBottom >= bounds.top;
        if (overlaps && (ridingPlatform || crossedPlatform) && bounds.top < landingTop) {
          landingTop = bounds.top;
          landingPlatform = platform;
        }
      }
      if (beamContainsX(player.x)) {
        const beamTop = beamSurfaceY(player.x);
        const wasRidingBeam = wasOnBeam && !player.jumpQueued;
        if (wasRidingBeam || (previousBottom <= beamTop + 1 && nextBottom >= beamTop)) {
          if (beamTop < landingTop) {
            landingTop = beamTop;
            landingOnBeam = true;
            landingPlatform = null;
          }
        }
      }
    }

    player.y = nextY;
    player.grounded = false;
    if (landingTop !== Infinity) {
      player.y = landingTop - player.halfHeight;
      player.vy = 0;
      player.grounded = true;
      player.onBeam = landingOnBeam;
      player.standingPlatform = landingPlatform;
    } else if (nextBottom >= groundSurface() && !isOverPit(player.x)) {
      player.y = groundSurface() - player.halfHeight;
      player.vy = 0;
      player.grounded = true;
    }

    if (player.onBeam) {
      player.y = beamSurfaceY(player.x) - player.halfHeight;
      player.vx += Math.sin(state.scene.beam.angle) * 55 * delta;
    }

    if (player.y - player.halfHeight < 5) {
      player.y = player.halfHeight + 5;
      player.vy = Math.max(0, player.vy);
    }

    const moving = Math.abs(player.vx) > 18;
    player.animationState = !player.grounded ? "jump" : moving ? "walk" : "idle";
    player.animationTime += delta;
    player.fell = player.y > state.height + player.halfHeight * 2;
  }

  function updateBeam(delta) {
    const beam = state.scene.beam;
    const metrics = beamMetrics();
    let balance = 0;
    let totalMass = 0;

    beam.crystals.forEach((crystal) => {
      if (crystal.lost) {
        crystal.fallingVY += GRAVITY * delta;
        crystal.fallingY += crystal.fallingVY * delta;
        if (state.elapsed >= crystal.respawnAt) {
          crystal.lost = false;
          crystal.offset = crystal.initialOffset;
          crystal.velocity = 0;
          crystal.fallingVY = 0;
          beam.angularVelocity *= .35;
        }
        return;
      }

      balance += crystal.offset * crystal.mass;
      totalMass += crystal.mass;
      crystal.velocity += Math.sin(beam.angle) * (.03 + beam.speed * .008) * delta;
      crystal.velocity *= Math.exp(-delta * .8);
      crystal.offset += crystal.velocity * delta;
      if (Math.abs(crystal.offset) > .94) {
        const distance = crystal.offset * metrics.halfLength;
        crystal.fallingX = metrics.centerX + distance * Math.cos(beam.angle);
        crystal.fallingY = metrics.centerY + distance * Math.sin(beam.angle);
        crystal.fallingVY = 10;
        crystal.lost = true;
        crystal.respawnAt = state.elapsed + 2.4;
        state.score = Math.max(0, state.score - 10);
        createBurst(crystal.fallingX, crystal.fallingY, state.pigment, 8);
        if (Math.hypot(state.player.x - crystal.fallingX, state.player.y - crystal.fallingY) < 52) {
          damagePlayer(10, "A falling balance crystal struck you");
        }
      }
    });

    const playerTorque = state.player.onBeam
      ? ((state.player.x - metrics.centerX) / metrics.halfLength) * .22
      : 0;
    const restoringTorque = totalMass ? balance / totalMass * .055 : 0;
    const wave = Math.sin(state.elapsed * beam.speed + beam.phase) * (.035 + beam.speed * .035);
    const targetAngle = Math.max(-beam.maxAngle, Math.min(beam.maxAngle, restoringTorque + playerTorque + wave));
    beam.angularVelocity += (targetAngle - beam.angle) * delta * (3 + beam.speed * 2);
    beam.angularVelocity *= Math.exp(-delta * 1.8);
    beam.angle = Math.max(-beam.maxAngle, Math.min(beam.maxAngle, beam.angle + beam.angularVelocity * delta));
  }

  function updateMovingPlatforms() {
    for (const platform of state.scene.platforms) {
      const previousX = platform.x;
      if (platform.moving) {
        platform.x = platform.originX + Math.sin(state.elapsed * platform.speed + platform.phase) * platform.moveRange;
      }
      platform.deltaX = platform.x - previousX;
    }
  }

  function updatePredators(delta) {
    let warningActive = false;
    for (const predator of state.scene.predators) {
      const worldX = predator.x * state.width;
      const dx = state.player.x - worldX;
      const dy = state.player.y - predator.y;
      const level = LEVELS[state.level];
      const alertRange = state.width * (.2 + level.aggression * .1);
      const alerted = Math.abs(dx) < alertRange && Math.abs(dy) < state.height * .45;
      if (alerted && Math.abs(dx) < alertRange * .72) warningActive = true;
      if (!alerted && Math.abs(worldX - predator.patrolOrigin * state.width) > state.width * .1) {
        predator.direction = Math.sign(predator.patrolOrigin * state.width - worldX);
      } else if (alerted && Math.abs(dx) > 4) {
        predator.direction = Math.sign(dx);
      }

      predator.attackCooldown = Math.max(0, predator.attackCooldown - delta);
      predator.attackTime = Math.max(0, predator.attackTime - delta);
      if (alerted && Math.abs(dx) < 48 && Math.abs(dy) < 34 && predator.attackCooldown === 0) {
        predator.attackTime = .24;
        predator.attackCooldown = 2.2 - level.aggression * .8;
      }

      const pursuitMultiplier = alerted ? 1.25 + level.aggression * .65 : 1;
      const lungeMultiplier = predator.attackTime > 0 ? 2.6 : 1;
      predator.x += predator.direction * predator.speed * pursuitMultiplier * lungeMultiplier * delta / state.width;
      predator.x = Math.max(.025, Math.min(.975, predator.x));
      predator.y = groundSurface() - 13;

      const predatorX = predator.x * state.width;
      const touching = Math.abs(state.player.x - predatorX) < state.player.halfWidth + 12
        && Math.abs(state.player.y - predator.y) < state.player.halfHeight + 12;
      if (touching) {
        damagePlayer(18 + level.aggression * 6, "A camouflage predator hit you");
        state.player.vx = state.player.x < predatorX ? -185 : 185;
      }
    }
    predatorWarning.hidden = !warningActive;
  }

  function updateBoss(delta) {
    const boss = state.scene.boss;
    if (!boss) return;
    boss.hitFlash = Math.max(0, boss.hitFlash - delta);
    if (boss.defeated) {
      boss.victoryTime += delta;
      return;
    }

    boss.weakness = Math.floor(state.elapsed / 3.2) % PALETTE.length;
    boss.timer -= delta;
    if (boss.mode === "stalk") {
      boss.x = boss.baseX + Math.sin(state.elapsed * .7) * .075;
      boss.y = boss.baseY + Math.sin(state.elapsed * 1.4) * .025;
      if (boss.timer <= 0) {
        boss.mode = "telegraph";
        boss.timer = .72;
        boss.targetX = Math.max(.06, Math.min(.94, state.player.x / state.width));
        boss.targetY = state.player.y / state.height;
        boss.collisionHit = false;
        showFeedback("THE DEVOURER IS DIVING — EVADE!", "warning", 1000);
      }
    } else if (boss.mode === "telegraph") {
      boss.x = boss.baseX + Math.sin(state.elapsed * 2.5) * .12;
      boss.y = boss.baseY + Math.sin(state.elapsed * 8) * .018;
      if (boss.timer <= 0) {
        boss.mode = "charge";
        boss.timer = .48;
        boss.startX = boss.x;
        boss.startY = boss.y;
        boss.targetX = Math.max(.06, Math.min(.94, state.player.x / state.width));
        boss.targetY = state.player.y / state.height;
      }
    } else if (boss.mode === "charge") {
      const progress = 1 - Math.max(0, boss.timer) / .48;
      boss.x = boss.startX + (boss.targetX - boss.startX) * progress;
      boss.y = boss.startY + (boss.targetY - boss.startY) * progress;
      const touching = Math.abs(state.player.x - boss.x * state.width) < boss.radius + state.player.halfWidth
        && Math.abs(state.player.y - boss.y * state.height) < boss.radius + state.player.halfHeight;
      if (touching && !boss.collisionHit) {
        boss.collisionHit = true;
        damagePlayer(28, "The Chromatic Devourer struck you");
        const activeNetworks = state.scene.networks.filter((network) => network.activated);
        if (activeNetworks.length) {
          const disrupted = activeNetworks[boss.disruptionCount % activeNetworks.length];
          disrupted.activated = false;
          disrupted.activatedAt = 0;
          boss.disruptionCount += 1;
          showFeedback(`${PALETTE[disrupted.hue].name} NETWORK DISRUPTED — REATTUNE IT`, "warning", 1800);
        }
      }
      if (boss.timer <= 0) {
        boss.mode = "recover";
        boss.timer = .58;
      }
    } else if (boss.mode === "recover") {
      const progress = 1 - Math.max(0, boss.timer) / .58;
      boss.x = boss.targetX + (boss.baseX - boss.targetX) * progress;
      boss.y = boss.targetY + (boss.baseY - boss.targetY) * progress;
      if (boss.timer <= 0) {
        boss.mode = "stalk";
        boss.timer = 3.9;
      }
    }
  }

  function updatePigmentBolts(delta) {
    const boss = state.scene.boss;
    state.bolts.forEach((bolt) => {
      bolt.x += bolt.vx * delta;
      bolt.y += bolt.vy * delta;
      bolt.life -= delta;
    });
    for (let index = state.bolts.length - 1; index >= 0; index -= 1) {
      const bolt = state.bolts[index];
      if (boss && !boss.defeated && Math.hypot(bolt.x - boss.x * state.width, bolt.y - boss.y * state.height) < boss.radius) {
        if (bolt.hue === boss.weakness) {
          boss.health = Math.max(0, boss.health - 20);
          boss.hitFlash = .35;
          state.score += 12;
          createBurst(bolt.x, bolt.y, bolt.hue, 11);
          showFeedback("WEAK COLOR — THE DEVOURER IS HURT", "success", 900);
          playTone(740, .12);
          if (boss.health <= 0) {
            boss.defeated = true;
            boss.mode = "defeated";
            boss.victoryTime = 0;
            state.score += 100;
            createBurst(boss.x * state.width, boss.y * state.height, bolt.hue, 36);
            showFeedback("THE CHROMATIC DEVOURER FALLS — REACH THE EXIT!", "success", 3000);
            playTone(880, .35);
          }
        } else {
          showFeedback(`${PALETTE[boss.weakness].name} REQUIRED TO HURT THE DEVOURER`, "warning", 900);
        }
        state.bolts.splice(index, 1);
      } else if (bolt.life <= 0 || bolt.x < 0 || bolt.x > state.width || bolt.y < 0 || bolt.y > state.height) {
        state.bolts.splice(index, 1);
      }
    }
  }

  function updateCheckpoints() {
    const player = state.player;
    if (!player.grounded) return;
    state.scene.checkpoints.forEach((checkpoint, index) => {
      if (checkpoint.active || Math.abs(player.x - checkpoint.x * state.width) > 23) return;
      checkpoint.active = true;
      state.lastCheckpoint = index + 1;
      state.health = Math.min(100, state.health + 18);
      showFeedback(`CHECKPOINT ${index + 1} SECURED`, "success");
      updateHud();
    });
  }

  function updateExitGate() {
    const gate = state.scene.exitGate;
    if (!canExitLevel()) return;
    const gateX = gate.x * state.width;
    const gateY = gate.y * state.height;
    if (Math.hypot(state.player.x - gateX, state.player.y - gateY) < 34) {
      endRound(true, `Level ${state.level} exit reached. The pyrometer network is stable.`);
    }
  }

  function update(delta) {
    const level = LEVELS[state.level];
    state.elapsed += delta;
    state.remaining = Math.max(0, level.duration - state.elapsed);
    state.attackCooldown = Math.max(0, state.attackCooldown - delta);
    updateMovingPlatforms();
    updateBeam(delta);
    if (state.mode !== "playing") return;
    state.spawnClock += delta;
    if (state.spawnClock > level.spawnInterval && state.orbs.length < level.maxOrbs) {
      spawnOrb();
      state.spawnClock = 0;
    }

    movePlayer(delta);
    updateCheckpoints();
    if (state.player.fell) {
      damagePlayer(24, "You fell into the jungle gap");
      if (state.mode === "playing") respawnPlayer();
    }
    if (state.mode !== "playing") return;
    const kilnFailure = updateKilns(delta);
    updatePredators(delta);
    if (state.mode !== "playing") return;
    updateBoss(delta);
    if (state.mode !== "playing") return;
    updatePigmentBolts(delta);
    state.player.damageFlash = Math.max(0, state.player.damageFlash - delta);
    updateInteractionPrompt();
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
    if (kilnFailure) {
      endRound(false, kilnFailure);
      return;
    }
    if (state.mode !== "playing") return;
    updateExitGate();
    if (state.mode !== "playing") return;
    if (state.remaining <= 0) {
      endRound(false, "The timer expired before you reached the open exit.");
    }
  }

  function createScene() {
    let seed = Math.round(state.width * 31 + state.height * 17 + 947);
    const seededRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const range = (min, max) => min + (max - min) * seededRandom();
    const trees = [];
    const vines = [];
    const plants = [];
    const crystals = [];
    const platforms = [];
    const predators = [];
    const checkpoints = [];

    for (let i = 0; i < 14; i += 1) {
      trees.push({
        x: range(-.06, 1.06),
        y: range(.62, 1.08),
        height: range(state.height * .2, state.height * .38),
        depth: range(.08, .27),
        hue: Math.floor(range(0, 3)),
      });
    }
    for (let i = 0; i < 12; i += 1) {
      const left = i % 2 === 0;
      trees.push({
        x: left ? range(-.04, .16) : range(.84, 1.04),
        y: range(.53, 1.1),
        height: range(state.height * .34, state.height * .65),
        depth: range(.55, .96),
        hue: Math.floor(range(0, 3)),
      });
    }

    const vinePositions = [.11, .24, .88, .83, .76, .13, .49, .39, .61];
    for (let i = 0; i < vinePositions.length; i += 1) {
      vines.push({
        x: vinePositions[i],
        length: range(state.height * .56, state.height * .75),
        phase: range(0, Math.PI * 2),
        depth: .72 + range(0, .28),
        hue: i % PALETTE.length,
        activated: false,
        activatedAt: 0,
      });
    }

    const level = LEVELS[state.level];
    const centers = level.networkCount === 1
      ? [.5]
      : level.networkCount === 2 ? [.29, .71] : [.18, .5, .82];
    const networks = centers.map((centerX, hue) => {
      const complexity = 3 + state.level * 2;
      const centerY = .77 + (hue % 2) * .045;
      const spread = level.networkCount === 1 ? .35 : level.networkCount === 2 ? .23 : .16;
      const points = Array.from({ length: complexity }, (_, i) => {
        const progress = i / (complexity - 1);
        return {
          x: centerX + (progress - .5) * spread,
          y: centerY + Math.sin(i * 1.45 + hue) * (.018 + state.level * .004),
        };
      });
      return {
        hue,
        networkIndex: hue,
        centerX,
        coreIndex: Math.floor(points.length / 2),
        activated: false,
        activatedAt: 0,
        points,
      };
    });
    const kilns = networks.map((network, index) => {
      const initialTemperature = [56, 59, 53][network.hue];
      return {
        x: network.centerX,
        y: .92,
        scale: Math.min(1, state.height / 390) * (level.networkCount === 3 ? .85 : 1),
        hue: network.hue,
        networkIndex: index,
        initialTemperature,
        temperature: initialTemperature,
        health: 100,
        status: "safe",
        damageClock: 0,
        damageFlash: 0,
      };
    });
    const predatorSpawns = [.24, .73, .84];
    for (let i = 0; i < level.predatorCount; i += 1) {
      predators.push({
        x: predatorSpawns[i],
        y: groundSurface() - 13,
        direction: i % 2 ? -1 : 1,
        initialDirection: i % 2 ? -1 : 1,
        speed: level.predatorSpeed * (.88 + seededRandom() * .24),
        patrolOrigin: predatorSpawns[i],
        phase: seededRandom() * Math.PI * 2,
        attackCooldown: seededRandom() * 1.2,
        attackTime: 0,
        invulnerableTime: 0,
      });
    }

    const checkpointPositions = level.checkpointCount === 1
      ? [.72]
      : level.checkpointCount === 2 ? [.31, .74] : [.24, .7, .84];
    for (let i = 0; i < checkpointPositions.length; i += 1) {
      checkpoints.push({ x: checkpointPositions[i], active: false, index: i });
    }

    const beam = {
      x: .5,
      y: .64,
      halfLength: .34,
      angle: 0,
      angularVelocity: 0,
      speed: level.beamSpeed,
      maxAngle: .12 + level.beamSpeed * .14,
      phase: seededRandom() * Math.PI * 2,
      crystals: [-.58, 0, .58].map((offset, index) => ({
        index,
        offset,
        initialOffset: offset,
        mass: [1.1, .9, 1.2][index],
        velocity: 0,
        lost: false,
        fallingX: 0,
        fallingY: 0,
        fallingVY: 0,
        respawnAt: 0,
      })),
    };
    const boss = state.level === 3 ? {
      x: .5,
      y: .25,
      baseX: .5,
      baseY: .25,
      targetX: .5,
      targetY: .25,
      startX: .5,
      startY: .25,
      radius: 34,
      health: 100,
      weakness: 0,
      mode: "stalk",
      timer: 2.8,
      cooldown: 0,
      hitFlash: 0,
      collisionHit: false,
      defeated: false,
      victoryTime: 0,
      disruptionCount: 0,
    } : null;

    for (let i = 0; i < 20; i += 1) {
      const left = i % 2 === 0;
      plants.push({
        x: left ? range(.015, .2) : range(.8, .985),
        y: range(.7, 1.04),
        scale: range(.58, 1.22),
        phase: range(0, Math.PI * 2),
        hue: Math.floor(range(0, 3)),
      });
    }

    for (let i = 0; i < 13; i += 1) {
      const left = i % 2 === 0;
      crystals.push({
        x: left ? range(.03, .22) : range(.78, .97),
        y: range(.4, .94),
        scale: range(.55, 1.18),
        phase: range(0, Math.PI * 2),
        hue: Math.floor(range(0, 3)),
      });
    }

    const lanes = level.networkCount === 1 ? [.2, .8] : level.networkCount === 2 ? [.29, .71] : [.18, .5, .82];
    for (let i = 0; i < 7; i += 1) {
      const lane = lanes[i % lanes.length];
      const originX = lane + range(-.045, .045);
      const moving = state.level >= 2 && (state.level === 2 ? i % 2 === 0 : i % 3 !== 0);
      platforms.push({
        x: originX,
        y: range(.72, .84),
        width: range(42, Math.max(43, state.width * .15)),
        depth: range(.4, .82),
        hue: Math.floor(range(0, 3)),
        moving,
        originX,
        moveRange: moving ? .025 + state.level * .004 : 0,
        speed: moving ? .65 + state.level * .32 : 0,
        phase: range(0, Math.PI * 2),
        deltaX: 0,
      });
    }

    const motes = Array.from({ length: 44 }, () => ({
      x: seededRandom(),
      y: seededRandom(),
      phase: range(0, Math.PI * 2),
      speed: range(.25, .9),
      size: range(.8, 2.2),
      hue: Math.floor(range(0, 3)),
    }));

    return {
      level: state.level,
      trees,
      vines,
      plants,
      crystals,
      platforms,
      networks,
      kilns,
      predators,
      checkpoints,
      beam,
      boss,
      pit: { left: .4, right: .6 },
      exitGate: { x: .95, y: .89 },
      motes,
    };
  }

  function drawBackground(time) {
    const { width, height } = state;
    const panX = (width * .5 - state.player.x) * .035;
    const panY = (height * .5 - state.player.y) * .025;
    ctx.fillStyle = "#10221d";
    ctx.fillRect(0, 0, width, height);

    const canopyGlow = ctx.createRadialGradient(width * .5, height * .17, 4, width * .5, height * .17, height * .95);
    canopyGlow.addColorStop(0, "rgba(160, 235, 129, .18)");
    canopyGlow.addColorStop(.28, "rgba(43, 142, 104, .16)");
    canopyGlow.addColorStop(.65, "rgba(72, 81, 148, .11)");
    canopyGlow.addColorStop(1, "rgba(15, 25, 30, 0)");
    ctx.fillStyle = canopyGlow;
    ctx.fillRect(0, 0, width, height);

    const floorGlow = ctx.createRadialGradient(width * .5, height * .78, 4, width * .5, height * .78, width * .72);
    floorGlow.addColorStop(0, "rgba(89, 150, 88, .18)");
    floorGlow.addColorStop(.52, "rgba(32, 96, 70, .12)");
    floorGlow.addColorStop(1, "rgba(8, 20, 17, 0)");
    ctx.fillStyle = floorGlow;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(panX, panY);
    const sway = Math.sin(time * .22) * width * .012;
    ctx.fillStyle = "rgba(7, 23, 19, .40)";
    ctx.beginPath();
    ctx.moveTo(0, height * .19);
    ctx.bezierCurveTo(width * .23 + sway, height * .1, width * .28, height * .47, width * .51, height * .31);
    ctx.bezierCurveTo(width * .73, height * .14, width * .79 - sway, height * .43, width, height * .2);
    ctx.lineTo(width, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(28, 73, 52, .34)";
    ctx.beginPath();
    ctx.moveTo(0, height * .48);
    ctx.bezierCurveTo(width * .16 - sway, height * .31, width * .31, height * .54, width * .48, height * .42);
    ctx.bezierCurveTo(width * .68, height * .28, width * .8 + sway, height * .56, width, height * .38);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    const groundGradient = ctx.createLinearGradient(0, height * .53, 0, height);
    groundGradient.addColorStop(0, "rgba(25, 82, 61, .10)");
    groundGradient.addColorStop(.5, "rgba(18, 62, 49, .24)");
    groundGradient.addColorStop(1, "rgba(7, 24, 21, .71)");
    ctx.fillStyle = groundGradient;
    ctx.fillRect(0, height * .53, width, height * .47);

    ctx.save();
    ctx.translate(sway * .35, 0);
    ctx.strokeStyle = "rgba(126, 201, 129, .12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(width * .5, height * .69, width * .3, height * .27, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(195, 133, 255, .09)";
    ctx.beginPath();
    ctx.ellipse(width * .5, height * .69, width * .22, height * .19, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.restore();

    for (const light of [
      { x: width * .16, y: height * .48, color: "125, 255, 159" },
      { x: width * .84, y: height * .58, color: "102, 184, 255" },
      { x: width * .51, y: height * .92, color: "255, 100, 124" },
    ]) {
      const radius = Math.max(width, height) * .23;
      const glow = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, radius);
      glow.addColorStop(0, `rgba(${light.color}, .085)`);
      glow.addColorStop(1, `rgba(${light.color}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(light.x - radius, light.y - radius, radius * 2, radius * 2);
    }
  }

  function drawTree(tree, time) {
    const { width, height } = state;
    const pigment = PALETTE[tree.hue];
    const parallax = (width / 2 - state.player.x) * tree.depth * .08;
    const sway = Math.sin(time * .55 + tree.x * 17) * tree.depth * 5;
    const x = tree.x * width + parallax;
    const y = tree.y * height + (height / 2 - state.player.y) * tree.depth * .045;
    const trunkWidth = Math.max(8, tree.height * .11);
    const canopyY = -tree.height;

    ctx.save();
    ctx.globalAlpha = .24 + tree.depth * .48;
    ctx.translate(x, y);
    ctx.fillStyle = "#172f27";
    ctx.beginPath();
    ctx.moveTo(-trunkWidth * .5, 0);
    ctx.quadraticCurveTo(-trunkWidth * .1, -tree.height * .52, sway, canopyY);
    ctx.lineTo(trunkWidth + sway, canopyY + tree.height * .03);
    ctx.quadraticCurveTo(trunkWidth * .55, -tree.height * .37, trunkWidth * .75, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(${pigment.rgb}, ${.12 + tree.depth * .15})`;
    ctx.lineWidth = Math.max(1, trunkWidth * .07);
    ctx.beginPath();
    ctx.moveTo(0, -tree.height * .08);
    ctx.quadraticCurveTo(sway, -tree.height * .58, sway, canopyY + tree.height * .14);
    ctx.stroke();

    const crownRadius = tree.height * .2;
    const clusters = [
      [-crownRadius * .55, canopyY + crownRadius * .85, 1.08],
      [crownRadius * .5, canopyY + crownRadius * .68, 1.1],
      [0, canopyY + crownRadius * .08, 1.15],
      [-crownRadius * .06, canopyY + crownRadius * 1.02, 1.16],
    ];
    for (let i = 0; i < clusters.length; i += 1) {
      const [cx, cy, scale] = clusters[i];
      const shade = i % 2 === 0 ? pigment.hex : "#57b879";
      ctx.fillStyle = shade;
      ctx.globalAlpha = .13 + tree.depth * .19;
      ctx.beginPath();
      ctx.ellipse(cx + sway * .5, cy, crownRadius * scale, crownRadius * .78 * scale, (i - 1) * .13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawVine(vine, time) {
    const pigment = PALETTE[vine.hue];
    const geometry = vineGeometry(vine, time);
    const { x, sway } = geometry;
    const length = vine.length;
    const activationPulse = .5 + (Math.sin(time * 5 + vine.phase) + 1) * .5;
    const transition = vine.activated ? Math.min(1, Math.max(0, (time - vine.activatedAt) / .45)) : 0;
    ctx.save();
    ctx.globalAlpha = .38 + vine.depth * .28 + transition * .28;
    ctx.strokeStyle = `rgba(${pigment.rgb}, ${.58 + transition * .42})`;
    ctx.shadowColor = pigment.hex;
    ctx.shadowBlur = transition * (9 + activationPulse * 9);
    ctx.lineWidth = (2.2 + transition * .8) * vine.depth;
    ctx.beginPath();
    ctx.moveTo(x, -5);
    ctx.bezierCurveTo(x + sway, length * .35, x - sway * .7, length * .65, x + sway, length);
    ctx.stroke();
    ctx.shadowBlur = 0;

    for (let i = 1; i <= 4; i += 1) {
      const leafY = length * i / 5;
      const leafX = x + sway * Math.sin(i / 5 * Math.PI);
      const side = i % 2 ? 1 : -1;
      ctx.fillStyle = transition > .35 ? pigment.hex : i % 2 ? "#65b874" : pigment.hex;
      ctx.beginPath();
      ctx.ellipse(leafX + side * 8, leafY, 8 * vine.depth, 3.2 * vine.depth, side * .45, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = pigment.hex;
    ctx.shadowColor = pigment.hex;
    ctx.shadowBlur = 3 + transition * (9 + activationPulse * 8);
    ctx.beginPath();
    ctx.arc(geometry.tipX, geometry.tipY, vine.activated ? 4 + activationPulse * 2 : 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function vineGeometry(vine, time) {
    const x = vine.x * state.width + (state.width / 2 - state.player.x) * vine.depth * .1;
    const sway = Math.sin(time * .8 + vine.phase) * 13 * vine.depth;
    return { x, sway, tipX: x + sway, tipY: vine.length };
  }

  function drawNetwork(network, time) {
    const pigment = PALETTE[network.hue];
    const activePulse = .65 + (Math.sin(time * 4 + network.hue) + 1) * .2;
    const transition = network.activated ? Math.min(1, Math.max(0, (time - network.activatedAt) / .65)) : 0;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = network.activated ? 2.6 : 1.5;
    ctx.strokeStyle = `rgba(${pigment.rgb}, ${.18 + transition * activePulse})`;
    ctx.shadowColor = pigment.hex;
    ctx.shadowBlur = transition * 12;
    ctx.setLineDash(transition > 0 ? [7, 7] : [2, 8]);
    ctx.lineDashOffset = -time * 18 * transition;
    ctx.beginPath();
    network.points.forEach((point, index) => {
      const x = point.x * state.width;
      const y = point.y * state.height;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    for (const point of network.points) {
      const x = point.x * state.width;
      const y = point.y * state.height;
      ctx.globalAlpha = .3 + transition * .5;
      ctx.fillStyle = `rgba(${pigment.rgb}, ${.55 + transition * .45})`;
      ctx.beginPath();
      ctx.arc(x, y, 2.3 + transition * (1.2 + activePulse), 0, Math.PI * 2);
      ctx.fill();
    }

    const core = network.points[network.coreIndex];
    const coreX = core.x * state.width;
    const coreY = core.y * state.height;
    if (transition < 1) {
      ctx.globalAlpha = .24;
      ctx.strokeStyle = pigment.hex;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(coreX, coreY, 8 + Math.sin(time * 2 + network.hue) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (transition > 0) {
      ctx.globalAlpha = .35 + transition * .47;
      ctx.fillStyle = pigment.hex;
      ctx.shadowBlur = transition * 16;
      ctx.beginPath();
      ctx.arc(coreX, coreY, 5 + transition * activePulse * 2, 0, Math.PI * 2);
      ctx.fill();
    }

    const kiln = state.scene.kilns[network.networkIndex];
    if (kiln) {
      const linkStartY = coreY + 9;
      const linkEndY = kiln.y * state.height - (111 * kiln.scale);
      ctx.globalAlpha = .12 + transition * .58;
      ctx.strokeStyle = pigment.hex;
      ctx.lineWidth = network.activated ? 1.5 : 1;
      ctx.setLineDash([3, 5]);
      ctx.lineDashOffset = -time * (network.activated ? 24 : 5);
      ctx.beginPath();
      ctx.moveTo(coreX, linkStartY);
      ctx.lineTo(kiln.x * state.width, linkEndY);
      ctx.stroke();
      if (network.activated) {
        const flow = (time * .65) % 1;
        const flowY = linkStartY + (linkEndY - linkStartY) * flow;
        ctx.setLineDash([]);
        ctx.globalAlpha = .65 + Math.sin(time * 10) * .25;
        ctx.fillStyle = pigment.hex;
        ctx.shadowColor = pigment.hex;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(coreX + (kiln.x * state.width - coreX) * flow, flowY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function distanceToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;
    const projection = lengthSquared
      ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared))
      : 0;
    return Math.hypot(px - (x1 + projection * dx), py - (y1 + projection * dy));
  }

  function nearestActivationTarget(time) {
    if (!state.scene) return null;
    let nearest = null;
    const player = state.player;

    for (const vine of state.scene.vines) {
      if (vine.activated) continue;
      const geometry = vineGeometry(vine, time);
      const distance = distanceToSegment(player.x, player.y, geometry.x, 0, geometry.tipX, geometry.tipY);
      if (!nearest || distance < nearest.distance) {
        nearest = { kind: "vine", feature: vine, distance, x: geometry.tipX, y: geometry.tipY };
      }
    }

    for (const network of state.scene.networks) {
      if (network.activated) continue;
      const core = network.points[network.coreIndex];
      const x = core.x * state.width;
      const y = core.y * state.height;
      const distance = Math.hypot(player.x - x, player.y - y);
      if (!nearest || distance < nearest.distance) {
        nearest = { kind: "network", feature: network, distance, x, y };
      }
    }
    return nearest;
  }

  function updateInteractionPrompt() {
    if (state.mode !== "playing") {
      interactionPrompt.hidden = true;
      return;
    }
    const target = nearestActivationTarget(state.visualTime);
    if (!target || target.distance > ATTUNE_RANGE) {
      interactionPrompt.hidden = true;
      return;
    }
    const pigment = PALETTE[target.feature.hue];
    interactionPrompt.textContent = `F / ATTUNE • ${pigment.name} ${target.kind.toUpperCase()}`;
    interactionPrompt.style.color = pigment.hex;
    interactionPrompt.hidden = false;
  }

  function activateNearbyFeature() {
    if (state.mode !== "playing") return;
    const target = nearestActivationTarget(state.visualTime);
    if (!target || target.distance > ATTUNE_RANGE) {
      showFeedback("GET CLOSER TO A VINE OR NETWORK NODE", "info");
      return;
    }

    const requiredPigment = PALETTE[target.feature.hue];
    if (state.pigment !== target.feature.hue) {
      showFeedback(`WRONG PIGMENT • ${requiredPigment.name} REQUIRED, ${PALETTE[state.pigment].name} ACTIVE`, "warning");
      createBurst(target.x, target.y, target.feature.hue, 6);
      playTone(150, .14);
      return;
    }

    target.feature.activated = true;
    target.feature.activatedAt = state.visualTime;
    state.score += target.kind === "network" ? 30 : 15;
    createBurst(target.x, target.y, target.feature.hue, target.kind === "network" ? 20 : 14);
    updateHud();
    showFeedback(`${requiredPigment.name} ${target.kind.toUpperCase()} ATTUNED`, "success");
    playTone(target.kind === "network" ? 760 : 640, .16);
  }

  function drawGlowPlant(plant, time) {
    const pigment = PALETTE[plant.hue];
    const x = plant.x * state.width + (state.width / 2 - state.player.x) * .12;
    const y = plant.y * state.height + (state.height / 2 - state.player.y) * .035;
    const scale = plant.scale;
    const pulse = .72 + (Math.sin(time * 2.2 + plant.phase) + 1) * .18;
    const stemHeight = 24 * scale;
    const radius = 4.5 * scale;
    const glow = ctx.createRadialGradient(x, y - stemHeight, 0, x, y - stemHeight, 32 * scale);
    glow.addColorStop(0, `rgba(${pigment.rgb}, ${.36 * pulse})`);
    glow.addColorStop(1, `rgba(${pigment.rgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - stemHeight, 32 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#4e9e6d";
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - 3 * scale, y - stemHeight * .55, x, y - stemHeight);
    ctx.stroke();
    ctx.fillStyle = "#65b979";
    ctx.beginPath();
    ctx.ellipse(x - 7 * scale, y - 10 * scale, 8 * scale, 3 * scale, -.35, 0, Math.PI * 2);
    ctx.ellipse(x + 7 * scale, y - 16 * scale, 8 * scale, 3 * scale, .35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pigment.hex;
    ctx.beginPath();
    ctx.arc(x, y - stemHeight, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.82)";
    ctx.beginPath();
    ctx.arc(x - radius * .3, y - stemHeight - radius * .25, radius * .25, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawCrystal(crystal, time) {
    const pigment = PALETTE[crystal.hue];
    const x = crystal.x * state.width + (state.width / 2 - state.player.x) * .17;
    const y = crystal.y * state.height + (state.height / 2 - state.player.y) * .045;
    const scale = crystal.scale;
    const height = 28 * scale;
    const width = 13 * scale;
    const bob = Math.sin(time * 1.5 + crystal.phase) * 2;
    const glow = ctx.createRadialGradient(x, y + bob - height * .45, 0, x, y + bob - height * .45, height * 1.8);
    glow.addColorStop(0, `rgba(${pigment.rgb}, .28)`);
    glow.addColorStop(1, `rgba(${pigment.rgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y + bob - height * .45, height * 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y + bob);
    ctx.beginPath();
    ctx.moveTo(0, -height);
    ctx.lineTo(width * .68, -height * .45);
    ctx.lineTo(width * .48, 0);
    ctx.lineTo(-width * .5, 0);
    ctx.lineTo(-width * .72, -height * .5);
    ctx.closePath();
    const crystalFill = ctx.createLinearGradient(-width, -height, width, 0);
    crystalFill.addColorStop(0, `rgba(${pigment.rgb}, .35)`);
    crystalFill.addColorStop(.48, pigment.hex);
    crystalFill.addColorStop(1, "rgba(241,255,246,.76)");
    ctx.fillStyle = crystalFill;
    ctx.fill();
    ctx.strokeStyle = `rgba(${pigment.rgb}, .9)`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -height);
    ctx.lineTo(0, -height * .08);
    ctx.lineTo(width * .48, 0);
    ctx.moveTo(0, -height * .08);
    ctx.lineTo(-width * .5, 0);
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.stroke();
    ctx.restore();
  }

  function drawPlatform(platform, time) {
    const pigment = PALETTE[platform.hue];
    const bounds = platformBounds(platform);
    const x = bounds.left;
    const y = platform.y * state.height;
    const w = platform.width;
    const h = bounds.height;
    ctx.save();
    ctx.globalAlpha = .58;
    ctx.fillStyle = "rgba(6, 18, 17, .72)";
    ctx.beginPath();
    ctx.ellipse(x + w * .5, y + h * 1.2, w * .64, h * .65, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * .18, y - h * .55);
    ctx.lineTo(x + w, y - h * .55);
    ctx.lineTo(x + w * .84, y);
    ctx.lineTo(x + w * .75, y + h);
    ctx.lineTo(x + w * .12, y + h * .9);
    ctx.closePath();
    const stone = ctx.createLinearGradient(x, y - h, x, y + h);
    stone.addColorStop(0, "#526b57");
    stone.addColorStop(.4, "#314b42");
    stone.addColorStop(1, "#182e2a");
    ctx.fillStyle = stone;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x + w * .18, y - h * .55);
    ctx.lineTo(x + w, y - h * .55);
    ctx.lineTo(x + w * .84, y);
    ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = "#6b9165";
    ctx.fill();
    const edgeAlpha = .38 + (Math.sin(time * 1.6 + platform.x * 14) + 1) * .04;
    ctx.strokeStyle = `rgba(${pigment.rgb}, ${edgeAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + w * .12, y - 1);
    ctx.lineTo(x + w * .82, y - 1);
    ctx.stroke();
    ctx.restore();
  }

  function drawKiln(kiln, time) {
    const pigment = PALETTE[kiln.hue];
    const x = kiln.x * state.width;
    const y = kiln.y * state.height;
    const scale = kiln.scale;
    const w = 43 * scale;
    const h = 68 * scale;
    const sway = Math.sin(time * 3 + kiln.x * 10) * 2 * scale;
    const thermalColor = kiln.status === "cold" ? "#66b8ff" : kiln.status === "overheated" ? "#ff647c" : pigment.hex;
    const thermalRgb = kiln.status === "cold" ? "102, 184, 255" : kiln.status === "overheated" ? "255, 100, 124" : pigment.rgb;
    const flamePulse = .8 + (Math.sin(time * 4 + kiln.networkIndex) + 1) * .18;
    const glow = ctx.createRadialGradient(x, y - h * .42, 0, x, y - h * .42, 58 * scale);
    glow.addColorStop(0, `rgba(${thermalRgb}, ${.22 + flamePulse * .12})`);
    glow.addColorStop(1, `rgba(${thermalRgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - h * .42, 53 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#243d36";
    ctx.beginPath();
    ctx.moveTo(-w * .56, 0);
    ctx.lineTo(-w * .47, -h * .72);
    ctx.lineTo(-w * .26, -h);
    ctx.lineTo(w * .3, -h);
    ctx.lineTo(w * .49, -h * .71);
    ctx.lineTo(w * .58, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(193, 223, 165, .24)";
    ctx.lineWidth = 2 * scale;
    ctx.stroke();

    ctx.fillStyle = "#10221d";
    ctx.beginPath();
    ctx.moveTo(-w * .29, 0);
    ctx.lineTo(-w * .29, -h * .3);
    ctx.quadraticCurveTo(-w * .29, -h * .51, 0, -h * .51);
    ctx.quadraticCurveTo(w * .29, -h * .51, w * .29, -h * .3);
    ctx.lineTo(w * .29, 0);
    ctx.fill();
    ctx.strokeStyle = `rgba(${thermalRgb}, .7)`;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.arc(0, -h * .26, w * .2, Math.PI, 0);
    ctx.stroke();

    ctx.fillStyle = thermalColor;
    ctx.beginPath();
    ctx.moveTo(0, -h * .1);
    ctx.bezierCurveTo(-w * .25, -h * .29, w * .03 + sway, -h * .39, 0, -h * .66);
    ctx.bezierCurveTo(w * .28, -h * .39, w * .24, -h * .25, 0, -h * .1);
    ctx.fill();
    ctx.fillStyle = kiln.status === "cold" ? "rgba(190,235,255,.9)" : "rgba(255,245,190,.9)";
    ctx.beginPath();
    ctx.ellipse(sway * .25, -h * .29, w * .075, h * .13 * flamePulse, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#53705a";
    for (let i = 0; i < 3; i += 1) {
      const brickY = -h * (.72 - i * .17);
      ctx.fillRect(-w * .43, brickY, w * .18, h * .075);
      ctx.fillRect(w * .25, brickY - h * .04, w * .16, h * .075);
    }
    ctx.restore();

    drawKilnCore(kiln, x, y - h - 18 * scale, time);
    if (kiln.status !== "safe") {
      ctx.save();
      ctx.fillStyle = thermalColor;
      ctx.shadowColor = thermalColor;
      ctx.shadowBlur = 10;
      ctx.font = `bold ${12 * scale}px Consolas, monospace`;
      ctx.textAlign = "center";
      ctx.fillText("!", x, y - h - 40 * scale);
      ctx.restore();
    }
  }

  function drawKilnCore(kiln, x, y, time) {
    const pigment = PALETTE[kiln.hue];
    const health = Math.max(0, kiln.health / 100);
    const scale = kiln.scale;
    const width = 17 * scale;
    const height = 25 * scale;
    const pulse = .8 + (Math.sin(time * 3.2 + kiln.networkIndex) + 1) * .15;
    const flash = kiln.damageFlash > 0 ? Math.sin(time * 35) * kiln.damageFlash : 0;
    const crystalTint = flash > .07 ? "#ffffff" : pigment.hex;
    const glow = ctx.createRadialGradient(x, y, 1, x, y, 38 * scale);
    glow.addColorStop(0, `rgba(${pigment.rgb}, ${.18 + health * .25})`);
    glow.addColorStop(1, `rgba(${pigment.rgb}, 0)`);

    ctx.save();
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 38 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = crystalTint;
    ctx.shadowBlur = (8 + health * 8) * pulse;
    ctx.fillStyle = health > 0 ? pigment.hex : "#38423f";
    ctx.beginPath();
    ctx.moveTo(x, y - height);
    ctx.lineTo(x + width, y - height * .38);
    ctx.lineTo(x + width * .62, y + height * .72);
    ctx.lineTo(x, y + height);
    ctx.lineTo(x - width * .72, y + height * .48);
    ctx.lineTo(x - width, y - height * .32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(239, 255, 232, ${.34 + health * .42})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = "rgba(247,255,242,.52)";
    ctx.lineWidth = .8;
    ctx.beginPath();
    ctx.moveTo(x, y - height);
    ctx.lineTo(x - width * .1, y + height * .08);
    ctx.lineTo(x + width * .62, y + height * .72);
    ctx.moveTo(x - width, y - height * .32);
    ctx.lineTo(x - width * .1, y + height * .08);
    ctx.stroke();

    if (health < .72) {
      ctx.strokeStyle = "#26302c";
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(x - width * .65, y - height * .35);
      ctx.lineTo(x - width * .14, y - height * .03);
      ctx.lineTo(x - width * .35, y + height * .38);
      ctx.moveTo(x - width * .14, y - height * .03);
      ctx.lineTo(x + width * .26, y - height * .48);
      ctx.stroke();
    }
    if (health < .38) {
      ctx.beginPath();
      ctx.moveTo(x + width * .26, y - height * .48);
      ctx.lineTo(x + width * .08, y + height * .02);
      ctx.lineTo(x + width * .62, y + height * .72);
      ctx.moveTo(x - width * .14, y - height * .03);
      ctx.lineTo(x + width * .62, y - height * .06);
      ctx.stroke();
    }
    if (health < .15) {
      ctx.globalAlpha = .45 + Math.sin(time * 20) * .25;
      ctx.fillStyle = "#ff647c";
      ctx.beginPath();
      ctx.arc(x, y, 3 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    const barWidth = 37 * scale;
    const barY = y - height - 8 * scale;
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(4, 12, 10, .86)";
    ctx.fillRect(x - barWidth / 2 - 1, barY - 1, barWidth + 2, 4 * scale + 2);
    ctx.fillStyle = health > .45 ? "#7dff9f" : health > .2 ? "#ffc86d" : "#ff647c";
    ctx.fillRect(x - barWidth / 2, barY, barWidth * health, 4 * scale);
    ctx.restore();
  }

  function drawPit() {
    if (!state.scene) return;
    const left = state.scene.pit.left * state.width;
    const right = state.scene.pit.right * state.width;
    const top = groundSurface() - 3;
    const pitGlow = ctx.createLinearGradient(0, top, 0, state.height);
    pitGlow.addColorStop(0, "rgba(8, 17, 18, .92)");
    pitGlow.addColorStop(1, "rgba(3, 8, 12, 1)");
    ctx.fillStyle = pitGlow;
    ctx.fillRect(left, top, right - left, state.height - top);
    ctx.strokeStyle = "rgba(125, 255, 159, .25)";
    ctx.shadowColor = "#7dff9f";
    ctx.shadowBlur = 7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(left + 9, top + 5);
    ctx.moveTo(right, top);
    ctx.lineTo(right - 9, top + 5);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function drawBeam(time) {
    if (!state.scene) return;
    const beam = state.scene.beam;
    const { centerX, centerY, halfLength } = beamMetrics();
    const glow = ctx.createLinearGradient(centerX - halfLength, centerY, centerX + halfLength, centerY);
    glow.addColorStop(0, "rgba(102,184,255,.25)");
    glow.addColorStop(.5, "rgba(198,243,140,.9)");
    glow.addColorStop(1, "rgba(255,100,124,.25)");

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(beam.angle);
    ctx.fillStyle = "rgba(6, 14, 14, .82)";
    ctx.beginPath();
    ctx.moveTo(-halfLength * .7, 7);
    ctx.lineTo(-halfLength * .61, 43);
    ctx.lineTo(-halfLength * .39, 43);
    ctx.lineTo(-halfLength * .3, 7);
    ctx.moveTo(halfLength * .3, 7);
    ctx.lineTo(halfLength * .39, 43);
    ctx.lineTo(halfLength * .61, 43);
    ctx.lineTo(halfLength * .7, 7);
    ctx.fill();
    ctx.fillStyle = "#263b34";
    ctx.fillRect(-halfLength, -5, halfLength * 2, 10);
    ctx.strokeStyle = glow;
    ctx.lineWidth = 3;
    ctx.shadowColor = "#c6f38c";
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.moveTo(-halfLength, -5);
    ctx.lineTo(halfLength, -5);
    ctx.stroke();
    ctx.restore();

    beam.crystals.forEach((crystal) => {
      if (crystal.lost) {
        ctx.save();
        ctx.translate(crystal.fallingX, crystal.fallingY);
        ctx.rotate(time * 3);
        ctx.globalAlpha = Math.max(.18, Math.min(1, (crystal.respawnAt - state.elapsed) / .55));
        drawBalanceCrystalShape(0, 0, 9, "#ff8fc1");
        ctx.restore();
        return;
      }
      const x = centerX + crystal.offset * halfLength * Math.cos(beam.angle);
      const y = centerY + crystal.offset * halfLength * Math.sin(beam.angle);
      ctx.save();
      ctx.translate(x, y - 10);
      ctx.rotate(beam.angle);
      drawBalanceCrystalShape(0, 0, 9, PALETTE[crystal.index].hex);
      ctx.restore();
    });
  }

  function drawBalanceCrystalShape(x, y, size, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size * .72, y - size * .2);
    ctx.lineTo(x + size * .45, y + size);
    ctx.lineTo(x - size * .5, y + size * .65);
    ctx.lineTo(x - size * .8, y - size * .3);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,.72)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.lineTo(x - size * .08, y + size * .18);
    ctx.lineTo(x + size * .45, y + size);
    ctx.stroke();
    ctx.restore();
  }

  function drawPredator(predator, time) {
    const x = predator.x * state.width;
    const y = predator.y;
    const proximity = Math.max(0, 1 - Math.abs(state.player.x - x) / (state.width * .32));
    const reveal = .045 + proximity * .24 + (predator.attackTime > 0 ? .25 : 0);
    const pulse = .65 + (Math.sin(time * 7 + predator.phase) + 1) * .17;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(predator.direction, 1);
    ctx.globalAlpha = reveal;
    ctx.fillStyle = "#07110f";
    ctx.beginPath();
    ctx.ellipse(0, 2, 18, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(10, -5, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#101c18";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, 5);
    ctx.lineTo(-17, 11 + Math.sin(time * 10 + predator.phase) * 2);
    ctx.moveTo(4, 6);
    ctx.lineTo(1, 12 - Math.sin(time * 10 + predator.phase) * 2);
    ctx.stroke();

    ctx.globalAlpha = .8 + pulse * .2;
    ctx.fillStyle = "#fbff9c";
    ctx.shadowColor = "#fff37a";
    ctx.shadowBlur = 9 + pulse * 8;
    ctx.beginPath();
    ctx.ellipse(13, -7, 2.4, 1.6, 0, 0, Math.PI * 2);
    ctx.ellipse(7, -7, 2.4, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
    if (predator.attackTime > 0) {
      ctx.strokeStyle = "rgba(255, 100, 124, .78)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(7, -2, 17 + pulse * 3, -.8, .8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCheckpoint(checkpoint, time) {
    const x = checkpoint.x * state.width;
    const y = groundSurface() - 4;
    const glow = .5 + (Math.sin(time * 3 + checkpoint.index) + 1) * .18;
    ctx.save();
    ctx.strokeStyle = checkpoint.active ? `rgba(125, 255, 159, ${glow})` : "rgba(194, 215, 187, .35)";
    ctx.fillStyle = checkpoint.active ? "rgba(125, 255, 159, .55)" : "rgba(130, 151, 129, .35)";
    ctx.shadowColor = checkpoint.active ? "#7dff9f" : "transparent";
    ctx.shadowBlur = checkpoint.active ? 13 : 0;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 23);
    ctx.lineTo(x + 11, y - 17);
    ctx.lineTo(x, y - 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 24, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawExitGate(time) {
    const gate = state.scene.exitGate;
    const x = gate.x * state.width;
    const y = gate.y * state.height;
    const open = canExitLevel();
    const pulse = .7 + (Math.sin(time * 4) + 1) * .15;
    const color = open ? "#7dff9f" : "#b6c1a8";
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.fillStyle = `rgba(9, 24, 18, ${open ? .3 : .78})`;
    ctx.shadowColor = color;
    ctx.shadowBlur = open ? 14 * pulse : 3;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-18, 25);
    ctx.lineTo(-18, -13);
    ctx.quadraticCurveTo(0, -39, 18, -13);
    ctx.lineTo(18, 25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-10, 25);
    ctx.lineTo(-10, -12);
    ctx.quadraticCurveTo(0, -27, 10, -12);
    ctx.lineTo(10, 25);
    ctx.stroke();
    if (!open) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -9);
      ctx.lineTo(12, 12);
      ctx.moveTo(12, -9);
      ctx.lineTo(-12, 12);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    ctx.font = "7px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(open ? "EXIT OPEN" : "LOCKED", 0, -43);
    ctx.restore();
  }

  function drawDevourer(time) {
    const boss = state.scene && state.scene.boss;
    if (!boss) return;
    const x = boss.x * state.width;
    const y = boss.y * state.height;
    const pulse = .75 + (Math.sin(time * 5) + 1) * .17;
    const telegraph = boss.mode === "telegraph";
    const alpha = boss.defeated ? Math.max(0, 1 - boss.victoryTime / 1.8) : .88;

    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = boss.hitFlash > 0 ? "#fff0f5" : "#090711";
    ctx.shadowColor = telegraph ? "#ff285d" : "#9b1c67";
    ctx.shadowBlur = telegraph ? 35 + pulse * 18 : 20 + pulse * 12;
    ctx.beginPath();
    ctx.moveTo(-25, -5);
    ctx.bezierCurveTo(-75, -48, -104, -15, -85, 23);
    ctx.lineTo(-45, 17);
    ctx.quadraticCurveTo(-35, 44, 0, 35);
    ctx.quadraticCurveTo(35, 44, 45, 17);
    ctx.lineTo(85, 23);
    ctx.bezierCurveTo(104, -15, 75, -48, 25, -5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = boss.hitFlash > 0 ? "#ffffff" : "#170c20";
    ctx.beginPath();
    ctx.ellipse(0, 1, 38, 31, 0, 0, Math.PI * 2);
    ctx.fill();

    const eyeColor = telegraph ? "#fff2a1" : PALETTE[boss.weakness].hex;
    ctx.fillStyle = eyeColor;
    ctx.shadowColor = eyeColor;
    ctx.shadowBlur = 18 + pulse * 17;
    ctx.beginPath();
    ctx.ellipse(-13, -5, 5 + pulse, 3.2 + pulse * .3, -.15, 0, Math.PI * 2);
    ctx.ellipse(13, -5, 5 + pulse, 3.2 + pulse * .3, .15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ff3975";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12, 16);
    ctx.quadraticCurveTo(0, 23 + Math.sin(time * 9) * 2, 12, 16);
    ctx.stroke();
    ctx.restore();

    if (boss.defeated && boss.victoryTime < 2.4) {
      ctx.save();
      const progress = boss.victoryTime / 2.4;
      ctx.globalAlpha = 1 - progress;
      ctx.strokeStyle = "#fff2a1";
      ctx.shadowColor = "#ff69a9";
      ctx.shadowBlur = 20;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 22 + progress * 92, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i += 1) {
        const angle = time * 1.4 + i * Math.PI / 6;
        const radius = 18 + progress * 82;
        ctx.fillStyle = PALETTE[i % PALETTE.length].hex;
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawPigmentBolts() {
    for (const bolt of state.bolts) {
      const pigment = PALETTE[bolt.hue];
      ctx.save();
      ctx.strokeStyle = `rgba(${pigment.rgb}, .72)`;
      ctx.fillStyle = pigment.hex;
      ctx.shadowColor = pigment.hex;
      ctx.shadowBlur = 12;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bolt.x - bolt.vx * .035, bolt.y - bolt.vy * .035);
      ctx.lineTo(bolt.x, bolt.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bolt.x, bolt.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawAmbientParticles(time) {
    if (!state.scene) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const mote of state.scene.motes) {
      const drift = Math.sin(time * mote.speed + mote.phase);
      const x = mote.x * state.width + drift * 13 + (state.width / 2 - state.player.x) * .025;
      const y = ((mote.y * state.height - time * mote.speed * 8) % state.height + state.height) % state.height;
      const alpha = .22 + (Math.sin(time * 1.8 + mote.phase) + 1) * .28;
      const pigment = PALETTE[mote.hue];
      ctx.fillStyle = `rgba(${pigment.rgb}, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, mote.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawJungle(time) {
    if (!state.scene) return;
    const byDepth = (a, b) => a.depth - b.depth;
    for (const tree of state.scene.trees.filter((item) => item.depth < .3).sort(byDepth)) {
      drawTree(tree, time);
    }
    for (const network of state.scene.networks) drawNetwork(network, time);
    for (const vine of state.scene.vines.filter((item) => item.depth < .73)) {
      drawVine(vine, time);
    }
    for (const platform of state.scene.platforms.filter((item) => item.depth < .62)) {
      drawPlatform(platform, time);
    }
    for (const crystal of state.scene.crystals) drawCrystal(crystal, time);
    for (const kiln of state.scene.kilns) drawKiln(kiln, time);
    for (const plant of state.scene.plants) drawGlowPlant(plant, time);
    for (const platform of state.scene.platforms.filter((item) => item.depth >= .62)) {
      drawPlatform(platform, time);
    }
    for (const vine of state.scene.vines.filter((item) => item.depth >= .73)) {
      drawVine(vine, time);
    }
    for (const tree of state.scene.trees.filter((item) => item.depth >= .3).sort(byDepth)) {
      drawTree(tree, time);
    }
    drawPit();
    for (const checkpoint of state.scene.checkpoints) drawCheckpoint(checkpoint, time);
    for (const predator of state.scene.predators) drawPredator(predator, time);
    drawExitGate(time);
    drawBeam(time);
    drawAmbientParticles(time);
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
    const player = state.player;
    const { x, y, radius, facing } = player;
    const pigment = PALETTE[state.pigment];
    const walking = player.animationState === "walk";
    const jumping = player.animationState === "jump";
    const stride = Math.sin(time * 13);
    const breath = jumping ? -1.5 : walking ? Math.abs(stride) * 2.2 : Math.sin(time * 2.8) * 1.2;
    const tilt = jumping ? Math.max(-.12, Math.min(.13, player.vy / 1800)) : walking ? stride * .035 : 0;
    const pulse = jumping ? (player.vy < 0 ? 1.05 : .96) : 1 + Math.sin(time * 3) * .025;
    const tailSway = jumping ? -radius * .27 : Math.sin(time * (walking ? 9 : 2.3)) * radius * (walking ? .22 : .12);

    ctx.save();
    ctx.translate(x, y + breath);
    ctx.scale(facing, 1);
    ctx.rotate(tilt);
    ctx.scale(pulse, jumping && player.vy < 0 ? .96 : 1);
    if (state.elapsed < player.invulnerableUntil && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = .45;
    if (player.damageFlash > 0) {
      ctx.fillStyle = `rgba(255, 75, 110, ${player.damageFlash * .35})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 1.65, radius * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = pigment.hex;
    ctx.shadowColor = pigment.hex;
    ctx.shadowBlur = 8;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-radius * .72, radius * .28);
    ctx.bezierCurveTo(-radius * 1.8, radius * .45 + tailSway, -radius * 1.65, -radius * .8 + tailSway, -radius * 2.1, -radius * .62 + tailSway);
    ctx.bezierCurveTo(-radius * 2.65, -radius * .38 + tailSway, -radius * 2.15, radius * .62 + tailSway, -radius * 1.5, radius * .37);
    ctx.stroke();

    const bodyGradient = ctx.createRadialGradient(-4, -7, 1, 0, 0, radius * 1.4);
    bodyGradient.addColorStop(0, "#f5fff5");
    bodyGradient.addColorStop(.28, pigment.hex);
    bodyGradient.addColorStop(1, `rgba(${pigment.rgb}, .72)`);
    ctx.fillStyle = bodyGradient;
    ctx.beginPath();
    ctx.ellipse(0, breath, radius * 1.03, radius * .77, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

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
      const step = jumping ? -4 : walking ? Math.sin(time * 13 + i * 1.8) * 3.5 : Math.sin(time * 2.4 + i) * .8;
      ctx.beginPath();
      ctx.moveTo(legX, radius * .49);
      ctx.lineTo(legX - 2 + step, radius * .79 + step);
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

  function draw(time) {
    if (!state.width || !state.height) return;
    ctx.save();
    const boss = state.scene && state.scene.boss;
    const shake = boss && boss.mode === "charge" && !boss.defeated
      ? 4
      : state.player.damageFlash > 0 ? state.player.damageFlash * 7 : 0;
    if (shake) ctx.translate(Math.sin(time * 82) * shake, Math.cos(time * 64) * shake * .75);
    drawBackground(time);
    if (boss) {
      ctx.fillStyle = "rgba(10, 4, 17, .35)";
      ctx.fillRect(0, 0, state.width, state.height);
    }
    drawJungle(time);
    drawDevourer(time);
    drawPigmentBolts();
    for (const orb of state.orbs) drawOrb(orb, time);
    drawParticles();
    drawPlayer(time);
    ctx.restore();
  }

  function frame(timestamp) {
    const delta = Math.min((timestamp - state.lastFrame) / 1000, .05);
    state.lastFrame = timestamp;
    if (state.mode !== "paused") state.visualTime = state.animationsOn ? timestamp / 1000 : 0;
    if (state.mode === "playing") update(delta);
    draw(state.visualTime);
    window.requestAnimationFrame(frame);
  }

  function getAudioContext() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    if (!state.audio) state.audio = new AudioContext();
    if (state.audio.state === "suspended") state.audio.resume();
    return state.audio;
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
        soundOn: state.soundOn,
        animationsOn: state.animationsOn,
      }));
    } catch (error) {
      console.warn("Game settings could not be saved to local storage.", error);
    }
  }

  function saveBestScores() {
    try {
      window.localStorage.setItem(SCORES_STORAGE_KEY, JSON.stringify(state.bestScores));
    } catch (error) {
      console.warn("Best scores could not be saved to local storage.", error);
    }
  }

  function startMusic() {
    if (!state.soundOn || state.musicVoices.length) return;
    const audio = getAudioContext();
    if (!audio) return;
    const bus = audio.createGain();
    bus.gain.value = .2;
    bus.connect(audio.destination);
    state.musicBus = bus;
    for (const [frequency, type] of [[110, "sine"], [164.81, "triangle"]]) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.value = .12;
      oscillator.connect(gain);
      gain.connect(bus);
      oscillator.start();
      state.musicVoices.push(oscillator);
    }

    const notes = [220, 261.63, 293.66, 349.23, 392, 349.23, 293.66, 261.63];
    state.musicTimer = window.setInterval(() => {
      if (!state.soundOn || !state.audio) return;
      const note = audio.createOscillator();
      const gain = audio.createGain();
      const now = audio.currentTime;
      note.type = "sine";
      note.frequency.value = notes[state.musicIndex % notes.length];
      state.musicIndex += 1;
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.055, now + .06);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .52);
      note.connect(gain);
      gain.connect(bus);
      note.start(now);
      note.stop(now + .54);
    }, 560);
  }

  function stopMusic() {
    if (state.musicTimer) window.clearInterval(state.musicTimer);
    state.musicTimer = 0;
    state.musicVoices.forEach((voice) => {
      voice.stop();
      voice.disconnect();
    });
    state.musicVoices = [];
    if (state.musicBus) {
      state.musicBus.disconnect();
      state.musicBus = null;
    }
  }

  function playTone(frequency, duration) {
    if (!state.soundOn) return;
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.035, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + duration);
  }

  function bindControls() {
    updateLevelCards();
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape" || event.code === "KeyP") {
        event.preventDefault();
        if (state.mode === "playing") pauseGame();
        else if (state.mode === "paused") resumeGame();
        else if (event.code === "Escape" && (state.mode === "finished" || !menuScreen.hidden)) showMenu("home");
        return;
      }
      if (state.mode === "paused") return;
      if (state.mode !== "playing" && event.code !== "Enter") return;
      const direction = MOVE_KEYS[event.code];
      if (direction) {
        event.preventDefault();
        state.keys.add(direction);
      }
      const nearbyKiln = nearestKiln();
      const tuningKiln = state.mode === "playing" && nearbyKiln && nearbyKiln.distance <= KILN_RANGE;
      if (event.code === "KeyW") {
        event.preventDefault();
        if (tuningKiln) state.keys.add("heat");
        else if (!event.repeat) state.player.jumpQueued = true;
      } else if (event.code === "KeyS") {
        if (tuningKiln) {
          event.preventDefault();
          state.keys.add("cool");
        }
      }
      if (JUMP_KEYS.has(event.code)) {
        event.preventDefault();
        if (!event.repeat) state.player.jumpQueued = true;
      }
      if (event.repeat) return;
      if (event.code === "Space") {
        return;
      } else if (event.code === "KeyE") {
        shiftPigment(state.pigment + 1);
      } else if (event.code === "KeyF") {
        activateNearbyFeature();
      } else if (event.code === "KeyJ" || event.code === "KeyX") {
        firePigmentBolt();
      } else if (event.code === "Digit1") {
        shiftPigment(0);
      } else if (event.code === "Digit2") {
        shiftPigment(1);
      } else if (event.code === "Digit3") {
        shiftPigment(2);
      } else if (event.code === "Enter" && state.mode !== "playing") {
        startRound(1);
      }
    });

    window.addEventListener("keyup", (event) => {
      const direction = MOVE_KEYS[event.code];
      if (direction) state.keys.delete(direction);
      if (event.code === "KeyW") state.keys.delete("heat");
      if (event.code === "KeyS") state.keys.delete("cool");
    });
    window.addEventListener("blur", () => {
      state.keys.clear();
      state.player.jumpQueued = false;
    });
    window.addEventListener("resize", resizeCanvas);

    document.querySelectorAll("[data-direction]").forEach((button) => {
      const direction = button.dataset.direction;
      const release = () => {
        if (direction !== "up") state.keys.delete(direction);
      };
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        if (direction === "up") state.player.jumpQueued = true;
        else state.keys.add(direction);
      });
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
    });

    document.querySelector("#start-button").addEventListener("click", () => startRound(state.level));
    document.querySelector("#replay-button").addEventListener("click", () => startRound(state.level));
    document.querySelector("#next-level-button").addEventListener("click", () => startRound(Math.min(3, state.level + 1)));
    pauseToggle.addEventListener("click", () => {
      if (state.mode === "paused") resumeGame();
      else pauseGame();
    });
    document.querySelector("#resume-button").addEventListener("click", resumeGame);
    document.querySelector("#pause-restart").addEventListener("click", () => startRound(state.level));
    document.querySelector("#pause-menu").addEventListener("click", () => showMenu("home"));
    document.querySelector("#touch-shift").addEventListener("click", () => shiftPigment(state.pigment + 1));
    document.querySelector("#touch-attune").addEventListener("click", activateNearbyFeature);
    touchAttack.addEventListener("click", firePigmentBolt);
    for (const [id, control] of [["touch-heat", "heat"], ["touch-cool", "cool"]]) {
      const button = document.querySelector(`#${id}`);
      const release = () => state.keys.delete(control);
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        state.keys.add(control);
      });
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
    }
    const setSound = (enabled) => {
      state.soundOn = enabled;
      saveSettings();
      soundToggle.setAttribute("aria-pressed", String(enabled));
      soundToggle.querySelector(".sound-label").textContent = enabled ? "SOUND ON" : "SOUND OFF";
      const menuSoundToggle = document.querySelector("#menu-sound-toggle");
      menuSoundToggle.setAttribute("aria-pressed", String(enabled));
      menuSoundToggle.classList.toggle("is-on", enabled);
      menuSoundToggle.querySelector("b").textContent = enabled ? "ON" : "OFF";
      if (enabled) {
        startMusic();
        playTone(520, .08);
      } else {
        stopMusic();
      }
    };

    const menuSoundToggle = document.querySelector("#menu-sound-toggle");
    const motionToggle = document.querySelector("#motion-toggle");
    soundToggle.setAttribute("aria-pressed", String(state.soundOn));
    soundToggle.querySelector(".sound-label").textContent = state.soundOn ? "SOUND ON" : "SOUND OFF";
    menuSoundToggle.setAttribute("aria-pressed", String(state.soundOn));
    menuSoundToggle.classList.toggle("is-on", state.soundOn);
    menuSoundToggle.querySelector("b").textContent = state.soundOn ? "ON" : "OFF";
    motionToggle.setAttribute("aria-pressed", String(state.animationsOn));
    motionToggle.classList.toggle("is-on", state.animationsOn);
    motionToggle.querySelector("b").textContent = state.animationsOn ? "ON" : "OFF";
    document.body.classList.toggle("no-jungle-motion", !state.animationsOn);

    soundToggle.addEventListener("click", () => setSound(!state.soundOn));
    menuSoundToggle.addEventListener("click", () => setSound(!state.soundOn));

    motionToggle.addEventListener("click", (event) => {
      const toggle = event.currentTarget;
      const enabled = toggle.getAttribute("aria-pressed") !== "true";
      state.animationsOn = enabled;
      saveSettings();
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
        updateLevelCards();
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

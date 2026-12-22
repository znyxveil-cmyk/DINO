(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const highScoreEl = document.getElementById("high-score");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const startBtn = document.getElementById("start-btn");
  const jumpBtn = document.getElementById("jump-btn");
  const duckBtn = document.getElementById("duck-btn");
  const muteBtn = document.getElementById("mute-btn");

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const GROUND_Y = HEIGHT - 42;
  const GRAVITY = 2100;
  const JUMP_VELOCITY = -720;
  const STORAGE_KEY = "dino_runner_high_score_v1";

  let audioCtx = null;
  let muted = false;

  const state = {
    mode: "idle", // "idle" | "playing" | "gameover"
    speed: 360,
    score: 0,
    highScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
    elapsed: 0,
    lastTime: 0,
    spawnTimer: 1.1,
    groundOffset: 0,
    dayNight: 0,
    obstacles: [],
    clouds: [],
    particles: [],
  };

  const dino = {
    x: 84,
    y: GROUND_Y,
    width: 44,
    height: 48,
    duckHeight: 28,
    duckWidth: 56,
    vy: 0,
    grounded: true,
    ducking: false,
    runTimer: 0,
  };

  function padScore(value) {
    return String(Math.floor(value)).padStart(5, "0");
  }

  function updateScoreUI() {
    scoreEl.textContent = padScore(state.score);
    highScoreEl.textContent = padScore(state.highScore);
  }

  function ensureAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "square", volume = 0.05, endFreq = null) {
    const ac = ensureAudio();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, ac.currentTime + duration);
    }
    gain.gain.setValueAtTime(volume, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + duration);
  }

  function seedClouds() {
    state.clouds = [
      { x: 180, y: 58, scale: 1.0, speed: 22 },
      { x: 520, y: 42, scale: 0.85, speed: 18 },
      { x: 820, y: 72, scale: 1.15, speed: 25 },
    ];
  }

  function resetGame() {
    state.mode = "playing";
    state.speed = 360;
    state.score = 0;
    state.elapsed = 0;
    state.spawnTimer = 1.0;
    state.groundOffset = 0;
    state.obstacles = [];
    state.particles = [];
    seedClouds();

    dino.y = GROUND_Y;
    dino.vy = 0;
    dino.grounded = true;
    dino.ducking = false;
    dino.runTimer = 0;

    overlay.classList.add("hidden");
    updateScoreUI();
  }

  function gameOver() {
    state.mode = "gameover";
    if (state.score > state.highScore) {
      state.highScore = Math.floor(state.score);
      localStorage.setItem(STORAGE_KEY, String(state.highScore));
    }
    updateScoreUI();
    playTone(190, 0.22, "sawtooth", 0.06, 95);

    overlayTitle.textContent = "Game Over";
    overlaySubtitle.textContent = `Score: ${padScore(state.score)} • Best: ${padScore(state.highScore)}`;
    startBtn.textContent = "Play Again";
    overlay.classList.remove("hidden");
  }

  function jump() {
    if (state.mode !== "playing") {
      resetGame();
      return;
    }
    if (dino.grounded) {
      dino.vy = JUMP_VELOCITY;
      dino.grounded = false;
      playTone(520, 0.09, "square", 0.04, 780);
      for (let i = 0; i < 6; i++) {
        state.particles.push({
          x: dino.x + 10 + Math.random() * 18,
          y: GROUND_Y,
          vx: -60 - Math.random() * 90,
          vy: -40 - Math.random() * 80,
          life: 0.3 + Math.random() * 0.2,
          size: 2 + Math.random() * 2,
        });
      }
    }
  }

  function setDuck(active) {
    dino.ducking = active;
    if (active && !dino.grounded && dino.vy < 420) {
      dino.vy = 420;
    }
  }

  function spawnObstacle() {
    const canSpawnBird = state.score >= 180;
    if (canSpawnBird && Math.random() < 0.28) {
      const levels = [GROUND_Y - 12, GROUND_Y - 40, GROUND_Y - 68];
      const y = levels[Math.floor(Math.random() * levels.length)];
      state.obstacles.push({
        type: "bird",
        x: WIDTH + 40,
        y,
        width: 46,
        height: 28,
        flap: 0,
      });
      return;
    }

    const variants = [
      { width: 22, height: 42 },
      { width: 38, height: 46 },
      { width: 52, height: 38 },
      { width: 26, height: 54 },
    ];
    const v = variants[Math.floor(Math.random() * variants.length)];
    state.obstacles.push({
      type: "cactus",
      x: WIDTH + 30,
      y: GROUND_Y,
      width: v.width,
      height: v.height,
    });
  }

  function getDinoHitbox() {
    const isDuck = dino.ducking && dino.grounded;
    const w = isDuck ? dino.duckWidth : dino.width;
    const h = isDuck ? dino.duckHeight : dino.height;
    return {
      x: dino.x + 8,
      y: dino.y - h + 6,
      w: w - 16,
      h: h - 10,
    };
  }

  function getObstacleHitbox(ob) {
    if (ob.type === "bird") {
      return {
        x: ob.x + 6,
        y: ob.y - ob.height + 6,
        w: ob.width - 12,
        h: ob.height - 12,
      };
    }
    return {
      x: ob.x + 4,
      y: ob.y - ob.height + 4,
      w: ob.width - 8,
      h: ob.height - 6,
    };
  }

  function intersects(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function update(dt) {
    if (state.mode !== "playing") return;

    state.elapsed += dt;
    const prevMilestone = Math.floor(state.score / 100);
    state.score += dt * (state.speed / 36);
    const currMilestone = Math.floor(state.score / 100);
    if (currMilestone > prevMilestone && currMilestone > 0) {
      playTone(880, 0.08, "triangle", 0.05);
      setTimeout(() => playTone(1174, 0.12, "triangle", 0.05), 85);
    }

    state.speed = Math.min(820, 360 + state.score * 0.42);
    state.groundOffset = (state.groundOffset + state.speed * dt) % 48;

    // Dino physics
    dino.vy += GRAVITY * dt;
    dino.y += dino.vy * dt;
    if (dino.y >= GROUND_Y) {
      dino.y = GROUND_Y;
      dino.vy = 0;
      dino.grounded = true;
    }
    dino.runTimer += dt * (state.speed / 320);

    // Clouds
    for (const c of state.clouds) {
      c.x -= c.speed * dt;
      if (c.x < -90) {
        c.x = WIDTH + 70 + Math.random() * 80;
        c.y = 36 + Math.random() * 58;
      }
    }

    // Spawning
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnObstacle();
      const baseGap = Math.max(0.62, 1.38 - (state.speed - 360) / 700);
      state.spawnTimer = baseGap + Math.random() * 0.55;
    }

    // Obstacles & collision
    const dBox = getDinoHitbox();
    for (let i = state.obstacles.length - 1; i >= 0; i--) {
      const ob = state.obstacles[i];
      ob.x -= state.speed * dt;
      if (ob.type === "bird") {
        ob.flap += dt * 9;
      }
      if (intersects(dBox, getObstacleHitbox(ob))) {
        gameOver();
        return;
      }
      if (ob.x + ob.width < -20) {
        state.obstacles.splice(i, 1);
      }
    }

    // Dust particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    updateScoreUI();
  }

  function drawCloud(c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale, c.scale);
    ctx.fillStyle = "#e7e7e2";
    ctx.beginPath();
    ctx.roundRect(-24, -8, 48, 16, 8);
    ctx.arc(-10, -8, 10, 0, Math.PI * 2);
    ctx.arc(8, -11, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawGround() {
    ctx.strokeStyle = "#535353";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    ctx.lineTo(WIDTH, GROUND_Y);
    ctx.stroke();

    ctx.fillStyle = "#9b9b95";
    for (let x = -state.groundOffset; x < WIDTH; x += 48) {
      ctx.fillRect(x, GROUND_Y + 8, 12, 2);
      ctx.fillRect(x + 22, GROUND_Y + 14, 6, 2);
      ctx.fillRect(x + 36, GROUND_Y + 10, 8, 2);
    }
  }

  function drawDino() {
    const isDuck = dino.ducking && dino.grounded;
    ctx.save();
    ctx.translate(dino.x, dino.y);
    ctx.fillStyle = "#2b2f33";

    if (isDuck) {
      // Body & head flattened
      ctx.fillRect(4, -22, 46, 16);
      ctx.fillRect(36, -26, 20, 14);
      ctx.fillRect(0, -18, 8, 8); // tail
      // Eye
      ctx.fillStyle = "#fafaf8";
      ctx.fillRect(46, -23, 3, 3);
      // Legs
      ctx.fillStyle = "#2b2f33";
      const legA = Math.sin(dino.runTimer * 18) > 0 ? 0 : 4;
      const legB = legA === 0 ? 4 : 0;
      ctx.fillRect(14, -6, 6, 6 - legA * 0.5);
      ctx.fillRect(28, -6, 6, 6 - legB * 0.5);
    } else {
      // Tail
      ctx.fillRect(0, -28, 10, 10);
      ctx.fillRect(-4, -32, 6, 6);
      // Torso
      ctx.fillRect(8, -32, 24, 22);
      // Head
      ctx.fillRect(18, -48, 26, 18);
      // Snout notch & eye
      ctx.fillStyle = "#fafaf8";
      ctx.fillRect(34, -44, 4, 4);
      // Arm
      ctx.fillStyle = "#2b2f33";
      ctx.fillRect(30, -24, 8, 4);
      // Legs
      const step = dino.grounded && state.mode === "playing" ? Math.sin(dino.runTimer * 18) : 0;
      const leftH = step > 0 ? 6 : 10;
      const rightH = step > 0 ? 10 : 6;
      ctx.fillRect(12, -10, 6, leftH);
      ctx.fillRect(22, -10, 6, rightH);
    }
    ctx.restore();
  }

  function drawCactus(ob) {
    ctx.save();
    ctx.fillStyle = "#2f855a";
    const x = ob.x;
    const baseY = ob.y;
    const count = ob.width > 42 ? 3 : ob.width > 30 ? 2 : 1;
    const stemW = Math.max(10, Math.floor((ob.width - (count - 1) * 6) / count));

    for (let i = 0; i < count; i++) {
      const sx = x + i * (stemW + 6);
      const h = ob.height - (i % 2 === 1 ? 8 : 0);
      ctx.beginPath();
      ctx.roundRect(sx, baseY - h, stemW, h, 4);
      ctx.fill();
      // Arms
      ctx.fillRect(sx - 4, baseY - h * 0.65, 4, 10);
      ctx.fillRect(sx + stemW, baseY - h * 0.5, 4, 10);
    }
    ctx.restore();
  }

  function drawBird(ob) {
    ctx.save();
    ctx.translate(ob.x, ob.y);
    ctx.fillStyle = "#3f464e";
    // Body
    ctx.fillRect(8, -16, 26, 10);
    // Beak
    ctx.fillRect(0, -13, 10, 4);
    // Tail
    ctx.fillRect(34, -14, 10, 4);
    // Wings
    const wingUp = Math.sin(ob.flap) > 0;
    if (wingUp) {
      ctx.fillRect(14, -26, 12, 10);
    } else {
      ctx.fillRect(14, -6, 12, 10);
    }
    // Eye
    ctx.fillStyle = "#fafaf8";
    ctx.fillRect(11, -14, 3, 3);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#fafaf8";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    for (const c of state.clouds) drawCloud(c);
    drawGround();

    for (const p of state.particles) {
      ctx.fillStyle = `rgba(83, 83, 83, ${Math.max(0, p.life * 2)})`;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }

    for (const ob of state.obstacles) {
      if (ob.type === "bird") drawBird(ob);
      else drawCactus(ob);
    }

    drawDino();
  }

  function loop(timestamp) {
    if (!state.lastTime) state.lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - state.lastTime) / 1000);
    state.lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Event listeners
  startBtn.addEventListener("click", resetGame);

  window.addEventListener("keydown", (e) => {
    if (["Space", "ArrowUp", "KeyW"].includes(e.code)) {
      e.preventDefault();
      jump();
    } else if (["ArrowDown", "KeyS"].includes(e.code)) {
      e.preventDefault();
      setDuck(true);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (["ArrowDown", "KeyS"].includes(e.code)) {
      setDuck(false);
    }
  });

  canvas.addEventListener("pointerdown", () => {
    jump();
  });

  jumpBtn.addEventListener("click", jump);
  duckBtn.addEventListener("pointerdown", () => setDuck(true));
  duckBtn.addEventListener("pointerup", () => setDuck(false));
  duckBtn.addEventListener("pointerleave", () => setDuck(false));

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.setAttribute("aria-pressed", String(muted));
    muteBtn.textContent = muted ? "Sound: Off" : "Sound: On";
  });

  // Initial render
  seedClouds();
  updateScoreUI();
  render();
  requestAnimationFrame(loop);
})();

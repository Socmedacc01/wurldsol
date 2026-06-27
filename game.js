// ============================================================
// GLOBE DODGE - Core Game Logic
// ============================================================

(function () {
  'use strict';

  // ---------- Canvas Setup ----------
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  let DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  let W = 0, H = 0;

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- UI Elements ----------
  const startScreen = document.getElementById('startScreen');
  const gameOverScreen = document.getElementById('gameOverScreen');
  const hud = document.getElementById('hud');
  const liveScoreEl = document.getElementById('liveScore');
  const liveBestEl = document.getElementById('liveBest');
  const menuBestEl = document.getElementById('menuBest');
  const finalScoreEl = document.getElementById('finalScore');
  const gameOverBestEl = document.getElementById('gameOverBest');
  const finalTimeEl = document.getElementById('finalTime');
  const startBtn = document.getElementById('startBtn');
  const retryBtn = document.getElementById('retryBtn');
  const flashWarning = document.getElementById('flashWarning');

  // ---------- Game State ----------
  const STORAGE_KEY = 'globeDodge_best';
  let best = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
  if (isNaN(best)) best = 0;
  menuBestEl.textContent = best;

  let state = 'menu'; // 'menu' | 'playing' | 'gameover'
  let score = 0;
  let elapsedMs = 0;
  let lastTime = 0;
  let animFrame = null;

  // Globe (player)
  const globe = {
    x: 0,
    y: 0,
    radius: 26,
    targetX: 0,
    targetY: 0,
    rotation: 0,
    squash: 1, // for subtle pulse/squash effect
  };

  // Pointer / drag state
  let pointerActive = false;
  let pointerOffsetX = 0;
  let pointerOffsetY = 0;

  // Planets pool
  let planets = [];
  let spawnTimer = 0;
  let spawnInterval = 1100; // ms, decreases over time

  // Difficulty scaling
  let difficultyTime = 0;

  // Starfield background (decorative, cheap to render)
  let stars = [];

  function initStars() {
    stars = [];
    const count = 90;
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.6 + 0.4,
        twinkleSpeed: Math.random() * 0.002 + 0.0006,
        twinklePhase: Math.random() * Math.PI * 2,
        baseAlpha: Math.random() * 0.5 + 0.3,
      });
    }
  }

  // ---------- Planet Definitions ----------
  // Each planet type has a color palette and a "ring" flag for visual variety
  const PLANET_TYPES = [
    { colors: ['#ff6b5b', '#c0392b'], ring: false },
    { colors: ['#5bc0ff', '#1f6fb2'], ring: false },
    { colors: ['#ffd95b', '#c98f1a'], ring: true },
    { colors: ['#9b5bff', '#5a2ea6'], ring: false },
    { colors: ['#5bffb0', '#1f9e6e'], ring: false },
    { colors: ['#ff9f5b', '#c2600f'], ring: true },
    { colors: ['#ff5bd6', '#a0218f'], ring: false },
  ];

  function spawnPlanet() {
    const type = PLANET_TYPES[Math.floor(Math.random() * PLANET_TYPES.length)];
    const radius = 18 + Math.random() * 30;

    // Decide spawn edge: planets come from all 4 sides for variety,
    // weighted toward top since that reads most naturally as "falling".
    const edgeRoll = Math.random();
    let x, y, vx, vy;

    const speedBase = 70 + difficultySpeedBonus(); // px/sec base
    const speed = speedBase + Math.random() * 60;

    if (edgeRoll < 0.55) {
      // from top
      x = Math.random() * W;
      y = -radius - 10;
      const targetX = Math.random() * W;
      // Drift is scaled to a fixed fall duration (~3s at base speed) instead of
      // raw pixel distance, so wide screens don't produce runaway sideways speed.
      const fallFrames = (H + radius * 2) / (speed / 60);
      vx = (targetX - x) / fallFrames;
      vy = speed / 60;
    } else if (edgeRoll < 0.75) {
      // from left
      x = -radius - 10;
      y = Math.random() * H * 0.8;
      vx = speed / 60;
      vy = (Math.random() - 0.3) * (speed / 90);
    } else if (edgeRoll < 0.95) {
      // from right
      x = W + radius + 10;
      y = Math.random() * H * 0.8;
      vx = -speed / 60;
      vy = (Math.random() - 0.3) * (speed / 90);
    } else {
      // rare: from bottom (keeps player honest, can't just sit low)
      x = Math.random() * W;
      y = H + radius + 10;
      const targetX = Math.random() * W;
      const riseFrames = (H + radius * 2) / (speed / 70);
      vx = (targetX - x) / riseFrames;
      vy = -speed / 70;
    }

    planets.push({
      x, y, vx, vy,
      radius,
      colors: type.colors,
      ring: type.ring,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.02,
      spawnTime: performance.now(),
      grazed: false,
    });
  }

  function difficultySpeedBonus() {
    // Increases planet speed gradually based on survival time (in ms).
    // Ramps over ~3 minutes instead of capping in the first minute, so the
    // endless mode keeps escalating meaningfully for a longer session.
    const seconds = difficultyTime / 1000;
    return Math.min(seconds * 1.1, 220);
  }

  function currentSpawnInterval() {
    const seconds = difficultyTime / 1000;
    const reduced = spawnInterval - seconds * 7.5;
    return Math.max(reduced, 260);
  }

  // ---------- Input Handling ----------
  function getPointerPos(e) {
    if (e.touches && e.touches.length > 0) {
      return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
    return { x: e.clientX, y: e.clientY };
  }

  function onPointerDown(e) {
    if (state !== 'playing') return;
    e.preventDefault();
    const pos = getPointerPos(e);
    pointerActive = true;
    pointerOffsetX = pos.x - globe.x;
    pointerOffsetY = pos.y - globe.y;
  }

  function onPointerMove(e) {
    if (state !== 'playing' || !pointerActive) return;
    e.preventDefault();
    const pos = getPointerPos(e);
    globe.targetX = pos.x - pointerOffsetX;
    globe.targetY = pos.y - pointerOffsetY;
  }

  function onPointerUp(e) {
    pointerActive = false;
  }

  canvas.addEventListener('touchstart', onPointerDown, { passive: false });
  canvas.addEventListener('touchmove', onPointerMove, { passive: false });
  canvas.addEventListener('touchend', onPointerUp, { passive: false });
  canvas.addEventListener('touchcancel', onPointerUp, { passive: false });
  canvas.addEventListener('mousedown', onPointerDown);
  canvas.addEventListener('mousemove', onPointerMove);
  canvas.addEventListener('mouseup', onPointerUp);
  canvas.addEventListener('mouseleave', onPointerUp);

  // ---------- Game Lifecycle ----------
  function startGame() {
    state = 'playing';
    score = 0;
    elapsedMs = 0;
    difficultyTime = 0;
    planets = [];
    spawnTimer = 0;
    gameoverFrameCount = 0;
    // Reset drag state: if the player's finger was still down when the
    // previous game ended (collision while dragging), pointerActive and
    // its offset would otherwise carry over and cause the globe to jump
    // to a wrong position the moment that same finger next moves.
    pointerActive = false;
    pointerOffsetX = 0;
    pointerOffsetY = 0;
    globe.x = W / 2;
    globe.y = H * 0.7;
    globe.targetX = globe.x;
    globe.targetY = globe.y;
    globe.rotation = 0;
    globe.squash = 1;

    startScreen.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    hud.classList.remove('hidden');
    liveScoreEl.textContent = '0';
    liveBestEl.textContent = 'BEST: ' + best;

    lastTime = performance.now();
    if (animFrame) cancelAnimationFrame(animFrame);
    animFrame = requestAnimationFrame(loop);
  }

  function endGame() {
    state = 'gameover';
    hud.classList.add('hidden');

    const finalScoreVal = Math.floor(score);
    const survivedSeconds = (elapsedMs / 1000).toFixed(1);

    if (finalScoreVal > best) {
      best = finalScoreVal;
      localStorage.setItem(STORAGE_KEY, String(best));
    }

    finalScoreEl.textContent = finalScoreVal;
    gameOverBestEl.textContent = best;
    finalTimeEl.textContent = survivedSeconds + 's';
    menuBestEl.textContent = best;

    gameOverScreen.classList.remove('hidden');

    // Notify Telegram WebApp wrapper if present (handled in telegram-bridge.js)
    if (window.GlobeDodgeBridge && typeof window.GlobeDodgeBridge.onGameOver === 'function') {
      window.GlobeDodgeBridge.onGameOver({
        score: finalScoreVal,
        survivedMs: Math.floor(elapsedMs),
      });
    }
  }

  startBtn.addEventListener('click', startGame);
  retryBtn.addEventListener('click', startGame);

  // ---------- Update Loop ----------
  function update(dt) {
    elapsedMs += dt;
    difficultyTime += dt;

    // Score increases with survival time (10 points per second), smoothly
    score += dt / 1000 * 10;

    // Smooth follow toward target (drag) position — eased movement
    const followStrength = 0.28;
    globe.x += (globe.targetX - globe.x) * followStrength;
    globe.y += (globe.targetY - globe.y) * followStrength;

    // Clamp globe within screen bounds
    globe.x = Math.max(globe.radius, Math.min(W - globe.radius, globe.x));
    globe.y = Math.max(globe.radius, Math.min(H - globe.radius, globe.y));

    globe.rotation += 0.01 + Math.abs(globe.targetX - globe.x) * 0.0006;

    // Spawn planets
    spawnTimer += dt;
    const interval = currentSpawnInterval();
    if (spawnTimer >= interval) {
      spawnTimer = 0;
      spawnPlanet();
      // Occasionally double-spawn at higher difficulty for extra challenge
      if (difficultyTime > 20000 && Math.random() < 0.3) {
        spawnPlanet();
      }
    }

    // Update planets
    for (let i = planets.length - 1; i >= 0; i--) {
      const p = planets[i];
      p.x += p.vx * (dt / 16.67);
      p.y += p.vy * (dt / 16.67);
      p.rotation += p.rotSpeed * (dt / 16.67);

      // Remove if far off-screen
      const margin = p.radius + 120;
      if (p.x < -margin || p.x > W + margin || p.y < -margin || p.y > H + margin) {
        planets.splice(i, 1);
        continue;
      }

      // Collision check (circle-circle)
      const dx = p.x - globe.x;
      const dy = p.y - globe.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const collideDist = p.radius + globe.radius - 4; // slight forgiveness margin

      if (dist < collideDist) {
        triggerGameOver();
        return;
      }

      // "Graze" detection for a little flash warning (near miss, adds tension)
      if (!p.grazed && dist < collideDist + 18) {
        p.grazed = true;
      }
    }
  }

  function triggerGameOver() {
    flashWarning.style.transition = 'opacity 0.1s';
    flashWarning.style.opacity = '1';
    setTimeout(() => {
      flashWarning.style.transition = 'opacity 0.4s';
      flashWarning.style.opacity = '0';
    }, 120);
    endGame();
  }

  // ---------- Render ----------
  function drawBackground(time) {
    // Deep space gradient
    const grad = ctx.createRadialGradient(W / 2, H * 0.3, 0, W / 2, H * 0.3, Math.max(W, H));
    grad.addColorStop(0, '#0c1130');
    grad.addColorStop(1, '#03040a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const s of stars) {
      const tw = 0.5 + 0.5 * Math.sin(time * s.twinkleSpeed + s.twinklePhase);
      ctx.globalAlpha = s.baseAlpha * tw;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlanet(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);

    // Soft glow
    ctx.shadowColor = p.colors[0];
    ctx.shadowBlur = 14;

    const grad = ctx.createRadialGradient(-p.radius * 0.3, -p.radius * 0.3, p.radius * 0.1, 0, 0, p.radius);
    grad.addColorStop(0, p.colors[0]);
    grad.addColorStop(1, p.colors[1]);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;

    // Surface texture: a couple of darker patches for a "planet" feel
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = p.colors[1];
    ctx.beginPath();
    ctx.ellipse(p.radius * 0.25, p.radius * 0.1, p.radius * 0.45, p.radius * 0.3, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Ring (for some planet types)
    if (p.ring) {
      ctx.save();
      ctx.rotate(0.5);
      ctx.scale(1, 0.32);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(2, p.radius * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 1.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawGlobe() {
    const { x, y, radius, rotation } = globe;

    ctx.save();
    ctx.translate(x, y);

    // Soft glow behind the flat icon for visibility against the starfield
    ctx.shadowColor = '#4a6cff';
    ctx.shadowBlur = 18;

    // Flat ocean color (no gradient — matches the flat-icon reference style)
    ctx.fillStyle = '#3d5fe0';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;

    // Clip to circle for continent drawing
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.rotate(rotation);

    // Organic continent blobs in flat green, drawn with bezier curves
    // for an irregular, hand-drawn coastline look (vs. plain ellipses).
    ctx.fillStyle = '#5a8a3c';

    // Main landmass (top-left sweeping down through center)
    ctx.beginPath();
    ctx.moveTo(-radius * 0.05, -radius * 1.1);
    ctx.bezierCurveTo(-radius * 0.35, -radius * 0.9, -radius * 0.5, -radius * 0.6, -radius * 0.55, -radius * 0.25);
    ctx.bezierCurveTo(-radius * 0.6, radius * 0.05, -radius * 0.45, radius * 0.15, -radius * 0.3, radius * 0.3);
    ctx.bezierCurveTo(-radius * 0.4, radius * 0.45, -radius * 0.25, radius * 0.55, -radius * 0.1, radius * 0.42);
    ctx.bezierCurveTo(0, radius * 0.32, radius * 0.05, radius * 0.4, radius * 0.02, radius * 0.55);
    ctx.bezierCurveTo(-radius * 0.05, radius * 0.7, radius * 0.1, radius * 0.85, radius * 0.25, radius * 1.0);
    ctx.bezierCurveTo(radius * 0.4, radius * 0.85, radius * 0.45, radius * 0.6, radius * 0.35, radius * 0.4);
    ctx.bezierCurveTo(radius * 0.25, radius * 0.25, radius * 0.3, radius * 0.15, radius * 0.45, radius * 0.18);
    ctx.bezierCurveTo(radius * 0.6, radius * 0.2, radius * 0.7, radius * 0.05, radius * 0.55, -radius * 0.1);
    ctx.bezierCurveTo(radius * 0.45, -radius * 0.2, radius * 0.5, -radius * 0.4, radius * 0.4, -radius * 0.6);
    ctx.bezierCurveTo(radius * 0.3, -radius * 0.85, radius * 0.15, -radius * 1.0, -radius * 0.05, -radius * 1.1);
    ctx.closePath();
    ctx.fill();

    // Secondary landmass (lower-right, like the reference's separate continent)
    ctx.beginPath();
    ctx.moveTo(radius * 0.42, radius * 0.45);
    ctx.bezierCurveTo(radius * 0.58, radius * 0.32, radius * 0.78, radius * 0.38, radius * 0.85, radius * 0.55);
    ctx.bezierCurveTo(radius * 0.92, radius * 0.7, radius * 0.8, radius * 0.88, radius * 0.6, radius * 0.88);
    ctx.bezierCurveTo(radius * 0.45, radius * 0.88, radius * 0.32, radius * 0.78, radius * 0.32, radius * 0.62);
    ctx.bezierCurveTo(radius * 0.32, radius * 0.55, radius * 0.36, radius * 0.49, radius * 0.42, radius * 0.45);
    ctx.closePath();
    ctx.fill();

    // Coastline detail strokes (thin dark lines along edges, like the reference)
    ctx.strokeStyle = 'rgba(20,30,15,0.35)';
    ctx.lineWidth = Math.max(1, radius * 0.04);
    ctx.stroke();

    ctx.restore();

    // Thick black outline (the defining trait of the reference icon style).
    // Drawn so its outer edge lands exactly on the ocean circle's edge —
    // stroking at (radius - lineWidth/2) keeps the whole ring inside radius,
    // avoiding any sliver of ocean/glow showing past the black line.
    const outlineWidth = Math.max(2.5, radius * 0.1);
    ctx.strokeStyle = '#0a0e1a';
    ctx.lineWidth = outlineWidth;
    ctx.beginPath();
    ctx.arc(0, 0, radius - outlineWidth / 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function render(time) {
    drawBackground(time);

    if (state === 'playing') {
      for (const p of planets) drawPlanet(p);
      drawGlobe();
    } else if (state === 'gameover') {
      for (const p of planets) drawPlanet(p);
      ctx.save();
      ctx.globalAlpha = 0.4;
      drawGlobe();
      ctx.restore();
    }
  }

  // ---------- Main Loop ----------
  let gameoverFrameCount = 0;
  const GAMEOVER_LINGER_FRAMES = 40; // ~0.6s of drifting planets after death, then freeze

  function loop(time) {
    const dt = Math.min(time - lastTime, 50); // clamp dt to avoid huge jumps on tab-switch
    lastTime = time;

    if (state === 'playing') {
      update(dt);
      liveScoreEl.textContent = Math.floor(score);
    } else if (state === 'gameover') {
      // Let planets drift briefly for visual continuity, then stop updating
      // entirely so the loop doesn't run forever in the background.
      if (gameoverFrameCount < GAMEOVER_LINGER_FRAMES) {
        for (const p of planets) {
          p.x += p.vx * (dt / 16.67);
          p.y += p.vy * (dt / 16.67);
          p.rotation += p.rotSpeed * (dt / 16.67);
        }
        gameoverFrameCount++;
      }
    }

    render(time);

    if (state === 'playing' || state === 'menu') {
      animFrame = requestAnimationFrame(loop);
    } else if (state === 'gameover' && gameoverFrameCount < GAMEOVER_LINGER_FRAMES) {
      animFrame = requestAnimationFrame(loop);
    }
    // else: gameover linger finished, loop stops until startGame() restarts it
  }

  // ---------- Init ----------
  initStars();
  globe.x = W / 2;
  globe.y = H * 0.7;
  globe.targetX = globe.x;
  globe.targetY = globe.y;
  lastTime = performance.now();
  animFrame = requestAnimationFrame(loop);

  // Re-init stars on resize so they cover new dimensions
  window.addEventListener('resize', () => {
    initStars();
  });

  // Expose minimal API for Telegram bridge / debugging
  window.GlobeDodge = {
    getState: () => state,
    getScore: () => Math.floor(score),
    getBest: () => best,
  };
})();

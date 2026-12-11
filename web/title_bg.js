/**
 * SpaceBound — Renderizador do Background Inicial Oficial do Jogo
 * Reproduz em tempo real o cenário espacial da tela inicial do SpaceBound
 * usando os sprites reais extraídos do jogo (horizonte planetário, atmosfera,
 * sombras, nuvens orbitais, estrelas cintilantes e lua distante).
 * Pausa automaticamente assim que o jogo entra em tela cheia (0% CPU/GPU in-game).
 */
(function () {
  'use strict';

  const canvas = document.getElementById('sb-title-bg-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  const ASSET_BASE = 'title_assets/';
  const spriteNames = [
    'moon_l',
    'moon_r',
    'atmosphere_l',
    'atmosphere_r',
    'shadow_l',
    'shadow_r',
    'cloud2',
    'cloud3',
    'cloud4',
  ];
  const sprites = {};
  for (const name of spriteNames) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `${ASSET_BASE}${name}.png?v=v19`;
    sprites[name] = img;
  }

  // Estrelas pixeladas em 3 camadas de profundidade (idênticas ao céu espacial do jogo)
  const stars = [];
  const STAR_COUNT = 220;
  for (let i = 0; i < STAR_COUNT; i++) {
    const tier = i % 10 === 0 ? 3 : (i % 3 === 0 ? 2 : 1);
    const palette = ['#ffffff', '#e0f2fe', '#bae6fd', '#ddd6fe', '#fef08a', '#93c5fd'];
    stars.push({
      x: Math.random(),
      y: Math.random() * 0.92,
      size: tier === 3 ? 3 : (tier === 2 ? 2 : 1.3),
      color: palette[i % palette.length],
      phase: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 1.8,
      drift: (0.0008 + Math.random() * 0.0022) * tier,
      cross: tier === 3 && (i % 20 === 0),
    });
  }

  let width = 1280;
  let height = 720;
  let rafId = null;
  let running = true;
  let lastTs = performance.now();
  let elapsed = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, window.innerWidth);
    height = Math.max(240, window.innerHeight);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
  }

  function isReady(img) {
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }

  function drawFrame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    elapsed += dt;

    // 1. Céu espacial profundo
    const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
    skyGrad.addColorStop(0, '#02050d');
    skyGrad.addColorStop(0.45, '#071124');
    skyGrad.addColorStop(0.78, '#0c1a36');
    skyGrad.addColorStop(1, '#122242');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Nebulosas suaves roxo/azul (idênticas ao backdrop do jogo)
    ctx.save();
    const neb1 = ctx.createRadialGradient(width * 0.44, height * 0.62, 10, width * 0.44, height * 0.62, Math.max(width, height) * 0.45);
    neb1.addColorStop(0, 'rgba(99, 64, 158, 0.24)');
    neb1.addColorStop(0.55, 'rgba(42, 68, 138, 0.12)');
    neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, width, height);

    const neb2 = ctx.createRadialGradient(width * 0.68, height * 0.46, 10, width * 0.68, height * 0.46, Math.max(width, height) * 0.38);
    neb2.addColorStop(0, 'rgba(30, 96, 168, 0.20)');
    neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // 3. Estrelas pixeladas cintilantes com deriva lenta
    for (const s of stars) {
      s.x = (s.x + s.drift * dt * 0.25) % 1;
      const alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * s.speed + s.phase));
      const px = Math.floor(s.x * width);
      const py = Math.floor(s.y * height);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      ctx.fillRect(px, py, s.size, s.size);
      if (s.cross) {
        ctx.globalAlpha = alpha * 0.45;
        ctx.fillRect(px - 2, py + 1, s.size + 4, 1);
        ctx.fillRect(px + 1, py - 2, 1, s.size + 4);
      }
    }
    ctx.globalAlpha = 1;

    // 4. Lua orbital escura no canto superior esquerdo (como na tela inicial real do jogo)
    const moonR = Math.max(70, Math.min(width, height) * 0.17);
    const moonX = moonR * 0.28 + Math.sin(elapsed * 0.08) * 6;
    const moonY = moonR * 0.12;
    ctx.save();
    const moonGlow = ctx.createRadialGradient(moonX, moonY, moonR * 0.85, moonX, moonY, moonR * 1.16);
    moonGlow.addColorStop(0, 'rgba(134, 189, 148, 0.26)');
    moonGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 1.16, 0, Math.PI * 2);
    ctx.fill();

    const moonGrad = ctx.createRadialGradient(moonX - moonR * 0.25, moonY - moonR * 0.25, moonR * 0.1, moonX, moonY, moonR);
    moonGrad.addColorStop(0, '#273822');
    moonGrad.addColorStop(0.65, '#131d12');
    moonGrad.addColorStop(1, '#09100a');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 194, 160, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 5. Horizonte real do planeta (sprites extraídos de packed.pak)
    const baseSpanW = Math.max(width * 1.18, 1100);
    const horizScale = baseSpanW / (789 * 2);
    const horizW = Math.ceil(789 * horizScale);
    const horizH = Math.ceil(165 * horizScale);
    const horizCenterX = width * 0.5;
    const horizTopY = height - horizH * 0.94 + Math.sin(elapsed * 0.25) * 2;

    // Brilho suave e contínuo da atmosfera (preenchendo a tela toda, sem corte horizontal!)
    const atmoCenterY = horizTopY + horizH * 3.1;
    const atmoInnerR = horizW * 0.62;
    const atmoOuterR = horizW * 0.96;
    const atmoGlow = ctx.createRadialGradient(
      horizCenterX,
      atmoCenterY,
      atmoInnerR,
      horizCenterX,
      atmoCenterY,
      atmoOuterR
    );
    atmoGlow.addColorStop(0, 'rgba(130, 185, 255, 0.22)');
    atmoGlow.addColorStop(0.45, 'rgba(120, 155, 235, 0.08)');
    atmoGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = atmoGlow;
    ctx.fillRect(0, 0, width, height);

    ctx.imageSmoothingEnabled = false;

    if (isReady(sprites.atmosphere_l) && isReady(sprites.atmosphere_r)) {
      const aScale = horizScale * (882 / 789);
      const aW = Math.ceil(882 * horizScale);
      const aH = Math.ceil(202 * horizScale);
      const aY = horizTopY - Math.round((aH - horizH) * 0.72);
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(sprites.atmosphere_l, Math.floor(horizCenterX - aW), aY, aW, aH);
      ctx.drawImage(sprites.atmosphere_r, Math.floor(horizCenterX), aY, aW, aH);
      ctx.restore();
    }

    if (isReady(sprites.moon_l) && isReady(sprites.moon_r)) {
      ctx.save();
      // Tom lunar azulado/cinza idêntico à tela inicial oficial do jogo
      ctx.filter = 'saturate(0.32) hue-rotate(175deg) brightness(0.84) contrast(1.08)';
      ctx.drawImage(sprites.moon_l, Math.floor(horizCenterX - horizW), Math.floor(horizTopY), horizW, horizH);
      ctx.drawImage(sprites.moon_r, Math.floor(horizCenterX), Math.floor(horizTopY), horizW, horizH);
      ctx.restore();

      // Preenche abaixo do horizonte para telas altas / retrato mobile
      const fillY = Math.floor(horizTopY + horizH - 2);
      if (fillY < height) {
        ctx.fillStyle = '#1b2634';
        ctx.fillRect(0, fillY, width, height - fillY);
      }
    }

    if (isReady(sprites.shadow_l) && isReady(sprites.shadow_r)) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.drawImage(sprites.shadow_l, Math.floor(horizCenterX - horizW), Math.floor(horizTopY), horizW, horizH);
      ctx.drawImage(sprites.shadow_r, Math.floor(horizCenterX), Math.floor(horizTopY), horizW, horizH);
      ctx.restore();
    }

    // Escurecimento leve (skyBackdropDarken = rgba(0,0,0,0.22) como em title.config)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(0, 0, width, height);

    rafId = requestAnimationFrame(drawFrame);
  }

  resize();
  window.addEventListener('resize', resize);
  rafId = requestAnimationFrame(drawFrame);

  window.__SPACEBOUND_TITLE_BG__ = {
    stop() {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    start() {
      if (running) return;
      running = true;
      lastTs = performance.now();
      rafId = requestAnimationFrame(drawFrame);
    },
  };
})();

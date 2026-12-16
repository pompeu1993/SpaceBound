/**
 * SpaceBound — Background Animado Inicial (Planeta Obsidiana + Anel Orbital Carmesim + Nebulosa Volumétrica)
 * + Trilha Sonora da Tela Inicial ("Sand Waves — Matrheim Remix" em /audio/title_theme.mp3)
 *
 * - Planeta obsidiana escuro procedural com relevo rochoso orgânico, crescente azul-prateado no topo-direito,
 *   sombra profunda fundindo-se ao espaço e reflexo carmesim suave na borda esquerda.
 * - Anel de energia neon carmesim com oclusão 3D real (passa atrás da borda superior-direita e à frente na
 *   esquerda/base, sem pontas cortadas), estrias luminosas concêntricas, núcleo plasma branco-rosado e pulsos orbitais.
 * - Nebulosa volumétrica carmesim procedural (fBm offscreen) flutuando suavemente na base com paralaxe interativa.
 * - Pausa animação e faz fade-out suave da música assim que o jogador entra no jogo (0% CPU/GPU in-game).
 */
(function () {
  'use strict';

  const canvas = document.getElementById('sb-title-bg-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  // =========================================================================
  // 1. Ruído Procedural & Texturas Offscreen (Geradas 1x para rodar a 60 FPS)
  // =========================================================================
  function hash2(x, y) {
    let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function valueNoise(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  function fbm(x, y, octaves) {
    let v = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < octaves; i++) {
      v += amp * valueNoise(x * freq, y * freq);
      freq *= 2.05;
      amp *= 0.5;
    }
    return v;
  }

  // Gera nuvens volumétricas carmesim turbulentas com domínio distorcido (warped fBm)
  function createNebulaPuff(size, seed, palette) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const data = img.data;
    const half = size * 0.5;

    for (let py = 0; py < size; py++) {
      const dy = (py - half) / half;
      for (let px = 0; px < size; px++) {
        const dx = (px - half) / half;
        const r2 = dx * dx + dy * dy;
        if (r2 >= 1) continue;

        const radial = Math.pow(1 - r2, 1.75);
        const wx = fbm(px * 0.025 + seed * 9.1, py * 0.025 - seed * 4.3, 3) * 18;
        const wy = fbm(px * 0.025 - seed * 6.7, py * 0.025 + seed * 11.2, 3) * 18;
        const n1 = fbm((px + wx) * 0.032 + seed * 3.7, (py + wy) * 0.032 + seed * 8.4, 4);
        const n2 = fbm(px * 0.075 - seed * 12.1, py * 0.075 + seed * 5.9, 3);
        const density = Math.max(0, Math.min(1, radial * (n1 * 0.92 + n2 * 0.36 - 0.14) * 1.75));
        if (density <= 0.004) continue;

        const hot = Math.pow(density, 1.4);
        const idx = (py * size + px) * 4;
        data[idx] = Math.min(255, Math.round(palette.r0 + (palette.r1 - palette.r0) * hot));
        data[idx + 1] = Math.min(255, Math.round(palette.g0 + (palette.g1 - palette.g0) * hot));
        data[idx + 2] = Math.min(255, Math.round(palette.b0 + (palette.b1 - palette.b0) * hot));
        data[idx + 3] = Math.min(255, Math.round(density * palette.alpha));
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // Gera planeta obsidiana realista com relevo rochoso orgânico e sombra cinematográfica profunda
  function createPlanetSprite(size) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const data = img.data;
    const half = size * 0.5;
    const rad = half - 3;

    // Luz fria estreita vinda do topo-direito + reflexo carmesim vindo do anel à esquerda
    const coolLx = 0.48, coolLy = -0.74, coolLz = 0.46;
    const redLx = -0.88, redLy = -0.18, redLz = 0.44;

    for (let py = 0; py < size; py++) {
      const ny = (py - half) / rad;
      for (let px = 0; px < size; px++) {
        const nx = (px - half) / rad;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1.0) continue;

        const nz = Math.sqrt(Math.max(0, 1.0 - r2));
        const edgeAA = Math.min(1, (1.0 - Math.sqrt(r2)) * rad * 0.8);

        // Coordenadas esféricas com relevo natural (cordilheiras, mares escuros, micro grão mineral)
        const u = nx * 2.8 + 5.1;
        const v = ny * 2.8 + 3.4;
        const warpX = fbm(u * 1.1, v * 1.1, 3) * 0.9;
        const warpY = fbm(u * 1.1 + 7.2, v * 1.1 - 4.8, 3) * 0.9;
        const maria = fbm(u + warpX, v + warpY, 5);
        const fine = fbm(u * 4.5 - 2.1, v * 4.5 + 9.3, 3);
        const bump = (fbm((u + 0.04) * 3.1, (v - 0.04) * 3.1, 4) - fbm(u * 3.1, v * 3.1, 4)) * 3.2;

        const albedo = Math.max(0.14, Math.min(1.0, 0.28 + maria * 0.50 + fine * 0.22));

        // Crescente azul-gelo estreito no topo-direito (como na imagem de referência)
        const ndlCool = Math.max(0, nx * coolLx + ny * coolLy + nz * coolLz + bump * 0.14);
        const fresnel = Math.pow(1.0 - nz, 3.1);
        const topRightMask = Math.pow(Math.max(0, nx * 0.46 - ny * 0.89), 1.65);
        const coolDiffuse = Math.pow(ndlCool, 3.2) * 0.52;
        const coolRim = topRightMask * fresnel * 1.12;
        const coolLight = coolDiffuse + coolRim;

        // Reflexo vermelho-carmesim na borda esquerda (iluminada pelo anel orbital)
        const ndlRed = Math.max(0, nx * redLx + ny * redLy + nz * redLz);
        const leftMask = Math.pow(Math.max(0, -nx * 0.92 - ny * 0.22), 1.75);
        const redRim = leftMask * Math.pow(1.0 - nz, 2.35) * 0.95 + Math.pow(ndlRed, 4.0) * 0.14;

        // Base obsidiana quase negra (miolo e parte inferior-direita mergulham na escuridão!)
        const darkFade = Math.max(0, 1.0 - Math.max(0, nx * 0.45 + ny * 0.75) * 0.85);
        const baseR = (2.5 + albedo * 5.5) * darkFade;
        const baseG = (3.5 + albedo * 7.0) * darkFade;
        const baseB = (6.0 + albedo * 11.5) * darkFade;

        let r = baseR + albedo * coolLight * 104 + redRim * (178 + albedo * 65);
        let gr = baseG + albedo * coolLight * 136 + redRim * (14 + albedo * 18);
        let b = baseB + albedo * coolLight * 172 + redRim * (30 + albedo * 22);

        // Linha especular fria ultra-fina no contorno superior direito
        const crispEdge = Math.pow(Math.max(0, nx * 0.42 - ny * 0.90), 2.8) * Math.pow(1.0 - nz, 5.2);
        r += crispEdge * 138;
        gr += crispEdge * 180;
        b += crispEdge * 218;

        const idx = (py * size + px) * 4;
        data[idx] = Math.min(255, Math.max(0, Math.round(r)));
        data[idx + 1] = Math.min(255, Math.max(0, Math.round(gr)));
        data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
        data[idx + 3] = Math.round(edgeAA * 255);
      }
    }

    g.putImageData(img, 0, 0);
    return c;
  }

  const planetSprite = createPlanetSprite(420);
  const nebulaPuffs = [
    createNebulaPuff(176, 1.3, { r0: 150, g0: 3, b0: 28, r1: 255, g1: 30, b1: 68, alpha: 215 }),
    createNebulaPuff(176, 4.7, { r0: 105, g0: 2, b0: 20, r1: 242, g1: 16, b1: 52, alpha: 190 }),
    createNebulaPuff(176, 8.9, { r0: 195, g0: 10, b0: 42, r1: 255, g1: 78, b1: 108, alpha: 165 }),
  ];

  // =========================================================================
  // 2. Entidades Animadas (Estrelas, Nebulosa, Estrias do Anel & Fagulhas)
  // =========================================================================
  const stars = [];
  for (let i = 0; i < 120; i++) {
    stars.push({
      x: Math.random(),
      y: Math.random(),
      size: i % 13 === 0 ? 1.8 : (i % 3 === 0 ? 1.25 : 0.85),
      phase: Math.random() * Math.PI * 2,
      speed: 0.5 + Math.random() * 1.6,
      tint: i % 7 === 0 ? '#ffc2d1' : (i % 4 === 0 ? '#bae6fd' : '#e2e8f0'),
      baseAlpha: 0.10 + Math.random() * 0.34,
    });
  }

  const backClouds = [];
  for (let i = 0; i < 12; i++) {
    backClouds.push({
      puff: nebulaPuffs[i % nebulaPuffs.length],
      ax: -0.95 + (i / 11) * 1.65 + (Math.random() - 0.5) * 0.25,
      ay: 0.32 + Math.random() * 0.85,
      scale: 0.82 + Math.random() * 1.05,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.05,
      driftX: 0.01 + Math.random() * 0.018,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.28 + Math.random() * 0.30,
    });
  }

  const frontClouds = [];
  for (let i = 0; i < 12; i++) {
    frontClouds.push({
      puff: nebulaPuffs[(i + 1) % nebulaPuffs.length],
      ax: -1.05 + (i / 11) * 1.75 + (Math.random() - 0.5) * 0.28,
      ay: 0.52 + Math.random() * 0.72,
      scale: 0.78 + Math.random() * 1.02,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.06,
      driftX: 0.014 + Math.random() * 0.02,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.32 + Math.random() * 0.34,
    });
  }

  // Estrias concêntricas completas da elipse (anel fluido sem pontas cortadas)
  const ringStrands = [];
  for (let i = 0; i < 20; i++) {
    const t = i / 19;
    ringStrands.push({
      scale: 0.94 + t * 0.26,
      width: (1 - Math.abs(t - 0.24)) * 2.5 + 0.45,
      alpha: (1 - Math.abs(t - 0.22) * 1.18) * 0.48 + 0.06,
      phase: Math.random() * Math.PI * 2,
      speed: 0.65 + Math.random() * 1.35,
      hot: t > 0.10 && t < 0.34,
    });
  }

  // Pulsos luminosos contínuos circulando pelo anel
  const ringPulses = [];
  for (let i = 0; i < 22; i++) {
    ringPulses.push({
      angle: Math.random() * Math.PI * 2,
      speed: 0.22 + Math.random() * 0.42,
      arcLen: 0.24 + Math.random() * 0.50,
      scale: 0.96 + Math.random() * 0.16,
      width: 1.3 + Math.random() * 3.0,
      alpha: 0.26 + Math.random() * 0.52,
      whiteCore: i % 3 === 0,
    });
  }

  // Fagulhas carmesim flutuando suavemente
  const embers = [];
  for (let i = 0; i < 48; i++) {
    embers.push({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.38) * 0.01,
      vy: -0.007 - Math.random() * 0.018,
      size: 0.8 + Math.random() * 1.8,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.18 + Math.random() * 0.5,
      bright: i % 5 === 0,
    });
  }

  // =========================================================================
  // 3. Renderização (60 FPS + Oclusão 3D Limpa + Paralaxe)
  // =========================================================================
  let width = 1280;
  let height = 720;
  let rafId = null;
  let running = true;
  let lastTs = performance.now();
  let elapsed = 0;
  let ptrTargetX = 0;
  let ptrTargetY = 0;
  let ptrX = 0;
  let ptrY = 0;

  window.addEventListener('pointermove', (e) => {
    if (!running) return;
    ptrTargetX = ((e.clientX / Math.max(1, window.innerWidth)) - 0.5) * 2;
    ptrTargetY = ((e.clientY / Math.max(1, window.innerHeight)) - 0.5) * 2;
  }, { passive: true });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, window.innerWidth);
    height = Math.max(240, window.innerHeight);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
  }

  function strokeFullEllipse(cx, cy, rx, ry, tilt, scale, strokeStyle, lineWidth) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * scale, ry * scale, 0, 0, Math.PI * 2, false);
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.restore();
  }

  function strokeEllipseArc(cx, cy, rx, ry, tilt, startA, endA, scale, strokeStyle, lineWidth) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * scale, ry * scale, 0, startA, endA, false);
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  function drawNebulaLayer(cloudList, anchorX, anchorY, R, parX, parY, pulse) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < cloudList.length; i++) {
      const cl = cloudList[i];
      const wobbleX = Math.sin(elapsed * 0.21 + cl.phase) * R * 0.12;
      const wobbleY = Math.cos(elapsed * 0.17 + cl.phase * 1.3) * R * 0.08;
      const driftLoop = ((elapsed * cl.driftX + cl.phase) % 1.4) - 0.7;
      const x = anchorX + cl.ax * R + wobbleX + driftLoop * R * 0.20 + parX;
      const y = anchorY + cl.ay * R + wobbleY + Math.sin(elapsed * 0.14 + i) * R * 0.06 + parY;
      const s = cl.scale * R * 1.85;
      const a = cl.alpha * (0.86 + 0.14 * Math.sin(elapsed * 0.65 + cl.phase)) * pulse;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(cl.rot + elapsed * cl.rotSpeed);
      ctx.globalAlpha = Math.max(0, Math.min(1, a));
      ctx.drawImage(cl.puff, -s * 0.5, -s * 0.5, s, s);
      ctx.restore();
    }
    ctx.restore();
  }

  // Desenha todo o conjunto do anel carmesim (estrias, bloom, núcleo plasma e pulsos orbitais)
  function drawRingBundle(ringCx, ringCy, ringRx, ringRy, ringTilt, R, ringPulse, isFrontPass) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Bloom atmosférico contínuo em elipse fechada (ZERO pontas arredondadas visíveis!)
    strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, 1.04, `rgba(210, 4, 42, ${(0.17 * ringPulse).toFixed(3)})`, R * 0.36);
    strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, 1.02, `rgba(255, 12, 54, ${(0.28 * ringPulse).toFixed(3)})`, R * 0.18);
    strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, 1.00, `rgba(255, 28, 72, ${(0.54 * ringPulse).toFixed(3)})`, R * 0.075);

    // 20 estrias orbitais concêntricas finas (elipses fechadas perfeitas!)
    for (let i = 0; i < ringStrands.length; i++) {
      const st = ringStrands[i];
      const shimmer = 0.74 + 0.26 * Math.sin(elapsed * st.speed + st.phase);
      const a = st.alpha * shimmer * ringPulse * (isFrontPass ? 1.0 : 0.75);
      const color = st.hot
        ? `rgba(255, 128, 154, ${a.toFixed(3)})`
        : `rgba(255, 22, 66, ${a.toFixed(3)})`;
      strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, st.scale, color, Math.max(0.75, st.width * (R / 260)));
    }

    // Núcleo incandescente branco-rosado na curva interna brilhante
    strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, 0.991, `rgba(255, 208, 222, ${(0.76 * ringPulse).toFixed(3)})`, Math.max(1.8, R * 0.022));
    strokeFullEllipse(ringCx, ringCy, ringRx, ringRy, ringTilt, 0.989, `rgba(255, 248, 251, ${(0.92 * ringPulse).toFixed(3)})`, Math.max(1.1, R * 0.010));

    // Pulsos luminosos circulando em alta velocidade pela órbita
    for (let i = 0; i < ringPulses.length; i++) {
      const p = ringPulses[i];
      const a0 = p.angle;
      const a1 = a0 + p.arcLen;
      const col = p.whiteCore
        ? `rgba(255, 236, 242, ${(p.alpha * ringPulse).toFixed(3)})`
        : `rgba(255, 42, 84, ${(p.alpha * ringPulse).toFixed(3)})`;
      strokeEllipseArc(ringCx, ringCy, ringRx, ringRy, ringTilt, a0, a1, p.scale, col, p.width * (R / 260));
    }

    ctx.restore();
  }

  function drawFrame(now) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    elapsed += dt;

    for (let i = 0; i < ringPulses.length; i++) {
      ringPulses[i].angle = (ringPulses[i].angle + ringPulses[i].speed * dt) % (Math.PI * 2);
    }

    const idleX = Math.sin(elapsed * 0.25) * 0.22;
    const idleY = Math.cos(elapsed * 0.19) * 0.18;
    ptrX += ((ptrTargetX + idleX) - ptrX) * Math.min(1, dt * 2.6);
    ptrY += ((ptrTargetY + idleY) - ptrY) * Math.min(1, dt * 2.6);

    const minDim = Math.min(width, height);
    const isPortrait = height > width;
    const R = Math.max(120, minDim * (isPortrait ? 0.39 : 0.40));

    // Composição fiel à imagem de referência (planeta escuro à direita, anel envolvendo topo/esquerda/base)
    const planetCx = width * (isPortrait ? 0.59 : 0.56) - ptrX * 14;
    const planetCy = height * (isPortrait ? 0.55 : 0.60) - ptrY * 10;

    // Anel inclinado envolvendo firmemente o planeta
    const ringCx = planetCx - R * 0.15;
    const ringCy = planetCy + R * 0.08;
    const ringRx = R * 0.66;
    const ringRy = R * 1.46;
    const ringTilt = -0.34 + Math.sin(elapsed * 0.15) * 0.01;
    const ringPulse = 0.94 + 0.06 * Math.sin(elapsed * 1.4);

    // 1. Vazio cósmico profundo
    const bgGrad = ctx.createLinearGradient(0, height, width, 0);
    bgGrad.addColorStop(0, '#040104');
    bgGrad.addColorStop(0.45, '#030408');
    bgGrad.addColorStop(0.84, '#070e18');
    bgGrad.addColorStop(1, '#0b1624');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Névoa espacial azul-aço discreta atrás do quadrante superior direito
    const coolSpace = ctx.createRadialGradient(
      planetCx + R * 0.78, planetCy - R * 0.52, R * 0.1,
      planetCx + R * 0.78, planetCy - R * 0.52, R * 2.2
    );
    coolSpace.addColorStop(0, 'rgba(34, 66, 98, 0.22)');
    coolSpace.addColorStop(0.55, 'rgba(14, 28, 44, 0.09)');
    coolSpace.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = coolSpace;
    ctx.fillRect(0, 0, width, height);

    // Brilho carmesim profundo na base e esquerda
    const redSpace = ctx.createRadialGradient(
      ringCx - ringRx * 0.35, ringCy + R * 0.62, R * 0.08,
      ringCx - ringRx * 0.1, ringCy + R * 0.45, R * 2.25
    );
    redSpace.addColorStop(0, `rgba(235, 10, 48, ${(0.42 * ringPulse).toFixed(3)})`);
    redSpace.addColorStop(0.44, `rgba(155, 4, 30, ${(0.20 * ringPulse).toFixed(3)})`);
    redSpace.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = redSpace;
    ctx.fillRect(0, 0, width, height);

    // 2. Estrelas distantes
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const sx = ((s.x * width - ptrX * 4 + width) % width);
      const sy = ((s.y * height - ptrY * 3 + height) % height);
      const twinkle = 0.55 + 0.45 * Math.sin(elapsed * s.speed + s.phase);
      ctx.globalAlpha = s.baseAlpha * twinkle;
      ctx.fillStyle = s.tint;
      ctx.fillRect(sx, sy, s.size, s.size);
    }
    ctx.globalAlpha = 1;

    // 3. Nebulosa volumétrica traseira
    drawNebulaLayer(backClouds, ringCx, ringCy, R, -ptrX * 8, -ptrY * 6, ringPulse);

    // 4. PASSO TRASEIRO DO ANEL (apenas semi-plano direito x >= -1 -> passa ATRÁS do planeta, sem dupla soma!)
    ctx.save();
    ctx.translate(ringCx, ringCy);
    ctx.rotate(ringTilt);
    ctx.beginPath();
    ctx.rect(-1, -ringRy * 2.2, ringRx * 2.8, ringRy * 4.4);
    ctx.clip();
    ctx.rotate(-ringTilt);
    ctx.translate(-ringCx, -ringCy);
    drawRingBundle(ringCx, ringCy, ringRx, ringRy, ringTilt, R, ringPulse, true);
    ctx.restore();

    // 5. PLANETA OBSIDIANA (esfera opaca oculta naturalmente o lado direito/traseiro do anel!)
    ctx.save();
    const planetHalo = ctx.createRadialGradient(
      planetCx + R * 0.24, planetCy - R * 0.28, R * 0.76,
      planetCx, planetCy, R * 1.16
    );
    planetHalo.addColorStop(0, 'rgba(95, 145, 198, 0.16)');
    planetHalo.addColorStop(0.65, 'rgba(45, 78, 118, 0.07)');
    planetHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = planetHalo;
    ctx.beginPath();
    ctx.arc(planetCx, planetCy, R * 1.16, 0, Math.PI * 2);
    ctx.fill();

    // Silhueta opaca escura sob o planeta para oclusão 100% limpa do anel traseiro
    ctx.fillStyle = '#030408';
    ctx.beginPath();
    ctx.arc(planetCx, planetCy, R * 0.992, 0, Math.PI * 2);
    ctx.fill();

    const drawD = R * 2.02;
    ctx.drawImage(planetSprite, planetCx - drawD * 0.5, planetCy - drawD * 0.5, drawD, drawD);

    // Reflexo carmesim dinâmico na borda esquerda do planeta
    ctx.save();
    ctx.beginPath();
    ctx.arc(planetCx, planetCy, R * 0.992, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const bounceGrad = ctx.createRadialGradient(
      planetCx - R * 0.98, planetCy - R * 0.08, R * 0.04,
      planetCx - R * 0.72, planetCy, R * 0.96
    );
    bounceGrad.addColorStop(0, `rgba(255, 24, 68, ${(0.34 * ringPulse).toFixed(3)})`);
    bounceGrad.addColorStop(0.45, `rgba(210, 6, 42, ${(0.13 * ringPulse).toFixed(3)})`);
    bounceGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = bounceGrad;
    ctx.fillRect(planetCx - R, planetCy - R, R * 2, R * 2);
    ctx.restore();
    ctx.restore();

    // 6. PASSO FRONTAL DO ANEL (apenas semi-plano esquerdo x <= 1 -> passa NA FRENTE do planeta, 100% contínuo!)
    ctx.save();
    ctx.translate(ringCx, ringCy);
    ctx.rotate(ringTilt);
    ctx.beginPath();
    ctx.rect(-ringRx * 2.8, -ringRy * 2.2, ringRx * 2.8 + 1, ringRy * 4.4);
    ctx.clip();
    ctx.rotate(-ringTilt);
    ctx.translate(-ringCx, -ringCy);
    drawRingBundle(ringCx, ringCy, ringRx, ringRy, ringTilt, R, ringPulse, true);

    // Ponto de foco plasma luminoso no arco superior-esquerdo
    ctx.globalCompositeOperation = 'lighter';
    const flareAngle = Math.PI * 1.18 + Math.sin(elapsed * 0.55) * 0.05;
    const fxLocal = Math.cos(flareAngle) * ringRx * 0.99;
    const fyLocal = Math.sin(flareAngle) * ringRy * 0.99;
    const cosT = Math.cos(ringTilt);
    const sinT = Math.sin(ringTilt);
    const fx = ringCx + fxLocal * cosT - fyLocal * sinT;
    const fy = ringCy + fxLocal * sinT + fyLocal * cosT;
    const flareGrad = ctx.createRadialGradient(fx, fy, 1, fx, fy, R * 0.44);
    flareGrad.addColorStop(0, `rgba(255, 242, 246, ${(0.45 * ringPulse).toFixed(3)})`);
    flareGrad.addColorStop(0.3, `rgba(255, 24, 68, ${(0.28 * ringPulse).toFixed(3)})`);
    flareGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = flareGrad;
    ctx.beginPath();
    ctx.arc(fx, fy, R * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 7. Nebulosa volumétrica frontal (fumaça carmesim vibrante na metade inferior, sobrepondo a base do anel!)
    drawNebulaLayer(frontClouds, ringCx, ringCy, R, -ptrX * 22, -ptrY * 14, ringPulse);

    // 8. Fagulhas cósmicas carmesim
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < embers.length; i++) {
      const em = embers[i];
      em.x += em.vx * dt;
      em.y += em.vy * dt;
      if (em.y < -0.05) {
        em.y = 1.05;
        em.x = 0.08 + Math.random() * 0.72;
      }
      if (em.x < -0.05) em.x = 1.05;
      if (em.x > 1.05) em.x = -0.05;
      const ex = em.x * width - ptrX * 18;
      const ey = em.y * height - ptrY * 12;
      const pulseEm = 0.45 + 0.55 * Math.sin(elapsed * 2.2 + em.phase);
      ctx.globalAlpha = em.alpha * pulseEm;
      ctx.fillStyle = em.bright ? '#ffd6e0' : '#ff2454';
      ctx.beginPath();
      ctx.arc(ex, ey, em.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 9. Vinheta cinematográfica sutil
    const vig = ctx.createRadialGradient(
      width * 0.5, height * 0.48, minDim * 0.25,
      width * 0.5, height * 0.5, Math.max(width, height) * 0.80
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0.04)');
    vig.addColorStop(0.72, 'rgba(2, 2, 6, 0.28)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    rafId = requestAnimationFrame(drawFrame);
  }

  // =========================================================================
  // 4. Música da Tela Inicial ("Sand Waves — Matrheim Remix")
  // =========================================================================
  const TITLE_TRACK_URL = '/audio/title_theme.mp3';
  const TARGET_VOL = 0.55;
  let titleAudio = null;
  let musicFadeTimer = null;
  let musicActive = true;
  let musicMuted = false;
  let musicPlaying = false;
  let musicLoaded = false;

  const musicBtn = document.getElementById('sb-title-music-btn');

  function updateMusicButton() {
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.titleMusic = {
        active: musicActive,
        playing: musicPlaying,
        muted: musicMuted,
        loaded: musicLoaded,
        src: TITLE_TRACK_URL,
      };
    }
    if (!musicBtn) return;
    if (musicMuted) {
      musicBtn.textContent = '🔇 Música: OFF';
      musicBtn.classList.remove('playing');
    } else if (musicPlaying) {
      musicBtn.textContent = '🔊 Sand Waves';
      musicBtn.classList.add('playing');
    } else {
      musicBtn.textContent = '🎵 Ativar Música';
      musicBtn.classList.remove('playing');
    }
  }

  function ensureTitleAudio() {
    if (!titleAudio) {
      titleAudio = new Audio(TITLE_TRACK_URL);
      titleAudio.loop = true;
      titleAudio.preload = 'auto';
      titleAudio.volume = 0;
      titleAudio.addEventListener('canplay', () => {
        musicLoaded = true;
        updateMusicButton();
      });
      titleAudio.addEventListener('playing', () => {
        musicPlaying = true;
        updateMusicButton();
      });
      titleAudio.addEventListener('pause', () => {
        musicPlaying = false;
        updateMusicButton();
      });
    }
    return titleAudio;
  }

  function fadeTitleMusicTo(goal, onDone) {
    const el = ensureTitleAudio();
    if (musicFadeTimer) {
      clearInterval(musicFadeTimer);
      musicFadeTimer = null;
    }
    musicFadeTimer = setInterval(() => {
      const cur = el.volume;
      const diff = goal - cur;
      if (Math.abs(diff) <= 0.03) {
        el.volume = Math.max(0, Math.min(1, goal));
        clearInterval(musicFadeTimer);
        musicFadeTimer = null;
        if (typeof onDone === 'function') onDone();
      } else {
        el.volume = Math.max(0, Math.min(1, cur + (diff > 0 ? 0.035 : -0.045)));
      }
    }, 35);
  }

  function tryStartTitleMusic() {
    if (!musicActive || musicMuted) return;
    const el = ensureTitleAudio();
    if (!el.paused) {
      fadeTitleMusicTo(TARGET_VOL);
      return;
    }
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        musicPlaying = true;
        fadeTitleMusicTo(TARGET_VOL);
        updateMusicButton();
      }).catch(() => {
        musicPlaying = false;
        updateMusicButton();
      });
    }
  }

  function stopTitleMusic() {
    musicActive = false;
    if (!titleAudio) return;
    fadeTitleMusicTo(0, () => {
      try {
        titleAudio.pause();
        titleAudio.currentTime = 0;
      } catch {}
      musicPlaying = false;
      updateMusicButton();
    });
  }

  const unlockTitleMusic = (ev) => {
    if (!musicActive || musicMuted) return;
    if (musicBtn && ev && ev.target && (ev.target === musicBtn || musicBtn.contains(ev.target))) return;
    if (!titleAudio || titleAudio.paused) {
      tryStartTitleMusic();
    }
  };
  window.addEventListener('pointerdown', unlockTitleMusic, { passive: true });
  window.addEventListener('keydown', unlockTitleMusic, { passive: true });

  if (musicBtn) {
    musicBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!musicActive) return;
      if (!musicMuted && musicPlaying) {
        musicMuted = true;
        fadeTitleMusicTo(0, () => {
          try { if (titleAudio) titleAudio.pause(); } catch {}
          updateMusicButton();
        });
      } else {
        musicMuted = false;
        tryStartTitleMusic();
      }
      updateMusicButton();
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!musicActive || !titleAudio) return;
    if (document.hidden) {
      try { titleAudio.pause(); } catch {}
    } else if (!musicMuted) {
      tryStartTitleMusic();
    }
  });

  resize();
  window.addEventListener('resize', resize);
  rafId = requestAnimationFrame(drawFrame);
  updateMusicButton();
  tryStartTitleMusic();

  window.__SPACEBOUND_TITLE_BG__ = {
    stop() {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      stopTitleMusic();
    },
    start() {
      if (!running) {
        running = true;
        lastTs = performance.now();
        rafId = requestAnimationFrame(drawFrame);
      }
      musicActive = true;
      if (!musicMuted) tryStartTitleMusic();
    },
  };

  window.__SPACEBOUND_TITLE_MUSIC__ = {
    play: tryStartTitleMusic,
    stop: stopTitleMusic,
    setMuted(m) {
      musicMuted = Boolean(m);
      if (musicMuted) {
        fadeTitleMusicTo(0, () => { try { if (titleAudio) titleAudio.pause(); } catch {} });
      } else if (musicActive) {
        tryStartTitleMusic();
      }
      updateMusicButton();
    },
    getState() {
      return { active: musicActive, playing: musicPlaying, muted: musicMuted, loaded: musicLoaded, src: TITLE_TRACK_URL };
    },
  };
})();

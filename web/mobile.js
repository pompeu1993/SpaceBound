/**
 * SpaceBound Online — Controlador de Adaptação Mobile (Touch HUD, Teclado Nativo, Pinch-to-Zoom & PWA)
 */
(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const forcedMobile = params.get('mobile') === '1';
  const forcedDesktop = params.get('mobile') === '0';

  function detectTouchDevice() {
    if (forcedMobile) return true;
    if (forcedDesktop) return false;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const touchPoints = (navigator.maxTouchPoints || 0) > 0;
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');
    return Boolean(coarse || (touchPoints && uaMobile));
  }

  const state = {
    isTouchDevice: detectTouchDevice(),
    hudEnabled: false,
    controlsMinimized: false,
    appState: 0, // 0=splash, 1=title, 2=ingame
    touchMode: 'left', // 'left' | 'right'
    shiftLocked: false,
    altHighlightLocked: false,
    altFireHeld: false,
    engineTextInputActive: false,
    kbdManuallyOpened: false,
    headerHidden: true,
    layout: { width: 0, height: 0, interfaceScale: 2 },
    lastAimCanvasPos: null,
  };

  state.hudEnabled = state.isTouchDevice;

  // =========================================================================
  // Ponte nativa com o motor C++ (Emscripten ccall)
  // =========================================================================
  const heldKeys = new Set();

  function hasCcall() {
    return typeof window.Module !== 'undefined' && typeof window.Module.ccall === 'function';
  }

  function sendKey(keyName, down) {
    if (!keyName) return;
    if (down) {
      if (heldKeys.has(keyName)) return;
      heldKeys.add(keyName);
    } else {
      if (!heldKeys.has(keyName)) return;
      heldKeys.delete(keyName);
    }
    if (hasCcall()) {
      try {
        window.Module.ccall('starbound_mobile_key', null, ['string', 'number'], [keyName, down ? 1 : 0]);
      } catch (e) { }
    }
  }

  function forceKeyEdge(keyName, down) {
    if (!keyName || !hasCcall()) return;
    try {
      window.Module.ccall('starbound_mobile_key', null, ['string', 'number'], [keyName, down ? 1 : 0]);
    } catch (e) { }
  }

  function tapKey(keyName, holdMs = 55) {
    if (!keyName) return;
    forceKeyEdge(keyName, true);
    setTimeout(() => forceKeyEdge(keyName, false), holdMs);
  }

  function sendText(text) {
    if (!text || !hasCcall()) return;
    try {
      window.Module.ccall('starbound_mobile_text', null, ['string'], [String(text)]);
    } catch (e) { }
  }

  function sendMouseMove(cx, cy) {
    if (!hasCcall()) return;
    try {
      window.Module.ccall('starbound_mobile_mouse_move', null, ['number', 'number'], [cx, cy]);
    } catch (e) { }
  }

  function sendMouseButton(button, down, cx, cy) {
    if (!hasCcall()) return;
    try {
      window.Module.ccall('starbound_mobile_mouse_button', null, ['number', 'number', 'number', 'number'], [
        button,
        down ? 1 : 0,
        cx,
        cy,
      ]);
    } catch (e) { }
  }

  function setZoom(zoom) {
    const clamped = Math.max(1.0, Math.min(6.0, Number(zoom) || 2.0));
    if (hasCcall()) {
      try {
        window.Module.ccall('starbound_mobile_set_zoom', null, ['number'], [clamped]);
      } catch (e) { }
    }
    return clamped;
  }

  function getZoom() {
    if (hasCcall()) {
      try {
        const z = window.Module.ccall('starbound_mobile_get_zoom', 'number', [], []);
        if (Number.isFinite(z) && z >= 1.0) return z;
      } catch (e) { }
    }
    return 2.0;
  }

  function releaseAllHeldKeys() {
    for (const k of Array.from(heldKeys)) {
      sendKey(k, false);
    }
    state.shiftLocked = false;
    state.altHighlightLocked = false;
    updateToggleButtonsUi();
  }

  // =========================================================================
  // Elementos de UI
  // =========================================================================
  const canvas = document.getElementById('canvas');
  const mobileHud = document.getElementById('mobile-hud');
  const kbdBar = document.getElementById('mobile-kbd-bar');
  const kbdInput = document.getElementById('mobile-kbd-input');
  const mobileToast = document.getElementById('mobile-toast');
  const btnMobileMode = document.getElementById('btn-mobile-mode');
  const btnModeSwitch = document.getElementById('mhud-btn-mode');
  const btnShiftToggle = document.getElementById('mhud-btn-shift');
  const btnHighlightToggle = document.getElementById('mhud-btn-highlight');
  const btnToggleControls = document.getElementById('mhud-btn-toggle-controls');
  const btnRotateFullscreen = document.getElementById('mobile-rotate-fs');
  const btnRotateDismiss = document.getElementById('mobile-rotate-dismiss');
  const netWarningEl = document.getElementById('mobile-net-warning');

  let toastTimer = null;
  function showToast(msg, durationMs = 1500) {
    if (!mobileToast) return;
    mobileToast.textContent = msg;
    mobileToast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      mobileToast.classList.remove('visible');
    }, durationMs);
  }

  function isCompactViewport() {
    return window.innerWidth <= 960 || window.innerHeight <= 540 || state.isTouchDevice;
  }

  function updateOrientationClasses() {
    const portrait = window.innerHeight > window.innerWidth;
    document.body.classList.toggle('is-portrait', portrait);
    document.body.classList.toggle('is-landscape', !portrait);
    document.body.classList.toggle('is-touch-device', state.isTouchDevice);
  }

  function syncHudClasses() {
    document.body.classList.toggle('mobile-hud-enabled', state.hudEnabled);
    document.body.classList.toggle('game-active', state.appState >= 1);
    if (mobileHud) {
      mobileHud.classList.toggle('ingame', state.appState === 2);
      mobileHud.classList.toggle('controls-minimized', state.controlsMinimized);
    }
    if (btnMobileMode) {
      btnMobileMode.textContent = state.hudEnabled ? 'Touch: ON' : 'Touch: OFF';
      btnMobileMode.classList.toggle('primary', state.hudEnabled);
    }
    if (btnToggleControls) {
      btnToggleControls.classList.toggle('active', !state.controlsMinimized);
    }
    document.body.classList.toggle('mobile-header-hidden', state.headerHidden);
  }

  function updateToggleButtonsUi() {
    if (btnShiftToggle) {
      btnShiftToggle.classList.toggle('active', state.shiftLocked);
    }
    if (btnHighlightToggle) {
      btnHighlightToggle.classList.toggle('active', state.altHighlightLocked);
    }
    if (btnModeSwitch) {
      const isRight = state.touchMode === 'right';
      btnModeSwitch.classList.toggle('mode-right', isRight);
      btnModeSwitch.innerHTML = isRight ? '🧱 DIR (Parede/Alt)' : '⛏️ ESQ (Primário)';
    }
  }

  async function requestFullscreenAndLandscape() {
    try {
      if (!document.fullscreenElement) {
        const el = document.documentElement;
        if (el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' }).catch(() => el.requestFullscreen());
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
        if (screen.orientation && typeof screen.orientation.lock === 'function' && state.isTouchDevice) {
          screen.orientation.lock('landscape').catch(() => { });
        }
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    } catch (e) { }
  }

  // Aviso de contexto seguro tratado de forma limpa pelo loader principal em index.html

  // =========================================================================
  // Callbacks disparados pelo motor C++
  // =========================================================================
  window.__starboundOnAppStateChanged = function (stateCode) {
    const prev = state.appState;
    state.appState = Number(stateCode) || 0;
    if (state.appState === 2) {
      const ov = document.getElementById('launcher-overlay');
      if (ov && ov.style.display !== 'none') {
        ov.classList.add('fade-out');
        setTimeout(() => {
          ov.style.display = 'none';
          if (window.__SPACEBOUND_TITLE_BG__) window.__SPACEBOUND_TITLE_BG__.stop();
        }, 350);
      }
    }
    if (prev !== state.appState) {
      releaseAllHeldKeys();
    }
    if (state.appState >= 1 && isCompactViewport() && state.hudEnabled) {
      state.headerHidden = true;
    }
    syncHudClasses();
    if (window.__SPACEBOUND_AUTH__) {
      window.__SPACEBOUND_AUTH__.setAppState(state.appState);
    }
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.mobileAppState = state.appState;
    }
  };

  window.__starboundOnLayoutChanged = function (width, height, interfaceScale) {
    state.layout = { width, height, interfaceScale };
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.canvasLayout = state.layout;
    }
  };

  window.__starboundOnTextInputChanged = function (active) {
    state.engineTextInputActive = Boolean(active);
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.engineTextInputActive = state.engineTextInputActive;
    }
    if (state.engineTextInputActive) {
      if (state.isTouchDevice || state.hudEnabled) {
        openMobileKeyboard(false);
      }
    } else if (!state.kbdManuallyOpened) {
      closeMobileKeyboard();
    }
  };

  // =========================================================================
  // Barra de Teclado Nativo (Diff-sync compatível com Android Gboard e iOS)
  // =========================================================================
  let kbdPrevValue = '';

  function resetKbdBuffer() {
    kbdPrevValue = '';
    if (kbdInput) kbdInput.value = '';
  }

  function openMobileKeyboard(manual = true) {
    if (!kbdBar || !kbdInput) return;
    if (manual) state.kbdManuallyOpened = true;
    resetKbdBuffer();
    kbdBar.classList.add('open');
    try {
      kbdInput.focus({ preventScroll: true });
    } catch (e) {
      try { kbdInput.focus(); } catch (e2) { }
    }
  }

  function closeMobileKeyboard() {
    if (!kbdBar || !kbdInput) return;
    state.kbdManuallyOpened = false;
    kbdBar.classList.remove('open');
    resetKbdBuffer();
    try { kbdInput.blur(); } catch (e) { }
    if (canvas) {
      try { canvas.focus({ preventScroll: true }); } catch (e) { }
    }
  }

  if (kbdInput) {
    const stopProp = (e) => e.stopPropagation();
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend'].forEach((ev) => {
      kbdBar.addEventListener(ev, stopProp);
    });

    // Impede que digitar na barra acione teclas do SDL3 (WASD, I, E, etc.)
    ['keydown', 'keypress', 'keyup'].forEach((ev) => {
      kbdInput.addEventListener(ev, (e) => {
        e.stopPropagation();
      });
    });

    kbdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && kbdInput.value.length === 0) {
        e.preventDefault();
        tapKey('Backspace', 35);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        tapKey('Return', 45);
        resetKbdBuffer();
        if (state.appState === 2) {
          // No chat in-game, fecha o teclado ao enviar
          closeMobileKeyboard();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        tapKey('Esc', 45);
        closeMobileKeyboard();
      }
    });

    kbdInput.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'deleteContentBackward' && kbdInput.value.length === 0) {
        tapKey('Backspace', 35);
      }
    });

    kbdInput.addEventListener('input', () => {
      const nextVal = kbdInput.value;
      // Encontra prefixo comum entre valor anterior e atual (suporta autocorreção/swipe/colar)
      let p = 0;
      const minLen = Math.min(kbdPrevValue.length, nextVal.length);
      while (p < minLen && kbdPrevValue[p] === nextVal[p]) {
        p++;
      }
      const deletedCount = kbdPrevValue.length - p;
      const addedText = nextVal.slice(p);
      for (let i = 0; i < deletedCount; i++) {
        forceKeyEdge('Backspace', true);
        forceKeyEdge('Backspace', false);
      }
      if (addedText.length > 0) {
        sendText(addedText);
      }
      kbdPrevValue = nextVal;
    });

    const btnBksp = document.getElementById('mkbd-bksp');
    const btnClear = document.getElementById('mkbd-clear');
    const btnEnter = document.getElementById('mkbd-enter');
    const btnClose = document.getElementById('mkbd-close');

    if (btnBksp) {
      let bkspInterval = null;
      const startBksp = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (kbdInput.value.length > 0) {
          kbdInput.value = kbdInput.value.slice(0, -1);
          kbdPrevValue = kbdInput.value;
        }
        tapKey('Backspace', 30);
        clearInterval(bkspInterval);
        bkspInterval = setInterval(() => {
          if (kbdInput.value.length > 0) {
            kbdInput.value = kbdInput.value.slice(0, -1);
            kbdPrevValue = kbdInput.value;
          }
          tapKey('Backspace', 30);
        }, 90);
      };
      const stopBksp = (e) => {
        e.stopPropagation();
        clearInterval(bkspInterval);
        bkspInterval = null;
      };
      btnBksp.addEventListener('pointerdown', startBksp);
      btnBksp.addEventListener('pointerup', stopBksp);
      btnBksp.addEventListener('pointercancel', stopBksp);
      btnBksp.addEventListener('pointerleave', stopBksp);
    }

    if (btnClear) {
      btnClear.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        resetKbdBuffer();
        for (let i = 0; i < 36; i++) {
          forceKeyEdge('Backspace', true);
          forceKeyEdge('Backspace', false);
        }
        kbdInput.focus();
      });
    }

    if (btnEnter) {
      btnEnter.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        tapKey('Return', 45);
        resetKbdBuffer();
        if (state.appState === 2) {
          closeMobileKeyboard();
        }
      });
    }

    if (btnClose) {
      btnClose.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeMobileKeyboard();
      });
    }
  }

  // =========================================================================
  // Interceptação Multi-Touch & Pinch-to-Zoom no Canvas
  // =========================================================================
  function clientToCanvasPos(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const cw = canvas.width || rect.width || 1;
    const ch = canvas.height || rect.height || 1;
    const sx = rect.width > 0 ? cw / rect.width : 1;
    const sy = rect.height > 0 ? ch / rect.height : 1;
    return {
      x: Math.max(0, Math.min(cw, (clientX - rect.left) * sx)),
      y: Math.max(0, Math.min(ch, (clientY - rect.top) * sy)),
    };
  }

  function getDefaultAimPos() {
    if (state.lastAimCanvasPos) return state.lastAimCanvasPos;
    const cw = (canvas && canvas.width) || 800;
    const ch = (canvas && canvas.height) || 400;
    return { x: cw * 0.62, y: ch * 0.5 };
  }

  if (canvas) {
    const activePointers = new Map();
    let primaryPointerId = null;
    let primaryButton = 0;
    let pinching = false;
    let pinchStartDist = 0;
    let pinchStartZoom = 2.0;

    function shouldInterceptCanvasPointer(e) {
      if (e.pointerType === 'touch') return true;
      if (state.hudEnabled && state.touchMode === 'right') return true;
      return false;
    }

    function distanceBetweenTwoPointers() {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY);
    }

    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (!shouldInterceptCanvasPointer(e)) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { }

        if (activePointers.size === 1) {
          pinching = false;
          const pos = clientToCanvasPos(e.clientX, e.clientY);
          state.lastAimCanvasPos = pos;
          primaryPointerId = e.pointerId;
          primaryButton = state.touchMode === 'right' || state.altFireHeld ? 2 : 0;
          sendMouseButton(primaryButton, true, pos.x, pos.y);
        } else if (activePointers.size === 2) {
          // 2 dedos => entra em Pinch-to-Zoom e cancela clique acidental
          if (primaryPointerId !== null) {
            const pos = state.lastAimCanvasPos || clientToCanvasPos(e.clientX, e.clientY);
            sendMouseButton(primaryButton, false, pos.x, pos.y);
            primaryPointerId = null;
          }
          pinching = true;
          pinchStartDist = Math.max(10, distanceBetweenTwoPointers());
          pinchStartZoom = getZoom();
        }
      },
      { capture: true, passive: false }
    );

    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!activePointers.has(e.pointerId)) return;
        e.preventDefault();
        e.stopImmediatePropagation();

        activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

        if (pinching && activePointers.size >= 2) {
          const curDist = distanceBetweenTwoPointers();
          const ratio = curDist / Math.max(10, pinchStartDist);
          const nextZoom = setZoom(pinchStartZoom * ratio);
          showToast(`Zoom ${nextZoom.toFixed(1)}x`, 900);
        } else if (e.pointerId === primaryPointerId) {
          const pos = clientToCanvasPos(e.clientX, e.clientY);
          state.lastAimCanvasPos = pos;
          sendMouseMove(pos.x, pos.y);
        }
      },
      { capture: true, passive: false }
    );

    const endCanvasPointer = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      e.preventDefault();
      e.stopImmediatePropagation();

      activePointers.delete(e.pointerId);
      if (e.pointerId === primaryPointerId) {
        const pos = clientToCanvasPos(e.clientX, e.clientY);
        state.lastAimCanvasPos = pos;
        sendMouseButton(primaryButton, false, pos.x, pos.y);
        primaryPointerId = null;
      }
      if (activePointers.size < 2) {
        pinching = false;
      }
    };

    canvas.addEventListener('pointerup', endCanvasPointer, { capture: true, passive: false });
    canvas.addEventListener('pointercancel', endCanvasPointer, { capture: true, passive: false });
  }

  // =========================================================================
  // Proteção Global: impede controles HUD de vazar pointerup para o SDL3
  // =========================================================================
  function isolateElementFromSdl(el) {
    if (!el) return;
    const stop = (e) => {
      e.stopPropagation();
    };
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchstart', 'touchmove', 'touchend'].forEach((ev) => {
      el.addEventListener(ev, stop);
    });
  }

  if (mobileHud) {
    mobileHud.querySelectorAll('.mhud-interactive').forEach(isolateElementFromSdl);
  }

  // =========================================================================
  // Joystick Analógico Virtual (Movimento A / D / W / S)
  // =========================================================================
  const joyBase = document.getElementById('mhud-joystick');
  const joyKnob = document.getElementById('mhud-joystick-knob');

  if (joyBase && joyKnob) {
    let joyPointerId = null;
    let joyOriginX = 0;
    let joyOriginY = 0;
    let joyMaxRadius = 42;

    function updateJoystick(clientX, clientY) {
      const dx = clientX - joyOriginX;
      const dy = clientY - joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, joyMaxRadius);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clampedDist;
      const ky = Math.sin(angle) * clampedDist;

      joyKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      const nx = kx / joyMaxRadius;
      const ny = ky / joyMaxRadius;

      sendKey('A', nx < -0.24);
      sendKey('D', nx > 0.24);
      sendKey('S', ny > 0.48);
      sendKey('W', ny < -0.62);
    }

    function resetJoystick() {
      joyPointerId = null;
      joyBase.classList.remove('active');
      joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
      sendKey('A', false);
      sendKey('D', false);
      sendKey('S', false);
      sendKey('W', false);
    }

    joyBase.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (joyPointerId !== null) return;
      joyPointerId = e.pointerId;
      const rect = joyBase.getBoundingClientRect();
      joyOriginX = rect.left + rect.width / 2;
      joyOriginY = rect.top + rect.height / 2;
      joyMaxRadius = Math.max(28, rect.width * 0.36);
      joyBase.classList.add('active');
      try { joyBase.setPointerCapture(e.pointerId); } catch (err) { }
      updateJoystick(e.clientX, e.clientY);
    });

    joyBase.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      updateJoystick(e.clientX, e.clientY);
    });

    const endJoy = (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      resetJoystick();
    };
    joyBase.addEventListener('pointerup', endJoy);
    joyBase.addEventListener('pointercancel', endJoy);
    window.addEventListener('blur', resetJoystick);
  }

  // =========================================================================
  // Botões Hold (Pular, Interagir, Tech) & Tap (Hotbar, Menus)
  // =========================================================================
  function bindHoldKeyButton(el, keyName) {
    if (!el) return;
    let activePid = null;

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (activePid !== null) return;
      activePid = e.pointerId;
      el.classList.add('pressed');
      try { el.setPointerCapture(e.pointerId); } catch (err) { }
      sendKey(keyName, true);
    });

    const release = (e) => {
      if (activePid === null || (e && e.pointerId !== undefined && e.pointerId !== activePid)) return;
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      activePid = null;
      el.classList.remove('pressed');
      sendKey(keyName, false);
    };

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    window.addEventListener('blur', () => release(null));
  }

  function bindTapKeyButton(el, keyName, onAfterTap) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      tapKey(keyName, 55);
      if (typeof onAfterTap === 'function') onAfterTap();
      setTimeout(() => el.classList.remove('pressed'), 120);
    });
  }

  bindHoldKeyButton(document.getElementById('mhud-btn-jump'), 'Space');
  bindHoldKeyButton(document.getElementById('mhud-btn-interact'), 'E');
  bindHoldKeyButton(document.getElementById('mhud-btn-tech'), 'F');

  // Botão rápido de Ataque Secundário / Botão Direito (segurar)
  const btnAltFire = document.getElementById('mhud-btn-altfire');
  if (btnAltFire) {
    let altPid = null;
    btnAltFire.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (altPid !== null) return;
      altPid = e.pointerId;
      state.altFireHeld = true;
      btnAltFire.classList.add('pressed');
      try { btnAltFire.setPointerCapture(e.pointerId); } catch (err) { }
      const pos = getDefaultAimPos();
      sendMouseButton(2, true, pos.x, pos.y);
    });
    const releaseAlt = (e) => {
      if (altPid === null || (e && e.pointerId !== undefined && e.pointerId !== altPid)) return;
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      altPid = null;
      state.altFireHeld = false;
      btnAltFire.classList.remove('pressed');
      const pos = getDefaultAimPos();
      sendMouseButton(2, false, pos.x, pos.y);
    };
    btnAltFire.addEventListener('pointerup', releaseAlt);
    btnAltFire.addEventListener('pointercancel', releaseAlt);
    window.addEventListener('blur', () => releaseAlt(null));
  }

  // Alternar Modo de Toque (Esquerdo Primário <-> Direito Parede/Alt)
  if (btnModeSwitch) {
    btnModeSwitch.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.touchMode = state.touchMode === 'left' ? 'right' : 'left';
      updateToggleButtonsUi();
      showToast(
        state.touchMode === 'right'
          ? 'Modo Direito (R): Parede de fundo / Ataque secundário'
          : 'Modo Esquerdo (L): Atacar / Minerar / Clicar'
      );
    });
  }

  // Toggle Shift (1x1 precisão / andar devagar)
  if (btnShiftToggle) {
    btnShiftToggle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.shiftLocked = !state.shiftLocked;
      sendKey('LShift', state.shiftLocked);
      updateToggleButtonsUi();
      showToast(state.shiftLocked ? 'Precisão 1×1 / Andar (Shift) ATIVO' : 'Precisão 1×1 desativada');
    });
  }

  // Toggle Alt (Destacar objetos interativos)
  if (btnHighlightToggle) {
    btnHighlightToggle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.altHighlightLocked = !state.altHighlightLocked;
      sendKey('LAlt', state.altHighlightLocked);
      updateToggleButtonsUi();
      showToast(state.altHighlightLocked ? 'Destaque de objetos (Alt) ATIVO' : 'Destaque desativado');
    });
  }

  // Hotbar rápida (1-6, R=Matter Manipulator, X=Trocar barra)
  document.querySelectorAll('[data-tap-key]').forEach((btn) => {
    bindTapKeyButton(btn, btn.getAttribute('data-tap-key'));
  });

  // Botão Chat (abre chat com Enter + abre teclado nativo)
  const btnChat = document.getElementById('mhud-btn-chat');
  if (btnChat) {
    btnChat.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      tapKey('Return', 45);
      openMobileKeyboard(true);
    });
  }

  // Botão Teclado Virtual (abre em qualquer tela: Login, Personagem, Chat)
  const btnKbd = document.getElementById('mhud-btn-kbd');
  if (btnKbd) {
    btnKbd.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (kbdBar && kbdBar.classList.contains('open')) {
        closeMobileKeyboard();
      } else {
        openMobileKeyboard(true);
      }
    });
  }

  // Zoom - / +
  const btnZoomOut = document.getElementById('mhud-btn-zoom-out');
  const btnZoomIn = document.getElementById('mhud-btn-zoom-in');
  if (btnZoomOut) {
    btnZoomOut.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = setZoom(Math.round((getZoom() - 0.5) * 2) / 2);
      showToast(`Zoom ${next.toFixed(1)}x`);
    });
  }
  if (btnZoomIn) {
    btnZoomIn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = setZoom(Math.round((getZoom() + 0.5) * 2) / 2);
      showToast(`Zoom ${next.toFixed(1)}x`);
    });
  }

  // Minimizar / Restaurar joystick e botões de gameplay
  if (btnToggleControls) {
    btnToggleControls.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.controlsMinimized = !state.controlsMinimized;
      if (state.controlsMinimized) releaseAllHeldKeys();
      syncHudClasses();
      showToast(state.controlsMinimized ? 'Controles ocultos (toque 🎮 para voltar)' : 'Controles visíveis');
    });
  }

  // Fullscreen + travar paisagem
  const btnHudFs = document.getElementById('mhud-btn-fullscreen');
  if (btnHudFs) {
    btnHudFs.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      requestFullscreenAndLandscape();
    });
  }

  // Mostrar/ocultar barra superior desktop (e console log)
  const btnHudHeader = document.getElementById('mhud-btn-header');
  if (btnHudHeader) {
    btnHudHeader.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.headerHidden = !state.headerHidden;
      syncHudClasses();
    });
  }

  // Botão na barra superior para ligar/desligar Controles Touch manualmente (útil em tablet/desktop)
  if (btnMobileMode) {
    btnMobileMode.addEventListener('click', () => {
      state.hudEnabled = !state.hudEnabled;
      if (!state.hudEnabled) {
        releaseAllHeldKeys();
      }
      syncHudClasses();
      showToast(state.hudEnabled ? 'Controles Mobile/Touch ATIVADOS' : 'Controles Mobile/Touch DESATIVADOS');
    });
  }

  // Aviso de orientação retrato
  if (btnRotateFullscreen) {
    btnRotateFullscreen.addEventListener('click', () => {
      requestFullscreenAndLandscape();
    });
  }
  if (btnRotateDismiss) {
    btnRotateDismiss.addEventListener('click', () => {
      document.body.classList.add('rotate-hint-dismissed');
    });
  }

  // Desbloqueio de WebAudio no 1º toque (exigido no iOS Safari / Android Chrome)
  const unlockAudio = () => {
    try {
      if (window.Module && window.Module.SDL3 && window.Module.SDL3.audioContext && window.Module.SDL3.audioContext.state === 'suspended') {
        window.Module.SDL3.audioContext.resume().catch(() => { });
      }
    } catch (e) { }
  };
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });

  window.addEventListener('resize', updateOrientationClasses);
  window.addEventListener('orientationchange', updateOrientationClasses);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAllHeldKeys();
  });

  // Inicialização
  updateOrientationClasses();
  updateToggleButtonsUi();
  syncHudClasses();

  // API pública para diagnóstico e testes automatizados
  window.__STARBOUND_MOBILE__ = {
    getState: () => ({ ...state, heldKeys: Array.from(heldKeys) }),
    setHudEnabled: (v) => {
      state.hudEnabled = Boolean(v);
      syncHudClasses();
    },
    setTouchMode: (m) => {
      state.touchMode = m === 'right' ? 'right' : 'left';
      updateToggleButtonsUi();
    },
    openKeyboard: () => openMobileKeyboard(true),
    closeKeyboard: () => closeMobileKeyboard(),
    sendKey,
    tapKey,
    sendText,
    sendMouseMove,
    sendMouseButton,
    setZoom,
    getZoom,
  };
})();

/**
 * SpaceBound — Controlador de Música de Perseguição / Combate
 * - Mantém 100% das músicas originais do jogo durante Menu, SpawnPlanet, Nave e Planetas.
 * - Quando o jogador está sendo perseguido pela Polícia da Federação Galáctica ou em Batalha Espacial 2D,
 *   reduz suavemente a música nativa e toca "Cyberpunk 2077 OST - NCPD Prowl" (/audio/ncpd_prowl.mp3) em loop!
 * - Ao despistar os policiais (escondido fora do raio de vista ou fugindo do planeta) ou encerrar a batalha,
 *   faz fade-out em NCPD Prowl e restaura imediatamente as músicas originais do jogo.
 */
(function () {
  'use strict';

  const CHASE_TRACK_URL = '/audio/ncpd_prowl.mp3';
  const CHASE_TRACK_NAME = 'Cyberpunk 2077 OST - NCPD Prowl';

  let chaseAudio = null;
  let fadeTimer = null;
  let combatActive = false;
  let policeMode = false;
  let muted = false;
  let userVolume = 0.7;
  let lastDucked = null;
  let audioLoadedOk = false;

  function duckNativeMusic(shouldDuck) {
    const flag = Boolean(shouldDuck);
    if (flag === lastDucked) return;
    lastDucked = flag;
    try {
      if (window.Module && typeof window.Module.ccall === 'function') {
        window.Module.ccall('starbound_set_native_music_ducked', null, ['number'], [flag ? 1 : 0]);
      }
    } catch {}
  }

  function ensureAudioElement() {
    if (!chaseAudio) {
      chaseAudio = new Audio(CHASE_TRACK_URL);
      chaseAudio.loop = true;
      chaseAudio.preload = 'metadata';
      chaseAudio.volume = 0;
      chaseAudio.addEventListener('canplay', () => { audioLoadedOk = true; });
      chaseAudio.addEventListener('error', () => { audioLoadedOk = false; });
    }
    return chaseAudio;
  }

  function targetVolume() {
    if (!combatActive || muted) return 0;
    return Math.max(0, Math.min(1, 0.85 * userVolume));
  }

  function fadeToTarget() {
    const el = ensureAudioElement();
    if (fadeTimer) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
    const goal = targetVolume();
    if (goal > 0 && el.paused) {
      el.play().catch(() => {});
    }
    fadeTimer = setInterval(() => {
      const cur = el.volume;
      const g = targetVolume();
      const diff = g - cur;
      if (Math.abs(diff) <= 0.04) {
        el.volume = g;
        if (g <= 0.001 && !el.paused) {
          el.pause();
          el.currentTime = 0;
        }
        clearInterval(fadeTimer);
        fadeTimer = null;
      } else {
        el.volume = Math.max(0, Math.min(1, cur + (diff > 0 ? 0.05 : -0.05)));
      }
    }, 40);
  }

  // Garante desbloqueio de reprodução no primeiro gesto do usuário se já estiver em perseguição
  const unlock = () => {
    if (combatActive && !muted && chaseAudio && chaseAudio.paused) {
      chaseAudio.play().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  function syncTestState() {
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.cyberpunkMusic = {
        active: combatActive && !muted,
        track: combatActive ? 'ncpd_prowl' : 'original',
        trackName: combatActive ? CHASE_TRACK_NAME : 'Original Game Soundtrack',
        audioSrc: combatActive ? CHASE_TRACK_URL : null,
        audioLoadedOk,
        policeMode,
        muted,
      };
    }
  }

  function setCombatMode(isActive, isPolice = false) {
    const nextActive = Boolean(isActive);
    const nextPolice = nextActive && Boolean(isPolice);
    const changed = (nextActive !== combatActive) || (nextPolice !== policeMode);
    combatActive = nextActive;
    policeMode = nextPolice;

    if (combatActive) {
      duckNativeMusic(!muted);
      ensureAudioElement();
      if (changed || (chaseAudio && chaseAudio.paused && !muted)) {
        fadeToTarget();
      }
    } else {
      duckNativeMusic(false);
      if (changed || (chaseAudio && !chaseAudio.paused)) {
        fadeToTarget();
      }
    }
    syncTestState();
  }

  // Sincroniza com o controle deslizante "Música" nas Opções do jogo
  window.__spaceboundSetMusicVolume = function (vol) {
    userVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (chaseAudio && combatActive && !muted) {
      chaseAudio.volume = targetVolume();
    }
  };

  window.__SPACEBOUND_AUDIO__ = {
    setCombatMode,
    toggleMute() {
      muted = !muted;
      if (combatActive) {
        duckNativeMusic(!muted);
        fadeToTarget();
      } else {
        duckNativeMusic(false);
      }
      syncTestState();
      return muted;
    },
    getState: () => ({
      active: combatActive && !muted,
      track: combatActive ? 'ncpd_prowl' : 'original',
      trackName: combatActive ? CHASE_TRACK_NAME : 'Original Game Soundtrack',
      audioSrc: combatActive ? CHASE_TRACK_URL : null,
      playing: Boolean(chaseAudio && !chaseAudio.paused),
      policeMode,
      muted,
      volume: userVolume,
    }),
  };

  syncTestState();
})();

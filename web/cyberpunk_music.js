/**
 * SpaceBound — Controlador de Música da Polícia da Federação Galáctica (Exterminadores T-800)
 * - Mantém 100% das músicas originais do jogo durante exploração normal, SpawnPlanet e nave.
 * - Quando o jogador está procurado (wantedStars > 0 / horda de Exterminadores ativa), reduz suavemente
 *   a música nativa e toca "Cyberpunk 2077 OST - NCPD Prowl" (/audio/ncpd_prowl.mp3) em loop contínuo.
 * - NÃO permite silenciar ou desligar a música policial durante a perseguição/horda!
 * - Ao eliminar toda a horda e zerar o nível de procurado (0★), faz fade-out e restaura a trilha original.
 */
(function () {
  'use strict';

  const CHASE_TRACK_URL = '/audio/ncpd_prowl.mp3';
  const CHASE_TRACK_NAME = 'Cyberpunk 2077 OST - NCPD Prowl';
  const MIN_POLICE_VOLUME = 0.48;

  let chaseAudio = null;
  let fadeTimer = null;
  let combatActive = false;
  let policeMode = false;
  let userVolume = 0.75;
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
      chaseAudio.preload = 'auto';
      chaseAudio.muted = false;
      chaseAudio.volume = 0;
      chaseAudio.addEventListener('canplay', () => { audioLoadedOk = true; });
      chaseAudio.addEventListener('error', () => { audioLoadedOk = false; });
      // Impede pausa manual ou silenciamento externo enquanto a horda policial estiver ativa
      chaseAudio.addEventListener('pause', () => {
        if (combatActive && policeMode) {
          setTimeout(() => {
            if (combatActive && policeMode && chaseAudio && chaseAudio.paused) {
              chaseAudio.muted = false;
              chaseAudio.play().catch(() => {});
            }
          }, 80);
        }
      });
    }
    return chaseAudio;
  }

  function targetVolume() {
    if (!combatActive) return 0;
    const desired = 0.85 * userVolume;
    // Durante alerta policial, não permite desligar (mantém volume mínimo audível)
    return policeMode
      ? Math.max(MIN_POLICE_VOLUME, Math.min(1, desired))
      : Math.max(0, Math.min(1, desired));
  }

  function fadeToTarget() {
    const el = ensureAudioElement();
    if (fadeTimer) {
      clearInterval(fadeTimer);
      fadeTimer = null;
    }
    const goal = targetVolume();
    if (goal > 0) {
      el.muted = false;
      if (el.paused) el.play().catch(() => {});
    }
    fadeTimer = setInterval(() => {
      const cur = el.volume;
      const g = targetVolume();
      if (g > 0) el.muted = false;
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

  // Watchdog: garante que a música policial nunca fique muda/pausada durante horda ativa
  setInterval(() => {
    if (!combatActive || !policeMode) return;
    const el = ensureAudioElement();
    if (el.muted) el.muted = false;
    if (el.volume < MIN_POLICE_VOLUME && !fadeTimer) {
      el.volume = targetVolume();
    }
    if (el.paused) {
      el.play().catch(() => {});
    }
  }, 1400);

  const unlock = () => {
    if (combatActive && chaseAudio) {
      chaseAudio.muted = false;
      if (chaseAudio.paused) chaseAudio.play().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  function syncTestState() {
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.cyberpunkMusic = {
        active: combatActive,
        track: combatActive ? 'ncpd_prowl' : 'original',
        trackName: combatActive ? CHASE_TRACK_NAME : 'Original Game Soundtrack',
        audioSrc: combatActive ? CHASE_TRACK_URL : null,
        audioLoadedOk,
        policeMode,
        muted: false,
        canMutePolice: false,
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
      duckNativeMusic(true);
      ensureAudioElement();
      if (changed || (chaseAudio && chaseAudio.paused)) {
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

  window.__spaceboundSetMusicVolume = function (vol) {
    userVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (chaseAudio && combatActive) {
      chaseAudio.volume = targetVolume();
    }
  };

  window.__SPACEBOUND_AUDIO__ = {
    setCombatMode,
    // Desabilitado propositalmente: música de policiais não pode ser desligada!
    toggleMute() {
      syncTestState();
      return false;
    },
    getState: () => ({
      active: combatActive,
      track: combatActive ? 'ncpd_prowl' : 'original',
      trackName: combatActive ? CHASE_TRACK_NAME : 'Original Game Soundtrack',
      audioSrc: combatActive ? CHASE_TRACK_URL : null,
      playing: Boolean(chaseAudio && !chaseAudio.paused),
      policeMode,
      muted: false,
      canMutePolice: false,
      volume: userVolume,
    }),
  };

  syncTestState();
})();

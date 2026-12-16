/**
 * SpaceBound Online — HUD da Polícia da Federação Galáctica (Exterminadores T-800 em Horda por Teleporte)
 * - Sem sistema de batalha espacial de naves (removido conforme solicitação).
 * - Sem fuga por tempo: o nível de procurado só zera ao eliminar toda a horda teleportada na zona marcada.
 * - Música policial (NCPD Prowl) obrigatória durante toda a horda (sem opção de desligar).
 */
(function () {
  'use strict';

  const st = {
    telemetry: null,
    lastShownArrestSummary: '',
    lastShownClearedMsg: '',
    clearedToastTimer: null,
  };

  const root = document.createElement('div');
  root.id = 'sb-police-root';
  root.innerHTML = `
    <div id="sb-wanted-hud" role="status" aria-live="polite">
      <div class="sb-wanted-title">🤖 EXTERMINADORES DA FEDERAÇÃO (T-800)</div>
      <div id="sb-wanted-stars" class="sb-wanted-stars">☆☆☆☆☆</div>
      <div id="sb-wanted-sub" class="sb-wanted-sub"></div>
      <div class="sb-horde-box">
        <div class="sb-horde-meta">
          <span id="sb-horde-wave">ONDA 1/1</span>
          <span id="sb-horde-count">HORDA: TELEPORTANDO...</span>
        </div>
        <div class="sb-horde-bar-bg">
          <div id="sb-horde-bar-fill"></div>
        </div>
      </div>
      <div id="sb-crime-zone-tag" class="sb-crime-zone-tag"></div>
      <span class="sb-music-locked-pill">🔊 NCPD Prowl — Alerta Máximo</span>
    </div>

    <div id="sb-horde-cleared-toast"></div>

    <div id="sb-arrest-modal" role="dialog" aria-modal="true" aria-label="Prisão pela Federação Galáctica">
      <div class="sb-arrest-card">
        <h2>⛓ PRESO PELA FEDERAÇÃO GALÁCTICA</h2>
        <div id="sb-arrest-summary" class="sb-arrest-desc"></div>
        <button id="sb-arrest-close" class="sb-arrest-btn" type="button">ENTENDIDO (SPAWNPLANET)</button>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const $ = (id) => document.getElementById(id);

  function updatePoliceAudio() {
    const t = st.telemetry || {};
    const stars = Math.max(0, Math.min(5, Number(t.wantedStars) || 0));
    const inPoliceAlert = stars > 0;
    if (window.__SPACEBOUND_AUDIO__) {
      window.__SPACEBOUND_AUDIO__.setCombatMode(inPoliceAlert, inPoliceAlert);
    }
  }

  function updatePoliceHud() {
    const t = st.telemetry || {};
    const stars = Math.max(0, Math.min(5, Number(t.wantedStars) || 0));
    const hud = $('sb-wanted-hud');

    if (stars > 0) {
      hud.classList.add('visible');
      $('sb-wanted-stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);

      const tierTxt = stars >= 5
        ? 'NÍVEL MÁXIMO 5★ — T-800, Drones HK & Robôs Exterminadores!'
        : (stars >= 3
          ? 'Esquadrão T-800 + Drones Caçadores teleportando na área!'
          : 'Exterminadores T-800 teleportados perto de você!');
      const lootTxt = (t.stolenCount || t.crimePixels)
        ? ` | Em risco: ${t.stolenCount || 0} item(ns), ${t.crimePixels || 0} px`
        : '';
      $('sb-wanted-sub').textContent = tierTxt + lootTxt;

      const rem = Math.max(0, Number(t.hordeRemaining) || 0);
      const tot = Math.max(0, Number(t.hordeTotal) || 0);
      const wave = Math.max(1, Number(t.hordeWave) || 1);
      const maxW = Math.max(1, Number(t.hordeMaxWaves) || (stars >= 5 ? 3 : (stars >= 3 ? 2 : 1)));

      $('sb-horde-wave').textContent = `ONDA ${wave}/${maxW}`;
      if (tot > 0) {
        $('sb-horde-count').textContent = `RESTAM: ${rem}/${tot}`;
        const pct = Math.max(4, Math.min(100, (rem / tot) * 100));
        $('sb-horde-bar-fill').style.width = `${pct.toFixed(1)}%`;
      } else {
        $('sb-horde-count').textContent = 'TELEPORTANDO HORDA...';
        $('sb-horde-bar-fill').style.width = '100%';
      }

      const zoneEl = $('sb-crime-zone-tag');
      if (t.crimeZoneActive) {
        const zx = Math.round(Number(t.crimeZoneX) || 0);
        const zy = Math.round(Number(t.crimeZoneY) || 0);
        zoneEl.textContent = `📍 Zona de Infração (${zx}, ${zy}) — Elimine toda a horda para zerar!`;
      } else {
        zoneEl.textContent = '⚠ Sem fuga por tempo — sobreviva e elimine toda a horda!';
      }
    } else {
      hud.classList.remove('visible');
    }

    if (t.lastHordeClearedMsg && t.lastHordeClearedMsg !== st.lastShownClearedMsg && stars === 0) {
      st.lastShownClearedMsg = t.lastHordeClearedMsg;
      const toast = $('sb-horde-cleared-toast');
      toast.textContent = '✓ ' + t.lastHordeClearedMsg;
      toast.classList.add('visible');
      clearTimeout(st.clearedToastTimer);
      st.clearedToastTimer = setTimeout(() => toast.classList.remove('visible'), 6500);
    }

    if (t.lastArrestSummary && t.lastArrestSummary !== st.lastShownArrestSummary && stars === 0) {
      st.lastShownArrestSummary = t.lastArrestSummary;
      $('sb-arrest-summary').textContent = t.lastArrestSummary;
      $('sb-arrest-modal').classList.add('visible');
    }
  }

  $('sb-arrest-close').addEventListener('click', () => {
    $('sb-arrest-modal').classList.remove('visible');
    if (typeof window.__focusGameCanvas__ === 'function') window.__focusGameCanvas__();
  });

  window.__spaceboundUpdateTelemetry = function (jsonStr) {
    try {
      st.telemetry = JSON.parse(jsonStr);
      window.__SPACEBOUND_TELEMETRY__ = st.telemetry;
      updatePoliceHud();
      updatePoliceAudio();
    } catch {}
  };

  window.__SPACEBOUND_POLICE__ = {
    getState: () => ({ telemetry: st.telemetry }),
  };
})();

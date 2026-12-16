/**
 * SpaceBound — Cliente de Autenticação Segura (Supabase Auth via Rotas Protegidas /api/auth/*)
 *
 * - Usa cookies HttpOnly gerenciados pelo backend (/api/auth/login, /signup, /recover, /me, /logout).
 * - Nunca armazena JWT nem chaves secretas em localStorage.
 * - Exibe o formulário limpo diretamente sobre o background oficial do jogo.
 * - Após autenticar, o motor entra direto no jogo sem pedir login novamente nem passar pelo Menu Principal.
 */
(function () {
  'use strict';

  const style = document.createElement('style');
  style.textContent = `
    #sb-auth-gate {
      display: none;
      width: 100%;
      max-width: 370px;
      padding: 20px 22px;
      border-radius: 14px;
      background: rgba(10, 5, 12, 0.78);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border: 1px solid rgba(255, 48, 88, 0.36);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.76), 0 0 32px rgba(225, 16, 56, 0.14), inset 0 1px 0 rgba(255, 190, 205, 0.1);
      text-align: left;
      flex-direction: column;
      gap: 12px;
    }
    #sb-auth-gate.visible { display: flex; }
    .sb-auth-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      background: rgba(18, 9, 18, 0.85);
      padding: 4px;
      border-radius: 10px;
      border: 1px solid rgba(255, 72, 108, 0.18);
    }
    .sb-auth-tab {
      background: transparent;
      border: none;
      color: #a1a1aa;
      padding: 8px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .sb-auth-tab.active {
      background: linear-gradient(135deg, #be123c, #e11d48);
      color: #fff;
      box-shadow: 0 2px 12px rgba(225, 29, 72, 0.42);
    }
    .sb-auth-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .sb-auth-field label {
      font-size: 11.5px;
      color: #e4e4e7;
      font-weight: 500;
    }
    .sb-auth-field input {
      width: 100%;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(255, 120, 145, 0.24);
      background: rgba(6, 4, 10, 0.82);
      color: #f8fafc;
      font-size: 14px;
      outline: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .sb-auth-field input:focus {
      border-color: #fb7185;
      box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.22);
    }
    .sb-auth-msg {
      font-size: 12px;
      min-height: 16px;
      line-height: 1.4;
      color: #fca5a5;
    }
    .sb-auth-msg.ok { color: #86efac; }
    .sb-auth-submit {
      width: 100%;
      padding: 11px;
      border-radius: 9px;
      border: 1px solid rgba(255, 120, 148, 0.65);
      background: linear-gradient(135deg, #be123c, #e11d48);
      color: #fff;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.3px;
      cursor: pointer;
      box-shadow: 0 8px 24px rgba(225, 29, 72, 0.42);
    }
    .sb-auth-submit:hover:not(:disabled) { filter: brightness(1.1); }
    .sb-auth-submit:disabled { opacity: 0.55; cursor: not-allowed; }
    .sb-auth-link {
      background: none;
      border: none;
      color: #fda4af;
      font-size: 12px;
      text-align: center;
      cursor: pointer;
      padding: 2px;
    }
    .sb-auth-link:hover { text-decoration: underline; background: none; }
    @media (max-height: 520px) {
      #sb-auth-gate {
        padding: 10px 14px;
        gap: 6px;
        max-width: 340px;
      }
      .sb-auth-tabs { padding: 3px; }
      .sb-auth-tab { padding: 5px; font-size: 12px; }
      .sb-auth-field { gap: 3px; }
      .sb-auth-field label { font-size: 11px; }
      .sb-auth-field input { padding: 6px 10px; font-size: 12.5px; }
      .sb-auth-msg { min-height: 0; font-size: 11px; }
      .sb-auth-submit { padding: 8px; font-size: 13px; }
      .sb-auth-link { font-size: 11.5px; padding: 0; }
    }

    /* Barra de Informações da Conta + Botão Logout na Tela de Seleção/Criação de Personagem */
    #sb-account-bar {
      position: fixed;
      top: max(10px, env(safe-area-inset-top, 10px));
      left: 50%;
      transform: translateX(-50%);
      z-index: 28;
      display: none;
      align-items: center;
      gap: 12px;
      max-width: calc(100vw - 24px);
      padding: 7px 12px 7px 14px;
      border-radius: 999px;
      background: rgba(7, 13, 27, 0.88);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border: 1px solid rgba(125, 211, 252, 0.35);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
      color: #f1f5f9;
      font-size: 12.5px;
      pointer-events: auto;
    }
    #sb-account-bar.visible { display: flex; }
    .sb-acc-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #22c55e;
      box-shadow: 0 0 8px rgba(34, 197, 94, 0.85);
      flex-shrink: 0;
    }
    .sb-acc-meta {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      text-align: left;
    }
    .sb-acc-email {
      font-weight: 600;
      color: #f8fafc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 240px;
    }
    .sb-acc-sub {
      font-size: 10.5px;
      color: #94a3b8;
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .sb-acc-badge {
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.4px;
      background: rgba(56, 189, 248, 0.16);
      border: 1px solid rgba(56, 189, 248, 0.42);
      color: #7dd3fc;
    }
    .sb-acc-badge.admin {
      background: rgba(245, 158, 11, 0.18);
      border-color: rgba(245, 158, 11, 0.55);
      color: #fcd34d;
    }
    .sb-acc-logout {
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid rgba(248, 113, 113, 0.55);
      background: rgba(127, 29, 29, 0.55);
      color: #fecaca;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: all 0.15s ease;
    }
    .sb-acc-logout:hover {
      background: rgba(220, 38, 38, 0.8);
      border-color: #f87171;
      color: #fff;
    }
    @media (max-width: 640px) {
      #sb-account-bar {
        top: max(46px, calc(env(safe-area-inset-top, 0px) + 46px));
        gap: 8px;
        padding: 6px 10px 6px 12px;
        font-size: 11.5px;
      }
      .sb-acc-email { max-width: 150px; }
      .sb-acc-logout { padding: 5px 10px; font-size: 11px; }
    }
  `;
  document.head.appendChild(style);

  let currentUser = null;
  let mode = 'login'; // 'login' | 'signup' | 'recover'
  let resolveAuth = null;
  let accountBarEl = null;
  let currentAppState = 0; // 0=splash, 1=title/charselect, 2=ingame
  let forceShowAccountBar = false;

  function ensureAccountBarDom() {
    if (accountBarEl) return accountBarEl;
    const bar = document.createElement('div');
    bar.id = 'sb-account-bar';
    bar.setAttribute('aria-label', 'Conta Conectada');
    bar.innerHTML = `
      <span class="sb-acc-dot" aria-hidden="true"></span>
      <div class="sb-acc-meta">
        <span class="sb-acc-email" id="sb-acc-email">-</span>
        <span class="sb-acc-sub">
          <span class="sb-acc-badge" id="sb-acc-badge">CONECTADO</span>
          <span id="sb-acc-server">SpaceBound Principal</span>
        </span>
      </div>
      <button id="sb-acc-logout-btn" class="sb-acc-logout" type="button" title="Sair da conta e voltar ao login">🚪 Sair</button>
    `;
    document.body.appendChild(bar);
    bar.querySelector('#sb-acc-logout-btn').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      logout();
    });
    accountBarEl = bar;
    return bar;
  }

  function updateAccountBarVisibility() {
    const email = (currentUser && currentUser.email) || (window.__STARBOUND_TEST_STATE__ && window.__STARBOUND_TEST_STATE__.loggedInEmail) || '';
    const ov = document.getElementById('launcher-overlay');
    const loaderVisible = Boolean(ov && ov.style.display !== 'none' && !ov.classList.contains('fade-out'));
    const onTitleOrCharScreen = (currentAppState === 1 || forceShowAccountBar) && currentAppState !== 2;
    const shouldShow = Boolean(email && !loaderVisible && onTitleOrCharScreen);

    if (!shouldShow) {
      if (accountBarEl) accountBarEl.classList.remove('visible');
      return;
    }

    const bar = ensureAccountBarDom();
    const isAdmin = Boolean((currentUser && currentUser.isAdmin) || email.toLowerCase() === 'admin@teste.com');
    bar.querySelector('#sb-acc-email').textContent = email;
    const badge = bar.querySelector('#sb-acc-badge');
    badge.textContent = isAdmin ? 'ADMIN' : 'ONLINE';
    badge.classList.toggle('admin', isAdmin);
    bar.classList.add('visible');
  }

  function ensureGateDom() {
    let gate = document.getElementById('sb-auth-gate');
    if (gate) return gate;

    const host = document.getElementById('sb-auth-slot') || document.querySelector('.loader-box') || document.body;
    gate = document.createElement('form');
    gate.id = 'sb-auth-gate';
    gate.autocomplete = 'on';
    gate.innerHTML = `
      <div class="sb-auth-tabs" id="sb-auth-tabs">
        <button type="button" class="sb-auth-tab active" data-mode="login">Entrar</button>
        <button type="button" class="sb-auth-tab" data-mode="signup">Cadastrar</button>
      </div>
      <div class="sb-auth-field">
        <label for="sb-auth-email">E-mail</label>
        <input id="sb-auth-email" type="email" required autocomplete="email" placeholder="piloto@exemplo.com" />
      </div>
      <div class="sb-auth-field" id="sb-auth-pass-wrap">
        <label for="sb-auth-pass">Senha</label>
        <input id="sb-auth-pass" type="password" minlength="6" autocomplete="current-password" placeholder="Sua senha" />
      </div>
      <div id="sb-auth-msg" class="sb-auth-msg"></div>
      <button id="sb-auth-submit" class="sb-auth-submit" type="submit">Entrar e Jogar</button>
      <button id="sb-auth-forgot" class="sb-auth-link" type="button">Esqueci minha senha</button>
    `;
    host.appendChild(gate);

    const setMode = (nextMode) => {
      mode = nextMode;
      const msg = gate.querySelector('#sb-auth-msg');
      msg.textContent = '';
      msg.classList.remove('ok');
      gate.querySelectorAll('.sb-auth-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === (mode === 'signup' ? 'signup' : 'login'));
      });
      const passWrap = gate.querySelector('#sb-auth-pass-wrap');
      const passInput = gate.querySelector('#sb-auth-pass');
      const submitBtn = gate.querySelector('#sb-auth-submit');
      const forgotBtn = gate.querySelector('#sb-auth-forgot');

      if (mode === 'recover') {
        passWrap.style.display = 'none';
        passInput.required = false;
        submitBtn.textContent = 'Enviar link de recuperação';
        forgotBtn.textContent = 'Voltar para o login';
      } else if (mode === 'signup') {
        passWrap.style.display = 'flex';
        passInput.required = true;
        passInput.autocomplete = 'new-password';
        submitBtn.textContent = 'Criar conta e jogar';
        forgotBtn.textContent = 'Já tenho conta';
      } else {
        passWrap.style.display = 'flex';
        passInput.required = true;
        passInput.autocomplete = 'current-password';
        submitBtn.textContent = 'Entrar e Jogar';
        forgotBtn.textContent = 'Esqueci minha senha';
      }
    };

    gate.querySelectorAll('.sb-auth-tab').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.dataset.mode));
    });
    gate.querySelector('#sb-auth-forgot').addEventListener('click', () => {
      setMode(mode === 'login' ? 'recover' : 'login');
    });

    gate.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = gate.querySelector('#sb-auth-email').value.trim().toLowerCase();
      const password = gate.querySelector('#sb-auth-pass').value;
      const msg = gate.querySelector('#sb-auth-msg');
      const btn = gate.querySelector('#sb-auth-submit');
      msg.textContent = '';
      msg.classList.remove('ok');
      btn.disabled = true;

      try {
        const endpoint = mode === 'signup' ? '/api/auth/signup' : (mode === 'recover' ? '/api/auth/recover' : '/api/auth/login');
        const payload = mode === 'recover' ? { email } : { email, password };
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          msg.textContent = data.error || 'Falha na autenticação.';
          return;
        }
        if (mode === 'recover' || data.emailConfirmationRequired) {
          msg.classList.add('ok');
          msg.textContent = data.message || 'Verifique seu e-mail para continuar.';
          return;
        }
        if (data.authenticated && data.user) {
          currentUser = data.user;
          applyAuthenticatedUser(currentUser);
          try {
            const ae = document.activeElement;
            if (ae && gate.contains(ae)) ae.blur();
          } catch {}
          gate.classList.remove('visible');
          if (resolveAuth) {
            const done = resolveAuth;
            resolveAuth = null;
            done(currentUser);
          }
        }
      } catch {
        msg.textContent = 'Erro de conexão com o servidor de autenticação.';
      } finally {
        btn.disabled = false;
      }
    });

    return gate;
  }

  function applyAuthenticatedUser(user) {
    if (!user) return;
    if (window.__STARBOUND_TEST_STATE__ && user.email) {
      window.__STARBOUND_TEST_STATE__.loggedInEmail = user.email;
      window.__STARBOUND_TEST_STATE__.supabaseUserId = user.id;
      window.__STARBOUND_TEST_STATE__.supabaseIsAdmin = Boolean(user.isAdmin);
    }
    if (window.__SPACEBOUND_ADMIN__) {
      window.__SPACEBOUND_ADMIN__.refresh();
    }
    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout) btnLogout.style.display = 'inline-flex';
    updateAccountBarVisibility();
  }

  async function checkSession() {
    try {
      const res = await fetch('/api/auth/me?t=' + Date.now(), { credentials: 'same-origin' });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.authenticated && data.user) {
        currentUser = data.user;
        applyAuthenticatedUser(currentUser);
        return currentUser;
      }
    } catch {}
    return null;
  }

  async function ensureSession(runtimeConfig, onNeedLogin) {
    if (!runtimeConfig || !runtimeConfig.authRequired) {
      return null;
    }
    const existing = await checkSession();
    if (existing) return existing;

    if (typeof onNeedLogin === 'function') onNeedLogin();
    const gate = ensureGateDom();
    gate.classList.add('visible');
    const emailInput = gate.querySelector('#sb-auth-email');
    if (emailInput) setTimeout(() => emailInput.focus(), 60);
    return new Promise((resolve) => {
      resolveAuth = resolve;
    });
  }

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    currentUser = null;
    try {
      localStorage.removeItem('starbound_local_db_v1');
    } catch {}
    window.location.reload();
  }

  window.__SPACEBOUND_AUTH__ = {
    checkSession,
    ensureSession,
    logout,
    getUser: () => currentUser,
    setAppState: (stateCode) => {
      currentAppState = Number(stateCode) || 0;
      if (currentAppState === 2) forceShowAccountBar = false;
      updateAccountBarVisibility();
    },
    setCharScreenVisible: (visible) => {
      forceShowAccountBar = Boolean(visible);
      if (visible && currentAppState === 0) currentAppState = 1;
      updateAccountBarVisibility();
    },
    refreshAccountBar: updateAccountBarVisibility,
  };
})();

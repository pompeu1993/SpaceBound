/**
 * SpaceBound — Cliente de Autenticação Segura (Supabase Auth via Rotas Protegidas /api/auth/*)
 *
 * - Usa cookies HttpOnly gerenciados pelo backend (/api/auth/login, /signup, /recover, /me, /logout).
 * - Nunca armazena JWT nem chaves secretas em localStorage.
 * - Só aparece quando o app está em modo online com Supabase Auth ativo (authRequired: true).
 */
(function () {
  'use strict';

  const style = document.createElement('style');
  style.textContent = `
    #sb-auth-gate {
      display: none;
      width: 100%;
      max-width: 360px;
      margin-top: 4px;
      padding: 20px;
      border-radius: 14px;
      background: rgba(11, 18, 34, 0.92);
      border: 1px solid rgba(56, 189, 248, 0.32);
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65);
      text-align: left;
      flex-direction: column;
      gap: 12px;
    }
    #sb-auth-gate.visible { display: flex; }
    .sb-auth-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      background: rgba(15, 23, 42, 0.85);
      padding: 4px;
      border-radius: 10px;
    }
    .sb-auth-tab {
      background: transparent;
      border: none;
      color: #94a3b8;
      padding: 8px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .sb-auth-tab.active {
      background: linear-gradient(135deg, #0284c7, #2563eb);
      color: #fff;
    }
    .sb-auth-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .sb-auth-field label {
      font-size: 11.5px;
      color: #94a3b8;
      font-weight: 500;
    }
    .sb-auth-field input {
      width: 100%;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(5, 8, 17, 0.85);
      color: #f8fafc;
      font-size: 14px;
      outline: none;
    }
    .sb-auth-field input:focus {
      border-color: #38bdf8;
    }
    .sb-auth-msg {
      font-size: 12px;
      min-height: 16px;
      line-height: 1.4;
      color: #f87171;
    }
    .sb-auth-msg.ok { color: #4ade80; }
    .sb-auth-submit {
      width: 100%;
      padding: 11px;
      border-radius: 9px;
      border: 1px solid #38bdf8;
      background: linear-gradient(135deg, #0284c7, #2563eb);
      color: #fff;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
    }
    .sb-auth-submit:disabled { opacity: 0.55; cursor: not-allowed; }
    .sb-auth-link {
      background: none;
      border: none;
      color: #7dd3fc;
      font-size: 12px;
      text-align: center;
      cursor: pointer;
      padding: 4px;
    }
    .sb-auth-link:hover { text-decoration: underline; background: none; }
  `;
  document.head.appendChild(style);

  let currentUser = null;
  let mode = 'login'; // 'login' | 'signup' | 'recover'
  let resolveAuth = null;

  function ensureGateDom() {
    let gate = document.getElementById('sb-auth-gate');
    if (gate) return gate;

    const box = document.querySelector('.loader-box') || document.body;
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
      <button id="sb-auth-submit" class="sb-auth-submit" type="submit">Entrar no SpaceBound</button>
      <button id="sb-auth-forgot" class="sb-auth-link" type="button">Esqueci minha senha</button>
    `;
    box.appendChild(gate);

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
        submitBtn.textContent = 'Entrar no SpaceBound';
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
    return new Promise((resolve) => {
      resolveAuth = resolve;
    });
  }

  async function logout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    currentUser = null;
    window.location.reload();
  }

  window.__SPACEBOUND_AUTH__ = {
    checkSession,
    ensureSession,
    logout,
    getUser: () => currentUser,
  };
})();

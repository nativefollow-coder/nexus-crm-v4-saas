/**
 * NEXUS CRM v5 — app.js PATCH
 * =====================================================================
 * Este arquivo contém SOMENTE os trechos de app.js que devem ser
 * substituídos. O restante do arquivo permanece idêntico.
 *
 * INSTRUÇÕES:
 *   1. Abra /public/js/app.js
 *   2. Localize cada função indicada abaixo e substitua pelo bloco novo.
 *   3. NÃO altere upgradeToPro() nem setupUpgradeButton().
 * =====================================================================
 */

// ═══════════════════════════════════════════════════════════════════
// PATCH 1 — Substituir a função setupLoginThemeToggle() inteira
// Localização: linha ~120 de app.js
// MOTIVO: Ideia 1 — lógica do dropdown TEMA na tela de login +
//         aplicação da classe login-theme-professional no body +
//         persistência em localStorage + sincronização com Corporate.
// ═══════════════════════════════════════════════════════════════════

// ── Login Theme Toggle (IDEIA 1) ─────────────────────────────────
function setupLoginThemeToggle() {
  // ── COR: swatches existentes (comportamento preservado) ──────────
  // (já tratados por bindThemeSwatches — nada a fazer aqui)

  // ── TEMA: dropdown Galáxia / Profissional ────────────────────────
  const group   = document.getElementById('auth-login-theme-group');
  const btn     = document.getElementById('auth-login-theme-btn');
  const options = document.querySelectorAll('.ltt-option');

  if (!group || !btn) return;

  // Restaura o tema de login salvo em localStorage
  const saved = localStorage.getItem('nexus_login_theme') || 'galaxy';
  applyLoginTheme(saved);
  markLoginThemeOption(saved);

  // Abre / fecha o dropdown ao clicar no botão TEMA
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = group.classList.toggle('open');
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });

  // Fecha o dropdown ao clicar fora
  document.addEventListener('click', (e) => {
    if (!group.contains(e.target)) {
      group.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
  });

  // Seleciona uma opção
  options.forEach(opt => {
    opt.addEventListener('click', (e) => {
      e.stopPropagation();
      const ltt = opt.dataset.ltt;
      applyLoginTheme(ltt);
      markLoginThemeOption(ltt);
      localStorage.setItem('nexus_login_theme', ltt);
      group.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    });
  });
}

/**
 * Aplica o tema visual à tela de login.
 * @param {'galaxy'|'professional'} theme
 */
function applyLoginTheme(theme) {
  if (theme === 'professional') {
    document.body.classList.add('login-theme-professional');
  } else {
    document.body.classList.remove('login-theme-professional');
  }
}

/**
 * Marca a opção ativa no dropdown de tema de login.
 * @param {string} theme
 */
function markLoginThemeOption(theme) {
  document.querySelectorAll('.ltt-option').forEach(opt => {
    opt.classList.toggle('active', opt.dataset.ltt === theme);
  });
}


// ═══════════════════════════════════════════════════════════════════
// PATCH 2 — Substituir a função bindAuthUI() inteira
// Localização: linha ~832 de app.js
// MOTIVO: Ideia 7 — binding do botão "Esqueceu a senha?" e do modal.
// ═══════════════════════════════════════════════════════════════════

// ── Auth UI bindings ──────────────────────────────────────────────
function bindAuthUI() {
  document.getElementById('login-submit') ?.addEventListener('click', signIn);
  document.getElementById('signup-submit')?.addEventListener('click', signUp);
  document.getElementById('logout-btn')   ?.addEventListener('click', signOut);

  document.querySelectorAll('[data-auth-tab]').forEach(btn =>
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab))
  );

  document.getElementById('task-title-in')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addTask(); }
  });

  // IDEIA 7: "Esqueceu a senha?" — abre o modal de recuperação
  document.getElementById('forgot-password-link')?.addEventListener('click', () => {
    const overlay = document.getElementById('forgot-overlay');
    if (overlay) {
      overlay.classList.add('open');
      // Pré-preenche o email do campo de login, se houver
      const loginEmail   = document.getElementById('login-email')?.value.trim();
      const forgotEmail  = document.getElementById('forgot-email');
      if (forgotEmail && loginEmail) forgotEmail.value = loginEmail;
      forgotEmail?.focus();
    }
  });

  // IDEIA 7: Fecha o modal de senha ao pressionar ESC
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const forgotOverlay = document.getElementById('forgot-overlay');
      if (forgotOverlay?.classList.contains('open')) {
        // closeForgotModal é importada/exposta de auth.js
        if (typeof window.closeForgotModal === 'function') window.closeForgotModal();
      }
    }
  });
}


// ═══════════════════════════════════════════════════════════════════
// PATCH 3 — Substituir a linha de import no topo do arquivo
// Localização: linhas 17-20 de app.js
// MOTIVO: Adicionar sendPasswordReset e closeForgotModal ao import
//         (necessário para o Ideia 7).
// ═══════════════════════════════════════════════════════════════════

// ANTES (linhas 17-20):
// import {
//   initAuth, showAuthScreen, hideAuthScreen,
//   signIn, signUp, signOut, switchAuthTab
// } from './auth.js';

// DEPOIS — substituir pelo bloco abaixo:
// import {
//   initAuth, showAuthScreen, hideAuthScreen,
//   signIn, signUp, signOut, switchAuthTab,
//   sendPasswordReset, closeForgotModal
// } from './auth.js';

// NOTA: Como sendPasswordReset e closeForgotModal já são expostos via
// window.sendPasswordReset / window.closeForgotModal no auth.js (chamado
// diretamente pelo HTML), a importação acima é opcional mas recomendada
// para clareza. Se preferir não alterar o import, o código funciona
// igualmente porque auth.js define window.sendPasswordReset e
// window.closeForgotModal antes que qualquer onclick seja acionado.


// ═══════════════════════════════════════════════════════════════════
// PATCH 4 — Sincronização tema de login → app (após login bem-sucedido)
// Localização: dentro da callback onLogin do initAuth() (~linha 65)
// MOTIVO: Se o usuário estava com tema "Profissional" na tela de login,
//         aplicar o tema Corporate no app após o login.
// ═══════════════════════════════════════════════════════════════════

// ANTES (trecho dentro de initAuth callback, após loadUserData):
//   await loadUserData(user);
//   await hideAuthScreen(isFirst);

// DEPOIS — inserir a linha marcada com ←NEW após hideAuthScreen:
//   await loadUserData(user);
//   await hideAuthScreen(isFirst);
//   syncLoginThemeToApp();     // ←NEW: Ideia 1 — sincroniza tema de login

// E adicionar esta função em qualquer lugar do arquivo (sugerido logo
// após setupLoginThemeToggle):

/**
 * Se o usuário logou com o tema "Profissional", aplica o tema Corporate
 * no app (somente se o usuário não tiver preferência própria salva).
 * Remove a classe login-theme-professional do body após o login.
 */
function syncLoginThemeToApp() {
  // Remove o tema de login do body (o app tem seu próprio visual)
  document.body.classList.remove('login-theme-professional');

  const loginTheme = localStorage.getItem('nexus_login_theme');
  if (loginTheme === 'professional') {
    // Aplica Corporate somente se o usuário não tiver um tema visual já salvo
    const savedVisual = userProfile?.preferences?.visualTheme;
    if (!savedVisual || savedVisual === 'galaxy') {
      applyVisualTheme('corporate', true);
    }
  }
}

/**
 * NEXUS CRM v5 — auth.js
 * =====================================================================
 * Handles all authentication flows: sign-up, sign-in, sign-out.
 * Manages the auth screen ↔ dashboard SPA transition.
 *
 * V5 additions:
 *  - sendPasswordReset()  → Ideia 7: recuperação de senha
 *  - closeForgotModal()   → fecha o modal de recuperação
 */

import { supabase as sb } from './supabase-client.js';
import { showToast } from './app.js';

// ── DOM refs ────────────────────────────────────────────────────
const authScreen  = document.getElementById('auth-screen');
const appShell    = document.getElementById('app');
const loginPane   = document.getElementById('login-pane');
const signupPane  = document.getElementById('signup-pane');
const authError   = document.getElementById('auth-error');
const loginBtn    = document.getElementById('login-submit');
const signupBtn   = document.getElementById('signup-submit');

// ── Auth state observer ─────────────────────────────────────────
/**
 * Subscribe to auth state changes.
 * Called once on page load — if a session exists, skip the auth screen.
 * @param {Function} onLogin  - called with user object when authenticated
 * @param {Function} onLogout - called when session ends
 */
export function initAuth(onLogin, onLogout) {
  sb.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
      onLogin(session.user);
    } else {
      onLogout();
    }
  });
}

// ── Show / hide auth screen ─────────────────────────────────────
export function showAuthScreen() {
  authScreen.classList.remove('hidden', 'collapsing');
  authScreen.style.display = 'flex';
  appShell.classList.remove('visible');
  appShell.style.pointerEvents = 'none';
}

/**
 * Smooth collapse: auth card shrinks away, then dashboard fades in.
 * On first login, triggers the warp-speed star animation.
 */
export async function hideAuthScreen(isFirstLogin = false) {
  authScreen.classList.add('collapsing');

  await new Promise(r => setTimeout(r, 480));
  authScreen.classList.add('hidden');
  authScreen.style.display = 'none';

  if (isFirstLogin) {
    await playWarpEffect();
  }

  appShell.classList.add('visible');
  appShell.style.pointerEvents = 'all';
  appShell.style.animation = 'dashboardReveal 0.5s ease both';
}

// ── Sign Up ─────────────────────────────────────────────────────
/**
 * Creates a new account. On success Supabase triggers the DB trigger
 * that creates the user's profile + 3 default lists automatically.
 */
export async function signUp() {
  const email    = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const name     = document.getElementById('signup-name').value.trim();

  clearAuthError();
  if (!email || !password || !name) return setAuthError('Preencha todos os campos.');
  if (password.length < 8)         return setAuthError('Senha deve ter no mínimo 8 caracteres.');

  setLoading(signupBtn, true);

  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { data: { full_name: name } }
  });

  setLoading(signupBtn, false);

  if (error) return setAuthError(translateError(error.message));

  // If email confirmation is required
  if (data.user && !data.session) {
    setAuthError('✉ Verifique seu email para confirmar o cadastro.', 'info');
    return;
  }

  // Session created immediately (email confirm disabled in Supabase)
  // onAuthStateChange will fire and call hideAuthScreen
}

// ── Sign In ─────────────────────────────────────────────────────
export async function signIn() {
  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;

  clearAuthError();
  if (!email || !password) return setAuthError('Preencha email e senha.');

  setLoading(loginBtn, true);

  const { error } = await sb.auth.signInWithPassword({ email, password });

  setLoading(loginBtn, false);

  if (error) return setAuthError(translateError(error.message));
  // onAuthStateChange fires → hideAuthScreen called from app.js
}

// ── Sign Out ────────────────────────────────────────────────────
export async function signOut() {
  await sb.auth.signOut();
  // Limpar qualquer estado local
  localStorage.clear();
  sessionStorage.clear();
  // Forçar recarga limpa para a tela de login
  window.location.href = '/';
}

// ── Password Reset (IDEIA 7) ─────────────────────────────────────
/**
 * Envia o email de recuperação de senha via Supabase.
 * Lê o email do campo #forgot-email dentro do modal de recuperação.
 */
export async function sendPasswordReset() {
  const emailInput  = document.getElementById('forgot-email');
  const feedback    = document.getElementById('forgot-feedback');
  const submitBtn   = document.getElementById('forgot-submit');
  const email       = emailInput?.value.trim();

  if (!email) {
    setForgotFeedback('Informe seu email.', 'error');
    return;
  }

  // Desabilita botão durante a requisição
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando...';
  }

  const { error } = await sb.auth.resetPasswordForEmail(email, {
    // Redireciona o usuário para a página de redefinição após clicar no link
    redirectTo: `${window.location.origin}/`
  });

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'ENVIAR LINK DE RECUPERAÇÃO';
  }

  if (error) {
    setForgotFeedback(translateError(error.message), 'error');
  } else {
    setForgotFeedback('✓ Link enviado! Verifique sua caixa de entrada.', 'success');
    if (emailInput) emailInput.value = '';
    // Fecha o modal automaticamente após 3 segundos
    setTimeout(() => {
      closeForgotModal();
    }, 3000);
  }
}

/** Fecha o modal de recuperação de senha */
export function closeForgotModal() {
  const overlay = document.getElementById('forgot-overlay');
  if (overlay) overlay.classList.remove('open');
  // Limpa o feedback ao fechar
  const feedback = document.getElementById('forgot-feedback');
  if (feedback) feedback.textContent = '';
  const emailInput = document.getElementById('forgot-email');
  if (emailInput) emailInput.value = '';
}

// ── Helpers ─────────────────────────────────────────────────────
function setAuthError(msg, type = 'error') {
  authError.textContent = msg;
  authError.style.color = type === 'info' ? 'var(--accent-text)' : 'var(--danger)';
}
function clearAuthError() {
  if (authError) authError.textContent = '';
}

/**
 * Exibe mensagem de feedback dentro do modal de recuperação de senha.
 * @param {string} msg
 * @param {'error'|'success'} type
 */
function setForgotFeedback(msg, type = 'error') {
  const el = document.getElementById('forgot-feedback');
  if (!el) return;
  el.textContent = msg;
  el.style.color = type === 'success' ? 'var(--success, #10b981)' : 'var(--danger, #ef4444)';
}

function setLoading(btn, on) {
  if (!btn) return;
  if (on) {
    btn.disabled = true;
    btn.dataset.originalText = btn.textContent;
    btn.innerHTML = `<span class="btn-loader"></span>Conectando...`;
  } else {
    btn.disabled = false;
    btn.textContent = btn.dataset.originalText || btn.textContent;
  }
}

/** Translate common Supabase error messages to Portuguese */
function translateError(msg) {
  if (msg.includes('Invalid login credentials')) return 'Email ou senha incorretos.';
  if (msg.includes('Email not confirmed'))        return 'Confirme seu email antes de entrar.';
  if (msg.includes('User already registered'))    return 'Este email já está cadastrado.';
  if (msg.includes('Password should be'))         return 'Senha muito fraca. Use no mínimo 8 caracteres.';
  if (msg.includes('rate limit'))                 return 'Muitas tentativas. Aguarde alguns minutos.';
  if (msg.includes('For security purposes'))      return 'Por segurança, aguarde antes de tentar novamente.';
  return msg;
}

// ── Auth Tab Switching ──────────────────────────────────────────
export function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`[data-auth-tab="${tab}"]`).classList.add('active');
  document.getElementById('login-pane').style.display  = tab === 'login'  ? 'block' : 'none';
  document.getElementById('signup-pane').style.display = tab === 'signup' ? 'block' : 'none';
  clearAuthError();
}

// ── Warp Speed Effect ────────────────────────────────────────────
/**
 * First-login onboarding: stars accelerate into hyperspace
 * before the dashboard settles in.
 */
async function playWarpEffect() {
  return new Promise(resolve => {
    const layer  = document.getElementById('warp-layer');
    const canvas = document.getElementById('warp-canvas');
    const ctx    = canvas.getContext('2d');

    layer.classList.remove('hidden');
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;

    const cx = canvas.width  / 2;
    const cy = canvas.height / 2;
    const STARS = 300;

    // Create stars with random angles from center
    const stars = Array.from({ length: STARS }, () => {
      const angle = Math.random() * Math.PI * 2;
      const dist  = Math.random() * 80 + 10;
      return {
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: Math.cos(angle),
        vy: Math.sin(angle),
        speed: Math.random() * 2 + 1,
        size:  Math.random() * 1.5 + 0.5,
        opacity: Math.random() * 0.8 + 0.2
      };
    });

    let progress = 0;
    const DURATION = 1800;
    let start = null;

    function frame(ts) {
      if (!start) start = ts;
      progress = (ts - start) / DURATION;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Warp acceleration curve
      const accel = Math.pow(progress, 2.5) * 18 + 1;
      const fade  = progress > 0.75 ? 1 - ((progress - 0.75) / 0.25) : 1;

      stars.forEach(s => {
        s.x += s.vx * s.speed * accel;
        s.y += s.vy * s.speed * accel;

        // Streak effect
        const streakLen = s.speed * accel * 3;
        const ex = s.x - s.vx * streakLen;
        const ey = s.y - s.vy * streakLen;

        const grad = ctx.createLinearGradient(ex, ey, s.x, s.y);
        grad.addColorStop(0, `rgba(255,255,255,0)`);
        grad.addColorStop(1, `rgba(255,255,255,${s.opacity * fade})`);

        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(s.x, s.y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = s.size;
        ctx.stroke();
      });

      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        // Fade out the warp layer
        layer.style.transition = 'opacity 0.3s ease';
        layer.style.opacity = '0';
        setTimeout(() => {
          layer.classList.add('hidden');
          layer.style.opacity = '';
          resolve();
        }, 320);
      }
    }

    requestAnimationFrame(frame);
  });
}

// ── Global exposure (needed for inline onclick in HTML) ──────────
window.sendPasswordReset = sendPasswordReset;
window.closeForgotModal  = closeForgotModal;
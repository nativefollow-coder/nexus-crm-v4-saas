/**
 * NEXUS CRM v5 — app.js
 * =====================================================================
 * Core application logic. Inclui:
 *  - Correções para Ideia 1 (COR + TEMA separados)
 *  - Dropdown funcional para tema de login
 *  - Sincronização tema de login → app (Corporate)
 *  - Recuperação de senha integrada
 *  - Stripe checkout, CRUD, temas, preferências, etc.
 * =====================================================================
 */

import sb from './supabase-client.js';
import {
  initAuth, showAuthScreen, hideAuthScreen,
  signIn, signUp, signOut, switchAuthTab,
  sendPasswordReset, closeForgotModal   // ← IDEIA 7
} from './auth.js';

// ── Constants ───────────────────────────────────────────────────
const PREMIUM_THEMES  = ['neon', 'ocean', 'abstract'];
const STATUS_MAP      = { new:'Novo', progress:'Em Progresso', waiting:'Aguardando', done:'Concluído' };
const STATUS_CLS      = { new:'s-new', progress:'s-progress', waiting:'s-waiting', done:'s-done' };
const PRIO_LBL        = { low:'Baixa', mid:'Média', high:'Alta' };
const PRIO_CLS        = { low:'tag-prio-low', mid:'tag-prio-mid', high:'tag-prio-high' };

// ⚠️ IMPORTANTE: Substitua pelo seu Price ID de teste do Stripe
const STRIPE_PRICE_ID = 'price_1234567890abcdef';  // ← COLOQUE AQUI SEU PRICE ID

// ── Application State ────────────────────────────────────────────
let currentUser = null;      // Supabase auth user
let userProfile = null;      // profiles table row
let lists       = [];        // User's list/dimension array
let tasks       = [];        // All loaded tasks (current list)
let activeListId = null;
let editingTaskId = null;

// Offline queue: mutations that failed due to network errors
let pendingQueue  = JSON.parse(localStorage.getItem('nexus_pending') || '[]');
let isOnline      = navigator.onLine;

// ── Boot ─────────────────────────────────────────────────────────
/**
 * Entry point — registers service worker, sets up auth listener,
 * shows auth screen initially.
 */
(async function boot() {
  registerServiceWorker();
  setupOnlineListeners();
  bindAuthUI();
  bindThemeSwatches();
  setupColorSwatchesToggle();  // ← NOVO: controle de exibição dos swatches COR
  setupLoginThemeToggle();     // ← NOVO: dropdown TEMA (Galáxia/Profissional)
  setupUpgradeButton();        // ← Stripe checkout

  // Init stars canvas
  initStarsCanvas();

  /**
   * initAuth subscribes to Supabase auth state changes.
   * When a session exists → login, when no session → logout.
   */
  initAuth(
    async (user) => {
      currentUser = user;
      const isFirst = !localStorage.getItem('nexus_seen_' + user.id);

      await loadUserData(user);
      await hideAuthScreen(isFirst);

      if (isFirst) {
        localStorage.setItem('nexus_seen_' + user.id, '1');
        showToast('🌌', 'Bem-vindo ao NEXUS CRM', 'Entre no multiverso das suas tarefas.', 'success');
      }

      syncLoginThemeToApp();   // ← NOVO: aplica Corporate se veio do tema Profissional
      flushPendingQueue();
    },
    () => {
      currentUser = null;
      userProfile = null;
      showAuthScreen();
      resetAppState();
    }
  );
})();

// ── Service Worker ───────────────────────────────────────────────
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw/service-worker.js')
      .then(reg => console.log('[SW] Registered:', reg.scope))
      .catch(err => console.warn('[SW] Failed:', err));

    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'SYNC_TASKS') flushPendingQueue();
    });
  }
}

// ── Online / Offline Detection ───────────────────────────────────
function setupOnlineListeners() {
  const banner = document.getElementById('offline-banner');

  window.addEventListener('online', () => {
    isOnline = true;
    banner.classList.remove('visible');
    showToast('📡', 'Conexão restaurada', 'Sincronizando dados...', 'success');
    flushPendingQueue();
  });

  window.addEventListener('offline', () => {
    isOnline = false;
    banner.classList.add('visible');
    showToast('📡', 'Sem conexão', 'Suas tarefas estão salvas localmente.', 'offline');
  });
}

// ─────────────────────────────────────────────────────────────────
// IDEIA 1: COR Swatches Toggle (exibe/esconde ao clicar em "COR")
// ─────────────────────────────────────────────────────────────────
function setupColorSwatchesToggle() {
  const colorLabel = document.querySelector('.auth-color-group .auth-theme-label');
  const swatchesDiv = document.getElementById('theme-swatches');
  if (!colorLabel || !swatchesDiv) return;

  // Por padrão, esconder swatches
  swatchesDiv.style.display = 'none';

  colorLabel.style.cursor = 'pointer';
  colorLabel.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = swatchesDiv.style.display === 'none';
    swatchesDiv.style.display = isHidden ? 'flex' : 'none';
  });

  // Clicar fora fecha os swatches
  document.addEventListener('click', (e) => {
    if (!swatchesDiv.contains(e.target) && !colorLabel.contains(e.target)) {
      swatchesDiv.style.display = 'none';
    }
  });
}

// ─────────────────────────────────────────────────────────────────
// IDEIA 1: Login Theme Toggle (Dropdown Galáxia / Profissional)
// ─────────────────────────────────────────────────────────────────
function setupLoginThemeToggle() {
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

/**
 * Sincroniza o tema escolhido na tela de login com o app.
 * Se o usuário estava com tema "Profissional", aplica o tema Corporate no app
 * (somente se não houver preferência salva).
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

// ── Load User Data from Supabase ─────────────────────────────────
async function loadUserData(user) {
  showSyncIndicator(true);

  try {
    const [profileRes, listsRes] = await Promise.all([
      sb.from('profiles').select('*').eq('id', user.id).single(),
      sb.from('lists').select('*').eq('user_id', user.id).order('position')
    ]);

    if (profileRes.error) throw profileRes.error;
    if (listsRes.error)   throw listsRes.error;

    userProfile = profileRes.data;
    lists       = listsRes.data;

    renderUserRow();
    applyPreferences(userProfile.preferences);

    if (lists.length > 0) {
      activeListId = lists[0].id;
      await loadTasks(activeListId);
    }

    renderLists();
    updateHeader();

  } catch (err) {
    showToast('⚠', 'Erro ao carregar dados', err.message, 'error');
  } finally {
    showSyncIndicator(false);
  }
}

// ── Tasks: Load ──────────────────────────────────────────────────
async function loadTasks(listId) {
  const { data, error } = await sb
    .from('tasks')
    .select('*')
    .eq('list_id', listId)
    .order('created_at', { ascending: false });

  if (error) {
    showToast('⚠', 'Erro ao carregar missões', error.message, 'error');
    tasks = [];
  } else {
    tasks = data;
  }

  renderTasks();
}

// ── Tasks: Create ────────────────────────────────────────────────
async function addTask() {
  const titleIn = document.getElementById('task-title-in');
  const title   = titleIn.value.trim();
  if (!title) {
    titleIn.classList.add('error');
    setTimeout(() => titleIn.classList.remove('error'), 800);
    return;
  }

  const optimistic = {
    id:          'optimistic_' + Date.now(),
    list_id:     activeListId,
    user_id:     currentUser.id,
    title,
    description: document.getElementById('task-desc-in').value.trim() || null,
    status:      document.getElementById('task-status-in').value,
    priority:    document.getElementById('task-priority-in').value,
    done:        document.getElementById('task-status-in').value === 'done',
    created_at:  new Date().toISOString()
  };

  tasks.unshift(optimistic);
  renderTasks();
  titleIn.value = '';
  document.getElementById('task-desc-in').value = '';

  if (!isOnline) {
    enqueuePending({ type: 'INSERT', payload: { ...optimistic, id: undefined } });
    showToast('📋', 'Missão salva', 'Será sincronizada quando houver conexão.', 'warning');
    return;
  }

  const { data, error } = await sb.from('tasks').insert({
    list_id:     activeListId,
    user_id:     currentUser.id,
    title:       optimistic.title,
    description: optimistic.description,
    status:      optimistic.status,
    priority:    optimistic.priority,
    done:        optimistic.done
  }).select().single();

  if (error) {
    tasks = tasks.filter(t => t.id !== optimistic.id);
    renderTasks();
    showToast('✕', 'Erro ao salvar', error.message, 'error');
  } else {
    const idx = tasks.findIndex(t => t.id === optimistic.id);
    if (idx !== -1) tasks[idx] = data;
    renderTasks();
    renderLists();
    showToast('🚀', 'Missão lançada!', title, 'success');
  }
}

// ── Tasks: Update ────────────────────────────────────────────────
async function saveTask() {
  const t = tasks.find(x => x.id === editingTaskId);
  if (!t) return;

  const newTitle = document.getElementById('modal-title-in').value.trim();
  if (!newTitle) return;

  const updates = {
    title:       newTitle,
    description: document.getElementById('modal-desc-in').value.trim() || null,
    status:      document.getElementById('modal-status-in').value,
    priority:    document.getElementById('modal-priority-in').value,
  };
  updates.done = updates.status === 'done';

  Object.assign(t, updates);
  closeModal();
  renderTasks();

  const { error } = await sb.from('tasks').update(updates).eq('id', editingTaskId);
  if (error) showToast('⚠', 'Erro ao atualizar', error.message, 'error');
  else showToast('✅', 'Missão atualizada', newTitle, 'success');
}

// ── Tasks: Delete ────────────────────────────────────────────────
async function deleteTask(id) {
  const card = document.querySelector(`[data-task-id="${id}"]`);
  if (card) {
    card.classList.add('absorbing');
    await new Promise(r => setTimeout(r, 650));
  }

  tasks = tasks.filter(t => t.id !== id);
  renderTasks();
  renderLists();

  const { error } = await sb.from('tasks').delete().eq('id', id);
  if (error) showToast('⚠', 'Erro ao excluir', error.message, 'error');
  else showToast('🌀', 'Missão absorvida', 'Destruída pelo buraco negro.', 'success');
}

// ── Tasks: Toggle Done ───────────────────────────────────────────
async function toggleDone(id) {
  const t = tasks.find(x => x.id === id);
  if (!t) return;

  t.done   = !t.done;
  t.status = t.done ? 'done' : 'new';
  renderTasks();
  renderLists();

  const { error } = await sb.from('tasks').update({ done: t.done, status: t.status }).eq('id', id);
  if (error) showToast('⚠', 'Erro ao atualizar', error.message, 'error');
}

// ── Lists: Create ────────────────────────────────────────────────
async function createList() {
  const val = document.getElementById('new-list-name-input').value.trim();
  if (!val) return;

  const colors = ['#7c3aed','#2563eb','#059669','#dc2626','#ea580c','#06b6d4','#8b5cf6'];
  const color  = colors[Math.floor(Math.random() * colors.length)];
  const pos    = lists.length;

  document.getElementById('new-list-modal').classList.remove('open');
  document.getElementById('new-list-name-input').value = '';

  const { data, error } = await sb.from('lists').insert({
    user_id:  currentUser.id,
    name:     val.toUpperCase(),
    color,
    position: pos
  }).select().single();

  if (error) {
    showToast('⚠', 'Erro ao criar dimensão', error.message, 'error');
  } else {
    lists.push(data);
    activeListId = data.id;
    tasks = [];
    renderLists();
    updateHeader();
    renderTasks();
    showToast('✨', `Dimensão criada!`, data.name, 'success');
  }
}

// ── Lists: Rename ────────────────────────────────────────────────
async function renameList(newName) {
  const l = lists.find(x => x.id === activeListId);
  if (!l || !newName) return;

  l.name = newName.toUpperCase();
  updateHeader();
  renderLists();

  const { error } = await sb.from('lists').update({ name: l.name }).eq('id', l.id);
  if (error) showToast('⚠', 'Erro ao renomear', error.message, 'error');
  else showToast('✎', 'Dimensão renomeada', l.name, 'success');
}

// ── Preferences: Save ────────────────────────────────────────────
let prefSaveTimer = null;
function savePreferences(prefs) {
  // Se não estiver logado, salva no localStorage temporário
  if (!userProfile) {
    const localPrefs = JSON.parse(localStorage.getItem('nexus_temp_prefs') || '{}');
    localStorage.setItem('nexus_temp_prefs', JSON.stringify({ ...localPrefs, ...prefs }));
    return;
  }
  
  userProfile.preferences = { ...userProfile.preferences, ...prefs };

  clearTimeout(prefSaveTimer);
  prefSaveTimer = setTimeout(async () => {
    showSyncIndicator(true);
    const { error } = await sb.from('profiles')
      .update({ preferences: userProfile.preferences })
      .eq('id', currentUser.id);
    showSyncIndicator(false);
    if (error) showToast('⚠', 'Erro ao salvar preferências', error.message, 'error');
  }, 800);
}

// ── Preferences: Apply ───────────────────────────────────────────
function applyPreferences(prefs) {
  if (!prefs) return;

  const root = document.documentElement;
  if (prefs.theme)       setColorTheme(prefs.theme, false);
  if (prefs.visualTheme) applyVisualTheme(prefs.visualTheme, false);
  if (prefs.density)     root.dataset.density    = prefs.density;
  if (prefs.animations)  root.dataset.animations = prefs.animations;
  if (prefs.glow       != null) updateGlow(prefs.glow,            false);
  if (prefs.blur       != null) updateBlur(prefs.blur,            false);
  if (prefs.transparency != null) updateTransparency(prefs.transparency, false);
  if (prefs.speed      != null) updateSpeed(prefs.speed,          false);

  document.getElementById('bh-wrap').style.display = prefs.blackhole === false ? 'none' : '';
  document.getElementById('stars-canvas').style.display = prefs.stars === false ? 'none' : '';

  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('glow-slider',    prefs.glow       ?? 70);
  set('blur-slider',    prefs.blur       ?? 24);
  set('trans-slider',   prefs.transparency ?? 3.5);
  set('speed-slider',   prefs.speed      ?? 250);

  syncRadio('[data-density]',   prefs.density    || 'comfortable');
  syncRadio('[data-anim]',      prefs.animations || 'full');

  document.querySelectorAll('.vt-card').forEach(c =>
    c.classList.toggle('active', c.dataset.vt === (prefs.visualTheme || 'galaxy'))
  );
}

function syncRadio(selector, value) {
  document.querySelectorAll(`.s-radio-btn${selector}`).forEach(b =>
    b.classList.toggle('active', b.dataset[Object.keys(b.dataset)[0]] === value)
  );
}

// ── Color Theme ──────────────────────────────────────────────────
function setColorTheme(t, persist = true) {
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('.theme-swatch, .s-swatch').forEach(el =>
    el.classList.toggle('active', el.dataset.t === t)
  );
  if (persist) savePreferences({ theme: t });
}

function bindThemeSwatches() {
  document.querySelectorAll('.theme-swatch, .s-swatch').forEach(sw =>
    sw.addEventListener('click', () => setColorTheme(sw.dataset.t))
  );
}

// ── Visual Theme ─────────────────────────────────────────────────
function applyVisualTheme(vt, persist = true) {
  if (PREMIUM_THEMES.includes(vt) && userProfile?.plan === 'free') {
    openPremiumModal(vt);
    return;
  }

  document.documentElement.dataset.visualTheme = vt;
  document.querySelectorAll('.vt-card').forEach(c =>
    c.classList.toggle('active', c.dataset.vt === vt)
  );
  if (persist) savePreferences({ visualTheme: vt });
  showToast('🎨', 'Tema ativado', document.querySelector(`[data-vt="${vt}"] .vt-name`)?.textContent || vt, 'success');
}

// ── Layout Controls ──────────────────────────────────────────────
function setDensity(d, btn, persist = true) {
  document.documentElement.dataset.density = d;
  document.querySelectorAll('.s-radio-btn[data-density]').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (persist) savePreferences({ density: d });
}

function setAnimations(a, btn, persist = true) {
  document.documentElement.dataset.animations = a;
  document.querySelectorAll('.s-radio-btn[data-anim]').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (persist) savePreferences({ animations: a });
}

function updateGlow(v, persist = true) {
  const el = document.getElementById('glow-val');
  if (el) el.textContent = v + '%';
  document.documentElement.style.setProperty('--glow-intensity', v / 100);
  if (persist) savePreferences({ glow: +v });
}

function updateBlur(v, persist = true) {
  const el = document.getElementById('blur-val');
  if (el) el.textContent = v + 'px';
  document.documentElement.style.setProperty('--blur-intensity', v + 'px');
  document.querySelectorAll('#sidebar, #topbar').forEach(el => {
    el.style.backdropFilter = `blur(${v}px)`;
    el.style.webkitBackdropFilter = `blur(${v}px)`;
  });
  if (persist) savePreferences({ blur: +v });
}

function updateTransparency(v, persist = true) {
  const el = document.getElementById('trans-val');
  if (el) el.textContent = parseFloat(v).toFixed(1) + '%';
  const alpha = parseFloat(v) / 100;
  document.documentElement.style.setProperty('--glass-bg',   `rgba(255,255,255,${alpha})`);
  document.documentElement.style.setProperty('--glass-bg-2', `rgba(255,255,255,${alpha * 1.7})`);
  if (persist) savePreferences({ transparency: +v });
}

function updateCardPad(v) {
  document.getElementById('card-pad-val').textContent = v + 'px';
  document.querySelectorAll('.task-card').forEach(c =>
    c.style.padding = `${v}px ${Math.round(v * 1.15)}px`
  );
}

function updateGap(v) {
  document.getElementById('gap-val').textContent = v + 'px';
  document.getElementById('tasks-wrap').style.gap = v + 'px';
}

function updateSpeed(v, persist = true) {
  const el = document.getElementById('speed-val');
  if (el) el.textContent = v + 'ms';
  document.documentElement.style.setProperty('--transition-speed', v + 'ms');
  if (persist) savePreferences({ speed: +v });
}

function togglePref(pref, el) {
  if (pref === 'launchAnim') {
    const btn = document.getElementById('launch-btn');
    btn.style.animation = el.checked ? '' : 'none';
  }
  savePreferences({ [pref]: el.checked });
}

function toggleBlackHole(el) {
  document.getElementById('bh-wrap').style.display = el.checked ? '' : 'none';
  savePreferences({ blackhole: el.checked });
}

function toggleStars(el) {
  document.getElementById('stars-canvas').style.display = el.checked ? '' : 'none';
  savePreferences({ stars: el.checked });
}

function resetSettings() {
  applyPreferences({
    theme: '', visualTheme: 'galaxy', density: 'comfortable',
    animations: 'full', glow: 70, blur: 24, transparency: 3.5,
    speed: 250, blackhole: true, stars: true
  });
  document.documentElement.style.cssText = '';
  savePreferences({ theme:'', visualTheme:'galaxy', density:'comfortable', animations:'full', glow:70, blur:24, transparency:3.5, speed:250, blackhole:true, stars:true });
  showToast('↺', 'Padrões restaurados', 'Configurações resetadas.', 'success');
}

// ── Premium Modal ─────────────────────────────────────────────────
function openPremiumModal(themeName) {
  const themeNameEl = document.getElementById('premium-theme-name');
  if (themeNameEl) themeNameEl.textContent = themeName || '';
  const overlay = document.getElementById('premium-overlay');
  if (overlay) overlay.classList.add('open');
}

function closePremiumModal() {
  const overlay = document.getElementById('premium-overlay');
  if (overlay) overlay.classList.remove('open');
}

// Listener para tecla ESC fechar o modal premium
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const premiumOverlay = document.getElementById('premium-overlay');
    if (premiumOverlay && premiumOverlay.classList.contains('open')) {
      closePremiumModal();
    }
  }
});

// ─────────────────────────────────────────────────────────────────
// 🆕 STRIPE CHECKOUT INTEGRATION
// ─────────────────────────────────────────────────────────────────

function setupUpgradeButton() {
  const upgradeBtn = document.querySelector('[data-action="upgrade"]') || 
                     document.getElementById('premium-upgrade-btn');

  if (upgradeBtn) {
    upgradeBtn.addEventListener('click', upgradeToPro);
  }
}

async function upgradeToPro(e) {
  const btn = e.currentTarget;
  const originalText = btn.textContent;

  if (!currentUser || !userProfile) {
    showToast('🔒', 'Login necessário', 'Faça login para assinar o PRO.', 'error');
    return;
  }

  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Redirecionando...';

  try {
    const successUrl = `${window.location.origin}/app?upgrade=success`;
    const cancelUrl  = `${window.location.origin}/app?upgrade=cancel`;

    const response = await fetch('/api/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        priceId: STRIPE_PRICE_ID,
        successUrl,
        cancelUrl,
        userId: currentUser.id
      })
    });

    const data = await response.json();

    if (data.url) {
      window.location.href = data.url;
    } else {
      throw new Error(data.error || 'URL de checkout não retornada.');
    }
  } catch (error) {
    console.error('Erro no upgrade:', error);
    showToast('❌', 'Falha no upgrade', error.message || 'Tente novamente mais tarde.', 'error');
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

window.upgradeToPro = upgradeToPro;

// ── Settings Panel ────────────────────────────────────────────────
function openSettings() {
  document.getElementById('settings-panel').classList.add('open');
  document.getElementById('settings-overlay').classList.add('open');

  const badge = document.getElementById('settings-plan');
  if (badge && userProfile) {
    badge.textContent  = userProfile.plan === 'pro' ? '★ PRO' : 'FREE';
    badge.className    = `settings-plan-badge ${userProfile.plan}`;
  }

  PREMIUM_THEMES.forEach(vt => {
    const card = document.querySelector(`[data-vt="${vt}"]`);
    if (card) card.classList.toggle('locked', userProfile?.plan === 'free');
  });
}
function closeSettings() {
  document.getElementById('settings-panel').classList.remove('open');
  document.getElementById('settings-overlay').classList.remove('open');
}

function switchTab(btn, tabId) {
  document.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.settings-pane').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('pane-' + tabId).classList.add('active');
}

// ── Render: Lists ────────────────────────────────────────────────
function renderLists() {
  const nav = document.getElementById('lists-nav');
  nav.innerHTML = '';

  lists.forEach(l => {
    const count = tasks.filter(t => t.list_id === l.id && !t.done).length;
    const el    = document.createElement('div');
    el.className = 'list-item' + (l.id === activeListId ? ' active' : '');
    el.innerHTML = `
      <span class="list-dot" style="background:${l.color}"></span>
      <span>${escHtml(l.name)}</span>
      ${count > 0 ? `<span class="list-badge">${count}</span>` : ''}`;
    el.onclick = async () => {
      activeListId = l.id;
      tasks = [];
      renderLists();
      updateHeader();
      renderTasks();
      await loadTasks(l.id);
    };
    nav.appendChild(el);
  });
}

function updateHeader() {
  const l = lists.find(x => x.id === activeListId);
  document.getElementById('header-list-name').textContent = l ? l.name : '—';
}

// ── Render: User Row ─────────────────────────────────────────────
function renderUserRow() {
  if (!userProfile) return;
  const name  = userProfile.display_name || userProfile.email.split('@')[0];
  const initl = name[0].toUpperCase();

  document.getElementById('user-avatar').textContent = initl;
  document.getElementById('user-name').textContent   = name;
  const planEl = document.getElementById('user-plan');
  planEl.textContent  = userProfile.plan === 'pro' ? '★ PRO' : 'FREE';
  planEl.className    = `user-plan ${userProfile.plan === 'pro' ? 'pro' : ''}`;
}

// ── Render: Tasks ────────────────────────────────────────────────
function renderTasks() {
  const wrap     = document.getElementById('tasks-wrap');
  const { q, st, pr } = getFilters();
  const clearBtn = document.getElementById('clear-filters-btn');
  clearBtn.classList.toggle('hidden', !q && !st && !pr);

  let filtered = tasks.filter(t => {
    if (q  && !t.title.toLowerCase().includes(q) && !(t.description||'').toLowerCase().includes(q)) return false;
    if (st && t.status   !== st) return false;
    if (pr && t.priority !== pr) return false;
    return true;
  });

  const noRes = document.getElementById('no-results');
  noRes.classList.toggle('visible', filtered.length === 0 && tasks.length > 0);

  wrap.querySelectorAll('.task-section').forEach(el => el.remove());

  const active = filtered.filter(t => !t.done);
  const done   = filtered.filter(t =>  t.done);

  function buildSection(label, items) {
    if (!items.length) return;
    const sec = document.createElement('div');
    sec.className = 'task-section';
    sec.innerHTML = `<div class="section-hd">
      <span class="section-hd-label">${label}</span>
      <span class="section-hd-line"></span>
      <span class="section-hd-count">${items.length}</span>
    </div>`;

    items.forEach(t => {
      const card = document.createElement('div');
      card.className = 'task-card' + (t.done ? ' done-card' : '');
      card.dataset.taskId  = t.id;
      card.dataset.priority = t.priority;
      const l = lists.find(x => x.id === t.list_id);
      const isOptimistic = String(t.id).startsWith('optimistic_');

      card.innerHTML = `
        <div class="task-cb ${t.done ? 'checked' : ''}" onclick="toggleDone('${t.id}')">
          ${t.done ? '<span class="cb-mark">✓</span>' : ''}
        </div>
        <div class="task-body">
          <div class="task-title">${escHtml(t.title)}</div>
          ${t.description ? `<div class="task-desc">${escHtml(t.description)}</div>` : ''}
          <div class="task-meta">
            <span class="tag tag-list">${l ? escHtml(l.name) : ''}</span>
            <span class="tag ${PRIO_CLS[t.priority]}">${PRIO_LBL[t.priority]}</span>
            <span class="tag-status">
              <span class="status-dot ${STATUS_CLS[t.status]}"></span>
              ${STATUS_MAP[t.status]}
            </span>
          </div>
        </div>
        <div class="task-actions">
          ${!isOptimistic ? `<button class="act-btn edit-btn" onclick="openEdit('${t.id}')" title="Editar">✎</button>` : ''}
          <button class="act-btn del-btn" onclick="deleteTask('${t.id}')" title="Excluir">✕</button>
        </div>`;
      if (isOptimistic) card.classList.add('saving');
      sec.appendChild(card);
    });

    wrap.appendChild(sec);
  }

  if (active.length === 0 && done.length === 0 && tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'task-section';
    empty.innerHTML = `<div class="empty-state"><div class="empty-icon">◎</div><div>Esta dimensão está vazia.</div><div style="color:var(--text-faint);font-size:11px">Lance sua primeira missão acima.</div></div>`;
    wrap.appendChild(empty);
  } else {
    if (active.length) buildSection('Missões Ativas', active);
    if (done.length)   buildSection('Concluídas', done);
  }

  updateStats();
}

function getFilters() {
  return {
    q:  document.getElementById('search-input')?.value.toLowerCase() || '',
    st: document.getElementById('filter-status')?.value  || '',
    pr: document.getElementById('filter-priority')?.value || ''
  };
}

function updateStats() {
  document.getElementById('stat-total').textContent = tasks.length;
  document.getElementById('stat-done').textContent  = tasks.filter(t => t.done).length;
  document.getElementById('stat-high').textContent  = tasks.filter(t => t.priority === 'high' && !t.done).length;
}

// ── Modal ─────────────────────────────────────────────────────────
function openEdit(id) {
  const t = tasks.find(x => x.id === id);
  if (!t) return;
  editingTaskId = id;
  document.getElementById('modal-title-in').value    = t.title;
  document.getElementById('modal-desc-in').value     = t.description || '';
  document.getElementById('modal-status-in').value   = t.status;
  document.getElementById('modal-priority-in').value = t.priority;
  document.getElementById('modal-overlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  editingTaskId = null;
}

// ── Title Edit ────────────────────────────────────────────────────
document.getElementById('edit-title-btn')?.addEventListener('click', () => {
  const nameEl  = document.getElementById('header-list-name');
  const inputEl = document.getElementById('header-title-edit');
  inputEl.value = nameEl.textContent;
  nameEl.style.display = 'none';
  document.getElementById('edit-title-btn').style.display = 'none';
  inputEl.classList.add('visible');
  inputEl.focus(); inputEl.select();
});

function commitTitleEdit() {
  const nameEl  = document.getElementById('header-list-name');
  const inputEl = document.getElementById('header-title-edit');
  const val     = inputEl.value.trim().toUpperCase();
  nameEl.style.display = '';
  document.getElementById('edit-title-btn').style.display = '';
  inputEl.classList.remove('visible');
  if (val) renameList(val);
}

document.getElementById('header-title-edit')?.addEventListener('blur',    commitTitleEdit);
document.getElementById('header-title-edit')?.addEventListener('keydown', e => {
  if (e.key === 'Enter')  commitTitleEdit();
  if (e.key === 'Escape') {
    document.getElementById('header-list-name').style.display = '';
    document.getElementById('edit-title-btn').style.display   = '';
    document.getElementById('header-title-edit').classList.remove('visible');
  }
});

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
      const loginEmail   = document.getElementById('login-email')?.value.trim();
      const forgotEmail  = document.getElementById('forgot-email');
      if (forgotEmail && loginEmail) forgotEmail.value = loginEmail;
      forgotEmail?.focus();
    }
  });

  // Fecha modal de recuperação com ESC
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const forgotOverlay = document.getElementById('forgot-overlay');
      if (forgotOverlay?.classList.contains('open')) {
        if (typeof closeForgotModal === 'function') closeForgotModal();
      }
    }
  });
}

// ── Offline Queue ─────────────────────────────────────────────────
function enqueuePending(op) {
  pendingQueue.push(op);
  localStorage.setItem('nexus_pending', JSON.stringify(pendingQueue));
}

async function flushPendingQueue() {
  if (!isOnline || pendingQueue.length === 0 || !currentUser) return;

  const queue = [...pendingQueue];
  pendingQueue = [];
  localStorage.removeItem('nexus_pending');

  for (const op of queue) {
    if (op.type === 'INSERT') {
      await sb.from('tasks').insert({ ...op.payload, user_id: currentUser.id });
    }
  }

  if (queue.length > 0) {
    showToast('📡', 'Sincronizado!', `${queue.length} tarefa(s) enviada(s).`, 'success');
    await loadTasks(activeListId);
  }
}

// ── State Reset ───────────────────────────────────────────────────
function resetAppState() {
  lists = []; tasks = []; activeListId = null;
  document.getElementById('lists-nav').innerHTML = '';
  document.getElementById('tasks-wrap').querySelectorAll('.task-section').forEach(e => e.remove());
}

// ── Stars Canvas ──────────────────────────────────────────────────
function initStarsCanvas() {
  const canvas = document.getElementById('stars-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let stars = [], W, H;

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
    stars = Array.from({ length: 140 }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      r: Math.random() * .9 + .1,
      o: Math.random() * .7 + .1,
      s: Math.random() * .0004 + .0001
    }));
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    stars.forEach(s => {
      s.o += s.s;
      if (s.o > 0.9 || s.o < 0.1) s.s *= -1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${s.o})`;
      ctx.fill();
    });
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  resize();
  draw();
}

// ── Sync Indicator ────────────────────────────────────────────────
function showSyncIndicator(on) {
  const el = document.getElementById('sync-indicator');
  if (el) el.classList.toggle('visible', on);
}

// ── Toast Notifications ───────────────────────────────────────────
export function showToast(icon, title, message = '', type = 'success') {
  const container = document.getElementById('toast-container');
  const toast     = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <div class="toast-content">
      <div class="toast-title">${escHtml(title)}</div>
      ${message ? `<div class="toast-msg">${escHtml(message)}</div>` : ''}
    </div>
    <button class="toast-dismiss" onclick="this.closest('.toast').remove()">✕</button>
  `;

  container.appendChild(toast);

  const delay = type === 'error' ? 5000 : 3000;
  setTimeout(() => {
    toast.style.animation = 'toastOut .3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, delay);
}

// ── Helpers ───────────────────────────────────────────────────────
function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Global Exposure ───────────────────────────────────────────────
window.addTask         = addTask;
window.deleteTask      = deleteTask;
window.toggleDone      = toggleDone;
window.openEdit        = openEdit;
window.closeModal      = closeModal;
window.saveTask        = saveTask;
window.openSettings    = openSettings;
window.closeSettings   = closeSettings;
window.switchTab       = switchTab;
window.setColorTheme   = setColorTheme;
window.applyVisualTheme = applyVisualTheme;
window.setDensity      = setDensity;
window.setAnimations   = setAnimations;
window.updateGlow      = updateGlow;
window.updateBlur      = updateBlur;
window.updateTransparency = updateTransparency;
window.updateCardPad   = updateCardPad;
window.updateGap       = updateGap;
window.updateSpeed     = updateSpeed;
window.togglePref      = togglePref;
window.toggleBlackHole = toggleBlackHole;
window.toggleStars     = toggleStars;
window.resetSettings   = resetSettings;
window.openPremiumModal = openPremiumModal;
window.closePremiumModal = closePremiumModal;
window.createList      = createList;
window.signOut         = signOut;
window.upgradeToPro    = upgradeToPro;

// ── Event Listeners ───────────────────────────────────────────────
document.getElementById('add-list-btn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('new-list-modal').classList.toggle('open');
  setTimeout(() => document.getElementById('new-list-name-input')?.focus(), 100);
});
document.getElementById('confirm-list-btn')?.addEventListener('click', createList);

document.getElementById('search-input')   ?.addEventListener('input',  renderTasks);
document.getElementById('filter-status')  ?.addEventListener('change', renderTasks);
document.getElementById('filter-priority')?.addEventListener('change', renderTasks);
document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
  document.getElementById('search-input').value   = '';
  document.getElementById('filter-status').value  = '';
  document.getElementById('filter-priority').value = '';
  renderTasks();
});

document.getElementById('settings-overlay')?.addEventListener('click', closeSettings);
document.getElementById('modal-overlay')?.addEventListener('click', e => {
  if (e.target === document.getElementById('modal-overlay')) closeModal();
});
document.getElementById('menu-toggle')?.addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('mobile-open');
});

document.addEventListener('click', e => {
  const modal  = document.getElementById('new-list-modal');
  const addBtn = document.getElementById('add-list-btn');
  if (modal?.classList.contains('open') && !modal.contains(e.target) && e.target !== addBtn)
    modal.classList.remove('open');
});
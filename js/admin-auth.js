/**
 * ============================================================================
 * AUTENTIKASI ADMIN, SESI, TOGGLE PASSWORD & AUTO-LOGOUT IDLE (10 MENIT)
 * Mendukung multi-admin Supabase Auth tanpa hardcode email di frontend.
 * ============================================================================
 */

import { APP_CONFIG } from './config.js';
import {
  supabase,
  isSupabaseConfigured,
  refreshIcons,
  translateSupabaseError,
  showToast,
} from './supabase.js';
import { initAdminCrud, refreshAdminData, clearAdminCrudState } from './admin-crud.js';
import { initAdminImport, clearAdminImportState } from './admin-import.js';

const LOGOUT_REASON_KEY = 'portal_admin_logout_reason';
const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];

const state = {
  user: null,
  modulesInitialized: false,
  lastActivityMs: Date.now(),
  idleIntervalId: null,
  activityThrottleMs: 0,
  isLoggingOut: false,
};

const el = {
  checkingView: document.getElementById('auth-checking-view'),
  loginView: document.getElementById('login-view'),
  dashboardView: document.getElementById('dashboard-view'),

  loginLogoMain: document.getElementById('login-logo-main'),
  loginLogoBerakhlak: document.getElementById('login-logo-berakhlak'),
  dashLogoMain: document.getElementById('dash-logo-main'),
  dashLogoBerakhlak: document.getElementById('dash-logo-berakhlak'),

  loginConfigWarning: document.getElementById('login-config-warning'),
  logoutReasonBanner: document.getElementById('logout-reason-banner'),
  logoutReasonText: document.getElementById('logout-reason-text'),
  loginErrorBox: document.getElementById('login-error-box'),
  loginErrorText: document.getElementById('login-error-text'),

  loginForm: document.getElementById('login-form'),
  loginEmail: document.getElementById('login-email'),
  loginPassword: document.getElementById('login-password'),
  togglePasswordBtn: document.getElementById('toggle-password-btn'),
  togglePasswordIcon: document.getElementById('toggle-password-icon'),
  loginSubmitBtn: document.getElementById('login-submit-btn'),
  loginSubmitLabel: document.getElementById('login-submit-label'),

  adminEmailText: document.getElementById('admin-email-text'),
  idleTimerPill: document.getElementById('idle-timer-pill'),
  idleCountdown: document.getElementById('idle-countdown'),
  logoutBtn: document.getElementById('logout-btn'),

  tabDataBtn: document.getElementById('admin-tab-data'),
  tabImportBtn: document.getElementById('admin-tab-import'),
  panelData: document.getElementById('panel-data'),
  panelImport: document.getElementById('panel-import'),
};

async function init() {
  // Pasang logo dari config
  [el.loginLogoMain, el.dashLogoMain].forEach((img) => {
    if (img) img.src = APP_CONFIG.LOGO_MAIN_URL;
  });
  [el.loginLogoBerakhlak, el.dashLogoBerakhlak].forEach((img) => {
    if (img) img.src = APP_CONFIG.LOGO_BERAKHLAK_URL;
  });

  bindStaticEvents();
  refreshIcons();

  if (!isSupabaseConfigured() || !supabase) {
    el.loginConfigWarning.classList.remove('hidden');
    el.loginSubmitBtn.disabled = true;
    showLoginView();
    return;
  }

  // Periksa sesi aktif saat halaman dibuka
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data?.session?.user) {
      enterDashboard(data.session.user);
    } else {
      showLoginView();
    }
  } catch (err) {
    showLoginError(translateSupabaseError(err));
    showLoginView();
  }

  // Pantau perubahan status autentikasi (logout di tab lain / token expired)
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session?.user) {
      handleSignedOutUI();
    } else if (event === 'SIGNED_IN' && session?.user) {
      if (!state.user || state.user.id !== session.user.id) {
        enterDashboard(session.user);
      }
    } else if (event === 'TOKEN_REFRESHED' && session?.user) {
      state.user = session.user;
    }
  });
}

function bindStaticEvents() {
  // Toggle lihat / sembunyikan password
  el.togglePasswordBtn.addEventListener('click', () => {
    const isHidden = el.loginPassword.type === 'password';
    el.loginPassword.type = isHidden ? 'text' : 'password';
    el.togglePasswordIcon.setAttribute('data-lucide', isHidden ? 'eye-off' : 'eye');
    refreshIcons();
  });

  el.loginForm.addEventListener('submit', handleLoginSubmit);
  el.logoutBtn.addEventListener('click', () => performLogout('manual'));

  // Navigasi tab Data / Import
  el.tabDataBtn.addEventListener('click', () => switchAdminTab('data'));
  el.tabImportBtn.addEventListener('click', () => switchAdminTab('import'));

  // Modal Escape key handler global
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.dispatchEvent(new CustomEvent('admin:escape'));
    }
  });
}

function switchAdminTab(tabName) {
  const isData = tabName === 'data';
  el.tabDataBtn.classList.toggle('active', isData);
  el.tabImportBtn.classList.toggle('active', !isData);
  el.panelData.classList.toggle('hidden', !isData);
  el.panelImport.classList.toggle('hidden', isData);
  refreshIcons();
}

function showLoginView() {
  el.checkingView.classList.add('hidden');
  el.dashboardView.classList.add('hidden');
  el.loginView.classList.remove('hidden');

  const reason = sessionStorage.getItem(LOGOUT_REASON_KEY);
  if (reason === 'idle') {
    el.logoutReasonText.textContent =
      'Sesi Anda berakhir otomatis karena tidak ada aktivitas selama 10 menit. Silakan login kembali.';
    el.logoutReasonBanner.classList.remove('hidden');
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
  } else if (reason === 'manual') {
    el.logoutReasonText.textContent = 'Anda telah berhasil keluar dari Panel Administrator.';
    el.logoutReasonBanner.classList.remove('hidden');
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
  } else {
    el.logoutReasonBanner.classList.add('hidden');
  }

  refreshIcons();
}

function showLoginError(message) {
  el.loginErrorText.textContent = message;
  el.loginErrorBox.classList.remove('hidden');
}

function clearLoginError() {
  el.loginErrorText.textContent = '';
  el.loginErrorBox.classList.add('hidden');
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  clearLoginError();

  if (!isSupabaseConfigured() || !supabase) {
    showLoginError('Konfigurasi Supabase belum diisi pada file js/config.js.');
    return;
  }

  const email = el.loginEmail.value.trim();
  const password = el.loginPassword.value;

  if (!email || !password) {
    showLoginError('Email dan password wajib diisi.');
    return;
  }

  el.loginSubmitBtn.disabled = true;
  el.loginSubmitLabel.textContent = 'Memverifikasi...';

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data?.session?.user) {
      throw new Error('Sesi tidak diterima dari server autentikasi.');
    }

    el.loginPassword.value = '';
    el.loginPassword.type = 'password';
    el.togglePasswordIcon.setAttribute('data-lucide', 'eye');
    showToast(`Selamat datang, ${data.session.user.email}`, 'success');
    enterDashboard(data.session.user);
  } catch (err) {
    showLoginError(translateSupabaseError(err));
  } finally {
    el.loginSubmitBtn.disabled = false;
    el.loginSubmitLabel.textContent = 'Masuk ke Panel Admin';
    refreshIcons();
  }
}

function enterDashboard(user) {
  if (state.user && state.user.id === user.id && !el.dashboardView.classList.contains('hidden')) {
    return;
  }
  state.user = user;
  state.isLoggingOut = false;

  el.checkingView.classList.add('hidden');
  el.loginView.classList.add('hidden');
  el.dashboardView.classList.remove('hidden');
  el.adminEmailText.textContent = user.email || 'Admin';

  if (!state.modulesInitialized) {
    initAdminCrud();
    initAdminImport({
      onImportComplete: () => {
        refreshAdminData();
      },
    });
    state.modulesInitialized = true;
  }

  switchAdminTab('data');
  refreshAdminData();
  startIdleMonitor();
  refreshIcons();
}

function handleSignedOutUI() {
  stopIdleMonitor();
  state.user = null;
  el.adminEmailText.textContent = '-';
  clearAdminCrudState();
  clearAdminImportState();
  showLoginView();
}

async function performLogout(reason = 'manual') {
  if (state.isLoggingOut) return;
  state.isLoggingOut = true;
  sessionStorage.setItem(LOGOUT_REASON_KEY, reason);

  stopIdleMonitor();
  try {
    if (supabase) {
      await supabase.auth.signOut();
    }
  } catch (err) {
    console.warn('Logout error:', err);
  } finally {
    handleSignedOutUI();
    state.isLoggingOut = false;
  }
}

/* ============================================================================
   AUTO-LOGOUT IDLE MONITOR (10 MENIT)
   ============================================================================ */

function resetIdleTimer() {
  const now = Date.now();
  // Throttle agar mousemove tidak membebani performa
  if (now - state.activityThrottleMs < 500) return;
  state.activityThrottleMs = now;
  state.lastActivityMs = now;
}

function startIdleMonitor() {
  stopIdleMonitor();
  state.lastActivityMs = Date.now();
  ACTIVITY_EVENTS.forEach((evt) => {
    window.addEventListener(evt, resetIdleTimer, { passive: true });
  });

  updateCountdownUI();
  state.idleIntervalId = window.setInterval(() => {
    if (!state.user) return;
    const elapsed = Date.now() - state.lastActivityMs;
    const remaining = Math.max(0, APP_CONFIG.IDLE_TIMEOUT_MS - elapsed);

    updateCountdownUI(remaining);

    if (remaining <= 0) {
      performLogout('idle');
    }
  }, 1000);
}

function stopIdleMonitor() {
  if (state.idleIntervalId !== null) {
    clearInterval(state.idleIntervalId);
    state.idleIntervalId = null;
  }
  ACTIVITY_EVENTS.forEach((evt) => {
    window.removeEventListener(evt, resetIdleTimer);
  });
  if (el.idleTimerPill) {
    el.idleTimerPill.classList.remove('timer-warning', 'timer-critical');
  }
}

function updateCountdownUI(remainingMs = APP_CONFIG.IDLE_TIMEOUT_MS) {
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  el.idleCountdown.textContent = `${mins}:${secs}`;

  el.idleTimerPill.classList.remove('timer-warning', 'timer-critical');
  if (totalSec <= 30) {
    el.idleTimerPill.classList.add('timer-critical');
  } else if (totalSec <= 120) {
    el.idleTimerPill.classList.add('timer-warning');
  }
}

init();

/**
 * ============================================================================
 * LOGIKA HALAMAN PUBLIK — index.html
 * Pencarian sertifikat tanpa login via RPC `public.cari_sertifikat`.
 * ============================================================================
 */

import { APP_CONFIG } from './config.js';
import {
  supabase,
  isSupabaseConfigured,
  escapeHtml,
  getCertificateLinks,
  formatDateID,
  refreshIcons,
  translateSupabaseError,
  showToast,
} from './supabase.js';

const state = {
  mode: 'nip', // 'nip' | 'nama'
  isLoading: false,
};

// Elemen DOM
const el = {
  configWarning: document.getElementById('config-warning-banner'),
  navLogoMain: document.getElementById('nav-logo-main'),
  navLogoBerakhlak: document.getElementById('nav-logo-berakhlak'),

  tabNip: document.getElementById('tab-nip'),
  tabNama: document.getElementById('tab-nama'),
  quickBtnNip: document.getElementById('quick-btn-nip'),
  quickBtnNama: document.getElementById('quick-btn-nama'),

  form: document.getElementById('public-search-form'),
  label: document.getElementById('search-label'),
  input: document.getElementById('search-input'),
  inputIcon: document.getElementById('search-input-icon'),
  clearBtn: document.getElementById('clear-search-btn'),
  hint: document.getElementById('search-hint'),
  errorBox: document.getElementById('search-error'),
  errorText: document.getElementById('search-error-text'),
  submitBtn: document.getElementById('search-submit-btn'),
  submitLabel: document.getElementById('search-submit-label'),

  resultsSection: document.getElementById('results-section'),
  resultsSummary: document.getElementById('results-summary'),
  resultsLimitNotice: document.getElementById('results-limit-notice'),
  resultsErrorBox: document.getElementById('results-error-box'),
  resultsErrorText: document.getElementById('results-error-text'),
  resultsLoading: document.getElementById('results-loading'),
  resultsEmpty: document.getElementById('results-empty'),
  resultsGrid: document.getElementById('results-grid'),
  resetResultsBtn: document.getElementById('reset-results-btn'),
};

function init() {
  // Terapkan aset logo dari config
  if (el.navLogoMain) el.navLogoMain.src = APP_CONFIG.LOGO_MAIN_URL;
  if (el.navLogoBerakhlak) el.navLogoBerakhlak.src = APP_CONFIG.LOGO_BERAKHLAK_URL;

  // Tampilkan banner peringatan bila Supabase belum dikonfigurasi
  if (!isSupabaseConfigured()) {
    el.configWarning.classList.remove('hidden');
  }

  bindEvents();
  applyModeUI('nip', false);
  refreshIcons();
}

function bindEvents() {
  el.tabNip.addEventListener('click', () => applyModeUI('nip', true));
  el.tabNama.addEventListener('click', () => applyModeUI('nama', true));

  el.quickBtnNip.addEventListener('click', () => {
    applyModeUI('nip', true);
    el.input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  el.quickBtnNama.addEventListener('click', () => {
    applyModeUI('nama', true);
    el.input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  el.clearBtn.addEventListener('click', () => {
    el.input.value = '';
    updateClearBtn();
    clearInlineError();
    el.input.focus();
  });

  // Validasi ketat saat mengetik (keydown) khusus mode NIP
  el.input.addEventListener('keydown', (e) => {
    if (state.mode !== 'nip') return;

    // Izinkan shortcut Ctrl/Cmd (A, C, V, X, Z) dan tombol navigasi
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowedKeys = [
      'Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight',
      'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter',
    ];
    if (allowedKeys.includes(e.key)) return;

    // Tolak karakter selain angka 0-9 (termasuk spasi, huruf, dan simbol)
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      const charDesc = e.key === ' ' ? 'spasi' : `"${e.key}"`;
      showInlineError(`Karakter ${charDesc} ditolak. Mode NIP hanya menerima angka (0–9) tanpa spasi atau simbol.`);
    } else {
      clearInlineError();
    }
  });

  // Validasi ketat saat paste khusus mode NIP
  el.input.addEventListener('paste', (e) => {
    if (state.mode !== 'nip') return;
    const pasted = (e.clipboardData || window.clipboardData)?.getData('text') ?? '';
    if (/\D/.test(pasted)) {
      e.preventDefault();
      showInlineError(
        'Teks yang ditempel mengandung karakter selain angka (huruf, spasi, atau simbol) dan ditolak. Tempel hanya angka NIP.'
      );
    } else {
      clearInlineError();
    }
  });

  // Fallback untuk keyboard virtual mobile / IME / autofill
  el.input.addEventListener('input', () => {
    if (state.mode === 'nip') {
      const original = el.input.value;
      const digitsOnly = original.replace(/\D/g, '');
      if (original !== digitsOnly) {
        el.input.value = digitsOnly;
        showInlineError('Karakter selain angka (termasuk spasi dan simbol) otomatis ditolak.');
      } else if (digitsOnly.length > 0) {
        clearInlineError();
      }
    } else {
      if (el.input.value.trim().length >= APP_CONFIG.NAMA_MIN_LENGTH) {
        clearInlineError();
      }
    }
    updateClearBtn();
  });

  el.form.addEventListener('submit', handleSearchSubmit);

  el.resetResultsBtn.addEventListener('click', () => {
    el.resultsSection.classList.add('hidden');
    el.resultsGrid.innerHTML = '';
    el.input.value = '';
    updateClearBtn();
    clearInlineError();
    el.input.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function applyModeUI(mode, shouldResetAndFocus = true) {
  state.mode = mode;

  const isNip = mode === 'nip';
  el.tabNip.classList.toggle('active', isNip);
  el.tabNip.setAttribute('aria-selected', String(isNip));
  el.tabNama.classList.toggle('active', !isNip);
  el.tabNama.setAttribute('aria-selected', String(!isNip));

  if (shouldResetAndFocus) {
    el.input.value = '';
    updateClearBtn();
    clearInlineError();
  }

  if (isNip) {
    el.label.textContent = 'NIP Peserta (Cocok 100%)';
    el.input.setAttribute('inputmode', 'numeric');
    el.input.setAttribute('pattern', '[0-9]*');
    el.input.setAttribute('maxlength', String(APP_CONFIG.NIP_MAX_LENGTH));
    el.input.placeholder = 'Contoh: 198501012010011001';
    el.input.classList.add('tabular-nums');
    el.hint.innerHTML = `
      <i data-lucide="info" class="w-3.5 h-3.5 text-indigo-400 shrink-0"></i>
      <span>Masukkan angka NIP lengkap tanpa spasi atau simbol (cocok 100%).</span>
    `;
    el.inputIcon.setAttribute('data-lucide', 'fingerprint');
  } else {
    el.label.textContent = 'Nama Peserta (Cocok Sebagian)';
    el.input.setAttribute('inputmode', 'text');
    el.input.removeAttribute('pattern');
    el.input.setAttribute('maxlength', String(APP_CONFIG.NAMA_MAX_LENGTH));
    el.input.placeholder = 'Contoh: Budi Santoso atau Budi';
    el.input.classList.remove('tabular-nums');
    el.hint.innerHTML = `
      <i data-lucide="info" class="w-3.5 h-3.5 text-indigo-400 shrink-0"></i>
      <span>Ketik minimal ${APP_CONFIG.NAMA_MIN_LENGTH} huruf (huruf &amp; spasi, tidak peka huruf besar/kecil).</span>
    `;
    el.inputIcon.setAttribute('data-lucide', 'user-round');
  }

  refreshIcons();

  if (shouldResetAndFocus) {
    el.input.focus();
  }
}

function updateClearBtn() {
  el.clearBtn.classList.toggle('hidden', el.input.value.length === 0);
}

function showInlineError(message) {
  el.errorText.textContent = message;
  el.errorBox.classList.remove('hidden');
  el.input.classList.add('input-error');
}

function clearInlineError() {
  el.errorText.textContent = '';
  el.errorBox.classList.add('hidden');
  el.input.classList.remove('input-error');
}

function setLoadingState(loading) {
  state.isLoading = loading;
  el.submitBtn.disabled = loading;
  if (loading) {
    el.submitLabel.textContent = 'Mencari Data...';
    el.submitBtn.querySelector('i, svg')?.classList.add('hidden');
    if (!el.submitBtn.querySelector('.btn-spinner')) {
      const spinner = document.createElement('span');
      spinner.className = 'btn-spinner inline-block w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin';
      el.submitBtn.prepend(spinner);
    }
  } else {
    el.submitLabel.textContent = 'Cari Sertifikat';
    el.submitBtn.querySelector('.btn-spinner')?.remove();
    el.submitBtn.querySelector('i, svg')?.classList.remove('hidden');
  }
}

async function handleSearchSubmit(e) {
  e.preventDefault();
  if (state.isLoading) return;

  clearInlineError();

  if (!isSupabaseConfigured() || !supabase) {
    showToast('Konfigurasi Supabase belum diisi di js/config.js.', 'warning', 5000);
    el.configWarning.classList.remove('hidden');
    el.configWarning.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const rawValue = el.input.value;
  const query = rawValue.trim();

  if (state.mode === 'nip') {
    if (!query) {
      showInlineError('Silakan masukkan NIP terlebih dahulu.');
      el.input.focus();
      return;
    }
    if (!/^[0-9]+$/.test(query)) {
      showInlineError('NIP hanya boleh berisi angka (0–9) tanpa spasi atau simbol.');
      el.input.focus();
      return;
    }
  } else {
    if (query.length < APP_CONFIG.NAMA_MIN_LENGTH) {
      showInlineError(`Masukkan minimal ${APP_CONFIG.NAMA_MIN_LENGTH} karakter untuk pencarian berdasarkan nama.`);
      el.input.focus();
      return;
    }
  }

  // Persiapkan UI hasil
  el.resultsSection.classList.remove('hidden');
  el.resultsLoading.classList.remove('hidden');
  el.resultsGrid.innerHTML = '';
  el.resultsEmpty.classList.add('hidden');
  el.resultsErrorBox.classList.add('hidden');
  el.resultsLimitNotice.classList.add('hidden');
  el.resultsSummary.textContent = 'Menghubungi database sertifikat...';

  setLoadingState(true);

  try {
    const { data, error } = await supabase.rpc('cari_sertifikat', {
      p_mode: state.mode,
      p_query: query,
    });

    if (error) {
      throw error;
    }

    const rows = Array.isArray(data) ? data : [];
    renderResults(rows, query);
  } catch (err) {
    const message = translateSupabaseError(err);
    el.resultsErrorText.textContent = message;
    el.resultsErrorBox.classList.remove('hidden');
    el.resultsSummary.textContent = 'Pencarian tidak dapat diselesaikan.';
    showToast(message, 'error', 5000);
  } finally {
    el.resultsLoading.classList.add('hidden');
    setLoadingState(false);
    refreshIcons();
    el.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function renderResults(rows, query) {
  const modeLabel = state.mode === 'nip' ? 'NIP' : 'Nama';
  el.resultsSummary.textContent = `Ditemukan ${rows.length} data untuk pencarian ${modeLabel} "${query}".`;

  if (rows.length === 0) {
    el.resultsEmpty.classList.remove('hidden');
    el.resultsGrid.innerHTML = '';
    return;
  }

  if (state.mode === 'nama' && rows.length >= APP_CONFIG.PUBLIC_NAMA_LIMIT) {
    el.resultsLimitNotice.classList.remove('hidden');
  }

  const html = rows
    .map((row) => {
      const links = getCertificateLinks(row.link_sertifikat);
      const webinarTitle = escapeHtml(row.nama_webinar || '-');
      const nama = escapeHtml(row.nama || '-');
      const nip = escapeHtml(row.nip || '-');
      const tglWebinar = escapeHtml(formatDateID(row.tanggal_webinar));

      const statusBadge = links.available
        ? `<span class="badge-available">
             <i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i>
             Sertifikat Tersedia
           </span>`
        : `<span class="badge-pending">
             <i data-lucide="clock" class="w-3.5 h-3.5"></i>
             Diproses BKPSDM
           </span>`;

      let actionBlock = '';
      if (links.available) {
        const downloadLabel = links.isDriveFolder ? 'Buka Folder Sertifikat' : 'Download Sertifikat';
        const previewBtn = links.isDriveFolder
          ? ''
          : `<a
               href="${escapeHtml(links.previewUrl)}"
               target="_blank"
               rel="noopener noreferrer"
               class="btn-outline-indigo inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold min-h-[42px]"
             >
               <i data-lucide="external-link" class="w-4 h-4"></i>
               <span>Lihat Pratinjau</span>
             </a>`;

        const driveNote =
          links.isGoogleDrive && links.driveFileId
            ? `<p class="text-[11px] text-emerald-700/90 mt-2.5 inline-flex items-center gap-1">
                 <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
                 Tautan Google Drive terdeteksi otomatis sebagai unduhan langsung.
               </p>`
            : '';

        actionBlock = `
          <div class="pt-4 mt-4 border-t border-slate-100">
            <div class="flex flex-wrap items-center gap-2.5">
              <a
                href="${escapeHtml(links.downloadUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="btn-cta-cyan inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold min-h-[42px]"
              >
                <i data-lucide="download" class="w-4 h-4"></i>
                <span>${downloadLabel}</span>
              </a>
              ${previewBtn}
            </div>
            ${driveNote}
          </div>
        `;
      } else {
        actionBlock = `
          <div class="pt-4 mt-4 border-t border-slate-100">
            <div class="rounded-2xl bg-[#FDF2F8] border border-pink-200 px-4 py-3 text-[#BE185D] text-xs sm:text-[13px] leading-relaxed flex items-start gap-2.5">
              <i data-lucide="info" class="w-4 h-4 shrink-0 mt-0.5 text-pink-600"></i>
              <span>${escapeHtml(APP_CONFIG.PENDING_CERTIFICATE_MESSAGE)}</span>
            </div>
          </div>
        `;
      }

      return `
        <article class="result-card p-5 sm:p-6 flex flex-col h-full">
          <div class="flex items-start justify-between gap-3 mb-3">
            <div class="min-w-0">
              <p class="text-[11px] font-bold uppercase tracking-wider text-indigo-500 mb-1">Nama Webinar</p>
              <h3 class="font-heading font-bold text-base sm:text-[1.05rem] text-[#1E1B4B] leading-snug break-words">
                ${webinarTitle}
              </h3>
            </div>
            <div class="shrink-0">${statusBadge}</div>
          </div>

          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-slate-50/90 border border-slate-100 rounded-2xl p-3.5 mt-auto">
            <div class="sm:col-span-2">
              <dt class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Nama Peserta</dt>
              <dd class="font-bold text-[#1E1B4B] mt-0.5 break-words">${nama}</dd>
            </div>
            <div>
              <dt class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">NIP</dt>
              <dd class="font-semibold text-slate-700 tabular-nums mt-0.5 break-all">${nip}</dd>
            </div>
            <div>
              <dt class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Tanggal Webinar</dt>
              <dd class="font-semibold text-slate-700 tabular-nums mt-0.5 inline-flex items-center gap-1.5">
                <i data-lucide="calendar" class="w-3.5 h-3.5 text-indigo-400"></i>
                ${tglWebinar}
              </dd>
            </div>
          </dl>

          ${actionBlock}
        </article>
      `;
    })
    .join('');

  el.resultsGrid.innerHTML = html;
}

init();

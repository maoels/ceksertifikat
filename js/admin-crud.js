/**
 * ============================================================================
 * MODUL DASHBOARD ADMIN — STATISTIK, SERVER-SIDE PAGING, SEARCH & CRUD
 * ============================================================================
 */

import { APP_CONFIG } from './config.js';
import {
  supabase,
  escapeHtml,
  normalizeOptionalText,
  sanitizeHttpUrl,
  getCertificateLinks,
  parseIndonesianDate,
  parseIndonesianTimestamp,
  formatDateID,
  formatTimestampID,
  formatNowWibInput,
  formatNumberID,
  refreshIcons,
  translateSupabaseError,
  showToast,
} from './supabase.js';

const state = {
  items: [],
  itemsById: new Map(),
  search: '',
  status: 'all',
  page: 1,
  pageSize: APP_CONFIG.DEFAULT_PAGE_SIZE,
  totalCount: 0,
  totalPages: 1,
  debounceTimer: null,
  deletingRecord: null,
  isSaving: false,
  isDeleting: false,
};

let el = {};

export function initAdminCrud() {
  el = {
    statTotal: document.getElementById('stat-total'),
    statAvailable: document.getElementById('stat-available'),
    statPending: document.getElementById('stat-pending'),

    searchInput: document.getElementById('crud-search-input'),
    searchClear: document.getElementById('crud-search-clear'),
    statusFilter: document.getElementById('crud-status-filter'),
    pageSizeSelect: document.getElementById('crud-page-size'),
    refreshBtn: document.getElementById('crud-refresh-btn'),
    addBtn: document.getElementById('crud-add-btn'),

    tableBody: document.getElementById('crud-table-body'),
    paginationInfo: document.getElementById('crud-pagination-info'),
    paginationControls: document.getElementById('crud-pagination-controls'),

    // Modal Tambah/Edit
    modal: document.getElementById('crud-modal'),
    modalTitle: document.getElementById('crud-modal-title'),
    modalClose: document.getElementById('crud-modal-close'),
    modalCancel: document.getElementById('crud-modal-cancel'),
    modalError: document.getElementById('crud-modal-error'),
    modalErrorText: document.getElementById('crud-modal-error-text'),
    form: document.getElementById('crud-form'),
    fieldId: document.getElementById('crud-field-id'),
    fieldTimestamp: document.getElementById('crud-field-timestamp'),
    fillNowBtn: document.getElementById('crud-fill-now-btn'),
    fieldTanggal: document.getElementById('crud-field-tanggal'),
    fieldTanggalPicker: document.getElementById('crud-field-tanggal-picker'),
    fieldWebinar: document.getElementById('crud-field-webinar'),
    fieldNama: document.getElementById('crud-field-nama'),
    namaCounter: document.getElementById('crud-nama-counter'),
    fieldNip: document.getElementById('crud-field-nip'),
    fieldLink: document.getElementById('crud-field-link'),
    linkHint: document.getElementById('crud-link-hint'),
    saveBtn: document.getElementById('crud-save-btn'),
    saveLabel: document.getElementById('crud-save-label'),

    // Modal Hapus Ganda
    delModal: document.getElementById('delete-modal'),
    delClose: document.getElementById('delete-modal-close'),
    delCancel: document.getElementById('delete-modal-cancel'),
    delSummary: document.getElementById('delete-summary'),
    delCheckbox: document.getElementById('delete-confirm-checkbox'),
    delConfirmBtn: document.getElementById('delete-confirm-btn'),
    delConfirmLabel: document.getElementById('delete-confirm-label'),
  };

  // Sinkronisasi opsi page size default
  el.pageSizeSelect.value = String(state.pageSize);

  bindEvents();
}

function bindEvents() {
  // Search dengan debounce
  el.searchInput.addEventListener('input', () => {
    const val = el.searchInput.value;
    el.searchClear.classList.toggle('hidden', val.length === 0);
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
      state.search = val.trim();
      state.page = 1;
      loadTableData();
    }, APP_CONFIG.SEARCH_DEBOUNCE_MS);
  });

  el.searchClear.addEventListener('click', () => {
    el.searchInput.value = '';
    el.searchClear.classList.add('hidden');
    state.search = '';
    state.page = 1;
    loadTableData();
    el.searchInput.focus();
  });

  el.statusFilter.addEventListener('change', () => {
    state.status = el.statusFilter.value;
    state.page = 1;
    loadTableData();
  });

  el.pageSizeSelect.addEventListener('change', () => {
    const size = Number(el.pageSizeSelect.value) || APP_CONFIG.DEFAULT_PAGE_SIZE;
    state.pageSize = size;
    state.page = 1;
    loadTableData();
  });

  el.refreshBtn.addEventListener('click', () => {
    refreshAdminData();
    showToast('Data dan statistik diperbarui.', 'info', 2200);
  });

  el.addBtn.addEventListener('click', () => openCrudModal(null));

  // Event delegation tombol Edit & Hapus di tabel
  el.tableBody.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const record = state.itemsById.get(id);
    if (!record) return;

    if (btn.dataset.action === 'edit') {
      openCrudModal(record);
    } else if (btn.dataset.action === 'delete') {
      openDeleteModal(record);
    }
  });

  // Event delegation pagination
  el.paginationControls.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    const targetPage = Number(btn.dataset.page);
    if (Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= state.totalPages && targetPage !== state.page) {
      state.page = targetPage;
      loadTableData();
    }
  });

  // Modal Tambah/Edit events
  el.modalClose.addEventListener('click', closeCrudModal);
  el.modalCancel.addEventListener('click', closeCrudModal);
  el.modal.addEventListener('click', (e) => {
    if (e.target === el.modal) closeCrudModal();
  });

  el.fillNowBtn.addEventListener('click', () => {
    el.fieldTimestamp.value = formatNowWibInput();
  });

  // Kalender picker -> teks DD/MM/YYYY
  el.fieldTanggalPicker.addEventListener('change', () => {
    if (el.fieldTanggalPicker.value) {
      el.fieldTanggal.value = formatDateID(el.fieldTanggalPicker.value);
    }
  });

  // Teks DD/MM/YYYY -> sinkronisasi kalender picker bila valid
  el.fieldTanggal.addEventListener('blur', () => {
    const parsed = parseIndonesianDate(el.fieldTanggal.value);
    if (parsed.iso) {
      el.fieldTanggalPicker.value = parsed.iso;
      el.fieldTanggal.value = parsed.display;
    }
  });

  // Counter nama peserta
  el.fieldNama.addEventListener('input', () => {
    el.namaCounter.textContent = `${el.fieldNama.value.length}/${APP_CONFIG.NAMA_MAX_LENGTH}`;
  });

  // Proteksi input NIP hanya angka di modal CRUD
  el.fieldNip.addEventListener('input', () => {
    const clean = el.fieldNip.value.replace(/\D/g, '');
    if (el.fieldNip.value !== clean) {
      el.fieldNip.value = clean;
    }
  });

  // Pratinjau deteksi Google Drive saat mengetik link
  el.fieldLink.addEventListener('input', updateLinkHint);

  el.form.addEventListener('submit', handleCrudSubmit);

  // Modal Hapus events
  el.delClose.addEventListener('click', closeDeleteModal);
  el.delCancel.addEventListener('click', closeDeleteModal);
  el.delModal.addEventListener('click', (e) => {
    if (e.target === el.delModal) closeDeleteModal();
  });

  el.delCheckbox.addEventListener('change', () => {
    el.delConfirmBtn.disabled = !el.delCheckbox.checked || state.isDeleting;
  });

  el.delConfirmBtn.addEventListener('click', handleConfirmDelete);

  // Escape handler
  document.addEventListener('admin:escape', () => {
    if (!el.modal.classList.contains('hidden')) closeCrudModal();
    if (!el.delModal.classList.contains('hidden')) closeDeleteModal();
  });
}

export function clearAdminCrudState() {
  clearTimeout(state.debounceTimer);
  state.items = [];
  state.itemsById.clear();
  state.totalCount = 0;
  state.totalPages = 1;
  state.page = 1;
  state.deletingRecord = null;
  if (el.tableBody) {
    el.tableBody.innerHTML = '';
  }
  if (el.statTotal) el.statTotal.textContent = '-';
  if (el.statAvailable) el.statAvailable.textContent = '-';
  if (el.statPending) el.statPending.textContent = '-';
  if (el.modal) el.modal.classList.add('hidden');
  if (el.delModal) el.delModal.classList.add('hidden');
}

export async function refreshAdminData() {
  if (!supabase) return;
  await Promise.all([loadStats(), loadTableData()]);
}

async function loadStats() {
  try {
    const { data, error } = await supabase.rpc('admin_statistik_sertifikat');
    if (error) throw error;
    el.statTotal.textContent = formatNumberID(data?.total ?? 0);
    el.statAvailable.textContent = formatNumberID(data?.available ?? 0);
    el.statPending.textContent = formatNumberID(data?.pending ?? 0);
  } catch {
    // Fallback query count langsung jika RPC statistik belum terpasang
    try {
      const [totalRes, availRes, pendRes] = await Promise.all([
        supabase.from('sertifikat').select('id', { count: 'exact', head: true }),
        supabase.from('sertifikat').select('id', { count: 'exact', head: true }).not('link_sertifikat', 'is', null),
        supabase.from('sertifikat').select('id', { count: 'exact', head: true }).is('link_sertifikat', null),
      ]);
      el.statTotal.textContent = formatNumberID(totalRes.count ?? 0);
      el.statAvailable.textContent = formatNumberID(availRes.count ?? 0);
      el.statPending.textContent = formatNumberID(pendRes.count ?? 0);
    } catch (err) {
      showToast(translateSupabaseError(err), 'error');
    }
  }
}

async function loadTableData() {
  if (!supabase) return;
  renderTableLoading();

  try {
    const { data, error } = await supabase.rpc('admin_cari_sertifikat', {
      p_search: state.search,
      p_status: state.status,
      p_page: state.page,
      p_page_size: state.pageSize,
    });
    if (error) throw error;

    const items = Array.isArray(data?.items) ? data.items : [];
    state.items = items;
    state.itemsById = new Map(items.map((r) => [Number(r.id), r]));
    state.totalCount = Number(data?.total_count ?? 0);
    state.page = Number(data?.page ?? 1);
    state.pageSize = Number(data?.page_size ?? state.pageSize);
    state.totalPages = Math.max(Number(data?.total_pages ?? 1), 1);

    renderTableRows();
    renderPagination();
  } catch (err) {
    const msg = translateSupabaseError(err);
    el.tableBody.innerHTML = `
      <tr>
        <td colspan="9" class="text-center py-10 text-red-600 font-semibold">
          ${escapeHtml(msg)}
        </td>
      </tr>
    `;
    el.paginationInfo.textContent = 'Gagal memuat data';
    el.paginationControls.innerHTML = '';
    showToast(msg, 'error');
  }
}

function renderTableLoading() {
  const skeletonRows = Array.from({ length: 5 })
    .map(
      () => `
      <tr>
        ${Array.from({ length: 9 })
          .map(() => `<td><div class="skeleton h-4 w-full"></div></td>`)
          .join('')}
      </tr>`
    )
    .join('');
  el.tableBody.innerHTML = skeletonRows;
}

function renderTableRows() {
  if (state.items.length === 0) {
    el.tableBody.innerHTML = `
      <tr>
        <td colspan="9" class="text-center py-12 text-slate-500">
          <div class="flex flex-col items-center gap-2">
            <i data-lucide="inbox" class="w-8 h-8 text-slate-300"></i>
            <p class="font-semibold text-slate-600">Tidak ada data sertifikat yang cocok</p>
            <p class="text-xs text-slate-400">Coba ubah filter/kata kunci, tambah data manual, atau import file Excel.</p>
          </div>
        </td>
      </tr>
    `;
    refreshIcons();
    return;
  }

  const html = state.items
    .map((row) => {
      const id = Number(row.id);
      const tsDisplay = row.timestamp_input ? formatTimestampID(row.timestamp_input) : '-';
      const tglDisplay = formatDateID(row.tanggal_webinar);
      const webinar = escapeHtml(row.nama_webinar || '-');
      const nama = escapeHtml(row.nama || '-');
      const nip = escapeHtml(row.nip || '-');
      const links = getCertificateLinks(row.link_sertifikat);

      const linkCell = links.available
        ? `<div class="space-y-1">
             <span class="badge-available">
               <i data-lucide="check-circle-2" class="w-3 h-3"></i>
               Tersedia
             </span>
             <div class="flex items-center gap-2 text-[11px] font-semibold">
               <a href="${escapeHtml(links.downloadUrl)}" target="_blank" rel="noopener noreferrer" class="text-sky-600 hover:text-sky-800 hover:underline inline-flex items-center gap-0.5">
                 <i data-lucide="download" class="w-3 h-3"></i>Unduh
               </a>
               ${
                 links.isDriveFolder
                   ? ''
                   : `<a href="${escapeHtml(links.previewUrl)}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:text-indigo-800 hover:underline inline-flex items-center gap-0.5">
                        <i data-lucide="external-link" class="w-3 h-3"></i>Lihat
                      </a>`
               }
             </div>
           </div>`
        : `<div class="space-y-1">
             <span class="badge-pending">
               <i data-lucide="clock" class="w-3 h-3"></i>
               Diproses BKPSDM
             </span>
             ${
               row.link_sertifikat
                 ? `<p class="text-[11px] text-slate-500 break-all line-clamp-2" title="${escapeHtml(row.link_sertifikat)}">${escapeHtml(row.link_sertifikat)}</p>`
                 : ''
             }
           </div>`;

      const updatedBy = escapeHtml(row.updated_by || '-');
      const updatedAt = row.updated_at ? formatTimestampID(row.updated_at) : '-';

      return `
        <tr>
          <td class="font-bold text-indigo-700 tabular-nums">#${id}</td>
          <td class="text-xs text-slate-600 tabular-nums whitespace-nowrap">${escapeHtml(tsDisplay)}</td>
          <td class="text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">${escapeHtml(tglDisplay)}</td>
          <td>
            <div class="line-clamp-2 max-w-[260px] text-xs font-medium text-[#1E1B4B]" title="${webinar}">${webinar}</div>
          </td>
          <td class="font-semibold text-slate-800 text-xs sm:text-[13px]">${nama}</td>
          <td class="tabular-nums text-xs text-slate-700 whitespace-nowrap">${nip}</td>
          <td>${linkCell}</td>
          <td class="text-[11px] text-slate-500">
            <div class="font-semibold text-slate-700 truncate max-w-[165px]" title="${updatedBy}">${updatedBy}</div>
            <div class="tabular-nums text-slate-400">${escapeHtml(updatedAt)}</div>
          </td>
          <td>
            <div class="flex items-center justify-center gap-1.5">
              <button
                type="button"
                data-action="edit"
                data-id="${id}"
                class="p-2 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition"
                title="Edit data #${id}"
                aria-label="Edit data ${id}"
              >
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button
                type="button"
                data-action="delete"
                data-id="${id}"
                class="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition"
                title="Hapus data #${id}"
                aria-label="Hapus data ${id}"
              >
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  el.tableBody.innerHTML = html;
  refreshIcons();
}

function renderPagination() {
  if (state.totalCount === 0) {
    el.paginationInfo.textContent = 'Menampilkan 0 dari 0 data';
    el.paginationControls.innerHTML = '';
    return;
  }

  const start = (state.page - 1) * state.pageSize + 1;
  const end = Math.min(state.page * state.pageSize, state.totalCount);
  el.paginationInfo.textContent = `Menampilkan ${formatNumberID(start)}–${formatNumberID(end)} dari ${formatNumberID(state.totalCount)} data`;

  const btns = [];
  const makeBtn = (label, page, disabled, active = false, ariaLabel = '') => {
    const base = 'px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums transition border';
    const cls = active
      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
      : disabled
        ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed'
        : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300';
    return `<button type="button" data-page="${page}" ${disabled ? 'disabled' : ''} ${ariaLabel ? `aria-label="${ariaLabel}"` : ''} class="${base} ${cls}">${label}</button>`;
  };

  btns.push(makeBtn('&laquo;', 1, state.page <= 1, false, 'Halaman pertama'));
  btns.push(makeBtn('Sebelumnya', state.page - 1, state.page <= 1));

  // Window nomor halaman pintar
  const windowSize = 5;
  let startP = Math.max(1, state.page - 2);
  let endP = Math.min(state.totalPages, startP + windowSize - 1);
  if (endP - startP + 1 < windowSize) {
    startP = Math.max(1, endP - windowSize + 1);
  }

  if (startP > 1) {
    btns.push(makeBtn('1', 1, false));
    if (startP > 2) btns.push(`<span class="px-1 text-slate-400 text-xs">...</span>`);
  }

  for (let p = startP; p <= endP; p++) {
    btns.push(makeBtn(String(p), p, false, p === state.page));
  }

  if (endP < state.totalPages) {
    if (endP < state.totalPages - 1) btns.push(`<span class="px-1 text-slate-400 text-xs">...</span>`);
    btns.push(makeBtn(String(state.totalPages), state.totalPages, false));
  }

  btns.push(makeBtn('Berikutnya', state.page + 1, state.page >= state.totalPages));
  btns.push(makeBtn('&raquo;', state.totalPages, state.page >= state.totalPages, false, 'Halaman terakhir'));

  el.paginationControls.innerHTML = btns.join('');
}

/* ============================================================================
   MODAL TAMBAH / EDIT
   ============================================================================ */

function openCrudModal(record) {
  el.modalError.classList.add('hidden');
  el.modalErrorText.textContent = '';

  if (record) {
    el.modalTitle.textContent = `Edit Data Sertifikat #${record.id}`;
    el.saveLabel.textContent = 'Simpan Perubahan';
    el.fieldId.value = String(record.id);
    el.fieldTimestamp.value = record.timestamp_input ? formatTimestampID(record.timestamp_input) : '';
    el.fieldTanggal.value = record.tanggal_webinar ? formatDateID(record.tanggal_webinar) : '';
    el.fieldTanggalPicker.value = record.tanggal_webinar || '';
    el.fieldWebinar.value = record.nama_webinar || '';
    el.fieldNama.value = record.nama || '';
    el.fieldNip.value = record.nip || '';
    el.fieldLink.value = record.link_sertifikat || '';
  } else {
    el.modalTitle.textContent = 'Tambah Data Sertifikat';
    el.saveLabel.textContent = 'Simpan Data';
    el.form.reset();
    el.fieldId.value = '';
    el.fieldTanggalPicker.value = '';
  }

  el.namaCounter.textContent = `${el.fieldNama.value.length}/${APP_CONFIG.NAMA_MAX_LENGTH}`;
  updateLinkHint();
  el.modal.classList.remove('hidden');
  refreshIcons();
  setTimeout(() => el.fieldTanggal.focus(), 60);
}

function closeCrudModal() {
  if (state.isSaving) return;
  el.modal.classList.add('hidden');
}

function updateLinkHint() {
  const raw = el.fieldLink.value.trim();
  if (!raw || raw === '-') {
    el.linkHint.className = 'text-[11px] text-slate-400 mt-1';
    el.linkHint.innerHTML = 'Kosong atau <code class="bg-slate-100 px-1 rounded">-</code> akan menampilkan status <strong>Diproses BKPSDM</strong>.';
    return;
  }

  const safe = sanitizeHttpUrl(raw);
  if (!safe) {
    el.linkHint.className = 'text-[11px] font-semibold text-red-600 mt-1';
    el.linkHint.textContent = 'URL tidak valid. Harus diawali http:// atau https://';
    return;
  }

  const info = getCertificateLinks(safe);
  if (info.isGoogleDrive && info.driveFileId) {
    el.linkHint.className = 'text-[11px] font-semibold text-emerald-700 mt-1';
    el.linkHint.textContent = 'Tautan Google Drive terdeteksi. Tombol download langsung aktif otomatis.';
  } else {
    el.linkHint.className = 'text-[11px] font-semibold text-sky-700 mt-1';
    el.linkHint.textContent = 'Tautan eksternal valid.';
  }
}

function showModalError(msg) {
  el.modalErrorText.textContent = msg;
  el.modalError.classList.remove('hidden');
}

async function handleCrudSubmit(e) {
  e.preventDefault();
  if (state.isSaving) return;

  el.modalError.classList.add('hidden');

  const idValue = el.fieldId.value ? Number(el.fieldId.value) : null;
  const parsedTs = parseIndonesianTimestamp(el.fieldTimestamp.value);
  if (parsedTs.error) {
    showModalError(parsedTs.error);
    el.fieldTimestamp.focus();
    return;
  }

  const parsedDate = parseIndonesianDate(el.fieldTanggal.value);
  if (parsedDate.error) {
    showModalError(parsedDate.error);
    el.fieldTanggal.focus();
    return;
  }

  const namaWebinar = el.fieldWebinar.value.trim();
  if (!namaWebinar) {
    showModalError('Nama webinar wajib diisi.');
    el.fieldWebinar.focus();
    return;
  }

  const nama = el.fieldNama.value.trim();
  if (!nama) {
    showModalError('Nama peserta wajib diisi.');
    el.fieldNama.focus();
    return;
  }
  if (nama.length > APP_CONFIG.NAMA_MAX_LENGTH) {
    showModalError(`Nama peserta maksimal ${APP_CONFIG.NAMA_MAX_LENGTH} karakter.`);
    el.fieldNama.focus();
    return;
  }

  const nip = normalizeOptionalText(el.fieldNip.value);
  if (nip && !/^[0-9]{1,30}$/.test(nip)) {
    showModalError('NIP hanya boleh berisi angka (maksimal 30 digit) tanpa spasi atau simbol.');
    el.fieldNip.focus();
    return;
  }

  const rawLink = normalizeOptionalText(el.fieldLink.value);
  let linkSertifikat = null;
  if (rawLink) {
    linkSertifikat = sanitizeHttpUrl(rawLink);
    if (!linkSertifikat) {
      showModalError('Link sertifikat tidak valid. Wajib menggunakan protokol http:// atau https://.');
      el.fieldLink.focus();
      return;
    }
  }

  const payload = {
    timestamp_input: parsedTs.iso,
    tanggal_webinar: parsedDate.iso,
    nama_webinar: namaWebinar,
    nama,
    nip,
    link_sertifikat: linkSertifikat,
  };

  state.isSaving = true;
  el.saveBtn.disabled = true;
  el.saveLabel.textContent = 'Menyimpan...';

  try {
    if (idValue) {
      const { error } = await supabase.from('sertifikat').update(payload).eq('id', idValue);
      if (error) throw error;
      showToast(`Data #${idValue} berhasil diperbarui.`, 'success');
    } else {
      const { error } = await supabase.from('sertifikat').insert(payload);
      if (error) throw error;
      showToast('Data sertifikat baru berhasil ditambahkan.', 'success');
    }

    el.modal.classList.add('hidden');
    await refreshAdminData();
  } catch (err) {
    showModalError(translateSupabaseError(err));
  } finally {
    state.isSaving = false;
    el.saveBtn.disabled = false;
    el.saveLabel.textContent = idValue ? 'Simpan Perubahan' : 'Simpan Data';
  }
}

/* ============================================================================
   MODAL HAPUS PERMANEN (KONFIRMASI GANDA)
   ============================================================================ */

function openDeleteModal(record) {
  state.deletingRecord = record;
  el.delCheckbox.checked = false;
  el.delConfirmBtn.disabled = true;

  el.delSummary.innerHTML = `
    <div class="grid grid-cols-3 gap-2">
      <dt class="font-semibold text-slate-500">ID Data</dt>
      <dd class="col-span-2 font-bold text-indigo-700 tabular-nums">#${escapeHtml(record.id)}</dd>
    </div>
    <div class="grid grid-cols-3 gap-2">
      <dt class="font-semibold text-slate-500">Nama Peserta</dt>
      <dd class="col-span-2 font-bold text-[#1E1B4B]">${escapeHtml(record.nama || '-')}</dd>
    </div>
    <div class="grid grid-cols-3 gap-2">
      <dt class="font-semibold text-slate-500">NIP</dt>
      <dd class="col-span-2 font-semibold text-slate-700 tabular-nums">${escapeHtml(record.nip || '-')}</dd>
    </div>
    <div class="grid grid-cols-3 gap-2">
      <dt class="font-semibold text-slate-500">Nama Webinar</dt>
      <dd class="col-span-2 text-slate-700">${escapeHtml(record.nama_webinar || '-')}</dd>
    </div>
    <div class="grid grid-cols-3 gap-2">
      <dt class="font-semibold text-slate-500">Tgl Webinar</dt>
      <dd class="col-span-2 font-semibold text-slate-700 tabular-nums">${escapeHtml(formatDateID(record.tanggal_webinar))}</dd>
    </div>
  `;

  el.delModal.classList.remove('hidden');
  refreshIcons();
}

function closeDeleteModal() {
  if (state.isDeleting) return;
  state.deletingRecord = null;
  el.delModal.classList.add('hidden');
}

async function handleConfirmDelete() {
  if (!state.deletingRecord || !el.delCheckbox.checked || state.isDeleting) return;
  const targetId = state.deletingRecord.id;

  state.isDeleting = true;
  el.delConfirmBtn.disabled = true;
  el.delConfirmLabel.textContent = 'Menghapus...';

  try {
    const { error } = await supabase.from('sertifikat').delete().eq('id', targetId);
    if (error) throw error;
    showToast(`Data #${targetId} berhasil dihapus permanen.`, 'success');
    el.delModal.classList.add('hidden');
    state.deletingRecord = null;
    await refreshAdminData();
  } catch (err) {
    showToast(translateSupabaseError(err), 'error', 5000);
  } finally {
    state.isDeleting = false;
    el.delConfirmLabel.textContent = 'Hapus Permanen';
    el.delConfirmBtn.disabled = !el.delCheckbox.checked;
  }
}

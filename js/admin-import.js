/**
 * ============================================================================
 * MODUL IMPORT EXCEL LANGSUNG (.xlsx, .xls, .csv)
 * - Download template 2 sheet (`Data` & `Petunjuk`)
 * - Membaca file .xlsx, .xls, dan .csv (mendukung pemisah `,` maupun `;`)
 * - Memasukkan seluruh baris seadanya tanpa pengecekan data ganda, tanpa
 *   update link otomatis, dan tanpa validasi ketat yang memblokir baris
 * - Batch insert (200 baris/transaksi) + progress bar + laporan hasil
 * ============================================================================
 */

import { APP_CONFIG } from './config.js';
import {
  supabase,
  escapeHtml,
  normalizeOptionalText,
  parseIndonesianDate,
  parseIndonesianTimestamp,
  formatNumberID,
  refreshIcons,
  translateSupabaseError,
  showToast,
} from './supabase.js';

const state = {
  rows: [],
  previewPage: 1,
  isReading: false,
  isImporting: false,
  onImportComplete: null,
};

let el = {};

export function initAdminImport({ onImportComplete } = {}) {
  state.onImportComplete = typeof onImportComplete === 'function' ? onImportComplete : null;

  el = {
    downloadTemplateBtn: document.getElementById('import-download-template-btn'),
    dropzone: document.getElementById('import-dropzone'),
    fileInput: document.getElementById('import-file-input'),
    selectedFile: document.getElementById('import-selected-file'),
    readingBox: document.getElementById('import-analyzing-box'),
    readingText: document.getElementById('import-analyzing-text'),

    previewSection: document.getElementById('import-preview-section'),
    totalRowsCount: document.getElementById('imp-total-rows'),

    resetBtn: document.getElementById('import-reset-btn'),
    commitBtn: document.getElementById('import-commit-btn'),
    commitLabel: document.getElementById('import-commit-label'),

    progressBox: document.getElementById('import-progress-box'),
    progressText: document.getElementById('import-progress-text'),
    progressPercent: document.getElementById('import-progress-percent'),
    progressBar: document.getElementById('import-progress-bar'),

    reportBox: document.getElementById('import-report-box'),
    reportSummary: document.getElementById('import-report-summary'),
    reportErrors: document.getElementById('import-report-errors'),

    previewTbody: document.getElementById('import-preview-tbody'),
    previewInfo: document.getElementById('import-preview-info'),
    previewPager: document.getElementById('import-preview-pager'),
  };

  bindEvents();
}

function bindEvents() {
  el.downloadTemplateBtn.addEventListener('click', downloadExcelTemplate);

  el.dropzone.addEventListener('click', () => {
    if (!state.isImporting && !state.isReading) el.fileInput.click();
  });

  el.dropzone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !state.isImporting && !state.isReading) {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    el.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      el.dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    el.dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      el.dropzone.classList.remove('dragover');
    });
  });

  el.dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelected(file);
  });

  el.fileInput.addEventListener('change', () => {
    const file = el.fileInput.files?.[0];
    if (file) handleFileSelected(file);
  });

  el.previewPager.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-imp-page]');
    if (!btn || btn.disabled) return;
    state.previewPage = Number(btn.dataset.impPage);
    renderPreviewTable();
  });

  el.resetBtn.addEventListener('click', () => {
    if (state.isImporting) return;
    clearAdminImportState();
  });

  el.commitBtn.addEventListener('click', handleCommitImport);
}

export function clearAdminImportState() {
  state.rows = [];
  state.previewPage = 1;
  if (el.fileInput) el.fileInput.value = '';
  if (el.selectedFile) el.selectedFile.classList.add('hidden');
  if (el.readingBox) el.readingBox.classList.add('hidden');
  if (el.previewSection) el.previewSection.classList.add('hidden');
  if (el.progressBox) el.progressBox.classList.add('hidden');
  if (el.reportBox) el.reportBox.classList.add('hidden');
  if (el.previewTbody) el.previewTbody.innerHTML = '';
}

/* ============================================================================
   1. DOWNLOAD TEMPLATE EXCEL (2 SHEET: Data & Petunjuk)
   ============================================================================ */

function downloadExcelTemplate() {
  if (!window.XLSX) {
    showToast('Library SheetJS gagal dimuat. Periksa koneksi internet Anda.', 'error');
    return;
  }
  const XLSX = window.XLSX;

  const dataSheetRows = [
    ['Timestamp', 'Tanggal Webinar', 'Nama Webinar', 'Nama', 'NIP', 'Link Sertifikat'],
    [
      '08/12/2026  09.08.56',
      '08/12/2026',
      'Contoh Webinar Nasional Peningkatan Kompetensi ASN 2026',
      'Budi Santoso',
      '198501012010011001',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
    ],
  ];

  const wsData = XLSX.utils.aoa_to_sheet(dataSheetRows);
  wsData['!cols'] = [
    { wch: 24 },
    { wch: 18 },
    { wch: 52 },
    { wch: 28 },
    { wch: 24 },
    { wch: 58 },
  ];

  // Format kolom Timestamp (A), Tanggal Webinar (B), dan NIP (E) sebagai Teks '@'
  for (let r = 1; r <= 300; r++) {
    ['A', 'B', 'E'].forEach((col) => {
      const addr = `${col}${r}`;
      if (wsData[addr]) {
        wsData[addr].t = 's';
        wsData[addr].z = '@';
      }
    });
  }

  const guideRows = [
    ['PETUNJUK TEMPLATE IMPORT SERTIFIKAT (MODE IMPORT LANGSUNG)'],
    [''],
    ['Kolom', 'Keterangan'],
    ['Timestamp', 'Opsional. Contoh: 08/12/2026  09.08.56. Jika kosong atau format tidak terbaca tetap diimport (disimpan kosong).'],
    ['Tanggal Webinar', 'Opsional. Contoh: 08/12/2026. Jika kosong atau format tidak terbaca tetap diimport (disimpan kosong).'],
    ['Nama Webinar', 'Judul lengkap webinar (dimasukkan apa adanya).'],
    ['Nama', 'Nama peserta (dimasukkan apa adanya).'],
    ['NIP', 'Disarankan format Teks (@) agar 18 digit NIP tetap utuh di Excel. Data tetap dimasukkan apa adanya tanpa pemblokiran.'],
    ['Link Sertifikat', 'URL sertifikat (opsional). Kosong atau "-" akan menampilkan status Diproses BKPSDM pada halaman publik.'],
    [''],
    ['CATATAN:'],
    ['1. Semua baris tidak kosong akan langsung dimasukkan ke database apa adanya tanpa pengecekan data ganda.'],
    ['2. Hapus baris contoh pada baris ke-2 di sheet "Data" sebelum mengunggah data asli.'],
    ['3. File .xlsx, .xls, dan .csv (pemisah koma "," atau titik koma ";") sama-sama didukung.'],
    ['4. Agar tombol Download & Pratinjau berfungsi untuk peserta, pastikan izin berbagi Google Drive disetel "Siapa saja yang memiliki link dapat melihat".'],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 24 }, { wch: 96 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsData, 'Data');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');
  XLSX.writeFile(wb, APP_CONFIG.TEMPLATE_FILENAME);

  showToast(`Template "${APP_CONFIG.TEMPLATE_FILENAME}" berhasil diunduh.`, 'success');
}

/* ============================================================================
   2. PEMBACAAN FILE (.xlsx, .xls, .csv) & PARSING APA ADANYA
   ============================================================================ */

function normalizeHeader(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function mapHeaderColumns(headerRow) {
  const map = {};
  headerRow.forEach((raw, idx) => {
    const h = normalizeHeader(raw);
    if (!h) return;
    if (['timestamp', 'waktu', 'timestamp input', 'waktu input'].includes(h)) {
      map.timestamp = idx;
    } else if (['tanggal webinar', 'tgl webinar', 'tanggal', 'tgl'].includes(h)) {
      map.tanggal_webinar = idx;
    } else if (['nama webinar', 'judul webinar', 'webinar'].includes(h)) {
      map.nama_webinar = idx;
    } else if (['nama', 'nama peserta', 'peserta'].includes(h)) {
      map.nama = idx;
    } else if (['nip', 'nomor induk pegawai'].includes(h)) {
      map.nip = idx;
    } else if (['link sertifikat', 'link', 'url sertifikat', 'tautan sertifikat', 'tautan'].includes(h)) {
      map.link_sertifikat = idx;
    }
  });
  return map;
}

function detectCsvDelimiter(text) {
  const firstLine = text.split(/\r?\n/)[0] || '';
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ';') semicolons++;
      else if (ch === ',') commas++;
    }
  }
  return semicolons > commas ? ';' : ',';
}

function parseCsvToMatrix(rawText) {
  const text = rawText.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (next === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function readRawCellObject(ws, XLSX, r, c) {
  if (c === undefined || c < 0) return null;
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell = ws[addr];
  if (!cell) return null;
  return { v: cell.v, t: cell.t, w: cell.w };
}

/**
 * Mengambil isi sel apa adanya sebagai string tanpa menolak format apa pun.
 */
function readRawText(cellObj) {
  if (!cellObj) return null;
  const { v, t, w } = cellObj;
  if (v === null || v === undefined) {
    return normalizeOptionalText(w);
  }
  if (t === 'n' && typeof v === 'number') {
    const formatted = w !== undefined && w !== null ? String(w).trim() : '';
    if (formatted && !/e[+\-]/i.test(formatted)) {
      return normalizeOptionalText(formatted);
    }
    if (Number.isFinite(v) && Number.isInteger(v) && Math.abs(v) < 1e21) {
      return normalizeOptionalText(v.toFixed(0));
    }
    return normalizeOptionalText(String(v));
  }
  return normalizeOptionalText(String(v));
}

function buildDirectRow(excelRow, cells) {
  const tsVal = cells.timestampCell ? cells.timestampCell.v : null;
  const parsedTs = parseIndonesianTimestamp(tsVal);
  const tsIso = !parsedTs.error && parsedTs.iso ? parsedTs.iso : null;
  const tsDisplay = tsIso ? parsedTs.display : readRawText(cells.timestampCell) || '-';

  const dateVal = cells.tanggalCell ? cells.tanggalCell.v : null;
  const parsedDate = parseIndonesianDate(dateVal);
  const dateIso = !parsedDate.error && parsedDate.iso ? parsedDate.iso : null;
  const dateDisplay = dateIso ? parsedDate.display : readRawText(cells.tanggalCell) || '-';

  const rawWebinar = cells.webinarVal !== undefined ? normalizeOptionalText(cells.webinarVal) : null;
  const rawNama = cells.namaVal !== undefined ? normalizeOptionalText(cells.namaVal) : null;
  const rawNip = readRawText(cells.nipCell);
  const rawLink = cells.linkVal !== undefined ? normalizeOptionalText(cells.linkVal) : null;

  return {
    excelRow,
    timestamp_input: tsIso,
    timestamp_display: tsDisplay,
    tanggal_webinar: dateIso,
    tanggal_display: dateDisplay,
    nama_webinar: rawWebinar,
    nama: rawNama,
    nip: rawNip,
    link_sertifikat: rawLink,
  };
}

async function handleFileSelected(file) {
  const name = file.name || '';
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    showToast('Format file tidak didukung. Gunakan file .xlsx, .xls, atau .csv.', 'error');
    return;
  }

  clearAdminImportState();
  el.selectedFile.textContent = `${name} (${(file.size / 1024).toFixed(1)} KB)`;
  el.selectedFile.classList.remove('hidden');
  el.readingBox.classList.remove('hidden');
  el.readingText.textContent = 'Membaca isi file...';
  state.isReading = true;

  try {
    const parsedRows = [];

    if (ext === 'csv') {
      const text = await file.text();
      const matrix = parseCsvToMatrix(text);
      if (matrix.length < 2) {
        throw new Error('File CSV kosong atau tidak memiliki baris data di bawah header.');
      }
      const headerMap = mapHeaderColumns(matrix[0]);
      if (Object.keys(headerMap).length === 0) {
        throw new Error('Header kolom tidak dikenali. Gunakan nama kolom seperti: Timestamp, Tanggal Webinar, Nama Webinar, Nama, NIP, Link Sertifikat.');
      }

      for (let i = 1; i < matrix.length; i++) {
        const line = matrix[i];
        if (!line || line.every((cell) => String(cell ?? '').trim() === '')) continue;

        const getStr = (idx) => (idx !== undefined && line[idx] !== undefined ? String(line[idx]) : '');
        parsedRows.push(
          buildDirectRow(i + 1, {
            timestampCell: headerMap.timestamp !== undefined ? { v: getStr(headerMap.timestamp), t: 's', w: getStr(headerMap.timestamp) } : null,
            tanggalCell: headerMap.tanggal_webinar !== undefined ? { v: getStr(headerMap.tanggal_webinar), t: 's', w: getStr(headerMap.tanggal_webinar) } : null,
            webinarVal: headerMap.nama_webinar !== undefined ? getStr(headerMap.nama_webinar) : '',
            namaVal: headerMap.nama !== undefined ? getStr(headerMap.nama) : '',
            nipCell: headerMap.nip !== undefined ? { v: getStr(headerMap.nip), t: 's', w: getStr(headerMap.nip) } : null,
            linkVal: headerMap.link_sertifikat !== undefined ? getStr(headerMap.link_sertifikat) : '',
          })
        );
      }
    } else {
      if (!window.XLSX) {
        throw new Error('Library SheetJS gagal dimuat. Periksa koneksi internet Anda.');
      }
      const XLSX = window.XLSX;
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', raw: true, cellDates: false });
      const sheetName = wb.SheetNames.includes('Data') ? 'Data' : wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      if (!ws || !ws['!ref']) {
        throw new Error('Sheet Excel kosong.');
      }

      const range = XLSX.utils.decode_range(ws['!ref']);
      const headerRow = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = readRawCellObject(ws, XLSX, range.s.r, c);
        headerRow.push(cell ? (cell.v ?? cell.w ?? '') : '');
      }
      const headerMap = mapHeaderColumns(headerRow);
      if (Object.keys(headerMap).length === 0) {
        throw new Error('Header kolom tidak dikenali. Gunakan nama kolom seperti: Timestamp, Tanggal Webinar, Nama Webinar, Nama, NIP, Link Sertifikat.');
      }

      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const tsCell = readRawCellObject(ws, XLSX, r, headerMap.timestamp);
        const tglCell = readRawCellObject(ws, XLSX, r, headerMap.tanggal_webinar);
        const webCell = readRawCellObject(ws, XLSX, r, headerMap.nama_webinar);
        const namaCell = readRawCellObject(ws, XLSX, r, headerMap.nama);
        const nipCell = readRawCellObject(ws, XLSX, r, headerMap.nip);
        const linkCell = readRawCellObject(ws, XLSX, r, headerMap.link_sertifikat);

        const allCells = [tsCell, tglCell, webCell, namaCell, nipCell, linkCell];
        if (allCells.every((c) => !c || c.v === null || c.v === undefined || String(c.v).trim() === '')) {
          continue;
        }

        parsedRows.push(
          buildDirectRow(r + 1, {
            timestampCell: tsCell,
            tanggalCell: tglCell,
            webinarVal: readRawText(webCell) || '',
            namaVal: readRawText(namaCell) || '',
            nipCell,
            linkVal: readRawText(linkCell) || '',
          })
        );
      }
    }

    if (parsedRows.length === 0) {
      throw new Error('Tidak ada baris data yang ditemukan di bawah header.');
    }

    state.rows = parsedRows;
    state.previewPage = 1;

    el.totalRowsCount.textContent = formatNumberID(parsedRows.length);
    el.commitBtn.disabled = false;
    el.commitLabel.textContent = `Import Sekarang (${formatNumberID(parsedRows.length)} Baris)`;

    renderPreviewTable();
    el.previewSection.classList.remove('hidden');
    refreshIcons();
  } catch (err) {
    showToast(err.message || translateSupabaseError(err), 'error', 6000);
  } finally {
    state.isReading = false;
    el.readingBox.classList.add('hidden');
    refreshIcons();
  }
}

/* ============================================================================
   3. PRATINJAU SEDERHANA (TANPA KLASIFIKASI / FILTER DUPLIKAT)
   ============================================================================ */

function renderPreviewTable() {
  const total = state.rows.length;
  const pageSize = APP_CONFIG.IMPORT_PREVIEW_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (state.previewPage > totalPages) state.previewPage = totalPages;

  const startIdx = (state.previewPage - 1) * pageSize;
  const pageSlice = state.rows.slice(startIdx, startIdx + pageSize);

  if (pageSlice.length === 0) {
    el.previewTbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-8 text-slate-400">Tidak ada baris untuk ditampilkan.</td>
      </tr>
    `;
    el.previewInfo.textContent = '0 baris ditampilkan';
    el.previewPager.innerHTML = '';
    return;
  }

  el.previewTbody.innerHTML = pageSlice
    .map((r) => {
      const linkText = r.link_sertifikat
        ? `<span class="text-[11px] text-sky-700 break-all line-clamp-2" title="${escapeHtml(r.link_sertifikat)}">${escapeHtml(r.link_sertifikat)}</span>`
        : `<span class="text-[11px] text-slate-400">-</span>`;

      return `
        <tr>
          <td class="font-bold text-slate-500 tabular-nums">${r.excelRow}</td>
          <td class="text-xs tabular-nums whitespace-nowrap">${escapeHtml(r.timestamp_display)}</td>
          <td class="text-xs tabular-nums whitespace-nowrap font-medium">${escapeHtml(r.tanggal_display)}</td>
          <td class="text-xs"><div class="line-clamp-2 max-w-[260px]" title="${escapeHtml(r.nama_webinar || '')}">${escapeHtml(r.nama_webinar || '-')}</div></td>
          <td class="text-xs font-semibold text-slate-800">${escapeHtml(r.nama || '-')}</td>
          <td class="text-xs tabular-nums whitespace-nowrap">${escapeHtml(r.nip || '-')}</td>
          <td>${linkText}</td>
        </tr>
      `;
    })
    .join('');

  el.previewInfo.textContent = `Menampilkan ${formatNumberID(startIdx + 1)}–${formatNumberID(startIdx + pageSlice.length)} dari ${formatNumberID(total)} baris`;

  if (totalPages > 1) {
    el.previewPager.innerHTML = `
      <button type="button" data-imp-page="${state.previewPage - 1}" ${state.previewPage <= 1 ? 'disabled' : ''} class="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40">Sebelumnya</button>
      <span class="px-2 font-semibold tabular-nums">${state.previewPage} / ${totalPages}</span>
      <button type="button" data-imp-page="${state.previewPage + 1}" ${state.previewPage >= totalPages ? 'disabled' : ''} class="px-3 py-1 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40">Berikutnya</button>
    `;
  } else {
    el.previewPager.innerHTML = '';
  }
  refreshIcons();
}

/* ============================================================================
   4. BATCH INSERT LANGSUNG + LAPORAN HASIL
   ============================================================================ */

function updateProgress(done, total, text) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100;
  el.progressText.textContent = text;
  el.progressPercent.textContent = `${pct}%`;
  el.progressBar.style.width = `${pct}%`;
}

async function handleCommitImport() {
  if (state.isImporting || state.rows.length === 0) return;

  const totalRows = state.rows.length;
  state.isImporting = true;
  el.commitBtn.disabled = true;
  el.resetBtn.disabled = true;
  el.progressBox.classList.remove('hidden');
  el.reportBox.classList.add('hidden');
  updateProgress(0, totalRows, 'Memulai import data...');

  let insertedOk = 0;
  let failedDb = 0;
  const dbErrorLogs = [];
  let processed = 0;

  try {
    const batchSize = APP_CONFIG.IMPORT_BATCH_SIZE;
    const totalBatches = Math.ceil(totalRows / batchSize);

    for (let i = 0; i < totalRows; i += batchSize) {
      const slice = state.rows.slice(i, i + batchSize);
      const payloads = slice.map((r) => ({
        timestamp_input: r.timestamp_input,
        tanggal_webinar: r.tanggal_webinar,
        nama_webinar: r.nama_webinar,
        nama: r.nama,
        nip: r.nip,
        link_sertifikat: r.link_sertifikat,
      }));

      const batchNum = Math.floor(i / batchSize) + 1;
      updateProgress(processed, totalRows, `Memasukkan batch ${batchNum}/${totalBatches}...`);

      const { error } = await supabase.from('sertifikat').insert(payloads);
      if (!error) {
        insertedOk += slice.length;
      } else {
        // Fallback per baris hanya jika satu batch mengalami error koneksi/constraint DB
        for (let j = 0; j < slice.length; j++) {
          const singleRes = await supabase.from('sertifikat').insert(payloads[j]);
          if (!singleRes.error) {
            insertedOk++;
          } else {
            failedDb++;
            dbErrorLogs.push(`Baris ${slice[j].excelRow} (${slice[j].nama || '-'}): ${translateSupabaseError(singleRes.error)}`);
          }
        }
      }

      processed += slice.length;
      updateProgress(processed, totalRows, `Memasukkan batch ${batchNum}/${totalBatches}...`);
    }

    updateProgress(totalRows, totalRows, 'Import selesai.');

    el.reportSummary.innerHTML = `
      <div class="rounded-xl bg-white border border-indigo-200 p-3 text-center">
        <p class="text-slate-500 font-semibold">Total Baris File</p>
        <p class="font-heading font-extrabold text-xl text-[#1E1B4B] tabular-nums">${formatNumberID(totalRows)}</p>
      </div>
      <div class="rounded-xl bg-white border border-emerald-200 p-3 text-center">
        <p class="text-slate-500 font-semibold">Berhasil Masuk</p>
        <p class="font-heading font-extrabold text-xl text-emerald-700 tabular-nums">${formatNumberID(insertedOk)}</p>
      </div>
      <div class="rounded-xl bg-white border border-red-200 p-3 text-center">
        <p class="text-slate-500 font-semibold">Gagal Simpan</p>
        <p class="font-heading font-extrabold text-xl text-red-700 tabular-nums">${formatNumberID(failedDb)}</p>
      </div>
    `;

    if (dbErrorLogs.length > 0) {
      el.reportErrors.innerHTML =
        `<p class="font-bold mb-1">Detail gagal simpan database:</p>` +
        dbErrorLogs.map((line) => `<div>&bull; ${escapeHtml(line)}</div>`).join('');
      el.reportErrors.classList.remove('hidden');
    } else {
      el.reportErrors.classList.add('hidden');
    }

    el.reportBox.classList.remove('hidden');
    el.commitLabel.textContent = 'Import Selesai';
    showToast(
      failedDb > 0
        ? `Import selesai: ${insertedOk} berhasil, ${failedDb} gagal.`
        : `Berhasil memasukkan ${insertedOk} baris data.`,
      failedDb > 0 ? 'warning' : 'success',
      5500
    );

    if (state.onImportComplete) {
      state.onImportComplete();
    }
  } finally {
    state.isImporting = false;
    el.resetBtn.disabled = false;
    refreshIcons();
  }
}

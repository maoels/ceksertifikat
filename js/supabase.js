/**
 * ============================================================================
 * SUPABASE CLIENT & SHARED HELPERS
 * Mencakup: inisialisasi client, sanitasi XSS, validasi URL & deteksi Google
 * Drive, parser/formatter tanggal Indonesia (WIB), toast, serta penerjemah error.
 * ============================================================================
 */

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, APP_CONFIG } from './config.js';

/**
 * Mengecek apakah URL & Anon Key Supabase sudah diisi dengan benar (bukan placeholder).
 * @returns {boolean}
 */
export function isSupabaseConfigured() {
  const url = String(SUPABASE_URL || '').trim();
  const key = String(SUPABASE_ANON_KEY || '').trim();

  if (!url || !key) return false;
  if (url.includes('YOUR_PROJECT_REF') || url.includes('URL_SUPABASE_ANDA')) return false;
  if (key.includes('YOUR_SUPABASE_ANON_KEY') || key.includes('ANON_KEY_ANDA')) return false;
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(url)) return false;
  if (key.length < 20) return false;
  return true;
}

/**
 * Instance Supabase Client (null jika config.js belum diisi).
 */
export const supabase = isSupabaseConfigured()
  ? createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/**
 * Escape karakter HTML untuk mencegah celah XSS saat menyisipkan data ke DOM.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalisasi string opsional: trim, dan ubah '' atau '-' menjadi null.
 * @param {unknown} value
 * @returns {string|null}
 */
export function normalizeOptionalText(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === '-') return null;
  return trimmed;
}

/**
 * Validasi protokol URL agar hanya mengizinkan http:// atau https://.
 * @param {unknown} rawUrl
 * @returns {string|null}
 */
export function sanitizeHttpUrl(rawUrl) {
  const cleaned = normalizeOptionalText(rawUrl);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Mendeteksi tautan Google Drive dan menghasilkan URL download langsung + pratinjau.
 * @param {unknown} rawUrl
 * @returns {{available: boolean, downloadUrl: string|null, previewUrl: string|null, isGoogleDrive: boolean, isDriveFolder: boolean, driveFileId: string|null, rawSafeUrl: string|null}}
 */
export function getCertificateLinks(rawUrl) {
  const safeUrl = sanitizeHttpUrl(rawUrl);
  if (!safeUrl) {
    return {
      available: false,
      downloadUrl: null,
      previewUrl: null,
      isGoogleDrive: false,
      isDriveFolder: false,
      driveFileId: null,
      rawSafeUrl: null,
    };
  }

  let parsed;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return {
      available: false,
      downloadUrl: null,
      previewUrl: null,
      isGoogleDrive: false,
      isDriveFolder: false,
      driveFileId: null,
      rawSafeUrl: null,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogleHost = host === 'drive.google.com' || host === 'docs.google.com';
  const isFolder = isGoogleHost && /\/drive\/(?:u\/\d+\/)?folders\//i.test(parsed.pathname);

  let fileId = null;
  if (isGoogleHost && !isFolder) {
    const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    const docsMatch = parsed.pathname.match(/\/(?:document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{10,})/);
    const queryId = parsed.searchParams.get('id');

    if (pathMatch) {
      fileId = pathMatch[1];
    } else if (docsMatch && host === 'drive.google.com') {
      fileId = docsMatch[1];
    } else if (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId)) {
      fileId = queryId;
    }
  }

  if (fileId) {
    const encodedId = encodeURIComponent(fileId);
    return {
      available: true,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${encodedId}`,
      previewUrl: `https://drive.google.com/file/d/${encodedId}/view`,
      isGoogleDrive: true,
      isDriveFolder: false,
      driveFileId: fileId,
      rawSafeUrl: safeUrl,
    };
  }

  return {
    available: true,
    downloadUrl: safeUrl,
    previewUrl: safeUrl,
    isGoogleDrive: isGoogleHost,
    isDriveFolder: isFolder,
    driveFileId: null,
    rawSafeUrl: safeUrl,
  };
}

/* ============================================================================
   PARSER & FORMATTER TANGGAL / TIMESTAMP INDONESIA (WIB +07:00)
   ============================================================================ */

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Validasi tanggal kalender sesungguhnya (menolak 32/12/2026 atau 29/02/2026).
 */
export function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2150) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Konversi Excel serial number (epoch 1899-12-30 untuk kompatibilitas Lotus 1-2-3)
 * menjadi komponen tanggal & waktu bulat hingga detik terdekat.
 */
function excelSerialToParts(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial < 1 || serial > 90000) {
    return null;
  }
  const totalSeconds = Math.round(serial * 86400);
  const epochMs = Date.UTC(1899, 11, 30) + totalSeconds * 1000;
  const d = new Date(epochMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
  };
}

/**
 * Parse tanggal webinar Indonesia (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, serial Excel).
 * @param {unknown} rawValue
 * @returns {{iso?: string, display?: string, error?: string}}
 */
export function parseIndonesianDate(rawValue) {
  if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
    return { error: 'Tanggal webinar wajib diisi.' };
  }

  // Serial number Excel
  if (typeof rawValue === 'number') {
    const parts = excelSerialToParts(rawValue);
    if (!parts || !isValidCalendarDate(parts.year, parts.month, parts.day)) {
      return { error: 'Serial tanggal Excel tidak valid.' };
    }
    return {
      iso: `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`,
      display: `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}`,
    };
  }

  // Objek Date JS
  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    const y = rawValue.getFullYear();
    const m = rawValue.getMonth() + 1;
    const d = rawValue.getDate();
    return {
      iso: `${y}-${pad2(m)}-${pad2(d)}`,
      display: `${pad2(d)}/${pad2(m)}/${y}`,
    };
  }

  const text = String(rawValue).trim().replace(/^'+/, '');

  // Format DD/MM/YYYY atau DD-MM-YYYY (dengan opsional bagian waktu di belakang)
  const idMatch = text.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+.*)?$/);
  if (idMatch) {
    const day = Number(idMatch[1]);
    const month = Number(idMatch[2]);
    const year = Number(idMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { error: `Tanggal kalender tidak valid: "${text}".` };
    }
    return {
      iso: `${year}-${pad2(month)}-${pad2(day)}`,
      display: `${pad2(day)}/${pad2(month)}/${year}`,
    };
  }

  // Format ISO YYYY-MM-DD (dengan opsional waktu)
  const isoMatch = text.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return { error: `Tanggal kalender tidak valid: "${text}".` };
    }
    return {
      iso: `${year}-${pad2(month)}-${pad2(day)}`,
      display: `${pad2(day)}/${pad2(month)}/${year}`,
    };
  }

  return { error: `Format tanggal "${text}" tidak dikenali. Gunakan DD/MM/YYYY (contoh: 08/12/2026).` };
}

/**
 * Parse timestamp absensi Indonesia (opsional):
 * Mendukung "08/12/2026  09.08.56" (spasi tunggal/ganda, '.' atau ':'), ISO, atau serial Excel.
 * @param {unknown} rawValue
 * @returns {{iso?: string|null, display?: string|null, error?: string}}
 */
export function parseIndonesianTimestamp(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return { iso: null, display: null };
  }

  // Serial number Excel
  if (typeof rawValue === 'number') {
    const parts = excelSerialToParts(rawValue);
    if (!parts || !isValidCalendarDate(parts.year, parts.month, parts.day)) {
      return { error: 'Serial timestamp Excel tidak valid.' };
    }
    return {
      iso: `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}+07:00`,
      display: `${pad2(parts.day)}/${pad2(parts.month)}/${parts.year}  ${pad2(parts.hour)}.${pad2(parts.minute)}.${pad2(parts.second)}`,
    };
  }

  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    const iso = rawValue.toISOString();
    return { iso, display: formatTimestampID(iso) };
  }

  const text = String(rawValue).trim().replace(/^'+/, '');
  if (!text || text === '-') {
    return { iso: null, display: null };
  }

  // Format Indonesia: DD/MM/YYYY HH.MM.SS (spasi tunggal/ganda, pemisah . atau :, detik opsional)
  const idMatch = text.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+(\d{1,2})[\.:](\d{1,2})(?:[\.:](\d{1,2}))?$/
  );
  if (idMatch) {
    const day = Number(idMatch[1]);
    const month = Number(idMatch[2]);
    const year = Number(idMatch[3]);
    const hour = Number(idMatch[4]);
    const minute = Number(idMatch[5]);
    const second = idMatch[6] !== undefined ? Number(idMatch[6]) : 0;

    if (!isValidCalendarDate(year, month, day)) {
      return { error: `Tanggal pada timestamp tidak valid: "${text}".` };
    }
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
      return { error: `Jam pada timestamp tidak valid: "${text}".` };
    }

    return {
      iso: `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+07:00`,
      display: `${pad2(day)}/${pad2(month)}/${year}  ${pad2(hour)}.${pad2(minute)}.${pad2(second)}`,
    };
  }

  // Format ISO: YYYY-MM-DD[T ]HH:MM(:SS)?(.sss)?(Z|±HH:MM)?
  const isoMatch = text.match(
    /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[T\s]+(\d{1,2})[:\.](\d{1,2})(?:[:\.](\d{1,2}))?(?:\.\d+)?(Z|[+\-]\d{2}:?\d{2})?$/i
  );
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const hour = Number(isoMatch[4]);
    const minute = Number(isoMatch[5]);
    const second = isoMatch[6] !== undefined ? Number(isoMatch[6]) : 0;
    const tz = isoMatch[7] || '+07:00';

    if (!isValidCalendarDate(year, month, day)) {
      return { error: `Tanggal pada timestamp tidak valid: "${text}".` };
    }
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
      return { error: `Jam pada timestamp tidak valid: "${text}".` };
    }

    const builtIso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${tz}`;
    const parsedMs = Date.parse(builtIso);
    if (Number.isNaN(parsedMs)) {
      return { error: `Timezone timestamp tidak valid: "${text}".` };
    }
    return {
      iso: builtIso,
      display: formatTimestampID(builtIso),
    };
  }

  return {
    error: `Format timestamp "${text}" tidak valid. Gunakan DD/MM/YYYY  HH.MM.SS (contoh: 08/12/2026  09.08.56).`,
  };
}

/**
 * Kunci perbandingan timestamp kanonis (epoch detik UTC) agar timestamp
 * berzona waktu +00:00 dari Postgres cocok 100% dengan +07:00 dari parser lokal.
 * @param {string|null|undefined} isoTs
 * @returns {string|null}
 */
export function canonicalTimestampKey(isoTs) {
  if (!isoTs) return null;
  const ms = Date.parse(isoTs);
  if (Number.isNaN(ms)) return null;
  return String(Math.floor(ms / 1000));
}

/**
 * Konversi timestamp ISO/WIB menjadi UTC ISO string (berakhir 'Z')
 * agar aman dikirim melalui query URL PostgREST (.in()).
 * @param {string|null|undefined} isoTs
 * @returns {string|null}
 */
export function toUtcIsoString(isoTs) {
  if (!isoTs) return null;
  const ms = Date.parse(isoTs);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

/**
 * Format tanggal ISO ("YYYY-MM-DD" atau TIMESTAMPTZ) menjadi "DD/MM/YYYY".
 * @param {string|null|undefined} value
 * @returns {string}
 */
export function formatDateID(value) {
  if (!value) return '-';
  const text = String(value).trim();
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  }
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return text;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_CONFIG.TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year}`;
}

/**
 * Format TIMESTAMPTZ menjadi gaya Indonesia "DD/MM/YYYY  HH.MM.SS" (WIB).
 * @param {string|null|undefined} value
 * @returns {string}
 */
export function formatTimestampID(value) {
  if (!value) return '-';
  const ms = Date.parse(String(value));
  if (Number.isNaN(ms)) return '-';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_CONFIG.TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.day}/${map.month}/${map.year}  ${hour}.${map.minute}.${map.second}`;
}

/**
 * Mengembalikan waktu saat ini dalam format input WIB "DD/MM/YYYY  HH.MM.SS".
 * @returns {string}
 */
export function formatNowWibInput() {
  return formatTimestampID(new Date().toISOString());
}

/**
 * Format angka ribuan dengan pemisah titik khas Indonesia (contoh: 1.245).
 * @param {number} num
 * @returns {string}
 */
export function formatNumberID(num) {
  return new Intl.NumberFormat('id-ID').format(Number(num) || 0);
}

/**
 * Render ulang ikon Lucide setelah update DOM dinamis.
 */
export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

/**
 * Penerjemah error Supabase/PostgreSQL ke pesan ramah berbahasa Indonesia.
 * @param {any} error
 * @returns {string}
 */
export function translateSupabaseError(error) {
  if (!error) return 'Terjadi kesalahan tidak diketahui.';
  const code = String(error.code || '');
  const msg = String(error.message || error.error_description || '');
  const lower = msg.toLowerCase();

  if (code === '23505' || lower.includes('duplicate key') || lower.includes('idx_sertifikat_unique_ts_link')) {
    return 'Data duplikat terdeteksi! Kombinasi Timestamp dan Link Sertifikat (termasuk sama-sama kosong) sudah ada di database.';
  }
  if (code === '22023') {
    return msg || 'Format input tidak valid.';
  }
  if (code === '42501' || lower.includes('permission denied') || lower.includes('row-level security')) {
    return 'Akses ditolak oleh kebijakan keamanan database. Pastikan Anda sudah login sebagai admin.';
  }
  if (code === 'PGRST301' || lower.includes('jwt expired')) {
    return 'Sesi login Anda telah kedaluwarsa. Silakan login kembali.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Email atau password tidak sesuai. Silakan periksa kembali.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Akun email admin belum terkonfirmasi di Supabase Authentication.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'Koneksi ke server Supabase gagal. Periksa koneksi internet Anda atau konfigurasi SUPABASE_URL.';
  }
  if (code === 'PGRST202' || lower.includes('could not find the function')) {
    return 'Fungsi database (RPC) belum tersedia. Pastikan skrip sql/setup.sql sudah dijalankan di Supabase SQL Editor.';
  }
  return msg || 'Permintaan gagal diproses.';
}

/**
 * Menampilkan notifikasi toast mengambang di pojok kanan bawah.
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'} type
 * @param {number} duration
 */
export function showToast(message, type = 'info', duration = 4200) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const palette = {
    success: { icon: 'check-circle-2', color: 'text-emerald-600', border: 'border-emerald-200', bg: 'bg-emerald-50/95' },
    error: { icon: 'x-circle', color: 'text-red-600', border: 'border-red-200', bg: 'bg-red-50/95' },
    warning: { icon: 'alert-triangle', color: 'text-amber-600', border: 'border-amber-200', bg: 'bg-amber-50/95' },
    info: { icon: 'info', color: 'text-indigo-600', border: 'border-indigo-200', bg: 'bg-white/95' },
  };
  const theme = palette[type] || palette.info;

  const toast = document.createElement('div');
  toast.className = `toast-item ${theme.bg} ${theme.border}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <i data-lucide="${theme.icon}" class="w-5 h-5 shrink-0 mt-0.5 ${theme.color}"></i>
    <div class="flex-1 text-slate-700 font-medium">${escapeHtml(message)}</div>
    <button type="button" class="text-slate-400 hover:text-slate-600 transition p-0.5" aria-label="Tutup notifikasi">
      <i data-lucide="x" class="w-4 h-4"></i>
    </button>
  `;

  const closeBtn = toast.querySelector('button');
  const removeToast = () => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 180ms ease';
    setTimeout(() => toast.remove(), 190);
  };
  closeBtn.addEventListener('click', removeToast);

  container.appendChild(toast);
  refreshIcons();

  if (duration > 0) {
    setTimeout(removeToast, duration);
  }
}

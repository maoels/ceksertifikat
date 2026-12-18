/**
 * ============================================================================
 * KONFIGURASI UTAMA — Portal Sertifikat Webinar
 * ============================================================================
 * PENTING KEAMANAN:
 * - File ini aman dipublikasikan ke repositori GitHub publik HANYA dengan
 *   SUPABASE_URL dan SUPABASE_ANON_KEY (public/anon key).
 * - DILARANG KERAS menaruh `service_role` key di file ini atau di frontend!
 */

export const SUPABASE_URL = 'https://kyhwvclvwkprghreejmc.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_RsZub_2LcOTorifZ6b4V8g_-ldGRWsG';

export const APP_CONFIG = {
  APP_NAME: 'Portal Sertifikat Webinar',
  APP_SUBTITLE: 'Layanan Cek & Unduh Sertifikat Resmi BKPSDM',
  LOGO_MAIN_URL: 'https://i.ibb.co.com/fdDSwKTR/LAMBANG-KABUPATEN-CIAMIS-svg.png',
  LOGO_BERAKHLAK_URL: 'https://i.ibb.co/s9VkPbyT/Logo-Ber-AKHLAK-2.png',

  // Teks exact sesuai PRD (FR-P07) saat link sertifikat belum tersedia
  PENDING_CERTIFICATE_MESSAGE:
    'Data absensi sudah masuk, namun sertifikat masih diproses oleh BKPSDM, silakan hubungi Ibu Eka BKPSDM untuk informasi lebih lanjut.',

  // Batas validasi input pencarian publik & form manual
  NAMA_MIN_LENGTH: 3,
  NAMA_MAX_LENGTH: 100,
  NIP_MAX_LENGTH: 30,
  PUBLIC_NAMA_LIMIT: 50,
  PUBLIC_NIP_LIMIT: 100,

  // Pengaturan Dashboard Admin
  DEFAULT_PAGE_SIZE: 20,
  PAGE_SIZE_OPTIONS: [10, 20, 50, 100],
  SEARCH_DEBOUNCE_MS: 350,

  // Auto-logout idle admin (10 menit)
  IDLE_TIMEOUT_MS: 10 * 60 * 1000,

  // Pengaturan Batch Import Excel (import langsung tanpa cek duplikat)
  IMPORT_BATCH_SIZE: 200,
  IMPORT_PREVIEW_PAGE_SIZE: 50,

  // Nama file template Excel
  TEMPLATE_FILENAME: 'Template_Import_Sertifikat.xlsx',
  TIMEZONE: 'Asia/Jakarta',
};

# Portal Sertifikat Webinar (BKPSDM)

Aplikasi web statis tanpa build step (HTML, CSS, JS ES Module terpisah) untuk pencarian & unduh sertifikat webinar publik serta dashboard manajemen multi-admin berbasis **Supabase (PostgreSQL & Auth)** dan **GitHub Pages**.

## Struktur File
```text
/
├── index.html          # Halaman publik pencarian sertifikat (tanpa login)
├── admin.html          # Halaman login & dashboard administrator
├── css/
│   └── style.css       # Design system gradien/glassmorphism, wave divider, tabel zebra
├── js/
│   ├── config.js       # Konfigurasi SUPABASE_URL, SUPABASE_ANON_KEY, logo, konstanta
│   ├── supabase.js     # Inisialisasi client Supabase & helper (XSS, Drive URL, tanggal WIB)
│   ├── public.js       # Validasi ketat NIP/Nama, RPC cari_sertifikat, render hasil
│   ├── admin-auth.js   # Login/logout Supabase Auth, toggle password, auto-logout idle 10 menit
│   ├── admin-crud.js   # Statistik, pagination server-side, search lintas field, CRUD & hapus ganda
│   └── admin-import.js # Template Excel, parser xlsx/xls/csv (; dan ,), import langsung tanpa cek duplikat
├── sql/
│   └── setup.sql       # DDL/upgrade tabel (tanpa unique index & CHECK ketat), pg_trgm, audit, RLS & RPC
└── README.md           # Panduan setup & deployment
```

## Langkah Setup / Upgrade Database Supabase

1. **Jalankan SQL di Supabase:**
   - Buka **SQL Editor**, tempel seluruh isi `sql/setup.sql`, lalu klik **Run**.
   - Skrip ini aman dijalankan baik untuk **database baru** maupun **upgrade** dari versi sebelumnya (menghapus *unique index* anti-duplikat dan *CHECK constraint* ketat sehingga import data seadanya langsung masuk tanpa error).
2. **Konfigurasi Multi-Admin:**
   - Buka **Authentication → Users → Add User**, buat akun email & password admin.
   - Buka **Authentication → Sign In / Providers**, lalu **matikan** opsi **Allow new users to sign up**.
3. **Konfigurasi Frontend:**
   - Isi `SUPABASE_URL` dan `SUPABASE_ANON_KEY` di `js/config.js`.
   - **PENTING:** Jangan pernah memasukkan `service_role` key ke kode frontend atau repositori GitHub.
4. **Deploy ke GitHub Pages:**
   - Unggah seluruh file (tetap jaga struktur folder `css/`, `js/`, `sql/`) ke repositori GitHub.
   - Aktifkan **Settings → Pages → Deploy from branch (`main`, `/ (root)`)**.
5. **Izin Google Drive:**
   - Pastikan file sertifikat di Google Drive disetel ke **"Siapa saja yang memiliki link dapat melihat"**.

## Mode Import Excel
- Mendukung file `.xlsx`, `.xls`, dan `.csv` (pemisah koma `,` maupun titik koma `;`).
- Seluruh baris tidak kosong langsung dimasukkan **apa adanya** ke tabel `public.sertifikat` secara *batch* (200 baris/transaksi) **tanpa** pengecekan data ganda, **tanpa** update link otomatis, dan **tanpa** pemblokiran validasi.

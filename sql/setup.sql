-- =============================================================================
-- PORTAL SERTIFIKAT WEBINAR (BKPSDM)
-- Skrip Setup & Upgrade Database PostgreSQL / Supabase
-- Jalankan seluruh skrip ini melalui Supabase -> SQL Editor -> Run
--
-- Mode Import: LANGSUNG / SEADANYA (tanpa blokir data ganda & tanpa CHECK ketat)
-- =============================================================================

-- 1. Ekstensi untuk pencarian teks parsial cepat (GIN Trigram)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Tabel Utama: public.sertifikat
--    Kolom dibuat fleksibel agar proses import Excel "seadanya" tidak gagal:
--    - Tanpa UNIQUE INDEX (data ganda diizinkan masuk)
--    - Tanpa CHECK constraint ketat pada NIP, link, nama, atau nama_webinar
--    - nama & nip bertipe TEXT (tidak terpotong batas 100/30 karakter)
--    - tanggal_webinar nullable (baris dengan tanggal kosong/tak terbaca tetap masuk)
CREATE TABLE IF NOT EXISTS public.sertifikat (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    timestamp_input TIMESTAMPTZ,
    tanggal_webinar DATE,
    nama_webinar    TEXT,
    nama            TEXT,
    nip             TEXT,
    link_sertifikat TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ,
    updated_by      TEXT
);

-- Upgrade aman jika tabel sudah pernah dibuat dari versi PRD sebelumnya
DROP INDEX IF EXISTS public.idx_sertifikat_unique_ts_link;
DROP INDEX IF EXISTS public.idx_sertifikat_pending_lookup;

ALTER TABLE public.sertifikat DROP CONSTRAINT IF EXISTS chk_sertifikat_nama_webinar_not_blank;
ALTER TABLE public.sertifikat DROP CONSTRAINT IF EXISTS chk_sertifikat_nama_not_blank;
ALTER TABLE public.sertifikat DROP CONSTRAINT IF EXISTS chk_sertifikat_nip_digits;
ALTER TABLE public.sertifikat DROP CONSTRAINT IF EXISTS chk_sertifikat_link_http;

ALTER TABLE public.sertifikat ALTER COLUMN tanggal_webinar DROP NOT NULL;
ALTER TABLE public.sertifikat ALTER COLUMN nama_webinar    DROP NOT NULL;
ALTER TABLE public.sertifikat ALTER COLUMN nama            DROP NOT NULL;

-- Pastikan tipe kolom nama & nip adalah TEXT agar tidak gagal karena panjang karakter
ALTER TABLE public.sertifikat ALTER COLUMN nama TYPE TEXT;
ALTER TABLE public.sertifikat ALTER COLUMN nip  TYPE TEXT;

COMMENT ON TABLE public.sertifikat IS 'Data rekap kehadiran dan tautan sertifikat webinar BKPSDM (mode import langsung tanpa blokir duplikat).';
COMMENT ON COLUMN public.sertifikat.timestamp_input IS 'Waktu input absensi WIB (TIMESTAMPTZ, opsional).';
COMMENT ON COLUMN public.sertifikat.tanggal_webinar IS 'Tanggal pelaksanaan webinar (DATE, opsional).';
COMMENT ON COLUMN public.sertifikat.nip IS 'NIP peserta dalam format teks apa adanya.';
COMMENT ON COLUMN public.sertifikat.link_sertifikat IS 'Tautan sertifikat atau keterangan teks. NULL berarti masih diproses BKPSDM.';
COMMENT ON COLUMN public.sertifikat.updated_by IS 'Email admin terakhir yang menambah atau mengubah data.';

-- 3. Trigger Ringan Normalisasi & Jejak Audit (BEFORE INSERT OR UPDATE)
--    Hanya merapikan spasi, mengubah '' / '-' menjadi NULL pada kolom kosong,
--    dan mencatat updated_at + updated_by (tanpa menolak baris).
CREATE OR REPLACE FUNCTION public.fn_sertifikat_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_email TEXT;
BEGIN
    NEW.nama_webinar    := NULLIF(BTRIM(NEW.nama_webinar), '');
    NEW.nama            := NULLIF(BTRIM(NEW.nama), '');
    NEW.nip             := NULLIF(NULLIF(BTRIM(NEW.nip), ''), '-');
    NEW.link_sertifikat := NULLIF(NULLIF(BTRIM(NEW.link_sertifikat), ''), '-');

    NEW.updated_at := now();
    v_email := NULLIF(BTRIM(COALESCE(auth.jwt() ->> 'email', '')), '');

    IF TG_OP = 'INSERT' THEN
        NEW.updated_by := COALESCE(v_email, NULLIF(BTRIM(NEW.updated_by), ''), 'system');
    ELSE
        NEW.updated_by := COALESCE(v_email, OLD.updated_by, 'system');
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sertifikat_audit ON public.sertifikat;
CREATE TRIGGER trg_sertifikat_audit
    BEFORE INSERT OR UPDATE ON public.sertifikat
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_sertifikat_audit();

-- 4. Indeks Pencarian & Performa (NON-UNIQUE)
CREATE INDEX IF NOT EXISTS idx_sertifikat_nip
    ON public.sertifikat (nip);

CREATE INDEX IF NOT EXISTS idx_sertifikat_tanggal_webinar
    ON public.sertifikat (tanggal_webinar DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_sertifikat_timestamp_input
    ON public.sertifikat (timestamp_input DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_sertifikat_nama_trgm
    ON public.sertifikat USING GIN (nama gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_sertifikat_webinar_trgm
    ON public.sertifikat USING GIN (nama_webinar gin_trgm_ops);

-- 5. Row Level Security (RLS) & Hak Akses Ketat
ALTER TABLE public.sertifikat ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sertifikat FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sertifikat TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

DROP POLICY IF EXISTS "admin_select_sertifikat" ON public.sertifikat;
DROP POLICY IF EXISTS "admin_insert_sertifikat" ON public.sertifikat;
DROP POLICY IF EXISTS "admin_update_sertifikat" ON public.sertifikat;
DROP POLICY IF EXISTS "admin_delete_sertifikat" ON public.sertifikat;

CREATE POLICY "admin_select_sertifikat"
    ON public.sertifikat
    FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "admin_insert_sertifikat"
    ON public.sertifikat
    FOR INSERT
    TO authenticated
    WITH CHECK (true);

CREATE POLICY "admin_update_sertifikat"
    ON public.sertifikat
    FOR UPDATE
    TO authenticated
    USING (true)
    WITH CHECK (true);

CREATE POLICY "admin_delete_sertifikat"
    ON public.sertifikat
    FOR DELETE
    TO authenticated
    USING (true);

-- 6. RPC Publik: public.cari_sertifikat(p_mode, p_query)
--    DROP dulu agar kompatibel saat upgrade dari tipe VARCHAR -> TEXT
DROP FUNCTION IF EXISTS public.cari_sertifikat(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.cari_sertifikat(
    p_mode  TEXT,
    p_query TEXT
)
RETURNS TABLE (
    nama_webinar    TEXT,
    nama            TEXT,
    nip             TEXT,
    tanggal_webinar DATE,
    link_sertifikat TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_mode    TEXT;
    v_query   TEXT;
    v_escaped TEXT;
BEGIN
    v_mode  := LOWER(BTRIM(COALESCE(p_mode, '')));
    v_query := BTRIM(COALESCE(p_query, ''));

    IF v_mode = 'nip' THEN
        IF v_query = '' OR v_query !~ '^[0-9]+$' THEN
            RAISE EXCEPTION 'Format NIP tidak valid. Masukkan hanya angka tanpa spasi atau simbol.'
                USING ERRCODE = '22023';
        END IF;

        IF char_length(v_query) > 30 THEN
            RAISE EXCEPTION 'Panjang NIP melebihi batas maksimal 30 digit.'
                USING ERRCODE = '22023';
        END IF;

        RETURN QUERY
        SELECT
            s.nama_webinar,
            s.nama,
            s.nip,
            s.tanggal_webinar,
            s.link_sertifikat
        FROM public.sertifikat AS s
        WHERE s.nip = v_query
        ORDER BY s.tanggal_webinar DESC NULLS LAST, s.timestamp_input DESC NULLS LAST, s.id DESC
        LIMIT 100;

    ELSIF v_mode = 'nama' THEN
        IF char_length(v_query) < 3 THEN
            RAISE EXCEPTION 'Masukkan minimal 3 karakter untuk pencarian berdasarkan nama.'
                USING ERRCODE = '22023';
        END IF;

        IF char_length(v_query) > 100 THEN
            RAISE EXCEPTION 'Kata kunci nama terlalu panjang (maksimal 100 karakter).'
                USING ERRCODE = '22023';
        END IF;

        v_escaped := REPLACE(REPLACE(REPLACE(v_query, '\', '\\'), '%', '\%'), '_', '\_');

        RETURN QUERY
        SELECT
            s.nama_webinar,
            s.nama,
            s.nip,
            s.tanggal_webinar,
            s.link_sertifikat
        FROM public.sertifikat AS s
        WHERE COALESCE(s.nama, '') ILIKE '%' || v_escaped || '%' ESCAPE '\'
        ORDER BY s.tanggal_webinar DESC NULLS LAST, s.timestamp_input DESC NULLS LAST, s.id DESC
        LIMIT 50;

    ELSE
        RAISE EXCEPTION 'Mode pencarian tidak valid. Gunakan "nip" atau "nama".'
            USING ERRCODE = '22023';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.cari_sertifikat(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cari_sertifikat(TEXT, TEXT) TO anon, authenticated;

-- 7. RPC Admin: public.admin_cari_sertifikat(p_search, p_status, p_page, p_page_size)
CREATE OR REPLACE FUNCTION public.admin_cari_sertifikat(
    p_search    TEXT DEFAULT '',
    p_status    TEXT DEFAULT 'all',
    p_page      INTEGER DEFAULT 1,
    p_page_size INTEGER DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_search      TEXT;
    v_status      TEXT;
    v_escaped     TEXT;
    v_like        TEXT;
    v_page_size   INTEGER;
    v_page        INTEGER;
    v_total_count BIGINT;
    v_total_pages INTEGER;
    v_offset      INTEGER;
    v_items       JSONB;
BEGIN
    v_search    := BTRIM(COALESCE(p_search, ''));
    v_status    := LOWER(BTRIM(COALESCE(p_status, 'all')));
    v_page_size := LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100);
    v_page      := GREATEST(COALESCE(p_page, 1), 1);

    IF v_search <> '' THEN
        v_escaped := REPLACE(REPLACE(REPLACE(v_search, '\', '\\'), '%', '\%'), '_', '\_');
        v_like    := '%' || v_escaped || '%';
    END IF;

    SELECT COUNT(*)
    INTO v_total_count
    FROM public.sertifikat AS s
    WHERE (
        v_status = 'all'
        OR (v_status = 'available' AND NULLIF(NULLIF(BTRIM(s.link_sertifikat), ''), '-') IS NOT NULL)
        OR (v_status = 'pending'   AND NULLIF(NULLIF(BTRIM(s.link_sertifikat), ''), '-') IS NULL)
    )
    AND (
        v_search = ''
        OR s.id::TEXT ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY  HH24.MI.SS'), '') ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24.MI.SS'), '')  ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI:SS'), '')  ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'), '')  ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.tanggal_webinar, 'DD/MM/YYYY'), '') ILIKE v_like ESCAPE '\'
        OR COALESCE(TO_CHAR(s.tanggal_webinar, 'YYYY-MM-DD'), '') ILIKE v_like ESCAPE '\'
        OR COALESCE(s.nama_webinar, '') ILIKE v_like ESCAPE '\'
        OR COALESCE(s.nama, '') ILIKE v_like ESCAPE '\'
        OR COALESCE(s.nip, '') ILIKE v_like ESCAPE '\'
        OR COALESCE(s.link_sertifikat, '') ILIKE v_like ESCAPE '\'
        OR COALESCE(s.updated_by, '') ILIKE v_like ESCAPE '\'
    );

    v_total_pages := GREATEST(CEIL(v_total_count::NUMERIC / v_page_size::NUMERIC)::INTEGER, 1);
    IF v_page > v_total_pages THEN
        v_page := v_total_pages;
    END IF;
    v_offset := (v_page - 1) * v_page_size;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id',              t.id,
                'timestamp_input', t.timestamp_input,
                'tanggal_webinar', t.tanggal_webinar,
                'nama_webinar',    t.nama_webinar,
                'nama',            t.nama,
                'nip',             t.nip,
                'link_sertifikat', t.link_sertifikat,
                'created_at',      t.created_at,
                'updated_at',      t.updated_at,
                'updated_by',      t.updated_by
            )
            ORDER BY t.tanggal_webinar DESC NULLS LAST, t.timestamp_input DESC NULLS LAST, t.id DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT s.*
        FROM public.sertifikat AS s
        WHERE (
            v_status = 'all'
            OR (v_status = 'available' AND NULLIF(NULLIF(BTRIM(s.link_sertifikat), ''), '-') IS NOT NULL)
            OR (v_status = 'pending'   AND NULLIF(NULLIF(BTRIM(s.link_sertifikat), ''), '-') IS NULL)
        )
        AND (
            v_search = ''
            OR s.id::TEXT ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY  HH24.MI.SS'), '') ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24.MI.SS'), '')  ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI:SS'), '')  ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.timestamp_input AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'), '')  ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.tanggal_webinar, 'DD/MM/YYYY'), '') ILIKE v_like ESCAPE '\'
            OR COALESCE(TO_CHAR(s.tanggal_webinar, 'YYYY-MM-DD'), '') ILIKE v_like ESCAPE '\'
            OR COALESCE(s.nama_webinar, '') ILIKE v_like ESCAPE '\'
            OR COALESCE(s.nama, '') ILIKE v_like ESCAPE '\'
            OR COALESCE(s.nip, '') ILIKE v_like ESCAPE '\'
            OR COALESCE(s.link_sertifikat, '') ILIKE v_like ESCAPE '\'
            OR COALESCE(s.updated_by, '') ILIKE v_like ESCAPE '\'
        )
        ORDER BY s.tanggal_webinar DESC NULLS LAST, s.timestamp_input DESC NULLS LAST, s.id DESC
        LIMIT v_page_size
        OFFSET v_offset
    ) AS t;

    RETURN jsonb_build_object(
        'items',       v_items,
        'total_count', v_total_count,
        'page',        v_page,
        'page_size',   v_page_size,
        'total_pages', v_total_pages
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_cari_sertifikat(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cari_sertifikat(TEXT, TEXT, INTEGER, INTEGER) TO authenticated;

-- 8. RPC Admin Statistik: public.admin_statistik_sertifikat()
CREATE OR REPLACE FUNCTION public.admin_statistik_sertifikat()
RETURNS JSONB
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'total',     COUNT(*)::BIGINT,
        'available', COUNT(*) FILTER (WHERE NULLIF(NULLIF(BTRIM(link_sertifikat), ''), '-') IS NOT NULL)::BIGINT,
        'pending',   COUNT(*) FILTER (WHERE NULLIF(NULLIF(BTRIM(link_sertifikat), ''), '-') IS NULL)::BIGINT
    )
    FROM public.sertifikat;
$$;

REVOKE ALL ON FUNCTION public.admin_statistik_sertifikat() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_statistik_sertifikat() TO authenticated;

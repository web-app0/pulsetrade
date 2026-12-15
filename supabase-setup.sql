-- ============================================================================
-- PulseTrade - Setup Database Supabase (Idempoten & Aman RLS)
-- ============================================================================
-- PENTING SEBELUM MULAI:
-- 1. Buka Dashboard Supabase Anda -> Authentication -> Sign In / Providers
-- 2. Nyalakan (ON) opsi "Allow anonymous sign-ins" lalu klik Save agar aplikasi
--    bisa langsung masuk otomatis ke Dashboard tanpa halaman Login, sambil
--    tetap melindungi data tiap perangkat dengan Row Level Security (RLS).
-- 3. Jalankan seluruh script ini di menu SQL Editor -> New Query -> Run.
-- ============================================================================

-- Ekstensi UUID
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tabel Profil Trader (tanpa karakter underscore)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'IDR')),
  theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  createdat timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Tabel Catatan Trading (tanpa karakter underscore)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  userid uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tradecode text NOT NULL,
  tradetype text NOT NULL CHECK (tradetype IN ('profit', 'loss')),
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  tradedate date NOT NULL,
  tradetime text NOT NULL,
  createdat timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tradesuniqueusercode UNIQUE (userid, tradecode)
);

-- Indeks untuk mempercepat filter periode & pagination di backend
CREATE INDEX IF NOT EXISTS idxtradesuserdate ON public.trades (userid, tradedate DESC, tradetime DESC);
CREATE INDEX IF NOT EXISTS idxtradesusercode ON public.trades (userid, tradecode);

-- ----------------------------------------------------------------------------
-- 3. Aktifkan Row Level Security (RLS) agar data antar akun terisolasi aman
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profilesselectown'
  ) THEN
    CREATE POLICY profilesselectown ON public.profiles
      FOR SELECT USING (auth.uid() = id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profilesinsertown'
  ) THEN
    CREATE POLICY profilesinsertown ON public.profiles
      FOR INSERT WITH CHECK (auth.uid() = id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profilesupdateown'
  ) THEN
    CREATE POLICY profilesupdateown ON public.profiles
      FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'tradesselectown'
  ) THEN
    CREATE POLICY tradesselectown ON public.trades
      FOR SELECT USING (auth.uid() = userid);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'tradesinsertown'
  ) THEN
    CREATE POLICY tradesinsertown ON public.trades
      FOR INSERT WITH CHECK (auth.uid() = userid);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'tradesupdateown'
  ) THEN
    CREATE POLICY tradesupdateown ON public.trades
      FOR UPDATE USING (auth.uid() = userid) WITH CHECK (auth.uid() = userid);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'trades' AND policyname = 'tradesdeleteown'
  ) THEN
    CREATE POLICY tradesdeleteown ON public.trades
      FOR DELETE USING (auth.uid() = userid);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Fungsi Generator ID Unik Sekuensial Anti-Tabrakan (PT-YYYYMM-XXX)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generatetradecode(prefixinput text)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  currentuid uuid := auth.uid();
  maxseq integer := 0;
  nextseq integer := 1;
  cleanprefix text;
BEGIN
  IF currentuid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  cleanprefix := COALESCE(NULLIF(trim(prefixinput), ''), 'PT-' || to_char(CURRENT_DATE, 'YYYYMM'));

  -- Kunci transaksi berbasis user + prefix agar aman dari tabrakan paralel
  PERFORM pg_advisory_xact_lock(hashtext(currentuid::text || cleanprefix));

  SELECT COALESCE(
    MAX(
      CASE
        WHEN split_part(tradecode, '-', 3) ~ '^[0-9]+$'
        THEN split_part(tradecode, '-', 3)::integer
        ELSE 0
      END
    ),
    0
  )
  INTO maxseq
  FROM public.trades
  WHERE userid = currentuid
    AND tradecode LIKE cleanprefix || '-%';

  nextseq := maxseq + 1;
  RETURN cleanprefix || '-' || lpad(nextseq::text, 3, '0');
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Fungsi Statistik Periode di Backend (Search/Filter Ringkas & Cepat)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.getperiodsummary(startdate date DEFAULT NULL, enddate date DEFAULT NULL)
RETURNS TABLE (
  totalprofit numeric,
  totalloss numeric,
  netprofit numeric,
  wincount bigint,
  losscount bigint,
  totalcount bigint
)
LANGUAGE sql
SECURITY INVOKER
AS $$
  SELECT
    COALESCE(SUM(CASE WHEN tradetype = 'profit' THEN amount ELSE 0 END), 0) AS totalprofit,
    COALESCE(SUM(CASE WHEN tradetype = 'loss' THEN amount ELSE 0 END), 0) AS totalloss,
    COALESCE(SUM(CASE WHEN tradetype = 'profit' THEN amount ELSE -amount END), 0) AS netprofit,
    COUNT(*) FILTER (WHERE tradetype = 'profit') AS wincount,
    COUNT(*) FILTER (WHERE tradetype = 'loss') AS losscount,
    COUNT(*) AS totalcount
  FROM public.trades
  WHERE userid = auth.uid()
    AND (startdate IS NULL OR tradedate >= startdate)
    AND (enddate IS NULL OR tradedate <= enddate);
$$;

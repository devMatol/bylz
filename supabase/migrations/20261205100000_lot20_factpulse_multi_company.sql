-- Lot 20 : Raccordement multi-entreprises FactPulse (réception et annuaire)
-- Ne PAS exécuter automatiquement : migration écrite sur branche pour revue
-- et `supabase db push` ultérieur par Matthias.

-- ============================================================================
-- 1. Colonnes de statut de raccordement FactPulse sur public.companies
-- ============================================================================

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS factpulse_connection_status text NOT NULL DEFAULT 'not_started'
    CHECK (factpulse_connection_status IN ('not_started', 'client_created', 'pa_connected', 'directory_active', 'error')),
  ADD COLUMN IF NOT EXISTS factpulse_platform text,
  ADD COLUMN IF NOT EXISTS factpulse_last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS factpulse_last_error text;

CREATE INDEX IF NOT EXISTS idx_companies_factpulse_connection_status
  ON public.companies (factpulse_connection_status);

-- Compatibilité sans casser l'entreprise historique déjà synchronisée avant le Lot 20 :
-- les entreprises qui avaient déjà un curseur inbound actif passent en 'pa_connected'
UPDATE public.companies
SET
  factpulse_connection_status = 'pa_connected',
  factpulse_platform = COALESCE(factpulse_platform, 'superpdp'),
  factpulse_last_checked_at = COALESCE(factpulse_last_checked_at, factpulse_last_inbound_sync_at)
WHERE factpulse_last_inbound_sync_at IS NOT NULL
  AND factpulse_connection_status = 'not_started';

-- Les entreprises ayant déjà un client_uid attribué passent au minimum en 'client_created'
UPDATE public.companies
SET factpulse_connection_status = 'client_created'
WHERE factpulse_client_uid IS NOT NULL
  AND btrim(factpulse_client_uid) <> ''
  AND factpulse_connection_status = 'not_started';

-- ============================================================================
-- 2. RLS & verrouillage en écriture des champs FactPulse côté serveur uniquement
--    (le propriétaire lit ces champs ; seuls service_role / postgres écrivent)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_companies_factpulse_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role text := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  );
BEGIN
  -- Autorise uniquement service_role ou les opérations internes superuser / migrations
  IF v_role = 'service_role' OR current_user IN ('service_role', 'postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.factpulse_client_uid IS NOT NULL
       OR NEW.factpulse_connection_status IS DISTINCT FROM 'not_started'
       OR NEW.factpulse_platform IS NOT NULL
       OR NEW.factpulse_last_checked_at IS NOT NULL
       OR NEW.factpulse_last_error IS NOT NULL
       OR NEW.factpulse_last_inbound_sync_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'Les champs de raccordement FactPulse sont gérés uniquement côté serveur.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.factpulse_client_uid IS DISTINCT FROM OLD.factpulse_client_uid
       OR NEW.factpulse_connection_status IS DISTINCT FROM OLD.factpulse_connection_status
       OR NEW.factpulse_platform IS DISTINCT FROM OLD.factpulse_platform
       OR NEW.factpulse_last_checked_at IS DISTINCT FROM OLD.factpulse_last_checked_at
       OR NEW.factpulse_last_error IS DISTINCT FROM OLD.factpulse_last_error
       OR NEW.factpulse_last_inbound_sync_at IS DISTINCT FROM OLD.factpulse_last_inbound_sync_at
    THEN
      RAISE EXCEPTION 'Les champs de raccordement FactPulse sont gérés uniquement côté serveur.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_companies_factpulse_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_companies_factpulse_fields ON public.companies;
CREATE TRIGGER trg_protect_companies_factpulse_fields
  BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_companies_factpulse_fields();

-- ============================================================================
-- 3. Rafraîchissement quotidien automatique du statut FactPulse (pg_cron)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.trigger_refresh_factpulse_statuses_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_url text;
  v_cron_secret text;
BEGIN
  BEGIN
    SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets
    WHERE name = 'supabase_url'
    LIMIT 1;

    SELECT decrypted_secret INTO v_cron_secret
    FROM vault.decrypted_secrets
    WHERE name IN ('cron_secret', 'CRON_SECRET')
    LIMIT 1;
  EXCEPTION
    WHEN undefined_table OR insufficient_privilege THEN
      v_url := NULL;
      v_cron_secret := NULL;
  END;

  IF v_url IS NULL OR v_cron_secret IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/factpulse-onboarding',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_cron_secret
    ),
    body := jsonb_build_object('action', 'refresh_all_cron', 'triggeredBy', 'cron')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_refresh_factpulse_statuses_cron() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    SELECT jobid INTO v_job_id
    FROM cron.job
    WHERE jobname = 'refresh-factpulse-statuses-daily'
    LIMIT 1;

    IF v_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_job_id);
    END IF;

    PERFORM cron.schedule(
      'refresh-factpulse-statuses-daily',
      '30 4 * * *',
      $sql$SELECT public.trigger_refresh_factpulse_statuses_cron();$sql$
    );
  END IF;
EXCEPTION
  WHEN undefined_table OR insufficient_privilege OR undefined_function THEN
    NULL;
END;
$$;

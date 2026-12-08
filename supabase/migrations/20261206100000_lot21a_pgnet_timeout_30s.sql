-- Lot 21a (ajout 27) : augmenter le timeout HTTP pg_net de 5 000 ms (défaut) à 30 000 ms
-- pour trigger_fetch_inbound_invoices_cron(), afin d'absorber la boucle multi-entreprises FactPulse.
-- Règle : migration écrite et versionnée, NE PAS exécuter automatiquement en prod sans go explicite.

CREATE OR REPLACE FUNCTION public.trigger_fetch_inbound_invoices_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_url text;
  v_cron_secret text;
BEGIN
  -- Lecture non en clair depuis Supabase Vault si configuré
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
    url := rtrim(v_url, '/') || '/functions/v1/fetch-inbound-invoices',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_cron_secret
    ),
    body := jsonb_build_object('triggeredBy', 'cron'),
    timeout_milliseconds := 30000
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_fetch_inbound_invoices_cron() FROM PUBLIC, anon, authenticated;

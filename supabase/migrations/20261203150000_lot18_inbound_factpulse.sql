/*
  # Lot 18 : Récupération batch & webhook des factures fournisseurs reçues (FactPulse / AFNOR)

  Ne PAS exécuter automatiquement : migration écrite sur branche pour revue
  et `supabase db push` ultérieur par Matthias.

  Contenu :
  1. Ajout de la valeur `'purchase'` à `public.invoice_type`.
  2. Colonnes sur `public.invoices` pour les factures reçues (`supplier_name`, `supplier_siren`,
     `supplier_siret`, `supplier_vat_number`, `facturx_xml_url`, `source_format`), `client_id` nullable,
     et index unique idempotent `(company_id, factpulse_ref)`.
  3. Colonnes sur `public.companies` pour rattachement FactPulse optionnel et curseur incrémental
     (`factpulse_client_uid`, `factpulse_last_inbound_sync_at`).
  4. Table `public.pa_inbound_runs` (journal des exécutions cron / webhook / manuelles) + RLS.
  5. Adaptation des triggers `enforce_invoice_quota`, `freeze_invoice_legal_snapshot` et
     `check_invoice_immutability` pour les factures d'achat (`type = 'purchase'`).
  6. Planification `pg_cron` + `pg_net` toutes les 15 minutes (`fetch-inbound-invoices-15m`),
     protégée par le secret `CRON_SECRET` lu depuis Supabase Vault (aucun secret en dur).
*/

-- 1. Type 'purchase' sur l'enum invoice_type
ALTER TYPE public.invoice_type ADD VALUE IF NOT EXISTS 'purchase';

-- 2. Colonnes et contraintes sur public.invoices
ALTER TABLE public.invoices ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS supplier_name text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS supplier_siren text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS supplier_siret text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS supplier_vat_number text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS facturx_xml_url text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS source_format text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_company_factpulse_ref
  ON public.invoices (company_id, factpulse_ref)
  WHERE factpulse_ref IS NOT NULL;

-- 3. Rattachement et curseur par entreprise sur public.companies
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS factpulse_client_uid text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS factpulse_last_inbound_sync_at timestamptz;

-- 4. Journal des exécutions du batch de réception FactPulse
CREATE TABLE IF NOT EXISTS public.pa_inbound_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'success', 'partial_error', 'error', 'skipped')),
  companies_processed int NOT NULL DEFAULT 0,
  invoices_fetched int NOT NULL DEFAULT 0,
  invoices_created int NOT NULL DEFAULT 0,
  invoices_skipped_duplicate int NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  triggered_by text NOT NULL DEFAULT 'cron'
);

ALTER TABLE public.pa_inbound_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read pa_inbound_runs" ON public.pa_inbound_runs;
CREATE POLICY "Admins can read pa_inbound_runs"
  ON public.pa_inbound_runs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_admin = true
    )
  );

-- 5. Adaptation des triggers sur public.invoices pour les factures d'achat (type = 'purchase')
CREATE OR REPLACE FUNCTION public.enforce_invoice_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer;
  v_count integer;
  v_start timestamptz;
BEGIN
  IF NEW.type::text = 'purchase' OR NEW.status::text = 'draft' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status::text <> 'draft' THEN
    RETURN NEW;
  END IF;

  IF NEW.credited_invoice_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT q.invoice_limit INTO v_limit FROM public.plan_quota_for(NEW.company_id) q;

  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;

  v_start := date_trunc('month', now());

  SELECT count(*) INTO v_count
  FROM public.invoices i
  WHERE i.company_id = NEW.company_id
    AND i.id <> NEW.id
    AND i.type::text <> 'purchase'
    AND i.status::text <> 'draft'
    AND i.credited_invoice_id IS NULL
    AND i.created_at >= v_start;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'plan_invoice_limit_reached'
      USING HINT = 'Votre offre actuelle limite le nombre de factures émises ce mois-ci.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.freeze_invoice_legal_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_comp record;
  v_client record;
  v_lines jsonb;
BEGIN
  -- Une facture fournisseur reçue (type = 'purchase') porte déjà les mentions légales du fournisseur.
  IF NEW.type::text = 'purchase' THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'draft' AND (OLD IS NULL OR OLD.status = 'draft' OR NEW.legal_snapshot IS NULL) THEN
    SELECT * INTO v_comp FROM public.companies WHERE id = NEW.company_id;
    SELECT * INTO v_client FROM public.clients WHERE id = NEW.client_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', il.id,
      'description', il.description,
      'quantity', il.quantity,
      'unit_price', il.unit_price,
      'nature', il.nature,
      'position', il.position,
      'vat_rate', 0,
      'total_ht', round(il.quantity * il.unit_price, 2)
    ) ORDER BY il.position), '[]'::jsonb)
    INTO v_lines
    FROM public.invoice_lines il
    WHERE il.invoice_id = NEW.id;

    NEW.legal_snapshot := jsonb_build_object(
      'frozen_at', clock_timestamp(),
      'invoice_number', NEW.number,
      'issue_date', NEW.issue_date,
      'due_date', NEW.due_date,
      'payment_terms', NEW.payment_terms,
      'seller', jsonb_build_object(
        'id', v_comp.id,
        'legal_name', v_comp.legal_name,
        'commercial_name', v_comp.commercial_name,
        'siret', v_comp.siret,
        'siren', v_comp.siren,
        'address', v_comp.address,
        'structure', v_comp.structure,
        'vat_regime', v_comp.vat_regime,
        'activity_type', v_comp.activity_type,
        'logo_url', v_comp.logo_url,
        'accent_color', v_comp.accent_color,
        'invoice_footer', v_comp.invoice_footer,
        'penalty_mention', 'Pénalités de retard : trois fois le taux d''intérêt légal. Indemnité forfaitaire de recouvrement : 40 €.',
        'vat_mention', CASE
          WHEN v_comp.vat_regime = 'franchise' THEN 'TVA non applicable, art. 293 B du CGI'
          WHEN v_comp.vat_regime = 'vat' AND v_comp.vat_option = 'debits' THEN 'Option pour le paiement de la taxe d''après les débits'
          ELSE NULL
        END,
        'payment_terms', NEW.payment_terms
      ),
      'buyer', jsonb_build_object(
        'id', v_client.id,
        'name', v_client.name,
        'type', v_client.type,
        'siren', v_client.siren,
        'siret', v_client.siret,
        'vat_number', v_client.vat_number,
        'address', v_client.address
      ),
      'lines', v_lines,
      'totals', jsonb_build_object(
        'total_ht', NEW.total_ht,
        'total_vat', NEW.total_vat,
        'total_ttc', NEW.total_ttc
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_invoice_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.bypass_invoice_lock', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'draft' AND NEW.status <> 'draft'
     AND COALESCE(current_setting('app.emitting_invoice', true), '') <> 'on' THEN
    RAISE EXCEPTION 'L''émission d''une facture doit obligatoirement passer par la fonction emit_invoice.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'draft' THEN
    IF NEW.status = 'draft' THEN
      RAISE EXCEPTION 'Inaltérabilité fiscale : une facture émise ne peut pas redevenir un brouillon.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.quote_id IS DISTINCT FROM OLD.quote_id
       OR NEW.number IS DISTINCT FROM OLD.number
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms
       OR NEW.total_ht IS DISTINCT FROM OLD.total_ht
       OR NEW.total_vat IS DISTINCT FROM OLD.total_vat
       OR NEW.total_ttc IS DISTINCT FROM OLD.total_ttc
       OR NEW.note IS DISTINCT FROM OLD.note
       OR NEW.credited_invoice_id IS DISTINCT FROM OLD.credited_invoice_id
       OR NEW.public_token IS DISTINCT FROM OLD.public_token
       OR NEW.legal_snapshot IS DISTINCT FROM OLD.legal_snapshot
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.pa_submission_choice IS DISTINCT FROM OLD.pa_submission_choice
       OR (OLD.signature_data IS NOT NULL AND NEW.signature_data IS DISTINCT FROM OLD.signature_data)
    THEN
      RAISE EXCEPTION 'Inaltérabilité fiscale : modification interdite sur une facture émise en dehors des colonnes autorisées en liste blanche.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Planification pg_cron + pg_net toutes les 15 minutes
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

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
    body := jsonb_build_object('triggeredBy', 'cron')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_fetch_inbound_invoices_cron() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'fetch-inbound-invoices-15m';
  IF FOUND THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  PERFORM cron.schedule(
    'fetch-inbound-invoices-15m',
    '*/15 * * * *',
    $sql$SELECT public.trigger_fetch_inbound_invoices_cron();$sql$
  );
END $$;

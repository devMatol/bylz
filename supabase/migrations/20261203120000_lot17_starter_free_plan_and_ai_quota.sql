/*
  # Lot 17 : Nouvelle offre gratuite Starter & compteur mensuel Assistant IA Web

  Ne PAS exécuter automatiquement : migration préparée sur branche pour revue
  et `supabase db push` ultérieur par Matthias.

  Changements :
  1. Plan Starter : devis, factures, avoirs et clients ILLIMITÉS (invoice_limit = NULL, client_limit = NULL),
     estimation URSSAF, jauge TVA, livre des recettes + export CSV, relance manuelle 1 clic,
     assistant IA web limité à 10 demandes/mois.
  2. Plan Solo : tout Starter + relances automatiques J+7/J+14/J+30 + import PDF + assistant IA web 50 demandes/mois
     + réponse e-mail sous 24 h ouvrées.
  3. Plan Pro : tout Solo + assistant IA web illimité + assistant WhatsApp (texte & vocal) + Stripe Connect + multi-entreprises.
  4. Table `ai_monthly_usage` + RPC atomique `consume_ai_web_request` et lecture `get_ai_web_usage`.
*/

-- 1. Mise à jour de la table plans
UPDATE public.plans
SET
  invoice_limit = NULL,
  client_limit = NULL,
  features = '{
    "fiscalDashboard": true,
    "manualReminders": true,
    "reminders": false,
    "exports": true,
    "pdfImport": false,
    "priorityEmailSupport": false,
    "paymentLinks": false,
    "multiCompany": false,
    "aiWebRequestsPerMonth": 10,
    "lot17Migrated": true
  }'::jsonb,
  updated_at = now()
WHERE key = 'starter';

UPDATE public.plans
SET
  invoice_limit = NULL,
  client_limit = NULL,
  features = '{
    "fiscalDashboard": true,
    "manualReminders": true,
    "reminders": true,
    "exports": true,
    "pdfImport": true,
    "priorityEmailSupport": true,
    "paymentLinks": false,
    "multiCompany": false,
    "aiWebRequestsPerMonth": 50,
    "lot17Migrated": true
  }'::jsonb,
  updated_at = now()
WHERE key = 'solo';

UPDATE public.plans
SET
  invoice_limit = NULL,
  client_limit = NULL,
  features = '{
    "fiscalDashboard": true,
    "manualReminders": true,
    "reminders": true,
    "exports": true,
    "pdfImport": true,
    "priorityEmailSupport": true,
    "paymentLinks": true,
    "multiCompany": true,
    "aiWebRequestsPerMonth": null,
    "whatsAppAssistant": true,
    "lot17Migrated": true
  }'::jsonb,
  updated_at = now()
WHERE key = 'pro';

-- 2. Repli de sécurité plan_quota_for : Starter illimité en factures et clients
CREATE OR REPLACE FUNCTION public.plan_quota_for(p_company uuid)
RETURNS TABLE (invoice_limit integer, client_limit integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_plan text;
BEGIN
  SELECT p.plan::text INTO v_plan
  FROM public.companies c
  JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_company;

  IF v_plan IS NULL THEN
    v_plan := 'starter';
  END IF;

  RETURN QUERY
  SELECT pl.invoice_limit, pl.client_limit
  FROM public.plans pl
  WHERE pl.key = v_plan AND pl.is_active
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::integer, NULL::integer;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.plan_quota_for(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_quota_for(uuid) TO authenticated, service_role;

-- 3. Compteur mensuel des demandes à l'assistant IA web (10 Starter / 50 Solo / NULL illimité Pro)
CREATE TABLE IF NOT EXISTS public.ai_monthly_usage (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  month_key text NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, month_key)
);

ALTER TABLE public.ai_monthly_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company owner can view own ai usage" ON public.ai_monthly_usage;
CREATE POLICY "company owner can view own ai usage"
  ON public.ai_monthly_usage
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.companies c
      WHERE c.id = ai_monthly_usage.company_id
        AND c.user_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION public.ai_web_limit_for_plan(p_plan text, p_is_admin boolean DEFAULT false)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN COALESCE(p_plan, 'starter') IN ('pro', 'unlimited', 'admin') THEN NULL::integer
    WHEN COALESCE(p_is_admin, false) AND COALESCE(p_plan, 'starter') NOT IN ('starter', 'solo') THEN NULL::integer
    WHEN COALESCE(p_plan, 'starter') = 'solo' THEN 50
    ELSE 10
  END;
$$;

CREATE OR REPLACE FUNCTION public.get_ai_web_usage(p_company_id uuid)
RETURNS TABLE (
  used integer,
  monthly_limit integer,
  remaining integer,
  month_key text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id uuid;
  v_plan text;
  v_is_admin boolean;
  v_limit integer;
  v_used integer := 0;
  v_month text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
  v_caller_role text := COALESCE(
    auth.role(),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  );
BEGIN
  SELECT c.user_id, COALESCE(p.plan::text, 'starter'), COALESCE(p.is_admin, false)
  INTO v_owner_id, v_plan, v_is_admin
  FROM public.companies c
  JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'company_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_caller_role <> 'service_role' AND v_owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  v_limit := public.ai_web_limit_for_plan(v_plan, v_is_admin);

  SELECT COALESCE(u.request_count, 0) INTO v_used
  FROM public.ai_monthly_usage u
  WHERE u.company_id = p_company_id AND u.month_key = v_month;

  v_used := COALESCE(v_used, 0);

  RETURN QUERY
  SELECT
    v_used,
    v_limit,
    CASE WHEN v_limit IS NULL THEN NULL::integer ELSE GREATEST(v_limit - v_used, 0) END,
    v_month;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_ai_web_request(p_company_id uuid)
RETURNS TABLE (
  allowed boolean,
  used integer,
  monthly_limit integer,
  remaining integer,
  month_key text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id uuid;
  v_plan text;
  v_is_admin boolean;
  v_limit integer;
  v_new_count integer;
  v_month text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
  v_caller_role text := COALESCE(
    auth.role(),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    ''
  );
BEGIN
  SELECT c.user_id, COALESCE(p.plan::text, 'starter'), COALESCE(p.is_admin, false)
  INTO v_owner_id, v_plan, v_is_admin
  FROM public.companies c
  JOIN public.profiles p ON p.id = c.user_id
  WHERE c.id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'company_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_caller_role <> 'service_role' AND v_owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  v_limit := public.ai_web_limit_for_plan(v_plan, v_is_admin);

  -- Assure l'existence de la ligne du mois puis incrémente sous verrou
  INSERT INTO public.ai_monthly_usage (company_id, month_key, request_count, updated_at)
  VALUES (p_company_id, v_month, 0, now())
  ON CONFLICT (company_id, month_key) DO NOTHING;

  SELECT u.request_count INTO v_new_count
  FROM public.ai_monthly_usage u
  WHERE u.company_id = p_company_id AND u.month_key = v_month
  FOR UPDATE;

  IF v_limit IS NOT NULL AND v_new_count >= v_limit THEN
    RETURN QUERY
    SELECT false, v_new_count, v_limit, 0, v_month;
    RETURN;
  END IF;

  UPDATE public.ai_monthly_usage
  SET request_count = request_count + 1, updated_at = now()
  WHERE company_id = p_company_id AND month_key = v_month
  RETURNING request_count INTO v_new_count;

  RETURN QUERY
  SELECT
    true,
    v_new_count,
    v_limit,
    CASE WHEN v_limit IS NULL THEN NULL::integer ELSE GREATEST(v_limit - v_new_count, 0) END,
    v_month;
END;
$$;

REVOKE ALL ON FUNCTION public.ai_web_limit_for_plan(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_web_limit_for_plan(text, boolean) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_ai_web_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ai_web_usage(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.consume_ai_web_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_web_request(uuid) TO authenticated, service_role;

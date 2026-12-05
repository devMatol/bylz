-- Lot 19 : Centralisation des erreurs applicatives et back-office /admin/errors
-- Tables, masquage de secrets/IBAN, déduplication par fingerprint, purge 90j et vue unifiée admin

-- ============================================================================
-- 1. Fonctions de masquage de secrets et données sensibles (SQL)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mask_sensitive_text(p_input text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_out text;
BEGIN
  IF p_input IS NULL THEN
    RETURN NULL;
  END IF;

  v_out := p_input;

  -- En-têtes Authorization Bearer / Basic
  v_out := regexp_replace(v_out, 'Bearer[[:space:]]+[A-Za-z0-9._~+/=-]+', 'Bearer [MASKED]', 'gi');
  v_out := regexp_replace(v_out, 'Basic[[:space:]]+[A-Za-z0-9+/=]+', 'Basic [MASKED]', 'gi');

  -- Jetons JWT (header.payload.signature)
  v_out := regexp_replace(v_out, 'eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*', '[JWT_MASKED]', 'g');

  -- Clés API connues (Stripe, Resend, Google/Gemini, Supabase)
  v_out := regexp_replace(v_out, '\y(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\y', '[KEY_MASKED]', 'g');
  v_out := regexp_replace(v_out, '\ywhsec_[A-Za-z0-9]{10,}\y', '[KEY_MASKED]', 'g');
  v_out := regexp_replace(v_out, '\yre_[A-Za-z0-9_]{10,}\y', '[KEY_MASKED]', 'g');
  v_out := regexp_replace(v_out, '\yAIza[A-Za-z0-9_-]{20,}\y', '[KEY_MASKED]', 'g');
  v_out := regexp_replace(v_out, '\ysb_secret_[A-Za-z0-9_-]{10,}\y', '[KEY_MASKED]', 'g');
  v_out := regexp_replace(v_out, '\ysbp_[A-Za-z0-9]{10,}\y', '[KEY_MASKED]', 'g');

  -- Paires clé/valeur sensibles (token, password, secret, authorization, x-cron-secret, iban)
  v_out := regexp_replace(
    v_out,
    '("?(?:password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|authorization|x-cron-secret|cron_secret|client_secret|service_role_key|private_key)"?[[:space:]]*[:=][[:space:]]*)"[^"]*"',
    '\1"[MASKED]"',
    'gi'
  );
  v_out := regexp_replace(
    v_out,
    '\y(password|passwd|pwd|secret|token|access_token|refresh_token|api_key|apikey|x-cron-secret|cron_secret|client_secret|service_role_key)=([^[:space:]&;,]+)',
    '\1=[MASKED]',
    'gi'
  );

  -- IBAN européens (FR, BE, DE, ES, etc., avec ou sans espaces)
  v_out := regexp_replace(
    v_out,
    '\y[A-Z]{2}[0-9]{2}(?:[[:space:]]?[A-Z0-9]{4}){2,7}(?:[[:space:]]?[A-Z0-9]{1,4})?\y',
    '[IBAN_MASKED]',
    'g'
  );

  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.mask_sensitive_jsonb(p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_type text;
  v_key text;
  v_val jsonb;
  v_obj jsonb := '{}'::jsonb;
  v_arr jsonb := '[]'::jsonb;
  v_elem jsonb;
BEGIN
  IF p_input IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  v_type := jsonb_typeof(p_input);

  IF v_type = 'object' THEN
    FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_input) LOOP
      IF lower(v_key) ~ '(password|passwd|pwd|secret|token|api_key|apikey|authorization|auth_header|cookie|set-cookie|cron_secret|x-cron-secret|client_secret|service_role|private_key|iban)' THEN
        v_obj := v_obj || jsonb_build_object(v_key, '[MASKED]'::text);
      ELSE
        v_obj := v_obj || jsonb_build_object(v_key, public.mask_sensitive_jsonb(v_val));
      END IF;
    END LOOP;
    RETURN v_obj;
  ELSIF v_type = 'array' THEN
    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_input) LOOP
      v_arr := v_arr || jsonb_build_array(public.mask_sensitive_jsonb(v_elem));
    END LOOP;
    RETURN v_arr;
  ELSIF v_type = 'string' THEN
    RETURN to_jsonb(public.mask_sensitive_text(p_input #>> '{}'));
  ELSE
    RETURN p_input;
  END IF;
END;
$$;

-- ============================================================================
-- 2. Table public.app_errors & RLS strict
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_errors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('info', 'warning', 'error', 'critical')),
  message text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  user_id uuid,
  function_name text,
  route text,
  fingerprint text NOT NULL UNIQUE,
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences >= 1),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'acknowledged', 'resolved')),
  resolved_by uuid,
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_app_errors_status_severity_last_seen
  ON public.app_errors (status, severity, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_errors_source_last_seen
  ON public.app_errors (source, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_errors_company_id
  ON public.app_errors (company_id)
  WHERE company_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_errors_last_seen
  ON public.app_errors (last_seen_at DESC);

ALTER TABLE public.app_errors ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_errors FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON TABLE public.app_errors TO authenticated;
GRANT ALL ON TABLE public.app_errors TO service_role;

DROP POLICY IF EXISTS "Admins can view app_errors" ON public.app_errors;
CREATE POLICY "Admins can view app_errors"
  ON public.app_errors
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS "Admins can update app_errors" ON public.app_errors;
CREATE POLICY "Admins can update app_errors"
  ON public.app_errors
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ============================================================================
-- 3. Insertion / déduplication sécurisée (service_role uniquement)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_app_error(
  p_source text,
  p_severity text,
  p_message text,
  p_details jsonb DEFAULT '{}'::jsonb,
  p_company_id uuid DEFAULT NULL,
  p_user_id uuid DEFAULT NULL,
  p_function_name text DEFAULT NULL,
  p_route text DEFAULT NULL,
  p_fingerprint text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_severity text;
  v_source text;
  v_message text;
  v_details jsonb;
  v_fingerprint text;
  v_id uuid;
BEGIN
  v_source := COALESCE(NULLIF(trim(p_source), ''), 'unknown');
  v_severity := CASE
    WHEN lower(COALESCE(p_severity, '')) IN ('info', 'warning', 'error', 'critical')
      THEN lower(p_severity)
    ELSE 'error'
  END;

  v_message := left(COALESCE(public.mask_sensitive_text(p_message), 'Erreur sans message'), 2000);
  v_details := public.mask_sensitive_jsonb(COALESCE(p_details, '{}'::jsonb));

  v_fingerprint := NULLIF(trim(COALESCE(p_fingerprint, '')), '');
  IF v_fingerprint IS NULL THEN
    v_fingerprint := encode(
      sha256(
        convert_to(
          v_source || '|' || COALESCE(p_function_name, '') || '|' || COALESCE(p_route, '') || '|' || left(v_message, 300),
          'UTF8'
        )
      ),
      'hex'
    );
  END IF;

  INSERT INTO public.app_errors (
    source,
    severity,
    message,
    details,
    company_id,
    user_id,
    function_name,
    route,
    fingerprint
  )
  VALUES (
    v_source,
    v_severity,
    v_message,
    v_details,
    p_company_id,
    p_user_id,
    NULLIF(trim(COALESCE(p_function_name, '')), ''),
    NULLIF(trim(COALESCE(p_route, '')), ''),
    v_fingerprint
  )
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrences = public.app_errors.occurrences + 1,
    last_seen_at = now(),
    severity = CASE
      WHEN public.app_errors.severity = 'critical' OR EXCLUDED.severity = 'critical' THEN 'critical'
      WHEN public.app_errors.severity = 'error' OR EXCLUDED.severity = 'error' THEN 'error'
      WHEN public.app_errors.severity = 'warning' OR EXCLUDED.severity = 'warning' THEN 'warning'
      ELSE 'info'
    END,
    message = EXCLUDED.message,
    details = EXCLUDED.details,
    company_id = COALESCE(EXCLUDED.company_id, public.app_errors.company_id),
    user_id = COALESCE(EXCLUDED.user_id, public.app_errors.user_id),
    function_name = COALESCE(EXCLUDED.function_name, public.app_errors.function_name),
    route = COALESCE(EXCLUDED.route, public.app_errors.route),
    status = CASE
      WHEN public.app_errors.status = 'resolved' THEN 'new'
      ELSE public.app_errors.status
    END,
    resolved_by = CASE
      WHEN public.app_errors.status = 'resolved' THEN NULL
      ELSE public.app_errors.resolved_by
    END,
    resolved_at = CASE
      WHEN public.app_errors.status = 'resolved' THEN NULL
      ELSE public.app_errors.resolved_at
    END
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_app_error(text, text, text, jsonb, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_app_error(text, text, text, jsonb, uuid, uuid, text, text, text) TO service_role;

-- ============================================================================
-- 4. Purge automatique (rétention 90 jours) & planification pg_cron
-- ============================================================================

CREATE OR REPLACE FUNCTION public.purge_old_app_errors(p_retention_days integer DEFAULT 90)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer := 0;
  v_days integer := GREATEST(1, COALESCE(p_retention_days, 90));
BEGIN
  DELETE FROM public.app_errors
  WHERE last_seen_at < now() - make_interval(days => v_days);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_old_app_errors(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_app_errors(integer) TO service_role;

DO $$
DECLARE
  v_existing_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    SELECT jobid INTO v_existing_job_id
    FROM cron.job
    WHERE jobname = 'purge-old-app-errors'
    LIMIT 1;

    IF v_existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_existing_job_id);
    END IF;

    PERFORM cron.schedule(
      'purge-old-app-errors',
      '15 3 * * *',
      'SELECT public.purge_old_app_errors(90);'
    );
  END IF;
EXCEPTION
  WHEN undefined_table OR insufficient_privilege OR undefined_function THEN
    NULL;
END;
$$;

-- ============================================================================
-- 5. Vue & fonctions admin agrégées (toutes sources d'erreurs + masquage)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_errors_feed()
RETURNS TABLE (
  id text,
  source text,
  severity text,
  message text,
  details jsonb,
  company_id uuid,
  company_name text,
  user_id uuid,
  function_name text,
  route text,
  fingerprint text,
  occurrences integer,
  created_at timestamptz,
  last_seen_at timestamptz,
  status text,
  resolved_by uuid,
  resolved_at timestamptz,
  invoice_id uuid,
  invoice_number text,
  batch_id uuid,
  is_legacy boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs' USING ERRCODE = '42501';
  END IF;

  -- 1) Erreurs centralisées (Edge Functions, navigateur, etc.)
  RETURN QUERY
  SELECT
    'app:' || ae.id::text,
    ae.source,
    ae.severity,
    public.mask_sensitive_text(ae.message),
    public.mask_sensitive_jsonb(ae.details),
    ae.company_id,
    COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
    COALESCE(ae.user_id, c.user_id),
    ae.function_name,
    ae.route,
    ae.fingerprint,
    ae.occurrences,
    ae.created_at,
    ae.last_seen_at,
    ae.status,
    ae.resolved_by,
    ae.resolved_at,
    CASE
      WHEN COALESCE(ae.details->>'invoice_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (ae.details->>'invoice_id')::uuid
      ELSE NULL::uuid
    END,
    NULLIF(ae.details->>'invoice_number', ''),
    CASE
      WHEN COALESCE(ae.details->>'batch_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (ae.details->>'batch_id')::uuid
      ELSE NULL::uuid
    END,
    false
  FROM public.app_errors ae
  LEFT JOIN public.companies c ON c.id = ae.company_id
  WHERE ae.source <> 'triage_override';

  -- 2) Batchs FactPulse réception en échec ou avec erreurs
  IF to_regclass('public.pa_inbound_runs') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'pa_inbound:' || r.id::text,
      'factpulse_inbound'::text,
      CASE WHEN r.status = 'error' THEN 'error'::text ELSE 'warning'::text END,
      public.mask_sensitive_text(
        COALESCE(
          NULLIF(r.errors -> 0 ->> 'error', ''),
          NULLIF(r.errors -> 0 ->> 'message', ''),
          'Batch FactPulse réception en statut ' || COALESCE(r.status, 'inconnu')
        )
      ),
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'batch_id', r.id,
          'triggered_by', r.triggered_by,
          'companies_processed', r.companies_processed,
          'invoices_fetched', r.invoices_fetched,
          'invoices_created', r.invoices_created,
          'invoices_skipped_duplicate', r.invoices_skipped_duplicate,
          'errors', r.errors
        )
      ),
      CASE
        WHEN COALESCE(r.errors -> 0 ->> 'company_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN (r.errors -> 0 ->> 'company_id')::uuid
        ELSE NULL::uuid
      END,
      COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
      c.user_id,
      'fetch-inbound-invoices'::text,
      NULL::text,
      'legacy:pa_inbound_runs:' || r.id::text,
      GREATEST(1, CASE WHEN jsonb_typeof(r.errors) = 'array' THEN jsonb_array_length(r.errors) ELSE 1 END),
      r.started_at,
      COALESCE(r.finished_at, r.started_at),
      COALESCE(ov.status, 'new'::text),
      ov.resolved_by,
      ov.resolved_at,
      NULL::uuid,
      NULL::text,
      r.id,
      true
    FROM public.pa_inbound_runs r
    LEFT JOIN public.companies c ON c.id = (
      CASE
        WHEN COALESCE(r.errors -> 0 ->> 'company_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN (r.errors -> 0 ->> 'company_id')::uuid
        ELSE NULL::uuid
      END
    )
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:pa_inbound_runs:' || r.id::text
     AND ov.source = 'triage_override'
    WHERE r.status <> 'success'
       OR (r.errors IS NOT NULL AND jsonb_typeof(r.errors) = 'array' AND jsonb_array_length(r.errors) > 0);
  END IF;

  -- 3) Erreurs de soumission PA (FactPulse émission)
  IF to_regclass('public.pa_submission_errors') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'pa_sub:' || pse.id::text,
      'factpulse_submission'::text,
      CASE WHEN pse.retried_at IS NULL THEN 'error'::text ELSE 'warning'::text END,
      public.mask_sensitive_text(pse.error),
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'error_code', pse.error_code,
          'invoice_id', pse.invoice_id,
          'invoice_number', inv.number,
          'retried_at', pse.retried_at
        )
      ),
      inv.company_id,
      COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
      c.user_id,
      'submit-to-pa'::text,
      CASE WHEN inv.id IS NOT NULL THEN '/invoices/' || inv.id::text ELSE NULL::text END,
      'legacy:pa_submission_errors:' || pse.id::text,
      1,
      pse.created_at,
      COALESCE(pse.retried_at, pse.created_at),
      COALESCE(ov.status, CASE WHEN pse.retried_at IS NOT NULL THEN 'resolved'::text ELSE 'new'::text END),
      ov.resolved_by,
      COALESCE(ov.resolved_at, pse.retried_at),
      pse.invoice_id,
      inv.number,
      NULL::uuid,
      true
    FROM public.pa_submission_errors pse
    LEFT JOIN public.invoices inv ON inv.id = pse.invoice_id
    LEFT JOIN public.companies c ON c.id = inv.company_id
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:pa_submission_errors:' || pse.id::text
     AND ov.source = 'triage_override';
  END IF;

  -- 4) Webhooks PA FactPulse en rejet / litige / échec
  IF to_regclass('public.pa_webhook_events') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'pa_wh:' || pwe.id::text,
      'factpulse_webhook'::text,
      'error'::text,
      public.mask_sensitive_text(
        'Webhook PA ' || COALESCE(pwe.event_type, 'inconnu') ||
        COALESCE(' : ' || NULLIF(pwe.payload->>'reason', ''), '')
      ),
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'event_id', pwe.event_id,
          'event_type', pwe.event_type,
          'invoice_id', pwe.invoice_id,
          'payload', pwe.payload
        )
      ),
      inv.company_id,
      COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
      c.user_id,
      'factpulse-webhook'::text,
      CASE WHEN inv.id IS NOT NULL THEN '/invoices/' || inv.id::text ELSE NULL::text END,
      'legacy:pa_webhook_events:' || pwe.id::text,
      1,
      pwe.received_at,
      pwe.received_at,
      COALESCE(ov.status, 'new'::text),
      ov.resolved_by,
      ov.resolved_at,
      pwe.invoice_id,
      inv.number,
      NULL::uuid,
      true
    FROM public.pa_webhook_events pwe
    LEFT JOIN public.invoices inv ON inv.id = pwe.invoice_id
    LEFT JOIN public.companies c ON c.id = inv.company_id
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:pa_webhook_events:' || pwe.id::text
     AND ov.source = 'triage_override'
    WHERE lower(COALESCE(pwe.event_type, '') || ' ' || COALESCE(pwe.payload::text, '')) ~ '(reject|error|fail|litig|suspend)';
  END IF;

  -- 5) E-mails en échec (email_logs)
  IF to_regclass('public.email_logs') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'email:' || el.id::text,
      'email'::text,
      'error'::text,
      public.mask_sensitive_text(
        COALESCE(NULLIF(el.error_message, ''), 'Échec envoi e-mail (' || COALESCE(el.email_type, 'inconnu') || ') statut ' || COALESCE(el.status, 'inconnu'))
      ),
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'email_type', el.email_type,
          'status', el.status,
          'subject', el.subject,
          'resend_id', el.resend_id,
          'metadata', el.metadata
        )
      ),
      CASE
        WHEN COALESCE(el.metadata->>'company_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN (el.metadata->>'company_id')::uuid
        ELSE NULL::uuid
      END,
      COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
      COALESCE(
        CASE
          WHEN COALESCE(el.metadata->>'user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN (el.metadata->>'user_id')::uuid
          ELSE NULL::uuid
        END,
        c.user_id
      ),
      'send-email'::text,
      NULL::text,
      'legacy:email_logs:' || el.id::text,
      1,
      el.created_at,
      el.created_at,
      COALESCE(ov.status, 'new'::text),
      ov.resolved_by,
      ov.resolved_at,
      NULL::uuid,
      NULL::text,
      NULL::uuid,
      true
    FROM public.email_logs el
    LEFT JOIN public.companies c ON c.id = (
      CASE
        WHEN COALESCE(el.metadata->>'company_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN (el.metadata->>'company_id')::uuid
        ELSE NULL::uuid
      END
    )
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:email_logs:' || el.id::text
     AND ov.source = 'triage_override'
    WHERE el.status <> 'sent' OR el.error_message IS NOT NULL;
  END IF;

  -- 6) Relances en échec ou ignorées faute d'e-mail client (invoice_reminders)
  IF to_regclass('public.invoice_reminders') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'reminder:' || ir.id::text,
      'reminder'::text,
      'warning'::text,
      CASE
        WHEN ir.source = 'skipped_no_email'
          THEN 'Relance ignorée : adresse e-mail client manquante (facture ' || COALESCE(inv.number, ir.invoice_id::text) || ')'
        ELSE 'Relance en échec (' || COALESCE(ir.source, 'inconnu') || ')'
      END,
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'invoice_id', ir.invoice_id,
          'invoice_number', inv.number,
          'source', ir.source,
          'days_late', ir.days_late,
          'tone', ir.tone,
          'rule_id', ir.rule_id
        )
      ),
      inv.company_id,
      COALESCE(NULLIF(c.commercial_name, ''), c.legal_name),
      c.user_id,
      'process-scheduled-reminders'::text,
      CASE WHEN inv.id IS NOT NULL THEN '/invoices/' || inv.id::text ELSE '/reminders'::text END,
      'legacy:invoice_reminders:' || ir.id::text,
      1,
      ir.sent_at,
      ir.sent_at,
      COALESCE(ov.status, 'new'::text),
      ov.resolved_by,
      ov.resolved_at,
      ir.invoice_id,
      inv.number,
      NULL::uuid,
      true
    FROM public.invoice_reminders ir
    LEFT JOIN public.invoices inv ON inv.id = ir.invoice_id
    LEFT JOIN public.companies c ON c.id = inv.company_id
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:invoice_reminders:' || ir.id::text
     AND ov.source = 'triage_override'
    WHERE ir.source = 'skipped_no_email'
       OR lower(COALESCE(ir.source, '')) ~ '(fail|error)';
  END IF;

  -- 7) Événements Stripe en échec ou litige
  IF to_regclass('public.stripe_webhook_events') IS NOT NULL THEN
    RETURN QUERY
    SELECT
      'stripe:' || swe.id::text,
      'stripe'::text,
      'error'::text,
      public.mask_sensitive_text(
        'Événement Stripe ' || COALESCE(swe.type, 'inconnu') ||
        COALESCE(' : ' || NULLIF(swe.payload -> 'data' -> 'object' -> 'last_payment_error' ->> 'message', ''), '')
      ),
      public.mask_sensitive_jsonb(
        jsonb_build_object(
          'event_id', swe.event_id,
          'type', swe.type,
          'customer', swe.payload -> 'data' -> 'object' ->> 'customer'
        )
      ),
      NULL::uuid,
      NULL::text,
      NULL::uuid,
      'stripe-webhook'::text,
      NULL::text,
      'legacy:stripe_webhook_events:' || swe.id::text,
      1,
      swe.processed_at,
      swe.processed_at,
      COALESCE(ov.status, 'new'::text),
      ov.resolved_by,
      ov.resolved_at,
      NULL::uuid,
      NULL::text,
      NULL::uuid,
      true
    FROM public.stripe_webhook_events swe
    LEFT JOIN public.app_errors ov
      ON ov.fingerprint = 'legacy:stripe_webhook_events:' || swe.id::text
     AND ov.source = 'triage_override'
    WHERE lower(COALESCE(swe.type, '')) ~ '(fail|error|dispute|past_due)';
  END IF;

  -- 8) Échecs pg_cron (si schéma cron disponible)
  IF to_regclass('cron.job_run_details') IS NOT NULL THEN
    BEGIN
      RETURN QUERY EXECUTE $cron$
        SELECT
          'cron:' || jrd.runid::text,
          'cron'::text,
          'error'::text,
          public.mask_sensitive_text(
            'Job pg_cron ' || COALESCE(j.jobname, jrd.jobid::text) || ' : ' || COALESCE(NULLIF(jrd.return_message, ''), COALESCE(jrd.status, 'failed'))
          ),
          public.mask_sensitive_jsonb(
            jsonb_build_object(
              'runid', jrd.runid,
              'jobid', jrd.jobid,
              'jobname', j.jobname,
              'status', jrd.status,
              'return_message', jrd.return_message
            )
          ),
          NULL::uuid,
          NULL::text,
          NULL::uuid,
          COALESCE(j.jobname, 'pg_cron'),
          NULL::text,
          'legacy:cron_job_run:' || jrd.runid::text,
          1,
          jrd.start_time,
          COALESCE(jrd.end_time, jrd.start_time),
          COALESCE(ov.status, 'new'::text),
          ov.resolved_by,
          ov.resolved_at,
          NULL::uuid,
          NULL::text,
          NULL::uuid,
          true
        FROM cron.job_run_details jrd
        LEFT JOIN cron.job j ON j.jobid = jrd.jobid
        LEFT JOIN public.app_errors ov
          ON ov.fingerprint = 'legacy:cron_job_run:' || jrd.runid::text
         AND ov.source = 'triage_override'
        WHERE lower(COALESCE(jrd.status, '')) <> 'succeeded'
      $cron$;
    EXCEPTION
      WHEN undefined_table OR insufficient_privilege THEN
        NULL;
    END;
  END IF;

  -- 9) Réponses HTTP pg_net en erreur / timeout / non-2xx (si schéma net disponible)
  IF to_regclass('net._http_response') IS NOT NULL THEN
    BEGIN
      RETURN QUERY EXECUTE $net$
        SELECT
          'http:' || r.id::text,
          'http_response'::text,
          CASE WHEN r.status_code IS NULL OR r.status_code >= 500 OR COALESCE(r.timed_out, false) THEN 'error'::text ELSE 'warning'::text END,
          public.mask_sensitive_text(
            COALESCE(
              NULLIF(r.error_msg, ''),
              'Réponse HTTP pg_net statut ' || COALESCE(r.status_code::text, 'NULL')
            )
          ),
          public.mask_sensitive_jsonb(
            jsonb_build_object(
              'http_response_id', r.id,
              'status_code', r.status_code,
              'timed_out', r.timed_out,
              'error_msg', r.error_msg
            )
          ),
          NULL::uuid,
          NULL::text,
          NULL::uuid,
          'pg_net'::text,
          NULL::text,
          'legacy:net_http_response:' || r.id::text,
          1,
          r.created,
          r.created,
          COALESCE(ov.status, 'new'::text),
          ov.resolved_by,
          ov.resolved_at,
          NULL::uuid,
          NULL::text,
          NULL::uuid,
          true
        FROM net._http_response r
        LEFT JOIN public.app_errors ov
          ON ov.fingerprint = 'legacy:net_http_response:' || r.id::text
         AND ov.source = 'triage_override'
        WHERE r.status_code IS NULL
           OR r.status_code < 200
           OR r.status_code >= 300
           OR r.error_msg IS NOT NULL
      $net$;
    EXCEPTION
      WHEN undefined_table OR insufficient_privilege THEN
        NULL;
    END;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_errors_feed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_errors_feed() TO authenticated, service_role;

CREATE OR REPLACE VIEW public.admin_errors_view AS
SELECT * FROM public.get_admin_errors_feed();

REVOKE ALL ON public.admin_errors_view FROM PUBLIC, anon;
GRANT SELECT ON public.admin_errors_view TO authenticated;

-- ============================================================================
-- 6. Résumé 24h & mise à jour de statut (triage admin)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_admin_errors_summary_24h()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unresolved integer := 0;
  v_total_24h integer := 0;
  v_critical_24h integer := 0;
  v_by_source jsonb := '{}'::jsonb;
  v_latest_batch jsonb := NULL;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs' USING ERRCODE = '42501';
  END IF;

  WITH feed AS (
    SELECT source, severity, status, last_seen_at
    FROM public.get_admin_errors_feed()
  ),
  src_counts AS (
    SELECT source, count(*)::integer AS cnt
    FROM feed
    WHERE last_seen_at >= now() - interval '24 hours'
    GROUP BY source
  )
  SELECT
    COALESCE((SELECT count(*)::integer FROM feed WHERE status = 'new'), 0),
    COALESCE((SELECT count(*)::integer FROM feed WHERE last_seen_at >= now() - interval '24 hours'), 0),
    COALESCE((SELECT count(*)::integer FROM feed WHERE last_seen_at >= now() - interval '24 hours' AND severity = 'critical'), 0),
    COALESCE((SELECT jsonb_object_agg(source, cnt) FROM src_counts), '{}'::jsonb)
  INTO v_unresolved, v_total_24h, v_critical_24h, v_by_source;

  IF to_regclass('public.pa_inbound_runs') IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', r.id,
      'started_at', r.started_at,
      'finished_at', r.finished_at,
      'status', r.status,
      'triggered_by', r.triggered_by,
      'companies_processed', r.companies_processed,
      'invoices_fetched', r.invoices_fetched,
      'invoices_created', r.invoices_created,
      'invoices_skipped_duplicate', r.invoices_skipped_duplicate,
      'errors_count', CASE WHEN jsonb_typeof(r.errors) = 'array' THEN jsonb_array_length(r.errors) ELSE 0 END,
      'errors', public.mask_sensitive_jsonb(COALESCE(r.errors, '[]'::jsonb))
    )
    INTO v_latest_batch
    FROM public.pa_inbound_runs r
    ORDER BY r.started_at DESC
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'unresolved_count', v_unresolved,
    'total_24h', v_total_24h,
    'critical_24h', v_critical_24h,
    'by_source_24h', v_by_source,
    'latest_inbound_batch', v_latest_batch
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_errors_summary_24h() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_errors_summary_24h() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_admin_error_status(
  p_fingerprint text,
  p_status text,
  p_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_fp text := NULLIF(trim(COALESCE(p_fingerprint, '')), '');
  v_status text := lower(COALESCE(p_status, ''));
  v_resolved_at timestamptz;
  v_updated integer := 0;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs' USING ERRCODE = '42501';
  END IF;

  IF v_fp IS NULL THEN
    RAISE EXCEPTION 'Empreinte (fingerprint) requise' USING ERRCODE = '22023';
  END IF;

  IF v_status NOT IN ('new', 'acknowledged', 'resolved') THEN
    RAISE EXCEPTION 'Statut invalide : %', p_status USING ERRCODE = '22023';
  END IF;

  v_resolved_at := CASE WHEN v_status = 'new' THEN NULL ELSE now() END;

  UPDATE public.app_errors
  SET
    status = v_status,
    resolved_by = CASE WHEN v_status = 'new' THEN NULL ELSE v_admin_id END,
    resolved_at = v_resolved_at
  WHERE fingerprint = v_fp;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 0 THEN
    INSERT INTO public.app_errors (
      source,
      severity,
      message,
      details,
      fingerprint,
      status,
      resolved_by,
      resolved_at
    )
    VALUES (
      'triage_override',
      'info',
      left(COALESCE(public.mask_sensitive_text(p_message), 'Suivi admin sur événement agrégé'), 500),
      '{}'::jsonb,
      v_fp,
      v_status,
      CASE WHEN v_status = 'new' THEN NULL ELSE v_admin_id END,
      v_resolved_at
    )
    ON CONFLICT (fingerprint) DO UPDATE SET
      status = EXCLUDED.status,
      resolved_by = EXCLUDED.resolved_by,
      resolved_at = EXCLUDED.resolved_at;
  END IF;

  RETURN jsonb_build_object(
    'fingerprint', v_fp,
    'status', v_status,
    'resolved_by', CASE WHEN v_status = 'new' THEN NULL ELSE v_admin_id END,
    'resolved_at', v_resolved_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_admin_error_status(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_error_status(text, text, text) TO authenticated;

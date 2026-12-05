import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  maskSensitiveText,
  maskSensitiveJson,
  stripPiiFromClientPayload,
  computeErrorFingerprint,
} from "../supabase/functions/_shared/error-masking.ts";
import {
  handleLogClientErrorRequest,
  resetClientErrorRateLimitForTests,
} from "../supabase/functions/_shared/client-error-handler.ts";
import { logEdgeFunctionError } from "../supabase/functions/_shared/log-error.ts";
import {
  buildSafeClientErrorPayload,
  canSendBrowserError,
  resetBrowserErrorReportingForTests,
} from "../src/lib/errorReporting.ts";
import {
  buildAdminErrorsCsv,
  filterAdminErrors,
  type AdminErrorEntry,
} from "../src/lib/adminErrors.ts";

test("maskSensitiveText masks tokens, API keys, passwords and IBANs", () => {
  const raw =
    "Auth Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.abc123def stripe=sk_live_51AbCdEfGhIjKlMnOpQr resend=re_test_key_1234567890 password=\"MonMotDePasse!\" iban FR76 3000 6000 0112 3456 7890 189";
  const masked = maskSensitiveText(raw);

  assert.equal(masked.includes("eyJhbGciOi"), false);
  assert.equal(masked.includes("sk_live_51"), false);
  assert.equal(masked.includes("re_test_key_123"), false);
  assert.equal(masked.includes("MonMotDePasse"), false);
  assert.equal(masked.includes("FR76 3000"), false);
  assert.match(masked, /Bearer \[MASKED\]/);
  assert.match(masked, /\[KEY_MASKED\]/);
  assert.match(masked, /\[IBAN_MASKED\]/);
});

test("maskSensitiveJson redacts sensitive keys recursively", () => {
  const input = {
    nested: {
      x_cron_secret: "super-secret-value",
      authorization: "Bearer secret-jwt",
      iban: "FR7630006000011234567890189",
      safeField: "Facture F2026-001",
    },
    list: ["Bearer abc.def.ghi", "ok"],
  };

  const masked = maskSensitiveJson(input) as {
    nested: Record<string, string>;
    list: string[];
  };
  assert.equal(masked.nested.x_cron_secret, "[MASKED]");
  assert.equal(masked.nested.authorization, "[MASKED]");
  assert.equal(masked.nested.iban, "[MASKED]");
  assert.equal(masked.nested.safeField, "Facture F2026-001");
  assert.equal(masked.list[0], "Bearer [MASKED]");
});

test("stripPiiFromClientPayload & buildSafeClientErrorPayload drop PII and query tokens", () => {
  const cleaned = stripPiiFromClientPayload({
    message: "Erreur client jean.dupont@example.fr appel 06 12 34 56 78",
    inputs: { email: "jean@test.fr", iban: "FR7630006000011234567890189" },
  }) as Record<string, unknown>;

  assert.equal(JSON.stringify(cleaned).includes("jean.dupont@example.fr"), false);
  assert.equal(JSON.stringify(cleaned).includes("06 12 34 56 78"), false);
  assert.equal(cleaned.inputs, "[STRIPPED]");

  const payload = buildSafeClientErrorPayload({
    route: "/v/secret-token?token=eyJabc.def.ghi&email=a@b.fr",
    message: "Crash pour test@domaine.fr",
    kind: "window_error",
  });
  assert.equal(payload.route, "/v/secret-token");
  assert.equal(payload.message.includes("test@domaine.fr"), false);
});

test("handleLogClientErrorRequest enforces max payload size, rate limit and forwards masked payload", async () => {
  resetClientErrorRateLimitForTests();

  const forwardedCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    forwardedCalls.push({
      url: String(input),
      body: JSON.parse(String(init?.body || "{}")),
    });
    return new Response(JSON.stringify("00000000-0000-0000-0000-000000000001"), {
      status: 200,
    });
  };

  // 1) Payload > 8192 octets -> 413
  const bigBody = JSON.stringify({ message: "x".repeat(9000), route: "/invoices" });
  const bigRes = await handleLogClientErrorRequest(
    new Request("https://edge.local/log-client-error", {
      method: "POST",
      headers: { "x-forwarded-for": "1.2.3.4", "content-type": "application/json" },
      body: bigBody,
    }),
    { supabaseUrl: "https://sb.local", serviceKey: "svc", fetchImpl: fakeFetch, now: () => 1000 },
  );
  assert.equal(bigRes.status, 413);

  // 2) Requête valide -> 202 + PII/secrets masqués
  const okRes = await handleLogClientErrorRequest(
    new Request("https://edge.local/log-client-error", {
      method: "POST",
      headers: { "x-forwarded-for": "5.6.7.8", "content-type": "application/json" },
      body: JSON.stringify({
        message: "TypeError avec user@bylz.fr Bearer abcdef123456",
        route: "/settings?token=abc",
        kind: "window_error",
      }),
    }),
    { supabaseUrl: "https://sb.local", serviceKey: "svc", fetchImpl: fakeFetch, now: () => 10_000 },
  );
  assert.equal(okRes.status, 202);
  assert.equal(forwardedCalls.length, 1);
  assert.equal(forwardedCalls[0].body.p_source, "browser");
  assert.equal(forwardedCalls[0].body.p_route, "/settings");
  assert.equal(String(forwardedCalls[0].body.p_message).includes("user@bylz.fr"), false);
  assert.equal(String(forwardedCalls[0].body.p_message).includes("abcdef123456"), false);

  // 3) Rate limit (10 requêtes OK, 11e -> 429)
  const now = 20_000;
  for (let i = 0; i < 10; i++) {
    const r = await handleLogClientErrorRequest(
      new Request("https://edge.local/log-client-error", {
        method: "POST",
        headers: { "x-forwarded-for": "9.9.9.9" },
        body: JSON.stringify({ message: `Err ${i}`, route: "/dashboard" }),
      }),
      { supabaseUrl: "https://sb.local", serviceKey: "svc", fetchImpl: fakeFetch, now: () => now },
    );
    assert.equal(r.status, 202);
  }
  const blocked = await handleLogClientErrorRequest(
    new Request("https://edge.local/log-client-error", {
      method: "POST",
      headers: { "x-forwarded-for": "9.9.9.9" },
      body: JSON.stringify({ message: "Err 11", route: "/dashboard" }),
    }),
    { supabaseUrl: "https://sb.local", serviceKey: "svc", fetchImpl: fakeFetch, now: () => now },
  );
  assert.equal(blocked.status, 429);
  assert.ok(blocked.headers.get("Retry-After"));
});

test("canSendBrowserError deduplicates repeated fingerprint and rate limits burst", () => {
  resetBrowserErrorReportingForTests();
  const fp1 = computeErrorFingerprint({ source: "browser", route: "/a", message: "Boom" });
  assert.equal(canSendBrowserError(fp1, 1000), true);
  assert.equal(canSendBrowserError(fp1, 2000), false); // dédupliquée pendant 60s
  assert.equal(canSendBrowserError(fp1, 62_000), true);
});

test("logEdgeFunctionError calls record_app_error safely without leaking secrets", async () => {
  let capturedBody: Record<string, unknown> | null = null;
  const ok = await logEdgeFunctionError({
    functionName: "emit-invoice",
    err: new Error("Failed with Bearer secret_jwt_value and FR76 3000 6000 0112 3456 7890 189"),
    supabaseUrl: "https://sb.local",
    serviceKey: "service-role-key",
    fetchImpl: async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || "{}"));
      return new Response("{}", { status: 200 });
    },
  });

  assert.equal(ok, true);
  assert.ok(capturedBody);
  assert.equal(capturedBody.p_function_name, "emit-invoice");
  assert.equal(String(capturedBody.p_message).includes("secret_jwt_value"), false);
  assert.equal(String(capturedBody.p_message).includes("FR76 3000"), false);

  // Ne lève jamais d'exception même si le réseau échoue
  const failed = await logEdgeFunctionError({
    functionName: "emit-invoice",
    err: new Error("Network down"),
    supabaseUrl: "https://sb.local",
    serviceKey: "service-role-key",
    fetchImpl: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  assert.equal(failed, false);
});

test("filterAdminErrors and buildAdminErrorsCsv work and mask secrets", () => {
  const now = new Date("2026-12-04T10:00:00Z").getTime();
  const sample: AdminErrorEntry[] = [
    {
      id: "app:1",
      source: "edge_function",
      severity: "critical",
      message: "Échec Bearer verysecret123",
      details: {},
      company_id: "c1",
      company_name: "Studio Alpha",
      user_id: "u1",
      function_name: "submit-to-pa",
      route: "/submit-to-pa",
      fingerprint: "fp-1",
      occurrences: 3,
      created_at: "2026-12-04T09:00:00Z",
      last_seen_at: "2026-12-04T09:30:00Z",
      status: "new",
      resolved_by: null,
      resolved_at: null,
      invoice_id: null,
      invoice_number: "F2026-001",
      batch_id: null,
      is_legacy: false,
    },
    {
      id: "app:2",
      source: "browser",
      severity: "error",
      message: "Render crash",
      details: {},
      company_id: null,
      company_name: null,
      user_id: null,
      function_name: null,
      route: "/dashboard",
      fingerprint: "fp-2",
      occurrences: 1,
      created_at: "2026-10-01T09:00:00Z",
      last_seen_at: "2026-10-01T09:00:00Z",
      status: "resolved",
      resolved_by: "u1",
      resolved_at: "2026-10-02T09:00:00Z",
      invoice_id: null,
      invoice_number: null,
      batch_id: null,
      is_legacy: false,
    },
  ];

  const nonResolved = filterAdminErrors(
    sample,
    { source: "all", severity: "all", status: "non_resolved", period: "24h", companyId: "all", search: "studio" },
    now,
  );
  assert.equal(nonResolved.length, 1);
  assert.equal(nonResolved[0].fingerprint, "fp-1");

  const csv = buildAdminErrorsCsv(sample);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.equal(csv.includes("verysecret123"), false);
  assert.match(csv, /Bearer \[MASKED\]/);
  assert.match(csv, /Studio Alpha/);
});

test("Postgres migration lot 19: app_errors deduplication, RLS admin isolation, legacy aggregation, triage and 90d purge", async () => {
  const db = new PGlite();

  const adminId = "11111111-1111-1111-1111-111111111111";
  const userId = "22222222-2222-2222-2222-222222222222";
  const companyId = "33333333-3333-3333-3333-333333333333";
  const invoiceId = "44444444-4444-4444-4444-444444444444";

  await db.exec(`
    DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN null; END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY,
      is_admin boolean NOT NULL DEFAULT false
    );
    CREATE TABLE public.companies (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL,
      legal_name text NOT NULL,
      commercial_name text
    );
    CREATE TABLE public.invoices (
      id uuid PRIMARY KEY,
      company_id uuid NOT NULL,
      number text NOT NULL
    );
    CREATE TABLE public.pa_inbound_runs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      status text NOT NULL,
      companies_processed integer DEFAULT 0,
      invoices_fetched integer DEFAULT 0,
      invoices_created integer DEFAULT 0,
      invoices_skipped_duplicate integer DEFAULT 0,
      errors jsonb DEFAULT '[]'::jsonb,
      triggered_by text
    );
    CREATE TABLE public.pa_submission_errors (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_id uuid NOT NULL,
      error text NOT NULL,
      error_code text,
      retried_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.pa_webhook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id text NOT NULL,
      invoice_id uuid,
      event_type text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      received_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.email_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      recipient text,
      subject text,
      email_type text,
      status text NOT NULL,
      resend_id text,
      error_message text,
      metadata jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.invoice_reminders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_id uuid NOT NULL,
      sent_at timestamptz NOT NULL DEFAULT now(),
      days_late integer,
      source text,
      rule_id uuid,
      tone text,
      recipient_email text
    );
    CREATE TABLE public.stripe_webhook_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id text NOT NULL,
      type text NOT NULL,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      processed_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION public.is_platform_admin()
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public
    AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true
      );
    $$;
  `);

  const migrationPath = path.resolve(
    "supabase/migrations/20261204100000_lot19_app_errors_and_admin_view.sql",
  );
  const migrationSql = fs.readFileSync(migrationPath, "utf-8");
  await db.exec(migrationSql);

  await db.exec(`
    INSERT INTO public.profiles (id, is_admin) VALUES
      ('${adminId}', true),
      ('${userId}', false);
    INSERT INTO public.companies (id, user_id, legal_name, commercial_name) VALUES
      ('${companyId}', '${userId}', 'SAS EXEMPLE', 'Studio Exemple');
    INSERT INTO public.invoices (id, company_id, number) VALUES
      ('${invoiceId}', '${companyId}', 'F2026-042');
    INSERT INTO public.pa_submission_errors (invoice_id, error, error_code) VALUES
      ('${invoiceId}', 'Erreur PA Bearer jwt_secret_12345', '401');
    INSERT INTO public.pa_inbound_runs (status, companies_processed, errors, triggered_by) VALUES
      ('error', 1, '[{"company_id":"${companyId}","error":"Timeout Bearer fp_token_999"}]'::jsonb, 'cron');
    INSERT INTO public.email_logs (recipient, subject, email_type, status, error_message) VALUES
      ('c@d.fr', 'Test', 'invoice', 'failed', 'Resend re_live_1234567890 failed');
    INSERT INTO public.invoice_reminders (invoice_id, days_late, source) VALUES
      ('${invoiceId}', 5, 'skipped_no_email');
    INSERT INTO public.stripe_webhook_events (event_id, type, payload) VALUES
      ('evt_1', 'invoice.payment_failed', '{"data":{"object":{"customer":"cus_1","last_payment_error":{"message":"Card declined"}}}}'::jsonb);
  `);

  // 1) Enregistrement & déduplication via record_app_error (avec masquage secret + IBAN)
  await db.exec(`
    SELECT public.record_app_error(
      'edge_function',
      'error',
      'Crash with Bearer tok_abc123456 and FR76 3000 6000 0112 3456 7890 189',
      '{"authorization":"Bearer xyz","iban":"FR7630006000011234567890189","detail":"ok"}'::jsonb,
      '${companyId}',
      '${userId}',
      'emit-invoice',
      '/emit-invoice',
      'fp-dedup-test'
    );
    SELECT public.record_app_error(
      'edge_function',
      'critical',
      'Crash with Bearer tok_abc123456 and FR76 3000 6000 0112 3456 7890 189',
      '{"authorization":"Bearer xyz","detail":"second"}'::jsonb,
      '${companyId}',
      '${userId}',
      'emit-invoice',
      '/emit-invoice',
      'fp-dedup-test'
    );
  `);

  const dedupCheck = await db.query<{
    occurrences: number;
    severity: string;
    message: string;
    details: Record<string, unknown>;
  }>(`SELECT occurrences, severity, message, details FROM public.app_errors WHERE fingerprint = 'fp-dedup-test'`);

  assert.equal(dedupCheck.rows.length, 1);
  assert.equal(dedupCheck.rows[0].occurrences, 2);
  assert.equal(dedupCheck.rows[0].severity, "critical");
  assert.equal(dedupCheck.rows[0].message.includes("tok_abc123456"), false);
  assert.equal(dedupCheck.rows[0].message.includes("FR76 3000"), false);
  assert.equal(dedupCheck.rows[0].details.authorization, "[MASKED]");
  assert.equal(dedupCheck.rows[0].details.detail, "second");

  // 2) Sécurité RLS : un utilisateur non-admin ou anon ne peut RIEN lire ni appeler
  await assert.rejects(async () => {
    await db.exec(`
      BEGIN;
      SET LOCAL ROLE anon;
      SELECT * FROM public.app_errors;
      ROLLBACK;
    `);
  });
  await db.exec("ROLLBACK;").catch(() => {});

  await assert.rejects(async () => {
    await db.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${userId}', true);
      SELECT * FROM public.admin_errors_view;
      ROLLBACK;
    `);
  });
  await db.exec("ROLLBACK;").catch(() => {});

  // Non-admin cannot call update_admin_error_status
  await assert.rejects(async () => {
    await db.exec(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${userId}', true);
      SELECT public.update_admin_error_status('fp-dedup-test', 'resolved');
      ROLLBACK;
    `);
  });
  await db.exec("ROLLBACK;").catch(() => {});

  // 3) Accès admin : admin_errors_view agrège toutes les sources et masque les secrets
  await db.exec("BEGIN;");
  await db.exec(`SET LOCAL ROLE authenticated;`);
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${adminId}', true);`);

  const feedRes = await db.query<{
    source: string;
    message: string;
    company_name: string | null;
    fingerprint: string;
    status: string;
  }>(`SELECT source, message, company_name, fingerprint, status FROM public.admin_errors_view`);

  const sources = new Set(feedRes.rows.map((r) => r.source));
  assert.equal(sources.has("edge_function"), true);
  assert.equal(sources.has("factpulse_submission"), true);
  assert.equal(sources.has("factpulse_inbound"), true);
  assert.equal(sources.has("email"), true);
  assert.equal(sources.has("reminder"), true);
  assert.equal(sources.has("stripe"), true);

  for (const r of feedRes.rows) {
    assert.equal(r.message.includes("jwt_secret_12345"), false);
    assert.equal(r.message.includes("fp_token_999"), false);
    assert.equal(r.message.includes("re_live_1234567890"), false);
  }

  // Triage admin sur une erreur app_errors ET sur une erreur legacy pa_submission_errors
  const paSubRow = feedRes.rows.find((r) => r.source === "factpulse_submission");
  assert.ok(paSubRow);
  await db.query(`SELECT public.update_admin_error_status($1, 'resolved', 'Corrigé')`, [
    paSubRow.fingerprint,
  ]);
  await db.query(`SELECT public.update_admin_error_status('fp-dedup-test', 'resolved')`);

  const resolvedView = await db.query<{ status: string }>(
    `SELECT status FROM public.admin_errors_view WHERE fingerprint IN ($1, 'fp-dedup-test')`,
    [paSubRow.fingerprint],
  );
  assert.equal(resolvedView.rows.every((r) => r.status === "resolved"), true);

  const summaryRes = await db.query<{ summary: { unresolved_count: number; latest_inbound_batch: { status: string } } }>(
    `SELECT public.get_admin_errors_summary_24h() AS summary`,
  );
  assert.equal(summaryRes.rows[0].summary.latest_inbound_batch.status, "error");
  await db.exec("COMMIT;");

  // 4) Réouverture automatique si une erreur résolue se reproduit + purge 90 jours
  await db.exec(`
    SELECT public.record_app_error(
      'edge_function',
      'error',
      'Crash reopened',
      '{}'::jsonb,
      NULL,
      NULL,
      'emit-invoice',
      '/emit-invoice',
      'fp-dedup-test'
    );
  `);
  const reopened = await db.query<{ status: string; occurrences: number }>(
    `SELECT status, occurrences FROM public.app_errors WHERE fingerprint = 'fp-dedup-test'`,
  );
  assert.equal(reopened.rows[0].status, "new");
  assert.equal(reopened.rows[0].occurrences, 3);

  await db.exec(`
    INSERT INTO public.app_errors (source, severity, message, fingerprint, last_seen_at)
    VALUES ('browser', 'info', 'Vieille erreur', 'fp-old-95d', now() - interval '95 days');
  `);
  const purgeRes = await db.query<{ purged: number }>(`SELECT public.purge_old_app_errors(90) AS purged`);
  assert.equal(purgeRes.rows[0].purged, 1);

  const oldRemaining = await db.query(
    `SELECT 1 FROM public.app_errors WHERE fingerprint = 'fp-old-95d'`,
  );
  assert.equal(oldRemaining.rows.length, 0);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  callFactPulseApi,
  resetFactPulseAuthCacheForTests,
  resolveCompanyFactPulseClientUid,
} from "../supabase/functions/_shared/factpulse-client.ts";
import {
  importSingleInboundFlow,
  matchCompanyByRecipient,
  runInboundInvoiceBatch,
  type InboundCompanyRecord,
} from "../supabase/functions/_shared/factpulse-inbound.ts";
import {
  handleFactPulseOnboardingRequest,
  type OnboardingCompanyRecord,
} from "../supabase/functions/_shared/factpulse-onboarding-handler.ts";
import {
  getFactPulseStepStates,
  matchCompanyByUserMap,
  normalizeFactPulseStatus,
} from "../src/lib/factpulseStatus.ts";

type FakeRow = Record<string, unknown>;

function makeFakeSupabaseOnboardingClient(
  initialCompanies: OnboardingCompanyRecord[],
  tokensToUser: Record<string, string>
) {
  const companies: FakeRow[] = initialCompanies.map((c) => ({ ...c }));

  return {
    _companies: companies,
    auth: {
      getUser: async (jwt: string) => {
        const uid = tokensToUser[jwt];
        if (!uid) return { data: { user: null }, error: { message: "invalid" } };
        return { data: { user: { id: uid } }, error: null };
      },
    },
    from: (table: string) => {
      if (table !== "companies") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        select: () => ({
          eq: (col: string, val: unknown) => ({
            maybeSingle: async () => {
              const hit = companies.find((c) => c[col] === val);
              return { data: hit || null, error: null };
            },
          }),
          in: (col: string, vals: unknown[]) => {
            const list = companies.filter((c) => vals.includes(c[col]));
            return Promise.resolve({ data: list, error: null });
          },
        }),
        update: (patch: FakeRow) => ({
          eq: async (col: string, val: unknown) => {
            const hit = companies.find((c) => c[col] === val);
            if (hit) Object.assign(hit, patch);
            return { error: null };
          },
        }),
      };
    },
  };
}

function makeFakeBatchClient(initialCompanies: InboundCompanyRecord[]) {
  const companies: FakeRow[] = initialCompanies.map((c) => ({ ...c }));
  const invoices: FakeRow[] = [];
  const runs: FakeRow[] = [];

  return {
    _state: { companies, invoices, runs },
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: "ok" }, error: null }),
      }),
    },
    from: (table: string) => ({
      select: () => ({
        eq: (c1: string, v1: unknown) => ({
          eq: (c2: string, v2: unknown) => ({
            maybeSingle: async () => {
              const hit = invoices.find((i) => i[c1] === v1 && i[c2] === v2);
              return { data: hit || null, error: null };
            },
          }),
        }),
        then: (resolve: (val: { data: FakeRow[]; error: null }) => void) => {
          if (table === "companies") resolve({ data: companies, error: null });
          else resolve({ data: [], error: null });
        },
      }),
      insert: (payload: FakeRow) => {
        if (table === "pa_inbound_runs") {
          const row = { id: `run-${runs.length + 1}`, ...payload };
          runs.push(row);
          return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
        }
        const row = { id: `inv-${invoices.length + 1}`, ...payload };
        invoices.push(row);
        return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
      },
      update: (patch: FakeRow) => ({
        eq: async (col: string, val: unknown) => {
          const arr = table === "pa_inbound_runs" ? runs : companies;
          const hit = arr.find((x) => x[col] === val);
          if (hit) Object.assign(hit, patch);
          return { error: null };
        },
      }),
    }),
  };
}

test("Lot 20 : création client idempotente, refus si non propriétaire, et X-Client-UID sur chaque appel", async () => {
  resetFactPulseAuthCacheForTests();

  const monAuto: OnboardingCompanyRecord = {
    id: "c3ea7086-49b1-46dd-b066-485d92a889d0",
    user_id: "user-mon-auto",
    legal_name: "MON AUTO",
    siren: "849578943",
    siret: "84957894300029",
    factpulse_client_uid: null,
    factpulse_connection_status: "not_started",
  };

  const admin = makeFakeSupabaseOnboardingClient([monAuto], {
    "jwt-owner": "user-mon-auto",
    "jwt-intruder": "user-autre",
  });

  const apiCalls: { method: string; url: string; headers: Record<string, string>; body?: Record<string, unknown> }[] = [];
  let createCalls = 0;

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = Object.fromEntries(
      Object.entries((init?.headers || {}) as Record<string, string>)
    );
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    apiCalls.push({ method: init?.method || "GET", url, headers, body });

    if (url.endsWith("/api/token/")) {
      const uid = body?.client_uid || "account";
      return new Response(JSON.stringify({ access: `jwt_${uid}` }), { status: 200 });
    }
    if (url.endsWith("/api/v1/clients") && init?.method === "POST") {
      createCalls++;
      return new Response(
        JSON.stringify({ uid: "uid-mon-auto-1111", name: body?.name }),
        { status: 201 }
      );
    }
    if (url.includes("/superpdp/connect-url")) {
      return new Response(
        JSON.stringify({ authorizeUrl: "https://superpdp.tech/oauth?client=uid-mon-auto-1111" }),
        { status: 200 }
      );
    }
    if (url.includes("/superpdp/status")) {
      return new Response(
        JSON.stringify({ connected: true, modeSandbox: false, lastError: "" }),
        { status: 200 }
      );
    }
    if (url.endsWith("/afnor/directory/v1/directory-line/search")) {
      return new Response(
        JSON.stringify({
          results: [
            {
              addressingIdentifier: "849578943",
              platformType: "WK",
              directoryLineStatus: "Enabled",
              routingIdentifier: "WK-SUPERPDP",
              routingCode: { routingCodeName: "SuperPDP" },
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response("not found", { status: 404 });
  };

  const env = {
    FACTPULSE_USERNAME: "editeur@bylz.fr",
    FACTPULSE_PASSWORD: "secret-password-123",
    FACTPULSE_CLIENT_UID: "7761517c-ede6-49d9-9499-5fbcafaf420f",
  };

  // 1) Un non-propriétaire est refusé (403) sans aucun appel FactPulse
  const denied = await handleFactPulseOnboardingRequest(
    new Request("https://edge.local/factpulse-onboarding", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-intruder" },
      body: JSON.stringify({ action: "create_client", company_id: monAuto.id }),
    }),
    { adminClient: admin, fetchImpl: fakeFetch, env }
  );
  assert.equal(denied.status, 403);
  assert.equal(apiCalls.length, 0);

  // 2) Premier create_client -> JWT account-level (sans client_uid), création client + pas de X-Client-UID sur POST /clients
  const createdRes = await handleFactPulseOnboardingRequest(
    new Request("https://edge.local/factpulse-onboarding", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-owner" },
      body: JSON.stringify({ action: "create_client", company_id: monAuto.id }),
    }),
    { adminClient: admin, fetchImpl: fakeFetch, env }
  );
  assert.equal(createdRes.status, 200);
  const createdJson = await createdRes.json();
  assert.equal(createdJson.reused, false);
  assert.equal(createdJson.company.factpulse_client_uid, "uid-mon-auto-1111");
  assert.equal(createdJson.company.factpulse_connection_status, "client_created");
  assert.equal(createCalls, 1);

  const postClientCall = apiCalls.find((c) => c.url.endsWith("/api/v1/clients"));
  assert.equal(postClientCall?.headers["X-Client-UID"], undefined);
  assert.equal(postClientCall?.body?.siret, "84957894300029");

  // 3) Deuxième create_client -> strictement idempotent, réutilise uid-mon-auto-1111 sans rappeler POST /clients
  const reusedRes = await handleFactPulseOnboardingRequest(
    new Request("https://edge.local/factpulse-onboarding", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-owner" },
      body: JSON.stringify({ action: "create_client", company_id: monAuto.id }),
    }),
    { adminClient: admin, fetchImpl: fakeFetch, env }
  );
  assert.equal(reusedRes.status, 200);
  const reusedJson = await reusedRes.json();
  assert.equal(reusedJson.reused, true);
  assert.equal(createCalls, 1);

  // 4) get_connect_url -> envoie X-Client-UID: uid-mon-auto-1111 + modeSandbox=false + returnUrl
  const connectRes = await handleFactPulseOnboardingRequest(
    new Request("https://edge.local/factpulse-onboarding", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-owner" },
      body: JSON.stringify({
        action: "get_connect_url",
        company_id: monAuto.id,
        return_url: "https://bylz.fr/settings?tab=compliance",
      }),
    }),
    { adminClient: admin, fetchImpl: fakeFetch, env }
  );
  assert.equal(connectRes.status, 200);
  const connectJson = await connectRes.json();
  assert.match(connectJson.authorize_url, /superpdp\.tech/);
  const connectCall = apiCalls.find((c) => c.url.includes("/superpdp/connect-url"));
  assert.ok(connectCall);
  assert.equal(connectCall.headers["X-Client-UID"], "uid-mon-auto-1111");
  assert.match(connectCall.url, /modeSandbox=false/);
  assert.match(connectCall.url, /returnUrl=https%3A%2F%2Fbylz\.fr/);

  // 5) refresh_status -> X-Client-UID présent sur /superpdp/status ET sur /directory-line/search, passe en directory_active
  const refreshRes = await handleFactPulseOnboardingRequest(
    new Request("https://edge.local/factpulse-onboarding", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-owner" },
      body: JSON.stringify({ action: "refresh_status", company_id: monAuto.id }),
    }),
    { adminClient: admin, fetchImpl: fakeFetch, env }
  );
  assert.equal(refreshRes.status, 200);
  const refreshJson = await refreshRes.json();
  assert.equal(refreshJson.company.factpulse_connection_status, "directory_active");
  assert.equal(refreshJson.company.factpulse_platform, "superpdp");
  assert.equal(refreshJson.directory.active, true);
  assert.equal(refreshJson.directory.routingCodeName, "SuperPDP");

  const statusCall = apiCalls.find((c) => c.url.includes("/superpdp/status"));
  const dirCall = apiCalls.find((c) => c.url.includes("/directory-line/search"));
  assert.equal(statusCall?.headers["X-Client-UID"], "uid-mon-auto-1111");
  assert.equal(dirCall?.headers["X-Client-UID"], "uid-mon-auto-1111");
});

test("Lot 20 : isolation stricte X-Client-UID et comptabilité Matthias vs autres entreprises", async () => {
  resetFactPulseAuthCacheForTests();

  const matthiasComp = {
    id: "b9f48ebc-8dff-4769-8d78-e543ea06b32a",
    siren: "100828953",
    siret: "10082895300016",
    factpulse_client_uid: null,
  };
  const monAutoNoUid = {
    id: "c3ea7086-49b1-46dd-b066-485d92a889d0",
    siren: "849578943",
    siret: "84957894300029",
    factpulse_client_uid: null,
  };

  // Seule l'entreprise historique de Matthias hérite du FACTPULSE_CLIENT_UID global
  assert.equal(
    resolveCompanyFactPulseClientUid(matthiasComp, "7761517c-global"),
    "7761517c-global"
  );
  assert.equal(resolveCompanyFactPulseClientUid(monAutoNoUid, "7761517c-global"), null);

  // strictClientUid interdit tout appel sans client_uid explicite pour une autre entreprise
  await assert.rejects(
    async () => {
      await callFactPulseApi("/processing/test", "GET", undefined, {
        clientUid: null,
        strictClientUid: true,
        env: {
          FACTPULSE_USERNAME: "editeur@bylz.fr",
          FACTPULSE_PASSWORD: "secret-password",
          FACTPULSE_CLIENT_UID: "7761517c-global",
        },
      });
    },
    (err: { code?: string }) => err.code === "client_uid_missing"
  );
});

test("Lot 20 : isolation stricte des factures reçues (même client_uid ET même SIREN) + batch multi-entreprises", async () => {
  const admin = makeFakeBatchClient([
    // Entreprise Matthias (sans factpulse_client_uid propre -> utilise defaultClientUid global)
    {
      id: "comp-matthias",
      legal_name: "MATTHIAS OLLIVIER",
      siren: "100828953",
      siret: "10082895300016",
      factpulse_client_uid: null,
      factpulse_connection_status: "pa_connected",
    },
    // MON AUTO (client FactPulse dédié, directory_active)
    {
      id: "comp-mon-auto",
      legal_name: "MON AUTO",
      siren: "849578943",
      siret: "84957894300029",
      factpulse_client_uid: "uid-mon-auto",
      factpulse_connection_status: "directory_active",
    },
    // Entreprise C au statut client_created (PA non connectée -> doit être IGNORÉE par le batch)
    {
      id: "comp-pending",
      legal_name: "EN ATTENTE PA",
      siren: "935192807",
      siret: "93519280700011",
      factpulse_client_uid: "uid-pending",
      factpulse_connection_status: "client_created",
    },
  ]);

  const seenClientUids: string[] = [];

  const fetchMock: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    const uid = headers["X-Client-UID"];
    seenClientUids.push(uid);

    if (url.endsWith("/flows/search")) {
      if (uid === "uid-matthias-global") {
        return new Response(
          JSON.stringify({
            results: [
              { flowId: "flow-pour-matthias", updatedAt: "2026-12-05T10:00:00Z" },
              // Cas malveillant/anormal : ce flux a été retourné sur le compte Matthias mais porte le SIREN de MON AUTO
              { flowId: "flow-fuite-siren-monauto", updatedAt: "2026-12-05T10:01:00Z" },
            ],
          }),
          { status: 200 }
        );
      }
      if (uid === "uid-mon-auto") {
        return new Response(
          JSON.stringify({
            results: [
              { flowId: "flow-pour-monauto", updatedAt: "2026-12-05T10:02:00Z" },
              { flowId: "flow-sans-bt47", updatedAt: "2026-12-05T10:03:00Z" },
            ],
          }),
          { status: 200 }
        );
      }
      throw new Error(`Unexpected uid ${uid}`);
    }

    if (url.includes("flow-pour-matthias")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-pour-matthias",
          supplierReference: "F-MAT-1",
          supplier: { name: "Fournisseur A" },
          billingSiteSiret: "10082895300016",
          issueDate: "2026-12-05",
          netAmount: "100",
          vatAmount: "20",
          grossAmount: "120",
        }),
        { status: 200 }
      );
    }
    if (url.includes("flow-fuite-siren-monauto")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-fuite-siren-monauto",
          supplierReference: "F-FUITE-1",
          supplier: { name: "Fournisseur B" },
          billingSiteSiret: "84957894300029",
          issueDate: "2026-12-05",
          netAmount: "50",
          vatAmount: "10",
          grossAmount: "60",
        }),
        { status: 200 }
      );
    }
    if (url.includes("flow-pour-monauto")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-pour-monauto",
          supplierReference: "F-AUTO-1",
          supplier: { name: "Garage Pieces" },
          billingSiteSiret: "84957894300029",
          issueDate: "2026-12-05",
          netAmount: "300",
          vatAmount: "60",
          grossAmount: "360",
        }),
        { status: 200 }
      );
    }
    if (url.includes("flow-sans-bt47")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-sans-bt47",
          supplierReference: "F-NO-SIREN",
          supplier: { name: "Inconnu" },
          billingSiteSiret: null,
          issueDate: "2026-12-05",
          netAmount: "10",
          vatAmount: "2",
          grossAmount: "12",
        }),
        { status: 200 }
      );
    }
    return new Response("not found", { status: 404 });
  };

  const summary = await runInboundInvoiceBatch({
    adminClient: admin,
    fetchImpl: fetchMock,
    getToken: async (uid) => `tok-${uid}`,
    defaultClientUid: "uid-matthias-global",
    allowProduction: "true",
    triggeredBy: "cron",
  });

  // Seules 2 entreprises ont été traitées (comp-pending au statut client_created ignorée)
  assert.equal(summary.companiesProcessed, 2);
  assert.equal(seenClientUids.includes("uid-pending"), false);
  assert.equal(seenClientUids.includes("uid-matthias-global"), true);
  assert.equal(seenClientUids.includes("uid-mon-auto"), true);

  // Seulement 2 factures légitimes créées : F-MAT-1 -> comp-matthias, F-AUTO-1 -> comp-mon-auto
  // flow-fuite-siren-monauto (reçue sur uid-matthias avec SIREN MON AUTO) et flow-sans-bt47 sont IGNORÉES
  assert.equal(summary.invoicesCreated, 2);
  assert.equal(admin._state.invoices.length, 2);
  assert.equal(admin._state.invoices[0].company_id, "comp-matthias");
  assert.equal(admin._state.invoices[1].company_id, "comp-mon-auto");

  // Double vérification directe sur importSingleInboundFlow : mismatch client_uid refusé
  const mismatch = await importSingleInboundFlow({
    flowId: "flow-fuite-siren-monauto",
    adminClient: admin,
    fetchImpl: fetchMock,
    token: "tok",
    clientUid: "uid-matthias-global",
    defaultClientUid: "uid-matthias-global",
    companies: admin._state.companies as unknown as InboundCompanyRecord[],
    allowProduction: "true",
    bypassAllowedCompanyIds: true,
  });
  assert.equal(mismatch.status, "ignored");
  assert.equal(mismatch.reason, "client_uid_mismatch");
  assert.equal(matchCompanyByRecipient(admin._state.companies as unknown as InboundCompanyRecord[], null), null);
});

test("Lot 20 : migration SQL PGlite (colonnes companies, backfill Matthias, verrouillage RLS écriture)", async () => {
  const db = new PGlite();
  const ownerId = "11111111-1111-1111-1111-111111111111";
  const matthiasCompId = "b9f48ebc-8dff-4769-8d78-e543ea06b32a";
  const monAutoId = "c3ea7086-49b1-46dd-b066-485d92a889d0";

  await db.exec(`
    DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN null; END $$;
    DO $$ BEGIN CREATE ROLE service_role BYPASSRLS; EXCEPTION WHEN duplicate_object THEN null; END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE TABLE public.companies (
      id uuid PRIMARY KEY,
      user_id uuid NOT NULL,
      legal_name text NOT NULL,
      siren char(9) NOT NULL,
      siret char(14) NOT NULL,
      urssaf_frequency text NOT NULL DEFAULT 'monthly',
      factpulse_client_uid text,
      factpulse_last_inbound_sync_at timestamptz
    );

    INSERT INTO public.companies (id, user_id, legal_name, siren, siret, factpulse_last_inbound_sync_at)
    VALUES
      ('${matthiasCompId}', '${ownerId}', 'MATTHIAS OLLIVIER', '100828953', '10082895300016', '2026-12-03 21:49:45+00'),
      ('${monAutoId}', '${ownerId}', 'MON AUTO', '849578943', '84957894300029', NULL);

    ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE ON public.companies TO authenticated;
    GRANT ALL ON public.companies TO service_role;
    CREATE POLICY "own companies" ON public.companies FOR ALL TO authenticated USING (user_id = auth.uid());
  `);

  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261205100000_lot20_factpulse_multi_company.sql"),
    "utf-8"
  );
  await db.exec(migrationSql);

  // Backfill : Matthias passe pa_connected automatiquement, MON AUTO reste not_started
  const check = await db.query<{
    id: string;
    factpulse_connection_status: string;
    factpulse_platform: string | null;
  }>(`SELECT id, factpulse_connection_status, factpulse_platform FROM public.companies ORDER BY legal_name`);

  const byId = Object.fromEntries(check.rows.map((r) => [r.id, r]));
  assert.equal(byId[matthiasCompId].factpulse_connection_status, "pa_connected");
  assert.equal(byId[matthiasCompId].factpulse_platform, "superpdp");
  assert.equal(byId[monAutoId].factpulse_connection_status, "not_started");

  // Le propriétaire peut lire les champs FactPulse et modifier ses infos métier
  await db.exec("BEGIN;");
  await db.exec("SET LOCAL ROLE authenticated;");
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${ownerId}', true);`);
  await db.exec(`SELECT set_config('request.jwt.claim.role', 'authenticated', true);`);

  const readRes = await db.query<{ factpulse_connection_status: string }>(
    `SELECT factpulse_connection_status FROM public.companies WHERE id = '${monAutoId}'`
  );
  assert.equal(readRes.rows[0].factpulse_connection_status, "not_started");

  await db.exec(`UPDATE public.companies SET legal_name = 'MON AUTO SAS' WHERE id = '${monAutoId}'`);

  // Le propriétaire NE PEUT PAS forger le statut FactPulse ni factpulse_client_uid côté client
  await assert.rejects(async () => {
    await db.exec(
      `UPDATE public.companies SET factpulse_connection_status = 'directory_active' WHERE id = '${monAutoId}'`
    );
  });
  await db.exec("ROLLBACK;").catch(() => {});

  // Le rôle serveur service_role PEUT écrire ces champs
  await db.exec("BEGIN;");
  await db.exec("SET LOCAL ROLE service_role;");
  await db.exec(`SELECT set_config('request.jwt.claim.role', 'service_role', true);`);
  await db.exec(
    `UPDATE public.companies SET factpulse_client_uid = 'uid-mon-auto', factpulse_connection_status = 'directory_active' WHERE id = '${monAutoId}'`
  );
  await db.exec("COMMIT;");

  const afterSrv = await db.query<{ factpulse_client_uid: string; factpulse_connection_status: string }>(
    `SELECT factpulse_client_uid, factpulse_connection_status FROM public.companies WHERE id = '${monAutoId}'`
  );
  assert.equal(afterSrv.rows[0].factpulse_client_uid, "uid-mon-auto");
  assert.equal(afterSrv.rows[0].factpulse_connection_status, "directory_active");
});

test("Lot 20 : helpers UI factpulseStatus et conformité des formulations (zéro tiret cadratin)", () => {
  assert.equal(normalizeFactPulseStatus(null, false), "not_started");
  assert.equal(normalizeFactPulseStatus(null, true), "client_created");

  const steps = getFactPulseStepStates({
    factpulse_client_uid: "uid-1",
    factpulse_connection_status: "directory_active",
  });
  assert.equal(steps.step1Done, true);
  assert.equal(steps.step2Done, true);
  assert.equal(steps.step3Done, true);

  const map = matchCompanyByUserMap([
    {
      id: "c1",
      user_id: "u1",
      legal_name: "MON AUTO",
      commercial_name: null,
      siren: "849578943",
      factpulse_client_uid: null,
      factpulse_connection_status: "not_started",
      factpulse_platform: null,
      factpulse_last_checked_at: null,
      factpulse_last_inbound_sync_at: null,
    },
  ]);
  assert.equal(map.get("u1")?.legal_name, "MON AUTO");

  const sectionCode = fs.readFileSync(
    path.resolve("src/components/settings/FactPulseReceptionSection.tsx"),
    "utf-8"
  );
  assert.equal(sectionCode.includes("Bylz est une plateforme agréée"), false);
  assert.equal(sectionCode.includes("—"), false);
  assert.match(sectionCode, /via notre partenaire FactPulse et votre plateforme agréée/);
});

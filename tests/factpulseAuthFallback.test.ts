import test from "node:test";
import assert from "node:assert/strict";
import {
  callFactPulseApi,
  getFactPulseCachedTokenForTests,
  getOrRefreshFactPulseToken,
  redactFactPulseSecrets,
  resetFactPulseAuthCacheForTests,
} from "../supabase/functions/_shared/factpulse-client.ts";
import { runInboundInvoiceBatch } from "../supabase/functions/_shared/factpulse-inbound.ts";

function makeFakeJwt(expUnixSec: number, tag = "fresh"): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: tag, exp: expUnixSec })).toString("base64url");
  return `${header}.${payload}.sig_${tag}`;
}

test("FactPulse auth : token valide utilisé sans appeler /api/token/", async () => {
  resetFactPulseAuthCacheForTests();
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const res = await callFactPulseApi("/processing/test", "GET", undefined, {
    apiToken: "valid-static-token-123456",
    username: "user@example.com",
    password: "super-secret-password",
    fetchImpl: fakeFetch,
    env: {},
  });

  assert.deepEqual(res, { ok: true });
  assert.deepEqual(calls, ["https://factpulse.fr/api/v1/processing/test"]);
});

test("FactPulse auth : 401 sur token statique -> repli identifiants, cache avec expiration, rejeu unique OK", async () => {
  resetFactPulseAuthCacheForTests();
  let nowMs = 1_700_000_000_000;
  const expSec = Math.floor(nowMs / 1000) + 1800; // +30 min
  const freshJwt = makeFakeJwt(expSec, "cred1");
  const refreshedJwt = makeFakeJwt(expSec + 1800, "cred2");

  let authCalls = 0;
  let apiCalls = 0;
  const authHeadersSeen: string[] = [];

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/token/")) {
      authCalls++;
      const body = JSON.parse(String(init?.body || "{}"));
      assert.equal(body.username, "irfan@example.com");
      assert.equal(body.password, "secret-pwd-12345");
      assert.equal(body.client_uid, "uid-default-001");
      return new Response(JSON.stringify({ access: authCalls === 1 ? freshJwt : refreshedJwt }), {
        status: 200,
      });
    }

    apiCalls++;
    const authHeader = String((init?.headers as Record<string, string>)?.Authorization || "");
    authHeadersSeen.push(authHeader);

    if (authHeader === "Bearer stale-token-000001") {
      return new Response(
        JSON.stringify({ errorCode: "UNAUTHORIZED", errorMessage: "Invalid access token" }),
        { status: 401 }
      );
    }
    return new Response(JSON.stringify({ data: "ok" }), { status: 200 });
  };

  const env = {
    FACTPULSE_API_TOKEN: "stale-token-000001",
    FACTPULSE_USERNAME: "irfan@example.com",
    FACTPULSE_PASSWORD: "secret-pwd-12345",
    FACTPULSE_CLIENT_UID: "uid-default-001",
  };

  // 1er appel : token statique 401 -> 1 auth -> 1 rejeu (total 2 appels API, 1 appel /api/token/)
  const first = await callFactPulseApi("/afnor/flow/v1/flows/search", "POST", {}, {
    env,
    fetchImpl: fakeFetch,
    now: () => nowMs,
  });
  assert.deepEqual(first, { data: "ok" });
  assert.equal(authCalls, 1);
  assert.equal(apiCalls, 2);
  assert.deepEqual(authHeadersSeen, ["Bearer stale-token-000001", `Bearer ${freshJwt}`]);

  const cached = getFactPulseCachedTokenForTests("uid-default-001");
  assert.ok(cached);
  assert.equal(cached.token, freshJwt);
  assert.equal(cached.expiresAtMs, expSec * 1000);

  // 2e appel avant expiration : utilise directement le cache mémoire (aucun nouvel appel /api/token/)
  nowMs += 60_000;
  const second = await callFactPulseApi("/afnor/flow/v1/flows/search", "POST", {}, {
    env,
    fetchImpl: fakeFetch,
    now: () => nowMs,
  });
  assert.deepEqual(second, { data: "ok" });
  assert.equal(authCalls, 1);
  assert.equal(apiCalls, 3);

  // 3e appel après expiration du JWT en cache -> renouvelle via /api/token/
  nowMs = expSec * 1000 + 1000;
  const third = await callFactPulseApi("/afnor/flow/v1/flows/search", "POST", {}, {
    env,
    fetchImpl: fakeFetch,
    now: () => nowMs,
  });
  assert.deepEqual(third, { data: "ok" });
  assert.equal(authCalls, 2);
  assert.equal(authHeadersSeen[3], `Bearer ${refreshedJwt}`);
});

test("FactPulse auth : token 401 + repli identifiants KO échoue clairement sans boucle", async () => {
  resetFactPulseAuthCacheForTests();
  let authCalls = 0;
  let apiCalls = 0;
  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/token/")) {
      authCalls++;
      return new Response(
        JSON.stringify({
          detail: "Identifiants invalides pour password=very-secret-pass-999",
          access_token: "leaked-access-value",
        }),
        { status: 401 }
      );
    }
    apiCalls++;
    return new Response(JSON.stringify({ detail: "Invalid token" }), { status: 401 });
  };

  await assert.rejects(
    async () =>
      await callFactPulseApi("/processing/test", "GET", undefined, {
        env: {
          FACTPULSE_API_TOKEN: "bad-static-token-123",
          FACTPULSE_USERNAME: "user@example.com",
          FACTPULSE_PASSWORD: "very-secret-pass-999",
        },
        fetchImpl: fakeFetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /HTTP 401/);
      assert.ok(!err.message.includes("very-secret-pass-999"));
      assert.ok(!err.message.includes("bad-static-token-123"));
      assert.ok(!err.message.includes("leaked-access-value"));
      return true;
    }
  );

  assert.equal(authCalls, 1);
  assert.equal(apiCalls, 1);
});

test("FactPulse auth : token vide authentifie directement via identifiants sans Bearer vide", async () => {
  resetFactPulseAuthCacheForTests();
  const seenUrls: string[] = [];
  const fakeJwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800, "emptyStatic");

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.endsWith("/api/token/")) {
      return new Response(JSON.stringify({ access: fakeJwt }), { status: 200 });
    }
    const auth = String((init?.headers as Record<string, string>)?.Authorization || "");
    assert.equal(auth, `Bearer ${fakeJwt}`);
    return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
  };

  const tok = await getOrRefreshFactPulseToken(false, {
    env: {
      FACTPULSE_API_TOKEN: "",
      FACTPULSE_USERNAME: "user@example.com",
      FACTPULSE_PASSWORD: "pwd-empty-static",
    },
    fetchImpl: fakeFetch,
  });
  assert.equal(tok, fakeJwt);

  const apiRes = await callFactPulseApi("/processing/ping", "GET", undefined, {
    env: {
      FACTPULSE_API_TOKEN: "",
      FACTPULSE_USERNAME: "user@example.com",
      FACTPULSE_PASSWORD: "pwd-empty-static",
    },
    fetchImpl: fakeFetch,
  });
  assert.deepEqual(apiRes, { status: "ok" });
  assert.deepEqual(seenUrls, [
    "https://factpulse.fr/api/token/",
    "https://factpulse.fr/api/v1/processing/ping",
  ]);
});

test("FactPulse auth : aucun second rejeu si la requête rejouée renvoie encore 401", async () => {
  resetFactPulseAuthCacheForTests();
  const freshJwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800, "stillDenied");
  let authCalls = 0;
  let apiCalls = 0;

  const fakeFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/api/token/")) {
      authCalls++;
      return new Response(JSON.stringify({ access: freshJwt }), { status: 200 });
    }
    apiCalls++;
    return new Response(
      JSON.stringify({
        errorMessage: `Denied Authorization: Bearer ${freshJwt}`,
      }),
      { status: 401 }
    );
  };

  await assert.rejects(
    async () =>
      await callFactPulseApi("/afnor/flow/v1/flows/search", "POST", {}, {
        env: {
          FACTPULSE_API_TOKEN: "old-token-xyz123",
          FACTPULSE_USERNAME: "user@example.com",
          FACTPULSE_PASSWORD: "my-secret-password",
        },
        fetchImpl: fakeFetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.ok(!err.message.includes(freshJwt));
      assert.ok(!err.message.includes("Bearer " + freshJwt));
      assert.ok(err.message.includes("[REDACTED]") || err.message.includes("[JWT_REDACTED]"));
      return true;
    }
  );

  // Exactement 1 appel initial + 1 auth + 1 unique rejeu = 2 appels API et 1 appel auth
  assert.equal(apiCalls, 2);
  assert.equal(authCalls, 1);
});

test("Sécurité logs & pa_inbound_runs.errors : aucun secret ni Bearer dans les erreurs inbound + repli 401 batch", async () => {
  resetFactPulseAuthCacheForTests();
  const env = {
    FACTPULSE_API_TOKEN: "static-bad-token-777",
    FACTPULSE_USERNAME: "user@example.com",
    FACTPULSE_PASSWORD: "inbound-secret-password",
  };
  const freshJwt = makeFakeJwt(Math.floor(Date.now() / 1000) + 1800, "inboundFresh");

  const redacted = redactFactPulseSecrets(
    `Fail with Authorization: Bearer ${freshJwt} and password ${env.FACTPULSE_PASSWORD} token=${env.FACTPULSE_API_TOKEN}`,
    [freshJwt],
    env
  );
  assert.ok(!redacted.includes(freshJwt));
  assert.ok(!redacted.includes(env.FACTPULSE_PASSWORD));
  assert.ok(!redacted.includes(env.FACTPULSE_API_TOKEN));

  // Vérifie le repli 401 dans runInboundInvoiceBatch (searchFlows 401 -> refresh -> retry 200)
  let searchAttempts = 0;
  let authAttempts = 0;
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/token/")) {
      authAttempts++;
      return new Response(JSON.stringify({ access: freshJwt }), { status: 200 });
    }
    if (url.includes("/flows/search")) {
      searchAttempts++;
      const auth = String((init?.headers as Record<string, string>)?.Authorization || "");
      if (auth === "Bearer static-bad-token-777") {
        return new Response("Invalid access token", { status: 401 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  };

  const updates: Record<string, unknown>[] = [];
  const fakeAdmin = {
    from: (table: string) => {
      if (table === "pa_inbound_runs") {
        return {
          insert: () => ({ select: () => ({ single: async () => ({ data: { id: "run-1" }, error: null }) }) }),
          update: (p: Record<string, unknown>) => ({ eq: async () => { updates.push(p); return { error: null }; } }),
        };
      }
      if (table === "companies") {
        return {
          select: () => ({
            then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
              resolve({
                data: [
                  {
                    id: "comp-1",
                    siren: "849578943",
                    siret: "84957894300029",
                    factpulse_client_uid: "uid-test-1",
                    factpulse_connection_status: "pa_connected",
                  },
                ],
                error: null,
              }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      return { select: () => ({}) };
    },
  };

  const summary = await runInboundInvoiceBatch({
    adminClient: fakeAdmin,
    fetchImpl: fakeFetch,
    getToken: (_uid, force) => getOrRefreshFactPulseToken(Boolean(force), { env, fetchImpl: fakeFetch }),
    allowProduction: "true",
    allowedCompanyIds: "comp-1",
    triggeredBy: "cron",
  });

  assert.equal(summary.status, "success");
  assert.equal(searchAttempts, 2);
  assert.equal(authAttempts, 1);
  assert.equal(summary.errors.length, 0);
});

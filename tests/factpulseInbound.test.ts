import test from "node:test";
import assert from "node:assert/strict";
import {
  runInboundInvoiceBatch,
  importSingleInboundFlow,
  matchCompanyByRecipient,
  type InboundCompanyRecord,
} from "../supabase/functions/_shared/factpulse-inbound.ts";

type FakeRecord = Record<string, unknown>;

interface FilterChain {
  select: () => FilterChain;
  eq: (col: string, val: unknown) => FilterChain;
  maybeSingle: () => Promise<{ data: FakeRecord | null; error: null }>;
  single: () => Promise<{ data: FakeRecord | null; error: null }>;
  then: (resolve: (val: { data: FakeRecord[]; error: null }) => void) => void;
}

function createFakeAdminClient(initial?: {
  companies?: InboundCompanyRecord[];
  invoices?: FakeRecord[];
}) {
  const companies: FakeRecord[] = (initial?.companies || []).map((c) => ({ ...c }));
  const invoices: FakeRecord[] = (initial?.invoices || []).map((i) => ({ ...i }));
  const runs: FakeRecord[] = [];
  const storageUploads: { bucket: string; path: string; bytes: Uint8Array; contentType?: string }[] = [];
  let simulateUniqueConflictOnInsert = false;

  const makeFilterChain = (table: string, filters: { col: string; val: unknown }[] = []): FilterChain => {
    const chain: FilterChain = {
      select: () => chain,
      eq: (col: string, val: unknown) => makeFilterChain(table, [...filters, { col, val }]),
      maybeSingle: async () => {
        if (table === "invoices") {
          const hit = invoices.find((row) =>
            filters.every((f) => row[f.col] === f.val)
          );
          return { data: hit || null, error: null };
        }
        return { data: null, error: null };
      },
      single: async () => ({ data: null, error: null }),
      then: (resolve) => {
        if (table === "companies") {
          resolve({ data: companies, error: null });
        } else {
          resolve({ data: [], error: null });
        }
      },
    };
    return chain;
  };

  const adminClient = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array, opts?: { contentType?: string }) => {
          storageUploads.push({ bucket, path, bytes, contentType: opts?.contentType });
          return { data: { path }, error: null };
        },
      }),
    },
    from: (table: string) => ({
      select: () => makeFilterChain(table),
      insert: (payload: FakeRecord) => {
        if (table === "pa_inbound_runs") {
          const row: FakeRecord = { id: `run-${runs.length + 1}`, ...payload };
          runs.push(row);
          return {
            select: () => ({
              single: async () => ({ data: row, error: null }),
            }),
          };
        }
        if (table === "invoices") {
          if (simulateUniqueConflictOnInsert) {
            return {
              select: () => ({
                single: async () => ({
                  data: null,
                  error: { code: "23505", message: "duplicate key value violates unique constraint" },
                }),
              }),
            };
          }
          const dup = invoices.find(
            (i) => i.company_id === payload.company_id && payload.factpulse_ref && i.factpulse_ref === payload.factpulse_ref
          );
          if (dup) {
            return {
              select: () => ({
                single: async () => ({
                  data: null,
                  error: { code: "23505", message: "duplicate key value violates unique constraint" },
                }),
              }),
            };
          }
          const created: FakeRecord = { id: `inv-${invoices.length + 1}`, ...payload };
          invoices.push(created);
          return {
            select: () => ({
              single: async () => ({ data: created, error: null }),
            }),
          };
        }
        return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
      },
      update: (patch: FakeRecord) => ({
        eq: async (col: string, val: unknown) => {
          if (table === "pa_inbound_runs") {
            const r = runs.find((x) => x[col] === val);
            if (r) Object.assign(r, patch);
          }
          if (table === "companies") {
            const c = companies.find((x) => x[col] === val);
            if (c) Object.assign(c, patch);
          }
          return { error: null };
        },
      }),
    }),
    _state: {
      companies: companies as unknown as InboundCompanyRecord[],
      invoices,
      runs,
      storageUploads,
      setUniqueConflict(v: boolean) {
        simulateUniqueConflictOnInsert = v;
      },
    },
  };
  return adminClient;
}

function makeFakeFacturXPdfBase64(xmlBody = "<rsm:CrossIndustryInvoice><ID>F-100</ID></rsm:CrossIndustryInvoice>"): string {
  const payload = `%PDF-1.4\n%MockFacturX\n${xmlBody}\n%%EOF`;
  return Buffer.from(payload, "latin1").toString("base64");
}

test("matchCompanyByRecipient rattache strictement par SIRET/SIREN destinataire", () => {
  const companies: InboundCompanyRecord[] = [
    { id: "c1", siret: "12345678900011", siren: "123456789" },
    { id: "c2", siret: "98765432100022", siren: "987654321" },
  ];
  assert.equal(matchCompanyByRecipient(companies, "987 654 321 00022")?.id, "c2");
  assert.equal(matchCompanyByRecipient(companies, "12345678900099")?.id, "c1"); // même SIREN 9 chiffres
  assert.equal(matchCompanyByRecipient(companies, "11122233300044"), null);
});

test("Garde-fou FACTPULSE_ALLOW_PRODUCTION !== 'true' bloque tout appel réseau et journalise skipped", async () => {
  const admin = createFakeAdminClient({
    companies: [{ id: "c1", siren: "123456789", siret: "12345678900011" }],
  });
  let fetchCalled = false;
  const summary = await runInboundInvoiceBatch({
    adminClient: admin,
    fetchImpl: (async () => {
      fetchCalled = true;
      return new Response("{}");
    }) as typeof fetch,
    getToken: async () => "tok",
    allowProduction: "false",
    triggeredBy: "cron",
  });

  assert.equal(fetchCalled, false);
  assert.equal(summary.status, "skipped");
  assert.equal(admin._state.runs.length, 1);
  assert.equal(admin._state.runs[0].status, "skipped");
});

test("Lot 18 : nouvelle facture Factur-X -> création purchase/received + stockage PDF et XML + curseur avancé", async () => {
  const admin = createFakeAdminClient({
    companies: [
      { id: "comp-1", legal_name: "Studio Test", siren: "552100554", siret: "55210055400013", factpulse_connection_status: "pa_connected", factpulse_last_inbound_sync_at: null },
    ],
  });

  const pdfB64 = makeFakeFacturXPdfBase64();
  const calls: { url: string; body?: { where?: { flowDirection?: string[]; flowType?: string[] } } }[] = [];

  const fetchMock = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/afnor/flow/v1/flows/search")) {
      return new Response(
        JSON.stringify({
          limit: 50,
          results: [
            {
              flowId: "flow-uuid-001",
              flowDirection: "In",
              flowType: "SupplierInvoice",
              updatedAt: "2026-12-03T10:15:00Z",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("/afnor/incoming-flows/flow-uuid-001")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-uuid-001",
          sourceFormat: "Factur-X",
          supplierReference: "FOURN-2026-42",
          documentType: "380",
          supplier: {
            name: "Fournisseur Alpha SAS",
            siren: "443061841",
            siret: "44306184100047",
            vatNumber: "FR64443061841",
          },
          billingSiteName: "Studio Test",
          billingSiteSiret: "55210055400013",
          issueDate: "2026-12-01",
          dueDate: "2026-12-31",
          currency: "EUR",
          netAmount: "200.00",
          vatAmount: "40.00",
          grossAmount: "240.00",
          invoiceSubject: "Prestation hébergement",
          documentBase64: pdfB64,
          documentContentType: "application/pdf",
          documentFilename: "FOURN-2026-42.pdf",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const summary = await runInboundInvoiceBatch({
    adminClient: admin,
    fetchImpl: fetchMock,
    getToken: async () => "jwt-token",
    defaultClientUid: "client-uid-global",
    legacyCompanyIds: "comp-1",
    allowProduction: "true",
    triggeredBy: "cron",
  });

  assert.equal(summary.status, "success");
  assert.equal(summary.invoicesFetched, 1);
  assert.equal(summary.invoicesCreated, 1);
  assert.equal(summary.invoicesSkippedDuplicate, 0);
  assert.equal(summary.errors.length, 0);

  assert.equal(admin._state.invoices.length, 1);
  const inv = admin._state.invoices[0];
  assert.equal(inv.company_id, "comp-1");
  assert.equal(inv.client_id, null);
  assert.equal(inv.type, "purchase");
  assert.equal(inv.pa_status, "received");
  assert.equal(inv.supplier_name, "Fournisseur Alpha SAS");
  assert.equal(inv.supplier_siren, "443061841");
  assert.equal(inv.number, "FOURN-2026-42");
  assert.equal(inv.total_ht, 200);
  assert.equal(inv.total_vat, 40);
  assert.equal(inv.total_ttc, 240);
  assert.equal(inv.factpulse_ref, "flow-uuid-001");
  assert.equal(inv.facturx_pdf_url, "comp-1/facturx-in/flow-uuid-001.pdf");
  assert.equal(inv.facturx_xml_url, "comp-1/facturx-in/flow-uuid-001.xml");
  assert.equal(admin._state.storageUploads.length, 2);
  assert.equal(admin._state.companies[0].factpulse_last_inbound_sync_at, "2026-12-03T10:15:00Z");

  // Vérifier les critères envoyés à /flows/search
  const searchCall = calls.find((c) => c.url.endsWith("/flows/search"));
  assert.deepEqual(searchCall?.body?.where?.flowDirection, ["In"]);
  assert.deepEqual(searchCall?.body?.where?.flowType, ["SupplierInvoice"]);
});

test("Lot 18 : idempotence sur doublon (pré-check et contrainte unique 23505)", async () => {
  const admin = createFakeAdminClient({
    companies: [{ id: "comp-1", siren: "552100554", siret: "55210055400013", factpulse_connection_status: "pa_connected" }],
    invoices: [{ id: "existing-1", company_id: "comp-1", factpulse_ref: "flow-dup", number: "F-DUP" }],
  });

  const fetchMock = (async (url: string) => {
    if (url.endsWith("/flows/search")) {
      return new Response(
        JSON.stringify({ results: [{ flowId: "flow-dup", updatedAt: "2026-12-03T11:00:00Z" }] }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        flowId: "flow-dup",
        supplierReference: "F-DUP",
        supplier: { name: "Fournisseur B" },
        billingSiteSiret: "55210055400013",
        issueDate: "2026-12-01",
        netAmount: "100",
        vatAmount: "20",
        grossAmount: "120",
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const summary = await runInboundInvoiceBatch({
    adminClient: admin,
    fetchImpl: fetchMock,
    getToken: async () => "jwt",
    defaultClientUid: "client-uid-global",
    legacyCompanyIds: "comp-1",
    allowProduction: "true",
  });

  assert.equal(summary.status, "success");
  assert.equal(summary.invoicesCreated, 0);
  assert.equal(summary.invoicesSkippedDuplicate, 1);
  assert.equal(admin._state.invoices.length, 1);

  // Cas 2 : course conditionnelle interceptée par 23505 à l'INSERT
  admin._state.setUniqueConflict(true);
  const raceRes = await importSingleInboundFlow({
    flowId: "flow-race",
    adminClient: admin,
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          flowId: "flow-race",
          supplierReference: "F-RACE",
          supplier: { name: "Fournisseur C" },
          billingSiteSiret: "55210055400013",
          issueDate: "2026-12-01",
          netAmount: "50",
          vatAmount: "10",
          grossAmount: "60",
        }),
        { status: 200 }
      )) as typeof fetch,
    token: "jwt",
    companies: admin._state.companies,
    allowProduction: "true",
  });
  assert.equal(raceRes.status, "duplicate");
});

test("Lot 18 : pagination nextCursor + entreprise inconnue + isolation erreur réseau par entreprise", async () => {
  const admin = createFakeAdminClient({
    companies: [
      { id: "comp-ok", siren: "552100554", siret: "55210055400013", factpulse_client_uid: "uid-ok", factpulse_connection_status: "pa_connected", factpulse_last_inbound_sync_at: "2026-12-01T00:00:00Z" },
      { id: "comp-ko", siren: "443061841", siret: "44306184100047", factpulse_client_uid: "uid-ko", factpulse_connection_status: "pa_connected", factpulse_last_inbound_sync_at: "2026-12-01T00:00:00Z" },
    ],
  });

  const pdfB64 = makeFakeFacturXPdfBase64();
  const cursorsSeen: (string | undefined)[] = [];

  const fetchMock = (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers || {}) as Record<string, string>;
    const clientUid = headers["X-Client-UID"];

    // L'entreprise comp-ko échoue en réseau lors de flows/search -> ne doit PAS bloquer comp-ok
    if (clientUid === "uid-ko") {
      return new Response("gateway timeout", { status: 504 });
    }

    if (url.endsWith("/flows/search")) {
      const body = JSON.parse(String(init?.body || "{}"));
      cursorsSeen.push(body.cursor);
      if (!body.cursor) {
        return new Response(
          JSON.stringify({
            nextCursor: "page-2-cursor",
            results: [{ flowId: "flow-p1", updatedAt: "2026-12-02T09:00:00Z" }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          results: [{ flowId: "flow-unknown", updatedAt: "2026-12-02T10:00:00Z" }],
        }),
        { status: 200 }
      );
    }

    if (url.includes("/incoming-flows/flow-p1")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-p1",
          sourceFormat: "UBL",
          supplierReference: "UBL-001",
          supplier: { name: "Editeur SaaS" },
          billingSiteSiret: "55210055400013",
          issueDate: "2026-12-02",
          netAmount: "100",
          vatAmount: "20",
          grossAmount: "120",
          documentBase64: Buffer.from("<Invoice>UBL</Invoice>").toString("base64"),
          documentContentType: "application/xml",
        }),
        { status: 200 }
      );
    }

    if (url.includes("/flows/flow-p1?docType=ReadableView")) {
      return new Response(Buffer.from(pdfB64, "base64"), {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      });
    }

    if (url.includes("/incoming-flows/flow-unknown")) {
      return new Response(
        JSON.stringify({
          flowId: "flow-unknown",
          supplierReference: "UNK-99",
          supplier: { name: "Autre Fournisseur" },
          billingSiteSiret: "99999999900011",
          issueDate: "2026-12-02",
          netAmount: "10",
          vatAmount: "2",
          grossAmount: "12",
        }),
        { status: 200 }
      );
    }

    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const summary = await runInboundInvoiceBatch({
    adminClient: admin,
    fetchImpl: fetchMock,
    getToken: async () => "jwt",
    allowProduction: "true",
    triggeredBy: "cron",
  });

  // Pagination sur 2 pages exécutée
  assert.deepEqual(cursorsSeen, [undefined, "page-2-cursor"]);
  assert.equal(summary.status, "partial_error");
  assert.equal(summary.invoicesFetched, 2);
  assert.equal(summary.invoicesCreated, 1);
  assert.equal(summary.errors.length, 1);
  assert.equal(summary.errors[0].id, "uid-ko");

  // comp-ok a avancé son curseur ; comp-ko a conservé son curseur intact pour reprise
  assert.equal(admin._state.companies[0].factpulse_last_inbound_sync_at, "2026-12-02T10:00:00Z");
  assert.equal(admin._state.companies[1].factpulse_last_inbound_sync_at, "2026-12-01T00:00:00Z");

  // Le flux UBL a enregistré à la fois le XML et la vue lisible PDF
  const inv = admin._state.invoices[0];
  assert.equal(inv.facturx_xml_url, "comp-ok/facturx-in/flow-p1.xml");
  assert.equal(inv.facturx_pdf_url, "comp-ok/facturx-in/flow-p1.pdf");
});

test("Séparation livre des recettes : une facture d'achat (purchase / received) n'est jamais une recette", async () => {
  const { isPurchaseInvoice, partitionSalesAndPurchases } = await import("../src/lib/invoiceFilters.ts");
  assert.equal(isPurchaseInvoice({ type: "purchase", pa_status: "received" }), true);
  assert.equal(isPurchaseInvoice({ type: "invoice", pa_status: "received" }), true);
  assert.equal(isPurchaseInvoice({ type: "invoice", pa_status: "accepted" }), false);
  assert.equal(isPurchaseInvoice({ type: "credit_note", pa_status: "none" }), false);

  const partitioned = partitionSalesAndPurchases([
    { id: "sale-1", type: "invoice", pa_status: "submitted" },
    { id: "buy-1", type: "purchase", pa_status: "received" },
    { id: "buy-2", type: "invoice", pa_status: "received" },
  ]);
  assert.deepEqual(partitioned.salesInvoices.map((i) => i.id), ["sale-1"]);
  assert.deepEqual(partitioned.purchaseInvoices.map((i) => i.id), ["buy-1", "buy-2"]);
});

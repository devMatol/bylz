import { useEffect, useState, useCallback, useRef, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Eye, Trash2 } from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { LineEditor } from "../components/documents/LineEditor";
import { DocumentPreview } from "../components/documents/DocumentPreview";
import { PreviewModal } from "../components/documents/PreviewModal";
import { PdfButton } from "../components/documents/PdfButton";
import { ClientModal } from "../components/documents/ClientModal";
import { ConfirmModal } from "../components/documents/ConfirmModal";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import {
  fetchQuote,
  saveQuote,
  deleteQuote,
  fetchClients,
  fetchCatalog,
  computeTotals,
  type LineInput,
  type DiscountType,
} from "../lib/api";
import { todayISO, addDaysISO } from "../lib/date";
import { formatAmount } from "../lib/utils";
import type { Client, CatalogItem, PaymentTerms } from "../types/database";

export function QuoteNewPage() {
  const [params] = useSearchParams();
  const id = params.get("id") || undefined;
  const { company } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const isEdit = !!id;

  const [clients, setClients] = useState<Client[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [clientId, setClientId] = useState("");
  const [issueDate, setIssueDate] = useState(todayISO());
  const [validityDate, setValidityDate] = useState(addDaysISO(todayISO(), 30));
  const [paymentTerms, setPaymentTerms] = useState<PaymentTerms>(
    company?.default_payment_terms || "30d"
  );
  const [note, setNote] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>(null);
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [lines, setLines] = useState<LineInput[]>([]);
  const [pending, setPending] = useState(false);
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [loading, setLoading] = useState(isEdit);

  const companyId = company?.id;
  const loadedKeyRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!companyId) return;
    const loadKey = `${companyId}:${id || "new"}`;
    if (loadedKeyRef.current === loadKey) return;
    loadedKeyRef.current = loadKey;
    try {
      const [cls, cat] = await Promise.all([
        fetchClients(companyId),
        fetchCatalog(companyId),
      ]);
      setClients(cls as Client[]);
      setCatalog(cat);
      if (isEdit && id) {
        const data = await fetchQuote(companyId, id);
        if (!data) {
          toast("Devis introuvable", "danger");
          navigate("/quotes");
          return;
        }
        if (data.quote.status !== "draft") {
          navigate(`/quotes/${id}`);
          return;
        }
        setClientId(data.quote.client_id);
        setIssueDate(data.quote.issue_date);
        setValidityDate(data.quote.validity_date || addDaysISO(todayISO(), 30));
        setPaymentTerms(data.quote.payment_terms);
        setNote(data.quote.note || "");
        setDiscountType(data.quote.discount_type ?? null);
        setDiscountValue(Number(data.quote.discount_value) || 0);
        setLines(
          data.lines.map((l) => ({
            id: l.id,
            catalog_item_id: l.catalog_item_id,
            description: l.description,
            quantity: Number(l.quantity),
            unit_price: Number(l.unit_price),
            nature: l.nature,
            position: l.position,
            vat_rate: l.vat_rate !== undefined && l.vat_rate !== null ? Number(l.vat_rate) : undefined,
            discount_type: l.discount_type ?? null,
            discount_value: Number(l.discount_value) || 0,
          }))
        );
      }
    } catch (err) {
      loadedKeyRef.current = null;
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setLoading(false);
    }
  }, [companyId, isEdit, id, navigate, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!company) return null;
  if (loading)
    return (
      <PageContainer title="Nouveau devis">
        <div>Chargement…</div>
      </PageContainer>
    );

  const totals = computeTotals(lines, company.vat_regime, {
    discount_type: discountType,
    discount_value: discountValue,
  });
  const selectedClient = clients.find((c) => c.id === clientId) || null;
  const canSubmit =
    clientId &&
    lines.length > 0 &&
    lines.every((l) => l.description && l.quantity > 0);

  async function submit(status: "draft" | "sent") {
    if (!company || !canSubmit) return;
    setPending(true);
    try {
      const saved = await saveQuote(company.id, {
        id: isEdit ? id : undefined,
        client_id: clientId,
        issue_date: issueDate,
        validity_date: validityDate,
        payment_terms: paymentTerms,
        note: note.trim() || null,
        discount_type: discountValue > 0 ? (discountType || "percent") : null,
        discount_value: discountValue > 0 ? discountValue : 0,
        lines: lines.map((l, i) => ({ ...l, position: i })),
        status,
      });
      toast(
        status === "sent" ? "Devis marqué comme envoyé (sans e-mail)" : "Brouillon enregistré",
        "success"
      );
      navigate(`/quotes/${saved.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (!company || !id) return;
    setPending(true);
    try {
      await deleteQuote(company.id, id);
      toast("Brouillon supprimé", "success");
      navigate("/quotes");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submit("draft");
  }

  const previewActions = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      leftIcon={<Eye className="w-4 h-4" />}
      onClick={() => setPreviewOpen(true)}
    >
      Aperçu
    </Button>
  );

  return (
    <PageContainer
      title={isEdit ? "Modifier le devis" : "Nouveau devis"}
      subtitle="Rédigez votre devis"
      actions={previewActions}
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-6 max-w-[880px] mx-auto w-full"
      >
        {/* Client */}
        <section className="border border-border rounded-card p-4 card-shadow">
          <h3 className="text-sm font-bold text-text mb-3">Client</h3>
          <div className="flex gap-2">
            <Select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="flex-1"
            >
              <option value="">Sélectionner un client…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="outline"
              size="md"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => setClientModalOpen(true)}
            >
              Nouveau
            </Button>
          </div>
        </section>

        {/* Lines */}
        <section className="border border-border rounded-card p-4 card-shadow">
          <h3 className="text-sm font-bold text-text mb-3">Lignes</h3>
          <LineEditor
            lines={lines}
            onChange={setLines}
            catalog={catalog}
            vatRegime={company.vat_regime}
          />
          {lines.length > 0 && (
            <div className="mt-4 pt-3 border-t border-border flex flex-col gap-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
                <span className="text-xs font-semibold text-muted uppercase tracking-wide">
                  Remise globale (sur total HT)
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={(discountType || "percent") === "percent" ? "100" : undefined}
                    value={discountValue === 0 ? "" : discountValue}
                    placeholder="0"
                    aria-label="Remise globale"
                    onChange={(e) => {
                      const v = Math.max(0, parseFloat(e.target.value) || 0);
                      setDiscountValue(v);
                      if (v > 0 && !discountType) setDiscountType("percent");
                      if (v === 0) setDiscountType(null);
                    }}
                    className="w-24 h-8 rounded bg-bg border border-border px-2 text-sm text-text text-right tabular-nums input-focus"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next: DiscountType = (discountType || "percent") === "percent" ? "amount" : "percent";
                      setDiscountType(next);
                    }}
                    className="h-8 px-2.5 rounded bg-surface-hover border border-border text-xs font-semibold text-text hover:border-primary/40 transition-colors"
                  >
                    {(discountType || "percent") === "percent" ? "%" : "€"}
                  </button>
                </div>
              </div>
              {(totals.line_discounts_ht !== 0 || totals.global_discount_ht !== 0) && (
                <div className="flex justify-between text-muted text-xs">
                  <span className="font-normal">Total HT avant remise</span>
                  <span className="tabular-nums">{totals.gross_ht.toFixed(2)} €</span>
                </div>
              )}
              {totals.line_discounts_ht !== 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-xs">
                  <span className="font-normal">Remises lignes</span>
                  <span className="tabular-nums">-{Math.abs(totals.line_discounts_ht).toFixed(2)} €</span>
                </div>
              )}
              {totals.global_discount_ht !== 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-xs">
                  <span className="font-normal">
                    Remise globale
                    {totals.global_discount_type === "percent" ? ` (${totals.global_discount_value}%)` : ""}
                  </span>
                  <span className="tabular-nums">-{Math.abs(totals.global_discount_ht).toFixed(2)} €</span>
                </div>
              )}
              <div className="flex justify-between text-muted">
                <span className="font-normal">
                  {totals.total_discount_ht !== 0 ? "Total HT après remise" : "Total HT"}
                </span>
                <span className="tabular-nums">{totals.total_ht.toFixed(2)} €</span>
              </div>
              {company.vat_regime !== "franchise" && (
                <div className="flex justify-between text-muted">
                  <span className="font-normal">TVA</span>
                  <span className="tabular-nums">{totals.total_vat.toFixed(2)} €</span>
                </div>
              )}
              <div className="flex justify-between items-center border-t-2 border-border pt-2 mt-0.5">
                <span className="font-bold text-text">Total TTC</span>
                <span
                  className="text-lg font-bold tabular-nums"
                  style={{ color: company.accent_color }}
                >
                  {totals.total_ttc.toFixed(2)} €
                </span>
              </div>
              {company.vat_regime === "franchise" && (
                <p className="text-xs text-muted mt-0.5">
                  TVA non applicable, art. 293 B du CGI
                </p>
              )}
            </div>
          )}
          {lines.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border flex flex-col gap-1.5 text-sm">
              <div className="flex justify-between text-muted">
                <span className="font-normal">Total HT</span>
                <span className="tabular-nums">
                  {totals.total_ht.toFixed(2)} €
                </span>
              </div>
              {company.vat_regime !== "franchise" && (
                <div className="flex justify-between text-muted">
                  <span className="font-normal">TVA</span>
                  <span className="tabular-nums">
                    {totals.total_vat.toFixed(2)} €
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center border-t-2 border-border pt-2 mt-0.5">
                <span className="font-bold text-text">Total TTC</span>
                <span
                  className="text-lg font-bold tabular-nums"
                  style={{ color: company.accent_color }}
                >
                  {totals.total_ttc.toFixed(2)} €
                </span>
              </div>
              {company.vat_regime === "franchise" && (
                <p className="text-xs text-muted mt-0.5">
                  TVA non applicable, art. 293 B du CGI
                </p>
              )}
            </div>
          )}
        </section>

        {/* Details */}
        <section className="border border-border rounded-card p-4 flex flex-col gap-3 card-shadow">
          <h3 className="text-sm font-bold text-text">Détails</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Date d'émission"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              required
            />
            <Input
              label="Valide jusqu'au"
              type="date"
              value={validityDate}
              onChange={(e) => setValidityDate(e.target.value)}
            />
          </div>
          <Select
            label="Conditions de règlement"
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value as PaymentTerms)}
          >
            <option value="on_receipt">À réception</option>
            <option value="30d">30 jours</option>
            <option value="60d">60 jours</option>
          </Select>
          <div>
            <label className="text-sm font-semibold text-text mb-1.5 block">
              Note (optionnel)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Note pour le client…"
              className="w-full rounded bg-bg border border-border px-3 py-2 text-sm text-text placeholder:text-muted focus:border-primary resize-none"
            />
          </div>
        </section>

        {/* Spacer for sticky bar */}
        <div className="h-36 md:h-24" />
      </form>

      {/* Sticky summary bar */}
      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 md:left-[280px] z-20 border-t border-border px-4 md:px-10 py-3 flex items-center justify-between gap-4" style={{ backgroundColor: "var(--bg)", backdropFilter: "blur(8px)" }}>
        <div className="flex items-center gap-3 min-w-0">
          {isEdit && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<Trash2 className="w-4 h-4" />}
              loading={pending}
              onClick={() => setDeleteOpen(true)}
              className="text-danger hover:bg-danger/10"
            >
              Supprimer
            </Button>
          )}
          <span className="text-sm text-muted tabular-nums">
            {lines.length} ligne{lines.length > 1 ? "s" : ""} · Total TTC{" "}
            <span className="font-bold text-text">
              {formatAmount(totals.total_ttc)}
            </span>
          </span>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={pending}
            disabled={!canSubmit}
            onClick={() => void submit("draft")}
          >
            <span className="hidden sm:inline">Enregistrer le brouillon</span>
            <span className="sm:hidden">Enregistrer</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={pending}
            disabled={!canSubmit}
            onClick={() => void submit("sent")}
          >
            <span className="hidden sm:inline">Marquer comme envoyé</span>
            <span className="sm:hidden">Marquer envoyé</span>
          </Button>
        </div>
      </div>

      {/* Preview modal */}
      <PreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        footer={
          isEdit ? (
            <PdfButton
              documentType="quote"
              documentId={id!}
              size="md"
              variant="primary"
            />
          ) : undefined
        }
      >
        <DocumentPreview
          company={company}
          client={selectedClient}
          documentType="quote"
          number={isEdit && id ? "DEV-" : "DEV-"}
          issueDate={issueDate}
          validityDate={validityDate}
          paymentTerms={paymentTerms}
          note={note.trim() || null}
          lines={lines}
          discountType={discountValue > 0 ? (discountType || "percent") : null}
          discountValue={discountValue}
          totalHt={totals.total_ht}
          totalVat={totals.total_vat}
          totalTtc={totals.total_ttc}
        />
      </PreviewModal>

      <ClientModal
        open={clientModalOpen}
        onClose={() => setClientModalOpen(false)}
        companyId={company.id}
        onSaved={(c) => {
          setClients((prev) => (prev.some((x) => x.id === c.id) ? prev : [...prev, c]));
          setClientId(c.id);
        }}
      />

      <ConfirmModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Supprimer ce brouillon ?"
        message={`Cette action est définitive. ${selectedClient ? `Client : ${selectedClient.name}. ` : ""}Montant : ${formatAmount(totals.total_ttc)}.`}
        confirmLabel="Supprimer"
        danger
      />
    </PageContainer>
  );
}

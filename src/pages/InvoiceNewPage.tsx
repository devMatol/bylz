import { useEffect, useState, useCallback, useRef, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Eye, Trash2, AlertTriangle, Receipt } from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { DecimalInput } from "../components/ui/DecimalInput";
import { Select } from "../components/ui/Select";
import { LineEditor } from "../components/documents/LineEditor";
import { DocumentPreview } from "../components/documents/DocumentPreview";
import { PreviewModal } from "../components/documents/PreviewModal";
import { PdfButton } from "../components/documents/PdfButton";
import { ClientModal } from "../components/documents/ClientModal";
import { ConfirmModal } from "../components/documents/ConfirmModal";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import { canUseFeature, countEmittedInvoicesThisMonth, getPlanLimits } from "../lib/planLimits";
import { UpgradeModal } from "../components/shared/UpgradeModal";
import {
  fetchInvoice,
  saveInvoice,
  emitInvoice,
  deleteInvoice,
  fetchClients,
  fetchCatalog,
  computeTotals,
  isItemLine,
  normalizeLineType,
  type LineInput,
  type DiscountType,
} from "../lib/api";
import { todayISO, paymentTermsToDate, isValidDate } from "../lib/date";
import { formatAmount } from "../lib/utils";
import { trackInvoiceEmitted, trackFirstInvoice } from "../lib/analytics";
import type { Client, CatalogItem, PaymentTerms } from "../types/database";

export function InvoiceNewPage() {
  const [params] = useSearchParams();
  const id = params.get("id") || undefined;
  const { company, profile } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const isEdit = !!id;

  const [clients, setClients] = useState<Client[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [clientId, setClientId] = useState("");
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(
    paymentTermsToDate(todayISO(), company?.default_payment_terms || "30d")
  );
  const [paymentTerms, setPaymentTerms] = useState<PaymentTerms>(
    company?.default_payment_terms || "30d"
  );
  const [note, setNote] = useState("");
  const [footerNote, setFooterNote] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>(null);
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [lines, setLines] = useState<LineInput[]>([]);
  const [pending, setPending] = useState(false);
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [emitOpen, setEmitOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [invoiceType, setInvoiceType] = useState<"invoice" | "credit_note">("invoice");

  const [dismissedHistory, setDismissedHistory] = useState(() => {
    return localStorage.getItem("bylz-dismiss-history-banner") === "true";
  });

  const handleDismissHistory = () => {
    localStorage.setItem("bylz-dismiss-history-banner", "true");
    setDismissedHistory(true);
  };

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
        const data = await fetchInvoice(companyId, id);
        if (!data) {
          toast("Facture introuvable", "danger");
          navigate("/invoices");
          return;
        }
        if (data.invoice.status !== "draft") {
          navigate(`/invoices/${id}`);
          return;
        }
        setClientId(data.invoice.client_id || "");
        setIssueDate(data.invoice.issue_date);
        setDueDate(data.invoice.due_date);
        setPaymentTerms(data.invoice.payment_terms);
        setNote(data.invoice.note || "");
        setFooterNote(data.invoice.footer_note || "");
        setDiscountType(data.invoice.discount_type ?? null);
        setDiscountValue(Number(data.invoice.discount_value) || 0);
        setInvoiceType(data.invoice.type === "credit_note" ? "credit_note" : "invoice");
        setLines(
          data.lines.map((l) => {
            const lineType = normalizeLineType(l.line_type);
            return {
              id: l.id,
              catalog_item_id: l.catalog_item_id,
              line_type: lineType,
              description: l.description,
              quantity: lineType === "item" ? Number(l.quantity) : 0,
              unit_price: lineType === "item" ? Number(l.unit_price) : 0,
              nature: l.nature,
              position: l.position,
              vat_rate: l.vat_rate !== undefined && l.vat_rate !== null ? Number(l.vat_rate) : undefined,
              discount_type: l.discount_type ?? null,
              discount_value: Number(l.discount_value) || 0,
            };
          })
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

  // recompute due date when issue date or terms change (only if issue date is valid)
  useEffect(() => {
    if (!isValidDate(issueDate)) return;
    setDueDate(paymentTermsToDate(issueDate, paymentTerms));
  }, [issueDate, paymentTerms]);

  // Support guest draft import (quand aucun client n'a été inséré en base)
  useEffect(() => {
    if (!isEdit && params.get("from_draft") === "true") {
      const stored = localStorage.getItem("bylz-guest-draft");
      if (stored) {
        try {
          const draft = JSON.parse(stored);
          if (Array.isArray(draft.lines) && draft.lines.length > 0) {
            setLines(
              draft.lines
                .filter((l: any) => l && typeof l.description === "string" && l.description.trim() !== "" && Number(l.quantity) > 0 && Number(l.unitPrice) >= 0)
                .map((l: any, i: number) => ({
                  description: l.description.trim(),
                  quantity: Number(l.quantity),
                  unit_price: Number(l.unitPrice),
                  discount_type: l.discount_type ?? null,
                  discount_value: Number(l.discount_value) || 0,
                  nature: l.nature === "goods" ? "goods" : "service",
                  position: i,
                }))
            );
          }
          if (draft.discount_type && Number(draft.discount_value) > 0) {
            setDiscountType(draft.discount_type);
            setDiscountValue(Number(draft.discount_value));
          }
          if (draft.note) {
            setNote(draft.note);
          }
          if (draft.paymentTerms) {
            setPaymentTerms(draft.paymentTerms);
          }
        } catch (e) {
          console.error("Erreur lors de la récupération du brouillon invité :", e);
        } finally {
          localStorage.removeItem("bylz-guest-draft");
        }
      }
    }
  }, [isEdit, params]);

  if (!company) return null;
  if (loading)
    return (
      <PageContainer title="Nouvelle facture">
        <div>Chargement…</div>
      </PageContainer>
    );

  const totals = computeTotals(lines, company.vat_regime, {
    discount_type: discountType,
    discount_value: discountValue,
  });
  const selectedClient = clients.find((c) => c.id === clientId) || null;
  const isCreditNote = invoiceType === "credit_note";
  const itemLinesCount = lines.filter(isItemLine).length;
  const linesValid =
    itemLinesCount > 0 &&
    lines.every((l) =>
      isItemLine(l)
        ? l.description.trim() && l.quantity > 0 && (isCreditNote || l.unit_price >= 0)
        : l.description.trim().length > 0
    );
  const datesValid = isValidDate(issueDate) && isValidDate(dueDate);
  const canSubmit = !!clientId && linesValid && datesValid;

  async function saveDraft() {
    if (!company || !canSubmit) return;
    setPending(true);
    try {
      const saved = await saveInvoice(company.id, {
        id: isEdit ? id : undefined,
        client_id: clientId,
        issue_date: issueDate,
        due_date: dueDate,
        payment_terms: paymentTerms,
        note: note.trim() || null,
        footer_note: footerNote.trim() || null,
        discount_type: discountValue > 0 ? (discountType || "percent") : null,
        discount_value: discountValue > 0 ? discountValue : 0,
        lines: lines.map((l, i) => ({ ...l, position: i })),
      });
      toast("Brouillon enregistré", "success");
      navigate(`/invoices/${saved.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleEmit() {
    if (!company || !canSubmit) return;
    const limits = getPlanLimits(profile?.plan);
    if (limits.invoicesPerMonth !== null) {
      const count = await countEmittedInvoicesThisMonth(company.id);
      if (count >= limits.invoicesPerMonth) {
        setEmitOpen(false);
        setUpgradeModalOpen(true);
        return;
      }
    }
    setPending(true);
    try {
      let invoiceId = id;
      const globalDiscPayload = {
        discount_type: discountValue > 0 ? (discountType || "percent") : null,
        discount_value: discountValue > 0 ? discountValue : 0,
      };
      if (!invoiceId) {
        const saved = await saveInvoice(company.id, {
          id: undefined,
          client_id: clientId,
          issue_date: issueDate,
          due_date: dueDate,
          payment_terms: paymentTerms,
          note: note.trim() || null,
          footer_note: footerNote.trim() || null,
          ...globalDiscPayload,
          lines: lines.map((l, i) => ({ ...l, position: i })),
        });
        invoiceId = saved.id;
      } else {
        await saveInvoice(company.id, {
          id,
          client_id: clientId,
          issue_date: issueDate,
          due_date: dueDate,
          payment_terms: paymentTerms,
          note: note.trim() || null,
          footer_note: footerNote.trim() || null,
          ...globalDiscPayload,
          lines: lines.map((l, i) => ({ ...l, position: i })),
        });
      }
      const emitted = await emitInvoice(company.id, invoiceId);
      const pastCount = await countEmittedInvoicesThisMonth(company.id);
      if (pastCount <= 1) {
        trackFirstInvoice(emitted.id, emitted.total_ttc || 0);
      }
      trackInvoiceEmitted(emitted.id, emitted.total_ttc || 0);
      toast(`Facture validée : ${emitted.number}`, "success");
      navigate(`/invoices/${emitted.id}`);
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
      await deleteInvoice(company.id, id);
      toast("Brouillon supprimé", "success");
      navigate("/invoices");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void saveDraft();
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

  const isProfileIncomplete = !company?.siret || !company?.address;

  return (
    <PageContainer
      title={isEdit ? "Modifier la facture" : "Nouvelle facture"}
      subtitle="Rédigez votre facture"
      actions={previewActions}
    >
      {(params.get("notice") === "client_check" || params.get("from_draft") === "true") && (
        <div
          role="status"
          className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 flex items-center gap-3 text-sm font-medium max-w-[880px] mx-auto w-full"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Choisissez ou complétez le client avant d'émettre</span>
        </div>
      )}
      {params.get("notice") === "vat_defaulted" && (
        <div
          role="status"
          className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 flex items-center gap-3 text-sm font-medium max-w-[880px] mx-auto w-full"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Taux de TVA repris par défaut (20 %) depuis cet ancien devis : vérifiez les taux avant de valider la facture.</span>
        </div>
      )}
      {isProfileIncomplete && (
        <div className="mb-6 p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 max-w-[880px] mx-auto w-full">
          <div className="flex items-center space-x-3">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 animate-pulse text-amber-500" />
            <div>
              <p className="font-semibold text-sm">Profil de l'entreprise incomplet</p>
              <p className="text-xs opacity-90 text-muted">
                Renseignez votre SIRET et votre adresse pour que vos factures comportent toutes les mentions obligatoires.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/onboarding?mode=complete")}
            className="w-full sm:w-auto text-xs whitespace-nowrap bg-surface text-text border border-border px-3 h-8 rounded-pill font-semibold hover:bg-surface-hover transition-colors"
          >
            Compléter mon profil
          </button>
        </div>
      )}



      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-6 max-w-[960px] mx-auto w-full"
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

        {/* Note du haut */}
        <section className="border border-border rounded-card p-4 card-shadow">
          <label className="text-sm font-bold text-text mb-2 block">
            Note (haut du document, optionnel)
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Note affichée avant le tableau des lignes (ex. véhicule, référence chantier…)"
            className="w-full rounded bg-bg border border-border px-3 py-2 text-sm text-text placeholder:text-muted focus:border-primary resize-none"
          />
        </section>

        {/* Lines */}
        <section className="border border-border rounded-card p-4 card-shadow">
          <h3 className="text-sm font-bold text-text mb-3">Lignes</h3>
          <LineEditor
            lines={lines}
            onChange={setLines}
            catalog={catalog}
            allowNegativePrice={isCreditNote}
            vatRegime={company.vat_regime}
          />
          {lines.length > 0 && (
            <div className="mt-4 pt-3 border-t border-border flex flex-col gap-2 text-sm">
              {/* Remise globale */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
                <span className="text-xs font-semibold text-muted uppercase tracking-wide">
                  Remise globale (sur total HT)
                </span>
                <div className="flex items-center gap-1.5">
                  <DecimalInput
                    min={0}
                    max={(discountType || "percent") === "percent" ? 100 : undefined}
                    emptyWhenZero
                    value={discountValue}
                    placeholder="0"
                    aria-label="Remise globale"
                    onValueChange={(v) => {
                      const clamped = Math.max(0, v);
                      setDiscountValue(clamped);
                      if (clamped > 0 && !discountType) setDiscountType("percent");
                      if (clamped === 0) setDiscountType(null);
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
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-xs font-medium">
                  <span>
                    Remise
                    {totals.global_discount_type === "percent" ? ` (${totals.global_discount_value}%)` : ""}
                  </span>
                  <span className="tabular-nums">-{Math.abs(totals.global_discount_ht).toFixed(2)} €</span>
                </div>
              )}
              <div className="flex justify-between text-muted">
                <span className="font-normal">
                  {totals.total_discount_ht !== 0 ? "Total HT après remise" : "Total HT"}
                </span>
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

        {/* Note de bas de document */}
        <section className="border border-border rounded-card p-4 card-shadow">
          <label className="text-sm font-bold text-text mb-2 block">
            Note de bas de document (optionnel)
          </label>
          <textarea
            value={footerNote}
            onChange={(e) => setFooterNote(e.target.value)}
            rows={3}
            placeholder="Note affichée sous les totaux, avant les conditions de règlement…"
            className="w-full rounded bg-bg border border-border px-3 py-2 text-sm text-text placeholder:text-muted focus:border-primary resize-none"
          />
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
              label="Échéance"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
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
        </section>

        {/* Spacer for sticky bar */}
        <div className="h-36 md:h-24" />
      </form>

      {/* Sticky summary bar */}
      <div className="fixed bottom-0 left-0 right-0 md:left-[280px] z-30 border-t border-border px-4 md:px-10 py-3 flex items-center justify-between gap-4" style={{ backgroundColor: "var(--bg)", backdropFilter: "blur(8px)" }}>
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
            {itemLinesCount} ligne{itemLinesCount > 1 ? "s" : ""} · Total TTC{" "}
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
            onClick={() => void saveDraft()}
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
            onClick={() => setEmitOpen(true)}
          >
            <span className="hidden sm:inline">
              {isCreditNote ? "Valider l'avoir" : "Valider la facture"}
            </span>
            <span className="sm:hidden">Valider</span>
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
              documentType="invoice"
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
          documentType="invoice"
          number={isEdit && id ? "FAC-" : "FAC-"}
          issueDate={issueDate}
          dueDate={dueDate}
          paymentTerms={paymentTerms}
          note={note.trim() || null}
          footerNote={footerNote.trim() || null}
          lines={lines}
          isCreditNote={isCreditNote}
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
        open={emitOpen}
        onClose={() => setEmitOpen(false)}
        onConfirm={handleEmit}
        title={isCreditNote ? "Valider l'avoir" : "Valider la facture"}
        message="Cette action attribue le numéro définitif et fige le document sans envoyer d'e-mail au client. Une fois validé, il ne pourra plus être modifié (seulement annulé par un avoir). Vous pourrez l'envoyer par e-mail séparément ensuite."
        confirmLabel="Valider sans envoyer"
        danger={false}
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
      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature="invoices"
      />
    </PageContainer>
  );
}

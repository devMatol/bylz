import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import {
  FileText,
  Bell,
  Send,
  Check,
  Mail,
  Link2,
  Trash2,
  Bot,
  User,
  Clock,
  AlertTriangle,
  Download,
  Globe,
} from "lucide-react";
import { PageContainer } from "../components/layout/PageContainer";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { Modal } from "../components/ui/Modal";
import { ConfirmModal } from "../components/documents/ConfirmModal";
import { ReminderModal } from "../components/documents/ReminderModal";
import { StatusBadge } from "../components/shared/StatusBadge";
import { DocumentPreview } from "../components/documents/DocumentPreview";
import { sendPaymentReceiptEmail } from "../lib/emailNotifier";
import { PdfButton } from "../components/documents/PdfButton";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/ui/Toast";
import { supabase } from "../lib/supabase";
import {
  fetchInvoice,
  markInvoicePaid,
  createCreditNote,
  emitInvoice,
  fetchInvoiceReminders,
  sendInvoiceReminder,
  sendDocumentByEmail,
  deleteInvoice,
  toggleInvoiceAutoReminders,
  isPurchaseInvoice,
} from "../lib/api";
import { formatDateLong, todayISO, isValidDate } from "../lib/date";
import { formatAmount, cn } from "../lib/utils";
import { parseDecimalInput, sanitizeDecimalInput } from "../lib/decimal";
import { trackInvoiceEmitted } from "../lib/analytics";
import { parseISO, differenceInCalendarDays } from "date-fns";
import { fr } from "date-fns/locale";
import { format } from "date-fns";
import type { Invoice, InvoiceLine, Client, PaymentMethod, InvoiceReminder } from "../types/database";
import { canUseFeature, countEmittedInvoicesThisMonth, getPlanLimits } from "../lib/planLimits";
import { UpgradeModal } from "../components/shared/UpgradeModal";
import { Copy, CheckCircle2 } from "lucide-react";
import { PaTimeline } from "../components/documents/PaTimeline";

export function InvoiceDetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { company, profile, user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState<{
    invoice: Invoice;
    lines: InvoiceLine[];
    client: Client | null;
    linkedCreditNotes: { id: string; number: string }[];
    sourceInvoice: { id: string; number: string } | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const [reminders, setReminders] = useState<InvoiceReminder[]>([]);
  const [remindSubject, setRemindSubject] = useState("");
  const [remindBody, setRemindBody] = useState("");
  const [remindError, setRemindError] = useState<string | null>(null);

  const [payDate, setPayDate] = useState(todayISO());
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("transfer");
  const [cnOpen, setCnOpen] = useState(false);
  const [cnMode, setCnMode] = useState<"total" | "partial">("total");
  const [emitOpen, setEmitOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState<"invoices" | "reminders" | "paymentLinks">("invoices");

  const load = useCallback(async () => {
    if (!company || !id) return;
    try {
      const d = await fetchInvoice(company.id, id);
      setData(d);
      if (d) {
        setPayAmount(String(Number(d.invoice.total_ttc)));
        const rems = await fetchInvoiceReminders(company.id, id);
        setReminders(rems);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setLoading(false);
    }
  }, [company, id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!company) return null;
  if (loading || !data)
    return (
      <PageContainer title="Facture">
        <Skeleton height="20rem" />
      </PageContainer>
    );

  const { invoice, lines, client } = data;
  const isDraft = invoice.status === "draft";
  const isPendingOrLate = invoice.status === "pending" || invoice.status === "late" || invoice.status === "partially_paid";
  const isCreditNote = invoice.type === "credit_note";
  const isPurchase = isPurchaseInvoice(invoice);
  const displayParty: Client | null = client || (isPurchase && invoice.supplier_name
    ? ({
        id: "supplier-inbound",
        company_id: invoice.company_id,
        name: invoice.supplier_name,
        type: "b2b",
        siren: invoice.supplier_siren || null,
        siret: invoice.supplier_siret || null,
        vat_number: invoice.supplier_vat_number || null,
        email: null,
        address: null,
        created_at: invoice.created_at,
      } as Client)
    : null);

  async function openStorageDocument(pathOrUrl: string, fallbackError: string) {
    try {
      let url = pathOrUrl;
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        const { data: signed, error: signErr } = await supabase.storage
          .from("documents")
          .createSignedUrl(url, 3600);
        if (signErr || !signed?.signedUrl) {
          throw new Error(signErr?.message || "Impossible de générer le lien");
        }
        url = signed.signedUrl;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      toast(e.message || fallbackError, "danger");
    }
  }

  function computeDaysLate(): number {
    const due = parseISO(invoice.due_date);
    const today = new Date();
    return today > due ? differenceInCalendarDays(today, due) : 0;
  }

  function buildReminderTemplate(): { subject: string; body: string } {
    if (!company) return { subject: "", body: "" };
    const daysLate = computeDaysLate();
    const clientName = client?.name || "client";
    const remaining = Math.max(0, Number(invoice.total_ttc) - (Number(invoice.paid_amount) || 0));
    const amount = formatAmount(invoice.status === "partially_paid" && remaining > 0 ? remaining : Number(invoice.total_ttc));
    const dueDate = formatDateLong(invoice.due_date);
    const invoiceNumber = invoice.number;

    if (daysLate <= 0 || daysLate < 7) {
      return {
        subject: `Rappel : facture ${invoiceNumber} à régler`,
        body: `Bonjour ${clientName},\n\nJe me permets de vous rappeler que la facture ${invoiceNumber} d'un montant de ${amount}, échéance du ${dueDate}, est en attente de règlement.\n\nMerci de bien vouloir procéder au paiement dans les meilleurs délais.\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
      };
    }
    if (daysLate <= 30) {
      return {
        subject: `Relance : facture ${invoiceNumber} (échéance dépassée)`,
        body: `Bonjour ${clientName},\n\nSauf erreur de ma part, la facture ${invoiceNumber} d'un montant de ${amount}, dont l'échéance était fixée au ${dueDate}, n'a pas encore été réglée (soit ${daysLate} jours de retard).\n\nJe vous remercie de bien vouloir procéder au règlement dès réception de ce courriel.\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
      };
    }
    return {
      subject: `Mise en demeure : facture ${invoiceNumber} (${daysLate} jours de retard)`,
      body: `Bonjour ${clientName},\n\nMalgré plusieurs relances, la facture ${invoiceNumber} d'un montant de ${amount}, dont l'échéance était fixée au ${dueDate}, reste impayée à ce jour (${daysLate} jours de retard).\n\nJe vous informe que des pénalités de retard sont applicables conformément aux conditions de vente. Une indemnité forfaitaire de 40€ pour frais de recouvrement est également due en application de l'article L441-10 du Code de commerce.\n\nJe vous demande par conséquent de procéder au règlement de cette facture dans un délai de 8 jours.\n\nÀ défaut, je me verrai contraint d'engager les poursuites nécessaires.\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
    };
  }

  async function handlePay() {
    if (!company || !invoice) return;
    const parsedAmount = parseDecimalInput(payAmount, { min: 0.01 });
    if (parsedAmount === null || parsedAmount <= 0) {
      toast("Montant encaissé invalide", "danger");
      return;
    }
    setBusy(true);
    try {
      await markInvoicePaid(company.id, invoice.id, {
        paid_at: isValidDate(payDate) ? parseISO(payDate).toISOString() : new Date().toISOString(),
        amount: parsedAmount,
        method: payMethod,
      });
      toast(isPurchase ? "Facture d'achat marquée comme réglée" : "Facture marquée comme payée", "success");
      if (!isPurchase && client?.email) {
        void sendPaymentReceiptEmail({
          clientEmail: client.email,
          clientName: client.name,
          invoiceNumber: invoice.number,
          amountTtc: Number(invoice.total_ttc),
          companyName: company?.commercial_name || company?.legal_name || "Entreprise",
          vendorEmail: user?.email || undefined,
          logoUrl: company?.logo_url || undefined,
          documentId: invoice.id,
        });
      }
      setPayOpen(false);
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreditNote() {
    if (!company || !invoice) return;
    setBusy(true);
    try {
      const cn = await createCreditNote(company.id, invoice.id);
      if (cnMode === "total") {
        const emitted = await emitInvoice(company.id, cn.id);
        toast(`Avoir créé et validé : ${emitted.number}`, "success");
        if (client?.email) {
          try {
            const amount = formatAmount(Number(emitted.total_ttc));
            await sendDocumentByEmail("invoice", emitted.id, client.email, {
              subject: `Avoir ${emitted.number} : ${company.commercial_name || company.legal_name}`,
              body: `Bonjour ${client.name},\n\nVeuillez trouver ci-joint votre avoir ${emitted.number} d'un montant de ${amount}.\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
            });
            toast("Avoir envoyé par email au client", "info");
          } catch (err) {
            toast(err instanceof Error ? `Email non envoyé : ${err.message}` : "Email non envoyé", "danger");
          }
        }
        setCnOpen(false);
        void load();
      } else {
        toast("Avoir créé (brouillon) : modifiez les lignes puis validez", "success");
        setCnOpen(false);
        navigate(`/invoices/new?id=${cn.id}`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!company || !invoice) return;
    setBusy(true);
    try {
      await deleteInvoice(company.id, invoice.id);
      toast("Brouillon supprimé", "success");
      navigate("/invoices");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function handleEmit() {
    if (!company || !invoice) return;
    const limits = getPlanLimits(profile?.plan);
    if (limits.invoicesPerMonth !== null) {
      const count = await countEmittedInvoicesThisMonth(company.id);
      if (count >= limits.invoicesPerMonth) {
        setUpgradeFeature("invoices");
        setUpgradeModalOpen(true);
        return;
      }
    }
    setBusy(true);
    try {
      const emitted = await emitInvoice(company.id, invoice.id);
      trackInvoiceEmitted(emitted.id, Number(emitted.total_ttc) || 0);
      toast(
        `${isCreditNote ? "Avoir" : "Facture"} validé${isCreditNote ? "" : "e"} : ${emitted.number} (aucun e-mail envoyé)`,
        "success"
      );
      setEmitOpen(false);
      void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erreur", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendByEmail() {
    if (!company || !invoice) return;
    if (!client?.email) {
      toast("Ce client n'a pas d'adresse e-mail renseignée.", "warning");
      return;
    }
    setBusy(true);
    try {
      const amount = formatAmount(Number(invoice.total_ttc));
      await sendDocumentByEmail("invoice", invoice.id, client.email, {
        subject: `${isCreditNote ? "Avoir" : "Facture"} ${invoice.number} : ${company.commercial_name || company.legal_name}`,
        body: `Bonjour ${client.name},\n\nVeuillez trouver ci-joint ${isCreditNote ? "votre avoir" : "votre facture"} ${invoice.number} d'un montant de ${amount}.\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
      });
      toast("Document envoyé par e-mail au client", "success");
    } catch (err) {
      toast(err instanceof Error ? `E-mail non envoyé : ${err.message}` : "E-mail non envoyé", "danger");
    } finally {
      setBusy(false);
    }
  }

  function openRemind() {
    if (!canUseFeature(profile?.plan, "manualReminders")) {
      setUpgradeFeature("reminders");
      setUpgradeModalOpen(true);
      return;
    }
    const tpl = buildReminderTemplate();
    setRemindSubject(tpl.subject);
    setRemindBody(tpl.body);
    setRemindError(null);
    setRemindOpen(true);
  }

  async function handleSendReminder() {
    if (!company || !invoice) return;
    setBusy(true);
    setRemindError(null);
    try {
      await sendInvoiceReminder(
        company.id,
        invoice.id,
        { number: invoice.number, due_date: invoice.due_date, total_ttc: Number(invoice.total_ttc) },
        client ? { email: client.email, name: client.name } : null,
        { subject: remindSubject, body: remindBody }
      );
      toast("Relance envoyée", "success");
      setRemindOpen(false);
      void load();
    } catch (err) {
      setRemindError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  const heroAction = isDraft ? (
    <Button
      type="button"
      variant="primary"
      size="md"
      leftIcon={<Check className="w-4 h-4" />}
      onClick={() => setEmitOpen(true)}
      loading={busy}
      className="w-full"
    >
      <span className="hidden sm:inline">{isCreditNote ? "Valider l'avoir" : "Valider la facture"}</span>
      <span className="sm:hidden">Valider</span>
    </Button>
  ) : isPendingOrLate && !isCreditNote ? (
    <Button
      type="button"
      variant="primary"
      size="md"
      leftIcon={<Check className="w-4 h-4" />}
      onClick={() => {
        setPayDate(todayISO());
        const remaining = Math.max(0, Number(invoice.total_ttc) - (Number(invoice.paid_amount) || 0));
        setPayAmount(String(remaining > 0 ? remaining : Number(invoice.total_ttc)));
        setPayOpen(true);
      }}
      disabled={busy}
      className="w-full"
    >
      {invoice.status === "partially_paid" ? "Enregistrer un paiement" : "Marquer comme payée"}
    </Button>
  ) : null;

  return (
    <PageContainer
      title={`${isPurchase ? "Facture reçue" : "Facture"} ${invoice.number.startsWith("DRAFT-") ? "Brouillon" : invoice.number}`}
      subtitle={displayParty?.name || ""}
    >
      {searchParams.get("notice") === "client_check" && (
        <div
          role="status"
          className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 flex items-center gap-3 text-sm font-medium w-full"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Choisissez ou complétez le client avant d'émettre</span>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-6 items-start">
        {/* Document */}
        <div className="mx-auto w-full" style={{ maxWidth: "640px" }}>
          <DocumentPreview
            company={company}
            client={displayParty}
            documentType="invoice"
            number={invoice.number}
            issueDate={invoice.issue_date}
            dueDate={invoice.due_date}
            paymentTerms={invoice.payment_terms}
            note={invoice.note}
            footerNote={invoice.footer_note}
            lines={lines}
            discountType={invoice.discount_type ?? null}
            discountValue={Number(invoice.discount_value) || 0}
            totalHt={Number(invoice.total_ht)}
            totalVat={Number(invoice.total_vat)}
            totalTtc={Number(invoice.total_ttc)}
            isCreditNote={isCreditNote}
          />
        </div>

        {/* Sidebar */}
        <div className="flex flex-col gap-4">
          {/* Inbound PDP Received Banner */}
          {isPurchase && (
            <div className="p-3.5 rounded-card bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs space-y-2 shadow-xs">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                <span>Facture fournisseur reçue par voie électronique</span>
              </div>
              <div className="space-y-1 text-[11px] leading-relaxed">
                {displayParty?.name && (
                  <p>
                    <span className="font-semibold">Fournisseur :</span> {displayParty.name}
                    {invoice.supplier_siret ? ` (SIRET ${invoice.supplier_siret})` : invoice.supplier_siren ? ` (SIREN ${invoice.supplier_siren})` : ""}
                  </p>
                )}
                {invoice.source_format && (
                  <p>
                    <span className="font-semibold">Format source :</span> {invoice.source_format}
                  </p>
                )}
              </div>
              {invoice.factpulse_ref && (
                <p className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-950/10 dark:bg-emerald-950/40 p-1.5 rounded border border-emerald-500/20 break-all">
                  Réf. FactPulse : {invoice.factpulse_ref}
                </p>
              )}
            </div>
          )}

          <div className="border border-border rounded-card p-4 card-shadow">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-muted uppercase tracking-wide">
                Statut
              </span>
              <StatusBadge status={invoice.status} />
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <Row label="Validée le" value={formatDateLong(invoice.issue_date)} />
              <Row label="Échéance" value={formatDateLong(invoice.due_date)} />
              {invoice.paid_at && (
                <Row label="Payée le" value={formatDateLong(invoice.paid_at)} />
              )}
              {invoice.paid_amount != null && (
                <Row
                  label="Montant payé"
                  value={`${Number(invoice.paid_amount).toFixed(2)} €`}
                />
              )}
            </div>
          </div>

          {/* FactPulse PA Transmission Timeline Card (Sortant B2B Uniquement) */}
          {!isPurchase && client && (
            <PaTimeline invoice={invoice} isB2b={client.type === "b2b"} onRefresh={load} />
          )}

          {/* Actions card */}
          <div className="border border-border rounded-card p-4 card-shadow flex flex-col gap-2">
            <span className="text-xs font-semibold text-muted uppercase tracking-wide mb-1">
              Actions
            </span>
            {heroAction && <div className="pb-2 mb-1 border-b border-border">{heroAction}</div>}

            {/* Public Link Sharing Actions (ventes uniquement) */}
            {!isPurchase && (
            <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 space-y-2 mb-2">
              <p className="text-[11px] font-bold text-primary uppercase tracking-wider">Partage & Paiement Client</p>
              <div className="flex flex-col gap-1.5">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Copy className="w-4 h-4" />}
                  onClick={() => {
                    const token = invoice.public_token || invoice.id;
                    const url = `${window.location.origin}/v/${token}`;
                    void navigator.clipboard.writeText(url);
                    toast("Lien public copié dans le presse-papier !", "success");
                  }}
                  className="w-full text-xs font-bold bylz-glow-cta"
                >
                  Copier le lien public
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Send className="w-4 h-4 text-primary" />}
                  onClick={async () => {
                    if (!client?.email) {
                      toast("Veuillez renseigner un e-mail pour ce client dans la fiche Client.", "warning");
                      return;
                    }
                    setBusy(true);
                    try {
                      const token = invoice.public_token || invoice.id;
                      const publicUrl = `${window.location.origin}/v/${token}`;
                      const amount = formatAmount(Number(invoice.total_ttc));
                      await sendDocumentByEmail("invoice", invoice.id, client.email, {
                        subject: `Facture N° ${invoice.number} - ${company.commercial_name || company.legal_name}`,
                        body: `Bonjour ${client.name},\n\nVeuillez trouver ci-joint votre facture N° ${invoice.number} d'un montant de ${amount}.\n\nVous pouvez consulter et régler votre facture en ligne via ce lien sécurisé :\n${publicUrl}\n\nCordialement,\n${company.commercial_name || company.legal_name}`,
                      });
                      toast(`Facture envoyée par e-mail à ${client.email} !`, "success");
                    } catch (err: any) {
                      toast(err.message || "Erreur d'envoi email", "danger");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  loading={busy}
                  className="w-full text-xs font-semibold"
                >
                  Envoyer par e-mail au client
                </Button>

                <a
                  href={`/v/${invoice.public_token || invoice.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center space-x-1.5 bg-surface-hover hover:bg-surface border border-border text-text px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                >
                  <Globe className="w-3.5 h-3.5 text-muted" />
                  <span>Tester la vue client & paiement</span>
                </a>
              </div>
            </div>
            )}

            {invoice.signature_data && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 p-2.5 rounded-lg text-[11px] text-emerald-400 space-y-1 mb-2">
                <p className="font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Signée par {invoice.signature_data.signer_name}
                </p>
                <p className="text-muted">Email : {invoice.signature_data.signer_email}</p>
              </div>
            )}

            {isDraft && !isCreditNote && !isPurchase && (
              <ActionButton
                icon={<FileText className="w-4 h-4" />}
                onClick={() => navigate(`/invoices/new?id=${invoice.id}`)}
                disabled={busy}
              >
                Modifier
              </ActionButton>
            )}
            {!isDraft && !isPurchase && (
              <ActionButton
                icon={<Mail className="w-4 h-4" />}
                onClick={() => void handleSendByEmail()}
                disabled={busy || !client?.email}
              >
                {client?.email ? "Envoyer par e-mail" : "Envoyer par e-mail (client sans e-mail)"}
              </ActionButton>
            )}
            {isPendingOrLate && !isCreditNote && !isPurchase && (
              <ActionButton
                icon={<Bell className="w-4 h-4" />}
                onClick={openRemind}
                disabled={busy}
              >
                Relancer
              </ActionButton>
            )}
            {!isCreditNote && !isDraft && !isPurchase && (
              <ActionButton
                icon={<FileText className="w-4 h-4" />}
                onClick={() => {
                  setCnMode("total");
                  setCnOpen(true);
                }}
                disabled={busy}
              >
                Créer un avoir
              </ActionButton>
            )}
            {!isPurchase && (
              <PdfButton
                documentType="invoice"
                documentId={invoice.id}
                size="sm"
                variant="ghost"
              />
            )}
            {invoice.facturx_pdf_url && (
              <ActionButton
                icon={<Download className="w-4 h-4 text-emerald-600" />}
                onClick={() => void openStorageDocument(invoice.facturx_pdf_url!, "Erreur lors du téléchargement PDF")}
                disabled={busy}
              >
                {isPurchase ? "Télécharger le PDF reçu" : "Télécharger Factur-X"}
              </ActionButton>
            )}
            {invoice.facturx_xml_url && (
              <ActionButton
                icon={<Download className="w-4 h-4 text-primary" />}
                onClick={() => void openStorageDocument(invoice.facturx_xml_url!, "Erreur lors du téléchargement XML")}
                disabled={busy}
              >
                Télécharger le XML
              </ActionButton>
            )}
            {isDraft && (
              <>
                <div className="border-t border-border my-1" />
                <ActionButton
                  icon={<Trash2 className="w-4 h-4" />}
                  onClick={() => setDeleteOpen(true)}
                  disabled={busy}
                  danger
                >
                  Supprimer le brouillon
                </ActionButton>
              </>
            )}
          </div>

          {/* Reminder history & Auto-reminders control */}
          {isPendingOrLate && !isCreditNote && !isPurchase && (
            <div className="border border-border rounded-card p-4 card-shadow space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted uppercase tracking-wide">
                  Relances
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    if (!company || !invoice) return;
                    if (!canUseFeature(profile?.plan, "reminders")) {
                      setUpgradeFeature("reminders");
                      setUpgradeModalOpen(true);
                      return;
                    }
                    const nextDisabled = !invoice.auto_reminders_disabled;
                    try {
                      await toggleInvoiceAutoReminders(company.id, invoice.id, nextDisabled);
                      setData((prev) =>
                        prev
                          ? {
                              ...prev,
                              invoice: { ...prev.invoice, auto_reminders_disabled: nextDisabled },
                            }
                          : null
                      );
                      toast(
                        nextDisabled
                          ? "Relances automatiques désactivées pour cette facture."
                          : "Relances automatiques réactivées pour cette facture.",
                        "success"
                      );
                    } catch (err: any) {
                      toast(err.message || "Erreur lors de la mise à jour", "danger");
                    }
                  }}
                  className="text-[11px] font-semibold text-muted hover:text-primary transition-colors underline"
                >
                  {invoice.auto_reminders_disabled
                    ? "Réactiver auto-relances"
                    : "Désactiver auto-relances"}
                </button>
              </div>

              {invoice.auto_reminders_disabled ? (
                <div className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Relances automatiques suspendues sur cette facture</span>
                </div>
              ) : (
                <div className="p-2 rounded bg-primary/10 border border-primary/20 text-primary text-xs flex items-center gap-1.5 font-medium">
                  <Bot className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>Relances automatiques actives</span>
                </div>
              )}

              {reminders.length === 0 ? (
                <p className="text-xs text-muted">Aucune relance envoyée pour le moment</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {reminders.map((r) => {
                    const isAuto = r.source === "automatic";
                    const isSkipped = r.source === "skipped_no_email";
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 text-xs p-2 rounded bg-surface-hover/30 border border-border"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isSkipped ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                          ) : isAuto ? (
                            <Bot className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                          ) : (
                            <User className="w-3.5 h-3.5 text-muted flex-shrink-0" />
                          )}
                          <span className="text-text font-medium truncate">
                            {isSkipped
                              ? "Non envoyée (email manquant)"
                              : format(parseISO(r.sent_at), "d MMM yyyy 'à' HH:mm", { locale: fr })}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-surface text-muted border border-border">
                          {isSkipped ? "Manquée" : isAuto ? "Auto" : "Manuel"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Linked documents */}
          {(data.linkedCreditNotes.length > 0 || data.sourceInvoice) && (
            <div className="border border-border rounded-card p-4 card-shadow">
              <span className="text-xs font-semibold text-muted uppercase tracking-wide mb-2 block">
                Documents liés
              </span>
              <div className="flex flex-col gap-2">
                {data.sourceInvoice && (
                  <button
                    type="button"
                    onClick={() => navigate(`/invoices/${data.sourceInvoice!.id}`)}
                    className="flex items-center gap-2 text-sm text-text hover:text-primary transition-colors text-left"
                  >
                    <Link2 className="w-3.5 h-3.5 text-muted flex-shrink-0" />
                    Avoir sur : <span className="font-semibold">{data.sourceInvoice.number}</span>
                  </button>
                )}
                {data.linkedCreditNotes.map((cn) => (
                  <button
                    key={cn.id}
                    type="button"
                    onClick={() => navigate(`/invoices/${cn.id}`)}
                    className="flex items-center gap-2 text-sm text-text hover:text-primary transition-colors text-left"
                  >
                    <Link2 className="w-3.5 h-3.5 text-muted flex-shrink-0" />
                    Avoir lié : <span className="font-semibold">{cn.number}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Payment modal */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="Marquer comme payée">
        <div className="flex flex-col gap-4">
          <Input
            label="Date de paiement"
            type="date"
            value={payDate}
            onChange={(e) => setPayDate(e.target.value)}
            required
          />
          <Input
            label="Montant encaissé"
            type="text"
            inputMode="decimal"
            value={payAmount}
            onChange={(e) => setPayAmount(sanitizeDecimalInput(e.target.value))}
            leftIcon={<span className="text-sm">€</span>}
            helperText="Saisissez le montant réellement encaissé (paiement partiel possible)"
            required
          />
          <Select
            label="Méthode"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
          >
            <option value="transfer">Virement</option>
            <option value="check">Chèque</option>
            <option value="cash">Espèces</option>
            <option value="stripe">Stripe</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPayOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button type="button" variant="primary" onClick={handlePay} loading={busy}>
              Encaisser
            </Button>
          </div>
        </div>
      </Modal>

      {/* Credit note modal */}
      <Modal open={cnOpen} onClose={() => setCnOpen(false)} title="Créer un avoir">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Créer un avoir pour <span className="font-semibold text-text">{invoice.number}</span> ?
            L'avoir annulera tout ou partie du montant de cette facture.
          </p>
          <div className="flex flex-col gap-2">
            <label className="text-sm font-semibold text-text">Type d'avoir</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCnMode("total")}
                className={cn(
                  "flex-1 px-3 py-2.5 rounded-card text-sm font-semibold border transition-all",
                  cnMode === "total"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted hover:text-text"
                )}
              >
                Avoir total
              </button>
              <button
                type="button"
                onClick={() => setCnMode("partial")}
                className={cn(
                  "flex-1 px-3 py-2.5 rounded-card text-sm font-semibold border transition-all",
                  cnMode === "partial"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted hover:text-text"
                )}
              >
                Avoir partiel
              </button>
            </div>
            <p className="text-xs text-muted">
              {cnMode === "total"
                ? "Toutes les lignes seront copiées avec des montants négatifs, puis l'avoir sera validé automatiquement."
                : "Un brouillon sera créé avec des montants négatifs. Vous pourrez ajuster les lignes avant validation."}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCnOpen(false)} disabled={busy}>
              Annuler
            </Button>
            <Button type="button" variant="primary" onClick={handleCreditNote} loading={busy}>
              {cnMode === "total" ? "Créer et valider" : "Créer le brouillon"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Reminder modal */}
      {invoice && (
        <ReminderModal
          open={remindOpen}
          onClose={() => setRemindOpen(false)}
          clientName={client?.name || "Client"}
          clientEmail={client?.email}
          invoiceNumber={invoice.number}
          invoiceAmount={Number(invoice.total_ttc)}
          onSend={async (subject, body) => {
            if (!company || !id) return;
            setBusy(true);
            try {
              await sendInvoiceReminder(company.id, id, invoice, client, {
                subject,
                body,
              });
              toast("Relance envoyée par email", "success");
              const r = await fetchInvoiceReminders(company.id, id);
              setReminders(r);
            } catch (err) {
              toast(err instanceof Error ? err.message : "Erreur", "danger");
              throw err;
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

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
        message={`Cette action est définitive. ${client?.name ? `Client : ${client.name}. ` : ""}Montant : ${formatAmount(Number(invoice.total_ttc))}.`}
        confirmLabel="Supprimer"
        danger
      />

      <UpgradeModal
        open={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        feature={upgradeFeature}
      />
    </PageContainer>
  );
}

function ActionButton({
  icon,
  children,
  onClick,
  disabled,
  danger,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex items-center gap-2 px-3 h-9 rounded-card text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed w-full text-left",
        danger
          ? "text-danger hover:bg-danger/10"
          : "text-text hover:bg-surface-hover"
      )}
    >
      <span className={danger ? "text-danger flex-shrink-0" : "text-muted flex-shrink-0"}>{icon}</span>
      {children}
    </button>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{label}</span>
      <span className="text-text">{value}</span>
    </div>
  );
}

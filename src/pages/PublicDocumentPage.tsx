import { useEffect, useState, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import {
  FileText,
  Download,
  CreditCard,
  Building2,
  CheckCircle2,
  Lock,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  Send,
  Calendar,
  AlertCircle,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useToast } from "../components/ui/Toast";
import { sendQuoteSignedNotification } from "../lib/emailNotifier";
import { Button } from "../components/ui/Button";
import { SignatureModal } from "../components/documents/SignatureModal";
import { formatAmount } from "../lib/utils";
import { formatIban } from "../lib/onboarding";
import {
  computeDocumentTotals,
  computeLineAmounts,
  isItemLine,
  normalizeLineType,
  type DiscountType,
} from "../lib/pricing";
import { formatDateLong } from "../lib/date";
import { downloadPdf } from "../lib/api";
import { SEO } from "../components/seo/SEO";
import type { SignatureData } from "../types/database";

interface PublicDocData {
  type: "quote" | "invoice";
  id: string;
  number: string;
  status: string;
  issue_date: string;
  due_or_validity_date: string | null;
  total_ht: number;
  total_vat: number;
  total_ttc: number;
  note: string | null;
  footer_note?: string | null;
  stripe_payment_link: string | null;
  signature_data: SignatureData | null;
  public_token: string;
  company: {
    legal_name: string;
    commercial_name: string | null;
    siret: string;
    address: string;
    logo_url: string | null;
    invoice_footer: string | null;
    accent_color: string | null;
    iban?: string | null;
    bic?: string | null;
    bank_account_holder?: string | null;
    user_id: string;
    plan: string;
  };
  client: {
    name: string;
    email: string | null;
    address: string | null;
    siret: string | null;
  };
  lines: Array<{
    line_type?: "item" | "section" | "comment";
    description: string;
    quantity: number;
    unit_price: number;
    nature: string;
  }>;
}

export function PublicDocumentPage() {
  const { token } = useParams<{ token: string }>();
  const [doc, setDoc] = useState<PublicDocData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSignModalOpen, setIsSignModalOpen] = useState(false);
  const [signedSuccess, setSignedSuccess] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [payingOnline, setPayingOnline] = useState(false);

  const handleOnlinePayment = async () => {
    if (!doc) return;
    if (doc.stripe_payment_link) {
      window.location.href = doc.stripe_payment_link;
      return;
    }

    setPayingOnline(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-payment-link", {
        body: { publicToken: token || doc.id, invoiceId: doc.id },
      });
      if (error) throw error;
      if (data?.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data?.error || "Impossible de générer le lien de paiement.");
      }
    } catch (err: any) {
      console.error("Erreur paiement Stripe:", err);
      alert(err.message || "Impossible d'accéder au paiement Stripe.");
    } finally {
      setPayingOnline(false);
    }
  };

  const fetchDocument = useCallback(async () => {
    if (!token) {
      setError("Jeton de document manquant.");
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // The document is resolved server-side: the share link is compared to the
      // stored token exactly, so no other document can be reached.
      const { data, error: rpcErr } = await supabase.rpc("get_public_document", {
        p_token: token,
      });

      if (rpcErr) {
        console.error("Erreur de chargement du document:", rpcErr);
        setError("Document introuvable ou lien expiré.");
        return;
      }

      const d = data as any;

      if (d && d.id) {
        setDoc({
          type: d.type,
          id: d.id,
          number: d.number,
          status: d.status,
          issue_date: d.issue_date,
          due_or_validity_date: d.due_or_validity_date,
          total_ht: d.total_ht,
          total_vat: d.total_vat,
          total_ttc: d.total_ttc,
          note: d.note,
          footer_note: d.footer_note ?? null,
          stripe_payment_link: d.stripe_payment_link ?? null,
          signature_data: (d.signature_data as SignatureData | null) || null,
          public_token: token,
          company: d.company,
          client: d.client || { name: "", email: null, address: null, siret: null },
          lines: (d.lines as any[]) || [],
        });
        return;
      }

      setError("Document introuvable ou lien expiré.");
    } catch (e: any) {
      console.error("Erreur de chargement du document:", e);
      setError("Erreur de chargement du document.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchDocument();
  }, [fetchDocument]);

  const handleSignatureSubmit = async (sig: {
    signerName: string;
    signerEmail: string;
    signatureImage: string;
  }) => {
    if (!doc) return;

    // The server verifies the share link, refuses an already signed document
    // and writes only the signature fields.
    const { error: signErr } = await supabase.rpc("sign_public_document", {
      p_token: token,
      p_signer_name: sig.signerName,
      p_signer_email: sig.signerEmail,
      p_signature_image: sig.signatureImage,
    });

    if (signErr) {
      console.error("Erreur de signature:", signErr);
      throw new Error("Ce document ne peut pas être signé (lien invalide ou déjà signé).");
    }

    // Trigger Email & Notification to entrepreneur via Edge Function
    try {
      if (doc.client.email) {
        await supabase.functions.invoke("send-email", {
          body: {
            to: doc.client.email,
            subject: `🎉 Signature enregistrée pour le document ${doc.number}`,
            body: `Bonjour ${doc.client.name},\n\nVotre signature pour le document ${doc.number} a bien été enregistrée et horodatée.\n\nCordialement,\n${doc.company.commercial_name || doc.company.legal_name}`,
            document_type: doc.type,
            document_id: doc.id,
          },
        });
      }
    } catch (e) {
      console.warn("Notification email trigger warning:", e);
    }

    setSignedSuccess(true);
    void fetchDocument();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <SEO title="Document sécurisé | Bylz" noindex={true} />
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-semibold text-muted">Chargement du document sécurisé…</p>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 text-center">
        <SEO title="Document non disponible | Bylz" noindex={true} />
        <AlertCircle className="w-12 h-12 text-rose-500 mb-3" />
        <h2 className="text-xl font-bold text-text mb-1">Document non disponible</h2>
        <p className="text-sm text-muted mb-6">{error || "Ce document n'existe pas ou a été déplacé."}</p>
        <Link to="/">
          <Button variant="primary">Retourner à l'accueil</Button>
        </Link>
      </div>
    );
  }

  const isProPlan = doc.company.plan === "pro";
  const isSigned = !!doc.signature_data || doc.status === "accepted" || doc.status === "signed";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-between p-4 sm:p-8">
      <SEO
        title="Document sécurisé | Bylz"
        description="Portail sécurisé de consultation et de signature de document."
        noindex={true}
      />
      {/* Top Banner Branding */}
      <div className="w-full max-w-4xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800 pb-4 mb-6">
        <div className="flex items-center space-x-3">
          {doc.company.logo_url ? (
            <img src={doc.company.logo_url} alt="Logo" className="h-14 object-contain rounded" />
          ) : (
            <div className="w-14 h-14 rounded-lg bg-primary/20 flex items-center justify-center text-primary font-black">
              {doc.company.legal_name.charAt(0)}
            </div>
          )}
          <div>
            <h1 className="text-base font-bold text-white">{doc.company.legal_name}</h1>
            <p className="text-xs text-slate-400">Portail de consultation & signature sécurisé</p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={downloadingPdf}
            onClick={async () => {
              setDownloadingPdf(true);
              try {
                const url = await downloadPdf(doc.type, doc.id, token);
                const a = document.createElement("a");
                a.href = url;
                a.target = "_blank";
                a.download = `${doc.type === "quote" ? "devis" : "facture"}-${doc.number}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
              } catch (e: any) {
                console.error("Erreur téléchargement PDF:", e);
              } finally {
                setDownloadingPdf(false);
              }
            }}
            className="text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Télécharger le PDF
          </Button>

          {!isSigned && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setIsSignModalOpen(true)}
              className="bylz-glow-cta text-xs font-extrabold"
            >
              <ShieldCheck className="w-4 h-4 mr-1.5" />
              Signer le document
            </Button>
          )}
        </div>
      </div>

      {/* Main Document Card */}
      <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-10 shadow-2xl space-y-8">
        {/* Signed Success Callout */}
        {(signedSuccess || isSigned) && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex items-center justify-between text-emerald-400">
            <div className="flex items-center space-x-3">
              <CheckCircle2 className="w-6 h-6 flex-shrink-0 text-emerald-400" />
              <div>
                <p className="text-sm font-bold">Document Électroniquement Signé</p>
                <p className="text-xs text-emerald-300/80">
                  Signé par <strong>{doc.signature_data?.signer_name || "le destinataire"}</strong> le{" "}
                  {doc.signature_data?.signed_at ? formatDateLong(doc.signature_data.signed_at) : "aujourd'hui"}.
                </p>
              </div>
            </div>
            {doc.signature_data?.signature_image && (
              <img
                src={doc.signature_data.signature_image}
                alt="Signature"
                className="h-10 bg-white/10 px-2 py-1 rounded border border-white/20"
              />
            )}
          </div>
        )}

        {/* Header Metadata */}
        <div className="flex flex-col sm:flex-row justify-between gap-6 border-b border-slate-800 pb-6">
          <div>
            <span className="inline-block px-2.5 py-1 rounded-pill bg-primary/20 text-primary text-xs font-bold uppercase tracking-wider mb-2">
              {doc.type === "quote" ? "DEVIS OFFICIEL" : "FACTURE OFFICIELLE"}
            </span>
            <h2 className="text-2xl font-black text-white">{doc.number}</h2>
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5" /> Émis le {formatDateLong(doc.issue_date)}
              {doc.due_or_validity_date && (
                <span>• Limite : {formatDateLong(doc.due_or_validity_date)}</span>
              )}
            </p>
          </div>

          <div className="text-left sm:text-right flex flex-col sm:items-end">
            {doc.company.logo_url && (
              <img
                src={doc.company.logo_url}
                alt="Logo entreprise"
                className="w-20 h-20 object-contain rounded-xl bg-white p-1.5 mb-2 border border-slate-700 shadow-sm"
              />
            )}
            <p className="text-xs font-bold text-slate-400 uppercase">Émetteur</p>
            <p className="text-sm font-bold text-white">{doc.company.commercial_name || doc.company.legal_name}</p>
            {doc.company.address && <p className="text-xs text-slate-400">{doc.company.address}</p>}
            {(() => {
              const cpCity = [(doc.company as any).postal_code, (doc.company as any).city].filter(Boolean).join(" ").trim();
              if (!cpCity || (doc.company.address || "").toLowerCase().includes(cpCity.toLowerCase())) return null;
              return <p className="text-xs text-slate-400">{cpCity}</p>;
            })()}
            {doc.company.siret && <p className="text-xs text-slate-400">SIRET : {doc.company.siret}</p>}
            {(doc.company as any).vat_number && (doc.company as any).vat_regime !== "franchise" && (
              <p className="text-xs text-slate-400">TVA intracom. : {(doc.company as any).vat_number}</p>
            )}
          </div>
        </div>

        {/* Client Info */}
        <div className="bg-slate-950/60 rounded-xl p-4 border border-slate-800/80">
          <p className="text-xs font-bold text-slate-400 uppercase mb-1">Destinataire (Client)</p>
          <p className="text-sm font-bold text-white">{doc.client.name}</p>
          {doc.client.siret && <p className="text-xs text-slate-400">SIRET : {doc.client.siret}</p>}
          {doc.client.email && <p className="text-xs text-slate-400">{doc.client.email}</p>}
          {doc.client.address && <p className="text-xs text-slate-400">{doc.client.address}</p>}
          {(() => {
            const cpCity = [(doc.client as any).postal_code, (doc.client as any).city].filter(Boolean).join(" ").trim();
            if (!cpCity || (doc.client.address || "").toLowerCase().includes(cpCity.toLowerCase())) return null;
            return <p className="text-xs text-slate-400">{cpCity}</p>;
          })()}
        </div>

        {/* Note (en haut du document, sous le bloc client et avant les lignes) */}
        {doc.note && (
          <div className="bg-slate-950/60 rounded-xl p-4 border border-slate-800/80">
            <p className="text-xs font-bold text-slate-400 uppercase mb-1">Note</p>
            <p className="text-xs text-slate-200 whitespace-pre-line">{doc.note}</p>
          </div>
        )}

        {/* Lines Table */}
        {(() => {
          const vatRegime = ((doc.company as any).vat_regime || (doc.total_vat > 0 ? "vat" : "franchise")) as "franchise" | "vat";
          const showVatCol = vatRegime === "vat";
          const globalDiscountType = ((doc as any).discount_type ?? null) as DiscountType;
          const globalDiscountValue = Number((doc as any).discount_value) || 0;
          const computed = computeDocumentTotals(
            doc.lines.map((l: any) => ({
              line_type: normalizeLineType(l.line_type),
              quantity: Number(l.quantity) || 0,
              unit_price: Number(l.unit_price) || 0,
              vat_rate: l.vat_rate,
              discount_type: l.discount_type ?? null,
              discount_value: Number(l.discount_value) || 0,
            })),
            vatRegime,
            { discount_type: globalDiscountType, discount_value: globalDiscountValue }
          );
          const hasLineDiscounts = doc.lines.some(
            (l: any, idx: number) =>
              isItemLine(l) &&
              (computed.lines[idx]?.discount_ht !== 0 ||
                (Boolean(l.discount_type) && (Number(l.discount_value) || 0) > 0))
          );
          const hasGlobalDiscount = computed.global_discount_ht !== 0;
          const tableColSpan = 4 + (hasLineDiscounts ? 1 : 0) + (showVatCol ? 2 : 0);

          return (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider">
                      <th className="py-3 px-2 font-bold">Description</th>
                      <th className="py-3 px-2 font-bold text-center">Qté</th>
                      <th className="py-3 px-2 font-bold text-right">Prix Unitaire</th>
                      {hasLineDiscounts && <th className="py-3 px-2 font-bold text-right">Remise</th>}
                      {showVatCol && <th className="py-3 px-2 font-bold text-right">TVA</th>}
                      <th className="py-3 px-2 font-bold text-right">Total HT</th>
                      {showVatCol && <th className="py-3 px-2 font-bold text-right">Total TTC</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {doc.lines.map((line: any, idx: number) => {
                      const lineType = normalizeLineType(line.line_type);
                      if (lineType === "section") {
                        return (
                          <tr key={idx} className="bg-slate-800/60">
                            <td colSpan={tableColSpan} className="py-2.5 px-2 text-xs font-bold uppercase tracking-wide text-white">
                              {line.description}
                            </td>
                          </tr>
                        );
                      }
                      if (lineType === "comment") {
                        return (
                          <tr key={idx}>
                            <td colSpan={tableColSpan} className="py-2.5 px-2 text-xs text-slate-300 italic whitespace-pre-line">
                              {line.description}
                            </td>
                          </tr>
                        );
                      }

                      const cLine = computeLineAmounts(
                        {
                          line_type: "item",
                          quantity: Number(line.quantity) || 0,
                          unit_price: Number(line.unit_price) || 0,
                          vat_rate: line.vat_rate,
                          discount_type: line.discount_type ?? null,
                          discount_value: Number(line.discount_value) || 0,
                        },
                        vatRegime
                      );
                      const discountLabel =
                        cLine.discount_ht !== 0
                          ? cLine.discount_type === "percent"
                            ? `-${cLine.discount_value}%`
                            : `-${formatAmount(Math.abs(cLine.discount_ht))}`
                          : "-";
                      const vatLabel =
                        line.vat_rate === null || line.vat_rate === undefined
                          ? "-"
                          : `${String(cLine.vat_rate).replace(".", ",")}%`;
                      return (
                        <tr key={idx} className="text-slate-200">
                          <td className="py-3 px-2 font-medium">{line.description}</td>
                          <td className="py-3 px-2 text-center">{line.quantity}</td>
                          <td className="py-3 px-2 text-right">{formatAmount(line.unit_price)}</td>
                          {hasLineDiscounts && (
                            <td className="py-3 px-2 text-right text-emerald-400">{discountLabel}</td>
                          )}
                          {showVatCol && (
                            <td className="py-3 px-2 text-right text-slate-300 tabular-nums">{vatLabel}</td>
                          )}
                          <td className="py-3 px-2 text-right font-bold tabular-nums">{formatAmount(cLine.net_ht)}</td>
                          {showVatCol && (
                            <td className="py-3 px-2 text-right font-bold text-primary tabular-nums">{formatAmount(cLine.net_ttc)}</td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6 pt-4 border-t border-slate-800">
                <div className="text-xs text-slate-400 max-w-sm space-y-2">
                  {doc.footer_note && doc.footer_note.trim() && (
                    <div className="bg-slate-950/60 rounded-xl p-3 border border-slate-800/80 mb-2">
                      <p className="text-[11px] font-bold text-slate-400 uppercase mb-1">Note de bas de document</p>
                      <p className="text-xs text-slate-200 whitespace-pre-line">{doc.footer_note.trim()}</p>
                    </div>
                  )}
                  <p className="font-bold text-slate-300">Mentions Légales & Conditions :</p>
                  {(doc as any).payment_terms && (
                    <p className="text-[11px] text-slate-300">
                      Conditions de règlement :{" "}
                      {(doc as any).payment_terms === "on_receipt"
                        ? "À réception"
                        : (doc as any).payment_terms === "60d"
                        ? "60 jours"
                        : "30 jours"}
                    </p>
                  )}
                  {doc.type === "invoice" && (
                    <>
                      <p className="text-[11px] text-slate-400">
                        Escompte : néant (pas d'escompte pour paiement anticipé).
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Pénalités de retard : trois fois le taux d'intérêt légal. Indemnité forfaitaire de recouvrement : 40 €.
                      </p>
                    </>
                  )}
                  <p className="whitespace-pre-line text-[11px] text-slate-400">{doc.company.invoice_footer || ""}</p>
                </div>

                <div className="w-full sm:w-72 bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-2 text-xs">
                  {(hasLineDiscounts || hasGlobalDiscount) && (
                    <div className="flex justify-between text-slate-400">
                      <span>Total HT avant remise :</span>
                      <span>{formatAmount(computed.gross_ht)}</span>
                    </div>
                  )}
                  {hasLineDiscounts && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Remises sur lignes :</span>
                      <span>-{formatAmount(Math.abs(computed.line_discounts_ht))}</span>
                    </div>
                  )}
                  {hasGlobalDiscount && (
                    <div className="flex justify-between text-emerald-400 font-semibold">
                      <span>
                        Remise
                        {computed.global_discount_type === "percent" ? ` (${computed.global_discount_value}%)` : ""} :
                      </span>
                      <span>-{formatAmount(Math.abs(computed.global_discount_ht))}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-300">
                    <span>{hasLineDiscounts || hasGlobalDiscount ? "Total HT après remise :" : "Total HT :"}</span>
                    <span>{formatAmount(doc.total_ht)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>{vatRegime === "franchise" ? "TVA (0% Franchise) :" : "TVA :"}</span>
                    <span>{formatAmount(doc.total_vat)}</span>
                  </div>
                  <div className="flex justify-between text-base font-black text-white pt-2 border-t border-slate-800">
                    <span>Total TTC :</span>
                    <span className="text-primary">{formatAmount(doc.total_ttc)}</span>
                  </div>
                </div>
              </div>
            </>
          );
        })()}

        {/* Online Payment / RIB Section */}
        {(() => {
          const hasStripeConnect = !!((doc.company as any)?.stripe_connect_account_id || doc.stripe_payment_link);
          const isPaid = doc.status === "paid";

          return (
            <div className="bg-slate-950 p-5 rounded-xl border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-primary" />
                  <span>Modalités de Règlement</span>
                </h4>
                {hasStripeConnect ? (
                  <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-pill border border-emerald-500/20">
                    💳 Paiement 1-Clic Actif
                  </span>
                ) : (
                  <span className="text-[11px] font-medium text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-pill border border-amber-500/20">
                    🔒 Virement Bancaire Direct
                  </span>
                )}
              </div>

              {hasStripeConnect && !isPaid ? (
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <p className="text-xs text-slate-300">
                    Réglez cette facture instantanément par carte bancaire de façon sécurisée via Stripe.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    loading={payingOnline}
                    onClick={handleOnlinePayment}
                    className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white font-extrabold px-5 py-2.5 rounded-xl shadow-lg transition-all"
                  >
                    <CreditCard className="w-4 h-4 mr-1.5" />
                    <span>Payer {formatAmount(doc.total_ttc)} en ligne</span>
                    <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </div>
              ) : (
                <div className="text-xs text-slate-300 space-y-2 pt-1">
                  <p>Veuillez effectuer votre virement bancaire sur le compte de l'entreprise :</p>
                  <div className="bg-slate-900 p-3 rounded-lg border border-slate-800 text-[11px] text-slate-200 space-y-0.5">
                    <p>Titulaire : {doc.company.bank_account_holder || doc.company.legal_name}</p>
                    {doc.company.iban && <p>IBAN : {formatIban(doc.company.iban)}</p>}
                    {doc.company.bic && <p>BIC : {doc.company.bic.toUpperCase()}</p>}
                    <p>Référence à rappeler : {doc.number}</p>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Footer Acquisition Banner */}
      <div className="w-full max-w-4xl text-center mt-8 space-y-2">
        <p className="text-xs text-slate-400">
          Facturé avec <strong className="text-white">Bylz</strong>
        </p>
        <Link to="/">
          <span className="inline-flex items-center space-x-1.5 text-xs text-primary hover:text-primary-hover font-semibold transition-colors">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Vous êtes indépendant ? Créez et signez vos factures gratuitement sur Bylz</span>
          </span>
        </Link>
      </div>

      {/* Signature Modal */}
      <SignatureModal
        isOpen={isSignModalOpen}
        onClose={() => setIsSignModalOpen(false)}
        documentNumber={doc.number}
        documentType={doc.type}
        clientName={doc.client.name}
        clientEmail={doc.client.email || ""}
        onSubmit={handleSignatureSubmit}
      />
    </div>
  );
}

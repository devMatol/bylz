import { formatAmount } from "../../lib/utils";
import { formatDateLong } from "../../lib/date";
import { stripDuplicateVatMentionFromFooter } from "../../lib/invoiceLegalMentions";
import { formatIban } from "../../lib/onboarding";
import {
  computeDocumentTotals,
  computeLineAmounts,
  isItemLine,
  normalizeLineType,
  type DiscountType,
} from "../../lib/pricing";
import type {
  Company,
  Client,
  PaymentTerms,
  ItemNature,
  LineType,
} from "../../types/database";

type AnyLine = {
  line_type?: LineType;
  description: string;
  quantity: number | string;
  unit_price: number | string;
  vat_rate?: number | null;
  discount_type?: DiscountType;
  discount_value?: number | null;
  nature: ItemNature;
};

interface DocumentPreviewProps {
  company: Company;
  client: Client | null;
  documentType: "quote" | "invoice";
  number: string;
  issueDate: string;
  dueDate?: string | null;
  validityDate?: string | null;
  paymentTerms: PaymentTerms;
  note?: string | null;
  footerNote?: string | null;
  lines: AnyLine[];
  discountType?: DiscountType;
  discountValue?: number | null;
  totalHt: number;
  totalVat: number;
  totalTtc: number;
  isCreditNote?: boolean;
}

const TERMS_LABELS: Record<PaymentTerms, string> = {
  on_receipt: "À réception",
  "30d": "30 jours",
  "60d": "60 jours",
};

export function DocumentPreview({
  company,
  client,
  documentType,
  number,
  issueDate,
  dueDate,
  validityDate,
  paymentTerms,
  note,
  footerNote,
  lines,
  discountType,
  discountValue,
  totalHt,
  totalVat,
  totalTtc,
  isCreditNote,
}: DocumentPreviewProps) {
  const isFranchise = company.vat_regime === "franchise";
  const cleanedFooter = stripDuplicateVatMentionFromFooter(company.invoice_footer, isFranchise);
  const computed = computeDocumentTotals(
    lines.map((l) => ({
      line_type: normalizeLineType(l.line_type),
      quantity: Number(l.quantity) || 0,
      unit_price: Number(l.unit_price) || 0,
      vat_rate: l.vat_rate,
      discount_type: l.discount_type ?? null,
      discount_value: Number(l.discount_value) || 0,
    })),
    company.vat_regime,
    { discount_type: discountType ?? null, discount_value: Number(discountValue) || 0 }
  );
  const hasLineDiscounts = lines.some(
    (l, idx) =>
      isItemLine(l) &&
      (computed.lines[idx]?.discount_ht !== 0 ||
        (Boolean(l.discount_type) && (Number(l.discount_value) || 0) > 0))
  );
  const hasGlobalDiscount = computed.global_discount_ht !== 0;
  const showVatCols = !isFranchise;
  const tableColSpan = 4 + (hasLineDiscounts ? 1 : 0) + (showVatCols ? 2 : 0);

  const bankHolder = (company.bank_account_holder || "").trim();
  const bankIban = (company.iban || "").trim();
  const bankBic = (company.bic || "").trim();
  const showBankDetails = documentType === "invoice" && Boolean(bankHolder || bankIban || bankBic);

  const title = isCreditNote
    ? "AVOIR"
    : documentType === "quote"
    ? "DEVIS"
    : "FACTURE";
  const displayName = company.commercial_name || company.legal_name;
  const isDraft = number.startsWith("DRAFT-");

  return (
    <div
      className="bg-white rounded-card shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_12px_40px_rgba(0,0,0,0.22)] w-full text-gray-900"
      style={{ minHeight: "600px" }}
    >
      {/* Header (60/40 grid, responsive) */}
      <div className="grid grid-cols-1 sm:grid-cols-[62fr_38fr] gap-4 p-6 pb-5">
        {/* Left: logo (~x1.6) + company */}
        <div className="flex items-start gap-4 min-w-0">
          {company.logo_url ? (
            <img
              src={company.logo_url}
              alt="Logo"
              className="w-20 h-20 rounded-lg object-contain flex-shrink-0"
            />
          ) : (
            <div className="w-20 h-20 rounded-lg bg-gray-200 flex items-center justify-center text-gray-500 text-sm font-bold flex-shrink-0">
              {displayName?.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="font-bold text-gray-900 break-words">{displayName}</p>
            {company.address && (
              <p className="text-xs text-gray-500 whitespace-pre-line" style={{ maxWidth: "240px" }}>
                {company.address}
              </p>
            )}
            {(() => {
              const cpCity = [(company as any).postal_code, (company as any).city].filter(Boolean).join(" ").trim();
              if (!cpCity || (company.address || "").toLowerCase().includes(cpCity.toLowerCase())) return null;
              return <p className="text-xs text-gray-500">{cpCity}</p>;
            })()}
            {company.siret && (
              <p className="text-xs text-gray-400 mt-0.5">
                SIRET {company.siret}
              </p>
            )}
            {(company as any).vat_number && !isFranchise && (
              <p className="text-xs text-gray-400">
                TVA intracom. : {(company as any).vat_number}
              </p>
            )}
          </div>
        </div>
        {/* Right: title + number + dates */}
        <div className="text-left sm:text-right flex flex-col items-start sm:items-end min-w-0">
          <p
            className="text-xl font-bold tracking-tight leading-none"
            style={{ color: company.accent_color }}
          >
            {title}
          </p>
          {isDraft ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 align-middle mt-2 px-2.5 py-1 rounded-pill bg-gray-100 text-gray-500 text-xs font-semibold">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400 flex-shrink-0" />
              Brouillon
            </span>
          ) : (
            <p className="text-sm font-semibold text-gray-700 mt-1.5">
              {number}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-2 whitespace-nowrap">
            Validée le {formatDateLong(issueDate)}
          </p>
          {documentType === "invoice" && dueDate && (
            <p className="text-xs text-gray-400 whitespace-nowrap">
              Échéance {formatDateLong(dueDate)}
            </p>
          )}
          {documentType === "quote" && validityDate && (
            <p className="text-xs text-gray-400 whitespace-nowrap">
              Valide jusqu'au {formatDateLong(validityDate)}
            </p>
          )}
        </div>
      </div>

      {/* Client block */}
      <div className="px-6 pb-4">
        <p className="text-xs font-semibold text-gray-400 uppercase mb-1">
          {documentType === "quote" ? "Client" : "Facturé à"}
        </p>
        <p className="font-bold text-gray-900">
          {client?.name || "-"}
        </p>
        {client?.address && (
          <p className="text-xs text-gray-500 whitespace-pre-line">
            {client.address}
          </p>
        )}
        {(() => {
          const cpCity = [(client as any)?.postal_code, (client as any)?.city].filter(Boolean).join(" ").trim();
          if (!cpCity || (client?.address || "").toLowerCase().includes(cpCity.toLowerCase())) return null;
          return <p className="text-xs text-gray-500">{cpCity}</p>;
        })()}
        {client?.siret && (
          <p className="text-xs text-gray-500">SIRET {client.siret}</p>
        )}
        {client?.email && (
          <p className="text-xs text-gray-500">{client.email}</p>
        )}
      </div>

      {/* Note du haut (sous le bloc client et avant les lignes) */}
      {note && (
        <div className="px-6 pb-4">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2">
            <p className="text-[11px] font-semibold text-gray-500 uppercase mb-0.5">
              Note
            </p>
            <p className="text-xs text-gray-700 whitespace-pre-line">{note}</p>
          </div>
        </div>
      )}

      {/* Lines table */}
      <div className="px-6 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
              <th className="py-2 font-semibold">Description</th>
              <th className="py-2 font-semibold text-right w-12">Qté</th>
              <th className="py-2 font-semibold text-right w-20">P.U. HT</th>
              {hasLineDiscounts && (
                <th className="py-2 font-semibold text-right w-18">Remise</th>
              )}
              {showVatCols && (
                <th className="py-2 font-semibold text-right w-14">TVA</th>
              )}
              <th className="py-2 font-semibold text-right w-22">Total HT</th>
              {showVatCols && (
                <th className="py-2 font-semibold text-right w-22">Total TTC</th>
              )}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td
                  colSpan={tableColSpan}
                  className="py-4 text-center text-gray-400 text-xs"
                >
                  Aucune ligne
                </td>
              </tr>
            ) : (
              lines.map((l, i) => {
                const lineType = normalizeLineType(l.line_type);
                if (lineType === "section") {
                  return (
                    <tr key={i} className="border-b border-gray-200 bg-gray-100/90">
                      <td
                        colSpan={tableColSpan}
                        className="py-2 px-2 text-xs font-bold uppercase tracking-wide text-gray-900"
                      >
                        {l.description}
                      </td>
                    </tr>
                  );
                }
                if (lineType === "comment") {
                  return (
                    <tr key={i} className="border-b border-gray-100">
                      <td
                        colSpan={tableColSpan}
                        className="py-2 px-2 text-xs text-gray-600 whitespace-pre-line italic"
                      >
                        {l.description}
                      </td>
                    </tr>
                  );
                }

                const cLine = computeLineAmounts(
                  {
                    line_type: "item",
                    quantity: Number(l.quantity) || 0,
                    unit_price: Number(l.unit_price) || 0,
                    vat_rate: l.vat_rate,
                    discount_type: l.discount_type ?? null,
                    discount_value: Number(l.discount_value) || 0,
                  },
                  company.vat_regime
                );
                const discountLabel =
                  cLine.discount_ht !== 0
                    ? cLine.discount_type === "percent"
                      ? `-${cLine.discount_value}%`
                      : `-${formatAmount(Math.abs(cLine.discount_ht))}`
                    : "-";
                const vatLabel =
                  l.vat_rate === null || l.vat_rate === undefined
                    ? "-"
                    : `${String(cLine.vat_rate).replace(".", ",")}%`;
                return (
                  <tr key={i} className="border-b border-gray-100">
                    <td className="py-2 text-gray-700">
                      {l.description}
                      <span className="block text-xs text-gray-400">
                        {l.nature === "service" ? "Service" : "Marchandise"}
                      </span>
                    </td>
                    <td className="py-2 text-right text-gray-700 tabular-nums">
                      {Number(l.quantity)}
                    </td>
                    <td className="py-2 text-right text-gray-700 tabular-nums">
                      {formatAmount(Number(l.unit_price), { currency: false })}
                    </td>
                    {hasLineDiscounts && (
                      <td className="py-2 text-right text-emerald-700 tabular-nums text-xs font-medium">
                        {discountLabel}
                      </td>
                    )}
                    {showVatCols && (
                      <td className="py-2 text-right text-gray-600 tabular-nums text-xs">
                        {vatLabel}
                      </td>
                    )}
                    <td className="py-2 text-right text-gray-900 font-semibold tabular-nums">
                      {formatAmount(cLine.net_ht)}
                    </td>
                    {showVatCols && (
                      <td className="py-2 text-right text-gray-900 font-semibold tabular-nums">
                        {formatAmount(cLine.net_ttc)}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <div className="px-6 py-4 flex justify-end">
        <div className="w-full max-w-xs flex flex-col gap-1.5 text-sm">
          {(hasLineDiscounts || hasGlobalDiscount) && (
            <div className="flex justify-between text-gray-500 text-xs">
              <span className="font-normal">Total HT avant remise</span>
              <span className="tabular-nums">{formatAmount(computed.gross_ht)}</span>
            </div>
          )}
          {hasLineDiscounts && (
            <div className="flex justify-between text-emerald-700 text-xs">
              <span className="font-normal">Remises sur lignes</span>
              <span className="tabular-nums">-{formatAmount(Math.abs(computed.line_discounts_ht))}</span>
            </div>
          )}
          {hasGlobalDiscount && (
            <div className="flex justify-between text-emerald-700 text-xs font-medium">
              <span>
                Remise
                {computed.global_discount_type === "percent" ? ` (${computed.global_discount_value}%)` : ""}
              </span>
              <span className="tabular-nums">-{formatAmount(Math.abs(computed.global_discount_ht))}</span>
            </div>
          )}
          <div className="flex justify-between text-gray-600">
            <span className="font-normal">
              {hasLineDiscounts || hasGlobalDiscount ? "Total HT après remise" : "Total HT"}
            </span>
            <span className="tabular-nums">{formatAmount(totalHt)}</span>
          </div>
          {!isFranchise && (
            <div className="flex justify-between text-gray-600">
              <span className="font-normal">TVA</span>
              <span className="tabular-nums">{formatAmount(totalVat)}</span>
            </div>
          )}
          <div className="flex justify-between items-center border-t-2 border-gray-200 pt-2 mt-1">
            <span className="font-bold text-gray-900">Total TTC</span>
            <span
              className="text-lg font-bold tabular-nums"
              style={{ color: company.accent_color }}
            >
              {formatAmount(totalTtc)}
            </span>
          </div>
          {isFranchise && (
            <p className="text-xs text-gray-400 mt-1">
              TVA non applicable, art. 293 B du CGI
            </p>
          )}
        </div>
      </div>

      {/* Note de bas de document (sous les totaux, avant les conditions de règlement) */}
      {footerNote && footerNote.trim() && (
        <div className="px-6 pb-4">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2">
            <p className="text-[11px] font-semibold text-gray-500 uppercase mb-0.5">
              Note de bas de document
            </p>
            <p className="text-xs text-gray-700 whitespace-pre-line">{footerNote.trim()}</p>
          </div>
        </div>
      )}

      {/* Payment terms & legal mentions */}
      <div className="px-6 pb-3 space-y-1">
        <p className="text-xs font-medium text-gray-600">
          Conditions de règlement : {TERMS_LABELS[paymentTerms]}
        </p>
        {documentType === "invoice" && (
          <>
            <p className="text-[11px] text-gray-400">
              Escompte : néant (pas d'escompte pour paiement anticipé).
            </p>
            <p className="text-[11px] text-gray-400">
              Pénalités de retard : trois fois le taux d'intérêt légal. Indemnité forfaitaire de recouvrement : 40 €.
            </p>
          </>
        )}
      </div>

      {/* Coordonnées bancaires (en bas des factures si renseignées) */}
      {showBankDetails && (
        <div className="px-6 pb-3">
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-xs text-gray-700 space-y-0.5">
            <p className="text-[11px] font-semibold text-gray-500 uppercase">
              Coordonnées bancaires (Virement)
            </p>
            {bankHolder && <p>Titulaire : <span className="font-medium text-gray-900">{bankHolder}</span></p>}
            {bankIban && <p>IBAN : <span className="font-medium text-gray-900 tabular-nums">{formatIban(bankIban)}</span></p>}
            {bankBic && <p>BIC : <span className="font-medium text-gray-900 tabular-nums">{bankBic.toUpperCase()}</span></p>}
          </div>
        </div>
      )}

      {/* Footer */}
      {cleanedFooter && (
        <div className="px-6 pb-6 pt-3 border-t border-gray-100">
          <p
            className="text-xs text-gray-400 whitespace-pre-line"
            title={cleanedFooter}
            style={{
              lineHeight: "1.5",
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {cleanedFooter}
          </p>
        </div>
      )}
    </div>
  );
}

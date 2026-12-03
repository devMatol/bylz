export interface PurchaseFilterableInvoice {
  id: string;
  type?: string | null;
  pa_status?: string | null;
}

/**
 * Une facture d'achat entrante (reçue via FactPulse ou typée 'purchase')
 * ne doit jamais être comptée dans les recettes, le CA ni l'URSSAF.
 */
export function isPurchaseInvoice(inv: { type?: string | null; pa_status?: string | null }): boolean {
  return inv.type === "purchase" || inv.pa_status === "received";
}

export function partitionSalesAndPurchases<T extends PurchaseFilterableInvoice>(
  invoices: T[]
): { salesInvoices: T[]; purchaseInvoices: T[] } {
  const salesInvoices: T[] = [];
  const purchaseInvoices: T[] = [];
  for (const inv of invoices) {
    if (isPurchaseInvoice(inv)) purchaseInvoices.push(inv);
    else salesInvoices.push(inv);
  }
  return { salesInvoices, purchaseInvoices };
}
